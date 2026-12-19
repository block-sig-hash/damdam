"""Pin the personal credit recipient on new payment intents (US-33)."""

import sqlalchemy as sa
from alembic import op

revision = "0045_calling_credit"
down_revision = "0044_operator_actions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "payment_intents",
        sa.Column("calling_credit_user_id", sa.Uuid(), sa.ForeignKey("users.id")),
    )
    op.create_check_constraint(
        "ck_intent_credit_requires_quote",
        "payment_intents",
        "calling_credit_user_id IS NULL OR quote_id IS NOT NULL",
    )


def downgrade() -> None:
    # Losing a recipient would turn an outstanding credit into revenue.
    op.execute("""
        DO $$ BEGIN
          LOCK TABLE payment_intents IN ACCESS EXCLUSIVE MODE;
          IF EXISTS (SELECT 1 FROM payment_intents
                     WHERE calling_credit_user_id IS NOT NULL) THEN
              RAISE EXCEPTION 'cannot discard calling credit intent history';
          END IF;
        END $$;
    """)
    op.drop_constraint("ck_intent_credit_requires_quote", "payment_intents")
    op.drop_column("payment_intents", "calling_credit_user_id")
