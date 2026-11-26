// Synthesized sound — one job: every sound the game makes, no audio files.
// WebAudio only, created lazily on the first user gesture; every call is guarded so the
// game plays fine with no audio at all (headless screenshots, muted tab).
export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let windGain = null;
  let windFilter = null;
  let muted = false;
  let alarmTimer = 0;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.16;
      master.connect(ctx.destination);
      // Engine: two detuned saws through a lowpass; pitch and loudness follow throttle.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'sawtooth';
      engineOsc2.frequency.value = 55 * 1.007;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();
      // Wind: looped noise through a bandpass; loudness follows airspeed.
      const length = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 600;
      windFilter.Q.value = 0.6;
      windGain = ctx.createGain();
      windGain.gain.value = 0;
      noise.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      noise.start();
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  function tone(freq, seconds, type, volume, when = 0) {
    if (!ensure() || muted) return;
    try {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      const t = ctx.currentTime + when;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(volume, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t);
      osc.stop(t + seconds + 0.05);
    } catch {
      // Sound is garnish; never let it break the game.
    }
  }

  return {
    /** Call on any user gesture; also starts the engine loop. */
    unlock() {
      if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },
    /** Per-frame engine/wind follow: throttle 0..1, speed m/s, airborne bool. */
    update(throttle, speed, airborne) {
      if (!ensure() || muted) return;
      try {
        const t = ctx.currentTime;
        const target = airborne ? 0.05 + throttle * 0.11 : 0.02 + throttle * 0.05;
        engineGain.gain.setTargetAtTime(target, t, 0.1);
        engineOsc.frequency.setTargetAtTime(52 + throttle * 96 + speed * 0.25, t, 0.1);
        engineOsc2.frequency.setTargetAtTime((52 + throttle * 96 + speed * 0.25) * 1.007, t, 0.1);
        windGain.gain.setTargetAtTime(airborne ? Math.min(0.12, speed * 0.0011) : 0, t, 0.15);
        windFilter.frequency.setTargetAtTime(400 + speed * 9, t, 0.2);
      } catch {
        // Ignore audio errors entirely.
      }
    },
    ring(combo) {
      tone(880 + combo * 110, 0.18, 'sine', 0.5);
      tone(1318 + combo * 110, 0.22, 'sine', 0.35, 0.07);
    },
    thud(hard) {
      tone(hard ? 55 : 75, 0.25, 'sine', hard ? 0.8 : 0.5);
      tone(140, 0.12, 'triangle', 0.3);
    },
    alarm() {
      const now = (typeof performance !== 'undefined' ? performance.now() : 0);
      if (now - alarmTimer < 900) return;
      alarmTimer = now;
      tone(1046, 0.09, 'square', 0.22);
      tone(1046, 0.09, 'square', 0.22, 0.14);
    },
    stall() {
      tone(220, 0.3, 'sawtooth', 0.18);
    },
    jingle() {
      [523, 659, 784, 1046].forEach((freq, i) => tone(freq, 0.25, 'triangle', 0.4, i * 0.11));
    },
    crash() {
      tone(90, 0.6, 'sawtooth', 0.6);
      tone(45, 0.8, 'sine', 0.7, 0.05);
    },
    setMuted(value) {
      muted = value;
      if (master) master.gain.value = muted ? 0 : 0.16;
    },
    get muted() {
      return muted;
    },
  };
}
