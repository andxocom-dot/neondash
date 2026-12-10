# CrazyGames submission sheet — NEON DASH

Everything the upload form asks for, in English, plus the SDK compliance notes
and the local test evidence.

## Game info

**Title**
```
Neon Dash
```

**Tagline** (max ~60 chars)
```
Three lanes. One endless neon circuit. How far can you dash?
```

**Description** (short, for the game page)
```
Neon Dash is a fast cyberpunk lane-runner. Weave through laser gates, phase-dash
through pulse barriers and thread warning-lit beam lanes while the circuit
speeds up sector after sector.

Chain coins and near misses into an x8 combo, charge the Overdrive gauge and
tear through the grid invincible at double score. Spend what you earn in the
hangar: five ships with their own silhouettes and trails, plus permanent
upgrades for your magnet, Overdrive charge and starting shield.

Endless one-run arcade: no download, no sign-up, keyboard, mouse or touch.
```

**Instructions / Controls**
```
Desktop: A / D or ← / → change lane · Space / W / ↑ phase dash · P / Esc pause
Mobile: swipe left / right or tap the screen sides to switch lanes · swipe up
or press DASH to phase · pause button top right
```
(Auto-detected by device: `src/game.js` shows the matching hint bar and DASH button.)

**Tags / genres**
```
Arcade, Action, Endless Runner, Cyberpunk, Neon, Three-lane, Dodge, One-button,
Highscore, Skill, Touch-friendly, HTML5
```

**Orientation**: landscape-first, full portrait support (no scrollbars, safe-area aware).
**Languages**: English (default), Korean.
**Third-party ads**: none in the build; only the CrazyGames SDK is used.
**External links**: none.

## Store cover images

Ready-to-upload, exact CrazyGames sizes, no borders, only the `NEON DASH` title as text:

| File | Size | Use |
| --- | --- | --- |
| `store-assets/cover-landscape-1920x1080.png` | 1920×1080 (16:9) | landscape / main cover |
| `store-assets/cover-portrait-800x1200.png` | 800×1200 (2:3) | portrait thumbnail |
| `store-assets/cover-square-800x800.png` | 800×800 (1:1) | square thumbnail |

Source renders live in `downloads/neondash-cover-16x9.png`, `-2x3.png`, `-1x1.png`.
`store-assets/` is deliberately outside the package allowlist in `tools/build_dist.py`,
so the covers never enter `dist/neondash-crazygames.zip`.

## SDK v3 integration checklist

| Requirement | Where | Notes |
| --- | --- | --- |
| SDK script in `<head>` | `index.html` | `https://sdk.crazygames.com/crazygames-sdk-v3.js` |
| `SDK.init()` | `src/sdk.js` → `cg.init()` | raced against a timeout; game boots when the SDK is missing, blocked or slow |
| `loadingStart` / `loadingStop` | `cg.loadingStart/Stop()` | started after init, stopped when the title screen opens |
| `gameplayStart` / `gameplayStop` | run start, pause, game over, quit, ads | queued with a 1.08s throttle because the SDK drops faster calls |
| `addSettingsChangeListener` + `settings.muteAudio` | `src/game.js` `boot()` | platform mute silences BGM + SFX, independent of the in-game toggle |
| `SDK.data` get/set | `src/store.js` via `cg.load/save` | mirrored to `localStorage` so progress survives local/preview runs |
| Midgame ad | `maybeMidgameAd()` | requested on restart after every 2 finished runs, audio ducked, never blocks play if it fails |
| Rewarded ads | `watchRevive()` / `watchDouble()` | "Revive & continue" once per run, "Double my coins" once per run |
| Adblock / missing ads / basic launch | `cg.canOfferRewarded()` | reward buttons are hidden instead of breaking; ad errors show a toast and hide the offer |
| Audio during ads | `audio.duck(true/false)` | music is muted during ad playback and restored after |
| No external branding / AdSense | build lint | `tools/build_dist.py` fails the build if any ad script, external URL or anchor remains |
| Initial download < 20 MB | `dist/neondash-crazygames.zip` | ~38 KiB total |

## Build & test evidence

- Package: `dist/neondash-crazygames.zip` (9 files, 148.9 KiB raw / 40.2 KiB zipped, no debug hook)
- Tested with headless Chromium (Playwright) against a local HTTP server:
  - desktop 1280×720 and mobile 390×844 (DPR 2): **0 console errors, 0 page errors**
  - played start → lane change → dash → crash → game over → retry → hangar purchase → language switch
  - packaged `dist` zip re-tested at both sizes: boots, plays, no console errors, debug hook absent
  - difficulty pass (v2.1 "arcade tempo"): base speed 560 → 800, sector length 24 s → 15 s,
    speed per sector 96 → 140 (cap 1720 → 2350), spawn gap 1.22 s → 1.18…0.50 s,
    phase-dash cooldown 1.55 s → 1.18 s, BGM BPM ceiling 132 → 148
  - 45 s autopilot run: sector 3 entered at 32 s, 40 waves, 10 different wave types,
    x8 combo, 0 deaths
  - 75 s instrumented run: sectors 1 → 5, all 13 wave types spawned, 75 waves (1.0/s)
  - high-sector stress (jumped to sector 9): 2,125 px/s world speed, 69 waves in 32 s, no errors
  - no-input run: game over in 5–7 s (sector 1), compared with 8.8 s before the pass
  - same autopilot on the previous build: survived the full 45 s untouched (sector 2 at 26 s)
  - mocked SDK (unchanged since the v2 pass): `init`, `loadingStart/Stop`, `gameplayStart/Stop`, `happytime`,
    `ad:rewarded`, `ad:midgame`, mute listener all observed; revive, double-coins, adblock and ad-error paths verified
- Screenshots: `downloads/neondash-v2-hard-desktop.png`, `downloads/neondash-v2-hard-mobile.png`, `downloads/neondash-v2-title.png`

## Suggested upload settings

- Title: **Neon Dash**
- Category: **Arcade**
- Orientation: **Landscape** (portrait supported)
- Resolution: responsive, works from 320px wide up to 4K
- `hasAdblock` handling: reward buttons are hidden when ads are unavailable
- Age rating: everyone (stylised neon action, no gore, no text chat)
