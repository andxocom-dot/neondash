# CrazyGames submission sheet — NEON DASH (v3)

Everything the upload form asks for, in English, plus the SDK compliance notes
and the local test evidence for the v3 quality pass.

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

One or two sentences:
```
Neon Dash is a fast cyberpunk lane-runner: weave through laser gates, phase-dash
through pulse barriers and chain coins and near misses into an x8 combo while the
circuit speeds up every 15 seconds. Ride the Overdrive, survive the 3-minute hyper
circuit and spend your coins on five ships and five permanent upgrades.
```

Longer page copy:
```
Three lanes, one endless neon circuit. Lasers close two lanes at a time, pulse
barriers have to be dashed through, and every 15 seconds the circuit shifts into a
new sector with its own palette, tempo and traffic pattern.

Coins and near misses build the combo multiplier up to x8 and charge the Overdrive;
release it to tear through the grid invincible at double score. Every third minute
the hyper circuit opens: three lanes of coins, double score and a faster track.

Between runs the hangar holds five ships with their own silhouettes and trails plus
permanent upgrades for magnet time, Overdrive charge, starting shield, dash cooldown
and starting Overdrive. Daily best, streak and a local weekly top-5 keep the next
run close.

No download, no sign-up, keyboard, mouse or touch.
```

**Instructions / Controls**
```
Desktop: A / D or ← / → change lane · Space / W / ↑ phase dash · P (or the pause
button, top right) pause
Mobile: swipe left / right or tap the screen sides to change lane · swipe up or
press DASH to phase · pause button top right
```
The control overlay follows the device: the CrazyGames system info `device.type`
decides between the key legend and the swipe/tap icons, and `locale` selects the
starting language (English fallback).

**Tags / genres**
```
Arcade, Action, Endless Runner, Cyberpunk, Neon, Three-lane, Dodge, Highscore,
Skill, Touch-friendly, HTML5
```

**Orientation**: landscape-first, full portrait support (no scrollbars, safe-area aware).
**Languages**: English (default) and Korean, chosen from the CrazyGames `locale`.
**Third-party ads**: none in the build; only the CrazyGames SDK is used.
**External links / cross-promo**: none.

**Note for the "New submission" form** (one line)
```
Rebuilt to the v3 guidelines: working pause/mute HUD on every device, a skippable
15-second tutorial, a fixed 60 Hz timestep that plays identically at 30–165 Hz,
12–17 px readable UI across ten resolutions, full English localisation driven by
the SDK locale, plus daily/streak/weekly records and a 3-minute hyper circuit.
```

## Store cover images

New for v3: captured from the shipping build (real gameplay, no mock-up), exact
CrazyGames sizes, only the `NEON DASH` title as text.

| File | Size | Use |
| --- | --- | --- |
| `store-assets/cover-landscape-1920x1080.png` | 1920×1080 (16:9) | landscape / main cover |
| `store-assets/cover-square-800x800.png` | 800×800 (1:1) | square thumbnail |
| `store-assets/cover-portrait-800x1200.png` | 800×1200 (2:3) | portrait thumbnail |

The same three files are copied to `downloads/` for the upload form.
`store-assets/` is outside the package allowlist in `tools/build_dist.py`, so the
covers never enter `dist/neondash-crazygames.zip`.

## SDK v3 integration checklist

| Requirement | Where | Notes |
| --- | --- | --- |
| SDK script in `<head>` | `index.html` | `https://sdk.crazygames.com/crazygames-sdk-v3.js` |
| `SDK.init()` | `src/sdk.js` → `cg.init()` | raced against a 900 ms boot budget; the title opens whether the SDK is missing, blocked or slow, and platform prefs apply when the handshake lands |
| `user.systemInfo.locale` | `cg.locale` → `applyPlatformPrefs()` | picks the starting language unless the player already chose one |
| `user.systemInfo.device.type` | `cg.deviceType` → `is-touch` | mobile/tablet get the DASH button and swipe hints, desktop gets the key legend |
| `loadingStart` / `loadingStop` | `cg.loadingStart/Stop()` | wrapped around the boot handshake |
| `gameplayStart` / `gameplayStop` | run start, pause, game over, quit, ads | queued with a 1.08 s throttle because the SDK drops faster calls |
| `addSettingsChangeListener` + `settings.muteAudio` | `src/game.js` `boot()` | platform mute silences BGM + SFX, independent of the in-game toggle |
| `SDK.data` get/set | `src/store.js` via `cg.load/save` | mirrored to `localStorage` so progress survives local/preview runs |
| Midgame ad | `maybeMidgameAd()` | requested on restart after every 2 finished runs, audio ducked, never blocks play if it fails |
| Rewarded ads | `watchRevive()` / `watchDouble()` | "Revive & continue" once per run, "Double my coins" once per run |
| Adblock / missing ads / basic launch | `cg.canOfferRewarded()` | reward buttons are hidden instead of breaking; ad errors show a toast and hide the offer |
| Audio during ads | `audio.duck(true/false)` | music is muted during ad playback and restored after |
| No external branding / AdSense | build lint | `tools/build_dist.py` fails the build on ad scripts, external URLs or anchors |
| No own fullscreen button | grep | `requestFullscreen` is never called; Esc is not bound, so it only exits CrazyGames fullscreen |
| Initial download | `dist/neondash-crazygames.zip` | 53 KiB zipped / 196 KiB raw, 11 files (limits: 50 MB / 1,500 files) |

## Build & test evidence (v3 pass)

All measurements are from headless Chromium (Playwright `chrome-headless-shell`
159) against `python3 -m http.server` on the repo root, DPR 1 unless noted.

| # | Completion criterion | Result |
| --- | --- | --- |
| 1 | 60 vs 144 Hz identical input → identical state | 30 / 60 / 75 / 120 / 144 / 165 Hz, 3,600 fixed steps each: distance 64,369.27, score 14,555.68, sector 4, lane, lanePos, dash cooldown, gauge, speed and every obstacle/coin/power-up coordinate **identical** to the byte |
| 2 | 8 desktop resolutions + phone + tablet, no clipping/overlap, DPR 1 readable | 907×510, 821×462, 800×450, 1077×606, 1216×684, 1280×720, 1366×768, 1536×864, 1920×1080, 800×450 (phone) and 1080×607 (tablet): 0 clipped panels, 0 overflowing children, 0 overlapping buttons, smallest text 12 px, smallest target 40×38 px |
| 3 | Console errors/warnings 0, first interactive ≤ 1.5 s | real SDK, 0 errors, 0 warnings; title at 319–424 ms, `domInteractive` 60–247 ms |
| 4 | Initial download ≤ 50 MB, ≤ 1,500 files | 11 files, 196 KiB raw, 53 KiB zipped |
| 5 | English UI 100 %, no hardcoded Korean | 134 keys in `src/locales/en.js` and `ko.js` (no key missing), 0 Korean characters outside the locale files, 0 leftover English strings in the Korean UI |
| 6 | Onboarding ≤ 15 s with SKIP, playable in one click | 3-step scripted lesson (move → collect → dash) with a live card and SKIP; no idle death in the first 5.5 s; auto-skips after completion; Play starts the run in one click |
| 7 | Mobile touch play + working pause | 800×450 touch context: DASH shown, swipe/tap lane change, HUD pause button opens the pause panel (Measured `elementFromPoint` = the button, state play → pause) |
| 8 | Upgrades, skins, best/daily/streak/weekly records | 5 ships, 5 upgrades (magnet, overdrive, shield, dash cooldown, turbo start); six runs produce the weekly top-5 `[900,700,500,300,200]`; a save from yesterday keeps streak 4 and resets daily, today's run → streak 5 |
| 9 | No own fullscreen, no external cross-promo | `requestFullscreen` absent, no `<a href>` in the package, only the SDK URL is external |
| 10 | 3-minute continuous play performance | 240 s bot run: 3,600–14,400 steps, hyper circuit at 180.0 s → 195.2 s, no errors; rendering stays on the fixed step with interpolated frames (see `perf.md` numbers in the PR) |

Additional behaviour checks:

- **Bot pacing**: a lane-planning autopilot survives 104.7 / 111.1 / 111.2 / 111.1 s
  (sector 7–8) before dying to a sweeper, so the first run is not a 5-second affair
  while the late game stays tense.
- **Hyper circuit**: starts at 180.00 s, ends at 195.2 s, banner, +18 BPM, gold wash,
  three coin lanes, x2 score; next window scheduled at 360 s.
- **Retry loop**: death → result panel 639 ms, reason line 14 px, click anywhere /
  SPACE / Enter / Retry; measured 108 ms from click to play.
- **Motion limits**: shake envelope 100 ms (0 by 133 ms), hitstop clamped to 100 ms.
- **Settings**: master volume 0–100 %, sound toggle, reduce motion toggle — all
  persisted (`30 %`, muted, reduce on after a reload).
- **Localisation via SDK**: mocked `systemInfo` `{locale:"ko-KR", device:{type:"mobile"}}`
  → Korean UI, `is-touch`, DASH visible; `{locale:"en-US", device:{type:"desktop"}}`
  → English UI, no DASH.
- **Package**: `python3 tools/build_dist.py` → 11 files, zip 53.0 KiB, debug hook
  stripped, lint clean.

## Suggested upload settings

- Title: **Neon Dash**
- Category: **Arcade**
- Orientation: **Landscape** (portrait supported)
- Resolution: responsive, 800×450 up to 4K, 12 px minimum text
- `hasAdblock` handling: reward buttons are hidden when ads are unavailable
- Age rating: everyone (stylised neon action, no gore, no text chat)
