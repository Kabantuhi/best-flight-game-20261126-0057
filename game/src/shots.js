// Screenshot scenes behind ?shot=start|chase|cockpit|landing.
// Each one plays the real rules forward from a fresh flight, steered by a simple
// autopilot (turn toward the next ring or the runway, hold the ring's altitude,
// throttle steady), so the frame is what a short game really looks like — and the
// same seed always gives the same frame.
import { STEP } from './config.js';
import { createFlight, respawn, stepFlight } from './flight.js';
import { createTerrain, islandById } from './terrain.js';
import { SCREEN_MISSION, SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Steer toward a target point at a target altitude; returns a stick input.
 *  `maxDescent` caps how hard the nose drops (0.3 on final approach keeps the
 *  descent gentle enough for a smooth touchdown). */
function steerTo(state, tx, ty, targetAlt, throttle, maxDescent = 1) {
  const desiredHeading = Math.atan2(ty - state.y, tx - state.x);
  const headingError = angleDiff(desiredHeading, state.heading);
  const altError = targetAlt - state.alt;
  return {
    pitch: clamp(altError / 60, -maxDescent, 1),
    bank: clamp(headingError * 1.6, -1, 1),
    throttleUp: state.throttle < throttle,
    throttleDown: state.throttle > throttle + 0.05,
    flaps: false,
  };
}

function nextTarget(state) {
  const ring = state.rings.find((r) => !r.passed);
  if (ring) return { x: ring.x, y: ring.y, alt: ring.alt };
  const dest = islandById(state.sortie.dest);
  return { x: dest.runway.x, y: dest.runway.y, alt: 60 };
}

/** Fly forward for up to `seconds`, steering at the next ring, then at the runway. */
function autopilotFly(state, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const target = nextTarget(state);
    const input = steerTo(state, target.x, target.y, target.alt, 0.72);
    const events = stepFlight(state, input, STEP);
    if (state.phase !== 'fly') break;
    if (events & 2) break; // sortie complete
  }
  return state;
}

/** Line-following controller for the final approach: fly parallel to the runway
 *  with a correction toward the centreline (stable, no orbiting a point). */
function approachInput(state, runway, targetAlt, throttle, maxDescent = 1, pitchGain = 60) {
  const along = (state.x - runway.x) * Math.cos(runway.heading) + (state.y - runway.y) * Math.sin(runway.heading);
  const lateral = -(state.x - runway.x) * Math.sin(runway.heading) + (state.y - runway.y) * Math.cos(runway.heading);
  // Wind feedforward: crab into the crosswind so the ground track stays on the
  // centreline (a human pilot does this by feel; the autopilot reads the wind).
  const windLat = state.wind.x * -Math.sin(runway.heading) + state.wind.y * Math.cos(runway.heading);
  const crab = Math.asin(clamp(-windLat / Math.max(20, state.speed), -0.6, 0.6));
  const desiredHeading = runway.heading + Math.atan2(-lateral * 1.0, 300) + crab;
  const headingError = angleDiff(desiredHeading, state.heading);
  const altError = targetAlt - state.alt;
  // Ground track (what the runway sees): air velocity + wind.
  const vx = Math.cos(state.heading) * state.speed + state.wind.x;
  const vy = Math.sin(state.heading) * state.speed + state.wind.y;
  const trackAngle = Math.atan2(vy, vx);
  return {
    pitch: clamp(altError / pitchGain, -maxDescent, 1),
    bank: clamp(headingError * 1.6, -1, 1),
    throttleUp: state.throttle < throttle,
    throttleDown: state.throttle > throttle + 0.05,
    flaps: false,
    along,
    lateral,
    trackAngle,
  };
}

/** Final approach: line up on the destination runway on a shallow glidepath,
 *  flaps down, descending gently enough for a smooth touchdown.
 *  Two phases: (1) join the extended centreline at 70 m — no descent until the
 *  aircraft is tracking the centreline inbound; (2) final on the glidepath.
 *  If alignment is lost, climb and go around. */
function autopilotApproach(state, seconds) {
  const dest = islandById(state.sortie.dest);
  const runway = dest.runway;
  // First collect the rings (fast-forward the course), then approach.
  autopilotFly(state, 60);
  state.flaps = true;
  const steps = Math.round(seconds / STEP);
  let phase = 0;
  for (let i = 0; i < steps; i += 1) {
    const dist = Math.hypot(runway.x - state.x, runway.y - state.y);
    if (dist < 480 && state.alt < 70) break;
    // Phase 0: reposition — fly to a point 1,200 m out on the extended
    // centreline (the approach side). Needed when the last ring leaves the
    // plane past the runway or far off the line; the line-follower alone
    // only flies the runway direction and never turns back.
    if (phase === 0) {
      const rejoin = {
        x: runway.x - Math.cos(runway.heading) * 2000,
        y: runway.y - Math.sin(runway.heading) * 2000,
      };
      const input = steerTo(state, rejoin.x, rejoin.y, 70, 0.45);
      input.flaps = false; // already down
      const events = stepFlight(state, input, STEP);
      if (Math.hypot(rejoin.x - state.x, rejoin.y - state.y) < 350) phase = 1;
      if (state.phase !== 'fly') break;
      if (events & 2) break;
      continue;
    }
    const probe = approachInput(state, runway, 70, 0.45);
    const tracking = Math.abs(probe.lateral) < 100 && probe.along < -200 && probe.along > -1800
      && Math.abs(angleDiff(probe.trackAngle, runway.heading)) < 0.3;
    if (phase === 1 && tracking) phase = 2;
    if (phase === 2 && Math.abs(probe.lateral) > 150 && dist > 250) phase = 0; // go around
    let input;
    if (phase === 1) {
      input = probe;
    } else {
      // Glidepath: ~4.3 degrees (alt = dist * 0.075), gentle descent only.
      const threshold = { x: runway.x - Math.cos(runway.heading) * 200, y: runway.y - Math.sin(runway.heading) * 200 };
      const distThr = Math.hypot(threshold.x - state.x, threshold.y - state.y);
      const targetAlt = probe.along > -200 ? 0 : Math.max(0, distThr * 0.075);
      input = approachInput(state, runway, targetAlt, 0.34, 0.5, 15);
    }
    input.flaps = false; // already down
    const events = stepFlight(state, input, STEP);
    if (state.phase !== 'fly') break;
    if (events & 2) break;
  }
  return state;
}

/**
 * Set the flight to the named scene and return { screen, view, best } to draw.
 * Any unknown name is the title scene.
 */
export function stageShot(name, terrain) {
  if (name === 'chase') {
    const flight = createFlight(terrain, 0, 3, 0);
    flight.throttle = 0.72;
    autopilotFly(flight, 26);
    return { flight, screen: SCREEN_PLAY, view: 'chase', best: 0 };
  }
  if (name === 'cockpit') {
    const flight = createFlight(terrain, 0, 3, 0);
    flight.throttle = 0.72;
    autopilotFly(flight, 34);
    return { flight, screen: SCREEN_PLAY, view: 'cockpit', best: 0 };
  }
  if (name === 'landing') {
    const flight = createFlight(terrain, 0, 3, 0);
    flight.throttle = 0.72;
    autopilotApproach(flight, 90);
    return { flight, screen: SCREEN_PLAY, view: 'chase', best: 0 };
  }
  // Title: the Kestrel floating on the water off Kestrel Bay at dawn, chase view.
  const flight = createFlight(terrain, 0, 3, 0);
  flight.x = -980;
  flight.y = 340;
  flight.heading = 0.35;
  flight.throttle = 0;
  return { flight, screen: SCREEN_TITLE, view: 'chase', best: 0 };
}

export { respawn };
