import type {Metadata} from "next";
import {useTranslations} from "next-intl";
import {getTranslations} from "next-intl/server";

import {LocaleSwitcher} from "@/components/LocaleSwitcher";
import {DialPreview} from "./DialPreview";
import s from "./page.module.css";

const email = "hello@damdam.tel";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("website");
  return {title: t("title"), description: t("description")};
}

function Brand() {
  return (
    <a href="#top" className={s.brand}>
      <svg aria-hidden="true" width="39" height="36" viewBox="0 0 39 36">
        <path d="M4 17v6m8-14v20M20 4v19m8-13v17m8-12v6"
          stroke="currentColor" strokeLinecap="round" strokeWidth="5.5" />
      </svg>
      DamDam
    </a>
  );
}

function Enquiry({team = false}: {team?: boolean}) {
  const t = useTranslations("website");
  const subject = t(team ? "pilotSubject" : "accessSubject");
  const body = t(team ? "pilotMessage" : "accessMessage");
  return (
    <a className={s.cta}
      href={`mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>
      {t(team ? "pilot" : "access")} <span aria-hidden="true">↗</span>
    </a>
  );
}

function Globe() {
  return (
    <svg className={s.globe} aria-hidden="true" viewBox="0 0 620 560"
      fill="none" stroke="currentColor">
      <g transform="rotate(-24 310 280)" strokeOpacity=".22">
        <circle cx="310" cy="280" r="242" />
        {[80, 153, 211].map(rx => <ellipse key={rx} cx="310" cy="280" rx={rx} ry="242" />)}
        <path d="M310 38v484M68 280h484M82 199h456M82 361h456M130 118h360M130 442h360"/>
        <ellipse cx="310" cy="280" rx="322" ry="94" strokeDasharray="5 5" strokeOpacity=".75"/>
      </g>
      {[[51, 413], [543, 144], [151, 96], [469, 464]].map(([x, y]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <circle r="14" fill="currentColor" fillOpacity=".08" strokeOpacity=".22" />
          <circle r="5" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}

export default function Home() {
  const t = useTranslations("website");
  return (
    <div id="top" className={s.page}>
      <header className={s.bar}>
        <Brand />
        <nav>
          <a href="#how">{t("how")}</a>
          <a href="#teams">{t("teams")}</a>
          <a href="#faq">{t("faq")}</a>
        </nav>
        <a href={`mailto:${email}`} className={s.contact}>{t("contact")}</a>
      </header>
      <main>
        <div className={s.hero}>
          <div className={s.split}>
            <div>
              <p className={s.status}>{t("status")}</p>
              <h1>{t("heading")} <span>{t("highlight")}</span></h1>
              <p className={s.intro}>{t("introduction")}</p>
              <div className={s.actions}>
                <Enquiry />
                <a href="#how">{t("how")} <span aria-hidden="true">↓</span></a>
              </div>
            </div>
            <div className={s.visual}>
              <Globe />
              <DialPreview />
            </div>
          </div>
        </div>
        <section id="how" className={s.how}>
          <h2>{t("stepsTitle")}</h2>
          <ol>
            {[1, 2, 3].map(i => (
              <li key={i}>
                <span aria-hidden="true">0{i}</span>
                <h3>{t(`step${i}`)}</h3>
                <p>{t(`body${i}`)}</p>
              </li>
            ))}
          </ol>
        </section>
        <section id="teams" className={s.business}>
          <div className={s.split}>
            <div>
              <p className={s.status}>{t("teams")}</p>
              <h2>{t("businessTitle")}</h2>
            </div>
            <div>
              <p>{t("businessText")}</p>
              <Enquiry team />
            </div>
          </div>
        </section>
        <section id="faq" className={s.questions}>
          <h2>{t("faqTitle")}</h2>
          <div>
            {[1, 2, 3, 4].map(i => (
              <details key={i}>
                <summary>{t(`question${i}`)}</summary>
                <p>{t(`answer${i}`)}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer className={s.bar}>
        <Brand />
        <a href={`mailto:${email}`}>{email}</a>
        <LocaleSwitcher />
      </footer>
    </div>
  );
}
