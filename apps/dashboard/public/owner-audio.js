// G.711 mu-law. Mono, 8 kHz, 20 ms outbound frames and bounded playout.
function encode(value) {
  const pcm = Math.round(value * 32768);
  const mag = Math.min(32635, Math.abs(pcm)) + 132;
  const exp = 24 - Math.clz32(mag);
  return ((pcm < 0 ? 127 : 255) ^ ((exp << 4) | ((mag >> (exp + 3)) & 15)));
}
function decode(byte) {
  const x = ~byte;
  const mag = ((132 + ((x & 15) << 3)) << ((x >> 4) & 7)) - 132;
  return ((x & 128) ? -mag : mag) / 32768;
}
class OwnerPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(2400);
    this.read = 0;
    this.write = 0;
    this.out = new Uint8Array(160);
    this.n = 0;
    this.port.onmessage = ({data}) => {
      for (const byte of new Uint8Array(data)) {
        this.buffer[this.write++ % this.buffer.length] = decode(byte);
      }
      this.read = Math.max(this.read, this.write - this.buffer.length);
    };
  }
  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const output = outputs[0][0];
    for (let i = 0; i < output.length; i++) {
      if (this.write > this.read) output[i] = this.buffer[this.read++ % this.buffer.length];
      this.out[this.n++] = encode(input?.[i] ?? 0);
      if (this.n === 160) {
        this.port.postMessage(this.out.buffer, [this.out.buffer]);
        this.out = new Uint8Array(160);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor("owner-pcm", OwnerPCM);
