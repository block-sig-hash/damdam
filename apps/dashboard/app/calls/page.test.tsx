import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@/test-utils";
import CallsPage from "./page";
import type { AttemptView, EligibilityView } from "@/lib/callingClient";

/**
 * The consumer calling area at the boundary (US-48, AC-48.1 to AC-48.3).
 *
 * The claim being defended is that this page is reachable by a personal
 * account with no organization, and by **nothing else in this app**. The
 * dashboard already holds an operator token and an admin token; neither opens
 * this page, and the tests below assert that by putting those tokens in storage
 * and checking that the visitor is still asked to sign in.
 */

vi.mock("@/lib/callingClient", async () => {
  const actual = await vi.importActual<typeof import("@/lib/callingClient")>(
    "@/lib/callingClient",
  );
  return {
    ...actual,
    getEligibility: vi.fn(),
    listCalls: vi.fn(),
    authorizeCall: vi.fn(),
    startCall: vi.fn(),
    stopCall: vi.fn(),
    getCall: vi.fn(),
    issueClientSession: vi.fn(),
  };
});

vi.mock("@/lib/consumerAuth", () => ({
  requestConsumerSignIn: vi.fn(async () => undefined),
  confirmConsumerSignIn: vi.fn(async () => undefined),
}));

const client = await import("@/lib/callingClient");
const auth = await import("@/lib/consumerAuth");
const getEligibility = vi.mocked(client.getEligibility);
const listCalls = vi.mocked(client.listCalls);
const getCall = vi.mocked(client.getCall);
const authorizeCall = vi.mocked(client.authorizeCall);

const ELIGIBILITY: EligibilityView = {
  destination_e164: "+441632960011",
  destination_country: "GB",
  destination_kind: "fixed",
  identity_e164: "+2348000000001",
  currency: "USD",
  max_seconds: 30,
  max_charge_amount: "60.00",
  rate_per_minute_amount: "120.00",
  setup_amount: "0.00",
  available_amount: "5000.00",
  fundable: true,
  route_enabled: true,
};

const ATTEMPT: AttemptView = {
  attempt_id: "attempt-1",
  state: "answered",
  destination_e164: "+441632960011",
  destination_country: "GB",
  identity_e164: "+2348000000001",
  currency: "NGN",
  max_seconds: 600,
  max_charge_amount: "1200.00",
  expires_at: "2026-09-13T12:10:00Z",
  created_at: "2026-09-13T12:00:00Z",
  answered_at: "2026-09-13T12:00:10Z",
  ended_at: null,
  end_reason: null,
  organization_id: null,
  charge: null,
};

function signInAsConsumer() {
  window.sessionStorage.setItem("damdam_consumer_access_token", "consumer-token");
  window.sessionStorage.setItem("damdam_consumer_user_id", "user-1");
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn() },
  });
  getEligibility.mockResolvedValue(ELIGIBILITY);
  listCalls.mockResolvedValue({ attempts: [] });
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe("AC-48.1 — who can open the calling area", () => {
  it("a personal account with no organization reaches the call surface", async () => {
    signInAsConsumer();

    render(<CallsPage />);

    await waitFor(() => expect(screen.getByTestId("calls-setup")).toBeTruthy());
    // Nothing on this path consulted a membership, an entitlement or a line.
    expect(screen.getByTestId("calls-personal")).toBeTruthy();
  });

  it("an organization operator token does not open it", async () => {
    // The token this app stores after `loginHTO`. It authorizes /home; it must
    // authorize nothing here.
    window.localStorage.setItem("hto_access_token", "operator-token");

    render(<CallsPage />);

    await waitFor(() => expect(screen.getByTestId("calls-email")).toBeTruthy());
    expect(screen.queryByTestId("calls-setup")).toBeNull();
  });

  it("an internal admin token does not open it", async () => {
    window.localStorage.setItem("admin_access_token", "admin-token");

    render(<CallsPage />);

    await waitFor(() => expect(screen.getByTestId("calls-email")).toBeTruthy());
    expect(screen.queryByTestId("calls-setup")).toBeNull();
    expect(listCalls).not.toHaveBeenCalled();
  });

  it("signing out clears the scoped data, including the remembered call", async () => {
    signInAsConsumer();
    window.sessionStorage.setItem(
      "damdam_consumer_active_call:user-1",
      "attempt-1",
    );
    render(<CallsPage />);
    await waitFor(() => expect(screen.getByTestId("calls-setup")).toBeTruthy());

    fireEvent.click(screen.getByTestId("calls-sign-out"));

    await waitFor(() => expect(screen.getByTestId("calls-email")).toBeTruthy());
    // Leaving the attempt id behind would let the next person on this browser
    // reconcile — and be shown the cost of — somebody else's call.
    expect(
      window.sessionStorage.getItem("damdam_consumer_active_call:user-1"),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem("damdam_consumer_access_token"),
    ).toBeNull();
  });
});

describe("AC-48.2 — a browser cannot bypass the server's controls", () => {
  it("a reloaded tab reconciles the live attempt instead of dialling again", async () => {
    signInAsConsumer();
    window.sessionStorage.setItem(
      "damdam_consumer_active_call:user-1",
      "attempt-1",
    );
    getCall.mockResolvedValue(ATTEMPT);

    render(<CallsPage />);

    await waitFor(() =>
      expect(getCall).toHaveBeenCalledWith("attempt-1", "consumer-token"),
    );
    // The durable attempt is the truth. A second dial would be a second charge
    // for one thing the customer did once.
    expect(authorizeCall).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByTestId("calls-in-progress")).toBeTruthy(),
    );
  });

  it("tells the caller that closing the tab is not what ends the call", async () => {
    signInAsConsumer();
    window.sessionStorage.setItem(
      "damdam_consumer_active_call:user-1",
      "attempt-1",
    );
    getCall.mockResolvedValue(ATTEMPT);

    render(<CallsPage />);

    await waitFor(() =>
      expect(screen.getByTestId("calls-unload-note")).toBeTruthy(),
    );
  });

  it("keeps the call button unusable while the route is switched off", async () => {
    signInAsConsumer();
    getEligibility.mockResolvedValue({ ...ELIGIBILITY, route_enabled: false });
    render(<CallsPage />);
    await waitFor(() => expect(screen.getByTestId("calls-setup")).toBeTruthy());

    fireEvent.change(screen.getByTestId("calls-destination"), {
      target: { value: "+441632960011" },
    });

    await waitFor(() =>
      expect(screen.getByTestId("calls-route-disabled")).toBeTruthy(),
    );
    expect(screen.getByTestId("calls-place")).toHaveProperty("disabled", true);
  });

  it("keeps the call button unusable when the balance cannot fund it", async () => {
    signInAsConsumer();
    getEligibility.mockResolvedValue({ ...ELIGIBILITY, fundable: false });
    render(<CallsPage />);
    await waitFor(() => expect(screen.getByTestId("calls-setup")).toBeTruthy());

    fireEvent.change(screen.getByTestId("calls-destination"), {
      target: { value: "+441632960011" },
    });

    await waitFor(() =>
      expect(screen.getByTestId("calls-not-fundable")).toBeTruthy(),
    );
    expect(screen.getByTestId("calls-place")).toHaveProperty("disabled", true);
  });
});

describe("AC-48.3 — what the surface says", () => {
  it("prices a destination without committing anything", async () => {
    signInAsConsumer();
    render(<CallsPage />);
    await waitFor(() => expect(screen.getByTestId("calls-setup")).toBeTruthy());

    fireEvent.change(screen.getByTestId("calls-destination"), {
      target: { value: "+441632960011" },
    });

    await waitFor(() => expect(screen.getByTestId("calls-rate")).toBeTruthy());
    expect(screen.getByTestId("calls-identity")).toHaveTextContent(
      "They will see +2348000000001",
    );
    // Eligibility holds no money and writes no attempt, so editing a number
    // must not move a balance.
    expect(authorizeCall).not.toHaveBeenCalled();
  });

  it("does not place a new destination using the previous destination's quote", async () => {
    signInAsConsumer();
    render(<CallsPage />);
    await waitFor(() => expect(screen.getByTestId("calls-setup")).toBeTruthy());
    fireEvent.change(screen.getByTestId("calls-destination"), {
      target: { value: "+441632960011" },
    });
    await waitFor(() => expect(screen.getByTestId("calls-rate")).toBeTruthy());

    getEligibility.mockReturnValueOnce(new Promise(() => undefined));
    fireEvent.change(screen.getByTestId("calls-destination"), {
      target: { value: "+33123456789" },
    });
    await waitFor(() =>
      expect(screen.getByText("Working out the rate…")).toBeTruthy(),
    );

    expect(screen.getByTestId("calls-place")).toHaveProperty("disabled", true);
  });

  it("builds a number from the keypad and can correct it", async () => {
    signInAsConsumer();
    render(<CallsPage />);
    await waitFor(() => expect(screen.getByTestId("calls-setup")).toBeTruthy());

    fireEvent.click(screen.getByTestId("calls-digit-4"));
    fireEvent.click(screen.getByTestId("calls-digit-4"));
    fireEvent.click(screen.getByTestId("calls-backspace"));

    expect(screen.getByTestId("calls-destination")).toHaveProperty("value", "4");
  });

  it("never renders a missing cost as zero", async () => {
    signInAsConsumer();
    listCalls.mockResolvedValue({ attempts: [
      {
        ...ATTEMPT,
        attempt_id: "settled",
        state: "ended",
        charge: {
          amount: "480.00",
          currency: "NGN",
          billable_seconds: 240,
          setup_amount: "0.00",
          usage_amount: "480.00",
          is_final: true,
          settled_at: "2026-09-13T12:05:00Z",
        },
      },
      { ...ATTEMPT, attempt_id: "pending", state: "ended", charge: null },
      {
        ...ATTEMPT,
        attempt_id: "unanswered",
        state: "ended",
        answered_at: null,
        charge: null,
      },
    ] });

    render(<CallsPage />);

    await waitFor(() =>
      expect(screen.getByTestId("calls-cost-settled").textContent).toBe(
        "480.00 NGN",
      ),
    );
    expect(screen.getByTestId("calls-cost-pending").textContent).toBe(
      "Cost still being worked out",
    );
    expect(screen.getByTestId("calls-cost-unanswered").textContent).toBe(
      "Not answered",
    );
  });

  it("signs a consumer in by proving control of a mailbox", async () => {
    render(<CallsPage />);
    await waitFor(() => expect(screen.getByTestId("calls-email")).toBeTruthy());

    fireEvent.change(screen.getByTestId("calls-email"), {
      target: { value: "someone@example.test" },
    });
    fireEvent.click(screen.getByTestId("calls-send-code"));

    await waitFor(() => expect(screen.getByTestId("calls-code-sent")).toBeTruthy());
    expect(auth.requestConsumerSignIn).toHaveBeenCalledWith(
      "someone@example.test",
      "en",
    );
  });

  it("requests the sign-in message in the selected locale", async () => {
    window.localStorage.setItem("damdam_locale", "fr");
    render(<CallsPage />);
    await waitFor(() => expect(screen.getByTestId("calls-email")).toBeTruthy());
    fireEvent.change(screen.getByTestId("calls-email"), {
      target: { value: "someone@example.test" },
    });

    fireEvent.click(screen.getByTestId("calls-send-code"));

    await waitFor(() =>
      expect(auth.requestConsumerSignIn).toHaveBeenCalledWith(
        "someone@example.test",
        "fr",
      ),
    );
  });

  it("is reachable by keyboard alone", async () => {
    signInAsConsumer();
    render(<CallsPage />);
    await waitFor(() => expect(screen.getByTestId("calls-setup")).toBeTruthy());

    // Every control is a real button or input, so the tab order reaches all of
    // them. A div with an onClick would pass a click test and fail this one:
    // it would never appear in this query.
    const focusable = document.querySelectorAll("button, input, select, a[href]");
    expect(focusable.length).toBeGreaterThan(12);
    for (const element of focusable) {
      expect(element.getAttribute("tabindex")).not.toBe("-1");
    }
  });
});

it("starts at 30 seconds and quotes that limit before confirmation", async () => {
  signInAsConsumer();
  render(<CallsPage />);
  expect(await screen.findByTestId("calls-duration")).toHaveValue("30");
  fireEvent.change(screen.getByTestId("calls-destination"), {
    target: { value: ELIGIBILITY.destination_e164 },
  });
  await screen.findByTestId("calls-rate");
  expect(getEligibility).toHaveBeenLastCalledWith({
    destination: ELIGIBILITY.destination_e164, currency: "USD", requestedSeconds: 30,
  });
  expect(screen.getByTestId("calls-preview")).toHaveTextContent("60.00 USD for 30 seconds");
  expect(authorizeCall).not.toHaveBeenCalled();
});

it.each([0, 29, 30.5, 600])("rejects a mismatched %s-second pilot quote", async (seconds) => {
  signInAsConsumer();
  getEligibility.mockResolvedValueOnce({ ...ELIGIBILITY, max_seconds: seconds });
  render(<CallsPage />);
  fireEvent.change(await screen.findByTestId("calls-destination"), {
    target: { value: ELIGIBILITY.destination_e164 },
  });
  expect(await screen.findByTestId("calls-preview-error")).toHaveTextContent("time limit");
  expect(screen.getByTestId("calls-place")).toBeDisabled();
  expect(authorizeCall).not.toHaveBeenCalled();
});

it("refreshes the maximum and available funds for a shorter call", async () => {
  signInAsConsumer();
  getEligibility.mockResolvedValueOnce({
    ...ELIGIBILITY, max_seconds: 600, max_charge_amount: "1200.00",
  });
  render(<CallsPage />);
  fireEvent.change(await screen.findByTestId("calls-duration"), { target: {value:"600"} });
  fireEvent.change(await screen.findByTestId("calls-destination"), {
    target: { value: ELIGIBILITY.destination_e164 },
  });
  await screen.findByTestId("calls-rate");
  expect(screen.getByTestId("calls-preview")).toHaveTextContent("1200.00 USD for 10 min");
  getEligibility.mockResolvedValueOnce({
    ...ELIGIBILITY, max_seconds: 60, max_charge_amount: "120.00",
  });
  fireEvent.change(screen.getByTestId("calls-duration"), { target: {value:"60"} });
  await waitFor(() => expect(getEligibility).toHaveBeenLastCalledWith({
    destination: ELIGIBILITY.destination_e164, currency: "USD", requestedSeconds: 60,
  }));
  await waitFor(() =>
    expect(screen.getByTestId("calls-preview").textContent).toContain("120.00 USD"),
  );
  expect(authorizeCall).not.toHaveBeenCalled();
});

it("places a handset under the keys and requires confirmation before connecting", async () => {
  signInAsConsumer();
  render(<CallsPage />);
  fireEvent.change(await screen.findByTestId("calls-destination"), {
    target: { value: ELIGIBILITY.destination_e164 },
  });
  await screen.findByTestId("calls-rate");
  const call = screen.getByTestId("calls-place");
  expect(call.querySelector("svg")).toBeTruthy();
  expect(call.parentElement?.contains(screen.getByTestId("calls-backspace"))).toBe(true);
  const open = vi.fn();
  const dialog = screen.getByTestId("calls-confirmation");
  Object.assign(dialog, {showModal: open});
  fireEvent.click(call);
  expect(open).toHaveBeenCalledOnce();
  expect(dialog.textContent).toContain("60.00 USD for 30 seconds");
  expect(authorizeCall).not.toHaveBeenCalled();
});

it.each(["ringing", "answered"])("shows only confirmed talk time for a %s attempt", async (state) => {
  signInAsConsumer();
  window.sessionStorage.setItem("damdam_consumer_active_call:user-1", ATTEMPT.attempt_id);
  vi.mocked(client.getCall).mockResolvedValueOnce({
    ...ATTEMPT, state,
    answered_at: state === "answered" ? new Date(Date.now() - 8000).toISOString() : null,
  });
  render(<CallsPage />);
  await screen.findByText(state === "answered" ? "On the call" : "Ringing…");
  if (state === "answered") {
    expect(screen.getByRole("timer")).toHaveTextContent("00:08");
  } else {
    expect(screen.queryByRole("timer")).toBeNull();
  }
});

it("shows available personal credit before typing a number, without requesting a quote", async () => {
  signInAsConsumer();
  listCalls.mockResolvedValueOnce({
    attempts: [],
    personal_balance: {currency: "USD", available_amount: "93.12"},
  });
  render(<CallsPage />);
  expect(await screen.findByTestId("personal-available")).toHaveTextContent("93.12 USD");
  expect(getEligibility).not.toHaveBeenCalled();
  expect(authorizeCall).not.toHaveBeenCalled();
  expect(screen.getByTestId("calls-personal")).toHaveTextContent("Top-ups are unavailable");
});

it("never treats an unavailable balance as zero and can refresh it", async () => {
  signInAsConsumer();
  listCalls.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
    attempts: [],
    personal_balance: {currency: "USD", available_amount: "0.00"},
  });
  render(<CallsPage />);
  await screen.findByText("Balance unavailable");
  expect(screen.queryByTestId("personal-available")).toBeNull();
  fireEvent.click(screen.getByRole("button", {name: "Refresh balance"}));
  expect(await screen.findByTestId("personal-available")).toHaveTextContent("0.00 USD");
});

describe("personal wallet currency", () => {
  it("defaults to USD and previews fixed top-ups without charging or changing the balance", async () => {
    signInAsConsumer();
    listCalls.mockResolvedValue({attempts: [], personal_balance: {currency:"USD", available_amount:"3.50"}});
    render(<CallsPage />);
    await screen.findByTestId("personal-available");
    expect(listCalls).toHaveBeenCalledWith(20, "USD");
    fireEvent.click(screen.getByRole("button", {name: "Preview top-up"}));
    for (const amount of [10,20,50,100]) {
      fireEvent.click(screen.getByRole("radio", {name: "$"+amount}));
      expect(screen.getByTestId("top-up-summary")).toHaveTextContent(amount+" USD");
    }
    expect(screen.getByTestId("personal-available")).toHaveTextContent("3.50 USD");
    expect(authorizeCall).not.toHaveBeenCalled();
    expect(listCalls).toHaveBeenCalledTimes(1);
    expect(getEligibility).not.toHaveBeenCalled();
  });

  it("clears the old balance and quote and prices the same number in NGN", async () => {
    signInAsConsumer();
    listCalls.mockResolvedValueOnce({attempts: [], personal_balance: {currency:"USD", available_amount:"5.00"}});
    render(<CallsPage />);
    fireEvent.change(await screen.findByTestId("calls-destination"), {target:{value:ELIGIBILITY.destination_e164}});
    await screen.findByTestId("calls-rate");
    getEligibility.mockResolvedValueOnce({...ELIGIBILITY, currency:"NGN", available_amount:"50.00", fundable:false});
    fireEvent.click(screen.getByRole("button", {name:"NGN"}));
    expect(screen.queryByTestId("calls-rate")).toBeNull();
    expect(screen.queryByTestId("personal-available")).toBeNull();
    expect(screen.getByTestId("calls-place")).toBeDisabled();
    expect(await screen.findByTestId("calls-rate")).toHaveTextContent("120.00 NGN");
    expect(listCalls).toHaveBeenLastCalledWith(20,"NGN");
    expect(getEligibility).toHaveBeenLastCalledWith({destination:ELIGIBILITY.destination_e164,currency:"NGN",requestedSeconds:30});
    expect(screen.getByTestId("personal-available")).toHaveTextContent("50.00 NGN");
    expect(screen.queryByRole("button",{name:"Preview top-up"})).toBeNull();
  });

  it("rejects both a balance and quote returned for the wrong currency", async () => {
    signInAsConsumer();
    listCalls.mockResolvedValue({attempts: [], personal_balance:{currency:"NGN",available_amount:"99.00"}});
    getEligibility.mockResolvedValueOnce({...ELIGIBILITY, currency:"NGN"});
    render(<CallsPage />);
    fireEvent.change(await screen.findByTestId("calls-destination"), {target:{value:ELIGIBILITY.destination_e164}});
    await screen.findByTestId("calls-preview-error");
    expect(screen.queryByTestId("personal-available")).toBeNull();
    expect(screen.getByTestId("calls-place")).toBeDisabled();
  });
});

it("ignores late USD quotes and balance responses after switching to NGN", async () => {
  signInAsConsumer();
  let lateBalance!: (balance: Awaited<ReturnType<typeof client.listCalls>>) => void;
  let lateQuote!: (quote: EligibilityView) => void;
  listCalls.mockReturnValueOnce(new Promise(resolve => { lateBalance = resolve; }))
    .mockResolvedValueOnce({attempts: [], personal_balance:{currency:"NGN",available_amount:"15.00"}});
  getEligibility.mockReturnValueOnce(new Promise(resolve => {lateQuote = resolve;}))
    .mockRejectedValueOnce(new Error("no rate"));
  render(<CallsPage />);
  fireEvent.change(await screen.findByTestId("calls-destination"), {target:{value:ELIGIBILITY.destination_e164}});
  await waitFor(() => expect(getEligibility).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button", {name:"NGN"}));
  await screen.findByTestId("calls-preview-error");
  await screen.findByTestId("personal-available");
  await act(async () => {
    lateQuote(ELIGIBILITY);
    lateBalance({attempts: [], personal_balance:{currency:"USD",available_amount:"120.00"}});
  });
  expect(screen.getByTestId("personal-available")).toHaveTextContent("15.00 NGN");
  expect(screen.queryByTestId("calls-rate")).toBeNull();
  expect(screen.getByTestId("calls-place")).toBeDisabled();
});
