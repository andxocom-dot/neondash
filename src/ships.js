/* Ships, upgrades and sector palettes. */

export const SHIPS = [
  {
    id: "vector",
    name: "VECTOR",
    price: 0,
    body: "#b6fbff",
    body2: "#3fd8ff",
    accent: "#7c5cff",
    glow: "#6ff2ff",
    trail: "#6ff2ff",
    shape: [[0, -1.06], [0.2, -0.52], [0.96, 0.52], [0.44, 0.78], [0, 0.36], [-0.44, 0.78], [-0.96, 0.52], [-0.2, -0.52]],
  },
  {
    id: "viper",
    name: "VIPER",
    price: 900,
    body: "#d8ffe9",
    body2: "#37f5a0",
    accent: "#0ff2c8",
    glow: "#7dffb0",
    trail: "#5cffb0",
    shape: [[0, -1.18], [0.17, -0.44], [0.5, -0.02], [0.44, 0.3], [0.86, 0.82], [0.3, 0.66], [0, 0.98], [-0.3, 0.66], [-0.86, 0.82], [-0.44, 0.3], [-0.5, -0.02], [-0.17, -0.44]],
  },
  {
    id: "phantom",
    name: "PHANTOM",
    price: 2600,
    body: "#ffd6ef",
    body2: "#ff5fa2",
    accent: "#b23bff",
    glow: "#ff5fa2",
    trail: "#ff7ec4",
    shape: [[0, -0.98], [0.42, -0.4], [1.12, 0.36], [0.62, 0.52], [0.32, 0.9], [0, 0.62], [-0.32, 0.9], [-0.62, 0.52], [-1.12, 0.36], [-0.42, -0.4]],
  },
  {
    id: "solaris",
    name: "SOLARIS",
    price: 5800,
    body: "#fff0c9",
    body2: "#ffb347",
    accent: "#ff6b3d",
    glow: "#ffd479",
    trail: "#ffc46b",
    shape: [[0, -1.02], [0.36, -0.56], [0.78, 0.16], [0.82, 0.72], [0.3, 0.56], [0, 0.94], [-0.3, 0.56], [-0.82, 0.72], [-0.78, 0.16], [-0.36, -0.56]],
  },
  {
    id: "void",
    name: "VOID",
    price: 12000,
    body: "#e9dcff",
    body2: "#a78bfa",
    accent: "#6ff2ff",
    glow: "#b39cff",
    trail: "#b39cff",
    shape: [[0, -1.24], [0.26, -0.24], [0.72, 0.46], [0.26, 0.42], [0, 0.92], [-0.26, 0.42], [-0.72, 0.46], [-0.26, -0.24]],
    ring: true,
  },
];

export function shipById(id) {
  return SHIPS.find((s) => s.id === id) || SHIPS[0];
}

export const UPGRADES = [
  {
    id: "magnet",
    icon: "magnet",
    max: 5,
    cost: (lvl) => 500 + lvl * 450,
    descKey: "upgMagnetDesc",
    nameKey: "magnetTime",
  },
  {
    id: "over",
    icon: "bolt",
    max: 5,
    cost: (lvl) => 700 + lvl * 600,
    descKey: "upgOverDesc",
    nameKey: "overCharge",
  },
  {
    id: "shield",
    icon: "shield",
    max: 3,
    cost: (lvl) => 1800 + lvl * 2600,
    descKey: "upgShieldDesc",
    nameKey: "startShield",
  },
  {
    id: "dash",
    icon: "bolt",
    max: 4,
    cost: (lvl) => 650 + lvl * 700,
    descKey: "upgDashDesc",
    nameKey: "dashCore",
  },
  {
    id: "turbo",
    icon: "shield",
    max: 3,
    cost: (lvl) => 1400 + lvl * 1600,
    descKey: "upgTurboDesc",
    nameKey: "turboStart",
  },
];

export function upgradeById(id) {
  return UPGRADES.find((u) => u.id === id);
}

/** Sector palettes: each sector advances the mood of the circuit. */
export const THEMES = [
  {
    name: "CYBER BLUE",
    sky: ["#040a18", "#0a1430", "#1b2560"],
    sun: ["#ff9de2", "#8a5cff"],
    grid: "#6ff2ff",
    gridSoft: "rgba(111,242,255,0.16)",
    edge: "#6ff2ff",
    glow: "#a855f7",
    gate: "#ff4d5f",
    gate2: "#ff7a45",
    coin: "#ffd479",
    city: "#0b1430",
    cityFar: "#070e22",
    fog: "rgba(111,242,255,0.10)",
  },
  {
    name: "MAGENTA DRIVE",
    sky: ["#060816", "#1b1030", "#3a1448"],
    sun: ["#ffd479", "#ff5fa2"],
    grid: "#ff8bd0",
    gridSoft: "rgba(255,139,208,0.16)",
    edge: "#ff8bd0",
    glow: "#ff2d78",
    gate: "#ff4d5f",
    gate2: "#ff7a45",
    coin: "#ffd479",
    city: "#1a0f2c",
    cityFar: "#100a20",
    fog: "rgba(255,95,162,0.10)",
  },
  {
    name: "TOXIC GRID",
    sky: ["#030c12", "#061c22", "#0b3038"],
    sun: ["#d9ff8a", "#22d3a7"],
    grid: "#7dffb0",
    gridSoft: "rgba(125,255,176,0.16)",
    edge: "#7dffb0",
    glow: "#0fb98a",
    gate: "#ff4d5f",
    gate2: "#ff7a45",
    coin: "#ffd479",
    city: "#071a22",
    cityFar: "#04121a",
    fog: "rgba(125,255,176,0.10)",
  },
  {
    name: "SOLAR FLARE",
    sky: ["#0a0814", "#1d1226", "#3a1c2c"],
    sun: ["#fff0b8", "#ff6b3d"],
    grid: "#ffd479",
    gridSoft: "rgba(255,212,121,0.16)",
    edge: "#ffd479",
    glow: "#ff6b3d",
    gate: "#ff4d5f",
    gate2: "#ff7a45",
    coin: "#ffd479",
    city: "#1c1020",
    cityFar: "#120a16",
    fog: "rgba(255,160,90,0.10)",
  },
  {
    name: "VOID LINE",
    sky: ["#05061a", "#0d0a2e", "#1d1450"],
    sun: ["#e0c9ff", "#7c3aed"],
    grid: "#b39cff",
    gridSoft: "rgba(179,156,255,0.18)",
    edge: "#b39cff",
    glow: "#6ff2ff",
    gate: "#ff4d5f",
    gate2: "#ff7a45",
    coin: "#ffd479",
    city: "#0f0a26",
    cityFar: "#08051a",
    fog: "rgba(179,156,255,0.10)",
  },
];

export function themeForSector(sector) {
  return THEMES[(Math.max(1, sector) - 1) % THEMES.length];
}
