// Shared by Next and the standalone public export. Keep this module self-contained.
export function mountDialPad(root: HTMLElement, codes: Record<string, string[]>,
  fr: boolean, initial = "", onChange?: (number: string) => void) {
  const t = (en: string, french: string) => fr ? french : en;
  const language = fr ? "fr" : "en";
  const names = new Intl.DisplayNames([language], {type:"region"});
  const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
  const aliases: Record<string, string> = {uk:"GB", usa:"US", uae:"AE", drc:"CD"};
  const rows = Object.entries(codes).map(([id, [code, trunk]]) => {
    const name = names.of(id) || id;
    const prefix = "+" + (code.length === 4 && code.startsWith("1") ? "1-" + code.slice(1) : code);
    return {id, name, code, trunk, prefix, terms:norm(name + " " + id)};
  }).sort((a,b) => a.name.localeCompare(b.name, language));
  const us = rows.find(row => row.id === "US")!;
  let current = us, national = "", number = "";
  const el = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const button = (id: string) => el<HTMLButtonElement>(id);
  const country = button("#country"), tools = button("#tools-number");
  const input = el<HTMLInputElement>("#digits"), query = el<HTMLInputElement>("#country-query");
  const menu = el("#countries"), options = el("#number-menu"), list = el("#country-list");
  const hint = el("#hint"), message = hint.textContent;
  const keys = root.querySelectorAll<HTMLButtonElement>("[data-key]");
  const controller = new AbortController();
  const {signal} = controller;
  const click = (selector: string, handler: () => void) =>
    el(selector).addEventListener("click", handler, {signal});
  const close = () => {
    country.setAttribute("aria-expanded", "false");
    tools.setAttribute("aria-expanded", "false");
    menu.hidden = options.hidden = true;
  };
  const focus = () => input.focus({preventScroll:true});
  // A rejected paste must never leave the previous destination callable.
  function reject(reason: string) {
    number = "";
    onChange?.("");
    button("#copy-number").disabled = true;
    input.value = national;
    hint.textContent = reason;
  }
  function update(value: string, selected = current) {
    const raw = value.trim().replace(/^00/, "+");
    let digits = raw.replace(/[\s().-]/g, "");
    if (!/^\+?[0-9*#]*$/.test(digits)) {
      reject(t("Enter a phone number only.", "Saisissez uniquement un numéro."));
      return;
    }
    if (digits.startsWith("+")) {
      const parts = digits.slice(1);
      const matches = rows.filter(r => parts.startsWith(r.code)).sort((a,b) => b.code.length - a.code.length);
      if (!matches.length) {
        // Allow typing a partial prefix, but invalidate any earlier price immediately.
        number = "";
        onChange?.("");
        national = input.value = digits.slice(0, 16);
        hint.textContent = t("Enter a valid country code.", "Saisissez un indicatif valide.");
        el("#erase").hidden = false;
        el("#mic-info").hidden = true;
        button(".clear").disabled = false;
        button("#copy-number").disabled = true;
        keys.forEach(key => key.disabled = false);
        return;
      }
      const code = matches[0].code;
      const defaults: Record<string,string> = {"1":"US", "44":"GB", "7":"RU", "61":"AU", "39":"IT", "33":"FR", "358":"FI"};
      const preferred = selected.code === code ? selected.id : defaults[code];
      selected = matches.find(r => r.id === preferred) || matches[0];
      digits = parts.slice(selected.code.length);
    }
    if (selected.trunk && digits.startsWith(selected.trunk)) digits = digits.slice(1);
    if (selected.code.length + digits.length > 15) {
      reject(t("15 digits maximum including the code.", "15 chiffres maximum, indicatif compris."));
      return;
    }
    current = selected;
    national = digits;
    input.value = national;
    number = national && /^\d+$/.test(national) ? "+" + current.code + national : "";
    el("#prefix").textContent = current.prefix;
    el(".dd-flag").dataset.iso = current.id;
    country.setAttribute("aria-label", current.name + " " + current.prefix);
    el("#erase").hidden = !national;
    el("#mic-info").hidden = !!national;
    button(".clear").disabled = !national;
    button("#copy-number").disabled = !number;
    keys.forEach(k => k.disabled = digits.length + current.code.length >= 15);
    hint.textContent = national && !number ? t("Use digits only for calls.", "Utilisez uniquement des chiffres.") : message;
    onChange?.(number);
  }
  function showCountries() {
    const term = norm(query.value);
    const digits = term.replace(/^\+/, "").replace(/[\s-]/g, "");
    const exact = term ? aliases[term] || term.toUpperCase() : current.id;
    const score = (r: typeof current) => r.id === exact ? 0 : r.code === digits || norm(r.name) === term ? 1 :
      r.terms.startsWith(term) ? 2 : 3;
    const matches = rows.filter(r => r.id === exact || r.terms.includes(term) || r.code.startsWith(digits));
    matches.sort((a,b) => score(a) - score(b));
    list.replaceChildren();
    for (const row of matches) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "country-item";
      item.tabIndex = -1;
      item.setAttribute("aria-pressed", String(row === current));
      const flag = document.createElement("span"), name = document.createElement("span");
      flag.className = "dd-flag";
      flag.dataset.iso = row.id;
      flag.setAttribute("aria-hidden", "true");
      name.textContent = row.name;
      const prefix = document.createElement("span");
      prefix.textContent = row.prefix;
      item.append(flag, name, prefix);
      item.onclick = () => {
        close();
        update(national.startsWith("+") ? "" : national, row);
        focus();
      };
      list.append(item);
    }
    if (!matches.length) list.textContent = t("No matching countries.", "Aucun pays trouvé.");
    list.scrollTop = 0;
  }
  click("#country", () => {
    const open = menu.hidden;
    close();
    if (!open) return;
    country.setAttribute("aria-expanded", "true");
    menu.hidden = false;
    query.value = "";
    showCountries();
    query.focus({preventScroll:true});
  });
  query.addEventListener("input", showCountries, {signal});
  menu.addEventListener("keydown", e => {
    if (e.isComposing) return;
    const active = document.activeElement;
    if (e.key === "Tab" && active !== query) {
      query.focus({preventScroll:true});
    }
    if (e.key === "Enter" && active === query) {
      e.preventDefault();
      list.querySelector("button")?.click();
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ?
        (active === query ? list.firstElementChild : active?.nextElementSibling) :
        (active === query ? list.lastElementChild : active?.previousElementSibling || query);
      if (next instanceof HTMLElement) next.focus();
    }
  }, {signal});
  root.addEventListener("keydown", e => {
    if (e.key === "Escape" && (!menu.hidden || !options.hidden)) {
      const opener = menu.hidden ? tools : country;
      close();
      opener.focus({preventScroll:true});
    }
  }, {signal});
  const dismiss = (e: Event) => {
    const target = e.target as Node;
    if (!menu.hidden && !menu.contains(target) && !country.contains(target)) close();
    if (!options.hidden && !options.contains(target) && !tools.contains(target)) close();
  };
  document.addEventListener("pointerdown", dismiss, {signal});
  document.addEventListener("focusin", dismiss, {signal});
  input.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      button(".dd-call").click();
    }
  }, {signal});
  const edit = () => {
    if (input.value === national) return;
    const end = input.selectionStart, old = input.value;
    update(old);
    if (end !== null && end < old.length) {
      const position = Math.max(0, input.value.length - old.slice(end).replace(/\D/g, "").length);
      input.setSelectionRange(position, position);
    }
  };
  input.addEventListener("input", edit, {signal});
  input.addEventListener("change", edit, {signal});
  input.addEventListener("paste", e => {
    const raw = e.clipboardData?.getData("text");
    if (raw) { e.preventDefault(); update(raw); }
  }, {signal});
  keys.forEach(key => key.addEventListener("click", () => update(national + key.dataset.key), {signal}));
  click("#erase", () => update(national.slice(0, -1)));
  click("#mic-info", () => {
    hint.textContent = onChange ? t("Microphone requested at call time.", "Micro demandé lors de l’appel.")
      : t("Microphone off in preview.", "Micro désactivé dans l’aperçu.");
  });
  click("#tools-number", () => {
    const open = options.hidden;
    close();
    if (open) {
      options.hidden = false;
      tools.setAttribute("aria-expanded", "true");
      button("#type-number").focus({preventScroll:true});
    }
  });
  click("#type-number", () => { close(); focus(); });
  click("#copy-number", async () => {
    close();
    tools.focus({preventScroll:true});
    try {
      await navigator.clipboard.writeText(number);
      hint.textContent = t("Number copied.", "Numéro copié.");
    } catch {
      hint.textContent = t("Copy unavailable.", "Copie indisponible.");
    }
  });
  const clear = document.querySelector<HTMLDialogElement>("#clear-box");
  const reset = () => { update("", us); country.focus({preventScroll:true}); };
  click(".clear", () => {
    close();
    if (clear) clear.showModal();
    else if (window.confirm(t("Clear this number?", "Effacer ce numéro ?"))) reset();
  });
  clear?.querySelector("#reset-number")?.addEventListener("click", () => {
    clear.close();
    reset();
  }, {signal});
  if (!onChange) {
    click("#call-preview", () => {
      if (!/^\+[1-9]\d{6,14}$/.test(number)) {
        hint.textContent = t("Enter a number to preview a call.", "Saisissez un numéro pour l’aperçu.");
        focus();
        return;
      }
      const preview = document.querySelector<HTMLDialogElement>("#preview-box");
      if (preview) {
        preview.querySelector("#preview-number")!.textContent = number;
        preview.showModal();
      } else {
        hint.textContent = t("Preview only. No call was placed.", "Aperçu uniquement. Aucun appel passé.");
      }
    });
  }
  update(initial);
  return () => controller.abort();
}
