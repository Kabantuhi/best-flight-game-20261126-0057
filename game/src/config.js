// EMBERWIND COURIER — tuning numbers, palette, missions, keys.
// One job: every number the rest of the game reads lives here.
export const STEP = 1 / 60;
export const BEST_KEY = 'emberwind-courier-best';
export const VIEW_W = 1280;
export const VIEW_H = 720;

/** Plane performance (arcade, forgiving, but throttle discipline matters). */
export const PLANE = {
  maxSpeed: 92, // m/s at full throttle
  minSpeed: 12, // m/s at idle
  stallSpeed: 24, // m/s; 19 with flaps
  flapStallSpeed: 19,
  accel: 0.45, // /s toward target speed
  climbRate: 18, // m/s at full pitch up
  vspeedRate: 6, // m/s per s toward target vertical speed
  bankMax: 0.7, // rad (~40 deg)
  turnRate: 0.85, // rad/s at full bank and full speed
  fuelCapacity: 130,
  fuelBase: 0.18, // burn /s at idle
  fuelThrottle: 0.6, // extra burn /s at full throttle (x throttle^2)
  fuelWarn: 25,
  damageHardLanding: 30,
  damageBounce: 12,
};

/** Ring rules. */
export const RING = {
  radius: 26, // m, 3D collect distance
  score: 100,
  comboWindow: 6, // s between rings to keep the streak
};

/** Dawn palette — one style for sky, sea, terrain and panel (indigo to amber). */
export const PALETTE = {
  skyTop: '#1b2350',
  skyMid: '#4a3a72',
  skyLow: '#c96a3b',
  horizon: '#f2a65a',
  sunCore: '#ffe9b0',
  sunGlow: '#ff9e45',
  seaDeep: '#16263f',
  seaMid: '#24466b',
  seaGlint: '#f7b267',
  sand: '#e8c98f',
  jungle: '#2e5d43',
  jungleDark: '#1f4530',
  volcanoRock: '#4a3542',
  volcanoSmoke: '#cfc4d6',
  runway: '#3a3f4a',
  runwayLine: '#f5e6b8',
  ring: '#ffb347',
  ringDone: '#7ddc8a',
  panel: '#23202b',
  panelEdge: '#4a4457',
  instrumentFace: '#101018',
  needle: '#ffd166',
  hudText: '#fff3d6',
  hudDim: '#cdb98f',
};

/** The five sorties. Rings are generated from waypoints in terrain.js. */
export const SORTIES = [
  {
    id: 0,
    name: 'First Light',
    goal: 'Fly 6 rings to North Clinic, then land on its strip.',
    dest: 'north',
    rings: 6,
    wind: { x: 0, y: 0 },
    storm: 0,
    dusk: false,
    parTime: 95,
    briefing: 'Dawn medicine run. Gentle air — learn the Kestrel.',
  },
  {
    id: 1,
    name: 'Crosswind',
    goal: '8 rings in a gusting crosswind, land at South Beach.',
    dest: 'south',
    rings: 8,
    wind: { x: -9, y: 13 },
    storm: 0,
    dusk: false,
    parTime: 120,
    briefing: 'The wind is up from the north-west. Crab into it.',
  },
  {
    id: 2,
    name: 'Storm Wall',
    goal: 'Punch through the storm band, 5 rings, reach the observatory pad.',
    dest: 'observatory',
    rings: 5,
    wind: { x: 6, y: -4 },
    storm: 1,
    dusk: false,
    parTime: 130,
    briefing: 'Turbulence and low cloud around the volcano. Stay loose.',
  },
  {
    id: 3,
    name: 'Dusk Run',
    goal: 'Low light, instruments lit — 7 rings, land at Lighthouse Isle.',
    dest: 'lighthouse',
    rings: 7,
    wind: { x: 3, y: 2 },
    storm: 0,
    dusk: true,
    parTime: 125,
    briefing: 'The sun is going. Trust the panel, not your eyes.',
  },
  {
    id: 4,
    name: 'Ember Loop',
    goal: 'Circle the volcano crater ring, then land home at Kestrel Bay.',
    dest: 'home',
    rings: 0, // the crater ring itself is the goal
    wind: { x: 0, y: 0 },
    storm: 0,
    dusk: false,
    parTime: 110,
    briefing: 'One wide loop around the crater. Bring her home.',
  },
];

/** Crater ring for sortie 5 (a single big ring around the volcano rim). */
export const CRATER_RING = { x: -2600, y: -1400, alt: 480, radius: 60 };

/** Keyboard mapping (also shown on the title screen). */
export const KEYS = {
  pitchUp: ['ArrowUp', 'KeyI'],
  pitchDown: ['ArrowDown', 'KeyK'],
  bankLeft: ['ArrowLeft', 'KeyJ'],
  bankRight: ['ArrowRight', 'KeyL'],
  throttleUp: ['KeyW'],
  throttleDown: ['KeyS'],
  flaps: ['KeyF'],
  view: ['KeyC'],
  pause: ['KeyP', 'Escape'],
  mute: ['KeyM'],
  confirm: ['Enter', 'Space'],
  restart: ['KeyR'],
};

export const TITLE =
  'EMBERWIND COURIER: dawn medicine runs over a volcanic archipelago — 5 sorties, 2 views, 26 rings, fuel, damage, 3 airframes';
