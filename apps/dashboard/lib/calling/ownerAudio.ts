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

export class OwnerAudio {
  private socket?: WebSocket;
  private stream?: MediaStream;
  private context?: AudioContext;
  private finished = false;
  private deadline = 0;
  private state: CallSnapshot;

  constructor(private token: string, offer: EligibilityView,
    private render: (state: CallSnapshot) => void) {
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
    this.deadline = window.setTimeout(() => this.stop("call_failed"), 45000);
    try {
      const ctx = this.context = new AudioContext({sampleRate: 8000});
      await ctx.resume();
      await ctx.audioWorklet.addModule("/owner-audio.js");
      if (this.finished) return;
      const stream = await navigator.mediaDevices.getUserMedia({audio: {
        channelCount: 1, echoCancellation: true, noiseSuppression: true,
      }});
      if (this.finished) { stream.getTracks().forEach(t => t.stop()); return; }
      this.stream = stream;
      const mic = stream.getAudioTracks()[0];
      if (!mic || mic.readyState !== "live" || ctx.state !== "running") throw Error();
      mic.onended = () => this.stop("no_microphone");
      const audio = new AudioWorkletNode(ctx, "owner-pcm", {outputChannelCount:[1]});
      audio.onprocessorerror = () => this.stop("call_failed");
      ctx.createMediaStreamSource(stream).connect(audio);
      audio.connect(ctx.destination);
      const ws = this.socket = new WebSocket("wss://app.damdam.tel/v1/owner/audio");
      ws.binaryType = "arraybuffer";
      this.update({phase: "connecting"});
      ws.onopen = () => {
        if (this.finished) return;
        window.clearTimeout(this.deadline);
        this.deadline = window.setTimeout(() => this.stop("call_failed"), 135000);
        ws.send(JSON.stringify({token: this.token, destination: this.state.destinationE164,
          amount: "0.50", seconds: 30, action: "dial"}));
      };
      audio.port.onmessage = ({data}) => {
        if (!this.finished && this.state.phase === "answered" && ws.readyState === 1 &&
            ws.bufferedAmount < 3200) ws.send(data);
      };
      ws.onmessage = ({data}) => {
        if (this.finished) return;
        if (data instanceof ArrayBuffer) {
          if (this.state.phase === "answered") audio.port.postMessage(data, [data]);
          return;
        }
        try {
          const msg = JSON.parse(data);
          if (msg.phase === "ringing") {
            this.update({phase: "ringing", attemptId: msg.id, startedAt: Date.now()});
          } else if (msg.phase === "answered" && Number.isFinite(msg.elapsed)) {
            this.update({phase: "answered", answeredAt: Date.now() - msg.elapsed});
          } else this.stop(msg.phase === "ended" ? undefined : "call_failed");
        } catch { this.stop("call_failed"); }
      };
      ws.onclose = ws.onerror = () => this.stop("call_failed");
    } catch (error) {
      this.stop(error instanceof DOMException && error.name === "NotAllowedError"
        ? "microphone_denied" : "call_failed");
    }
  }

  mute(muted: boolean) {
    this.stream?.getAudioTracks().forEach(t => { t.enabled = !muted; });
    this.update({muted});
  }

  stop(error?: string) {
    if (this.finished) return;
    this.finished = true;
    window.clearTimeout(this.deadline);
    this.socket?.close();
    this.stream?.getTracks().forEach(t => t.stop());
    void this.context?.close().catch(() => undefined);
    this.update({phase: error ? "failed" : "ended", failureCode: error ?? null, attemptId: null});
  }
}
