import { defaultMic, DialMicrophone, micFailure, SpeechGate, type MicChoice } from "./dialMicrophone";
import type { EligibilityView } from "../callingClient";
import type { CallSnapshot } from "./session";

export async function ownerQuote(token: string, destination: string, currency: string) {
  if (location.hostname !== "app.damdam.tel" || currency !== "USD" ||
      !/^\+234\d{10}$/.test(destination)) return null;
  const response = await fetch("/v1/owner/quote", {
    method: "POST", cache: "no-store", redirect: "error",
    headers: {"Content-Type":"application/json", Authorization: "Bearer " + token},
    body: JSON.stringify({destination}),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Pilot unavailable");
  const data: EligibilityView = await response.json();
  if (data.transport !== "owner-media" || data.destination_e164 !== destination ||
      data.currency !== "USD" || data.max_charge_amount !== "0.50" ||
      data.rate_per_minute_amount !== "0.50" || data.max_seconds !== 30) {
    throw new Error("Pilot quote changed");
  }
  return data;
}

export type Uplink = "pending" | "forwarded" | "acknowledged";

export class OwnerAudio {
  private socket?: WebSocket;
  private microphone = new DialMicrophone();
  private finished = false;
  private deadline = 0;
  private state: CallSnapshot;

  constructor(private token: string, offer: EligibilityView,
    private render: (state: CallSnapshot) => void,
    private choice: MicChoice = defaultMic, private onLevel?: (level: number) => void,
    private onUplink?: (stage: Uplink) => void) {
    this.state = { phase: "preparing", attemptId: null, destinationE164: offer.destination_e164,
      identityE164: offer.identity_e164, currency: offer.currency, maxSeconds: offer.max_seconds,
      maxChargeAmount: offer.max_charge_amount, startedAt: null, answeredAt: null,
      muted: false, failureCode: null, endReason: null, charge: null };
  }

  private update(change: Partial<CallSnapshot>) {
    this.state = {...this.state, ...change};
    this.render(this.state);
  }

  async start() {
    this.render(this.state);
    const gate = new SpeechGate();
    let frameCount = 0;
    this.deadline = window.setTimeout(() => this.stop("microphone_unavailable"), 45000);
    try {
      await this.microphone.open(this.choice, (frame, level) => {
        if (this.finished) return;
        if (++frameCount % 4 === 0) this.onLevel?.(level);
        if (this.state.phase === "preparing" && this.microphone.active && gate.add(level)) {
          window.clearTimeout(this.deadline);
          this.connect();
          return;
        }
        const ws = this.socket;
        if (this.state.phase === "answered" && ws?.readyState === 1 &&
            ws.bufferedAmount < 800) ws.send(frame);
      }, () => this.stop("microphone_unavailable"));
      if (!this.finished && this.state.phase === "preparing") {
        window.clearTimeout(this.deadline);
        this.deadline = window.setTimeout(() => this.stop("microphone_silent"), 10000);
      }
    } catch (error) {
      this.stop(micFailure(error));
    }
  }

  private connect() {
    try {
      this.deadline = window.setTimeout(() => this.stop("call_failed"), 15000);
      const ws = this.socket = new WebSocket("wss://app.damdam.tel/v1/owner/audio");
      ws.binaryType = "arraybuffer";
      this.update({phase: "connecting"});
      ws.onopen = () => {
        if (this.finished) return;
        if (!this.microphone.active) return this.stop("microphone_silent");
        window.clearTimeout(this.deadline);
        this.deadline = window.setTimeout(() => this.stop("call_failed"), 135000);
        ws.send(JSON.stringify({token: this.token, destination: this.state.destinationE164,
          amount: "0.50", seconds: 30, action: "dial"}));
      };
      ws.onmessage = ({data}) => {
        if (this.finished) return;
        if (data instanceof ArrayBuffer) {
          if (this.state.phase === "answered") this.microphone.play(data);
          return;
        }
        try {
          const msg = JSON.parse(data);
          if (msg.phase === "ringing") {
            this.update({phase: "ringing", attemptId: msg.id, startedAt: Date.now()});
          } else if (msg.phase === "answered" && Number.isFinite(msg.elapsed)) {
            this.update({phase: "answered", answeredAt: Date.now() - msg.elapsed});
          } else if (msg.phase === "media_error") {
            this.stop("media_error");
          } else if (this.state.phase === "answered" &&
              (msg.phase === "forwarded" || msg.phase === "acknowledged")) {
            this.onUplink?.(msg.phase);
          } else this.stop(msg.phase === "ended" ? undefined : "call_failed");
        } catch { this.stop("call_failed"); }
      };
      ws.onclose = ws.onerror = () => this.stop("call_failed");
    } catch {
      this.stop("call_failed");
    }
  }

  mute(muted: boolean) {
    this.microphone.mute(muted);
    this.update({muted});
  }

  stop(error?: string) {
    if (this.finished) return;
    this.finished = true;
    window.clearTimeout(this.deadline);
    this.socket?.close();
    this.microphone.stop();
    this.onLevel?.(0);
    this.update({phase: error ? "failed" : "ended", failureCode: error ?? null, attemptId: null});
  }
}
