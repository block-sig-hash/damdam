"use client";

import { OwnerAudio, ownerQuote, type Uplink } from "@/lib/calling/ownerAudio";
import { InputCheck, InputMeter } from "./InputCheck";
import { defaultMic } from "@/lib/calling/dialMicrophone";
import styles from "./calls.module.css";
import {PhonePad} from "@/components/PhonePad";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import {
  getEligibility,
  listCalls,
  type AttemptView,
  type EligibilityView,
} from "@/lib/callingClient";
import {
  clearConsumerSession,
  readOrCreateCallingDeviceId,
  readConsumerSession,
  type ConsumerSession,
} from "@/lib/consumerSession";
import { confirmConsumerSignIn, requestConsumerSignIn } from "@/lib/consumerAuth";
import { getClientLocale } from "@/lib/clientI18n";
import { mediaSupport } from "@/lib/calling/adapter";
import { requestMicrophone } from "@/lib/calling/microphone";
import { resolveCallAdapter } from "@/lib/calling/registry";
import {
  BrowserCallSession,
  failureCodeFor,
  type CallSnapshot,
} from "@/lib/calling/session";

/**
 * The consumer calling area (US-48).
 *
 * Its own route, its own credential, its own sign-in. `/home` belongs to an
 * organization operator and `/admin` to internal staff; neither token opens
 * this page, because nothing here ever reads them. A staff member who wants to
 * make a personal call signs in as themselves — which is the point, not an
 * inconvenience.
 *
 * **Personal only.** There is no organization payer on this surface and no
 * request field through which one could be asked for. A member's work calls
 * belong somewhere their employer can see them, and that is not here.
 *
 * **No eSIM, no membership.** Nothing on this path consults an entitlement, an
 * installation or a tenant. A brand-new account with an email address and a
 * balance can call.
 *
 * **A refresh reconciles; it never redials.** The live attempt lives on the
 * server and is remembered here by id alone. On mount the page asks what that
 * attempt is doing rather than starting another one — the most likely way a
 * browser client would otherwise bill twice.
 */

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
const CURRENCIES = ["USD", "NGN"] as const;
type WalletCurrency = (typeof CURRENCIES)[number];
const DEFAULT_CURRENCY = CURRENCIES[0];
const MIN_CALL_SECONDS = 30;

// A local preview only. There is no checkout endpoint or balance mutation here.
function TopUpPreview() {
  const t = useTranslations("calling.personal");
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(10);
  return (
    <div>
      <button type="button" className={styles.topUpToggle} aria-expanded={open}
        aria-controls="usd-top-up" onClick={() => setOpen(value => !value)}>
        {open ? t("closePreview") : t("previewTopUp")}
      </button>
      <div id="usd-top-up" hidden={!open} className={styles.topUp}>
        <fieldset>
          <legend>{t("topUpAmount")}</legend>
          <div className={styles.amounts}>
            {[10, 20, 50, 100].map(value => (
              <label key={value}>
                <input type="radio" name="credit-usd" checked={amount === value}
                  value={value} onChange={() => setAmount(value)} />
                <span>${value}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p role="status" data-testid="top-up-summary">{t("summary", {amount})}</p>
      </div>
    </div>
  );
}

function TalkTimer({ answeredAt }: { answeredAt: number }) {
  const t = useTranslations("calling.elapsed");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // Recompute from the answer timestamp after a suspended tab wakes up.
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);
  const elapsed = Math.max(0, Math.floor((now - answeredAt) / 1000));
  const parts = [Math.floor(elapsed / 60), elapsed % 60];
  return (
    <p>
      {t("label")}{" "}
      <strong className={styles.timer} role="timer" aria-live="off" dir="ltr">
        {parts.map(part => String(part).padStart(2, "0")).join(":")}
      </strong>
    </p>
  );
}

export default function CallsPage() {
  const [session, setSession] = useState<ConsumerSession | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSession(readConsumerSession());
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  if (!ready) {
    return <main className="dashboard-shell" data-testid="calls-loading" />;
  }

  return session ? (
    <CallingArea
      key={session.userId}
      session={session}
      onSignOut={() => {
        clearConsumerSession();
        setSession(null);
      }}
    />
  ) : (
    <ConsumerSignIn onSignedIn={() => setSession(readConsumerSession())} />
  );
}

function ConsumerSignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const t = useTranslations("calling");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await requestConsumerSignIn(email.trim(), getClientLocale());
      setSent(true);
    } catch (caught) {
      setError(caught instanceof Error && !(caught instanceof TypeError)
        ? caught.message
        : t("signIn.connectionFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await confirmConsumerSignIn(token.trim());
      onSignedIn();
    } catch (caught) {
      setError(t(caught instanceof TypeError ? "signIn.connectionFailed" : "signIn.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card compact-card">
        <LocaleSwitcher />
        <p className="eyebrow">{t("title")}</p>
        <h1>{t("signIn.heading")}</h1>
        {/* Says plainly that a staff or operator sign-in does not open this. */}
        <p className="intro">{t("signIn.intro")}</p>
        <form onSubmit={send} className="single-column-form">
          <label htmlFor="calls-email">{t("signIn.emailLabel")}</label>
          <input
            id="calls-email"
            data-testid="calls-email"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <button type="submit" data-testid="calls-send-code" disabled={busy}>
            {t("signIn.send")}
          </button>
        </form>
        {sent ? (
          <>
            {/* Identical whether or not the account exists — chunk 06's rule. */}
            <p role="status" data-testid="calls-code-sent">
              {t("signIn.sent")}
            </p>
            <form onSubmit={confirm} className="single-column-form">
              <label htmlFor="calls-token">{t("signIn.codeLabel")}</label>
              <input
                id="calls-token"
                data-testid="calls-token"
                required
                value={token}
                onChange={(event) => setToken(event.target.value)}
              />
              <button type="submit" data-testid="calls-confirm" disabled={busy}>
                {t("signIn.confirm")}
              </button>
            </form>
          </>
        ) : null}
        {error ? (
          <p role="alert" data-testid="calls-signin-error">
            {error}
          </p>
        ) : null}
      </section>
    </main>
  );
}

function CallingArea({
  session,
  onSignOut,
}: {
  session: ConsumerSession;
  onSignOut: () => void;
}) {
  const t = useTranslations("calling");
  const [currency, setCurrency] = useState<WalletCurrency>(DEFAULT_CURRENCY);
  const [destination, setDestination] = useState("");
  const confirmation = useRef<HTMLDialogElement>(null);
  const [requestedSeconds, setRequestedSeconds] = useState(MIN_CALL_SECONDS);
  const durationLabel = (seconds: number) =>
    seconds % 60 === 0
      ? t("preview.minutes", { minutes: seconds / 60 })
      : t("preview.seconds", { seconds });
  const [eligibility, setEligibility] = useState<EligibilityView | null>(null);
  const [pricing, setPricing] = useState(false);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);
  const [available, setAvailable] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [history, setHistory] = useState<AttemptView[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<CallSnapshot | null>(null);
  const [micChoice, setMicChoice] = useState(defaultMic);
  const [micChecking, setMicChecking] = useState(false);
  const [uplink, setUplink] = useState<Uplink>("pending");
  const [micLevel, setMicLevel] = useState(0);
  const ownerAudio = useRef<OwnerAudio | null>(null);
  const [usingOwnerAudio, setUsingOwnerAudio] = useState(false);
  const callRef = useRef<BrowserCallSession | null>(null);
  const support = useMemo(() => mediaSupport(), []);
  const deviceId = useMemo(() => readOrCreateCallingDeviceId(), []);

  useEffect(() => {
    if (!deviceId) {
      return;
    }
    const call = new BrowserCallSession({
      accessToken: session.accessToken,
      userId: session.userId,
      deviceId,
      currency: DEFAULT_CURRENCY,
      adapter: resolveCallAdapter(),
      requestMicrophone,
      onChange: setSnapshot,
    });
    callRef.current = call;
    // Deferred to a macrotask, the idiom this app already uses for effect-driven
    // state (see `app/home/page.tsx`): setting state synchronously inside an
    // effect cascades a render, and the lint rule is right to refuse it.
    const timer = window.setTimeout(() => {
      setSnapshot(call.snapshot());
      // Refresh, restored tab, second tab, machine waking from sleep — all the
      // same question, all answered by asking the server, never by redialing.
      call.reconcile().catch(() => undefined);
    }, 0);

    const leave = () => {
      ownerAudio.current?.stop();
      // Best effort only. V03's cutoff is what bounds the spend.
      call.releaseOnUnload().catch(() => undefined);
    };
    window.addEventListener("pagehide", leave);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", leave);
      ownerAudio.current?.stop();
      call.dispose();
      callRef.current = null;
    };
  }, [deviceId, session.accessToken, session.userId]);

  const refreshQuote = snapshot?.phase === "ended" || snapshot?.phase === "failed";
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setHistoryError(null);
      setRefreshing(true);
      listCalls(20, currency)
        .then(({ attempts, personal_balance: balance }) => {
          if (cancelled) return;
          setHistory(attempts);
          setAvailable(balance?.currency === currency ? balance.available_amount : null);
        })
        .catch((caught) => {
          if (cancelled) return;
          setAvailable(null);
          setHistoryError(failureCodeFor(caught));
        })
        .finally(() => { if (!cancelled) setRefreshing(false); });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [refreshQuote, refreshKey, currency]);
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!destination.startsWith("+") || destination.length < 7) {
        setPricing(false);
        setEligibility(null);
        setEligibilityError(null);
        return;
      }
      setPricing(true);
      setEligibility(null);
      setEligibilityError(null);
      priceDestination();
    }, 0);

    function priceDestination() {
      ownerQuote(session.accessToken, destination, currency)
        .then(offer => offer ?? getEligibility({ destination, currency, requestedSeconds }))
        .then((view) => {
          if (cancelled) return;
          if (view.currency !== currency || view.destination_e164 !== destination) {
            setEligibilityError("quote_changed");
            return;
          }
          if (
            !Number.isSafeInteger(view.max_seconds) ||
            view.max_seconds < MIN_CALL_SECONDS ||
            view.max_seconds > requestedSeconds
          ) {
            setEligibilityError("invalid_duration");
            return;
          }
          setEligibility(view);
        })
        .catch((caught) => {
          if (!cancelled) {
            setEligibility(null);
            setEligibilityError(failureCodeFor(caught));
          }
        })
        .finally(() => {
          if (!cancelled) setPricing(false);
        });
    }

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [destination, requestedSeconds, refreshQuote, refreshKey, currency, session.accessToken]);

  const live =
    snapshot !== null &&
    ["preparing", "connecting", "ringing", "answered"].includes(snapshot.phase);
  // While a quote is visible, use the funds the server used to price it.
  const amount = eligibility?.currency === currency ? eligibility.available_amount : available;
  const callable =
    !micChecking &&
    !live &&
    !pricing &&
    deviceId !== null &&
    support === "supported" &&
    destination.startsWith("+") &&
    destination.length > 6 &&
    eligibility !== null &&
    eligibility.currency === currency &&
    eligibility.destination_e164 === destination &&
    snapshot?.attemptId == null &&
    eligibility.route_enabled &&
    eligibility.fundable;

  const failureCode =
    deviceId === null
      ? "device_identity_unavailable"
      : support === "insecure_context"
      ? "insecure_context"
      : support === "unsupported"
        ? "browser_unsupported"
        : snapshot?.phase === "failed"
          ? snapshot.failureCode
          : null;

  return (
    <main className="dashboard-shell">
      <section className={`manifest-card wide-card ${styles.panel}`}>
        <div className={`page-heading ${styles.heading}`}>
          <div>
            <p className="eyebrow">{t("title")}</p>
            <h1>{t("subtitle")}</h1>
          </div>
          <div className={styles.actions}>
            <LocaleSwitcher />
            <button
              type="button"
              data-testid="calls-sign-out"
              onClick={() => {
                ownerAudio.current?.stop();
                const call = callRef.current;
                if (!call) {
                  onSignOut();
                  return;
                }
                call.hangup("signed_out").finally(onSignOut);
              }}
            >
              {t("signIn.signOut")}
            </button>
          </div>
        </div>

        {/* Who pays, stated before the call rather than discovered after it. */}
        <section className={styles.personal} data-testid="calls-personal">
          <div className={styles.actions}>
            <h2>{t("personal.heading")}</h2>
            {!live && (
              <>
                <div role="group" aria-label={t("personal.currency")} className={styles.currencies}>
                  {CURRENCIES.map(code => (
                    <button type="button" key={code} aria-pressed={currency === code}
                      disabled={snapshot?.attemptId != null}
                      onClick={() => {
                        if (code === currency) return;
                        if (confirmation.current?.open) confirmation.current.close();
                        setEligibility(null);
                        setEligibilityError(null);
                        setAvailable(null);
                        setRefreshing(true);
                        setCurrency(code);
                      }}>{code}</button>
                  ))}
                </div>
                <span role="status">
                  {refreshing && !eligibility ? t("personal.loading") : amount != null ? (
                    <strong className={styles.amount} data-testid="personal-available">
                      {t("preview.available", {amount, currency})}
                    </strong>
                  ) : t("personal.unavailable")}
                </span>
                <button type="button" disabled={refreshing || pricing}
                  onClick={() => {
                    setEligibility(null);
                    setRefreshing(true);
                    setRefreshKey(key => key + 1);
                  }}>
                  {t("personal.refresh")}
                </button>
              </>
            )}
          </div>
          <p>{t("personal.body")} {!live && t("personal.topUps")}</p>
          {!live && currency === "USD" && <TopUpPreview />}
          {!live && <div className={styles.actions}>
            <a href="#microphone" onClick={() => {
              const panel = document.querySelector<HTMLDetailsElement>("#microphone");
              if (panel) panel.open = true;
            }}>{t("input.title")}</a>
            <a href="/audio-test.html">{t("personal.testAudio")}</a>
          </div>}
        </section>

        {live && snapshot ? (
          <section data-testid="calls-in-progress" aria-live="polite">
            <p data-testid="calls-phase">{t(`phase.${snapshot.phase}`)}</p>
            {usingOwnerAudio && (
              <>
                {snapshot.phase === "preparing" && <p>{t("input.prompt")}</p>}
                <InputMeter level={micLevel} />
                {snapshot.phase === "answered" && <p>{t(`input.${uplink}`)}</p>}
              </>
            )}
            <p>{snapshot.destinationE164}</p>
            <p>
              {snapshot.identityE164
                ? t("preview.identity", { number: snapshot.identityE164 })
                : t("preview.identityUnknown")}
            </p>
            {snapshot.maxChargeAmount && snapshot.currency && snapshot.maxSeconds && (
              <p>{t("preview.maximum", {
                amount: snapshot.maxChargeAmount, currency: snapshot.currency,
                duration: durationLabel(snapshot.maxSeconds),
              })}</p>
            )}
            {snapshot.phase === "answered" && snapshot.answeredAt !== null &&
              Number.isFinite(snapshot.answeredAt) && (
                <>
                  <TalkTimer key={snapshot.attemptId} answeredAt={snapshot.answeredAt} />
                  <p>{t("elapsed.estimate")}</p>
                </>
              )}
            <p data-testid="calls-unload-note">{t("unsupported.leaving")}</p>
            <div>
              <button
                type="button"
                data-testid="calls-mute"
                aria-pressed={snapshot.muted}
                onClick={() => {
                  if (ownerAudio.current) return ownerAudio.current.mute(!snapshot.muted);
                  callRef.current?.setMuted(!snapshot.muted).catch(() => undefined);
                }}
              >
                {snapshot.muted ? t("action.unmute") : t("action.mute")}
              </button>
              <button
                type="button"
                data-testid="calls-hang-up"
                onClick={() => {
                  if (ownerAudio.current) return ownerAudio.current.stop();
                  callRef.current
                    ?.hangup()
                    .catch(() => undefined);
                }}
              >
                {t("action.hangUp")}
              </button>
            </div>
            {!usingOwnerAudio && <div className={styles.keypad} role="group" aria-label={t("action.keypad")}>
              {DIGITS.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  data-testid={`calls-dtmf-${digit}`}
                  onClick={() => {
                    callRef.current?.sendDigit(digit).catch(() => undefined);
                  }}
                >
                  {digit}
                </button>
              ))}
            </div>}
          </section>
        ) : (
          <section className={styles.setup} data-testid="calls-setup">
            <PhonePad value={destination} onChange={setDestination} disabled={!callable}
              onCall={() => confirmation.current?.showModal()} />
            <div className={styles.summary}>
              <InputCheck choice={micChoice} onChoice={setMicChoice} onBusy={setMicChecking} />
              <label htmlFor="calls-duration">{t("preview.limit")}</label>
              <select
                id="calls-duration"
                data-testid="calls-duration"
                aria-describedby="calls-duration-note"
                value={requestedSeconds}
                onChange={(event) => {
                  setEligibility(null);
                  setRequestedSeconds(Number(event.target.value));
                }}
              >
                <option value={MIN_CALL_SECONDS}>{durationLabel(MIN_CALL_SECONDS)}</option>
                {[1, 3, 5, 10, 15, 30, 60].map(minutes => (
                  <option key={minutes} value={minutes * 60}>
                    {t("preview.minutes", { minutes })}
                  </option>
                ))}
              </select>
              <p id="calls-duration-note">{t("preview.ringing")}</p>
              <section className={styles.preview} data-testid="calls-preview" aria-live="polite">
                <h2>{t("preview.heading")}</h2>
                {pricing ? (
                  <p>{t("preview.pricing")}</p>
                ) : eligibilityError ? (
                  <p data-testid="calls-preview-error">
                    {eligibilityError === "invalid_duration"
                      ? t("preview.durationMismatch")
                      : t("preview.unavailable")}
                  </p>
                ) : eligibility ? (
                  <>
                    <p data-testid="calls-rate">
                      {t("preview.rate", {
                        amount: eligibility.rate_per_minute_amount,
                        currency: eligibility.currency,
                      })}
                    </p>
                    <p>
                      {t("preview.maximum", {
                        amount: eligibility.max_charge_amount,
                        currency: eligibility.currency,
                        duration: durationLabel(eligibility.max_seconds),
                      })}
                    </p>
                    <p data-testid="calls-identity">
                      {t("preview.identity", { number: eligibility.identity_e164 })}
                    </p>
                    {!eligibility.route_enabled ? (
                      <p data-testid="calls-route-disabled">{t("preview.routeDisabled")}</p>
                    ) : null}
                    {eligibility.route_enabled && !eligibility.fundable ? (
                      <p role="status" data-testid="calls-not-fundable">{t("preview.notFundable")}</p>
                    ) : null}
                  </>
                ) : (
                  <p>{t("destination.hint")}</p>
                )}
              </section>

              <dialog ref={confirmation} className={styles.confirm} data-testid="calls-confirmation"
                aria-labelledby="confirm-call-title">
                <h2 id="confirm-call-title">{t("action.confirmCall")}</h2>
                {eligibility && (
                  <>
                    {eligibility.transport === "owner-media" && <p>{t("preview.ownerPilot")}</p>}
                    <p dir="ltr"><strong>{eligibility.destination_e164}</strong></p>
                    <p>{t("preview.maximum", {
                      amount: eligibility.max_charge_amount,
                      currency: eligibility.currency,
                      duration: durationLabel(eligibility.max_seconds),
                    })}</p>
                  </>
                )}
                <div>
                  <button type="button" onClick={() => confirmation.current?.close()}>
                    {t("action.cancelCall")}
                  </button>
                  <button type="button" disabled={!callable} onClick={() => {
                    if (!eligibility || !callable) return;
                    confirmation.current?.close();
                    if (eligibility.transport === "owner-media") {
                      if (ownerAudio.current) return;
                      setUplink("pending");
                      setUsingOwnerAudio(true);
                      const audio = new OwnerAudio(session.accessToken, eligibility, next => {
                        setSnapshot(next);
                        if (next.phase === "ended" || next.phase === "failed") {
                          ownerAudio.current = null;
                          setUsingOwnerAudio(false);
                          setEligibility(null);
                          setRefreshKey(k => k + 1);
                        }
                      }, micChoice, setMicLevel, setUplink);
                      ownerAudio.current = audio;
                      void audio.start();
                      return;
                    }
                    callRef.current?.place(
                      destination, eligibility.max_seconds, eligibility.max_charge_amount, currency,
                    ).catch(() => undefined);
                  }}>{t("action.call")}</button>
                </div>
              </dialog>
            </div>
          </section>
        )}

        {failureCode ? (
          <section data-testid="calls-failure" role="alert">
            <p>{messageFor(t, failureCode)}</p>
            {snapshot?.attemptId && <button
              type="button"
              data-testid="calls-retry"
              onClick={() => {
                callRef.current?.retry().catch(() => undefined);
              }}
            >
              {t("action.retry")}
            </button>}
          </section>
        ) : null}

        <section className={styles.history} data-testid="calls-history">
          <h2>{t("history.heading")}</h2>
          {historyError ? (
            <p>{t("history.error")}</p>
          ) : history.length === 0 ? (
            <p>{t("history.empty")}</p>
          ) : (
            <ul>
              {history.map((attempt) => (
                <li key={attempt.attempt_id} data-testid={`calls-row-${attempt.attempt_id}`}>
                  <span>{attempt.destination_e164}</span>
                  <span data-testid={`calls-cost-${attempt.attempt_id}`}>
                    {/* A missing charge is "not settled yet", never zero. */}
                    {attempt.charge === null
                      ? attempt.answered_at === null
                        ? t("history.unanswered")
                        : t("history.costPending")
                      : attempt.charge.is_final
                        ? t("history.cost", {
                            amount: attempt.charge.amount,
                            currency: attempt.charge.currency,
                          })
                        : t("history.costProvisional", {
                            amount: attempt.charge.amount,
                            currency: attempt.charge.currency,
                          })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </section>
    </main>
  );
}

/** Unknown codes fall back rather than rendering a raw key at somebody. */
function messageFor(t: ReturnType<typeof useTranslations>, code: string): string {
  const key = `failure.${code}`;
  const message = t(key);
  return message === key ? t("failure.generic") : message;
}
