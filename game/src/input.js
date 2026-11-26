// Keyboard + mouse input — one job: turn keys and clicks into actions.
// Actions are a bitmask consumed once per frame (takeActions); held keys are read live.
import { KEYS } from './config.js';

export const ACTION_NONE = 0;
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_VIEW = 4;
export const ACTION_FLAPS = 8;
export const ACTION_MUTE = 16;
export const ACTION_RESTART = 32;

const ACTION_KEY = new Map([
  ...KEYS.confirm.map((code) => [code, ACTION_CONFIRM]),
  ...KEYS.pause.map((code) => [code, ACTION_PAUSE]),
  ...KEYS.view.map((code) => [code, ACTION_VIEW]),
  ...KEYS.flaps.map((code) => [code, ACTION_FLAPS]),
  ...KEYS.mute.map((code) => [code, ACTION_MUTE]),
  ...KEYS.restart.map((code) => [code, ACTION_RESTART]),
]);

export function createInput(canvas) {
  const held = new Set();
  let queued = ACTION_NONE;

  function onKeyDown(event) {
    if (event.repeat) return;
    held.add(event.code);
    const action = ACTION_KEY.get(event.code);
    if (action !== undefined) {
      queued |= action;
      event.preventDefault();
    }
    if (KEYS.pitchUp.includes(event.code) || KEYS.pitchDown.includes(event.code)
      || KEYS.bankLeft.includes(event.code) || KEYS.bankRight.includes(event.code)
      || KEYS.throttleUp.includes(event.code) || KEYS.throttleDown.includes(event.code)) {
      event.preventDefault();
    }
  }

  function onKeyUp(event) {
    held.delete(event.code);
  }

  function onBlur() {
    held.clear();
  }

  function onMouseDown(event) {
    queued |= ACTION_CONFIRM;
    event.preventDefault();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('mousedown', onMouseDown);

  function axis(neg, pos) {
    const n = neg.some((code) => held.has(code)) ? 1 : 0;
    const p = pos.some((code) => held.has(code)) ? 1 : 0;
    return p - n;
  }

  return {
    /** Live stick: pitch -1..1 (up is nose up), bank -1..1, throttle held. */
    stick() {
      return {
        pitch: axis(KEYS.pitchDown, KEYS.pitchUp),
        bank: axis(KEYS.bankLeft, KEYS.bankRight),
        throttleUp: KEYS.throttleUp.some((code) => held.has(code)),
        throttleDown: KEYS.throttleDown.some((code) => held.has(code)),
        flaps: false, // flaps is an edge action, delivered via takeActions
      };
    },
    /** One-shot actions since the last call; flaps is delivered here, not in stick(). */
    takeActions() {
      const actions = queued;
      queued = ACTION_NONE;
      return actions;
    },
    /** True while the named edge action was queued (used by main for flaps). */
    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      canvas.removeEventListener('mousedown', onMouseDown);
    },
  };
}
