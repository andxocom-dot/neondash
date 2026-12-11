/* Locale resolver. Copy decks live in ./locales/*.js so translators can work
   on one file per language; English is the base and the fallback. */

import en from "./locales/en.js";
import ko from "./locales/ko.js";

const STRINGS = { en, ko };
export const LANGS = ["en", "ko"];

let lang = "en";

function normalize(next) {
  if (typeof next !== "string") return "en";
  const code = next.toLowerCase().split(/[-_]/)[0];
  return STRINGS[code] ? code : "en";
}

/** Rewrites every element that declares a copy key. */
export function applyStatic(root) {
  const scope = root || document;
  scope.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const val = STRINGS[lang][key] ?? STRINGS.en[key];
    if (val !== undefined) el.textContent = val;
  });
  scope.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const key = el.getAttribute("data-i18n-aria");
    const val = STRINGS[lang][key] ?? STRINGS.en[key];
    if (val !== undefined) el.setAttribute("aria-label", val);
  });
  scope.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    const val = STRINGS[lang][key] ?? STRINGS.en[key];
    if (val !== undefined) el.setAttribute("title", val);
  });
}

export function setLang(next) {
  lang = normalize(next);
  document.documentElement.lang = lang;
  applyStatic(document);
  document.querySelectorAll("#langSeg button").forEach((b) => {
    b.classList.toggle("on", b.dataset.lang === lang);
  });
  return lang;
}

export function getLang() { return lang; }

/** True when this locale has a real translation for the key. */
export function has(key) {
  return STRINGS[lang][key] !== undefined;
}

export function t(key, vars) {
  let out = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  if (vars) for (const k in vars) out = out.split(`{${k}}`).join(vars[k]);
  return out;
}

export function fmt(n) {
  return Math.floor(n).toLocaleString(lang === "ko" ? "ko-KR" : "en-US");
}

/** Locale string from the CrazyGames system info ("ko-KR" -> "ko"). */
export function localeToLang(locale) {
  if (!locale) return null;
  const code = String(locale).toLowerCase().split(/[-_]/)[0];
  return STRINGS[code] ? code : "en";
}
