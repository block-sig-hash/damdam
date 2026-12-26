export type MicChoice = {deviceId: string; processing: boolean; echo?: boolean};
export const defaultMic: MicChoice = {deviceId: "", processing: false, echo: true};

// Measure the actual G.711 frame leaving the worklet. A live MediaStreamTrack
// alone cannot tell us whether the OS is delivering silence.
export function pcmLevel(frame: ArrayBuffer): number {
  const bytes = new Uint8Array(frame);
  let energy = 0;
  for (const byte of bytes) {
    const x = ~byte;
    const magnitude = ((132 + ((x & 15) << 3)) << ((x >> 4) & 7)) - 132;
    energy += magnitude * magnitude;
  }
  return bytes.length ? Math.sqrt(energy / bytes.length) / 32768 : 0;
}

export class SpeechGate {
  private recent: boolean[] = [];

  // Require 120 ms of sound above roughly -50 dBFS within half a second.
  // This is an input check, not speech recognition.
  add(level: number) {
    this.recent.push(level >= 0.0032);
    if (this.recent.length > 25) this.recent.shift();
    return this.recent.filter(Boolean).length >= 6;
  }
}

export function micFailure(error: unknown) {
  switch ((error as { name?: string })?.name) {
    case "NotAllowedError": return "microphone_denied";
    case "NotFoundError":
    case "OverconstrainedError": return "no_microphone";
    default: return "microphone_unavailable";
  }
}

export class DialMicrophone {
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private track?: MediaStreamTrack;
  private source?: MediaStreamAudioSourceNode;
  private node?: AudioWorkletNode;
  private stopped = false;

  get label() { return this.track?.label ?? ""; }
  get active() {
    return !this.stopped && this.ctx?.state === "running" &&
      this.track?.readyState === "live" && !this.track.muted && this.track.enabled;
  }

  async open(choice: MicChoice, onFrame: (frame: ArrayBuffer, level: number) => void,
    onFailure: () => void) {
    try {
      const ctx = this.ctx = new AudioContext({sampleRate: 8000, latencyHint: "interactive"});
      await ctx.resume();
      if (this.stopped) return;
      await ctx.audioWorklet.addModule("/owner-audio.js");
      if (this.stopped) return;
      const stream = await navigator.mediaDevices.getUserMedia({audio: {
        ...(choice.deviceId ? {deviceId: {exact: choice.deviceId}} : {}),
        channelCount: 1, echoCancellation: choice.echo ?? true,
        noiseSuppression: choice.processing, autoGainControl: choice.processing,
      }});
      if (this.stopped) { stream.getTracks().forEach(t => t.stop()); return; }
      this.stream = stream;
      const track = this.track = stream.getAudioTracks()[0];
      if (!track || track.readyState !== "live" || ctx.state !== "running" ||
          ctx.sampleRate !== 8000) throw Error();
      track.onended = onFailure;
      const audio = this.node = new AudioWorkletNode(ctx, "owner-pcm", {outputChannelCount:[1]});
      audio.onprocessorerror = onFailure;
      audio.port.onmessage = ({data}) => {
        if (this.stopped) return;
        if (!(data instanceof ArrayBuffer) || data.byteLength !== 160) {
          onFailure();
          return;
        }
        // Drop any in-flight microphone data on mute. Keep the frame cadence.
        if (!this.active) new Uint8Array(data).fill(255);
        onFrame(data, pcmLevel(data));
      };
      this.source = ctx.createMediaStreamSource(stream);
      this.source.connect(audio);
      audio.connect(ctx.destination);
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  play(data: ArrayBuffer) {
    this.node?.port.postMessage(data, [data]);
  }

  mute(muted: boolean) {
    if (this.track) this.track.enabled = !muted;
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    if (this.track) this.track.onended = null;
    this.stream?.getTracks().forEach(t => t.stop());
    this.source?.disconnect();
    if (this.node) {
      this.node.onprocessorerror = null;
      this.node.port.onmessage = null;
      this.node.port.close();
      this.node.disconnect();
    }
    void this.ctx?.close().catch(() => undefined);
  }
}
