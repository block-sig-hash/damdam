import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultMic, DialMicrophone, pcmLevel, SpeechGate } from "./dialMicrophone";
import { OwnerAudio } from "./ownerAudio";

const frame = (value: number) => new Uint8Array(160).fill(value).buffer;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function fakeInput() {
  const track = { label: "Array", readyState: "live", enabled: true,
    muted: false, stop: vi.fn(), getSettings: () => ({deviceId:"one"}) };
  const getUserMedia = vi.fn(async () => ({
    getAudioTracks: () => [track], getTracks: () => [track],
  }));
  vi.stubGlobal("navigator", {mediaDevices: {getUserMedia}});
  const port = { onmessage: vi.fn<(event: {data: ArrayBuffer}) => void>(), postMessage: vi.fn(), close: vi.fn() };
  vi.stubGlobal("AudioWorkletNode", class {
    port = port;
    connect() {}
    disconnect() {}
  });
  const close = vi.fn(async () => {});
  vi.stubGlobal("AudioContext", class {
    close = close;
    audioWorklet = {addModule: async () => {}};
    sampleRate = 8000;
    state = "running";
    async resume() {}
    createMediaStreamSource() { return {connect() {}, disconnect() {}}; }
  });
  const sockets: WebSocket[] = [];
  vi.stubGlobal("WebSocket", class {
    readyState = 1;
    bufferedAmount = 0;
    send = vi.fn();
    close = vi.fn();
    constructor() { sockets.push(this as unknown as WebSocket); }
  });
  return {track, port, getUserMedia, close, sockets,
    send: (v: number) => port.onmessage({data:frame(v)})};
}

describe("dialer microphone", () => {
  it("rejects both mu-law silence codes and an isolated click", () => {
    const gate = new SpeechGate();
    expect(pcmLevel(frame(255))).toBe(0);
    expect(pcmLevel(frame(127))).toBe(0);
    for (let i = 0; i < 80; ++i) expect(gate.add(i === 3 ? 1 : 0)).toBe(false);
    for (let i = 0; i < 10; ++i) gate.add(pcmLevel(frame(160)));
    expect(gate.add(0.1)).toBe(true);
  });

  it("uses the selected device, passes non-silent audio locally and stops all tracks", async () => {
    const {track, send, port, getUserMedia, sockets, close} = fakeInput();
    const mic = new DialMicrophone();
    const sample = vi.fn();
    await mic.open({deviceId:"one", processing:false}, sample, vi.fn());
    expect(getUserMedia).toHaveBeenCalledWith({audio:expect.objectContaining({
      deviceId:{exact:"one"}, echoCancellation:true, noiseSuppression:false,
    })});
    send(160);
    expect(sample).toHaveBeenCalledWith(frame(160), expect.any(Number));
    mic.play(frame(160));
    expect(port.postMessage).toHaveBeenCalledOnce();
    mic.stop();
    mic.stop();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(sockets).toHaveLength(0);
  });

  it("never opens a call socket for a silent or system-muted microphone", async () => {
    vi.useFakeTimers();
    const {send, sockets, track} = fakeInput();
    const render = vi.fn();
    const call = new OwnerAudio("x", offer, render);
    await call.start();
    for (let i=0;i<50;i++) send(255);
    track.muted = true;
    for (let i=0;i<20;i++) send(160);
    await vi.advanceTimersByTimeAsync(11000);
    expect(sockets).toHaveLength(0);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(render).toHaveBeenLastCalledWith(expect.objectContaining({failureCode:"microphone_silent"}));
  });

  it("drops the local sound check and ringing audio, then forwards only unmuted frames", async () => {
    vi.useFakeTimers();
    const {send, sockets} = fakeInput();
    const call = new OwnerAudio("x", offer, vi.fn());
    await call.start();
    for (let i=0;i<25;i++) send(160);
    expect(sockets).toHaveLength(1);
    const ws = sockets[0];
    ws.onopen?.(new Event("open"));
    send(160);
    expect(ws.send).toHaveBeenCalledTimes(1);
    ws.onmessage?.(new MessageEvent("message",{data:JSON.stringify({phase:"answered",elapsed:0})}));
    send(160);
    expect(ws.send).toHaveBeenLastCalledWith(frame(160));
    call.mute(true);
    send(160);
    expect(ws.send).toHaveBeenLastCalledWith(frame(255));
    call.stop();
    expect(ws.close).toHaveBeenCalledOnce();
  });
});

const offer = {
  transport:"owner-media", destination_e164:"+2348031234567", identity_e164:"+2348031234568",
  destination_country:"NG", destination_kind:"mobile", currency:"USD", max_seconds:30,
  max_charge_amount:"0.50", rate_per_minute_amount:"0.50", setup_amount:"0.00",
  available_amount:"0.50", fundable:true, route_enabled:true,
} as const;

it("releases a late permission grant if the microphone check was closed", async () => {
  const {track, getUserMedia, sockets} = fakeInput();
  let grant!: () => void;
  getUserMedia.mockImplementationOnce(() => new Promise(resolve => {
    grant = () => resolve({getAudioTracks: () => [track], getTracks: () => [track]});
  }));
  const mic = new DialMicrophone();
  const opening = mic.open({deviceId:"", processing:true}, vi.fn(), vi.fn());
  await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());
  mic.stop();
  grant();
  await opening;
  expect(track.stop).toHaveBeenCalledOnce();
  expect(sockets).toHaveLength(0);
});

it("defaults to optional noise filtering off and lets headphones bypass echo processing", async () => {
  expect(defaultMic.processing).toBe(false);
  const {getUserMedia} = fakeInput();
  const mic = new DialMicrophone();
  await mic.open({...defaultMic, echo:false}, vi.fn(), vi.fn());
  expect(getUserMedia).toHaveBeenCalledWith({audio:expect.objectContaining({
    echoCancellation:false, noiseSuppression:false, autoGainControl:false,
  })});
  mic.stop();
});

it("shows uplink progress only after pickup and stops on a carrier media error", async () => {
  vi.useFakeTimers();
  const {send, sockets, track} = fakeInput();
  const progress = vi.fn();
  const render = vi.fn();
  const call = new OwnerAudio("x", offer, render, defaultMic, undefined, progress);
  await call.start();
  for (let i=0;i<10;i++) send(160);
  const ws = sockets[0];
  ws.onopen?.(new Event("open"));
  const receive = (phase:string) =>
    ws.onmessage?.(new MessageEvent("message",{data:JSON.stringify({phase,elapsed:0})}));
  receive("ringing");
  receive("answered");
  receive("forwarded");
  expect(progress).toHaveBeenCalledWith("forwarded");
  receive("acknowledged");
  expect(progress).toHaveBeenCalledWith("acknowledged");
  send(160);
  expect(ws.send).toHaveBeenLastCalledWith(frame(160));
  receive("media_error");
  expect(track.stop).toHaveBeenCalledOnce();
  expect(render).toHaveBeenLastCalledWith(expect.objectContaining({failureCode:"media_error"}));
  expect(sockets).toHaveLength(1);
});
