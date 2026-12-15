import { it, expect, vi, afterEach } from "vitest";
import { TelnyxBrowserAdapter } from "./telnyx";
import { resolveCallAdapter } from "./registry";

const mocks = vi.hoisted(() => {
  const handlers:Record<string, (event?:unknown)=>void> = {};
  const call = {id:'outgoing',hangup:vi.fn(),muteAudio:vi.fn(),unmuteAudio:vi.fn(),dtmf:vi.fn()};
  const client = {
    on: vi.fn((k:string,cb:()=>void)=>{handlers[k]=cb}),
    off: vi.fn((k:string)=>{delete handlers[k]}),
    connect: vi.fn(()=>handlers['telnyx.ready']()),
    disconnect: vi.fn(),
    newCall: vi.fn(()=>call)
  };
  return {call,client,handlers};
});
vi.mock("@telnyx/webrtc",()=>({TelnyxRTC:class {constructor(){return mocks.client}}}));
const session={token:'unit-test',sipIdentity:'test-device',expiresAt:'2099-01-01T00:00:00Z'};
const readDestination = vi.fn(async () => ({state:"answered" as const, answeredAt:Date.now()}));
const instruction={readDestination,destinationE164:'+12025550100',maxSeconds:5,attemptId:'attempt',correlation:'attempt'};
afterEach(()=>{vi.clearAllMocks();vi.useRealTimers();vi.unstubAllEnvs()});
it("leaves public browser calling off by default",()=>{
  vi.stubEnv('NEXT_PUBLIC_TELNYX_PILOT','');
  expect(resolveCallAdapter().available).toBe(false);
});
it('rejects expired registration and invalid instructions before dialing',async()=>{
  const adapter=new TelnyxBrowserAdapter();
  await expect(adapter.connect({...session,expiresAt:'2020-01-01'})).rejects.toThrow();
  expect(mocks.client.connect).not.toHaveBeenCalled();
  await adapter.connect(session);
  await expect(adapter.dial({...instruction,destinationE164:'911'})).rejects.toThrow();
  await expect(adapter.dial({...instruction,maxSeconds:0})).rejects.toThrow();
  expect(mocks.client.newCall).not.toHaveBeenCalled();
  await adapter.disconnect();
});
it('matches one authorized attempt, handles media controls and times out locally',async()=>{
  vi.useFakeTimers();
  const adapter=new TelnyxBrowserAdapter();
  const events=vi.fn();
  adapter.subscribe(events);
  await adapter.connect(session);
  await adapter.dial(instruction);
  expect(mocks.client.newCall).toHaveBeenCalledWith(expect.objectContaining({
    clientState:btoa(JSON.stringify({attempt_id:'attempt'})),destinationNumber:instruction.destinationE164,video:false
  }));
  await expect(adapter.dial(instruction)).rejects.toThrow();
  const notify=mocks.handlers['telnyx.notification'];
  notify({type:'callUpdate',call:{id:'other',state:'active'}});
  expect(events).not.toHaveBeenCalledWith({kind:'answered'});
  notify({type:'callUpdate',call:{id:'outgoing',state:'active'}});
  await vi.advanceTimersByTimeAsync(1000);
  expect(events).toHaveBeenCalledWith({kind:'answered',answeredAt:expect.any(Number)});
  await adapter.setMuted(true);
  await adapter.sendDigit('7');
  expect(mocks.call.muteAudio).toHaveBeenCalledOnce();
  expect(mocks.call.dtmf).toHaveBeenCalledWith('7');
  await vi.advanceTimersByTimeAsync(5001);
  expect(mocks.call.hangup).toHaveBeenCalledOnce();
  expect(mocks.client.disconnect).toHaveBeenCalledOnce();
  expect(events).toHaveBeenCalledWith({kind:'ended',reason:'time_limit'});
  notify({type:'callUpdate',call:{id:'outgoing',state:'active'}});
  expect(events).toHaveBeenLastCalledWith({kind:'ended',reason:'time_limit'});
});

it("allows 30 seconds from destination answer after eight seconds of ringing", async () => {
  vi.useFakeTimers();
  const start = Date.now();
  const adapter = new TelnyxBrowserAdapter();
  const events = vi.fn();
  adapter.subscribe(events);
  await adapter.connect(session);
  const read = vi.fn(async () => Date.now() < start + 10000
    ? {state:"waiting" as const}
    : {state:"answered" as const, answeredAt:start + 8000});
  await adapter.dial({...instruction, maxSeconds:30, readDestination:read});
  const notify = (state:string) => mocks.handlers["telnyx.notification"]({
    type:"callUpdate", call:{id:"outgoing",state},
  });
  notify("ringing");
  notify("early");
  notify("active"); // Only the browser leg is connected.
  await vi.advanceTimersByTimeAsync(9999);
  expect(events.mock.calls.some(([e]) => e.kind === "answered")).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(events).toHaveBeenLastCalledWith({kind:"answered", answeredAt:start + 8000});
  const checks = read.mock.calls.length;
  await vi.advanceTimersByTimeAsync(20000);
  notify("active");
  notify("early");
  expect(events).toHaveBeenLastCalledWith({kind:"answered", answeredAt:start + 8000});
  await vi.advanceTimersByTimeAsync(7999);
  expect(mocks.call.hangup).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(mocks.call.hangup).toHaveBeenCalledOnce();
  expect(events).toHaveBeenLastCalledWith({kind:"ended",reason:"time_limit"});
  expect(read).toHaveBeenCalledTimes(checks);
});

it("bounds setup even if the status request stalls and ignores a late answer", async () => {
  vi.useFakeTimers();
  const adapter = new TelnyxBrowserAdapter();
  const events = vi.fn();
  adapter.subscribe(events);
  await adapter.connect(session);
  let resolve!: (status:{state:"answered",answeredAt:number}) => void;
  const read = vi.fn(() => new Promise<{state:"answered",answeredAt:number}>(r => { resolve = r; }));
  await adapter.dial({...instruction,maxSeconds:30,readDestination:read});
  await vi.advanceTimersByTimeAsync(104_999);
  expect(mocks.call.hangup).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(read).toHaveBeenCalledOnce();
  expect(events).toHaveBeenLastCalledWith({kind:"ended",reason:"no_answer"});
  resolve({state:"answered", answeredAt:Date.now()});
  await vi.advanceTimersByTimeAsync(60000);
  expect(mocks.call.hangup).toHaveBeenCalledOnce();
  expect(events).toHaveBeenLastCalledWith({kind:"ended",reason:"no_answer"});
});

it("ends an unanswered attempt when the server confirms it ended", async () => {
  vi.useFakeTimers();
  const adapter = new TelnyxBrowserAdapter();
  const events = vi.fn();
  adapter.subscribe(events);
  await adapter.connect(session);
  await adapter.dial({...instruction, readDestination:async () => ({state:"ended"})});
  await vi.advanceTimersByTimeAsync(1000);
  expect(events).toHaveBeenLastCalledWith({kind:"ended",reason:"remote_hangup"});
  await vi.advanceTimersByTimeAsync(105_000);
  expect(mocks.call.hangup).toHaveBeenCalledOnce();
});

it("shows destination ringing without relying on a browser leg notification", async () => {
  vi.useFakeTimers();
  const adapter = new TelnyxBrowserAdapter();
  const events = vi.fn();
  adapter.subscribe(events);
  await adapter.connect(session);
  await adapter.dial({...instruction,readDestination:async () => ({state:"ringing"})});
  await vi.advanceTimersByTimeAsync(2000);
  expect(events).toHaveBeenLastCalledWith({kind:"ringing"});
  await adapter.hangup();
});

it("immediately stops when the confirmed answer is already out of time", async () => {
  vi.useFakeTimers();
  const adapter = new TelnyxBrowserAdapter();
  const events = vi.fn();
  adapter.subscribe(events);
  await adapter.connect(session);
  await adapter.dial({...instruction, readDestination:async () => ({
    state:"answered", answeredAt:Date.now() - 6000,
  })});
  await vi.advanceTimersByTimeAsync(1000);
  expect(events).toHaveBeenCalledTimes(1);
  expect(events).toHaveBeenCalledWith({kind:"ended",reason:"time_limit"});
  expect(mocks.call.hangup).toHaveBeenCalledOnce();
});

it("allows pickup at second 89 and a full 30s of conversation", async () => {
  vi.useFakeTimers();
  const start = Date.now();
  const adapter = new TelnyxBrowserAdapter();
  const events = vi.fn();
  adapter.subscribe(events);
  await adapter.connect(session);
  await adapter.dial({
    ...instruction,
    maxSeconds: 30,
    readDestination: async () => Date.now() < start + 91_000
      ? { state: "ringing" }
      : { state: "answered", answeredAt: start + 89_000 },
  });
  await vi.advanceTimersByTimeAsync(90_000);
  expect(events).toHaveBeenLastCalledWith({kind:"ringing"});
  expect(mocks.call.hangup).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(events).toHaveBeenLastCalledWith({kind:"answered", answeredAt:start + 89_000});
  await vi.advanceTimersByTimeAsync(27_999);
  expect(mocks.call.hangup).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(mocks.call.hangup).toHaveBeenCalledOnce();
  expect(events).toHaveBeenLastCalledWith({kind:"ended", reason:"time_limit"});
});
