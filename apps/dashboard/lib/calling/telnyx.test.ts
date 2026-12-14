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
const instruction={destinationE164:'+12025550100',maxSeconds:5,attemptId:'attempt',correlation:'attempt'};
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
  expect(events).toHaveBeenCalledWith({kind:'answered'});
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
