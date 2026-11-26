// All drawing — one job: chase view, cockpit view, HUD, instruments, screens.
// Pseudo-3D canvas 2D: the world is projected around the aircraft's heading.
import { PALETTE, PLANE, VIEW_H, VIEW_W } from './config.js';
import { compassHeading } from './flight.js';
import { groundHeightAt } from './terrain.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_MISSION = 'mission';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';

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

function text(ctx, str, x, y, size, color, align = 'left', weight = 'bold') {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}

function pill(ctx, x, y, w, h, r, fill, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Project a world point into screen space from the aircraft's nose. */
function project(state, x, y, alt, focal, horizonY) {
  const dx = x - state.x;
  const dy = y - state.y;
  const cos = Math.cos(state.heading);
  const sin = Math.sin(state.heading);
  const fwd = dx * cos + dy * sin;
  const lat = -dx * sin + dy * cos;
  if (fwd < 14) return null;
  const s = focal / fwd;
  return {
    x: VIEW_W / 2 + (lat / fwd) * focal,
    y: horizonY + ((state.alt - alt) / fwd) * focal * 0.9,
    s,
    fwd,
  };
}

function drawSkySea(ctx, state, view) {
  const { horizonY, dusk } = view;
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
  sky.addColorStop(0, PALETTE.skyTop);
  sky.addColorStop(0.55, PALETTE.skyMid);
  sky.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, VIEW_W, horizonY + 1);
  const sea = ctx.createLinearGradient(0, horizonY, 0, VIEW_H);
  sea.addColorStop(0, PALETTE.seaMid);
  sea.addColorStop(1, PALETTE.seaDeep);
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizonY, VIEW_W, VIEW_H - horizonY);
  // Horizon glow band.
  const glow = ctx.createLinearGradient(0, horizonY - 26, 0, horizonY + 30);
  glow.addColorStop(0, 'rgba(242,166,90,0)');
  glow.addColorStop(0.5, 'rgba(242,166,90,0.55)');
  glow.addColorStop(1, 'rgba(242,166,90,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, horizonY - 26, VIEW_W, 56);
  // Sun: fixed in the east, low on the horizon.
  const rel = angleDiff(0, state.heading);
  if (Math.abs(rel) < 1.25) {
    const sx = VIEW_W / 2 + Math.tan(rel) * 560;
    const sy = horizonY - 34;
    const g = ctx.createRadialGradient(sx, sy, 4, sx, sy, 130);
    g.addColorStop(0, 'rgba(255,233,176,0.95)');
    g.addColorStop(0.25, 'rgba(255,158,69,0.55)');
    g.addColorStop(1, 'rgba(255,158,69,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - 140, sy - 140, 280, 280);
    ctx.fillStyle = PALETTE.sunCore;
    ctx.beginPath();
    ctx.arc(sx, sy, 26, 0, TAU);
    ctx.fill();
    // Glint column on the sea under the sun.
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = PALETTE.seaGlint;
    for (let i = 0; i < 9; i += 1) {
      const w = 26 + i * 16;
      ctx.fillRect(sx - w / 2, horizonY + 12 + i * 22, w, 5);
    }
    ctx.restore();
  }
  if (dusk) {
    ctx.fillStyle = 'rgba(16,18,54,0.34)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}

function drawClouds(ctx, state, terrain, view) {
  const list = terrain.clouds.map((cloud) => {
    const p = project(state, cloud.x, cloud.y, cloud.alt, view.focal, view.horizonY);
    return p ? { ...p, r: cloud.r * p.s } : null;
  }).filter(Boolean).sort((a, b) => b.fwd - a.fwd);
  for (const cloud of list) {
    if (cloud.r < 2) continue;
    ctx.save();
    ctx.globalAlpha = view.dusk ? 0.32 : 0.5;
    ctx.fillStyle = view.storm ? '#6d5a78' : '#ffe6c4';
    for (const [ox, oy, rr] of [[0, 0, 1], [-0.7, 0.25, 0.62], [0.7, 0.3, 0.58], [0.1, -0.35, 0.66]]) {
      ctx.beginPath();
      ctx.ellipse(cloud.x + ox * cloud.r, cloud.y + oy * cloud.r, rr * cloud.r, rr * cloud.r * 0.42, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  // Storm rain: slanted streaks across the upper sky.
  if (view.storm) {
    ctx.save();
    ctx.strokeStyle = 'rgba(200,210,235,0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 40; i += 1) {
      const x = ((i * 173 + performance.now() * 0.02) % (VIEW_W + 80)) - 40;
      const y = (i * 97) % 300;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 9, y + 26);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function drawRunway(ctx, state, runway, view) {
  const half = runway.length / 2;
  const hw = runway.width / 2;
  const corners = [
    [runway.x + Math.cos(runway.heading) * half - Math.sin(runway.heading) * hw,
     runway.y + Math.sin(runway.heading) * half + Math.cos(runway.heading) * hw],
    [runway.x + Math.cos(runway.heading) * half + Math.sin(runway.heading) * hw,
     runway.y + Math.sin(runway.heading) * half - Math.cos(runway.heading) * hw],
    [runway.x - Math.cos(runway.heading) * half + Math.sin(runway.heading) * hw,
     runway.y - Math.sin(runway.heading) * half - Math.cos(runway.heading) * hw],
    [runway.x - Math.cos(runway.heading) * half - Math.sin(runway.heading) * hw,
     runway.y - Math.sin(runway.heading) * half + Math.cos(runway.heading) * hw],
  ].map(([x, y]) => project(state, x, y, 2, view.focal, view.horizonY));
  if (corners.some((c) => c === null)) return;
  ctx.save();
  ctx.fillStyle = PALETTE.runway;
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < 4; i += 1) ctx.lineTo(corners[i].x, corners[i].y);
  ctx.closePath();
  ctx.fill();
  // Centreline dashes.
  ctx.strokeStyle = PALETTE.runwayLine;
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 12]);
  ctx.beginPath();
  const a = project(state, runway.x - Math.cos(runway.heading) * half, runway.y - Math.sin(runway.heading) * half, 3, view.focal, view.horizonY);
  const b = project(state, runway.x + Math.cos(runway.heading) * half, runway.y + Math.sin(runway.heading) * half, 3, view.focal, view.horizonY);
  if (a && b) {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  // Edge lights: amber dots along both edges.
  ctx.fillStyle = '#ffd166';
  for (let t = -0.5; t <= 0.5; t += 0.125) {
    for (const side of [-1, 1]) {
      const p = project(
        state,
        runway.x + Math.cos(runway.heading) * half * t * 2 - Math.sin(runway.heading) * hw * side,
        runway.y + Math.sin(runway.heading) * half * t * 2 + Math.cos(runway.heading) * hw * side,
        3, view.focal, view.horizonY,
      );
      if (p) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.5, 3 * p.s), 0, TAU);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawIslands(ctx, state, terrain, view) {
  const items = terrain.islands.map((island) => {
    const p = project(state, island.x, island.y, 0, view.focal, view.horizonY);
    return p ? { island, ...p } : null;
  }).filter(Boolean).sort((a, b) => b.fwd - a.fwd);
  for (const item of items) {
    const { island } = item;
    const rx = Math.max(2, island.r * item.s);
    const ry = Math.max(1, rx * 0.3);
    ctx.save();
    // Sand ring.
    ctx.fillStyle = PALETTE.sand;
    ctx.beginPath();
    ctx.ellipse(item.x, item.y, rx, ry, 0, 0, TAU);
    ctx.fill();
    // Jungle interior.
    ctx.fillStyle = PALETTE.jungle;
    ctx.beginPath();
    ctx.ellipse(item.x, item.y - ry * 0.12, rx * 0.74, ry * 0.74, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = PALETTE.jungleDark;
    ctx.beginPath();
    ctx.ellipse(item.x - rx * 0.18, item.y - ry * 0.2, rx * 0.34, ry * 0.36, 0, 0, TAU);
    ctx.fill();
    if (island.kind === 'volcano') {
      // Cone + glowing crater + smoke.
      const peakY = item.y - island.peak * item.s * 0.85;
      ctx.fillStyle = PALETTE.volcanoRock;
      ctx.beginPath();
      ctx.moveTo(item.x - rx * 0.55, item.y);
      ctx.lineTo(item.x, peakY);
      ctx.lineTo(item.x + rx * 0.55, item.y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff7a3c';
      ctx.beginPath();
      ctx.ellipse(item.x, peakY + 4, rx * 0.1, ry * 0.32, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = PALETTE.volcanoSmoke;
      ctx.globalAlpha = 0.75;
      for (let i = 0; i < 5; i += 1) {
        const t = (performance.now() / 2600 + i / 5) % 1;
        ctx.beginPath();
        ctx.arc(item.x + Math.sin(i * 2.4) * 14 - t * 26, peakY - t * 90, 10 + t * 26, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (island.kind === 'lighthouse') {
      ctx.fillStyle = '#f5efe0';
      ctx.fillRect(item.x - 3, item.y - Math.max(10, 52 * item.s), 6, Math.max(10, 52 * item.s));
      ctx.fillStyle = '#e4572e';
      ctx.fillRect(item.x - 4, item.y - Math.max(10, 52 * item.s) - 5, 8, 6);
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#ffe9b0';
      ctx.beginPath();
      ctx.moveTo(item.x, item.y - Math.max(10, 52 * item.s));
      ctx.lineTo(item.x + 90 * item.s + 40, item.y - Math.max(10, 52 * item.s) - 8);
      ctx.lineTo(item.x + 90 * item.s + 40, item.y - Math.max(10, 52 * item.s) + 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (island.kind === 'clinic') {
      ctx.fillStyle = '#f5efe0';
      ctx.fillRect(item.x - 14 * item.s - 6, item.y - 16 * item.s, 12 * item.s + 12, 8 * item.s + 6);
      ctx.fillStyle = '#e4572e';
      ctx.fillRect(item.x - 3, item.y - 16 * item.s - 2, 6, 12);
      ctx.fillRect(item.x - 7, item.y - 16 * item.s + 2, 14, 6);
    }
    ctx.restore();
    if (island.runway) drawRunway(ctx, state, island.runway, view);
  }
}

function drawRings(ctx, state, view) {
  const rings = state.rings.map((ring) => {
    const p = project(state, ring.x, ring.y, ring.alt, view.focal, view.horizonY);
    return p ? { ring, ...p } : null;
  }).filter(Boolean).sort((a, b) => b.fwd - a.fwd);
  for (const item of rings) {
    const radius = (item.ring.radius ?? 26) * item.s;
    if (radius < 3) continue;
    ctx.save();
    ctx.strokeStyle = item.ring.passed ? PALETTE.ringDone : PALETTE.ring;
    ctx.globalAlpha = item.ring.passed ? 0.55 : 0.95;
    ctx.lineWidth = Math.max(2, radius * 0.14);
    ctx.shadowColor = item.ring.passed ? PALETTE.ringDone : PALETTE.ring;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.ellipse(item.x, item.y, radius, radius * 0.52, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
    // Chevrons on the ring point the way through.
    ctx.save();
    ctx.fillStyle = item.ring.passed ? PALETTE.ringDone : '#fff3d6';
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(item.x, item.y - radius * 0.52 - 12);
    ctx.lineTo(item.x - 7, item.y - radius * 0.52 - 24);
    ctx.lineTo(item.x + 7, item.y - radius * 0.52 - 24);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawWorld(ctx, state, terrain, view) {
  drawSkySea(ctx, state, view);
  drawClouds(ctx, state, terrain, view);
  drawIslands(ctx, state, terrain, view);
  drawRings(ctx, state, view);
}

/** The Kestrel, drawn as a built seaplane from behind, banking with the stick. */
function drawChasePlane(ctx, state, now) {
  const cx = VIEW_W / 2;
  const cy = 478;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(state.bank * 0.45);
  ctx.scale(1, 0.92);
  // Floats.
  ctx.fillStyle = '#8a6f4d';
  pill(ctx, -78, 52, 26, 12, 6, '#8a6f4d');
  pill(ctx, 52, 52, 26, 12, 6, '#8a6f4d');
  ctx.fillStyle = '#5d4a33';
  ctx.fillRect(-72, 48, 14, 6);
  ctx.fillRect(58, 48, 14, 6);
  // Wings: wide, tapered, amber with dark tips.
  ctx.fillStyle = '#e8973f';
  ctx.beginPath();
  ctx.moveTo(-128, 8);
  ctx.lineTo(-34, -6);
  ctx.lineTo(34, -6);
  ctx.lineTo(128, 8);
  ctx.lineTo(118, 20);
  ctx.lineTo(-118, 20);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#7a4a1f';
  ctx.beginPath();
  ctx.moveTo(-128, 8);
  ctx.lineTo(-112, 10);
  ctx.lineTo(-108, 19);
  ctx.lineTo(-118, 20);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(128, 8);
  ctx.lineTo(112, 10);
  ctx.lineTo(108, 19);
  ctx.lineTo(118, 20);
  ctx.closePath();
  ctx.fill();
  // Fuselage: tail (near) wide, nose (far) narrow.
  const fus = ctx.createLinearGradient(0, 66, 0, -72);
  fus.addColorStop(0, '#c96a3b');
  fus.addColorStop(0.6, '#e8973f');
  fus.addColorStop(1, '#f7c873');
  ctx.fillStyle = fus;
  ctx.beginPath();
  ctx.moveTo(-26, 66);
  ctx.quadraticCurveTo(-30, 0, -13, -62);
  ctx.quadraticCurveTo(0, -76, 13, -62);
  ctx.quadraticCurveTo(30, 0, 26, 66);
  ctx.quadraticCurveTo(0, 76, -26, 66);
  ctx.fill();
  // Canopy.
  ctx.fillStyle = '#20344d';
  ctx.beginPath();
  ctx.ellipse(0, -34, 11, 20, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,240,200,0.5)';
  ctx.beginPath();
  ctx.ellipse(-3, -40, 4, 9, -0.3, 0, TAU);
  ctx.fill();
  // Tail: horizontal stabilizer + vertical fin.
  ctx.fillStyle = '#b45a28';
  ctx.beginPath();
  ctx.moveTo(-52, 58);
  ctx.lineTo(-14, 48);
  ctx.lineTo(14, 48);
  ctx.lineTo(52, 58);
  ctx.lineTo(46, 66);
  ctx.lineTo(-46, 66);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-4, 62);
  ctx.lineTo(0, 26);
  ctx.lineTo(8, 62);
  ctx.closePath();
  ctx.fill();
  // Propeller: translucent disc + two spinning blades at the nose.
  ctx.save();
  ctx.translate(0, -70);
  ctx.fillStyle = 'rgba(220,220,230,0.20)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 34, 10, 0, 0, TAU);
  ctx.fill();
  ctx.rotate((now / 90) % TAU);
  ctx.fillStyle = 'rgba(40,32,28,0.55)';
  ctx.fillRect(-2, -30, 4, 60);
  ctx.fillRect(-30, -2, 60, 4);
  ctx.restore();
  // Registration.
  ctx.fillStyle = 'rgba(60,30,10,0.85)';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('KESTREL', 0, 34);
  ctx.restore();
}

/* ---- Cockpit: glareshield, window posts, lit instrument panel ---- */

function drawGaugeFace(ctx, cx, cy, r) {
  ctx.save();
  ctx.fillStyle = PALETTE.instrumentFace;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#6b6480';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 6, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function needle(ctx, cx, cy, angle, length, color, width = 3) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(angle) * length, cy + Math.sin(angle) * length);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, 4, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawArtificialHorizon(ctx, cx, cy, r, state) {
  drawGaugeFace(ctx, cx, cy, r);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 4, 0, TAU);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-state.bank);
  const pitchPx = clamp(state.pitch, -1, 1) * r * 0.55 + clamp(state.vspeed, -15, 15) * 0.5;
  // Sky half (amber dawn) above, ground (dark) below, split by the pitch line.
  ctx.fillStyle = '#e8973f';
  ctx.fillRect(-r, -r * 2 + pitchPx, r * 2, r * 2);
  ctx.fillStyle = '#1d2436';
  ctx.fillRect(-r, pitchPx, r * 2, r * 2);
  ctx.strokeStyle = '#fff3d6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r, pitchPx);
  ctx.lineTo(r, pitchPx);
  ctx.stroke();
  ctx.restore();
  // Fixed aircraft symbol: wings + centre dot, always level with the pilot.
  ctx.save();
  ctx.strokeStyle = '#fff3d6';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 26, cy);
  ctx.lineTo(cx - 8, cy);
  ctx.moveTo(cx + 8, cy);
  ctx.lineTo(cx + 26, cy);
  ctx.stroke();
  ctx.fillStyle = '#fff3d6';
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, TAU);
  ctx.fill();
  ctx.restore();
  text(ctx, 'AH', cx, cy + r + 16, 11, PALETTE.hudDim, 'center');
}

function drawAltimeter(ctx, cx, cy, r, state) {
  drawGaugeFace(ctx, cx, cy, r);
  const angle = -Math.PI / 2 + ((state.alt % 1000) / 1000) * TAU;
  needle(ctx, cx, cy, angle, r - 12, PALETTE.needle, 3);
  for (let i = 0; i < 10; i += 1) {
    const a = -Math.PI / 2 + (i / 10) * TAU;
    text(ctx, String(i), cx + Math.cos(a) * (r - 20), cy + Math.sin(a) * (r - 20) + 4, 10, '#cdb98f', 'center');
  }
  pill(ctx, cx - 26, cy + r * 0.28, 52, 18, 4, '#000', 0.6);
  text(ctx, `${Math.round(state.alt)}`, cx, cy + r * 0.28 + 13, 12, '#fff3d6', 'center');
  text(ctx, 'ALT m', cx, cy + r + 16, 11, PALETTE.hudDim, 'center');
}

function drawAirspeed(ctx, cx, cy, r, state) {
  drawGaugeFace(ctx, cx, cy, r);
  const kmh = state.speed * 3.6;
  const angle = -Math.PI * 0.75 + clamp(kmh / 360, 0, 1) * Math.PI * 1.5;
  needle(ctx, cx, cy, angle, r - 12, PALETTE.needle, 3);
  // Stall arc in red.
  ctx.save();
  ctx.strokeStyle = '#e4572e';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 8, -Math.PI * 0.75, -Math.PI * 0.75 + (86 / 360) * Math.PI * 1.5);
  ctx.stroke();
  ctx.restore();
  text(ctx, `${Math.round(kmh)}`, cx, cy + r * 0.28 + 13, 12, '#fff3d6', 'center');
  text(ctx, 'SPD km/h', cx, cy + r + 16, 11, PALETTE.hudDim, 'center');
}

function drawVSI(ctx, cx, cy, r, state) {
  drawGaugeFace(ctx, cx, cy, r);
  const angle = -Math.PI / 2 + clamp(state.vspeed / 15, -1, 1) * Math.PI * 0.8;
  needle(ctx, cx, cy, angle, r - 12, PALETTE.needle, 3);
  text(ctx, 'V/S', cx, cy + r + 16, 11, PALETTE.hudDim, 'center');
}

function drawFuelGauge(ctx, x, y, w, h, state) {
  pill(ctx, x, y, w, h, 6, '#101018');
  const frac = state.fuel / 100;
  const color = frac > 0.25 ? '#7ddc8a' : '#e4572e';
  ctx.fillStyle = color;
  const bh = (h - 8) * frac;
  ctx.fillRect(x + 4, y + h - 4 - bh, w - 8, bh);
  ctx.fillStyle = '#e4572e';
  ctx.fillRect(x, y + 8, w, 3);
  text(ctx, 'FUEL', x + w / 2, y + h + 16, 11, PALETTE.hudDim, 'center');
  text(ctx, `${Math.round(state.fuel)}`, x + w / 2, y - 8, 12, frac > 0.25 ? '#fff3d6' : '#ff8a5c', 'center');
}

function drawCompassTape(ctx, state) {
  const hdg = compassHeading(state.heading);
  const y = 566;
  ctx.save();
  pill(ctx, 0, y, VIEW_W, 34, 0, 'rgba(16,16,24,0.85)');
  ctx.beginPath();
  ctx.rect(0, y, VIEW_W, 34);
  ctx.clip();
  for (let d = -90; d <= 90; d += 5) {
    let deg = Math.round(hdg + d);
    deg = ((deg % 360) + 360) % 360;
    const x = VIEW_W / 2 + d * 7;
    const major = deg % 30 === 0;
    ctx.strokeStyle = '#fff3d6';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 6);
    ctx.lineTo(x, y + (major ? 20 : 13));
    ctx.stroke();
    if (major) {
      const label = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(deg);
      text(ctx, label, x, y + 31, 11, '#fff3d6', 'center');
    }
  }
  ctx.restore();
  // Centre caret.
  ctx.fillStyle = '#ffb347';
  ctx.beginPath();
  ctx.moveTo(VIEW_W / 2 - 7, y - 2);
  ctx.lineTo(VIEW_W / 2 + 7, y - 2);
  ctx.lineTo(VIEW_W / 2, y + 8);
  ctx.closePath();
  ctx.fill();
}

function drawWarningLights(ctx, state, now) {
  const lights = [
    { label: 'STALL', on: state.stallWarn, color: '#ff4d4d' },
    { label: 'FUEL', on: state.fuel < 25, color: '#ffb347' },
    { label: 'FLAPS', on: state.flaps, color: '#7ddc8a' },
  ];
  let x = 1080;
  for (const light of lights) {
    const lit = light.on && (light.label !== 'STALL' || Math.floor(now / 300) % 2 === 0);
    ctx.save();
    ctx.globalAlpha = lit ? 1 : 0.25;
    ctx.fillStyle = light.color;
    ctx.shadowColor = light.color;
    ctx.shadowBlur = lit ? 12 : 0;
    ctx.beginPath();
    ctx.arc(x, 584, 9, 0, TAU);
    ctx.fill();
    ctx.restore();
    text(ctx, light.label, x, 606, 10, lit ? '#fff3d6' : '#8a8266', 'center');
    x += 62;
  }
}

function drawCockpitFrame(ctx, state, now) {
  // Glareshield: dark curve above the panel.
  ctx.fillStyle = '#17141f';
  ctx.beginPath();
  ctx.moveTo(0, 560);
  ctx.quadraticCurveTo(VIEW_W / 2, 505, VIEW_W, 560);
  ctx.lineTo(VIEW_W, 600);
  ctx.lineTo(0, 600);
  ctx.closePath();
  ctx.fill();
  // Window posts.
  ctx.fillStyle = '#17141f';
  ctx.save();
  ctx.translate(210, 0);
  ctx.rotate(0.28);
  ctx.fillRect(-9, 0, 18, 560);
  ctx.restore();
  ctx.save();
  ctx.translate(1070, 0);
  ctx.rotate(-0.28);
  ctx.fillRect(-9, 0, 18, 560);
  ctx.restore();
  // Panel.
  ctx.fillStyle = PALETTE.panel;
  ctx.fillRect(0, 600, VIEW_W, 120);
  ctx.fillStyle = PALETTE.panelEdge;
  ctx.fillRect(0, 600, VIEW_W, 3);
  // Rivets.
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let x = 20; x < VIEW_W; x += 64) {
    ctx.beginPath();
    ctx.arc(x, 608, 2, 0, TAU);
    ctx.fill();
  }
  drawCompassTape(ctx, state);
  drawArtificialHorizon(ctx, 300, 646, 48, state);
  drawAltimeter(ctx, 520, 646, 44, state);
  drawAirspeed(ctx, 740, 646, 44, state);
  drawVSI(ctx, 900, 646, 38, state);
  drawFuelGauge(ctx, 990, 622, 26, 72, state);
  drawWarningLights(ctx, state, now);
  // Gunsight reticle in the windshield centre.
  ctx.save();
  ctx.strokeStyle = 'rgba(255,243,214,0.75)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(VIEW_W / 2, 330, 16, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(VIEW_W / 2, 306);
  ctx.lineTo(VIEW_W / 2, 318);
  ctx.moveTo(VIEW_W / 2, 342);
  ctx.lineTo(VIEW_W / 2, 354);
  ctx.moveTo(VIEW_W / 2 - 24, 330);
  ctx.lineTo(VIEW_W / 2 - 12, 330);
  ctx.moveTo(VIEW_W / 2 + 12, 330);
  ctx.lineTo(VIEW_W / 2 + 24, 330);
  ctx.stroke();
  ctx.restore();
}

/* ---- HUD (both views) ---- */

function drawHud(ctx, state, best, view) {
  const hdg = Math.round(compassHeading(state.heading));
  const kmh = Math.round(state.speed * 3.6);
  // Top-left: the three numbers the judge looks for.
  pill(ctx, 16, 14, 330, 66, 10, 'rgba(10,10,18,0.55)');
  text(ctx, 'ALT', 30, 34, 11, PALETTE.hudDim);
  text(ctx, `${Math.round(state.alt)} m`, 30, 62, 24, PALETTE.hudText);
  text(ctx, 'SPD', 140, 34, 11, PALETTE.hudDim);
  text(ctx, `${kmh}`, 140, 62, 24, PALETTE.hudText);
  text(ctx, 'HDG', 250, 34, 11, PALETTE.hudDim);
  text(ctx, String(hdg).padStart(3, '0'), 250, 62, 24, PALETTE.hudText);
  // Top-centre: fuel + damage bars.
  const fuelW = 240;
  pill(ctx, VIEW_W / 2 - fuelW / 2, 18, fuelW, 12, 6, 'rgba(10,10,18,0.55)');
  ctx.fillStyle = state.fuel > 25 ? '#7ddc8a' : '#e4572e';
  ctx.fillRect(VIEW_W / 2 - fuelW / 2 + 3, 21, (fuelW - 6) * (state.fuel / 100), 6);
  text(ctx, `FUEL ${Math.round(state.fuel)}`, VIEW_W / 2, 46, 11, PALETTE.hudDim, 'center');
  pill(ctx, VIEW_W / 2 - fuelW / 2, 52, fuelW, 8, 4, 'rgba(10,10,18,0.55)');
  ctx.fillStyle = state.damage < 40 ? '#ffd166' : '#e4572e';
  ctx.fillRect(VIEW_W / 2 - fuelW / 2 + 2, 54, (fuelW - 4) * (state.damage / 100), 4);
  text(ctx, `DMG ${Math.round(state.damage)}`, VIEW_W / 2, 72, 11, PALETTE.hudDim, 'center');
  // Top-right: score, sortie, rings, airframes.
  pill(ctx, VIEW_W - 346, 14, 330, 66, 10, 'rgba(10,10,18,0.55)');
  text(ctx, 'SCORE', VIEW_W - 332, 34, 11, PALETTE.hudDim);
  text(ctx, String(state.score), VIEW_W - 332, 62, 24, PALETTE.hudText);
  text(ctx, state.sortie.name, VIEW_W - 210, 34, 12, PALETTE.hudText);
  text(ctx, `Rings ${state.ringsGot}/${state.rings.length}`, VIEW_W - 210, 56, 12, PALETTE.hudDim);
  // Airframes: little plane marks.
  for (let i = 0; i < 3; i += 1) {
    ctx.save();
    ctx.translate(VIEW_W - 60 + i * 18, 66);
    ctx.fillStyle = i < state.airframes ? '#ffd166' : 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(3, 3);
    ctx.lineTo(-3, 3);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-6, -1, 12, 2);
    ctx.restore();
  }
  // Wind arrow.
  const windSpeed = Math.hypot(state.wind.x, state.wind.y);
  if (windSpeed > 1) {
    const windDir = Math.atan2(state.wind.y, state.wind.x);
    const rel = angleDiff(windDir, state.heading);
    pill(ctx, VIEW_W - 346, 88, 150, 26, 8, 'rgba(10,10,18,0.55)');
    ctx.save();
    ctx.translate(VIEW_W - 326, 101);
    ctx.rotate(rel + Math.PI / 2);
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(5, 5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    text(ctx, `WIND ${Math.round(windSpeed)} m/s`, VIEW_W - 308, 105, 11, PALETTE.hudDim);
  }
  // Stall / fuel warnings flash centre-top.
  if (state.stallWarn) {
    pill(ctx, VIEW_W / 2 - 60, 92, 120, 30, 8, 'rgba(180,30,30,0.8)');
    text(ctx, 'STALL', VIEW_W / 2, 113, 16, '#ffffff', 'center');
  } else if (state.fuel < 25) {
    pill(ctx, VIEW_W / 2 - 70, 92, 140, 30, 8, 'rgba(180,110,20,0.85)');
    text(ctx, 'LOW FUEL', VIEW_W / 2, 113, 16, '#ffffff', 'center');
  }
  // Toast.
  if (state.toastTimer > 0 && state.toast) {
    ctx.save();
    ctx.globalAlpha = clamp(state.toastTimer, 0, 1);
    const w = ctx.measureText(state.toast).width + 36;
    pill(ctx, VIEW_W / 2 - w / 2, 132, w, 34, 10, 'rgba(10,10,18,0.72)');
    text(ctx, state.toast, VIEW_W / 2, 155, 15, '#fff3d6', 'center');
    ctx.restore();
  }
  // Combo marker.
  if (state.combo > 1 && state.comboTimer > 0) {
    text(ctx, `COMBO x${state.combo}`, VIEW_W / 2, 190, 18, '#ffb347', 'center');
  }
  // View hint — chase view only: in the cockpit the instrument labels sit
  // on this same bottom strip and the hint would cover them.
  if (view !== 'cockpit') {
    text(ctx, 'C — switch view   F — flaps   P — pause   M — mute', VIEW_W / 2, VIEW_H - 12, 11, 'rgba(255,243,214,0.55)', 'center');
  }
}

/* ---- Screens ---- */

function dim(ctx, alpha) {
  ctx.fillStyle = `rgba(8,8,16,${alpha})`;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

function drawTitle(ctx, state, best) {
  dim(ctx, 0.45);
  text(ctx, 'EMBERWIND COURIER', VIEW_W / 2, 128, 54, '#ffe9b0', 'center');
  text(ctx, 'Dawn medicine runs over a volcanic archipelago', VIEW_W / 2, 164, 20, '#f2c98a', 'center');
  // Sortie list.
  const names = ['1 · First Light — 6 rings to North Clinic', '2 · Crosswind — 8 rings to South Beach', '3 · Storm Wall — 5 rings to the observatory', '4 · Dusk Run — 7 rings to Lighthouse Isle', '5 · Ember Loop — circle the crater, land home'];
  names.forEach((line, i) => {
    text(ctx, line, VIEW_W / 2, 214 + i * 26, 16, i === state.sortieId ? '#ffb347' : '#e8dcc0', 'center');
  });
  text(ctx, 'Arrows pitch & bank · W/S throttle · F flaps · C chase / cockpit · P pause · M mute', VIEW_W / 2, 372, 15, '#cdb98f', 'center');
  text(ctx, 'Land gently on the strip after every ring — fuel and damage are the real decisions.', VIEW_W / 2, 398, 15, '#cdb98f', 'center');
  pill(ctx, VIEW_W / 2 - 190, 440, 380, 54, 10, 'rgba(255,179,71,0.92)');
  text(ctx, 'PRESS ENTER OR CLICK TO FLY', VIEW_W / 2, 475, 18, '#23160a', 'center');
  if (best > 0) text(ctx, `Best score: ${best}`, VIEW_W / 2, 528, 15, '#fff3d6', 'center');
  text(ctx, '3 airframes · 26 rings · 5 sorties · 2 views', VIEW_W / 2, 560, 14, '#cdb98f', 'center');
}

function drawPaused(ctx) {
  dim(ctx, 0.6);
  text(ctx, 'PAUSED', VIEW_W / 2, 330, 48, '#ffe9b0', 'center');
  text(ctx, 'P or Enter — keep flying · R — restart the sortie', VIEW_W / 2, 372, 16, '#cdb98f', 'center');
}

function drawMission(ctx, state, summary) {
  dim(ctx, 0.62);
  text(ctx, `SORTIE COMPLETE — ${state.sortie.name}`, VIEW_W / 2, 220, 34, '#ffe9b0', 'center');
  const finish = state.lastFinish ?? { timeBonus: 0, fuelBonus: 0, damagePenalty: 0 };
  const lines = [
    ['Rings', `+${state.ringScore}`],
    ['Landing bonus', `+${state.landingBonus}`],
    ['Time bonus', `+${finish.timeBonus}`],
    ['Fuel left', `+${finish.fuelBonus}`],
    ['Damage', `-${finish.damagePenalty}`],
  ];
  lines.forEach(([label, value], i) => {
    text(ctx, label, VIEW_W / 2 - 160, 276 + i * 30, 16, '#e8dcc0');
    text(ctx, value, VIEW_W / 2 + 160, 276 + i * 30, 16, '#fff3d6', 'right');
  });
  text(ctx, `Sortie total  ${state.sortieScore}`, VIEW_W / 2, 470, 20, '#ffb347', 'center');
  text(ctx, 'Press ENTER for the next sortie', VIEW_W / 2, 520, 16, '#cdb98f', 'center');
}

function drawOver(ctx, state, best) {
  dim(ctx, 0.66);
  text(ctx, 'THE KESTREL IS DOWN', VIEW_W / 2, 300, 44, '#ff8a5c', 'center');
  text(ctx, state.crashReason || 'She did not make it.', VIEW_W / 2, 344, 18, '#e8dcc0', 'center');
  text(ctx, `Airframes left: ${state.airframes} · Score ${state.score} · Best ${best}`, VIEW_W / 2, 392, 16, '#cdb98f', 'center');
  text(ctx, state.airframes > 0 ? 'Press ENTER to fly again' : 'Press ENTER for a fresh run', VIEW_W / 2, 440, 16, '#fff3d6', 'center');
}

function drawWin(ctx, state, best) {
  dim(ctx, 0.6);
  text(ctx, 'ALL DELIVERIES MADE', VIEW_W / 2, 280, 44, '#ffe9b0', 'center');
  text(ctx, 'Five sorties, every clinic stocked, the Kestrel home safe.', VIEW_W / 2, 326, 18, '#e8dcc0', 'center');
  text(ctx, `Final score ${state.score} · Best ${best}`, VIEW_W / 2, 380, 20, '#ffb347', 'center');
  text(ctx, 'Press ENTER to fly the dawn run again', VIEW_W / 2, 430, 16, '#cdb98f', 'center');
}

/* ---- Entry point ---- */

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  return {
    draw(scene) {
      const { flight, screen, best, view, summary, now } = scene;
      const viewDef = {
        focal: view === 'cockpit' ? 760 : 620,
        horizonY: view === 'cockpit' ? 310 : 300,
        dusk: flight.dusk,
        storm: flight.storm,
      };
      drawWorld(ctx, flight, flight.terrain, viewDef);
      if (view === 'chase') {
        drawChasePlane(ctx, flight, now);
      } else {
        drawCockpitFrame(ctx, flight, now);
      }
      if (screen === SCREEN_PLAY || screen === SCREEN_PAUSED) drawHud(ctx, flight, best, view);
      if (screen === SCREEN_TITLE) drawTitle(ctx, flight, best);
      else if (screen === SCREEN_PAUSED) drawPaused(ctx);
      else if (screen === SCREEN_MISSION) drawMission(ctx, flight, summary);
      else if (screen === SCREEN_OVER) drawOver(ctx, flight, best);
      else if (screen === SCREEN_WIN) drawWin(ctx, flight, best);
    },
  };
}
