/* Persistent profile: records, coin bank, ships, upgrades, settings and the
   local daily / streak / weekly history shown on the title and result screens. */

import { cg } from "./sdk.js";

const DEFAULT = {
  v: 3,
  best: 0,
  bestCombo: 1,
  coins: 0,
  runs: 0,
  ship: "vector",
  owned: ["vector"],
  upg: { magnet: 0, over: 0, shield: 0, dash: 0, turbo: 0 },
  lang: "en",
  langManual: false,
  sound: true,
  volume: 0.62,
  reduceMotion: false,
  tutDone: false,
  daily: { date: "", best: 0 },
  streak: { days: 0, last: "" },
  week: { key: "", runs: [] },
};

/* Local calendar helpers (the profile is per device, so local time is right). */
function dayKey(d) {
  const x = d || new Date();
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

function weekKey(d) {
  const x = d ? new Date(d.getTime()) : new Date();
  const day = (x.getDay() + 6) % 7; // Monday = 0
  const monday = new Date(x.getFullYear(), x.getMonth(), x.getDate() - day);
  return dayKey(monday);
}

function daysBetween(a, b) {
  if (!a || !b) return 999;
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  const t1 = Date.UTC(ay, am - 1, ad);
  const t2 = Date.UTC(by, bm - 1, bd);
  return Math.round((t2 - t1) / 86400000);
}

function sanitize(raw) {
  const s = { ...DEFAULT, ...(raw || {}) };
  s.upg = { ...DEFAULT.upg, ...((raw && raw.upg) || {}) };
  s.owned = Array.isArray(raw && raw.owned) && raw.owned.length ? raw.owned.filter((x) => typeof x === "string") : ["vector"];
  if (!s.owned.includes("vector")) s.owned.unshift("vector");
  s.best = Math.max(0, Number(s.best) || 0);
  s.coins = Math.max(0, Math.floor(Number(s.coins) || 0));
  s.runs = Math.max(0, Math.floor(Number(s.runs) || 0));
  s.bestCombo = Math.max(1, Number(s.bestCombo) || 1);
  s.lang = s.lang === "ko" ? "ko" : "en";
  s.langManual = !!s.langManual;
  s.sound = s.sound !== false;
  s.volume = Math.max(0, Math.min(1, Number(s.volume)));
  if (!Number.isFinite(s.volume)) s.volume = DEFAULT.volume;
  s.reduceMotion = !!s.reduceMotion;
  s.tutDone = !!s.tutDone;
  const today = dayKey();
  if (!s.daily || typeof s.daily !== "object") s.daily = { date: "", best: 0 };
  s.daily = { date: typeof s.daily.date === "string" ? s.daily.date : "", best: Math.max(0, Number(s.daily.best) || 0) };
  if (s.daily.date !== today) { s.daily.date = today; s.daily.best = 0; }
  if (!s.streak || typeof s.streak !== "object") s.streak = { days: 0, last: "" };
  s.streak = {
    days: Math.max(0, Math.floor(Number(s.streak.days) || 0)),
    last: typeof s.streak.last === "string" ? s.streak.last : "",
  };
  // A streak only survives while the last run was today or yesterday.
  if (s.streak.last && daysBetween(s.streak.last, today) > 1) s.streak.days = 0;
  if (!s.week || typeof s.week !== "object") s.week = { key: "", runs: [] };
  s.week.runs = Array.isArray(s.week.runs)
    ? s.week.runs
        .filter((r) => r && Number.isFinite(Number(r.s)))
        .map((r) => ({ s: Math.max(0, Math.floor(Number(r.s))), c: Math.max(0, Math.floor(Number(r.c) || 0)), t: Number(r.t) || 0 }))
        .slice(0, 5)
    : [];
  if (s.week.key !== weekKey()) { s.week.key = weekKey(); s.week.runs = []; }
  for (const k of Object.keys(DEFAULT.upg)) {
    s.upg[k] = Math.max(0, Math.min(9, Math.floor(Number(s.upg[k]) || 0)));
  }
  return s;
}

let data = sanitize(cg.load());

export function saveData() {
  try { cg.save(data); } catch (e) {}
}

export function profile() { return data; }

export function refreshProfile() {
  data = sanitize(cg.load());
  return data;
}

export function today() { return dayKey(); }
export function thisWeek() { return weekKey(); }

export function setBest(score, combo) {
  if (score > data.best) {
    data.best = Math.floor(score);
    data.bestCombo = Math.max(data.bestCombo, combo);
    saveData();
    return true;
  }
  return false;
}

/** One call per finished run: best, daily, streak and the local weekly top 5. */
export function recordRun(score, coins, combo) {
  const s = Math.max(0, Math.floor(score));
  const c = Math.max(0, Math.floor(coins));
  const isBest = s > data.best;
  if (isBest) {
    data.best = s;
    data.bestCombo = Math.max(data.bestCombo, combo || 1);
  }
  const todayK = dayKey();
  if (data.daily.date !== todayK) { data.daily.date = todayK; data.daily.best = 0; }
  if (s > data.daily.best) data.daily.best = s;

  const diff = daysBetween(data.streak.last, todayK);
  if (diff === 0) { /* already counted today */ }
  else if (diff === 1) data.streak.days += 1;
  else data.streak.days = 1;
  data.streak.last = todayK;

  const wk = weekKey();
  if (data.week.key !== wk) { data.week.key = wk; data.week.runs = []; }
  data.week.runs.push({ s, c, t: Date.now() });
  data.week.runs.sort((a, b) => b.s - a.s);
  data.week.runs = data.week.runs.slice(0, 5);

  data.runs += 1;
  saveData();
  return isBest;
}

export function addCoins(n) {
  data.coins = Math.max(0, data.coins + Math.floor(n));
  saveData();
}

export function spendCoins(n) {
  if (data.coins < n) return false;
  data.coins -= n;
  saveData();
  return true;
}

export function bumpRuns() {
  data.runs += 1;
  saveData();
}

export function setShip(id) {
  data.ship = id;
  if (!data.owned.includes(id)) data.owned.push(id);
  saveData();
}

export function unlockShip(id) {
  if (!data.owned.includes(id)) data.owned.push(id);
  saveData();
}

export function setUpgrade(id, level) {
  data.upg[id] = level;
  saveData();
}

export function setLangPref(lang, manual) {
  data.lang = lang === "ko" ? "ko" : "en";
  if (manual) data.langManual = true;
  saveData();
}

export function setSoundPref(on) {
  data.sound = !!on;
  saveData();
}

export function setVolumePref(v) {
  data.volume = Math.max(0, Math.min(1, Number(v) || 0));
  saveData();
}

export function setReduceMotion(on) {
  data.reduceMotion = !!on;
  saveData();
}

export function setTutorialPref(on) {
  data.tutDone = !on;
  saveData();
}

export function markTutorialDone() {
  if (data.tutDone) return;
  data.tutDone = true;
  saveData();
}

export function upgradeLevel(id) {
  return data.upg[id] || 0;
}
