// Flight model, missions, scoring, events — one job: the rules of flying.
// Pure logic (no DOM, no audio) so it can be simulated in Node for verification.
import { CRATER_RING, PLANE, RING, SORTIES } from './config.js';
import { groundHeightAt, islandById, overLand } from './terrain.js';

export const EVENT_NONE = 0;
export const EVENT_RING = 1;
export const EVENT_SORTIE = 2;
export const EVENT_CRASH = 4;
export const EVENT_WIN = 8;
export const EVENT_OVER = 16;
export const EVENT_STALL = 32;
export const EVENT_FUEL = 64;
export const EVENT_LAND = 128;

export const PHASE_FLY = 'fly';
export const PHASE_LANDED = 'landed'; // on water or a strip, engines idling
export const PHASE_CRASHED = 'crashed';

const TAU = Math.PI * 2;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
}

/** A fresh flight state for a sortie. */
export function createFlight(terrain, sortieId, airframes, score) {
  const sortie = SORTIES[sortieId];
  const start = terrain.startFor(sortieId);
  return {
    terrain,
    sortieId,
    sortie,
    phase: PHASE_FLY,
    airborne: false, // true once the plane has lifted off; only then do landings count
    x: start.x,
    y: start.y,
    alt: 0,
    heading: start.heading,
    speed: 0,
    throttle: 0,
    pitch: 0,
    bank: 0,
    flaps: false,
    vspeed: 0,
    fuel: PLANE.fuelCapacity,
    damage: 0,
    airframes,
    score,
    sortieScore: 0,
    ringScore: 0,
    landingBonus: 0,
    lastFinish: null,
    rings: terrain.ringsFor(sortieId),
    ringsGot: 0,
    combo: 0,
    comboTimer: 0,
    time: 0,
    stallWarn: false,
    fuelWarned: false,
    landedAt: null,
    crashReason: '',
    toast: '',
    toastTimer: 0,
    wind: sortie.wind,
    storm: sortie.storm,
    dusk: sortie.dusk,
  };
}

/** Runway frame: distance along the strip axis and lateral offset from its centreline. */
function runwayFrame(state, runway) {
  const dx = state.x - runway.x;
  const dy = state.y - runway.y;
  const along = dx * Math.cos(runway.heading) + dy * Math.sin(runway.heading);
  const lateral = -dx * Math.sin(runway.heading) + dy * Math.cos(runway.heading);
  return { along, lateral };
}

function landAt(state, runway, island) {
  const frame = runwayFrame(state, runway);
  const aligned = Math.abs(angleDiff(state.heading, runway.heading)) < 0.44; // ~25 deg
  const onStrip = Math.abs(frame.along) < runway.length / 2 + 30 && Math.abs(frame.lateral) < runway.width / 2 + 12;
  if (!onStrip) return null;
  if (!aligned) {
    // On the strip but sideways: a rough arrival, not a crash.
    return { quality: 'hard', bonus: 100, misaligned: true };
  }
  if (state.vspeed > -3.5 && state.speed < 55) {
    return { quality: 'smooth', bonus: 300 };
  }
  if (state.vspeed > -6.5 && state.speed < 70) {
    return { quality: 'hard', bonus: 100 };
  }
  return { quality: 'crash', bonus: 0 };
}

function finishSortie(state) {
  const sortie = state.sortie;
  const timeBonus = Math.max(0, Math.round((sortie.parTime - state.time) * 5));
  const fuelBonus = Math.round(state.fuel * 2);
  const damagePenalty = Math.round(state.damage * 0.5);
  const total = timeBonus + fuelBonus - damagePenalty;
  state.sortieScore += total;
  state.score += total;
  state.lastFinish = { timeBonus, fuelBonus, damagePenalty, total };
  return { timeBonus, fuelBonus, damagePenalty, total };
}

/**
 * Advance the flight one fixed step. `input` is { pitch, bank, throttleUp, throttleDown,
 * flaps } with pitch/bank in -1..1. Returns an event bitmask.
 */
export function stepFlight(state, input, dt) {
  let events = EVENT_NONE;
  state.time += dt;
  if (state.toastTimer > 0) state.toastTimer -= dt;
  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) state.combo = 0;
  }

  const stalled = state.speed < (state.flaps ? PLANE.flapStallSpeed : PLANE.stallSpeed) && state.alt > 2;
  state.stallWarn = stalled;

  // Throttle.
  if (input.throttleUp) state.throttle = clamp(state.throttle + 0.55 * dt, 0, 1);
  if (input.throttleDown) state.throttle = clamp(state.throttle - 0.55 * dt, 0, 1);
  if (input.flaps) {
    state.flaps = !state.flaps;
    state.toast = state.flaps ? 'Flaps down — slower, steadier' : 'Flaps up';
    state.toastTimer = 2;
  }

  // Speed chases the throttle setting; flaps cost a little top speed.
  const targetSpeed = PLANE.minSpeed + state.throttle * (PLANE.maxSpeed - PLANE.minSpeed) * (state.flaps ? 0.86 : 1);
  state.speed += (targetSpeed - state.speed) * PLANE.accel * dt;

  // Pitch and bank chase the stick; damage makes the Kestrel sluggish.
  const handling = state.damage >= 60 ? 0.55 : 1;
  const targetPitch = clamp(input.pitch, -1, 1) * handling;
  const targetBank = clamp(input.bank, -1, 1) * PLANE.bankMax * handling;
  state.pitch += (targetPitch - state.pitch) * 3.2 * dt;
  state.bank += (targetBank - state.bank) * 3.2 * dt;

  // Vertical speed: pitch climbs, stall drops the nose. On the ground the Kestrel
  // rolls until rotation speed (28 m/s) — she never lifts off into a stall.
  const onGround = state.alt <= 0.5;
  const targetVspeed = onGround && state.speed < 28
    ? 0
    : stalled ? -13 : state.pitch * PLANE.climbRate * (0.45 + 0.55 * (state.speed / PLANE.maxSpeed));
  state.vspeed += (targetVspeed - state.vspeed) * PLANE.vspeedRate * dt;

  // Turn: bank turns the nose; faster flight turns cleaner.
  const turnAuthority = clamp(state.speed / PLANE.maxSpeed, 0.4, 1);
  state.heading += Math.sin(state.bank) * PLANE.turnRate * turnAuthority * dt;

  // Storm turbulence shakes the nose and the altitude.
  if (state.storm > 0) {
    state.heading += Math.sin(state.time * 2.7) * 0.05 * state.storm * dt * 4;
    state.vspeed += Math.sin(state.time * 3.9 + 1.3) * 1.6 * state.storm * dt * 4;
  }

  // Wind pushes the aircraft sideways.
  state.x += (Math.cos(state.heading) * state.speed + state.wind.x) * dt;
  state.y += (Math.sin(state.heading) * state.speed + state.wind.y) * dt;
  state.alt = Math.max(0, state.alt + state.vspeed * dt);
  if (state.alt > 2) state.airborne = true;

  // Fuel: burn rises with the square of the throttle — throttle discipline matters.
  if (state.throttle > 0 || state.speed > 1) {
    state.fuel = Math.max(0, state.fuel - (PLANE.fuelBase + state.throttle * state.throttle * PLANE.fuelThrottle) * dt);
  }
  if (state.fuel <= PLANE.fuelWarn && !state.fuelWarned) {
    state.fuelWarned = true;
    events |= EVENT_FUEL;
    state.toast = 'LOW FUEL — ease the throttle';
    state.toastTimer = 3;
  }
  if (state.fuel <= 0 && state.throttle > 0) {
    state.throttle = 0; // engine out: glide her in
    state.toast = 'ENGINE OUT — gliding';
    state.toastTimer = 3;
  }
  if (stalled && state.alt > 2) events |= EVENT_STALL;

  // Rings: 3D distance to the ring centre.
  for (const ring of state.rings) {
    if (ring.passed) continue;
    const radius = ring.radius ?? RING.radius;
    const dx = state.x - ring.x;
    const dy = state.y - ring.y;
    const dz = state.alt - ring.alt;
    if (dx * dx + dy * dy + dz * dz < radius * radius) {
      ring.passed = true;
      state.ringsGot += 1;
      state.combo = state.comboTimer > 0 ? Math.min(state.combo + 1, 3) : 1;
      state.comboTimer = RING.comboWindow;
      const gained = RING.score * state.combo;
      state.score += gained;
      state.sortieScore += gained;
      state.ringScore += gained;
      events |= EVENT_RING;
      state.toast = state.combo > 1 ? `Ring! ${gained} pts — combo x${state.combo}` : `Ring! +${gained}`;
      state.toastTimer = 2;
    }
  }

  // Touchdown / terrain: only when descending onto something, after having flown.
  if (state.airborne && state.alt <= 0.5 && state.vspeed <= 0.2) {
    const destIsland = islandById(state.sortie.dest);
    // Any runway strip is a legal place to stop; only the destination finishes a sortie.
    for (const island of state.terrain.islands) {
      if (!island.runway) continue;
      const result = landAt(state, island.runway, island);
      if (!result) continue;
      if (result.quality === 'crash') return crash(state, `Landed too hard on the ${island.name} strip`, events);
      const isDest = island.id === state.sortie.dest;
      const allRings = state.rings.every((ring) => ring.passed);
      if (isDest && allRings) {
        state.alt = 0;
        state.vspeed = 0;
        state.speed = 0;
        state.airborne = false;
        state.phase = PHASE_LANDED;
        state.landedAt = destIsland.name;
        if (result.quality === 'hard') {
          state.damage = Math.min(100, state.damage + PLANE.damageHardLanding);
          state.alt = 10; // bounce — she is airborne again, damaged
          state.vspeed = 3;
          state.phase = PHASE_FLY;
          state.toast = 'HARD touchdown — damage! Bounced back up';
          state.toastTimer = 3;
          events |= EVENT_LAND;
          return events;
        }
        const bonus = finishSortie(state);
        state.landingBonus = result.bonus;
        state.sortieScore += result.bonus;
        state.score += result.bonus;
        state.toast = `Smooth landing at ${destIsland.name} — +${result.bonus}`;
        state.toastTimer = 3;
        events |= EVENT_SORTIE;
        if (state.sortieId >= SORTIES.length - 1) events |= EVENT_WIN;
        return events;
      }
      // A legal stop on a strip (destination without all rings, or any other strip).
      state.alt = 0;
      state.vspeed = 0;
      state.speed = 0;
      state.airborne = false;
      state.phase = PHASE_LANDED;
      state.landedAt = island.name;
      if (result.quality === 'hard') {
        state.damage = Math.min(100, state.damage + PLANE.damageBounce);
        state.toast = `Rough landing on ${island.name} — damage ${Math.round(state.damage)}`;
      } else {
        state.toast = isDest
          ? `${state.ringsGot}/${state.rings.length} rings — take off and finish the course`
          : `Down on ${island.name} — throttle up to take off again`;
      }
      state.toastTimer = 3;
      events |= EVENT_LAND;
      return events;
    }
    const land = overLand(state.x, state.y);
    if (land) {
      // Gentle, slow contact with open ground: a rough field landing, not a crash.
      if (state.vspeed > -3 && state.speed < 25) {
        state.alt = 0;
        state.vspeed = 0;
        state.speed = 0;
        state.airborne = false;
        state.phase = PHASE_LANDED;
        state.landedAt = land.name;
        state.damage = Math.min(100, state.damage + 15);
        state.toast = `Rough field landing on ${land.name} — damage ${Math.round(state.damage)}`;
        state.toastTimer = 3;
        events |= EVENT_LAND;
        return events;
      }
      return crash(state, `Hit the ground on ${land.name}`, events);
    }
    // Open water: a seaplane can land here — gently.
    if (state.vspeed > -4 && state.speed < 45) {
      state.alt = 0;
      state.vspeed = 0;
      state.speed = 0;
      state.airborne = false;
      state.phase = PHASE_LANDED;
      state.landedAt = 'open water';
      state.toast = 'Down on the water — throttle up to lift off again';
      state.toastTimer = 3;
      events |= EVENT_LAND;
      return events;
    }
    return crash(state, 'Ditched too hard', events);
  }

  // Terrain strike while airborne: flying into a hillside.
  const ground = groundHeightAt(state.x, state.y);
  if (state.alt < ground && state.alt > 0) {
    return crash(state, 'Flew into the hillside', events);
  }
  return events;
}

function crash(state, reason, events) {
  state.phase = PHASE_CRASHED;
  state.airborne = false;
  state.crashReason = reason;
  state.airframes -= 1;
  state.alt = 0;
  state.speed = 0;
  return events | EVENT_CRASH | (state.airframes <= 0 ? EVENT_OVER : 0);
}

/** Lift off again after a water/strip stop (throttle up past lift-off speed). */
export function tryTakeoff(state) {
  if (state.phase !== PHASE_LANDED) return false;
  if (state.throttle < 0.5) return false;
  state.phase = PHASE_FLY;
  state.toast = 'Airborne again';
  state.toastTimer = 2;
  return true;
}

/** Respawn after a crash: back at the sortie start, fuel full, damage cleared. */
export function respawn(state) {
  const start = state.terrain.startFor(state.sortieId);
  state.x = start.x;
  state.y = start.y;
  state.alt = 0;
  state.heading = start.heading;
  state.speed = 0;
  state.throttle = 0;
  state.pitch = 0;
  state.bank = 0;
  state.vspeed = 0;
  state.fuel = PLANE.fuelCapacity;
  state.damage = 0;
  state.fuelWarned = false;
  state.airborne = false;
  state.phase = PHASE_FLY;
  state.crashReason = '';
  state.toast = 'Kestrel patched up — fly her again';
  state.toastTimer = 3;
}

/** Compass heading in degrees clockwise from north (0 = north). */
export function compassHeading(headingRad) {
  return ((headingRad * 180 / Math.PI + 90) % 360 + 360) % 360;
}

export { CRATER_RING };
