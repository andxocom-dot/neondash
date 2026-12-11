/* ============================================================
   NEON DASH — game engine
   Canvas 2.5D perspective lane runner. No build step, no deps.
   ============================================================ */

import { cg } from "./sdk.js";
import { audio } from "./audio.js";
import { t, setLang, getLang, fmt, applyStatic, localeToLang } from "./i18n.js";
import { SHIPS, shipById, UPGRADES, upgradeById, themeForSector } from "./ships.js";
import * as store from "./store.js";

/* ---------------- tuning ---------------- */
const SPAWN_Z = 1650;
const FOCAL = 430;
const BASE_SPEED = 800;
const SPEED_PER_SECTOR = 140;
const SPEED_CAP = 2350;
const SECTOR_TIME = 15;
const DASH_CD = 1.18;
const PHASE_TIME = 0.3;
const OVERDRIVE_TIME = 6.5;
const MAX_PARTICLES = 420;
const MIDGAME_EVERY = 2;
const MUSIC_RUN = 0.9;     // music bus level during a run
const MUSIC_TITLE = 0.34;  // quieter loop behind the title/menus
const HYPER_EVERY = 180;   // a bonus section every 3 minutes
const HYPER_TIME = 15;

/* Fixed simulation step: physics, spawns and scoring advance at 60 Hz no matter
   what the display refresh rate is. The renderer interpolates between steps. */
const STEP = 1 / 60;
const MAX_STEPS = 8;      // ~7.5 fps floor; below that time is dropped, not stretched
const FRAME_CLAMP = 0.25; // a tab that was hidden must not fast-forward the run
const SHAKE_TIME = 0.1;   // screen shake never outlives 100 ms

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const rand = (a, b) => a + Math.random() * (b - a); // visual only (particles, fx)
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

/* Seeded PRNG used for every gameplay decision so a run is reproducible
   frame-rate to frame-rate (and for automated checks). */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

const $ = (id) => document.getElementById(id);

/* ============================================================
   Game
   ============================================================ */
class Game {
  constructor() {
    this.app = $("app");
    this.canvas = $("stage");
    this.ctx = this.canvas.getContext("2d", { alpha: false });
    this.state = "boot";
    this.time = 0;
    this.last = 0;
    this.acc = 0;
    this.alpha = 0;       // render interpolation factor between fixed steps
    this.stepCount = 0;   // fixed steps run in the current run
    this.tutorial = null; // onboarding script (first run only)
    this.tutorialEnabled = true;
    this.stepHook = null; // test seam: called with the step index before each step
    this.fixedSeed = null; // tests pin this for a reproducible run
    this.rng = mulberry32(0x9e3779b9);
    this.dpr = 1;
    this.W = 1; this.H = 1;
    this.shake = 0;
    this.shakeT = 0;
    this.hitstop = 0;
    this.flashT = 0;
    this.timeScale = 1;
    this.slowmo = 0;

    this.player = this.freshPlayer();
    this.obstacles = [];
    this.coins = [];
    this.powerups = [];
    this.particles = [];
    this.texts = [];
    this.banner = null;

    this.score = 0;
    this.displayScore = 0;
    this.sector = 1;
    this.sectorT = 0;
    this.distance = 0;
    this.speed = BASE_SPEED;
    this.coinsRun = 0;
    this.combo = 0;
    this.mult = 1;
    this.comboT = 0;
    this.gauge = 0;
    this.overdriveActive = false;
    this.overdriveT = 0;
    this.readyT = 0;
    this.spawnT = 0.8;
    this.patternCount = 0;
    this.prevFree = [0, 1, 2];
    this.prevLastDz = 0;
    this.lastSpawnAt = null;
    this.powerupT = 7;
    this.runsSinceAd = 0;
    this.revived = false;
    this.doubled = false;
    this.tilt = 0;

    this.save = store.profile();
    this.updateMetrics();
    this.cacheDom();
    this.bindUI();
    this.bindInput();

    this.boot().catch(() => this.showTitle());

    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  freshPlayer() {
    return {
      lane: 1,
      lanePos: 1,
      dashCd: 0,
      phaseT: 0,
      invulnT: 0,
      shield: 0,
      magnetT: 0,
      roll: 0,
      bob: 0,
    };
  }

  /* ---------------- deterministic gameplay rng ----------------
     Only spawn/pattern decisions use this stream: draw code keeps Math.random,
     so a 144 Hz frame can never shift the sequence a 60 Hz frame produced. */
  seedRng(seed) {
    this.rngSeed = seed >>> 0;
    this.rng = mulberry32(this.rngSeed);
  }

  addShake(n) {
    if (this.motionOff) { this.shake = 0; this.shakeT = 0; return; }
    this.shake = Math.max(this.shake, n);
    this.shakeT = SHAKE_TIME;
  }

  gr(a, b) { return a + this.rng() * (b - a); }
  gpick(arr) { return arr[(this.rng() * arr.length) | 0]; }
  /** Automated checks pin the seed; live play gets a fresh one per run. */
  setSeed(seed) { this.fixedSeed = seed >>> 0; }

  /* ---------------- boot ---------------- */

  /* CrazyGames device class / locale. Falls back to the stored choice or the
     browser language when the SDK is slow, then adopts the SDK answer. */
  applyPlatformPrefs() {
    const sys = cg.system || {};
    const dt = sys.deviceType;
    if (dt) this.app.classList.toggle("is-touch", dt === "mobile" || dt === "tablet");
    const lang = localeToLang(sys.locale);
    if (lang && !store.profile().langManual) {
      if (lang !== getLang()) {
        setLang(lang);
        store.setLangPref(lang);
        this.save = store.profile();
        if (this.dom && this.dom.soundLabel) this.syncStaticLabels();
        if (this.state === "hangar") this.buildHangar();
      }
    }
  }

  bootFailed() {
    if (this.state !== "boot") return;
    const btn = this.dom && this.dom.btnBootRetry;
    if (btn) btn.hidden = false;
    const hint = document.querySelector('.overlay[data-overlay="boot"] .hint');
    if (hint) hint.textContent = t("bootSlow");
  }

  async boot() {
    applyStatic(document);
    setLang(this.save.lang);
    audio.setMuted(!this.save.sound);
    audio.setVolume(this.save.volume);
    this.motionOff = !!this.save.reduceMotion;
    this.app.classList.toggle("reduce-motion", this.motionOff);
    this.applySettings();

    // Device class: SDK answer wins once it arrives, this is the instant guess.
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    this.app.classList.toggle("is-touch", !!coarse);

    // Never hold the title hostage to the SDK handshake (reviewers see <1.5s).
    this._bootRetryT = setTimeout(() => this.bootFailed(), 4500);
    window.addEventListener("error", () => this.bootFailed());

    cg.loadingStart();
    const handshake = cg.init()
      .then((ok) => {
        if (ok) this.applyPlatformPrefs();
        return ok;
      })
      .catch(() => false);
    await Promise.race([handshake, sleep(900)]);

    // CrazyGames platform mute must silence the game too.
    this.platformMuted = cg.isMuted();
    audio.setMuted(this.platformMuted || !store.profile().sound);
    cg.onMuteChange((m) => {
      this.platformMuted = !!m;
      audio.setMuted(this.platformMuted || !store.profile().sound);
    });

    cg.loadingStop();
    clearTimeout(this._bootRetryT);
    this.showTitle();
  }

  cacheDom() {
    const ids = [
      "hudScore", "hudBest", "hudSector", "hudCombo", "hudComboN", "hudCoins", "hudBuffs", "hudGauge", "hudGaugePct",
      "hudGaugeWrap", "btnSound", "btnSound2", "soundLabel", "btnPause", "btnDash",
      "titleBest", "titleCoins", "btnPlay", "btnHangar", "btnHow", "legend", "langSeg",
      "pauseScore", "pauseSector", "pauseCoins", "btnResume", "btnQuit", "btnPauseSound",
      "overVerdict", "overSub", "overScore", "overBest", "overSector", "overCombo", "overCoins",
      "overDist", "adzone", "btnRevive", "reviveLabel", "btnDouble", "doubleLabel", "adnote",
      "btnRetry", "btnOverHangar", "btnHome", "hangarCoins", "shipGrid", "upgList",
      "btnHangarPlay", "btnHangarBack", "toast", "hintbar", "btnHowBack", "btnBootRetry",
      "btnSkip", "btnTut", "tutCard", "tutText", "tutIco", "ctrlHint",
      "titleGoal", "titleGoalName", "titleGoalBar", "titleGoalNote",
      "titleDaily", "titleStreak", "overGoal", "overGoalName", "overGoalBar",
      "overGoalNote", "btnOverBuy", "overHistory", "btnSettings", "btnPauseSettings",
      "setVolume", "setVolumeVal", "setMute", "setMotion", "btnSetBack",
    ];
    this.dom = {};
    for (const id of ids) this.dom[id] = $(id);
    this.panels = Array.from(document.querySelectorAll("[data-overlay]"));
  }

  /* ---------------- UI wiring ---------------- */
  bindUI() {
    const click = (id, fn) => this.dom[id] && this.dom[id].addEventListener("click", (e) => { e.preventDefault(); fn(e); });
    click("btnPlay", () => this.startRun());
    click("btnHangar", () => this.openHangar());
    click("btnHow", () => this.openControls());
    click("btnHowBack", () => this.closeControls());
    click("btnResume", () => this.resume());
    click("btnQuit", () => this.quitToTitle());
    click("btnPause", () => (this.state === "play" ? this.pause() : this.resume()));
    click("btnRetry", () => this.retry());
    click("btnHome", () => this.quitToTitle());
    click("btnOverHangar", () => this.openHangar());
    click("btnHangarBack", () => this.showTitle());
    click("btnHangarPlay", () => this.startRun());
    click("btnRevive", () => this.watchRevive());
    click("btnDouble", () => this.watchDouble());
    click("btnSound", () => this.toggleSound());
    click("btnSound2", () => this.toggleSound());
    click("btnPauseSound", () => this.toggleSound());
    click("btnDash", (e) => { e.stopPropagation(); this.dash(); });
    click("btnBootRetry", () => location.reload());
    click("btnSkip", () => this.endTutorial(false));
    click("btnTut", () => this.toggleTutorial());
    click("btnOverBuy", () => this.buyNextGoal());
    click("btnSettings", () => this.openSettings());
    click("btnPauseSettings", () => this.openSettings());
    click("btnSetBack", () => this.closeSettings());
    click("setMute", () => { this.toggleSound(); this.applySettings(); });
    click("setMotion", () => {
      store.setReduceMotion(!store.profile().reduceMotion);
      this.applySettings();
      audio.sfx("ui");
    });
    if (this.dom.setVolume) {
      this.dom.setVolume.addEventListener("input", (e) => {
        store.setVolumePref(Number(e.target.value) / 100);
        audio.setVolume(store.profile().volume);
        this.syncVolumeUi();
      });
    }

    /* The whole result screen is a retry button (buttons keep their own jobs). */
    this.panels.filter((p) => p.dataset.overlay === "over").forEach((p) => {
      p.addEventListener("click", (e) => {
        if (this.state !== "over") return;
        if (e.target.closest("button, .adzone")) return;
        if (performance.now() - (this.overShownAt || 0) < 350) return;
        this.retry();
      });
    });

    this.dom.langSeg.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => this.changeLang(b.dataset.lang));
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.state === "play") this.pause();
      else if (!document.hidden && this.state === "play") this.requestWakeLock();
    });
    window.addEventListener("blur", () => { if (this.state === "play") this.pause(); });
  }

  /* ---------------- settings panel ---------------- */
  openSettings() {
    if (this.state === "play" || this.state === "boot") return;
    this.returnPanel = this.state === "settings" ? this.returnPanel : this.state;
    this.state = "settings";
    this.app.dataset.panel = "settings";
    for (const p of this.panels) p.classList.toggle("show", p.dataset.overlay === "settings");
    this.applySettings();
    audio.sfx("ui");
  }

  closeSettings() {
    const back = this.returnPanel || "title";
    audio.sfx("ui");
    if (back === "hangar") return this.openHangar();
    if (back === "pause") { this.setPanel("pause"); return; }
    this.showTitle();
  }

  /* Volume slider, mute and reduced-motion state live in one place. */
  applySettings() {
    const prof = store.profile();
    audio.setVolume(prof.volume);
    audio.setMuted(this.platformMuted || !prof.sound);
    this.motionOff = !!prof.reduceMotion;
    this.app.classList.toggle("reduce-motion", this.motionOff);
    this.syncVolumeUi();
    this.syncMotionUi();
    this.syncSoundUi();
  }

  syncVolumeUi() {
    const prof = store.profile();
    if (this.dom.setVolume) this.dom.setVolume.value = String(Math.round(prof.volume * 100));
    if (this.dom.setVolumeVal) this.dom.setVolumeVal.textContent = Math.round(prof.volume * 100) + "%";
  }

  syncMotionUi() {
    const on = !!store.profile().reduceMotion;
    const btn = this.dom.setMotion;
    if (btn) {
      btn.textContent = on ? t("on") : t("off");
      btn.classList.toggle("on", on);
    }
  }

  syncMuteUi() {
    const on = !!store.profile().sound;
    const btn = this.dom.setMute;
    if (btn) {
      btn.textContent = on ? t("on") : t("off");
      btn.classList.toggle("on", on);
    }
  }

  /* ---------------- controls panel ---------------- */
  openControls() {
    if (this.state === "play" || this.state === "boot") return;
    this.returnPanel = this.state === "controls" ? this.returnPanel : this.state;
    this.state = "controls";
    this.app.dataset.panel = "controls";
    for (const p of this.panels) p.classList.toggle("show", p.dataset.overlay === "controls");
    audio.sfx("ui");
  }

  closeControls() {
    const back = this.returnPanel || "title";
    audio.sfx("ui");
    if (back === "hangar") { this.openHangar(); return; }
    this.showTitle();
  }

  /* ---------------- next unlock goal ---------------- */
  nextGoal() {
    const prof = store.profile();
    const options = [];
    for (const up of UPGRADES) {
      const lvl = prof.upg[up.id] || 0;
      if (lvl < up.max) {
        options.push({ kind: "upg", id: up.id, level: lvl + 1,
                       label: `${t(up.nameKey)} · ${t("level")} ${lvl + 1}`, cost: up.cost(lvl) });
      }
    }
    for (const ship of SHIPS) {
      if (!prof.owned.includes(ship.id)) options.push({ kind: "ship", id: ship.id, label: ship.name, cost: ship.price });
    }
    if (!options.length) return null;
    options.sort((a, b) => a.cost - b.cost);
    const next = options[0];
    return { ...next, have: prof.coins, left: Math.max(0, next.cost - prof.coins) };
  }

  /** One tap from the result screen to the next permanent unlock. */
  buyNextGoal() {
    const g = this.nextGoal();
    if (!g || g.left > 0) return;
    if (!store.spendCoins(g.cost)) return;
    if (g.kind === "upg") store.setUpgrade(g.id, g.level);
    else { store.unlockShip(g.id); store.setShip(g.id); }
    this.save = store.profile();
    audio.sfx("buy");
    this.toast(t("upgradeBought") + " · " + g.label, "good");
    this.renderOverGoal();
    this.renderGoal();
  }

  renderOverGoal() {
    const box = this.dom.overGoal;
    if (!box) return;
    const g = this.nextGoal();
    if (!g) { box.style.display = "none"; return; }
    box.style.display = "";
    this.dom.overGoalName.textContent = `${g.label} · ◈ ${fmt(g.cost)}`;
    this.dom.overGoalBar.style.width = Math.min(100, Math.round((g.have / Math.max(1, g.cost)) * 100)) + "%";
    const btn = this.dom.btnOverBuy;
    const ready = g.left <= 0;
    btn.textContent = ready ? t("buy") : t("coinsLeft", { n: fmt(g.left) });
    btn.disabled = !ready;
    btn.classList.toggle("no", !ready);
    this.dom.overGoalNote.textContent = `${fmt(g.have)} / ${fmt(g.cost)} ◈`;
  }

  renderHistory() {
    const el = this.dom.overHistory;
    if (!el) return;
    const runs = store.profile().week.runs || [];
    if (!runs.length) { el.textContent = ""; return; }
    el.innerHTML = `<span class="hd">${t("weeklyBest")}</span>` +
      runs.map((r, i) => `<b>${i + 1}) ${fmt(r.s)}</b>`).join(" · ");
  }

  /** Title chip: the cheapest next unlock and how far the coin bank is from it. */
  renderGoal() {
    const box = this.dom.titleGoal;
    if (!box) return;
    const g = this.nextGoal();
    if (!g) {
      box.hidden = false;
      this.dom.titleGoalName.textContent = t("allMaxed");
      this.dom.titleGoalBar.style.width = "100%";
      this.dom.titleGoalNote.textContent = "";
      return;
    }
    box.hidden = false;
    this.dom.titleGoalName.textContent = `${g.label} · ◈ ${fmt(g.cost)}`;
    this.dom.titleGoalBar.style.width = Math.min(100, Math.round((g.have / Math.max(1, g.cost)) * 100)) + "%";
    this.dom.titleGoalNote.textContent = g.left > 0 ? t("coinsLeft", { n: fmt(g.left) }) : t("goalReady");
  }

  /* ---------------- onboarding ---------------- */
  shouldTutorial() {
    return this.tutorialEnabled !== false && !store.profile().tutDone;
  }

  syncTutorialToggle() {
    const btn = this.dom.btnTut;
    if (!btn) return;
    const on = !store.profile().tutDone;
    btn.textContent = `${t("ctlTutorial")}: ${on ? t("on") : t("off")}`;
    btn.classList.toggle("on", on);
  }

  toggleTutorial() {
    const on = !!store.profile().tutDone; // currently off -> turn on
    store.setTutorialPref(on);
    this.syncTutorialToggle();
    audio.sfx("ui");
    this.toast(`${t("ctlTutorial")}: ${on ? t("on") : t("off")}`, "good");
  }

  showTutCard(icon, text) {
    if (!this.dom.tutCard) return;
    this.dom.tutIco.textContent = icon;
    this.dom.tutText.textContent = text;
    this.dom.tutCard.classList.add("on");
    // the card says the same thing: never print the control panel behind it
    this.hideCtrlHint();
  }

  hideTutCard() {
    if (this.dom.tutCard) this.dom.tutCard.classList.remove("on");
  }

  showCtrlHint(seconds) {
    const el = this.dom.ctrlHint;
    if (!el) return;
    this.hideHint();   // one control message at a time
    el.classList.add("on");
    clearTimeout(this._ctrlT);
    if (seconds) this._ctrlT = setTimeout(() => el.classList.remove("on"), seconds * 1000);
  }

  hideCtrlHint() {
    if (this.dom.ctrlHint) this.dom.ctrlHint.classList.remove("on");
    clearTimeout(this._ctrlT);
  }

  spawnCoinLine(lane, z, n) {
    for (let i = 0; i < n; i++) {
      const cz = z + i * 92;
      this.coins.push({ lane, z: cz, pz: cz, taken: false, seed: 1 + i });
    }
  }

  startTutorial() {
    this.app.classList.add("tutoring");
    this.tutorial = { step: -1, stepT: 0, coins: 0, coinsNeed: 0, lane0: this.player.lane, barrier: null, dashUsed: false };
    this.player.invulnT = 0.3;
    this.hideCtrlHint();   // the tutorial card carries the same words
    this.setTutorialStep(0);
  }

  setTutorialStep(i) {
    const tut = this.tutorial;
    if (!tut) return;
    tut.step = i;
    tut.stepT = 0;
    const touch = this.app.classList.contains("is-touch");
    if (i === 0) {
      /* one harmless gate in a neighbouring lane + coins in the player's lane:
         what to dodge and what to grab, shown with real objects */
      const other = this.player.lane === 0 ? 2 : 0;
      const gate = this.mkObs("gate1", other, 1050 - SPAWN_Z);
      gate.tut = true;
      this.obstacles.push(gate);
      this.spawnCoinLine(this.player.lane, 760, 4);
      this.showTutCard("⇄", t(touch ? "tutMove" : "tutMoveDesk"));
    } else if (i === 1) {
      this.spawnCoinLine(this.player.lane, 620, 5);
      tut.coins = 0;
      tut.coinsNeed = 5;
      this.showTutCard("◈", t(touch ? "tutCoin" : "tutCoinDesk"));
    } else if (i === 2) {
      const barrier = this.mkObs("barrier", this.player.lane, 1100 - SPAWN_Z);
      barrier.tut = true;
      tut.barrier = barrier;
      this.obstacles.push(barrier);
      this.showTutCard("⚡", t(touch ? "tutDash" : "tutDashDesk"));
    } else {
      this.endTutorial(true);
    }
  }

  updateTutorial(dt) {
    const tut = this.tutorial;
    if (!tut) return;
    tut.stepT += dt;
    this.player.invulnT = Math.max(this.player.invulnT, 0.25); // can't die while learning
    if (tut.step === 0 && (this.player.lane !== tut.lane0 || tut.stepT >= 4.5)) this.setTutorialStep(1);
    else if (tut.step === 1 && (tut.coins >= tut.coinsNeed || tut.stepT >= 4.5)) this.setTutorialStep(2);
    else if (tut.step === 2 && (tut.dashUsed || tut.stepT >= 5)) this.setTutorialStep(3);
  }

  endTutorial(completed) {
    if (!this.tutorial) return;
    this.tutorial = null;
    this.app.classList.remove("tutoring");
    this.hideTutCard();
    this.obstacles = this.obstacles.filter((o) => !o.tut);
    this.coins = this.coins.filter((c) => c.z > -40);
    this.player.invulnT = Math.max(this.player.invulnT, 1.0);
    this.spawnT = 1.1;
    this.lastSpawnAt = null;
    this.prevFree = [0, 1, 2];
    this.prevLastDz = 0;
    this.patternCount = 0;
    if (completed) {
      store.markTutorialDone();
      this.showTutCard("✓", t("tutDone"));
      // let the "complete" card finish before the control panel replaces it
      setTimeout(() => { this.hideTutCard(); this.showCtrlHint(2.5); }, 900);
      audio.sfx("buy");
    } else {
      store.markTutorialDone();
      this.showCtrlHint(2.5);
      audio.sfx("ui");
    }
  }

  changeLang(lang) {
    setLang(lang);
    store.setLangPref(lang);
    this.save = store.profile();
    audio.sfx("ui");
    this.syncStaticLabels();
    this.applySettings();
    if (this.state === "hangar") this.buildHangar();
    this.refreshAdButtons();
  }

  toggleSound() {
    const on = !store.profile().sound;
    store.setSoundPref(on);
    audio.setMuted(this.platformMuted || !on);
    this.save = store.profile();
    this.syncSoundUi();
    if (on) { audio.unlock(); audio.sfx("ui"); }
  }

  syncSoundUi() {
    this.syncMuteUi();
    const on = store.profile().sound;
    const label = on ? t("soundOn") : t("soundOff");
    if (this.dom.soundLabel) this.dom.soundLabel.textContent = label;
    [this.dom.btnSound, this.dom.btnSound2, this.dom.btnPauseSound].forEach((b) => {
      if (b) b.classList.toggle("muted", !on);
    });
    const w1 = document.querySelector("#icoSound .wave1");
    const w2 = document.querySelector("#icoSound .wave2");
    if (w1 && w2) { w1.style.opacity = on ? 1 : 0.15; w2.style.opacity = on ? 1 : 0.15; }
    document.querySelectorAll("#langSeg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === getLang()));
  }

  /* ---------------- screen wake lock ---------------- */
  async requestWakeLock() {
    try {
      if (!("wakeLock" in navigator) || this._wake) return;
      this._wake = await navigator.wakeLock.request("screen");
      this._wake.addEventListener("release", () => { this._wake = null; });
    } catch (e) { this._wake = null; /* unsupported or denied: keep playing */ }
  }

  releaseWakeLock() {
    try { if (this._wake) { this._wake.release(); this._wake = null; } } catch (e) {}
  }

  syncStaticLabels() {
    if (this.dom.soundLabel) this.dom.soundLabel.textContent = store.profile().sound ? t("soundOn") : t("soundOff");
  }

  /* ---------------- panels ---------------- */
  setPanel(name) {
    this.state = name;
    this.app.dataset.panel = name;
    for (const p of this.panels) p.classList.toggle("show", p.dataset.overlay === name);
  }

  showPanelOnly(name) {
    // keep state; used for overlays like pause over play hud
    this.app.dataset.panel = name;
    for (const p of this.panels) p.classList.toggle("show", p.dataset.overlay === name);
  }

  showTitle() {
    this.setPanel("title");
    this.dom.titleBest.textContent = fmt(store.profile().best);
    this.dom.titleCoins.textContent = fmt(store.profile().coins);
    this.dom.hudBest.textContent = fmt(store.profile().best);
    this.renderGoal();
    this.dom.titleDaily.textContent = fmt(store.profile().daily.best);
    this.dom.titleStreak.textContent = String(store.profile().streak.days || 0);
    this.syncTutorialToggle();
    this.syncStaticLabels();
    document.querySelectorAll("#langSeg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === getLang()));
    this.stopWorldAudio();
    this.startMenuMusic();
  }

  stopWorldAudio() {
    audio.stopMusic();
  }

  /** Quiet loop behind the title/menus once the player has made a gesture. */
  startMenuMusic() {
    if (!audio.ready) return;            // no gesture yet: audio stays untouched
    if (audio.musicOn) { audio.setMusicLevel(MUSIC_TITLE); return; }
    audio.startMusic(MUSIC_TITLE);
  }

  /* ---------------- run lifecycle ---------------- */
  startRun() {
    audio.unlock();
    this.resetRun();
    this.setPanel("play");
    cg.gameplayStart();
    audio.startMusic(MUSIC_RUN);
    this.hideHint();
    this.showCtrlHint(2.5);
    if (this.shouldTutorial()) this.startTutorial();
    this.requestWakeLock();
  }

  resetRun() {
    // A run owns its own timeline: nothing from the title screen or a past run
    // may leak into physics, spawn pacing or the fixed-step counter.
    this.time = 0;
    this.acc = 0;
    this.alpha = 0;
    this.pDist = 0;
    this.rDist = 0;
    this._coinTextAt = 0;
    this.player = this.freshPlayer();
    const upg = store.profile().upg;
    this.player.shield = upg.shield || 0;
    this.magnetBonus = 1.5 * (upg.magnet || 0);
    this.chargeRate = 1 + 0.12 * (upg.over || 0);
    this.dashCdMul = 1 - 0.06 * (upg.dash || 0);
    this.startGauge = Math.min(100, 12 * (upg.turbo || 0));

    this.obstacles.length = 0;
    this.coins.length = 0;
    this.powerups.length = 0;
    this.particles.length = 0;
    this.texts.length = 0;
    this.banner = null;

    this.score = 0;
    this.displayScore = 0;
    this.sector = 1;
    this.sectorT = 0;
    this.distance = 0;
    this.speed = BASE_SPEED;
    this.coinsRun = 0;
    this.combo = 0;
    this.mult = 1;
    this.comboT = 0;
    this.gauge = this.startGauge || 0;
    this.overdriveActive = false;
    this.overdriveT = 0;
    this.readyT = 0;
    this.hyperActive = false;
    this.hyperT = 0;
    this.hyperNext = HYPER_EVERY;
    this.seedRng(this.fixedSeed != null ? this.fixedSeed : (Math.random() * 4294967296) >>> 0);
    this.spawnT = this.gr(0.65, 0.82);
    this.powerupT = this.gr(6, 9);
    this.patternCount = 0;
    this.prevFree = [0, 1, 2];
    this.prevLastDz = 0;
    this.lastSpawnAt = null;
    this.recentWaves = [];
    this.tutorial = null;
    this.app.classList.remove("tutoring");
    this.hideTutCard();
    this.hideCtrlHint();
    this.revived = false;
    this.doubled = false;
    this.coinsBanked = 0;
    this.hitstop = 0;
    this.shake = 0;
    this.shakeT = 0;
    this.stepCount = 0;
    this.timeScale = 1;
    this.slowmo = 0;
    this.tilt = 0;
    this.theme = themeForSector(1);
    audio.setSector(1);
    this.updateHUD(true);
  }

  endRun(reason) {
    if (this.state !== "play") return;
    this.hideHint();
    this.deathReason = reason || "gate";
    this.state = "over";
    this.releaseWakeLock();
    cg.gameplayStop();
    this.stopWorldAudio();
    this.addShake(26);
    this.hitstop = 0;
    this.flashT = 0.38;
    this.app.classList.add("is-hit");
    setTimeout(() => this.app.classList.remove("is-hit"), 140);
    audio.sfx("crash");
    this.burst(this.px(this.player.lanePos, 0), this.base - this.laneW * 0.3, 46, "#ff5fa2", 1.4);

    const earned = Math.max(0, this.coinsRun - this.coinsBanked);
    // best / daily / streak / weekly top-5 / run count in one recorded run
    this.isNewBest = store.recordRun(this.score, earned, this.mult);
    // only bank what has not been banked yet (a revive keeps earlier coins)
    store.addCoins(earned);
    this.coinsBanked = this.coinsRun;
    this.runsSinceAd += 1;
    this.save = store.profile();

    this.dom.overVerdict.textContent = this.isNewBest ? t("newBest") : t("gameOver");
    this.dom.overVerdict.classList.toggle("newbest", !!this.isNewBest);
    const reasonKey = {
      gate: "overGate", barrier: "overBarrier", beam: "overBeam",
      sweeper: "overSweeper", revived: "overRevived",
    }[this.deathReason] || "gameOver";
    this.dom.overSub.textContent = t(reasonKey);
    this.dom.overScore.textContent = fmt(this.score);
    this.dom.overBest.textContent = fmt(this.save.best);
    this.dom.overSector.textContent = String(this.sector);
    this.dom.overCombo.textContent = "x" + this.mult;
    this.dom.overCoins.textContent = fmt(this.coinsRun);
    this.dom.overDist.textContent = fmt(Math.floor(this.distance / 10)) + "m";

    this.dom.hudScore.textContent = fmt(this.score);
    this.dom.hudBest.textContent = fmt(this.save.best);

    this.renderOverGoal();
    this.renderHistory();
    this.refreshAdButtons();
    if (this.isNewBest) cg.happytime();

    this.hideTutCard();
    this.hideCtrlHint();
    this.app.classList.remove("tutoring");
    setTimeout(() => {
      if (this.state !== "over") return;
      this.setPanel("over");
      this.overShownAt = performance.now();
      this.syncOverScroll();
    }, 650);
  }

  /** The result footer covers scrolled stats only when they actually overflow. */
  syncOverScroll() {
    const panel = document.querySelector('.overlay[data-overlay="over"] .panel-over');
    const body = panel && panel.querySelector(".over-body");
    if (!panel || !body) return;
    panel.classList.toggle("scrolled", body.scrollHeight > body.clientHeight + 1);
  }

  quitToTitle() {
    if (this.state === "play" || this.state === "pause") {
      // bank what was collected so nothing is lost
      store.addCoins(Math.max(0, this.coinsRun - this.coinsBanked));
      this.coinsBanked = this.coinsRun;
      store.bumpRuns();
      this.coinsRun = 0;
      cg.gameplayStop();
    }
    audio.duck(false);   // a pause must not leave the music bus silenced
    this.stopWorldAudio();
    this.releaseWakeLock();
    this.showTitle();
  }

  retry() {
    audio.sfx("retry");
    this.maybeMidgameAd().then(() => this.startRun());
  }

  async maybeMidgameAd() {
    if (!cg.canOfferRewarded() || this.runsSinceAd < MIDGAME_EVERY) return;
    this.runsSinceAd = 0;
    cg.gameplayStop();
    audio.duck(true);
    this.state = "ad";
    await cg.requestAd("midgame");
    audio.duck(false);
    this.refreshAdButtons();
  }

  /* ---------------- rewarded ads ---------------- */
  refreshAdButtons() {
    const canAds = cg.canOfferRewarded();
    const coins = this.coinsRun || 0;
    const showRevive = canAds && this.state === "over" && !this.revived;
    const showDouble = canAds && this.state === "over" && !this.doubled && coins > 0;
    this.dom.btnRevive.style.display = showRevive ? "" : "none";
    this.dom.btnDouble.style.display = showDouble ? "" : "none";
    this.dom.adzone.style.display = showRevive || showDouble ? "" : "none";
    this.dom.btnRevive.disabled = false;
    this.dom.btnDouble.disabled = false;
    this.dom.reviveLabel.textContent = t("reviveLabel");
    this.dom.doubleLabel.textContent = `${t("doubleLabel")} (+${fmt(coins)})`;
    this.dom.adnote.textContent = t("adNote");
  }

  async watchRevive() {
    if (!cg.canOfferRewarded() || this.revived) return;
    this.dom.btnRevive.disabled = true;
    this.dom.btnDouble.disabled = true;
    this.dom.reviveLabel.textContent = t("adLoading");
    const res = await cg.requestAd("rewarded");
    if (res.ok) {
      this.revived = true;
      this.doRevive();
    } else {
      this.toast(res.reason === "adblock" ? t("adBlocked") : t("adUnavailable"), "bad");
      this.refreshAdButtons();
    }
  }

  async watchDouble() {
    if (!cg.canOfferRewarded() || this.doubled) return;
    this.dom.btnRevive.disabled = true;
    this.dom.btnDouble.disabled = true;
    this.dom.doubleLabel.textContent = t("adLoading");
    const res = await cg.requestAd("rewarded");
    if (res.ok) {
      this.doubled = true;
      store.addCoins(this.coinsRun);
      this.save = store.profile();
      this.dom.overCoins.textContent = fmt(this.coinsRun * 2);
      this.toast(t("doubleUsed"), "good");
      audio.sfx("buy");
      this.refreshAdButtons();
    } else {
      this.toast(res.reason === "adblock" ? t("adBlocked") : t("adUnavailable"), "bad");
      this.refreshAdButtons();
    }
  }

  doRevive() {
    // clear the immediate field, hand back control
    this.obstacles = this.obstacles.filter((o) => o.z > 900);
    this.player = this.freshPlayer();
    this.player.shield = 1;
    this.player.invulnT = 2.6;
    this.player.lane = 1;
    this.player.lanePos = 1;
    this.combo = 0;
    this.mult = 1;
    this.comboT = 0;
    this.hitstop = 0;
    this.shake = 0;
    this.spawnT = 1.0;
    this.prevFree = [0, 1, 2];
    this.prevLastDz = 0;
    this.lastSpawnAt = null;
    this.setPanel("play");
    cg.gameplayStart();
    audio.startMusic(MUSIC_RUN);
    this.showHint();
    this.requestWakeLock();
    this.toast(t("overRevived"), "good");
  }

  /* ---------------- pause ---------------- */
  pause() {
    if (this.state !== "play") return;
    this.savedRun = true;
    this.state = "pause";
    audio.sfx("pause");
    audio.duck(true);
    cg.gameplayStop();
    this.dom.pauseScore.textContent = fmt(this.score);
    this.dom.pauseSector.textContent = String(this.sector);
    this.dom.pauseCoins.textContent = fmt(this.coinsRun);
    this.hideHint();
    this.releaseWakeLock();
    this.showPanelOnly("pause");
  }

  resume() {
    if (this.state !== "pause") {
      if (this.state === "settings" && this.savedRun) { this.setPanel("play"); this.requestWakeLock(); }
      return;
    }
    audio.sfx("resume");
    audio.duck(false);
    cg.gameplayStart();
    this.setPanel("play");
    this.requestWakeLock();
  }

  /* ---------------- hangar ---------------- */
  openHangar() {
    if (this.state === "play") return;
    this.state = "hangar";
    this.app.dataset.panel = "hangar";
    for (const p of this.panels) p.classList.toggle("show", p.dataset.overlay === "hangar");
    this.buildHangar();
    audio.sfx("ui");
  }

  buildHangar() {
    const prof = store.profile();
    this.save = prof;
    this.dom.hangarCoins.textContent = fmt(prof.coins);

    /* ships */
    this.dom.shipGrid.innerHTML = "";
    for (const ship of SHIPS) {
      const owned = prof.owned.includes(ship.id);
      const equipped = prof.ship === ship.id;
      const card = document.createElement("div");
      card.className = "shipcard" + (equipped ? " sel" : "") + (owned ? "" : " locked");
      card.innerHTML = `
        <canvas width="150" height="96"></canvas>
        <div class="nm">${ship.name}</div>
        <div class="pr">${owned ? "" : "◈ " + fmt(ship.price)}</div>
        ${equipped ? '<div class="badge eq">' + t("equipped") + "</div>" : owned ? '<div class="badge">' + t("equip") + "</div>" : ""}
      `;
      card.addEventListener("click", () => this.pickShip(ship));
      this.dom.shipGrid.appendChild(card);
      const cv = card.querySelector("canvas");
      this.drawShipPreview(cv, ship);
    }

    /* upgrades */
    this.dom.upgList.innerHTML = "";
    for (const up of UPGRADES) {
      const lvl = prof.upg[up.id] || 0;
      const maxed = lvl >= up.max;
      const cost = maxed ? 0 : up.cost(lvl);
      const afford = prof.coins >= cost;
      const row = document.createElement("div");
      row.className = "upg";
      const icon = {
        magnet: '<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z"/>',
        bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/>',
        shield: '<path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z"/>',
        dash: '<path d="M5 6l6 6-6 6M13 6l6 6-6 6"/>',
        turbo: '<path d="M12 21a5 5 0 0 0 5-5c0-2-1.2-3.6-2.4-5.2C13.4 9 12.6 6.4 12 3c-.6 3.4-1.4 6-2.6 7.8C8.2 12.4 7 14 7 16a5 5 0 0 0 5 5z"/><path d="M12 21a2 2 0 0 1-2-2c0-1.4 2-4 2-4s2 2.6 2 4a2 2 0 0 1-2 2z"/>',
      }[up.icon];
      row.innerHTML = `
        <div class="ico"><svg viewBox="0 0 24 24">${icon}</svg></div>
        <div class="info">
          <div class="nm">${t(up.nameKey)}</div>
          <div class="ds">${t(up.descKey)}</div>
          <div class="pips">${Array.from({ length: up.max }, (_, i) => `<i class="pip ${i < lvl ? "on" : ""}"></i>`).join("")}</div>
        </div>
        <button class="buy ${maxed ? "max" : afford ? "" : "no"}" ${maxed ? "disabled" : ""}>
          ${maxed ? t("maxed") : "◈ " + fmt(cost)}
        </button>
      `;
      const btn = row.querySelector("button");
      if (!maxed) btn.addEventListener("click", () => this.buyUpgrade(up));
      this.dom.upgList.appendChild(row);
    }
  }

  drawShipPreview(cv, ship) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth || 100;
    const h = cv.clientHeight || 48;
    cv.width = Math.floor(w * dpr);
    cv.height = Math.floor(h * dpr);
    const c = cv.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const owned = store.profile().owned.includes(ship.id);
    this.drawShip(c, ship, w / 2, h * 0.56, Math.min(w * 0.3, h * 0.36), { time: 0, preview: true, dim: !owned });
  }

  pickShip(ship) {
    const prof = store.profile();
    if (prof.owned.includes(ship.id)) {
      store.setShip(ship.id);
      audio.sfx("ui");
      this.buildHangar();
      return;
    }
    if (prof.coins < ship.price) {
      audio.sfx("deny");
      this.toast(t("notEnough"), "bad");
      return;
    }
    store.spendCoins(ship.price);
    store.setShip(ship.id);
    audio.sfx("buy");
    this.toast(t("shipUnlocked") + " · " + ship.name, "good");
    this.buildHangar();
  }

  buyUpgrade(up) {
    const prof = store.profile();
    const lvl = prof.upg[up.id] || 0;
    if (lvl >= up.max) return;
    const cost = up.cost(lvl);
    if (prof.coins < cost) {
      audio.sfx("deny");
      this.toast(t("notEnough"), "bad");
      return;
    }
    store.spendCoins(cost);
    store.setUpgrade(up.id, lvl + 1);
    audio.sfx("buy");
    this.toast(t("upgradeBought") + " · " + t("level") + " " + (lvl + 1), "good");
    this.buildHangar();
  }

  /* ---------------- toast ---------------- */
  toast(msg, kind) {
    const el = this.dom.toast;
    el.textContent = msg;
    el.className = "toast on" + (kind ? " " + kind : "");
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { el.className = "toast"; }, 2000);
  }

  /* ---------------- input ---------------- */
  bindInput() {
    const keymap = {
      ArrowLeft: () => this.moveLane(-1), KeyA: () => this.moveLane(-1),
      ArrowRight: () => this.moveLane(1), KeyD: () => this.moveLane(1),
      Space: () => this.primary(), KeyW: () => this.dash(), ArrowUp: () => this.dash(),
      KeyP: () => this.togglePause(),
      Enter: () => {
        if (this.state === "title") this.startRun();
        else if (this.state === "over") this.retry();
      },
    };
    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      const fn = keymap[e.code];
      if (!fn) return;
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(e.code)) e.preventDefault();
      audio.unlock();
      fn();
    });
    // One shared first-input unlock: AudioContext may start suspended.
    const unlockOnce = () => {
      audio.unlock();
      // The first gesture opens the audio device: give the menus a quiet loop
      // instead of dead silence (a run raises the same bus to full level).
      if (this.state !== "play") this.startMenuMusic();
      window.removeEventListener("pointerdown", unlockOnce);
      window.removeEventListener("keydown", unlockOnce);
    };
    window.addEventListener("pointerdown", unlockOnce);
    window.addEventListener("keydown", unlockOnce);

    /* pointer: swipe / tap */
    let startX = 0, startY = 0, lastX = 0, lastY = 0, moved = false, consumed = 0, active = false;
    const TH = 24;

    const down = (e) => {
      if (this.state !== "play") return;
      audio.unlock();
      active = true;
      moved = false;
      consumed = 0;
      startX = lastX = e.clientX;
      startY = lastY = e.clientY;
    };
    const move = (e) => {
      if (!active) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) >= TH && Math.abs(dx) > Math.abs(dy) * 0.9) {
        const dir = dx > 0 ? 1 : -1;
        this.moveLane(dir);
        startX = e.clientX;
        startY = e.clientY;
        consumed++;
        moved = true;
      } else if (dy <= -TH && Math.abs(dy) > Math.abs(dx) * 0.9 && !consumed) {
        this.dash();
        startY = e.clientY;
        consumed++;
        moved = true;
      }
      lastX = e.clientX; lastY = e.clientY;
    };
    const up = (e) => {
      if (!active) return;
      active = false;
      if (moved) return;
      const dx = (e.clientX || lastX) - startX;
      if (Math.abs(dx) < 12) {
        const x = (e.clientX || lastX) / this.W;
        if (x < 0.38) this.moveLane(-1);
        else if (x > 0.62) this.moveLane(1);
        else this.dash();
      }
    };

    this.canvas.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", () => { active = false; });
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  togglePause() {
    if (this.state === "play") this.pause();
    else if (this.state === "pause") this.resume();
  }

  /** Space / tap: dash while running, and also the universal "continue" key. */
  primary() {
    if (this.state === "play") this.dash();
    else if (this.state === "over") this.retry();
    else if (this.state === "pause") this.resume();
  }

  moveLane(dir) {
    if (this.state !== "play") return;
    const p = this.player;
    const next = clamp(p.lane + dir, 0, 2);
    if (next === p.lane) return;
    p.lane = next;
    p.roll = dir * 0.55;
    p.sq = 1.0;
    audio.sfx("lane");
    this.ring(this.px(p.lanePos, 0), this.base - this.laneW * 0.16, "#9ff6ff", 8);
  }

  dash() {
    if (this.state !== "play") return;
    const p = this.player;
    if (this.gauge >= 100 && !this.overdriveActive) { this.startOverdrive(); return; }
    if (p.dashCd > 0 || this.overdriveActive) return;
    p.dashCd = DASH_CD * (this.dashCdMul || 1);
    p.phaseT = PHASE_TIME;
    p.sq = 1.7;
    if (this.tutorial && this.tutorial.step === 2) {
      this.tutorial.dashUsed = true;
      if (this.tutorial.barrier) this.tutorial.barrier.hit = true;
    }
    audio.sfx("dash");
    this.ring(this.px(p.lanePos, 0), this.base - this.laneW * 0.28, "#6ff2ff", 14);
    for (let i = 0; i < 10; i++) {
      this.particles.push({
        x: this.px(p.lanePos, 0) + rand(-12, 12),
        y: this.base - rand(0, 20),
        vx: rand(-60, 60), vy: rand(-90, 120),
        life: 0.4, max: 0.4, size: rand(1.5, 3.4), color: "#9ff6ff",
      });
    }
  }

  startOverdrive() {
    if (this.overdriveActive) return;
    this.overdriveActive = true;
    this.overdriveT = OVERDRIVE_TIME;
    this.readyT = 0;
    this.gauge = 100;
    audio.sfx("overdrive");
    this.banner = { text: t("overdriveOn"), sub: t("scoreX2"), life: 1.8, max: 1.8, color: "#ff5fa2" };
    this.addShake(12);
    this.addChargeFx(30);
  }

  scoreX() { return (this.overdriveActive ? 2 : 1) * (this.hyperActive ? 2 : 1); }

  startHyper() {
    this.hyperActive = true;
    this.hyperT = HYPER_TIME;
    this.hyperNext += HYPER_EVERY;
    this.banner = { text: t("hyper"), sub: t("hyperSub"), life: 2.2, max: 2.2, color: "#ffd479" };
    audio.setHyper(true);
    audio.sfx("overdrive");
    this.addShake(8);
    for (let lane = 0; lane < 3; lane++) this.spawnCoinLine(lane, 720, 5);
  }

  endHyper() {
    if (!this.hyperActive) return;
    this.hyperActive = false;
    this.hyperT = 0;
    audio.setHyper(false);
    audio.sfx("feverBreak");
    this.slowmo = 0.4;
  }

  /* ---------------- world spawning ---------------- */
  /* Every wave is validated before it enters the field:
     - it must leave at least one lane the player can actually stand in,
     - each step must be reachable from the previous step's route in the time
       the field gives the player (lane changes take real time),
     - a fully shut wave is only allowed when the phase dash is off cooldown
       early enough to punch through,
     - the opening two waves never block the lane the player starts in. */
  /** 15 s sector rhythm + a coarser 30 s difficulty tier. */
  spawnGap() {
    const tier = 1 + Math.floor(this.time / 30);
    const base = Math.max(0.44, 1.16 - (this.sector - 1) * 0.085 - (tier - 1) * 0.035);
    return base * this.gr(0.94, 1.06);
  }

  speedNow() {
    return Math.max(BASE_SPEED, this.speed);
  }

  mkObs(type, lane, dz = 0) {
    lane = clamp(Math.round(lane), 0, 2);
    const o = { type, lane, z: SPAWN_Z + dz, pz: SPAWN_Z + dz, hit: false, passed: false, seed: this.rng() * 10 };
    if (type === "gate2") o.lanes = [lane, lane + 1];
    if (type === "sweeper") {
      o.lanePos = lane;
      o.pLane = lane;
      o.dir = lane === 2 ? -1 : 1;
      o.sweepSpeed = clamp(this.gr(0.72, 0.96) + (this.sector - 1) * 0.02, 0.72, 1.18);
      o.left = this.rng() < 0.6;
    }
    return o;
  }

  /* lanes a sweeper will be sitting in when it crosses the impact line */
  sweeperPassLanes(o) {
    const T = Math.max(0.05, (o.z - 20) / this.speedNow());
    let pos = o.lanePos;
    let dir = o.dir;
    const touched = new Set();
    const step = 0.016;
    for (let t = 0; t < T + 0.32; t += step) {
      if (t > T - 0.24) {
        for (let l = 0; l < 3; l++) if (Math.abs(l - pos) < 0.75) touched.add(l);
      }
      pos += dir * o.sweepSpeed * step;
      if (pos > 2) { pos = 2; dir = -1; }
      if (pos < 0) { pos = 0; dir = 1; }
    }
    if (!touched.size) touched.add(clamp(Math.round(o.lanePos), 0, 2));
    return [...touched];
  }

  /* split a wave into impact steps (same z = same instant) and work out the lanes
     that stay usable at each step, plus the lanes a dash could punch through */
  waveSegments(obs) {
    const zs = [...new Set(obs.map((o) => o.z))].sort((a, b) => a - b);
    return zs.map((z) => {
      const group = obs.filter((o) => o.z === z);
      let free = [0, 1, 2];
      const dash = [];
      for (const o of group) {
        if (o.type === "gate2") free = free.filter((l) => !o.lanes.includes(l));
        else if (o.type === "sweeper") {
          const touched = this.sweeperPassLanes(o);
          free = free.filter((l) => !touched.includes(l));
        } else if (o.type === "barrier") {
          free = free.filter((l) => l !== o.lane);
          dash.push(o.lane);
        } else {
          free = free.filter((l) => l !== o.lane);
        }
      }
      return { dz: z - SPAWN_Z, free, dash };
    });
  }

  isWaveFair(wave, gap, grace) {
    const speed = this.speedNow();
    let passable = this.prevFree && this.prevFree.length ? this.prevFree.slice() : [0, 1, 2];
    let prevT = this.lastSpawnAt == null
      ? -99
      : (SPAWN_Z + (this.prevLastDz || 0)) / speed - gap;
    let dashUsed = false;
    let first = true;
    for (const seg of wave.segs) {
      const t = (SPAWN_Z + seg.dz) / speed;
      let options = seg.free.slice();
      let usesDash = false;
      if (!options.length) {
        if (!seg.dash.length || dashUsed) return false;
        options = seg.dash.slice();
        usesDash = true;
        /* only when the dash will be back by the time that step arrives */
        if (this.player.dashCd > t - 0.3) return false;
      }
      if (grace && first && !options.includes(this.player.lane)) return false;
      let dist = 3;
      for (const a of passable) for (const b of options) dist = Math.min(dist, Math.abs(a - b));
      if (t - prevT < 0.13 * dist + 0.13) return false;
      passable = options;
      prevT = t;
      dashUsed = dashUsed || usesDash;
      first = false;
    }
    return true;
  }

  patternPool() {
    const s = this.sector;
    const pool = [
      { id: "gate1", min: 1, w: 20 },
      { id: "gate2", min: 1, w: 18 },
      { id: "barrier", min: 1, w: 12 },
      { id: "gate1barrier", min: 1, w: 9 },
      { id: "beam", min: 2, w: 14 },
      { id: "zigzag", min: 2, w: 12 },
      { id: "beampair", min: 2, w: 8 },
      { id: "sweeper", min: 2, w: 11 },
      { id: "gauntlet", min: 3, w: 12 },
      { id: "sweepergate", min: 3, w: 9 },
      { id: "tactical", min: 3, w: 9 },
      { id: "twinbarrier", min: 3, w: 6 },
      { id: "sweeperbeam", min: 5, w: 7 },
    ].filter((p) => s >= p.min);
    /* never three of the same wave in a row */
    const hist = this.recentWaves || [];
    if (hist.length >= 2 && hist[hist.length - 1] === hist[hist.length - 2]) {
      for (const p of pool) if (p.id === hist[hist.length - 1]) p.w *= 0.15;
    }
    return pool;
  }

  pickPattern(pool) {
    let total = 0;
    for (const p of pool) total += p.w;
    let roll = this.rng() * total;
    for (const p of pool) {
      roll -= p.w;
      if (roll <= 0) return p;
    }
    return pool[pool.length - 1];
  }

  buildWave(id) {
    const laneAny = () => (this.rng() * 3) | 0;
    const otherLane = (l) => (l + 1 + ((this.rng() * 2) | 0)) % 3;
    const gateStart = () => (this.rng() < 0.5 ? 0 : 1);
    /* a second step is placed in time, not distance, so it stays dodgeable at every speed */
    const stagger = () => this.speedNow() * this.gr(0.40, 0.46);
    switch (id) {
      case "gate1":
        return { obs: [this.mkObs("gate1", laneAny())] };
      case "gate2":
        return { obs: [this.mkObs("gate2", gateStart())] };
      case "barrier":
        return { obs: [this.mkObs("barrier", laneAny())] };
      case "gate1barrier": {
        const b = laneAny();
        return { obs: [this.mkObs("barrier", b), this.mkObs("gate1", otherLane(b))] };
      }
      case "beam":
        return { obs: [this.mkObs("beam", laneAny())] };
      case "beampair": {
        const b = laneAny();
        return { obs: [this.mkObs("beam", b), this.mkObs("gate1", otherLane(b))] };
      }
      case "zigzag": {
        const a = gateStart();
        return { obs: [this.mkObs("gate2", a), this.mkObs("gate2", a === 0 ? 1 : 0, stagger())] };
      }
      case "sweeper":
        return { obs: [this.mkObs("sweeper", this.rng() < 0.5 ? 0 : 2)] };
      case "gauntlet": {
        const first = laneAny();
        return { obs: [this.mkObs("gate1", first), this.mkObs("gate1", otherLane(first), stagger())] };
      }
      case "sweepergate": {
        const sw = this.mkObs("sweeper", this.rng() < 0.5 ? 0 : 2);
        return { obs: [sw, this.mkObs("gate1", laneAny(), stagger())] };
      }
      case "tactical": {
        /* two lanes of laser gate + one low barrier: no open lane, dash the barrier */
        const g = gateStart();
        return { obs: [this.mkObs("gate2", g), this.mkObs("barrier", g === 0 ? 2 : 0)] };
      }
      case "twinbarrier": {
        const b = laneAny();
        return { obs: [this.mkObs("barrier", b), this.mkObs("barrier", otherLane(b))] };
      }
      case "sweeperbeam": {
        const sw = this.mkObs("sweeper", this.rng() < 0.5 ? 0 : 2);
        return { obs: [sw, this.mkObs("beam", (laneAny() + 1) % 3, stagger())] };
      }
      default:
        return { obs: [this.mkObs("gate1", laneAny())] };
    }
  }

  spawnPattern() {
    const gap = this.lastSpawnAt == null ? 1.2 : clamp(this.time - this.lastSpawnAt, 0.4, 2.5);
    const lead = gap - (this.prevLastDz || 0) / this.speedNow();
    if (this.lastSpawnAt != null && lead < 0.22) {
      /* give the player a real reaction beat after a staggered wave */
      this.spawnT = 0.22 - lead + rand(0, 0.06);
      return;
    }
    this.patternCount = (this.patternCount || 0) + 1;
    const grace = this.patternCount <= 2;
    const pool = this.patternPool();

    let wave = null;
    for (let i = 0; i < 12; i++) {
      const cand = this.pickPattern(pool);
      const w = this.buildWave(cand.id);
      w.id = cand.id;
      w.segs = this.waveSegments(w.obs);
      if (this.isWaveFair(w, gap, grace)) { wave = w; break; }
    }
    if (!wave) {
      /* gate1 always leaves two lanes: block one of the lanes the player is NOT on */
      const keep = this.prevFree && this.prevFree.length && this.prevFree.length < 3 ? this.prevFree : [0, 1, 2];
      const candidates = [0, 1, 2].filter((l) => !keep.includes(l) && !(grace && l === this.player.lane));
      const lane = candidates.length ? pick(candidates) : (this.player.lane + 1) % 3;
      const obs = [this.mkObs("gate1", lane)];
      wave = { id: "gate1", obs, segs: this.waveSegments(obs) };
    }

    for (const o of wave.obs) this.obstacles.push(o);

    const last = wave.segs[wave.segs.length - 1];
    const free = last.free.length ? last.free : [];
    this.prevFree = free.length ? free.slice() : [0, 1, 2];
    this.prevLastDz = Math.max(...wave.obs.map((o) => o.z)) - SPAWN_Z;
    this.lastSpawnAt = this.time;
    this.recentWaves = (this.recentWaves || []).concat(wave.id).slice(-3);

    /* coin line: only in a lane that is open for the whole wave (or, for waves that
       close every lane at some step, past the last step) so it never leads into a gate */
    const inter = wave.segs.reduce((acc, seg) => acc.filter((l) => seg.free.includes(l)), [0, 1, 2]);
    const coinLane = inter.length ? this.gpick(inter) : (free.length ? this.gpick(free) : (last.dash.length ? this.gpick(last.dash) : 1));
    const coinLead = (inter.length ? this.gr(90, 260) : this.prevLastDz + this.gr(90, 260));
    if (this.rng() < 0.85) {
      const n = 3 + ((this.rng() * 3) | 0);
      for (let i = 0; i < n; i++) {
        this.coins.push({ lane: coinLane, z: SPAWN_Z + coinLead + i * 95, pz: SPAWN_Z + coinLead + i * 95, taken: false, seed: this.rng() * 6 });
      }
    }

    /* hyper circuit keeps a second coin line running */
    if (this.hyperActive) this.spawnCoinLine((coinLane + 1) % 3, SPAWN_Z + coinLead + 40, 3);

    /* powerup */
    this.powerupT -= 1;
    if (this.powerupT <= 0) {
      this.powerupT = this.gr(7, 12);
      const kindP = this.gpick(["shield", "magnet", "over"]);
      const pz = SPAWN_Z + coinLead + 240 + this.gr(0, 120);
      this.powerups.push({ kind: kindP, lane: coinLane, z: pz, pz, taken: false, seed: this.rng() * 6 });
    }

    this.spawnT = this.spawnGap();
  }

  /* ---------------- update ---------------- */
  /** Frame entry: bank real time, run whole fixed steps, keep the remainder. */
  update(frameDt) {
    this.acc += clamp(frameDt, 0, FRAME_CLAMP);
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      if (this.stepHook) this.stepHook(this.stepCount);
      this.snapshotRender();
      this.step(STEP);
      this.stepCount++;
      this.acc -= STEP;
      steps++;
    }
    if (steps >= MAX_STEPS) this.acc = Math.min(this.acc, STEP);
    this.alpha = clamp(this.acc / STEP, 0, 1);
  }

  /** Where each moving thing was one step ago, for render interpolation. */
  snapshotRender() {
    this.pDist = this.distance;
    this.player.pLane = this.player.lanePos;
    for (const o of this.obstacles) { o.pz = o.z; if (o.type === "sweeper") o.pLane = o.lanePos; }
    for (const c of this.coins) c.pz = c.z;
    for (const u of this.powerups) u.pz = u.z;
  }

  /** One fixed simulation step (1/60 s). Everything gameplay lives here. */
  step(dt) {
    this.time += dt;
    if (this.banner) {
      this.banner.life -= dt;
      if (this.banner.life <= 0) this.banner = null;
    }
    if (this.shakeT > 0) this.shakeT = Math.max(0, this.shakeT - dt);
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt);
    if (this.hitstop > 0) {
      this.hitstop = Math.min(this.hitstop, 0.1) - dt;   // never freeze longer than 100 ms
      if (this.hitstop <= 0) this.hitstop = 0;
      this.updateParticles(dt * 0.35);
      return;
    }

    let scale = 1;
    if (this.slowmo > 0) { this.slowmo -= dt; scale = 0.62; }
    const wdt = dt * scale;

    if (this.state === "play") this.updatePlay(wdt);
    this.updateParticles(wdt);
    this.updateTexts(wdt);
    this.displayScore = lerp(this.displayScore, this.score, 1 - Math.pow(0.001, dt));
  }

  /* Interpolated render accessors (alpha in [0,1)). */
  zr(o) {
    if (o.pz == null) return o.z;
    return o.pz + (o.z - o.pz) * this.alpha;
  }
  laneR(o) {
    const cur = o.lanePos != null ? o.lanePos : o.lane;
    if (o.pLane == null) return cur;
    return o.pLane + (cur - o.pLane) * this.alpha;
  }

  updatePlay(dt) {
    const p = this.player;

    // speed & sector
    this.sectorT += dt;
    if (this.sectorT >= SECTOR_TIME) {
      this.sectorT -= SECTOR_TIME;
      this.sector += 1;
      this.theme = themeForSector(this.sector);
      audio.setSector(this.sector);
      audio.sfx("sector");
      this.banner = { text: t("newSector") + " " + this.sector, sub: this.theme.name, life: 1.7, max: 1.7, color: this.theme.edge };
      this.addScore(120 * this.sector * this.scoreX(), null, null);
      this.addShake(6);
    }

    // 3-minute hyper circuit: coin rush, faster music, double score
    if (!this.hyperActive && this.time >= this.hyperNext) this.startHyper();
    if (this.hyperActive) {
      this.hyperT -= dt;
      if (this.hyperT <= 0) this.endHyper();
    }

    const targetSpeed = Math.min(SPEED_CAP, BASE_SPEED + (this.sector - 1) * SPEED_PER_SECTOR + (this.sectorT / SECTOR_TIME) * 55);
    this.speed = lerp(this.speed, targetSpeed * (this.overdriveActive ? 1.22 : 1), 1 - Math.pow(0.02, dt));
    this.distance += this.speed * dt;

    // score by distance
    this.addScore(dt * (16 + this.sector * 3) * this.scoreX(), null, null, true);

    // combo decay
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) { this.combo = 0; this.mult = 1; }
    }

    // lane smoothing
    p.lanePos = lerp(p.lanePos, p.lane, 1 - Math.pow(0.0008, dt));
    p.roll = lerp(p.roll, 0, 1 - Math.pow(0.02, dt));
    p.sq = lerp(p.sq || 0, 0, 1 - Math.pow(0.0004, dt));   // squash & stretch decay
    p.bob += dt * 6;

    // timers
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.phaseT = Math.max(0, p.phaseT - dt);
    p.invulnT = Math.max(0, p.invulnT - dt);
    p.magnetT = Math.max(0, p.magnetT - dt);

    // overdrive gauge
    if (this.overdriveActive) {
      this.overdriveT -= dt;
      this.gauge = clamp((this.overdriveT / OVERDRIVE_TIME) * 100, 0, 100);
      if (this.overdriveT <= 0) {
        this.overdriveActive = false;
        this.gauge = 0;
        this.slowmo = 0.55;
        audio.sfx("feverBreak");
      }
    } else if (this.gauge >= 100) {
      this.readyT += dt;
      if (this.readyT > 2.4) this.startOverdrive();
    }

    const sx = this.px(p.lanePos, 0);
    const sy = this.base - this.laneW * 0.3;

    // engine sparks
    for (let i = 0; i < 2; i++) {
      const skin = shipById(store.profile().ship);
      this.particles.push({
        x: sx + rand(-7, 7), y: sy + this.laneW * 0.2,
        vx: rand(-26, 26), vy: rand(120, 260),
        life: rand(0.3, 0.55), max: 0.55, size: rand(1.4, 3.2),
        color: this.overdriveActive ? "#ff9ec4" : skin.trail,
      });
    }

    // spawning: the onboarding script owns the field for its 15 seconds
    if (this.tutorial) {
      this.updateTutorial(dt);
    } else {
      this.spawnT -= dt;
      if (this.spawnT <= 0) this.spawnPattern();
    }

    this.updateObjects(dt);
  }

  updateObjects(dt) {
    const p = this.player;
    const dz = this.speed * dt;

    /* obstacles */
    for (const o of this.obstacles) {
      o.z -= dz;
      if (o.type === "sweeper") {
        o.lanePos += o.dir * o.sweepSpeed * dt;
        if (o.lanePos > 2) { o.lanePos = 2; o.dir = -1; }
        if (o.lanePos < 0) { o.lanePos = 0; o.dir = 1; }
        o.lane = o.lanePos;
      }
      if (!o.hit && o.z < 120 && o.z > -70) {
        const hit = this.collides(o);
        if (hit) this.hitObstacle(o);
      }
      if (!o.passed && o.z < -30) {
        o.passed = true;
        if (!o.hit) this.nearMiss(o);
      }
    }
    this.obstacles = this.obstacles.filter((o) => o.z > -260);

    /* coins */
    const magnet = p.magnetT > 0;
    for (const c of this.coins) {
      c.z -= dz;
      if (!c.taken && c.z < 110 && c.z > -60) {
        const d = Math.abs(c.lane - p.lanePos);
        if (d < 0.7 || (magnet && d < 1.75 && c.z < 260)) {
          c.taken = true;
          this.collectCoin(c, magnet && d >= 0.7);
        }
      }
    }
    this.coins = this.coins.filter((c) => !c.taken && c.z > -120);

    /* powerups */
    for (const u of this.powerups) {
      u.z -= dz;
      if (!u.taken && u.z < 110 && u.z > -60 && Math.abs(u.lane - p.lanePos) < 0.8) {
        u.taken = true;
        this.collectPowerup(u);
      }
    }
    this.powerups = this.powerups.filter((u) => !u.taken && u.z > -120);

    /* crash the field while overdriving */
    if (this.overdriveActive) {
      for (const o of this.obstacles) {
        if (!o.hit && o.z < 240 && o.z > -40 && this.collides(o, 1.15)) {
          this.smashObstacle(o);
        }
      }
    }
  }

  collides(o, pad = 1) {
    const p = this.player;
    if (p.phaseT > 0 && !this.overdriveActive) return false;
    const d = Math.abs(o.lane - p.lanePos);
    if (o.type === "gate2") {
      return o.lanes.some((l) => Math.abs(l - p.lanePos) < 0.55 * pad) && o.z < 100 && o.z > -55;
    }
    if (o.type === "sweeper") return d < 0.72 * pad && o.z < 100 && o.z > -55;
    return d < 0.55 * pad && o.z < 100 && o.z > -55;
  }

  hitObstacle(o) {
    const p = this.player;
    if (this.overdriveActive) { this.smashObstacle(o); return; }
    if (p.invulnT > 0) { o.hit = true; return; }
    if (o.type === "barrier" && p.phaseT > 0) return;
    if (p.shield > 0) {
      p.shield -= 1;
      p.invulnT = 1.2;
      o.hit = true;
      audio.sfx("shield");
      this.burst(this.px(o.lane, o.z), this.py(o.z) - 20, 22, "#7dffb0", 0.9);
      this.addText(this.px(o.lane, o.z), this.py(o.z) - 46, t("shieldBreak"), "#7dffb0", 15);
      this.addShake(10);
      this.hitstop = 0.06;
      return;
    }
    o.hit = true;
    this.burst(this.px(o.lane, o.z), this.py(o.z) - 10, 30, "#ff5fa2", 1.1);
    this.endRun(o.type === "gate2" || o.type === "gate1" ? "gate" : o.type);
  }

  smashObstacle(o) {
    o.hit = true;
    audio.sfx("shield");
    this.burst(this.px(o.lane, o.z), this.py(o.z) - 20, 26, this.theme.gate, 1.1);
    this.addScore(60 * this.mult, this.px(o.lane, o.z), this.py(o.z) - 40, false, "+" + 60 * this.mult);
    this.addShake(6);
  }

  nearMiss(o) {
    const p = this.player;
    const lanes = o.type === "gate2" ? o.lanes : [o.lane];
    const d = Math.min(...lanes.map((l) => Math.abs(l - p.lanePos)));
    if (d > 1.45 || d < 0.45) return;
    if (p.phaseT > 0) return;
    this.combo += 1;
    const prevMult = this.mult;
    this.mult = Math.min(8, 1 + Math.floor(this.combo / 3));
    if (this.mult > prevMult) audio.sfx("combo");
    this.comboT = 3.2;
    const gained = Math.round(12 * this.mult * this.scoreX());
    this.addText(this.px(p.lanePos, 0) + rand(-14, 14), this.base - this.laneW * 1.06, t("nearMiss"), this.theme.edge, 14);
    this.addScore(gained, this.px(p.lanePos, 0) + rand(-24, 24), this.base - this.laneW * 0.62, false, "+" + gained);
    this.gauge = clamp(this.gauge + 4.5 * this.chargeRate, 0, 100);
    audio.sfx("near");
    this.addShake(3);
  }

  collectCoin(c, viaMagnet) {
    const val = 1;
    this.coinsRun += val;
    if (this.tutorial && this.tutorial.step === 1) this.tutorial.coins += 1;
    this.combo += 1;
    const prevMult = this.mult;
    this.mult = Math.min(8, 1 + Math.floor(this.combo / 3));
    if (this.mult > prevMult) audio.sfx("combo");
    this.comboT = 3.2;
    const gained = Math.round(10 * this.mult * this.scoreX());
    const now = this.time;
    if (!this._coinTextAt || now - this._coinTextAt > 0.16) {
      this._coinTextAt = now;
      this.addScore(gained, this.px(this.player.lanePos, 0) + rand(-26, 26), this.base - this.laneW * 0.62, false, "+" + gained);
    } else {
      this.score += gained;
    }
    this.gauge = clamp(this.gauge + 3.2 * this.chargeRate, 0, 100);
    audio.sfx("coin");
    this.burst(this.px(c.lane, c.z), this.py(c.z) - 26, 5, this.theme.coin, 0.55);
    if (viaMagnet) {
      // small visual link toward the ship
      const x1 = this.px(c.lane, c.z), y1 = this.py(c.z) - 26;
      const x2 = this.px(this.player.lanePos, 0), y2 = this.base - this.laneW * 0.3;
      for (let i = 0; i < 3; i++) {
        this.particles.push({
          x: lerp(x1, x2, Math.random()), y: lerp(y1, y2, Math.random()),
          vx: 0, vy: 0, life: 0.25, max: 0.25, size: 2, color: this.theme.coin,
        });
      }
    }
  }

  collectPowerup(u) {
    const p = this.player;
    if (u.kind === "shield") {
      p.shield = Math.min(3, p.shield + 1);
      this.addText(this.px(u.lane, u.z), this.py(u.z) - 40, t("shieldUp"), "#7dffb0", 15);
      audio.sfx("shield");
      this.burst(this.px(u.lane, u.z), this.py(u.z) - 24, 16, "#7dffb0", 0.8);
    } else if (u.kind === "magnet") {
      p.magnetT = 6 + (this.magnetBonus || 0);
      this.addText(this.px(u.lane, u.z), this.py(u.z) - 40, t("magnetUp"), "#6ff2ff", 15);
      audio.sfx("magnet");
      this.burst(this.px(u.lane, u.z), this.py(u.z) - 24, 16, "#6ff2ff", 0.8);
    } else {
      this.gauge = clamp(this.gauge + 34 * this.chargeRate, 0, 100);
      this.addText(this.px(u.lane, u.z), this.py(u.z) - 40, "+" + Math.round(34 * this.chargeRate) + "%", "#ff5fa2", 15);
      audio.sfx("overdrive");
      this.burst(this.px(u.lane, u.z), this.py(u.z) - 24, 18, "#ff5fa2", 0.8);
    }
    this.addScore(25, null, null, false);
  }

  addScore(n, x, y, silent, label) {
    this.score += n;
    if (x != null && !silent) {
      this.addText(x, y, label || "+" + Math.round(n), "#ffffff", 13);
    }
  }

  /* ---------------- fx ---------------- */
  burst(x, y, n, color, power = 1) {
    const count = Math.min(n, MAX_PARTICLES - this.particles.length);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(40, 320) * power;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        life: rand(0.3, 0.85), max: 0.85,
        size: rand(1.5, 4.2) * power,
        color,
        drag: 3.2,
      });
    }
  }

  ring(x, y, color, r) {
    this.particles.push({ ring: true, x, y, r, vr: r * 3.4, life: 0.42, max: 0.42, color, size: 2 });
  }

  addChargeFx(n) {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        x: this.px(this.player.lanePos, 0) + rand(-this.laneW, this.laneW),
        y: this.base + rand(-20, 40),
        vx: rand(-40, 40), vy: rand(-360, -180),
        life: rand(0.4, 0.9), max: 0.9, size: rand(1.4, 3),
        color: pick(["#6ff2ff", "#ff5fa2", "#ffd479", "#a78bfa"]),
      });
    }
  }

  addText(x, y, text, color, size = 14) {
    if (this.texts.length > 26) this.texts.shift();
    // stack quick successive pops so bursts stay readable
    this._textSlot = ((this._textSlot || 0) + 1) % 3;
    const slot = this._textSlot;
    this.texts.push({
      x: x + (slot - 1) * 14,
      y: y - slot * 15,
      text, color, size, life: 0.9, max: 0.9, vy: -42,
    });
  }

  updateParticles(dt) {
    const out = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) continue;
      if (p.ring) {
        p.r += p.vr * dt;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.drag) { p.vx -= p.vx * p.drag * dt; p.vy -= p.vy * p.drag * dt; }
        p.vy += 260 * dt;
      }
      out.push(p);
    }
    this.particles = out;
  }

  updateTexts(dt) {
    const out = [];
    for (const tx of this.texts) {
      tx.life -= dt;
      tx.y += (tx.vy || -40) * dt;
      if (tx.life > 0) out.push(tx);
    }
    this.texts = out;
  }

  /* ---------------- HUD ---------------- */
  updateHUD(force) {
    const prof = store.profile();
    const set = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };
    set(this.dom.hudScore, fmt(Math.floor(this.displayScore)));
    set(this.dom.hudBest, fmt(prof.best));
    set(this.dom.hudSector, String(this.sector));
    set(this.dom.hudCoins, fmt(this.coinsRun));

    const comboOn = this.mult > 1;
    this.dom.hudCombo.classList.toggle("on", comboOn);
    set(this.dom.hudComboN || this.dom.hudCombo, "x" + this.mult);

    const g = Math.floor(this.gauge);
    this.dom.hudGauge.style.width = clamp(this.gauge, 0, 100) + "%";
    set(this.dom.hudGaugePct, g >= 100 ? t("ready") : g + "%");
    this.dom.hudGaugeWrap.classList.toggle("full", this.gauge >= 100 && !this.overdriveActive);

    // buffs
    const buffs = [];
    if (this.player.shield > 0) buffs.push(`<div class="buff shield"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z"/></svg>×${this.player.shield}</div>`);
    if (this.player.magnetT > 0) buffs.push(`<div class="buff magnet"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z"/></svg>${this.player.magnetT.toFixed(1)}s</div>`);
    if (this.hyperActive) buffs.push(`<div class="buff od"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/></svg>${t("hyper")} ${this.hyperT.toFixed(1)}s</div>`);
    if (this.overdriveActive) buffs.push(`<div class="buff od"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/></svg>${this.overdriveT.toFixed(1)}s</div>`);
    const html = buffs.join("");
    if (force || this.dom.hudBuffs.innerHTML !== html) this.dom.hudBuffs.innerHTML = html;

    // dash button
    const btn = this.dom.btnDash;
    const cdPct = this.player.dashCd > 0 ? (1 - this.player.dashCd / DASH_CD) * 100 : 100;
    btn.style.setProperty("--cd", cdPct.toFixed(1));
    btn.classList.toggle("cool", this.player.dashCd > 0);
    btn.classList.toggle("ready", this.gauge >= 100 && !this.overdriveActive);
  }

  /* ============================================================
     rendering
     ============================================================ */
  updateMetrics() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.W = Math.max(1, window.innerWidth);
    this.H = Math.max(1, window.innerHeight);
    this.canvas.width = Math.floor(this.W * dpr);
    this.canvas.height = Math.floor(this.H * dpr);
    this.canvas.style.width = this.W + "px";
    this.canvas.style.height = this.H + "px";
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const portrait = this.H > this.W;
    this.cx = this.W / 2;
    this.horizon = this.H * (portrait ? 0.30 : 0.335);
    this.base = this.H * (portrait ? 0.795 : 0.875);
    this.laneW = Math.min(this.W * (portrait ? 0.265 : 0.25), this.H * 0.265, 255);
    this.zBot = FOCAL / ((this.H + 60 - this.horizon) / (this.base - this.horizon)) - FOCAL;
    this.buildStars();
    this.buildSideLights();
    this.bg = null;
    this.bgTheme = null;
    if (this.theme) this.buildBackdrop(this.theme);
    if (this.state === "over") this.syncOverScroll();
  }

  buildStars() {
    const W = this.W, hz = this.horizon;
    let seed = 20260210;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    this.stars = [];
    for (let i = 0; i < 110; i++) {
      this.stars.push({ x: rnd() * W, y: rnd() * hz * 0.95, r: rnd() * 1.4 + 0.35, a: 0.25 + rnd() * 0.6 });
    }
    this.cityFar = [];
    this.cityNear = [];
    let x = -60;
    while (x < W + 60) {
      const w = 20 + rnd() * 54;
      const h = 16 + rnd() * hz * 0.34;
      this.cityFar.push({ x, w, h });
      x += w * (0.55 + rnd() * 0.5);
    }
    x = -80;
    while (x < W + 80) {
      const w = 30 + rnd() * 82;
      const h = 10 + rnd() * hz * 0.22;
      this.cityNear.push({ x, w, h });
      x += w * (0.6 + rnd() * 0.7);
    }
  }

  /** Static scenery is pre-rendered once per theme/size and blitted each frame. */
  buildBackdrop(theme) {
    theme = theme || this.theme || themeForSector(1);
    const W = this.W, H = this.H, hz = this.horizon, dpr = this.dpr;
    const c = this.bg || document.createElement("canvas");
    c.width = Math.floor(W * dpr);
    c.height = Math.floor(H * dpr);
    const g = c.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    /* sky */
    const sky = g.createLinearGradient(0, 0, 0, hz + 2);
    sky.addColorStop(0, theme.sky[0]);
    sky.addColorStop(0.42, theme.sky[1]);
    sky.addColorStop(0.88, theme.sky[2]);
    sky.addColorStop(1, rgba(theme.sky[2], 0.92));
    g.fillStyle = sky;
    g.fillRect(0, 0, W, hz + 2);

    /* nebulae */
    const neb = [
      [W * 0.18, hz * 0.42, W * 0.42, theme.glow, 0.16],
      [W * 0.84, hz * 0.28, W * 0.36, theme.sun[1], 0.12],
      [W * 0.5, hz * 0.06, W * 0.5, theme.edge, 0.05],
    ];
    for (const [nx, ny, nr, col, al] of neb) {
      const rg = g.createRadialGradient(nx, ny, 0, nx, ny, nr);
      rg.addColorStop(0, rgba(col, al));
      rg.addColorStop(0.6, rgba(col, al * 0.35));
      rg.addColorStop(1, rgba(col, 0));
      g.fillStyle = rg;
      g.fillRect(nx - nr, ny - nr, nr * 2, nr * 2);
    }

    /* stars */
    for (const s of this.stars) {
      g.globalAlpha = s.a;
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.arc(s.x, s.y, s.r * 0.7, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;

    /* sun (drawn as its own sprite so the scan-line cuts stay transparent) */
    const r = Math.min(W * 0.185, H * 0.115, 150);
    const sx = this.cx, sy = hz * 0.56;
    const halo = g.createRadialGradient(sx, sy, r * 0.2, sx, sy, r * 2.3);
    halo.addColorStop(0, rgba(theme.sun[1], 0.13));
    halo.addColorStop(0.5, rgba(theme.sun[1], 0.045));
    halo.addColorStop(1, rgba(theme.sun[1], 0));
    g.fillStyle = halo;
    g.fillRect(sx - r * 2.3, sy - r * 2.3, r * 4.6, r * 4.6);

    const sun = document.createElement("canvas");
    sun.width = sun.height = Math.ceil(r * 2);
    const sctx = sun.getContext("2d");
    const sg = sctx.createLinearGradient(0, 0, 0, r * 2);
    sg.addColorStop(0, theme.sun[0]);
    sg.addColorStop(0.45, theme.sun[1]);
    sg.addColorStop(1, rgba(theme.sun[1], 0.55));
    sctx.fillStyle = sg;
    sctx.beginPath();
    sctx.arc(r, r, r, 0, Math.PI * 2);
    sctx.fill();
    sctx.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 8; i++) {
      const yy = r + r * 0.16 + i * r * 0.115;
      sctx.fillRect(0, yy, r * 2, r * (0.018 + i * 0.011));
    }
    sctx.globalCompositeOperation = "source-over";
    g.save();
    g.shadowColor = rgba(theme.sun[0], 0.8);
    g.shadowBlur = r * 0.55;
    g.drawImage(sun, sx - r, sy - r);
    g.restore();

    /* sun reflection on the floor */
    const refl = g.createLinearGradient(0, hz, 0, hz + H * 0.30);
    refl.addColorStop(0, rgba(theme.sun[1], 0.13));
    refl.addColorStop(0.5, rgba(theme.sun[1], 0.03));
    refl.addColorStop(1, rgba(theme.sun[1], 0));
    g.fillStyle = refl;
    g.beginPath();
    g.moveTo(this.cx - 8, hz);
    g.lineTo(this.cx + 8, hz);
    g.lineTo(this.cx + W * 0.05, hz + H * 0.26);
    g.lineTo(this.cx - W * 0.05, hz + H * 0.26);
    g.closePath();
    g.fill();

    /* horizon glow + line */
    const hg = g.createRadialGradient(this.cx, hz, 0, this.cx, hz, W * 0.36);
    hg.addColorStop(0, rgba(theme.edge, 0.12));
    hg.addColorStop(0.45, rgba(theme.edge, 0.05));
    hg.addColorStop(1, rgba(theme.edge, 0));
    g.fillStyle = hg;
    g.fillRect(0, hz - H * 0.07, W, H * 0.10);

    const hl = g.createLinearGradient(0, 0, W, 0);
    hl.addColorStop(0, rgba(theme.edge, 0));
    hl.addColorStop(0.18, rgba(theme.edge, 0.28));
    hl.addColorStop(0.5, rgba(theme.edge, 0.75));
    hl.addColorStop(0.82, rgba(theme.edge, 0.28));
    hl.addColorStop(1, rgba(theme.edge, 0));
    g.fillStyle = hl;
    g.fillRect(0, hz - 1, W, 2);

    /* ground */
    const gg = g.createLinearGradient(0, hz, 0, H);
    gg.addColorStop(0, rgba(theme.glow, 0.08));
    gg.addColorStop(0.07, "#0b0718");
    gg.addColorStop(0.42, "#08050f");
    gg.addColorStop(1, "#04020a");
    g.fillStyle = gg;
    g.fillRect(0, hz, W, H - hz + 1);

    /* static radial floor lines converging on the vanishing point */
    g.save();
    g.beginPath();
    g.rect(0, hz, W, H - hz);
    g.clip();
    for (let i = -16; i <= 16; i++) {
      const x2 = this.cx + i * W * 0.105;
      const grad = g.createLinearGradient(this.cx, hz, x2, H);
      grad.addColorStop(0, rgba(theme.grid, 0));
      grad.addColorStop(0.35, rgba(theme.grid, 0.055));
      grad.addColorStop(1, rgba(theme.grid, 0.022));
      g.strokeStyle = grad;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(this.cx, hz);
      g.lineTo(x2, H);
      g.stroke();
    }
    g.restore();

    /* soft pool of light under the track */
    const pool = g.createRadialGradient(this.cx, H * 0.72, 0, this.cx, H * 0.72, W * 0.46);
    pool.addColorStop(0, rgba(theme.edge, 0.07));
    pool.addColorStop(1, rgba(theme.edge, 0));
    g.fillStyle = pool;
    g.fillRect(0, hz, W, H - hz);

    /* vignette to keep contrast around the circuit */
    const vg = g.createRadialGradient(this.cx, H * 0.52, Math.min(W, H) * 0.28, this.cx, H * 0.52, Math.max(W, H) * 0.78);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(0.65, "rgba(0,0,0,0.22)");
    vg.addColorStop(1, "rgba(0,0,0,0.62)");
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);

    this.bg = c;
    this.bgTheme = theme.name;
    this.buildCityStrips(theme);
  }

  /** Two skyline strips (far / near) that scroll at different speeds. */
  buildCityStrips(theme) {
    const W = this.W, hz = this.horizon, dpr = this.dpr;
    const make = (list, color, winColor, maxH, height) => {
      const cv = document.createElement("canvas");
      cv.width = Math.max(2, Math.floor(W * 2 * dpr));
      cv.height = Math.max(2, Math.floor(height * dpr));
      const g = cv.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W * 2, height);
      for (let copy = 0; copy < 2; copy++) {
        for (const b of list) {
          const x = b.x + copy * W;
          const h = Math.min(height, b.h * maxH);
          const top = height - h;
          g.fillStyle = color;
          g.fillRect(x, top, b.w, h + 1);
          g.fillStyle = winColor;
          const cols = Math.max(1, Math.floor(b.w / 11));
          const rows = Math.max(1, Math.floor(h / 13));
          for (let cc = 0; cc < cols; cc++) {
            for (let rr = 0; rr < rows; rr++) {
              if (((cc * 5 + rr * 7 + Math.round(b.x)) | 0) % 4 === 0) g.fillRect(x + 4 + cc * 11, top + 5 + rr * 13, 2.4, 3.2);
            }
          }
          g.fillStyle = rgba(theme.edge, 0.22);
          g.fillRect(x, top, b.w, 1.2);
        }
      }
      return cv;
    };
    this.cityFarImg = make(this.cityFar, theme.cityFar, rgba(theme.edge, 0.3), 0.55, hz * 0.42);
    this.cityNearImg = make(this.cityNear, theme.city, rgba(theme.edge, 0.42), 1, hz);
  }

  /** Depth cue: the two skyline layers slide slower than the track. */
  drawParallax(theme) {
    if (!this.cityFarImg || !this.cityNearImg) this.buildCityStrips(theme);
    const W = this.W, hz = this.horizon;
    const dist = this.rDist == null ? this.distance : this.rDist;
    const lane = this.player ? this.laneR(this.player) - 1 : 0;
    const farX = -(((dist * 0.010) % W) + lane * 5);
    const nearX = -(((dist * 0.026) % W) + lane * 12);
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = 0.94;
    const fh = hz * 0.42;
    ctx.drawImage(this.cityFarImg, farX, hz - fh, W * 2, fh);
    ctx.globalAlpha = 1;
    ctx.drawImage(this.cityNearImg, nearX, 0, W * 2, hz);
    ctx.restore();
  }

  /* Fixed-seed scenery for the outer lanes: same layout every resize, so the
     decoration never flickers between frames. */
  buildSideLights() {
    let seed = 80211;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    this.sideLights = [];
    for (let i = 0; i < 26; i++) {
      this.sideLights.push({
        side: i % 2 ? 1 : -1,
        k: 2.55 + rnd() * 2.3,        // lateral distance in lane widths
        z0: rnd() * SPAWN_Z,
        sp: 0.5 + rnd() * 0.55,       // how fast it drifts toward the camera
        r: 0.7 + rnd() * 1.5,
        ph: rnd() * Math.PI * 2,
        warm: i % 3 === 0,          // a few pink/gold sparks among the cyan ones
      });
    }
  }

  /** Outer-lane life: neon guide rails and floating lights either side of the
      circuit. Render-only, so the fixed 60 Hz step and its determinism are
      untouched. */
  drawSideDecor(theme) {
    if (!this.sideLights) this.buildSideLights();
    const ctx = this.ctx, H = this.H;
    const d = this.rDist == null ? this.distance : this.rDist;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    /* two dashed guide rails per side, flowing toward the camera */
    const rails = [
      { k: 2.30, gap: 250, len: 0.50, w: 2.6, a: 0.50 },
      { k: 3.45, gap: 340, len: 0.38, w: 1.7, a: 0.26 },
    ];
    ctx.lineCap = "round";
    for (const rail of rails) {
      const off = d % rail.gap;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 10; i++) {
          const z1 = i * rail.gap + (rail.gap - off) - 220;   // reach the bottom edge
          if (z1 > SPAWN_Z * 0.95) break;
          const z2 = z1 + rail.gap * rail.len;
          const p1 = this.sc(z1);
          const p2 = this.sc(z2);
          if (p1 < 0.05) break;
          const xa = this.cx + side * this.laneW * rail.k * p1, ya = this.py(z1);
          const xb = this.cx + side * this.laneW * rail.k * p2, yb = this.py(z2);
          const a = clamp(p1 * 1.2, 0.03, 1) * rail.a;
          // soft bloom, then the bright core: two strokes read as neon without a
          // per-dash shadowBlur (this runs 36 times a frame)
          ctx.strokeStyle = rgba(theme.edge, a * 0.28);
          ctx.lineWidth = Math.max(1.6, rail.w * p1 * 2.6);
          ctx.beginPath();
          ctx.moveTo(xa, ya);
          ctx.lineTo(xb, yb);
          ctx.stroke();
          ctx.strokeStyle = rgba(theme.edge, a);
          ctx.lineWidth = Math.max(0.8, rail.w * p1);
          ctx.beginPath();
          ctx.moveTo(xa, ya);
          ctx.lineTo(xb, yb);
          ctx.stroke();
        }
      }
    }

    /* floating side lights: hover in place, drift in, loop at the horizon */
    const range = SPAWN_Z + 260;
    for (const l of this.sideLights) {
      let z = (l.z0 - d * l.sp) % range;
      if (z < 0) z += range;
      z -= 260;
      const p = this.sc(z);
      if (p < 0.05) continue;
      const bob = Math.sin(this.time * 1.6 + l.ph);
      const x = this.cx + l.side * this.laneW * l.k * p;
      const y = this.py(z) - H * 0.035 * p + bob * H * 0.012 * p;
      const r = Math.max(0.6, l.r * 2.4 * p);
      const a = clamp(p * 1.15, 0.05, 0.85) * (0.60 + 0.40 * bob);
      const tint = l.warm ? theme.sun[0] : theme.edge;
      // stacked soft discs instead of one hard circle: reads as a glow, not a bubble
      ctx.fillStyle = rgba(tint, a * 0.07);
      ctx.beginPath();
      ctx.arc(x, y, r * 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba(tint, a * 0.16);
      ctx.beginPath();
      ctx.arc(x, y, r * 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba("#ffffff", Math.min(0.95, a * 1.25));
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.5, r * 0.34), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  sc(z) { return FOCAL / (FOCAL + z); }
  py(z) {
    const p = this.sc(z);
    return this.horizon + (this.base - this.horizon) * p;
  }
  px(lanePos, z) {
    return this.cx + (lanePos - 1) * this.laneW * this.sc(z);
  }

  draw() {
    const ctx = this.ctx;
    const theme = this.theme || themeForSector(this.sector);
    this.rDist = this.pDist == null ? this.distance : this.pDist + (this.distance - this.pDist) * this.alpha;
    ctx.fillStyle = "#04030a";
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.save();
    const sh = this.shakeT > 0 ? Math.min(this.shake, 7) * (this.shakeT / SHAKE_TIME) : 0;
    if (sh > 0.3) ctx.translate(rand(-sh, sh), rand(-sh, sh));

    this.drawBackdrop(theme);
    this.drawParallax(theme);
    this.drawGroundGrid(theme);
    this.drawTrack(theme);
    this.drawSideDecor(theme);

    const items = [];
    for (const o of this.obstacles) items.push({ z: this.zr(o), kind: "o", ref: o });
    for (const c of this.coins) items.push({ z: this.zr(c), kind: "c", ref: c });
    for (const u of this.powerups) items.push({ z: this.zr(u), kind: "p", ref: u });
    items.sort((a, b) => b.z - a.z);
    for (const it of items) {
      if (it.z > SPAWN_Z + 120) continue;
      if (it.kind === "o") this.drawObstacle(it.ref, theme);
      else if (it.kind === "c") this.drawCoin(it.ref, theme);
      else this.drawPowerup(it.ref, theme);
    }

    this.drawPlayerTrail();
    this.drawPlayer(theme);
    this.drawParticles();
    this.drawTexts();
    this.drawBanner(theme);
    this.drawSpeedLines(theme);
    ctx.restore();

    if (this.overdriveActive) {
      const pulse = 0.09 + Math.sin(this.time * 10) * 0.03;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(this.cx, this.H * 0.6, 10, this.cx, this.H * 0.6, this.W * 0.8);
      g.addColorStop(0, "rgba(255,95,162,0)");
      g.addColorStop(0.65, `rgba(255,95,162,${pulse * 0.5})`);
      g.addColorStop(1, "rgba(111,242,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.W, this.H);
      ctx.restore();
    }

    if (this.hyperActive) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const pulse = 0.05 + Math.sin(this.time * 9) * 0.02;
      const hg = ctx.createRadialGradient(this.cx, this.H * 0.55, 10, this.cx, this.H * 0.55, this.W * 0.85);
      hg.addColorStop(0, `rgba(255,212,121,${pulse})`);
      hg.addColorStop(1, "rgba(255,212,121,0)");
      ctx.fillStyle = hg;
      ctx.fillRect(0, 0, this.W, this.H);
      ctx.restore();
    }

    if (this.flashT > 0 && !this.motionOff) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.26, this.flashT * 0.8);
      ctx.fillStyle = "#ff5fa2";
      ctx.fillRect(0, 0, this.W, this.H);
      ctx.restore();
    }
  }

  drawBackdrop(theme) {
    if (!this.bg || this.bgTheme !== theme.name) this.buildBackdrop(theme);
    this.ctx.drawImage(this.bg, -10, -10, this.W + 20, this.H + 20);
  }

  /** Scrolling floor lines (static radial lines live in the pre-render). */
  drawGroundGrid(theme) {
    const ctx = this.ctx;
    const gap = 170;
    const off = (this.rDist == null ? this.distance : this.rDist) % gap;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, this.horizon, this.W, this.H - this.horizon);
    ctx.clip();
    for (let i = 0; i < 22; i++) {
      const z = i * gap + (gap - off);
      if (z < 1) continue;
      const y = this.py(z);
      if (y > this.H + 2) continue;
      const a = clamp(this.sc(z) * 0.42, 0.012, 0.20) * 0.55;
      ctx.strokeStyle = rgba(theme.grid, a);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.W, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawTrack(theme) {
    const ctx = this.ctx, H = this.H;
    const zFar = SPAWN_Z * 1.05;
    const yFar = this.py(zFar);
    const pFar = this.sc(zFar);
    const halfFar = this.laneW * 1.62 * pFar;
    const halfBot = this.laneW * 1.62 * this.sc(this.zBot);

    /* surface */
    ctx.save();
    const surf = ctx.createLinearGradient(0, yFar, 0, H);
    surf.addColorStop(0, rgba(theme.grid, 0.10));
    surf.addColorStop(0.14, "#0d0a1e");
    surf.addColorStop(0.55, "#0a0718");
    surf.addColorStop(1, "#06040e");
    ctx.beginPath();
    ctx.moveTo(this.cx - halfFar, yFar);
    ctx.lineTo(this.cx + halfFar, yFar);
    ctx.lineTo(this.cx + halfBot, H + 60);
    ctx.lineTo(this.cx - halfBot, H + 60);
    ctx.closePath();
    ctx.fillStyle = surf;
    ctx.fill();

    /* center sheen down the player's lane */
    const sheen = ctx.createLinearGradient(0, yFar, 0, H);
    sheen.addColorStop(0, rgba(theme.edge, 0));
    sheen.addColorStop(0.55, rgba(theme.edge, 0.045));
    sheen.addColorStop(1, rgba(theme.edge, 0.085));
    ctx.fillStyle = sheen;
    ctx.fill();

    /* glowing edges */
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(this.cx + side * halfFar, yFar);
      ctx.lineTo(this.cx + side * halfBot, H + 60);
      ctx.strokeStyle = rgba(theme.edge, 0.32);
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = rgba(theme.edge, 0.9);
      ctx.lineWidth = 1.6;
      ctx.shadowColor = theme.edge;
      ctx.shadowBlur = 18;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.restore();

    /* lane dividers: dashed light strips that flow toward the player */
    const gap = 130;
    const off = (this.rDist == null ? this.distance : this.rDist) % gap;
    ctx.save();
    ctx.lineCap = "butt";
    for (const lx of [0.5, 1.5]) {
      for (let i = 0; i < 24; i++) {
        const z1 = i * gap + (gap - off);
        if (z1 > zFar) break;
        const z2 = z1 + gap * 0.42;
        const x1 = this.px(lx, z1), y1 = this.py(z1);
        const x2 = this.px(lx, z2), y2 = this.py(z2);
        const a = clamp(this.sc(z1) * 0.55, 0.03, 0.42);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = rgba(theme.edge, a);
        ctx.lineWidth = Math.max(1, 3.4 * this.sc(z1));
        ctx.stroke();
      }
    }
    ctx.restore();

    /* cross lines inside the track */
    ctx.save();
    for (let i = 0; i < 26; i++) {
      const z = i * gap + (gap - off);
      if (z > zFar || z < 0) continue;
      const y = this.py(z);
      const p = this.sc(z);
      ctx.beginPath();
      ctx.moveTo(this.cx - this.laneW * 1.62 * p, y);
      ctx.lineTo(this.cx + this.laneW * 1.62 * p, y);
      ctx.strokeStyle = rgba(theme.grid, clamp(p * 0.40, 0.02, 0.26));
      ctx.lineWidth = Math.max(0.7, 2 * p);
      ctx.stroke();
    }
    ctx.restore();

    /* edge light posts: depth + speed cue */
    ctx.save();
    const postGap = 520;
    const poff = (this.rDist == null ? this.distance : this.rDist) % postGap;
    for (let i = 0; i < 8; i++) {
      const z = i * postGap + (postGap - poff);
      if (z > zFar || z < 0) continue;
      const p = this.sc(z);
      const y = this.py(z);
      const h = this.H * 0.055 * p;
      for (const side of [-1, 1]) {
        const x = this.cx + side * this.laneW * 1.62 * p;
        const a = clamp(p * 0.9, 0.08, 0.8);
        ctx.strokeStyle = rgba(theme.edge, a);
        ctx.lineWidth = Math.max(1, 2.2 * p);
        ctx.shadowColor = theme.edge;
        ctx.shadowBlur = 10 * p;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + side * this.laneW * 0.06 * p, y - h);
        ctx.stroke();
      }
    }
    ctx.restore();

    /* distant circuit arch at the vanishing point */
    ctx.save();
    ctx.strokeStyle = rgba(theme.edge, 0.30);
    ctx.lineWidth = 1.6;
    ctx.shadowColor = theme.edge;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.ellipse(this.cx, yFar, this.laneW * 1.72 * pFar, this.H * 0.045, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  drawObstacle(o, theme) {
    const ctx = this.ctx;
    const z = this.zr(o);
    const p = this.sc(z);
    if (p < 0.035) return;
    const y = this.py(z);
    const fade = clamp((SPAWN_Z - z) / 300, 0, 1);
    const t = this.time;

    if (o.type === "gate1" || o.type === "gate2") {
      const lanes = o.type === "gate2" ? o.lanes : [o.lane];
      const x0 = this.px(Math.min(...lanes) - 0.47, z);
      const x1 = this.px(Math.max(...lanes) + 0.47, z);
      const h = this.H * 0.225 * p;
      const color = o.type === "gate2" ? theme.gate2 : theme.gate;
      const postW = Math.max(2, this.laneW * 0.055 * p);

      ctx.save();
      ctx.globalAlpha = fade;

      /* outer aura */
      const aura = ctx.createLinearGradient(0, y - h * 1.15, 0, y);
      aura.addColorStop(0, rgba(color, 0));
      aura.addColorStop(0.55, rgba(color, 0.10));
      aura.addColorStop(1, rgba(color, 0.34));
      ctx.fillStyle = aura;
      ctx.fillRect(x0 - postW * 4, y - h * 1.15, x1 - x0 + postW * 8, h * 1.18);

      /* floor plate + soft pool of light */
      ctx.fillStyle = rgba(color, 0.30);
      ctx.fillRect(x0 - postW, y - Math.max(1, 1.5 * p), x1 - x0 + postW * 2, Math.max(1, 2.4 * p));
      const rx = (x0 + x1) / 2, rw = (x1 - x0) * 0.55;
      const pool = ctx.createRadialGradient(rx, y, 0, rx, y, Math.max(2, rw * 1.25));
      pool.addColorStop(0, rgba(color, 0.22));
      pool.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.ellipse(rx, y + h * 0.06, rw * 1.25, Math.max(2, h * 0.3), 0, 0, Math.PI * 2);
      ctx.fill();

      /* dark energy field */
      const fg = ctx.createLinearGradient(0, y - h, 0, y);
      fg.addColorStop(0, "rgba(8,4,16,0.55)");
      fg.addColorStop(0.6, "rgba(10,4,18,0.68)");
      fg.addColorStop(1, "rgba(16,6,24,0.55)");
      ctx.fillStyle = fg;
      ctx.fillRect(x0, y - h, x1 - x0, h);

      /* horizontal laser threads */
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 16 * p;
      const lasers = 6;
      for (let i = 0; i < lasers; i++) {
        const yy = y - h * (0.08 + (i / (lasers - 1)) * 0.84);
        const flick = 0.55 + Math.sin(t * 6 + i * 1.7 + o.seed) * 0.25;
        ctx.strokeStyle = rgba(color, 0.55 + flick * 0.4);
        ctx.lineWidth = Math.max(0.8, 2.2 * p);
        ctx.beginPath();
        ctx.moveTo(x0, yy);
        ctx.lineTo(x1, yy);
        ctx.stroke();
        ctx.strokeStyle = rgba("#ffffff", 0.18 + flick * 0.1);
        ctx.lineWidth = Math.max(0.4, 0.8 * p);
        ctx.stroke();
      }
      ctx.restore();

      /* side rails */
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 16 * p;
      ctx.strokeStyle = rgba(color, 0.85);
      ctx.lineWidth = Math.max(0.8, 1.6 * p);
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x0, y - h);
      ctx.moveTo(x1, y);
      ctx.lineTo(x1, y - h);
      ctx.stroke();
      ctx.restore();

      /* posts + top rail */
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 22 * p;
      ctx.fillStyle = rgba(color, 0.96);
      ctx.fillRect(x0 - postW, y - h, postW * 2, h);
      ctx.fillRect(x1 - postW, y - h, postW * 2, h);
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillRect(x0 - postW * 0.55, y - h, postW * 1.1, h);
      ctx.fillRect(x1 - postW * 0.55, y - h, postW * 1.1, h);
      ctx.fillRect(x0 - postW, y - h - Math.max(1, 2.2 * p), x1 - x0 + postW * 2, Math.max(1.2, 2.6 * p));
      ctx.restore();

      /* warning lamps */
      const lamp = 0.5 + Math.sin(t * 7 + o.seed) * 0.5;
      ctx.globalAlpha = fade * (0.45 + lamp * 0.55);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x0 - postW, y - h * 0.55, postW * 2, Math.max(1, 3 * p));
      ctx.fillRect(x1 - postW, y - h * 0.55, postW * 2, Math.max(1, 3 * p));
      ctx.restore();
      return;
    }

    if (o.type === "barrier") {
      const x0 = this.px(o.lane - 0.47, z);
      const x1 = this.px(o.lane + 0.47, z);
      const h = Math.max(2.5, this.H * 0.05 * p);
      const color = theme.gate2;   // barriers read as hazards, never as scenery
      ctx.save();
      ctx.globalAlpha = fade;
      const bw = (x1 - x0) * 0.55;
      const pool2 = ctx.createRadialGradient((x0 + x1) / 2, y, 0, (x0 + x1) / 2, y, Math.max(2, bw * 1.1));
      pool2.addColorStop(0, rgba(color, 0.22));
      pool2.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = pool2;
      ctx.beginPath();
      ctx.ellipse((x0 + x1) / 2, y, bw * 1.1, Math.max(3, h * 1.6), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba(color, 0.5);
      ctx.fillRect(x0, y - Math.max(1, 1.2 * p), x1 - x0, Math.max(1, 2 * p));

      const bg = ctx.createLinearGradient(0, y - h, 0, y);
      bg.addColorStop(0, "#ffffff");
      bg.addColorStop(0.4, rgba(color, 0.95));
      bg.addColorStop(1, rgba(theme.glow, 0.6));
      ctx.fillStyle = bg;
      ctx.shadowColor = color;
      ctx.shadowBlur = 18 * p;
      ctx.beginPath();
      ctx.roundRect(x0, y - h, x1 - x0, h, Math.min(h * 0.5, 4 * p));
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.globalAlpha = fade * 0.5;
      ctx.strokeStyle = "rgba(4,3,10,0.8)";
      ctx.lineWidth = Math.max(1, 2.4 * p);
      for (let sx = x0; sx < x1; sx += Math.max(6, 15 * p)) {
        ctx.beginPath();
        ctx.moveTo(sx, y);
        ctx.lineTo(sx + h * 0.9, y - h);
        ctx.stroke();
      }

      ctx.globalAlpha = fade * 0.9;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(1, 1.6 * p);
      const mx = (x0 + x1) / 2;
      const span = (x1 - x0) * 0.22;
      for (let i = -1; i <= 1; i++) {
        const cx2 = mx + i * span;
        ctx.beginPath();
        ctx.moveTo(cx2 - h * 0.55, y - h * 0.55);
        ctx.lineTo(cx2, y - h * 1.05);
        ctx.lineTo(cx2 + h * 0.55, y - h * 0.55);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (o.type === "beam") {
      const color = theme.gate;
      const active = z < 300;
      const x = this.px(o.lane, z);
      const half = this.laneW * 0.44 * p;
      ctx.save();
      ctx.globalAlpha = fade;
      if (!active) {
        const pulse = 0.35 + Math.sin(t * 9 + o.seed) * 0.3;
        /* lane hot-zone */
        const hz = ctx.createLinearGradient(0, y - 26 * p, 0, y);
        hz.addColorStop(0, rgba(color, 0));
        hz.addColorStop(1, rgba(color, pulse * 0.45));
        ctx.fillStyle = hz;
        ctx.fillRect(x - half, y - 26 * p, half * 2, 26 * p);
        ctx.strokeStyle = rgba(color, pulse);
        ctx.lineWidth = Math.max(1, 1.8 * p);
        ctx.setLineDash([Math.max(3, 9 * p), Math.max(3, 7 * p)]);
        ctx.strokeRect(x - half, y - 26 * p, half * 2, 26 * p);
        ctx.setLineDash([]);
        /* chevrons pointing down at the lane */
        ctx.fillStyle = rgba(color, pulse);
        const hh = Math.max(4, 9 * p);
        for (let i = 0; i < 2; i++) {
          const yy = y - 34 * p - i * hh * 2.4;
          ctx.beginPath();
          ctx.moveTo(x, yy);
          ctx.lineTo(x + hh, yy - hh);
          ctx.lineTo(x - hh, yy - hh);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        const h = this.H * 0.5 * p;
        const bg = ctx.createLinearGradient(0, y - h, 0, y);
        bg.addColorStop(0, rgba(color, 0.02));
        bg.addColorStop(0.35, rgba(color, 0.45));
        bg.addColorStop(0.85, rgba(color, 0.85));
        bg.addColorStop(1, rgba("#ffffff", 0.95));
        ctx.fillStyle = bg;
        ctx.shadowColor = color;
        ctx.shadowBlur = 30 * p;
        ctx.fillRect(x - half * 0.5, y - h, half, h);
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = fade * 0.95;
        ctx.fillRect(x - half * 0.09, y - h, Math.max(1, half * 0.18), h);
        ctx.beginPath();
        ctx.ellipse(x, y, half * 1.2, Math.max(1, h * 0.035), 0, 0, Math.PI * 2);
        ctx.fillStyle = rgba(color, 0.45);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (o.type === "sweeper") {
      const x = this.px(this.laneR(o), z);
      const h = this.H * 0.14 * p;
      const rad = this.laneW * 0.27 * p;
      const yy = y - h;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.beginPath();
      ctx.ellipse(x, y, rad * 1.15, rad * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();

      const beam = ctx.createLinearGradient(0, yy, 0, y);
      beam.addColorStop(0, rgba(theme.gate2, 0.32));
      beam.addColorStop(1, rgba(theme.gate2, 0.04));
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(x - rad * 0.28, yy);
      ctx.lineTo(x + rad * 0.28, yy);
      ctx.lineTo(x + rad * 0.7, y);
      ctx.lineTo(x - rad * 0.7, y);
      ctx.closePath();
      ctx.fill();

      ctx.shadowColor = theme.gate2;
      ctx.shadowBlur = 22 * p;
      ctx.fillStyle = "rgba(20,12,40,0.95)";
      ctx.strokeStyle = theme.gate2;
      ctx.lineWidth = Math.max(1.2, 2.4 * p);
      ctx.beginPath();
      ctx.moveTo(x, yy - rad * 0.72);
      ctx.lineTo(x + rad, yy);
      ctx.lineTo(x, yy + rad * 0.6);
      ctx.lineTo(x - rad, yy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.ellipse(x, yy - rad * 0.08, rad * 1.3, rad * 0.32, 0, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(theme.gate2, 0.65);
      ctx.lineWidth = Math.max(1, 1.6 * p);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, yy, rad * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "#ffffff";
      ctx.shadowBlur = 12 * p;
      ctx.fill();
      ctx.restore();
      return;
    }
  }

  drawCoin(c, theme) {
    const ctx = this.ctx;
    const cz = this.zr(c);
    const p = this.sc(cz);
    if (p < 0.05) return;
    const x = this.px(c.lane, cz);
    const y = this.py(cz) - this.H * 0.035 * p;
    const r = this.laneW * 0.112 * p;
    const spin = this.time * 2.4 + c.seed;
    const w = Math.abs(Math.cos(spin)) * r + r * 0.22;
    const fade = clamp((SPAWN_Z - cz) / 220, 0, 1);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(x, y);
    ctx.shadowColor = theme.coin;
    ctx.shadowBlur = 22 * p;
    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, "#fff6d8");
    g.addColorStop(0.5, theme.coin);
    g.addColorStop(1, "#e09b32");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, w, r, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = Math.max(0.8, r * 0.16);
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.62, r * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  drawPowerup(u, theme) {
    const ctx = this.ctx;
    const uz = this.zr(u);
    const p = this.sc(uz);
    if (p < 0.05) return;
    const x = this.px(u.lane, uz);
    const bob = Math.sin(this.time * 3 + u.seed) * this.H * 0.008 * p;
    const y = this.py(uz) - this.H * 0.055 * p + bob;
    const r = this.laneW * 0.16 * p;
    const color = u.kind === "shield" ? "#7dffb0" : u.kind === "magnet" ? "#6ff2ff" : "#ff5fa2";
    const fade = clamp((SPAWN_Z - uz) / 220, 0, 1);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(x, y);
    ctx.shadowColor = color;
    ctx.shadowBlur = 22 * p;
    ctx.fillStyle = rgba("#0a0618", 0.86);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, 2.2 * p);
    ctx.beginPath();
    const sides = 6;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 - Math.PI / 2 + this.time * 0.6;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.beginPath();
    if (u.kind === "shield") {
      ctx.moveTo(0, -r * 0.42);
      ctx.lineTo(r * 0.42, -r * 0.2);
      ctx.lineTo(r * 0.42, r * 0.1);
      ctx.quadraticCurveTo(r * 0.42, r * 0.45, 0, r * 0.55);
      ctx.quadraticCurveTo(-r * 0.42, r * 0.45, -r * 0.42, r * 0.1);
      ctx.lineTo(-r * 0.42, -r * 0.2);
      ctx.closePath();
      ctx.stroke();
    } else if (u.kind === "magnet") {
      ctx.arc(0, 0, r * 0.36, Math.PI * 0.15, Math.PI * 0.85, false);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.35, r * 0.05);
      ctx.lineTo(-r * 0.35, r * 0.42);
      ctx.moveTo(r * 0.35, r * 0.05);
      ctx.lineTo(r * 0.35, r * 0.42);
      ctx.stroke();
    } else {
      ctx.moveTo(r * 0.12, -r * 0.45);
      ctx.lineTo(-r * 0.25, r * 0.05);
      ctx.lineTo(r * 0.02, r * 0.05);
      ctx.lineTo(-r * 0.12, r * 0.45);
      ctx.lineTo(r * 0.28, -r * 0.05);
      ctx.lineTo(r * 0.02, -r * 0.05);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawIdleCoins(theme) {
    if (!this.idleCoins) {
      this.idleCoins = [];
      for (let i = 0; i < 10; i++) {
        this.idleCoins.push({ lane: (i % 3), z: 260 + i * 150, seed: Math.random() * 6 });
      }
    }
    for (const c of this.idleCoins) {
      c.z -= 40;
      if (c.z < 120) c.z = SPAWN_Z + 60;
      this.drawCoin(c, theme);
    }
    this.player.bob += 0.03;
  }

  drawPlayerTrail() {
    const ctx = this.ctx;
    const p = this.player;
    const skin = shipById(store.profile().ship);
    const lp = this.laneR(p);
    const x = this.px(lp, 0);
    const y0 = this.base - this.laneW * 0.3 + this.laneW * 0.26;
    const len = this.laneW * (this.overdriveActive ? 0.95 : 0.62);
    const w0 = this.laneW * 0.10;
    const lag = (p.lane - lp) * this.laneW * 0.85;
    const col = this.overdriveActive ? "#ff8fc0" : skin.trail;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + len);
    g.addColorStop(0, rgba(col, this.overdriveActive ? 0.55 : 0.34));
    g.addColorStop(0.45, rgba(col, 0.14));
    g.addColorStop(1, rgba(col, 0));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - w0, y0);
    ctx.quadraticCurveTo(x - w0 * 0.4 - lag * 0.55, y0 + len * 0.55, x - lag, y0 + len);
    ctx.lineTo(x - lag + w0 * 0.35, y0 + len);
    ctx.quadraticCurveTo(x + w0 * 0.35 - lag * 0.55, y0 + len * 0.5, x + w0, y0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawPlayer(theme) {
    const ctx = this.ctx;
    const p = this.player;
    const skin = shipById(store.profile().ship);
    const x = this.px(this.laneR(p), 0);
    const y = this.base - this.laneW * 0.3 + Math.sin(p.bob) * 2;
    const k = this.laneW * 0.40;
    const phasing = p.phaseT > 0;
    const alpha = p.invulnT > 0 ? (Math.sin(this.time * 30) > 0 ? 0.45 : 1) : 1;

    ctx.save();
    ctx.globalAlpha = alpha;
    // hover shadow on the track
    ctx.fillStyle = "rgba(0,0,0,0.42)";
    ctx.beginPath();
    ctx.ellipse(x, this.base + 8, this.laneW * 0.46, this.laneW * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();
    // engine glow pool
    const glow = ctx.createRadialGradient(x, y + k * 0.55, 2, x, y + k * 0.55, k * 1.3);
    glow.addColorStop(0, rgba(skin.glow, this.overdriveActive ? 0.62 : 0.38));
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - k * 1.4, y - k * 0.5, k * 2.8, k * 2.4);

    // shield bubble
    if (p.shield > 0) {
      ctx.save();
      ctx.strokeStyle = rgba("#7dffb0", 0.55 + Math.sin(this.time * 4) * 0.15);
      ctx.lineWidth = 2;
      ctx.shadowColor = "#7dffb0";
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(x, y, k * 0.95, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.translate(x, y);
    const sq = clamp(p.sq || 0, 0, 1.7);
    if (sq > 0.01) ctx.scale(1 + sq * 0.10, 1 - sq * 0.08);
    ctx.rotate(p.roll * 0.18);
    ctx.globalAlpha = alpha * (phasing ? 0.62 : 1);
    this.drawShip(ctx, skin, 0, 0, k * (this.overdriveActive ? 1.06 : 1), {
      time: this.time, phasing, boost: this.overdriveActive,
    });
    ctx.restore();
  }

  drawShip(ctx, skin, cx, cy, s, opts = {}) {
    const time = opts.time || 0;
    const dim = opts.dim;
    const boost = opts.boost;
    ctx.save();
    ctx.translate(cx, cy);
    const pts = skin.shape;
    const path = new Path2D();
    pts.forEach(([x, y], i) => (i ? path.lineTo(x * s, y * s) : path.moveTo(x * s, y * s)));
    path.closePath();

    // outer glow
    ctx.save();
    if (dim) ctx.globalAlpha = 0.45;
    ctx.shadowColor = skin.glow;
    ctx.shadowBlur = s * (boost ? 1.4 : 0.85);
    const g = ctx.createLinearGradient(0, -s * 1.1, 0, s);
    g.addColorStop(0, skin.body);
    g.addColorStop(0.45, skin.body2);
    g.addColorStop(1, rgba(skin.accent, 0.9));
    ctx.fillStyle = g;
    if (opts.phasing) ctx.globalAlpha = 0.45;
    ctx.fill(path);
    ctx.restore();

    // wireframe edge
    ctx.strokeStyle = opts.phasing ? skin.body : "rgba(255,255,255,0.85)";
    ctx.lineWidth = Math.max(1, s * 0.045);
    ctx.stroke(path);

    // center spine + cockpit
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.86);
    ctx.lineTo(0, s * 0.34);
    ctx.strokeStyle = rgba("#ffffff", 0.7);
    ctx.lineWidth = Math.max(0.8, s * 0.03);
    ctx.stroke();

    const cg = ctx.createLinearGradient(0, -s * 0.5, 0, s * 0.1);
    cg.addColorStop(0, "rgba(255,255,255,0.95)");
    cg.addColorStop(0.4, rgba(skin.accent, 0.95));
    cg.addColorStop(1, rgba(skin.accent, 0.25));
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.2, s * 0.13, s * 0.26, 0, 0, Math.PI * 2);
    ctx.fillStyle = cg;
    ctx.fill();

    // wing accents
    ctx.strokeStyle = rgba(skin.body, 0.9);
    ctx.lineWidth = Math.max(0.8, s * 0.035);
    ctx.beginPath();
    ctx.moveTo(-s * 0.62, s * 0.42);
    ctx.lineTo(-s * 0.3, s * 0.2);
    ctx.moveTo(s * 0.62, s * 0.42);
    ctx.lineTo(s * 0.3, s * 0.2);
    ctx.stroke();

    // ring (VOID)
    if (skin.ring) {
      ctx.beginPath();
      ctx.ellipse(0, s * 0.1, s * 0.78, s * 0.24, 0, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(skin.body, 0.6);
      ctx.lineWidth = Math.max(1, s * 0.03);
      ctx.stroke();
    }

    // engine flames
    const flick = 0.7 + Math.sin(time * 22) * 0.25 + Math.random() * 0.15;
    const fh = s * (boost ? 1.05 : 0.62) * flick;
    const fg = ctx.createLinearGradient(0, s * 0.35, 0, s * 0.35 + fh);
    fg.addColorStop(0, "rgba(255,255,255,0.95)");
    fg.addColorStop(0.35, rgba(skin.glow, 0.85));
    fg.addColorStop(1, "rgba(255,95,162,0)");
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-s * 0.16, s * 0.3);
    ctx.lineTo(0, s * 0.3 + fh);
    ctx.lineTo(s * 0.16, s * 0.3);
    ctx.closePath();
    ctx.fill();

    // under-glow on the track
    ctx.restore();
  }

  drawParticles() {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const p of this.particles) {
      const a = Math.max(0, p.life / p.max);
      if (p.ring) {
        ctx.globalAlpha = a * 0.6;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawTexts() {
    const ctx = this.ctx;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const tx of this.texts) {
      const a = clamp(tx.life / tx.max, 0, 1);
      ctx.globalAlpha = a;
      ctx.font = `800 ${tx.size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = tx.color;
      ctx.shadowColor = tx.color;
      ctx.shadowBlur = 12;
      ctx.fillText(tx.text, tx.x, tx.y);
    }
    ctx.restore();
  }

  drawBanner(theme) {
    if (!this.banner) return;
    const b = this.banner;
    const ctx = this.ctx;
    const k = 1 - Math.abs(b.life / b.max - 0.5) * 2;
    const a = clamp(k * 1.6, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const fs = Math.min(this.W * 0.085, 54);
    ctx.font = `900 ${fs}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 34;
    const y = this.H * 0.30;
    ctx.fillText(b.text, this.cx, y);
    ctx.font = `800 ${Math.max(10, fs * 0.24)}px ui-monospace, monospace`;
    ctx.fillStyle = b.color;
    ctx.shadowBlur = 18;
    ctx.fillText(b.sub, this.cx, y + fs * 0.72);
    ctx.restore();
  }

  showHint() {
    const bar = this.dom.hintbar;
    if (!bar) return;
    const touch = this.app.classList.contains("is-touch");
    bar.textContent = touch
      ? `${t("hintMove")} · ${t("hintPauseKey")}`
      : `${t("ctlHintDeskMove")} · ${t("ctlHintDeskDash")} · ${t("hintPauseKey")}`;
    bar.classList.add("on");
    clearTimeout(this._hintT);
    this._hintT = setTimeout(() => bar.classList.remove("on"), 4600);
  }

  hideHint() {
    if (this.dom.hintbar) this.dom.hintbar.classList.remove("on");
    clearTimeout(this._hintT);
  }

  drawSpeedLines(theme) {
    if (this.motionOff) return;
    const base = this.overdriveActive || this.hyperActive ? 1 : clamp((this.speed - 700) / 900, 0, 1) * 0.7;
    if (base <= 0.02) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const n = this.overdriveActive ? 26 : 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.time * (this.overdriveActive ? 0.6 : 0.25);
      const r0 = this.W * (0.18 + ((i * 37) % 11) / 40);
      const len = this.W * (0.1 + ((i * 53) % 13) / 40) * base;
      const x0 = this.cx + Math.cos(a) * r0;
      const y0 = this.H * 0.52 + Math.sin(a) * r0 * 0.62;
      const x1 = this.cx + Math.cos(a) * (r0 + len);
      const y1 = this.H * 0.52 + Math.sin(a) * (r0 + len) * 0.62;
      ctx.strokeStyle = rgba(this.overdriveActive ? "#ff9ec4" : theme.edge, 0.10 * base + 0.03);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- main loop ---------------- */  loop(ts) {
    if (!this.last) this.last = ts;
    let dt = (ts - this.last) / 1000;
    this.last = ts;
    dt = clamp(dt, 0, FRAME_CLAMP);

    if (this.state !== "pause" && this.state !== "boot" && this.state !== "hangar" && this.state !== "ad") {
      this.update(dt);
    } else if (this.state === "over" || this.state === "title") {
      this.updateParticles(dt);
      this.updateTexts(dt);
      this.time += dt;
      this.shakeT = Math.max(0, this.shakeT - dt);
    }

    if (this.state === "title" || this.state === "boot") {
      // Live idle scene behind the menus: drifting coins over the circuit.
      this.time += dt;
      this.distance += dt * 150;
      this.rDist = this.distance;   // the idle scene runs without fixed-step interpolation
      const theme = themeForSector(1 + Math.floor((this.time / 14) % 5));
      this.theme = theme;
      this.drawBackdrop(theme);
      this.drawParallax(theme);
      this.drawGroundGrid(theme);
      this.drawTrack(theme);
      this.drawSideDecor(theme);
      this.drawIdleCoins(theme);
      this.drawPlayer(theme);
    } else {
      this.draw();
      if (this.state === "play" || this.state === "pause") this.updateHUD();
    }

    requestAnimationFrame(this.loop);
  }
}

/* ---------------- boot ---------------- */
function start() {
  const game = new Game();
  window.addEventListener("resize", () => game.updateMetrics());
  window.addEventListener("orientationchange", () => setTimeout(() => game.updateMetrics(), 120));
  // expose for debugging/automated checks only when explicitly asked
  if (new URLSearchParams(location.search).has("debug")) { window.__neondash = game; window.__neondashAudio = audio; }
}
start();
