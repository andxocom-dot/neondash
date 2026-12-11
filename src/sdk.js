/* CrazyGames SDK v3 wrapper.
   Everything here is defensive: the game must run identically when the SDK is
   absent, blocked, or running in CrazyGames' "local / basic" mode. */

const SAVE_KEY = "neondash_v2_save";

const state = {
  sdk: null,
  present: false,      // window.CrazyGames.SDK existed
  inited: false,       // init() resolved
  env: "local",        // 'crazygames' | 'local' | 'disabled' | 'unknown'
  muted: false,
  muteListener: null,
  adsUsable: false,
  adblock: false,
  adInFlight: false,
  lastAdError: "",
  // CrazyGames "system info": the platform tells us the player's locale and
  // device class so the game does not have to guess from touch media queries.
  system: { locale: "", deviceType: "", raw: null },
};

function readSystemInfo(sdk) {
  const out = { locale: "", deviceType: "", raw: null };
  try {
    const user = sdk && sdk.user;
    let info = user && user.systemInfo;
    if (typeof info === "function") info = info();
    if (info && typeof info.then === "function") return out; // async variant: not needed at boot
    if (info && typeof info === "object") {
      out.raw = info;
      out.locale = typeof info.locale === "string" ? info.locale : "";
      const dev = info.device || (info.deviceType ? { type: info.deviceType } : null);
      out.deviceType = dev && typeof dev.type === "string" ? dev.type.toLowerCase() : "";
    }
  } catch (e) { /* system info is optional */ }
  return out;
}

function sdkObj() {
  return state.inited && state.sdk ? state.sdk : null;
}

function safe(fn, fallback) {
  try { return fn(); } catch (e) { return fallback; }
}

let gpDesired = null;
let gpCurrent = null;
let gpTimer = null;
let gpLast = 0;

function pumpGameplay() {
  if (gpDesired === gpCurrent) return;
  const wait = Math.max(0, 1080 - (Date.now() - gpLast));
  if (wait > 0) {
    if (!gpTimer) {
      gpTimer = setTimeout(() => { gpTimer = null; pumpGameplay(); }, wait + 20);
    }
    return;
  }
  const live = state.inited && state.sdk ? state.sdk : null;
  if (!live) { gpCurrent = gpDesired; gpLast = Date.now(); return; }
  try {
    if (gpDesired === "start") live.game.gameplayStart();
    else live.game.gameplayStop();
    gpCurrent = gpDesired;
    gpLast = Date.now();
  } catch (e) {}
}

function setGameplay(on) {
  const next = on ? "start" : "stop";
  gpDesired = next;
  if (gpTimer) { clearTimeout(gpTimer); gpTimer = null; }
  pumpGameplay();
}

export const cg = {
  get available() { return state.inited; },
  /** True when the SDK script defined window.CrazyGames.SDK at all. */
  get present() { return state.present; },
  get adsUsable() { return state.adsUsable; },
  get adblock() { return state.adblock; },
  get env() { return state.env; },
  get lastAdError() { return state.lastAdError; },
  get system() { return state.system; },
  /** "en-US" | "ko-KR" | "" when the SDK had nothing to say. */
  get locale() { return state.system.locale; },
  /** "desktop" | "mobile" | "tablet" | "" */
  get deviceType() { return state.system.deviceType; },

  /** Resolves true when a live CrazyGames session is ready. Never throws. */
  async init() {
    const cgGlobal = typeof window !== "undefined" ? window.CrazyGames : null;
    if (!cgGlobal || !cgGlobal.SDK) {
      state.present = false;
      return false;
    }
    state.present = true;
    state.sdk = cgGlobal.SDK;

    const timeout = new Promise((resolve) => setTimeout(() => resolve("timeout"), 6000));
    try {
      const res = await Promise.race([Promise.resolve(state.sdk.init()), timeout]);
      if (res === "timeout") {
        // SDK script is present but handshake did not finish; keep it out of the way.
        state.inited = false;
        return false;
      }
      state.inited = true;
    } catch (e) {
      state.inited = false;
      return false;
    }

    state.env = safe(() => state.sdk.environment, "unknown") || "unknown";
    state.system = readSystemInfo(state.sdk);
    // Ads only exist inside the CrazyGames portal; local/preview runs are ad-free.
    if (state.env !== "crazygames") {
      state.adsUsable = false;
      state.adblock = false;
    } else {
      try {
        const v = state.sdk.ad && state.sdk.ad.hasAdblock;
        const res = typeof v === "function" ? v() : v;
        if (res && typeof res.then === "function") {
          res.then((b) => { state.adblock = !!b; state.adsUsable = !state.adblock; }).catch(() => {});
        } else {
          state.adblock = !!res;
        }
      } catch (e) { state.adblock = false; }
      state.adsUsable = !state.adblock;
    }

    // Platform mute state -> game audio
    state.muted = !!safe(() => state.sdk.game.settings.muteAudio, false);
    safe(() => {
      state.sdk.game.addSettingsChangeListener((s) => {
        if (!s) return;
        state.muted = !!s.muteAudio;
        if (state.muteListener) state.muteListener(state.muted);
      });
    }, null);

    return true;
  },

  /** Platform mute changes (CrazyGames site mute button). */
  onMuteChange(cb) { state.muteListener = cb; },
  isMuted() { return state.muted; },

  loadingStart() { safe(() => sdkObj() && sdkObj().game.loadingStart(), null); },
  loadingStop() { safe(() => sdkObj() && sdkObj().game.loadingStop(), null); },

  /* The SDK throttles gameplay state changes (1s); queue them so no call is dropped. */
  gameplayStart() { setGameplay(true); },
  gameplayStop() { setGameplay(false); },
  happytime() { safe(() => sdkObj() && sdkObj().game.happytime(), null); },
  inviteLink() { return safe(() => sdkObj() && sdkObj().game.inviteLink, null); },

  /* ---------- persistence: SDK data API with localStorage mirror ---------- */
  load() {
    let raw = null;
    const live = sdkObj();
    if (live && live.data) raw = safe(() => live.data.getItem(SAVE_KEY), null);
    if (!raw) {
      raw = safe(() => window.localStorage.getItem(SAVE_KEY), null);
    }
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  },

  save(obj) {
    let raw;
    try { raw = JSON.stringify(obj); } catch (e) { return; }
    const live = sdkObj();
    if (live && live.data) safe(() => live.data.setItem(SAVE_KEY, raw), null);
    safe(() => window.localStorage.setItem(SAVE_KEY, raw), null);
  },

  /* ---------- ads ---------- */
  canOfferRewarded() {
    return !!(state.inited && state.adsUsable && !state.adblock && !state.adInFlight);
  },

  /**
   * type: 'midgame' | 'rewarded'
   * resolves { ok: boolean, reason?: string }
   */
  requestAd(type) {
    const live = sdkObj();
    if (!live || !live.ad || typeof live.ad.requestAd !== "function") {
      return Promise.resolve({ ok: false, reason: "unavailable" });
    }
    if (state.adInFlight) return Promise.resolve({ ok: false, reason: "busy" });
    if (state.adblock) return Promise.resolve({ ok: false, reason: "adblock" });
    if (!state.adsUsable) return Promise.resolve({ ok: false, reason: state.lastAdError || "unavailable" });

    state.adInFlight = true;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        state.adInFlight = false;
        clearTimeout(guard);
        resolve(result);
      };
      // A stalled ad network must never freeze the game.
      const guard = setTimeout(() => {
        state.lastAdError = "timeout";
        finish({ ok: false, reason: "timeout" });
      }, 45000);

      const handlers = {
        adStarted: () => {},
        adFinished: () => finish({ ok: true }),
        adError: (err) => {
          state.lastAdError = (err && (err.code || err.message)) || "error";
          // Ad errors (including basic launch) mean: stop offering ads.
          state.adsUsable = false;
          finish({ ok: false, reason: "error" });
        },
      };
      try {
        live.ad.requestAd(type, handlers);
      } catch (e) {
        state.lastAdError = "threw";
        state.adsUsable = false;
        finish({ ok: false, reason: "error" });
      }
    });
  },

  /** Probe once at boot so the game knows whether to render reward buttons. */
  async probeAds() {
    if (!state.inited) return false;
    // hasAdblock is the only non-intrusive signal available up front.
    if (state.adblock) state.adsUsable = false;
    return state.adsUsable;
  },
};
