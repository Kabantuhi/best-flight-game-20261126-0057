// Boot and the one loop: input is read every frame, the flight advances in fixed 1/60 s
// steps, and the renderer paints what is there. Screens: title, play, paused,
// mission-complete, game over, win.
//
// ?seed=N fixes the world. ?shot=start|chase|cockpit|landing (with &seed=N) stages that
// scene instead of running the loop, paints it twice and sets window.__shotReady.
import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createTerrain } from './terrain.js';
import {
  EVENT_CRASH,
  EVENT_FUEL,
  EVENT_LAND,
  EVENT_OVER,
  EVENT_RING,
  EVENT_SORTIE,
  EVENT_STALL,
  EVENT_WIN,
  PHASE_FLY,
  PHASE_LANDED,
  createFlight,
  respawn,
  stepFlight,
} from './flight.js';
import {
  ACTION_CONFIRM,
  ACTION_FLAPS,
  ACTION_MUTE,
  ACTION_PAUSE,
  ACTION_RESTART,
  ACTION_VIEW,
  createInput,
} from './input.js';
import { createAudio } from './audio.js';
import {
  SCREEN_MISSION,
  SCREEN_OVER,
  SCREEN_PAUSED,
  SCREEN_PLAY,
  SCREEN_TITLE,
  SCREEN_WIN,
  createRenderer,
} from './render.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const terrain = createTerrain(seed);
const renderer = createRenderer(canvas);
const audio = createAudio();
const input = createInput(canvas);

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off: the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, terrain);
  let painted = 0;
  function paint() {
    renderer.draw({ flight: scene.flight, screen: scene.screen, best: scene.best, view: scene.view, summary: null, now: performance.now() });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  let screen = SCREEN_TITLE;
  let best = readBest();
  let view = 'chase';
  let flight = createFlight(terrain, 0, 3, 0);
  let accumulator = 0;
  let last = performance.now();
  let flapsEdge = false; // set by handleActions, consumed once by the next step()

  function announce(message) {
    status.textContent = message;
  }

  function startRun() {
    flight = createFlight(terrain, 0, 3, 0);
    screen = SCREEN_PLAY;
    announce('Flying. Sortie 1: First Light.');
  }

  function nextSortie() {
    const score = flight.score;
    const airframes = flight.airframes;
    flight = createFlight(terrain, flight.sortieId + 1, airframes, score);
    screen = SCREEN_PLAY;
    announce(`Sortie ${flight.sortieId + 1}: ${flight.sortie.name}.`);
  }

  function endRun() {
    screen = SCREEN_OVER;
    if (flight.score > best) {
      best = flight.score;
      saveBest(best);
    }
    announce(`Game over. Score ${flight.score}. Best ${best}.`);
  }

  function winRun() {
    screen = SCREEN_WIN;
    if (flight.score > best) {
      best = flight.score;
      saveBest(best);
    }
    announce(`All deliveries made. Score ${flight.score}. Best ${best}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_FLAPS) flapsEdge = true;
    if (actions & ACTION_MUTE) {
      audio.setMuted(!audio.muted);
      announce(audio.muted ? 'Muted.' : 'Sound on.');
    }
    if (actions & ACTION_VIEW && (screen === SCREEN_PLAY || screen === SCREEN_TITLE)) {
      view = view === 'chase' ? 'cockpit' : 'chase';
      announce(view === 'chase' ? 'Chase view.' : 'Cockpit view.');
    }
    if (actions & ACTION_RESTART && (screen === SCREEN_PLAY || screen === SCREEN_PAUSED)) {
      const score = flight.score;
      flight = createFlight(terrain, flight.sortieId, flight.airframes, score);
      screen = SCREEN_PLAY;
      announce('Sortie restarted.');
      return;
    }
    if (actions & ACTION_CONFIRM) {
      audio.unlock();
      if (screen === SCREEN_TITLE || screen === SCREEN_OVER) startRun();
      else if (screen === SCREEN_MISSION) nextSortie();
      else if (screen === SCREEN_WIN) startRun();
      else if (screen === SCREEN_PAUSED) screen = SCREEN_PLAY;
    }
    if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_PLAY) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    }
  }

  function step() {
    if (screen !== SCREEN_PLAY) return;
    const stick = input.stick();
    const flapsPressed = flapsEdge;
    flapsEdge = false;
    const events = stepFlight(
      flight,
      { pitch: stick.pitch, bank: stick.bank, throttleUp: stick.throttleUp, throttleDown: stick.throttleDown, flaps: flapsPressed },
      STEP,
    );
    if (events & EVENT_RING) {
      audio.ring(flight.combo);
      announce(flight.toast);
    }
    if (events & EVENT_FUEL) audio.alarm();
    if (events & EVENT_STALL) audio.stall();
    if (events & EVENT_LAND) {
      audio.thud(flight.damage > 0);
      announce(flight.toast);
    }
    if (events & EVENT_CRASH) {
      audio.crash();
      announce(`${flight.crashReason}. ${flight.airframes} airframes left.`);
      if (events & EVENT_OVER) endRun();
      else {
        // Brief wreck pause, then respawn at the sortie start.
        setTimeout(() => {
          if (screen === SCREEN_PLAY) respawn(flight);
        }, 1400);
      }
    }
    if (events & EVENT_SORTIE) {
      audio.jingle();
      if (events & EVENT_WIN) winRun();
      else screen = SCREEN_MISSION;
    }
  }

  function taxiStep() {
    // Parked on water or a strip: throttle spools the engine, speed builds on the water.
    const stick = input.stick();
    if (stick.throttleUp) flight.throttle = Math.min(1, flight.throttle + 0.55 * STEP);
    if (stick.throttleDown) flight.throttle = Math.max(0, flight.throttle - 0.55 * STEP);
    const target = 12 + flight.throttle * 80;
    flight.speed += (target - flight.speed) * 0.45 * STEP;
    flight.x += Math.cos(flight.heading) * flight.speed * STEP;
    flight.y += Math.sin(flight.heading) * flight.speed * STEP;
    if (flight.throttle > 0.5 && flight.speed > 30) {
      flight.phase = PHASE_FLY;
      flight.alt = 2;
      flight.vspeed = 4;
      flight.toast = 'Airborne again';
      flight.toastTimer = 2;
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_PLAY) {
      if (flight.phase === PHASE_LANDED) {
        taxiStep();
      } else if (flight.phase === PHASE_FLY) {
        while (accumulator >= STEP) {
          step();
          accumulator -= STEP;
          if (flight.phase !== PHASE_FLY) break;
        }
      } else {
        accumulator = 0; // crashed: wait for the respawn timer
      }
      audio.update(flight.throttle, flight.speed, flight.phase === PHASE_FLY && flight.alt > 2);
    } else if (screen === SCREEN_TITLE) {
      accumulator = 0;
    }
    renderer.draw({ flight, screen, best, view, summary: null, now });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Emberwind Courier. Press Enter or click to fly.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
