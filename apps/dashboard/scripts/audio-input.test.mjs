import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const html = readFileSync("public/audio-test.html", "utf8");
let page;

afterEach(() => {
  page?.window.dispatchEvent(new page.window.Event("pagehide"));
  page?.window.close();
});

function setup(signal = 0.1) {
  page = new JSDOM(html, {
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const { window: w } = page;
  const find = (selector) => w.document.querySelector(selector);
  const tracks = [];
  const capture = vi.fn(async ({ audio }) => {
    const deviceId = audio.deviceId?.exact ?? "first";
    const track = {
      enabled: true,
      getSettings: () => ({ deviceId }),
      stop: vi.fn(),
    };
    tracks.push(track);
    return { getAudioTracks: () => [track], getTracks: () => [track] };
  });
  w.navigator.mediaDevices = {
    getUserMedia: capture,
    enumerateDevices: async () =>
      ["first", "second"].map((deviceId) => ({
        kind: "audioinput",
        label: deviceId,
        deviceId,
      })),
  };
  // A working microphone must remain testable with no peer connection.
  w.RTCPeerConnection = undefined;
  w.AudioContext = class {
    state = "running";
    resume = async () => {};
    close = async () => {};
    createMediaStreamSource = () => ({ connect: (node) => node });
    createAnalyser = () => ({
      connect: (node) => node,
      getFloatTimeDomainData: (samples) => samples.fill(signal),
    });
    createGain = () => ({ gain: {}, connect() {} });
  };
  w.eval(find("script").textContent);
  return { w, find, tracks, capture };
}

it("meters the raw input even when WebRTC is unavailable, then releases it", async () => {
  const { find, tracks } = setup();
  await find("#start").onclick();
  await vi.waitFor(() => expect(find(".active")).toBeTruthy());
  expect(find("#link").textContent).toMatch(/unavailable/i);
  find("#mute").click();
  expect(tracks[0].enabled).toBe(false);
  await vi.waitFor(() => expect(find(".active")).toBeNull());
  find("#stop").click();
  expect(tracks[0].stop).toHaveBeenCalled();
});

it("switches microphones without leaving the previous input open", async () => {
  const { find, tracks, w } = setup(0);
  await find("#start").onclick();
  await vi.waitFor(() => expect(find("#input")?.options.length).toBe(2));
  expect(find(".active")).toBeNull();
  find("#input").value = "second";
  find("#input").dispatchEvent(new w.Event("change"));
  await vi.waitFor(() => expect(tracks.length).toBe(2));
  expect(tracks[0].stop).toHaveBeenCalled();
  expect(tracks[1].getSettings().deviceId).toBe("second");
  w.dispatchEvent(new w.Event("pagehide"));
  expect(tracks[1].stop).toHaveBeenCalled();
});

it("releases late permission grants after the user ends the test", async () => {
  const { find, capture } = setup();
  let grant;
  capture.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        grant = resolve;
      }),
  );
  const starting = find("#start").onclick();
  await vi.waitFor(() => expect(grant).toBeDefined());
  find("#stop").click();
  const stop = vi.fn();
  grant({ getTracks: () => [{ stop }] });
  await starting;
  expect(stop).toHaveBeenCalled();
  expect(find("#start").hidden).toBe(false);
});
