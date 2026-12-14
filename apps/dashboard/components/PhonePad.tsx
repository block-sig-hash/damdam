"use client";

import {useEffect, useRef, useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {mountDialPad} from "@/lib/dialpad";
import codes from "@/lib/dial-codes.json";

type Props = {
  value?: string;
  onChange?: (number: string) => void;
  onCall?: () => void;
  disabled?: boolean;
};

const letters = ["", "ABC", "DEF", "GHI", "JKL", "MNO", "PQRS", "TUV", "WXYZ", "", "+", ""];

export function PhonePad({value = "", onChange, onCall, disabled}: Props) {
  const root = useRef<HTMLElement>(null);
  const [initial] = useState(value);
  const fr = useLocale() === "fr";
  const t = useTranslations("website");
  const calls = useTranslations("calling");
  const label = (en: string, french: string) => fr ? french : en;
  const phone = label("Phone number", "Numéro de téléphone");
  const search = label("Search countries", "Rechercher un pays");
  const call = onCall ? calls("action.call") : t("callPreview");

  // The exported public site attaches this same controller without React.
  useEffect(() => mountDialPad(root.current!, codes, fr, initial, onChange), [fr, initial, onChange]);

  return (
    <section ref={root} className="pad dd-dial" aria-label={t("dial")}>
      <div className="dd-top">
        <div className="dd-phone">
          <button type="button" id="country" aria-expanded="false" aria-controls="countries"
            aria-label={label("United States +1", "États-Unis +1")}>
            <span className="dd-flag" data-iso="US" aria-hidden="true" />
            <span id="prefix">+1</span>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.6" fill="none" />
            </svg>
          </button>
          <input type="tel" id="digits" dir="ltr" data-testid="calls-destination" autoComplete="off"
            aria-label={phone} aria-describedby="hint" placeholder={label("Phone number", "Numéro")} />
        </div>
        <div id="countries" hidden>
          <input id="country-query" type="search" autoComplete="off" spellCheck="false"
            aria-label={search} placeholder={search} aria-controls="country-list" />
          <div id="country-list" />
        </div>
      </div>
      <p id="hint" role="status">{onCall ? label("Mobile or landline", "Mobile ou fixe")
        : label("Preview · Mobile or landline", "Aperçu · Mobile ou fixe")}</p>
      <div className="dd-keys">
        {"123456789*0#".split("").map((key, i) => (
          <button key={key} type="button" data-key={key} data-testid={"calls-digit-" + key}>
            {key}<small aria-hidden="true">{letters[i]}</small>
          </button>
        ))}
      </div>
      <div className="dd-actions">
        <button type="button" id="tools-number" aria-expanded="false" aria-controls="number-menu"
          aria-label={label("Number tools", "Options du numéro")}>123</button>
        <button type="button" className="dd-call" id={onCall ? "place" : "call-preview"}
          disabled={disabled} aria-label={call} title={call} aria-haspopup="dialog"
          data-testid="calls-place" onClick={onCall}>
          <svg width="29" height="29" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 2.5h3a2 2 0 0 1 2 1.7l.6 3a2 2 0 0 1-.5 1.9l-1.4 1.4a16 16 0 0 0 5.8 5.8l1.4-1.4a2 2 0 0 1 1.9-.5l3 .6a2 2 0 0 1 1.7 2v3a2 2 0 0 1-2.2 2C10.5 21 3 13.5 2 4.7A2 2 0 0 1 4 2.5Z" />
          </svg>
        </button>
        <button type="button" id="mic-info" aria-label={label("Microphone information", "Informations sur le micro")}>
          <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <rect x="9" y="2" width="6" height="13" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3"/>
          </svg>
        </button>
        <button type="button" id="erase" hidden data-testid="calls-backspace" aria-label={t("delete")}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
            <path d="M2 12l7-8h13v16H9zM12 9l6 6m0-6-6 6"/>
          </svg>
        </button>
        <div id="number-menu" hidden>
          <button type="button" id="type-number">{label("Type number", "Saisir le numéro")}</button>
          <button type="button" id="copy-number" disabled>{label("Copy number", "Copier le numéro")}</button>
          <button type="button" className="clear" disabled>{t("clear")}</button>
        </div>
      </div>
    </section>
  );
}
