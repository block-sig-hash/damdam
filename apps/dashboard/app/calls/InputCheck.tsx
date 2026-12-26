"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import {useTranslations} from "next-intl";
import {DialMicrophone, micFailure, SpeechGate, type MicChoice} from "@/lib/calling/dialMicrophone";
import styles from "./calls.module.css";

export function InputMeter({level}: {level: number}) {
  const t = useTranslations("calling.input");
  const percent = Math.max(0, Math.min(100, Math.round((20 * Math.log10(level || 0.0001) + 65) * 1.75)));
  return (
    <div className={styles.meter} role="meter" aria-label={t("level")}
      aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <span style={{width: percent + "%"}} />
    </div>
  );
}

type Result = "idle" | "waiting" | "speak" | "sound" | "pass" | "silent" | "unavailable" | "denied";

export function InputCheck({choice, onChoice, onBusy}: {
  choice: MicChoice;
  onChoice: (value: MicChoice) => void;
  onBusy: (busy: boolean) => void;
}) {
  const t = useTranslations("calling.input");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [name, setName] = useState("");
  const [listen, setListen] = useState(false);
  const [level, setLevel] = useState(0);
  const [result, setResult] = useState<Result>("idle");
  const panel = useRef<HTMLDetailsElement>(null);
  const session = useRef<{mic: DialMicrophone; timer: number} | null>(null);
  const active = ["waiting", "speak", "sound"].includes(result);

  const finish = useCallback((next: Result) => {
    const current = session.current;
    if (!current) return;
    session.current = null;
    window.clearTimeout(current.timer);
    current.mic.stop();
    setLevel(0);
    setResult(next);
    onBusy(false);
  }, [onBusy]);

  useEffect(() => {
    const openPanel = () => {
      if (window.location.hash !== "#microphone" || !panel.current) return;
      panel.current.open = true;
      panel.current.scrollIntoView?.({block: "start"});
    };
    openPanel();
    window.addEventListener("hashchange", openPanel);
    const hide = () => finish("idle");
    const visibility = () => { if (document.hidden) hide(); };
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("hashchange", openPanel);
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", visibility);
      const current = session.current;
      session.current = null;
      if (current) {
        window.clearTimeout(current.timer);
        current.mic.stop();
        onBusy(false);
      }
    };
  }, [finish, onBusy]);

  async function listInputs() {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(list.filter(d => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default"));
    } catch { /* The system default remains usable without device enumeration. */ }
  }

  async function start() {
    if (session.current) return;
    const mic = new DialMicrophone();
    const trial = {mic, timer: window.setTimeout(() => finish("unavailable"), 30000)};
    session.current = trial;
    const gate = new SpeechGate();
    let frames = 0;
    let heard = false;
    onBusy(true);
    setName("");
    setResult("waiting");
    try {
      await mic.open(choice, (frame, rms) => {
        if (session.current !== trial) return;
        if (++frames % 4 === 0) setLevel(rms);
        if (!heard && gate.add(rms)) {
          heard = true;
          setResult("sound");
        }
        if (listen) mic.play(frame);
      }, () => { if (session.current === trial) finish("unavailable"); });
      if (session.current !== trial) return;
      void listInputs();
      setName(mic.label);
      setResult("speak");
      window.clearTimeout(trial.timer);
      trial.timer = window.setTimeout(() => {
        finish(frames < 200 || !mic.active ? "unavailable" : heard ? "pass" : "silent");
      }, 8000);
    } catch (error) {
      if (session.current === trial) {
        void listInputs();
        finish(micFailure(error) === "microphone_denied" ? "denied" : "unavailable");
      }
    }
  }

  function change(next: MicChoice) {
    setName("");
    setResult("idle");
    onChoice(next);
  }

  return (
    <details ref={panel} id="microphone" className={styles.inputCheck} onToggle={event => {
      if (event.currentTarget.open) void listInputs();
      else finish("idle");
    }}>
      <summary>{t("title")}</summary>
      <p>{t("privacy")}</p>
      <label>{t("device")}
        <select disabled={active} value={choice.deviceId}
          onChange={event => change({...choice, deviceId: event.target.value})}>
          <option value="">{t("default")}</option>
          {devices.map((device, index) =>
            <option key={device.deviceId} value={device.deviceId}>
              {device.label || t("unnamed", {index: index + 1})}
            </option>)}
        </select>
      </label>
      <label><input type="checkbox" checked={choice.echo ?? true} disabled={active}
        onChange={event => change({...choice, echo:event.target.checked})} />
        {t("echo")}</label>
      <label><input type="checkbox" checked={choice.processing} disabled={active}
        onChange={event => change({...choice, processing:event.target.checked})} />
        {t("processing")}</label>
      <label><input type="checkbox" checked={listen} disabled={active}
        onChange={event => setListen(event.target.checked)} />
        {t("headphones")}</label>
      <InputMeter level={level} />
      {name && <p dir="auto">{name}</p>}
      <p role="status">{t(result)}</p>
      <button type="button" onClick={active ? () => finish("idle") : start}>
        {t(active ? "stop" : "start")}
      </button>
    </details>
  );
}
