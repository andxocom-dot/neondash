/* Copy deck: English is the base language (CrazyGames default),
   Korean is a full translation. Keys are resolved through t(). */

const STRINGS = {
  en: {
    loading: "Loading",
    tagline: "Infinite neon circuit",
    play: "Play",
    hangar: "Hangar",
    controls: "Controls",
    back: "Back",
    home: "Home",
    retry: "Retry",
    resume: "Resume",
    quit: "Quit run",
    paused: "Paused",
    sound: "Sound",
    soundOn: "Sound on",
    soundOff: "Sound off",

    score: "Score",
    best: "Best",
    coins: "Coins",
    coinsEarned: "Coins earned",
    sector: "Sector",
    combo: "Combo",
    distance: "Distance",
    overdrive: "Overdrive",
    ready: "Ready",
    ships: "Ships",
    upgrades: "Upgrades",
    level: "Lv",
    buy: "Buy",
    maxed: "MAX",
    equip: "Equip",
    equipped: "Equipped",
    locked: "Locked",

    ctlMove: "Change lane",
    ctlTap: "tap sides",
    ctlTapHint: "Swipe or tap left / right",
    ctlDashHint: "Swipe up or press DASH",
    ctlDash: "Phase dash",
    ctlSwipeUp: "swipe up",
    ctlPause: "Pause",
    ctlMouse: "Mouse",
    ctlMouseHint: "Click left / right to switch · center to dash",
    ctlGoal: "Dodge gates, dash barriers, chain combos",

    gameOver: "Game Over",
    newBest: "New Record",
    overGate: "Gate impact",
    overBarrier: "Barrier smash",
    overBeam: "Beam strike",
    overDrone: "Drone collision",
    overRevived: "Run continued",

    revive: "Revive",
    reviveLabel: "Revive & continue",
    doubleLabel: "Double my coins",
    reviveUsed: "Revive used",
    doubleUsed: "Coins doubled",
    adNote: "Optional ads keep the circuit running",
    adLoading: "Loading ad…",
    adUnavailable: "No ad available right now",
    adBlocked: "Ads are blocked — keep playing",
    adLater: "Reward is unavailable — run stays as is",

    nearMiss: "Near miss",
    phase: "Phase",
    shieldUp: "Shield online",
    magnetUp: "Magnet online",
    overdriveUp: "Overdrive charged",
    overdriveOn: "OVERDRIVE",
    sectorClear: "Sector clear",
    shieldBreak: "Shield absorbed",
    newSector: "Sector",
    dashReady: "DASH READY",
    shipUnlocked: "Ship unlocked",
    upgradeBought: "Upgrade installed",
    notEnough: "Not enough coins",
    pickShip: "Select a ship",
    startShield: "Start shield",
    magnetTime: "Magnet time",
    overCharge: "Overdrive charge",
    upgMagnetDesc: "+1.5s magnet duration per level",
    upgOverDesc: "+12% overdrive charge per level",
    upgShieldDesc: "+1 shield at the start of every run",
    hintMove: "Swipe or tap to switch lanes",
    hintDash: "Swipe up or tap DASH to phase",
    totPlays: "Runs",
    totBest: "Best",
    totCoins: "Bank",
    saveNote: "Progress saves on this device",
  },
  ko: {
    loading: "불러오는 중",
    tagline: "무한 네온 서킷",
    play: "플레이",
    hangar: "격납고",
    controls: "조작법",
    back: "뒤로",
    home: "처음으로",
    retry: "다시 도전",
    resume: "계속하기",
    quit: "그만하기",
    paused: "일시정지",
    sound: "사운드",
    soundOn: "소리 켜짐",
    soundOff: "소리 꺼짐",

    score: "점수",
    best: "최고점",
    coins: "코인",
    coinsEarned: "획득 코인",
    sector: "섹터",
    combo: "콤보",
    distance: "거리",
    overdrive: "오버드라이브",
    ready: "준비",
    ships: "기체",
    upgrades: "업그레이드",
    level: "레벨",
    buy: "구매",
    maxed: "최대",
    equip: "장착",
    equipped: "장착 중",
    locked: "잠김",

    ctlMove: "레인 이동",
    ctlTap: "화면 탭",
    ctlTapHint: "스와이프 또는 좌우 탭",
    ctlDashHint: "위로 스와이프 또는 DASH",
    ctlDash: "페이즈 대시",
    ctlSwipeUp: "위로 스와이프",
    ctlPause: "일시정지",
    ctlMouse: "마우스",
    ctlMouseHint: "좌/우 클릭으로 이동 · 가운데 클릭은 대시",
    ctlGoal: "게이트 회피, 배리어 대시, 콤보 연결",

    gameOver: "게임 오버",
    newBest: "신기록",
    overGate: "게이트 충돌",
    overBarrier: "배리어 충돌",
    overBeam: "빔 피격",
    overDrone: "드론 충돌",
    overRevived: "이어서 달렸습니다",

    revive: "부활",
    reviveLabel: "광고 보고 부활",
    doubleLabel: "코인 2배 받기",
    reviveUsed: "부활 사용함",
    doubleUsed: "코인 2배 완료",
    adNote: "광고는 선택 사항이에요",
    adLoading: "광고 불러오는 중…",
    adUnavailable: "지금은 광고가 없어요",
    adBlocked: "광고 차단 중 — 그대로 진행",
    adLater: "보상 없이 그대로 진행합니다",

    nearMiss: "아슬아슬",
    phase: "페이즈",
    shieldUp: "실드 작동",
    magnetUp: "자석 작동",
    overdriveUp: "오버드라이브 충전",
    overdriveOn: "오버드라이브",
    sectorClear: "섹터 클리어",
    shieldBreak: "실드 방어",
    newSector: "섹터",
    dashReady: "대시 준비",
    shipUnlocked: "기체 해금",
    upgradeBought: "업그레이드 완료",
    notEnough: "코인이 부족해요",
    pickShip: "기체를 골라 주세요",
    startShield: "시작 실드",
    magnetTime: "자석 지속시간",
    overCharge: "오버드라이브 충전",
    upgMagnetDesc: "레벨당 자석 지속 +1.5초",
    upgOverDesc: "레벨당 오버드라이브 충전 +12%",
    upgShieldDesc: "매 판 시작 시 실드 +1",
    hintMove: "스와이프 또는 탭으로 레인 이동",
    hintDash: "위로 스와이프하거나 DASH 버튼",
    totPlays: "플레이",
    totBest: "최고",
    totCoins: "보유",
    saveNote: "진행 상황은 이 기기에 저장됩니다",
  },
};

let lang = "en";

export function setLang(next) {
  lang = next === "ko" ? "ko" : "en";
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (STRINGS[lang][key] !== undefined) el.textContent = STRINGS[lang][key];
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const key = el.getAttribute("data-i18n-aria");
    if (STRINGS[lang][key] !== undefined) el.setAttribute("aria-label", STRINGS[lang][key]);
  });
  document.querySelectorAll("#langSeg button").forEach((b) => {
    b.classList.toggle("on", b.dataset.lang === lang);
  });
  return lang;
}

export function getLang() { return lang; }

export function t(key, vars) {
  let out = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  if (vars) for (const k in vars) out = out.replaceAll(`{${k}}`, vars[k]);
  return out;
}

export function fmt(n) {
  return Math.floor(n).toLocaleString(lang === "ko" ? "ko-KR" : "en-US");
}
