import type { TelnyxRTC } from "@telnyx/webrtc";
import {
  CallAdapterError, type CallAdapterEvent, type CallAdapterListener,
  type CallClientAdapter, type DialInstruction, type ProviderSession,
} from "./adapter";

// Mirrors the destination timeout on the server, with transport headroom.
const ANSWER_WAIT_MS = (90 + 15) * 1000;

type Call = ReturnType<TelnyxRTC["newCall"]>;

// Only the private dashboard can select this adapter. Authorization, credit
// reservation, the identity and the carrier cutoff remain server decisions.
export class TelnyxBrowserAdapter implements CallClientAdapter {
  readonly name = "telnyx";
  readonly available = true;
  readonly capabilities = { mute: true, dtmf: true, audioOutput: false };
  private client?: TelnyxRTC;
  private call?: Call;
  private audio?: HTMLAudioElement;
  private deadline?: ReturnType<typeof setTimeout>;
  private statusCheck?: ReturnType<typeof setTimeout>;
  private awaitingAnswer = false;
  private generation = 0;
  private expires = 0;
  private cancelConnect?: () => void;
  private listeners = new Set<CallAdapterListener>();

  subscribe(listener: CallAdapterListener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: CallAdapterEvent) {
    for (const listener of this.listeners) listener(event);
  }

  async connect(session: ProviderSession) {
    const until = Date.parse(session.expiresAt);
    if (!session.token || !(until > Date.now()) || this.client) {
      throw new CallAdapterError("session_expired");
    }
    const epoch = ++this.generation;
    const {TelnyxRTC} = await import("@telnyx/webrtc");
    if (epoch !== this.generation) throw new CallAdapterError("session_expired");
    const client = new TelnyxRTC({
      login_token: session.token,
      debug: false,
      enableCallRecording: false,
      enableCallReports: false,
      maxReconnectAttempts: 0,
      hangupOnBeforeUnload: true,
    });
    this.client = client;
    try {
      await new Promise<void>((resolve,reject) => {
        const timer = setTimeout(() => fail(), 15000);
        const fail = () => {
          clearTimeout(timer);
          reject(new CallAdapterError("connection_failed"));
        };
        this.cancelConnect = fail;
        client.on("telnyx.error", fail);
        client.on("telnyx.ready", () => {
          clearTimeout(timer);
          resolve();
        });
        Promise.resolve(client.connect()).catch(fail);
      });
      if (this.client !== client) throw new CallAdapterError("session_expired");
      this.cancelConnect = undefined;
      this.expires = until;
      client.off("telnyx.error");
      client.off("telnyx.ready");
      client.on("telnyx.error", () => {
        if (client === this.client) this.finish("provider_error", true);
      });
      client.on("telnyx.notification", notification => {
        const call = notification.call;
        if (this.client !== client || !this.call || !call ||
            notification.type !== "callUpdate" || call.id !== this.call.id) return;
        switch (call.state) {
          // "active" only confirms browser media on the parked client leg.
          case "ringing": case "early":
            if (this.awaitingAnswer) this.emit({kind:"ringing"});
            break;
          case "hangup": case "destroy": this.finish("remote_hangup", false); break;
        }
      });
    } catch {
      if (client === this.client) await this.disconnect();
      throw new CallAdapterError("connection_failed");
    }
  }

  async dial(instruction: DialInstruction) {
    const {destinationE164, correlation, attemptId, maxSeconds} = instruction;
    if (!this.client || this.call || !(this.expires > Date.now()) ||
        !/^\+[1-9]\d{6,14}$/.test(destinationE164) ||
        !correlation || correlation !== attemptId ||
        !Number.isSafeInteger(maxSeconds) || maxSeconds < 1 || maxSeconds > 14400) {
      throw new CallAdapterError("calling_unavailable");
    }
    const audio = new Audio();
    audio.autoplay = true;
    this.audio = audio;
    try {
      this.call = this.client.newCall({
        destinationNumber: destinationE164,
        clientState: btoa(JSON.stringify({attempt_id: correlation})),
        audio:true, video:false, remoteElement:audio,
      });
    } catch {
      await this.disconnect();
      throw new CallAdapterError("connection_failed");
    }
    // Bound stalled status reads independently of the funded talk time.
    this.awaitingAnswer = true;
    this.deadline = setTimeout(() => this.finish("no_answer", true), ANSWER_WAIT_MS);
    this.scheduleStatusCheck(instruction, this.generation);
  }

  private scheduleStatusCheck(instruction: DialInstruction, generation: number) {
    // Only one read in flight. Never issue a second Dial to learn the outcome.
    this.statusCheck = setTimeout(async () => {
      if (generation !== this.generation) return;
      try {
        const status = await instruction.readDestination();
        if (generation !== this.generation) return;
        if (status.state === "ended") return this.finish("remote_hangup", true);
        if (status.state !== "answered") {
          if (status.state === "ringing") this.emit({ kind: "ringing" });
          this.scheduleStatusCheck(instruction, generation);
          return;
        }

        this.awaitingAnswer = false;
        clearTimeout(this.deadline);
        // Deduct time already spent talking while the answer was in transit.
        // A future timestamp must never grant more than the approved duration.
        const now = Date.now();
        const answeredAt = Math.min(now, status.answeredAt);
        const remaining = instruction.maxSeconds * 1000 - (now - answeredAt);
        if (!(remaining > 0)) return this.finish("time_limit", true);
        this.deadline = setTimeout(() => this.finish("time_limit", true), remaining);
        this.emit({ kind: "answered", answeredAt });
      } catch {
        if (generation === this.generation) this.finish("provider_error", true);
      }
    }, 1000);
  }

  private finish(reason:string, hangup:boolean) {
    void this.release(hangup).catch(() => undefined);
    this.emit({kind:"ended",reason});
  }

  async setMuted(muted:boolean) {
    if (!this.call) throw new CallAdapterError("calling_unavailable");
    if (muted) this.call.muteAudio();
    else this.call.unmuteAudio();
  }

  async sendDigit(digit:string) {
    if (!this.call || !/^[0-9*#]$/.test(digit)) throw new CallAdapterError("calling_unavailable");
    this.call.dtmf(digit);
  }

  hangup() { return this.release(true); }
  disconnect() { return this.release(true); }

  private async release(stop:boolean) {
    this.generation++;
    const call=this.call, client=this.client;
    this.call=undefined;
    this.client=undefined;
    this.expires=0;
    this.cancelConnect?.();
    this.cancelConnect=undefined;
    this.awaitingAnswer = false;
    clearTimeout(this.statusCheck);
    clearTimeout(this.deadline);
    if (this.audio) this.audio.srcObject=null;
    this.audio=undefined;
    if (!client) return;
    client.off("telnyx.ready");
    client.off("telnyx.error");
    client.off("telnyx.notification");
    try {
      if (stop && call) await call.hangup();
    } finally {
      await client.disconnect();
    }
  }
}
