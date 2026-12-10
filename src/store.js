/* Persistent profile: best score, coin bank, unlocked ships, upgrades, settings. */

import { cg } from "./sdk.js";

const DEFAULT = {
  v: 2,
  best: 0,
  bestCombo: 1,
  coins: 0,
  runs: 0,
  ship: "vector",
  owned: ["vector"],
  upg: { magnet: 0, over: 0, shield: 0 },
  lang: "en",
  sound: true,
};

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
  s.sound = s.sound !== false;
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

export function setBest(score, combo) {
  if (score > data.best) {
    data.best = Math.floor(score);
    data.bestCombo = Math.max(data.bestCombo, combo);
    saveData();
    return true;
  }
  return false;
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

export function setLangPref(lang) {
  data.lang = lang === "ko" ? "ko" : "en";
  saveData();
}

export function setSoundPref(on) {
  data.sound = !!on;
  saveData();
}

export function upgradeLevel(id) {
  return data.upg[id] || 0;
}
