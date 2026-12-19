"""US-37 chunk 19 — quote → order → payment intent, on PostgreSQL.

One property dominates this file: **a customer who has already paid never buys a
second time.** Every other assertion here is a way that property gets broken in
production — a double tap, a lost response, an app killed on the way back from
the processor, two devices, two threads.

PostgreSQL rather than SQLite because the guarantee is enforced by the database:
the quote's redemption is a conditional `UPDATE ... WHERE status = 'issued'`,
`ux_payment_attempts_one_success` is a partial unique index, and the concurrent
case needs two real connections racing.
"""

from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from threading import Barrier
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlmodel import Session, SQLModel, create_engine, select

from app import model_registry  # noqa: F401  -- completes SQLModel.metadata
from app.auth.models import Locale, User, UserStatus
from app.catalog.market import (
    DeviceEligibilityRule,
    NumberAssignment,
    NumberPolicy,
    NumberType,
    ProductCoverage,
    ProviderOffering,
    PublicationStatus,
    SalesMarket,
)
from app.catalog.models import (
    LegalEntity,
    Product,
    ProductAllowance,
    ProductKind,
    ProductPrice,
)
from app.catalog.service import CatalogError, CatalogService, DeviceFacts, LineRequest
from app.catalog.tariffs import DestinationKind, OriginKind, Tariff, TariffRate
from app.checkout.service import CheckoutError, CheckoutService
from app.ledger.models import AccountKind, JournalEntry
from app.ledger.service import LedgerService
from app.orders.models import Order, OrderItem, PaymentState
from app.payments.contract import (
    AttemptStatus,
    MerchantAccount,
    MerchantPaymentMethod,
    PaymentAttempt,
    PaymentIntent,
    PaymentMethodKind,
)
from app.payments.routing import (
    CheckoutSession,
    PaymentRouter,
    PaymentRoutingError,
    ProcessorCharge,
)
from app.refunds.models import Refund, RefundStatus
from app.refunds.service import RefundError, RefundOutcome, RefundService

pytestmark = pytest.mark.skipif(
    "TEST_DATABASE_URL" not in os.environ,
    reason="checkout idempotency is enforced by database constraints",
)

NOW = datetime(2026, 9, 10, 12, 0, tzinfo=timezone.utc)
TABLES = (
    "excess_payments, payment_attempts, payment_intents, "
    "merchant_payment_methods, merchant_accounts, "
    "journal_lines, journal_entries, ledger_reservations, ledger_accounts, "
    "quote_items, quotes, order_items, orders, number_policies, "
    "tariff_rates, tariffs, "
    "device_eligibility_rules, provider_offerings, product_coverage, "
    "product_allowances, product_prices, products, sales_markets, "
    "legal_entities, users"
)


class Clock:
    def __init__(self, value: datetime = NOW) -> None:
        self.value = value

    def __call__(self) -> datetime:
        return self.value

    def advance(self, **kwargs: float) -> None:
        self.value += timedelta(**kwargs)


class FakeProcessor:
    """A processor that can succeed, fail, or be unreachable, on request."""

    name = "fakepay"

    def __init__(self) -> None:
        self.checkouts: list[str] = []
        self.methods: list[PaymentMethodKind] = []
        self.metadata: list[dict[str, Any]] = []
        self.processor_reference: str | None = None
        self.unreachable = False

    def create_checkout(
        self,
        idempotency_key: str,
        amount: Decimal,
        currency: str,
        method: PaymentMethodKind,
        metadata: dict[str, Any],
    ) -> CheckoutSession:
        if self.unreachable:
            raise RuntimeError("processor timed out")
        self.checkouts.append(idempotency_key)
        self.methods.append(method)
        self.metadata.append(metadata)
        return CheckoutSession(
            processor_reference=self.processor_reference or idempotency_key,
            redirect_url=f"https://pay.example.test/{idempotency_key}",
            metadata=metadata,
        )

    def verify_webhook(self, raw_body: bytes, headers: dict[str, str]) -> bool:
        return True

    def parse_webhook(self, raw_body: bytes) -> ProcessorCharge:  # pragma: no cover
        raise NotImplementedError

    def fetch_charge(
        self, processor_reference: str
    ) -> ProcessorCharge | None:  # pragma: no cover
        return None


@pytest.fixture(scope="module")
def engine():
    engine = create_engine(os.environ["TEST_DATABASE_URL"])
    SQLModel.metadata.create_all(engine)
    return engine


@pytest.fixture
def session(engine):
    with Session(engine) as session:
        session.exec(text(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE"))
        session.commit()
        yield session
        session.rollback()


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def catalog(clock: Clock) -> CatalogService:
    return CatalogService(clock=clock)


@pytest.fixture
def service(catalog: CatalogService, clock: Clock) -> CheckoutService:
    return CheckoutService(catalog, PaymentRouter(clock=clock), clock=clock)


@pytest.fixture
def processor() -> FakeProcessor:
    return FakeProcessor()


# --- fixtures that build a purchasable market ------------------------------


def _user(session: Session, phone: str = "+2348010000001") -> User:
    user = User(
        phone_number=phone,
        email=f"buyer-{phone[-4:]}@example.test",
        locale=Locale.EN,
        status=UserStatus.ACTIVE,
    )
    session.add(user)
    session.flush()
    return user


def _sellable(
    session: Session,
    clock: Clock,
    *,
    kind: ProductKind = ProductKind.BUNDLE,
    requires_esim: bool = True,
    amount: str = "10000.00",
    live_enabled: bool = True,
    credit_only: bool = False,
    internet_rate: bool = True,
) -> tuple[LegalEntity, Product, SalesMarket, MerchantAccount]:
    """Everything D2/D3/D4 would have to be resolved for, as a fixture.

    Written out in full rather than hidden in a factory because the point of
    `docs/implementation/DECISIONS.md` is that none of this exists in a real
    deployment: no seller entity is seeded, no market is published and no
    merchant account is live. A test fixture may create them; the production
    catalog may not.
    """
    entity = LegalEntity(code=uuid4().hex[:8], name="Test Seller Ltd", country="NG")
    session.add(entity)
    session.flush()

    product = Product(sku=uuid4().hex[:12], name="Travel 5GB + calls", kind=kind)
    session.add(product)
    session.flush()

    if not credit_only:
        session.add(
            ProductAllowance(
                product_id=product.id,
                data_bytes=5_368_709_120,
                voice_seconds=3_600,
                validity_days=30,
            )
        )
    session.add(
        ProductPrice(
            product_id=product.id,
            legal_entity_id=entity.id,
            currency="NGN",
            amount=Decimal(amount),
            version=1,
            effective_from=NOW - timedelta(days=1),
        )
    )
    session.add(
        ProviderOffering(
            product_id=product.id,
            provider="telnyx",
            provider_sku="sku-1",
            status=PublicationStatus.PUBLISHED,
            supports_data=True,
            supports_native_voice=not credit_only,
            supports_internet_voice=credit_only,
            evidence_reference="docs/implementation/handoffs/15.md",
            verified_at=NOW - timedelta(days=1),
        )
    )
    session.add(
        DeviceEligibilityRule(
            product_id=product.id,
            requires_esim=requires_esim,
            requires_unlocked_device=True,
        )
    )
    session.add(
        NumberPolicy(
            product_id=product.id,
            number_type=NumberType.MOBILE,
            number_country="NG",
            assignment=NumberAssignment.NEW_ASSIGNED,
        )
    )
    session.add(ProductCoverage(product_id=product.id, country="NG"))

    # A product that sells calls needs a published tariff, or `issue_quote`
    # refuses to price it. Chunk 09 put that check in for the right reason: a
    # voice plan quoted with no rate version is a plan whose calls have no
    # agreed price.
    tariff = Tariff(
        product_id=product.id,
        currency="NGN",
        version=1,
        status=PublicationStatus.PUBLISHED,
        effective_from=NOW - timedelta(days=1),
        evidence_reference="docs/implementation/handoffs/09.md",
        verified_at=NOW - timedelta(days=1),
    )
    session.add(tariff)
    session.flush()
    session.add(
        TariffRate(
            tariff_id=tariff.id,
            origin_kind=OriginKind.INTERNET
            if credit_only and internet_rate
            else OriginKind.CARRIER_VISITED_NETWORK,
            origin_country=None,
            destination_country="NG",
            destination_kind=DestinationKind.MOBILE,
            per_minute_amount=Decimal("25.000000"),
            setup_amount=Decimal("0.00"),
            minimum_seconds=0,
            increment_seconds=60,
        )
    )

    market = SalesMarket(
        country="NG",
        currency="NGN",
        status=PublicationStatus.VERIFIED,
        evidence_reference="docs/implementation/DECISIONS.md#d2",
        verified_at=NOW - timedelta(days=1),
    )
    session.add(market)
    session.flush()
    CatalogService(clock=clock).publish_market(session, market, entity)

    merchant = MerchantAccount(
        legal_entity_id=entity.id,
        processor="fakepay",
        currency="NGN",
        live_enabled=live_enabled,
        approval_reference="approval-1",
    )
    session.add(merchant)
    session.flush()
    session.add(
        MerchantPaymentMethod(
            merchant_account_id=merchant.id, method=PaymentMethodKind.CARD
        )
    )
    session.flush()
    return entity, product, market, merchant


def _quote(
    session: Session,
    catalog: CatalogService,
    product: Product,
    *,
    quantity: int = 1,
    recipient: User,
) -> UUID:
    quote, _items = catalog.issue_quote(
        session,
        country="NG",
        currency="NGN",
        lines=[
            LineRequest(
                product_id=product.id,
                quantity=quantity,
                recipient_user_id=recipient.id,
            )
        ],
        device=DeviceFacts(supports_esim=True, is_unlocked=True),
    )
    return quote.id


# --- the property this module exists for -----------------------------------


def test_a_second_checkout_of_one_quote_returns_the_first_order(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    """The double tap, and the retry after a lost response.

    Both reach `place()` with the same quote. If this ever produced two orders,
    the customer would be charged twice for one basket and provisioned twice,
    which is the failure `AGENTS.md` calls "the single most expensive failure
    mode in this product".
    """
    _entity, product, _market, _merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)

    first = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )
    second = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )

    assert first.resumed is False
    assert second.resumed is True
    assert second.order.id == first.order.id
    assert session.exec(select(Order)).all() == [first.order]
    assert len(session.exec(select(PaymentIntent)).all()) == 1, (
        "a second intent means a second collectable amount"
    )
    # The live attempt is reused rather than replaced: two open processor
    # sessions against one intent is two ways for the customer to pay.
    assert second.attempt is not None
    assert second.attempt.id == first.attempt.id
    assert processor.checkouts == [first.attempt.idempotency_key] * 2


def test_a_live_attempt_keeps_its_original_method_on_resume(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    """A replay may not mutate one idempotency key into a different rail."""
    _entity, product, _market, _merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)

    service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )
    service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.BANK_TRANSFER,
        adapter=processor,
    )

    assert processor.methods == [PaymentMethodKind.CARD, PaymentMethodKind.CARD]


def test_processor_reference_and_payer_email_are_recorded_safely(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    """The provider may return a reference different from our idempotency key."""
    _entity, product, _market, _merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)
    processor.processor_reference = "provider-reference-42"

    placed = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )

    assert placed.attempt is not None
    assert placed.attempt.processor_reference == "provider-reference-42"
    assert placed.attempt.status is AttemptStatus.PENDING
    assert processor.metadata[0]["customer_email"] == payer.email

    failed = PaymentRouter(clock=clock).capture(
        session,
        ProcessorCharge(
            processor_reference="provider-reference-42",
            status="declined",
            amount=placed.intent.amount,
            currency=placed.intent.currency,
            succeeded=False,
        ),
        processor="fakepay",
    )
    assert failed.id == placed.attempt.id
    assert failed.status is AttemptStatus.FAILED

    processor.processor_reference = "provider-reference-43"
    retried = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )
    assert retried.attempt is not None
    assert retried.attempt.id != failed.id
    assert retried.attempt.status is AttemptStatus.PENDING
    assert retried.attempt.processor_reference == "provider-reference-43"


def test_a_redeemed_quote_cannot_resume_another_payers_order(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    _entity, product, _market, _merchant = _sellable(session, clock)
    payer = _user(session, "+2348010000041")
    stranger = _user(session, "+2348010000042")
    quote_id = _quote(session, catalog, product, recipient=payer)
    service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )

    with pytest.raises(CheckoutError) as raised:
        service.place(
            session,
            quote_id=quote_id,
            payer=stranger,
            method=PaymentMethodKind.CARD,
            adapter=processor,
        )

    assert raised.value.code == "quote_not_yours"
    assert len(session.exec(select(Order)).all()) == 1


def test_a_paid_order_is_never_offered_a_new_payment_session(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    """The chunk's headline acceptance: paid-but-pending leads to status.

    The customer paid, the webhook has landed, provisioning has not finished, and
    they tap buy again — from a stale screen, or because nothing looks different
    yet. They must reach their order, with no attempt and no redirect.
    """
    _entity, product, _market, merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)

    placed = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )
    PaymentRouter(clock=clock).capture(
        session,
        ProcessorCharge(
            processor_reference=placed.attempt.idempotency_key,
            status="success",
            amount=placed.intent.amount,
            currency=placed.intent.currency,
            merchant_reference=merchant.approval_reference,
            succeeded=True,
        ),
        processor="fakepay",
    )
    session.flush()
    checkouts_before = len(processor.checkouts)

    resumed = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )

    assert resumed.resumed is True
    assert resumed.order.payment_state is PaymentState.PAID
    assert resumed.session is None, "a paid order must not be given a redirect"
    assert resumed.attempt is not None
    assert resumed.attempt.status is AttemptStatus.SUCCEEDED
    assert len(processor.checkouts) == checkouts_before, (
        "the processor must not be asked to open a second session for money "
        "that has already been collected"
    )
    assert len(session.exec(select(PaymentAttempt)).all()) == 1


def test_checkout_capture_and_refund_reconcile_across_restarts(
    engine,
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    """A full customer money journey, not separately seeded payment/refund rows.

    The checkout's real intent and captured attempt must be the refundable
    charge. A retry after each process boundary must not create a second order,
    charge, payout, or journal entry. The original capture remains in history;
    the refund posts an equal opposite entry rather than editing it.
    """
    _entity, product, _market, merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)
    placed = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )
    assert placed.attempt is not None
    order_id = placed.order.id
    attempt_id = placed.attempt.id
    payer_id = payer.id
    charge_reference = placed.attempt.idempotency_key
    amount = placed.intent.amount
    session.commit()

    charge = ProcessorCharge(
        processor_reference=charge_reference,
        status="success",
        amount=amount,
        currency="NGN",
        merchant_reference=merchant.approval_reference,
        succeeded=True,
    )
    with Session(engine) as capture_session:
        router = PaymentRouter(clock=clock)
        captured = router.capture(capture_session, charge, processor="fakepay")
        assert isinstance(captured, PaymentAttempt)
        assert captured.id == attempt_id
        capture_session.commit()

    with Session(engine) as refund_session:
        attempt = refund_session.get(PaymentAttempt, attempt_id)
        assert attempt is not None
        refund_service = RefundService(LedgerService(clock=clock), clock=clock)
        refund = refund_service.request_refund(
            refund_session,
            attempt,
            amount,
            "customer requested cancellation",
            f"refund:order:{order_id}",
        )
        refund_id = refund.id
        refund_service.record_refund_outcome(
            refund_session,
            refund,
            RefundOutcome(succeeded=True, processor_reference="refund-confirmed-1"),
        )
        refund_session.commit()

    with Session(engine) as verify:
        order = verify.get(Order, order_id)
        payer = verify.get(User, payer_id)
        attempt = verify.get(PaymentAttempt, attempt_id)
        refund = verify.get(Refund, refund_id)
        assert order is not None and payer is not None and attempt is not None
        assert refund is not None
        assert order.payment_state is PaymentState.PAID
        assert attempt.status is AttemptStatus.SUCCEEDED
        assert refund.status is RefundStatus.SUCCEEDED
        assert refund.payment_attempt_id == attempt_id
        assert refund.currency == order.currency == "NGN"
        assert refund.amount == order.total_amount == amount
        assert refund_service.refundable_remaining(verify, attempt) == Decimal("0.00")

        entries = verify.exec(select(JournalEntry)).all()
        assert {entry.business_event_id for entry in entries} == {
            f"payment:{attempt_id}:captured",
            f"refund:order:{order_id}:posted",
        }
        revenue = refund_service.ledger.account(verify, "NGN", AccountKind.REVENUE)
        clearing = refund_service.ledger.account(
            verify, "NGN", AccountKind.SETTLEMENT_CLEARING
        )
        assert refund_service.ledger.balance(verify, revenue) == Decimal("0.00")
        assert refund_service.ledger.balance(verify, clearing) == Decimal("0.00")

        resumed = service.place(
            verify,
            quote_id=quote_id,
            payer=payer,
            method=PaymentMethodKind.CARD,
            adapter=processor,
        )
        assert resumed.resumed and resumed.order.id == order_id
        assert resumed.session is None
        assert router.capture(verify, charge, processor="fakepay").id == attempt_id
        assert (
            refund_service.record_refund_outcome(
                verify,
                refund,
                RefundOutcome(succeeded=True, processor_reference="refund-confirmed-1"),
            ).id
            == refund_id
        )
        with pytest.raises(RefundError) as raised:
            refund_service.request_refund(
                verify, attempt, Decimal("0.01"), "duplicate", "refund:second"
            )
        assert raised.value.code == "exceeds_refundable"
        assert len(verify.exec(select(Order)).all()) == 1
        assert len(verify.exec(select(PaymentAttempt)).all()) == 1
        assert len(verify.exec(select(Refund)).all()) == 1
        assert len(verify.exec(select(JournalEntry)).all()) == 2


def test_two_simultaneous_checkouts_produce_one_order(
    engine,
    session: Session,
    catalog: CatalogService,
    clock: Clock,
) -> None:
    """Two devices, or one device and a retry, arriving together.

    Both threads load the same issued quote and both try to redeem it. The
    conditional UPDATE decides; the loser must find the winner's order rather
    than raising at a customer who did nothing wrong.
    """
    _entity, product, _market, _merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)
    payer_id = payer.id
    session.commit()

    barrier = Barrier(2)

    def attempt() -> tuple[UUID | None, str | None]:
        own_clock = Clock()
        own = CheckoutService(
            CatalogService(clock=own_clock),
            PaymentRouter(clock=own_clock),
            clock=own_clock,
        )
        with Session(engine) as own_session:
            user = own_session.get(User, payer_id)
            assert user is not None
            barrier.wait(timeout=10)
            try:
                result = own.place(
                    own_session,
                    quote_id=quote_id,
                    payer=user,
                    method=PaymentMethodKind.CARD,
                    adapter=FakeProcessor(),
                )
                own_session.commit()
                return result.order.id, None
            except (CheckoutError, CatalogError, PaymentRoutingError) as exc:
                own_session.rollback()
                return None, exc.code

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(attempt) for _ in range(2)]
        outcomes = [future.result() for future in futures]

    order_ids = {order_id for order_id, _code in outcomes if order_id is not None}
    codes = [code for _order_id, code in outcomes if code is not None]

    session.expire_all()
    orders = session.exec(select(Order)).all()
    assert len(orders) == 1, f"one quote, one order; got {len(orders)} ({codes})"
    assert len(order_ids) <= 1
    # Whichever thread lost either returned the same order or reported the
    # claimed quote. What it must never do is create a second order.
    assert all(code in {"quote_already_redeemed", None} for code in codes), codes


def test_a_quote_line_for_three_becomes_three_recoverable_order_items(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    """Chunk 05's invariant, at the point where it is created.

    `ck_order_items_single_line` requires `quantity = 1`. Three eSIMs is three
    items so that one supplier failure is one failed line, recoverable on its
    own, rather than an all-or-nothing order.
    """
    _entity, product, _market, _merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, quantity=3, recipient=payer)

    result = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )

    items = session.exec(
        select(OrderItem).where(OrderItem.order_id == result.order.id)
    ).all()
    assert len(items) == 3
    assert {item.quantity for item in items} == {1}
    assert {item.recipient_user_id for item in items} == {payer.id}
    # The order total is the quote's total, not the sum recomputed here: a
    # checkout that re-derives a price can disagree with what was shown.
    assert result.order.total_amount == Decimal("30000.00")


def test_an_expired_quote_cannot_be_bought(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    _entity, product, _market, _merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)

    clock.advance(minutes=31)

    with pytest.raises(CatalogError) as raised:
        service.place(
            session,
            quote_id=quote_id,
            payer=payer,
            method=PaymentMethodKind.CARD,
            adapter=processor,
        )
    assert raised.value.code == "quote_expired"
    assert session.exec(select(Order)).all() == []


def test_a_quote_priced_for_someone_else_is_refused(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    """Otherwise one account's order and receipt carry another's service."""
    _entity, product, _market, _merchant = _sellable(session, clock)
    recipient = _user(session, "+2348010000002")
    stranger = _user(session, "+2348010000003")
    quote_id = _quote(session, catalog, product, recipient=recipient)

    with pytest.raises(CheckoutError) as raised:
        service.place(
            session,
            quote_id=quote_id,
            payer=stranger,
            method=PaymentMethodKind.CARD,
            adapter=processor,
        )
    assert raised.value.code == "quote_not_yours"
    assert session.exec(select(Order)).all() == []


def test_an_unreachable_processor_leaves_a_resumable_order_not_a_lost_basket(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    """The processor is asked last, and its failure is not the order's failure.

    The quote is claimed and the order exists. Refusing to record it would send
    the customer back to a quote that can no longer be redeemed, with nothing to
    show for it.
    """
    _entity, product, _market, _merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)
    processor.unreachable = True

    result = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )

    assert result.session is None
    assert result.order.payment_state is PaymentState.UNPAID

    processor.unreachable = False
    resumed = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )
    assert resumed.order.id == result.order.id
    assert resumed.session is not None


def test_checkout_is_refused_while_the_merchant_account_is_not_live(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    """D3/D4 in force: a sandbox that works is not merchant approval.

    The refusal happens *after* the quote is redeemed, which is deliberate —
    the price was claimed and the customer must not be able to reuse it — but
    before any order is committed by the route, which rolls back.
    """
    _entity, product, _market, _merchant = _sellable(session, clock, live_enabled=False)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)

    with pytest.raises(PaymentRoutingError) as raised:
        service.place(
            session,
            quote_id=quote_id,
            payer=payer,
            method=PaymentMethodKind.CARD,
            adapter=processor,
        )
    assert raised.value.code == "live_collection_disabled"


def test_no_adapter_still_places_the_order(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
) -> None:
    """D4 is open, so "no processor" is today's state, not an error.

    The order and its intent exist and are recoverable. What does not exist is
    a redirect, because there is nowhere to redirect to.
    """
    _entity, product, _market, _merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)

    result = service.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=None,
    )

    assert result.session is None
    assert result.order.payment_state is PaymentState.UNPAID
    assert result.intent.amount == Decimal("10000.00")


def test_an_adapter_cannot_collect_for_a_different_processor(
    session: Session,
    service: CheckoutService,
    catalog: CatalogService,
    clock: Clock,
    processor: FakeProcessor,
) -> None:
    _entity, product, _market, _merchant = _sellable(session, clock)
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)
    processor.name = "otherpay"

    with pytest.raises(PaymentRoutingError) as raised:
        service.place(
            session,
            quote_id=quote_id,
            payer=payer,
            method=PaymentMethodKind.CARD,
            adapter=processor,
        )

    assert raised.value.code == "wrong_processor"
    assert processor.checkouts == []


def _calling_credit_checkout(session, catalog, clock, processor, quantity=1):
    _, product, _, merchant = _sellable(
        session,
        clock,
        kind=ProductKind.VOICE,
        requires_esim=False,
        amount="100.00",
        credit_only=True,
    )
    payer = _user(session)
    quote_id = _quote(session, catalog, product, quantity=quantity, recipient=payer)
    checkout = CheckoutService(
        catalog,
        PaymentRouter(clock=clock),
        clock=clock,
        calling_credit_product_ids=frozenset({product.id}),
    )
    result = checkout.place(
        session,
        quote_id=quote_id,
        payer=payer,
        method=PaymentMethodKind.CARD,
        adapter=processor,
    )
    assert result.attempt is not None
    charge = ProcessorCharge(
        processor_reference=result.attempt.idempotency_key,
        status="success",
        amount=result.intent.amount,
        currency="NGN",
        merchant_reference=merchant.approval_reference,
        succeeded=True,
    )
    return payer, result, charge


def test_verified_calling_credit_reaches_dialer_once(
    session, engine, catalog, clock, processor
):
    from dataclasses import replace

    from app.calling.service import CallAuthorizationService
    from app.fulfilment.service import FulfilmentError, FulfilmentService
    from app.orders.models import ProvisioningState
    from app.payments.contract import ExcessPayment

    payer, result, charge = _calling_credit_checkout(session, catalog, clock, processor)
    other = _user(session, "+2348010000002")
    calls = CallAuthorizationService(LedgerService(clock=clock), clock=clock)
    assert calls.personal_available(session, payer, "NGN") == 0
    item = session.exec(select(OrderItem)).one()
    with pytest.raises(FulfilmentError):
        FulfilmentService().begin_attempt(session, item, "test")
    session.commit()

    for wrong in (
        replace(charge, currency="USD"),
        replace(charge, amount=Decimal("99.99")),
        replace(charge, merchant_reference="wrong"),
        replace(charge, merchant_reference=None),
        replace(charge, amount=Decimal("99.999")),
    ):
        rejected = PaymentRouter(clock=clock).capture(session, wrong, processor.name)
        assert isinstance(rejected, ExcessPayment)
        assert calls.personal_available(session, payer, "NGN") == 0
        session.rollback()

    gate = Barrier(2)

    def capture():
        with Session(engine) as worker:
            gate.wait(timeout=10)
            captured = PaymentRouter(clock=clock).capture(
                worker, charge, processor.name
            )
            assert isinstance(captured, PaymentAttempt)
            key = captured.id
            worker.commit()
            return key

    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(capture) for _ in range(2)]
        assert [job.result(timeout=20) for job in jobs] == [result.attempt.id] * 2
    session.expire_all()
    assert result.order.payment_state is PaymentState.PAID
    assert item.provisioning_state is ProvisioningState.PROVISIONED
    assert calls.personal_available(session, payer, "NGN") == Decimal("100.00")
    preview = calls.preview(
        session, payer, "+2348031234567", currency="NGN", requested_seconds=60
    )
    assert preview.fundable
    assert preview.available_amount == Decimal("100.00")
    assert calls.personal_available(session, other, "NGN") == 0
    assert calls.personal_available(session, payer, "USD") == 0
    revenue = calls.ledger.account(session, "NGN", AccountKind.REVENUE)
    assert calls.ledger.balance(session, revenue) == 0
    assert len(session.exec(select(JournalEntry)).all()) == 1


def test_credit_refund_holds_only_available_funds_and_reconciles(
    session, catalog, clock, processor
):
    from app.calling.service import CallAuthorizationService
    from app.ledger.models import OwnerKind

    payer, _, charge = _calling_credit_checkout(session, catalog, clock, processor)
    router = PaymentRouter(clock=clock)
    attempt = router.capture(session, charge, processor.name)
    session.commit()
    ledger = router.ledger
    calls = CallAuthorizationService(ledger, clock=clock)
    refunds = RefundService(ledger, clock=clock)
    account = ledger.account(
        session,
        "NGN",
        AccountKind.SERVICE_CREDIT,
        OwnerKind.USER,
        owner_user_id=payer.id,
    )
    call_hold = ledger.reserve(session, account, Decimal("60"), "existing-call")
    with pytest.raises(RefundError, match="insufficient_available_balance"):
        refunds.request_refund(session, attempt, Decimal("50"), "test", "too-high")
    refund = refunds.request_refund(session, attempt, Decimal("40"), "test", "ref-a")
    session.commit()
    assert calls.personal_available(session, payer, "NGN") == 0
    refunds.record_refund_unknown(session, refund, "timeout")
    session.commit()
    assert calls.personal_available(session, payer, "NGN") == 0
    refunds.record_refund_outcome(session, refund, RefundOutcome(succeeded=False))
    assert calls.personal_available(session, payer, "NGN") == Decimal("40")
    ledger.release(session, call_hold)
    refund = refunds.request_refund(session, attempt, Decimal("35"), "test", "ref-b")
    session.commit()
    for _ in range(2):
        refunds.record_refund_outcome(
            session,
            refund,
            RefundOutcome(succeeded=True, processor_reference="confirmed"),
        )
        session.commit()
    assert ledger.balance(session, account) == Decimal("65")
    assert ledger.available(session, account) == Decimal("65")
    assert (
        ledger.balance(session, ledger.account(session, "NGN", AccountKind.REVENUE))
        == 0
    )
    report = refunds.import_settlement_report(
        session,
        processor=processor.name,
        report_reference="test-credit",
        period_start=NOW - timedelta(days=1),
        period_end=NOW + timedelta(days=1),
        charge_currency="NGN",
        settlement_currency="NGN",
        gross_amount=Decimal("100"),
        refund_amount=Decimal("35"),
        dispute_amount=Decimal("0"),
        fee_amount=Decimal("0"),
        tax_amount=Decimal("0"),
        fx_rate=Decimal("1"),
        net_amount=Decimal("65"),
    )
    assert refunds.reconcile_settlement_report(session, report)["matches"] is True


def test_credit_rejects_multi_unit_before_processor(session, catalog, clock, processor):
    with pytest.raises(CheckoutError, match="invalid_calling_credit"):
        _calling_credit_checkout(session, catalog, clock, processor, quantity=2)
    assert not processor.checkouts
    assert not session.exec(select(Order)).all()


def test_native_only_tariff_cannot_fund_credit(session, catalog, clock, processor):
    _, product, _, _ = _sellable(
        session,
        clock,
        kind=ProductKind.VOICE,
        requires_esim=False,
        credit_only=True,
        internet_rate=False,
    )
    payer = _user(session)
    quote_id = _quote(session, catalog, product, recipient=payer)
    checkout = CheckoutService(
        catalog,
        PaymentRouter(clock=clock),
        clock=clock,
        calling_credit_product_ids=frozenset({product.id}),
    )
    with pytest.raises(CheckoutError, match="invalid_calling_credit"):
        checkout.place(
            session,
            quote_id=quote_id,
            payer=payer,
            method=PaymentMethodKind.CARD,
            adapter=processor,
        )
    assert not processor.checkouts
