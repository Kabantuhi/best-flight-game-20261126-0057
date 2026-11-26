// The Emberwind Archipelago — one job: the fixed world (islands, runways, rings, clouds).
// Heading: 0 = east (+x), PI/2 = south (+y, down on the map), -PI/2 = north, PI = west.
// Compass heading shown to the pilot is degrees clockwise from north.
import { CRATER_RING, SORTIES } from './config.js';
import { createRandom, range } from './random.js';

/** Islands: x, y in metres; r = land radius; peak = terrain height in metres. */
export const ISLANDS = [
  {
    id: 'home',
    name: 'Kestrel Bay',
    x: 0,
    y: 0,
    r: 720,
    peak: 18,
    kind: 'home',
    runway: { x: 0, y: 0, heading: 0, length: 620, width: 46 },
  },
  {
    id: 'north',
    name: 'North Clinic',
    x: 400,
    y: -2500,
    r: 540,
    peak: 45,
    kind: 'clinic',
    runway: { x: 400, y: -2500, heading: Math.PI / 2, length: 540, width: 44 },
  },
  {
    id: 'south',
    name: 'South Beach',
    x: 1500,
    y: 2300,
    r: 620,
    peak: 25,
    kind: 'beach',
    runway: { x: 1500, y: 2300, heading: Math.PI, length: 580, width: 44 },
  },
  {
    id: 'volcano',
    name: 'Mount Ember',
    x: -2600,
    y: -1400,
    r: 820,
    peak: 430,
    kind: 'volcano',
    runway: null,
  },
  {
    id: 'observatory',
    name: 'Observatory',
    x: -1450,
    y: -700,
    r: 270,
    peak: 12,
    kind: 'pad',
    runway: { x: -1450, y: -700, heading: 0, length: 400, width: 40 },
  },
  {
    id: 'lighthouse',
    name: 'Lighthouse Isle',
    x: -800,
    y: 2500,
    r: 430,
    peak: 35,
    kind: 'lighthouse',
    runway: { x: -800, y: 2500, heading: -Math.PI / 2, length: 500, width: 44 },
  },
];

export function islandById(id) {
  return ISLANDS.find((island) => island.id === id);
}

/** Terrain height (metres) at a world point: island peak profile, else sea (0).
 *  Runway strips are flattened to sea level so takeoffs and landings sit on flat ground. */
export function groundHeightAt(x, y) {
  let height = 0;
  for (const island of ISLANDS) {
    const dx = x - island.x;
    const dy = y - island.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist >= island.r) continue;
    const profile = Math.cos((dist / island.r) * Math.PI * 0.5);
    let h = island.peak * profile * profile;
    if (island.runway) {
      const rw = island.runway;
      const along = dx * Math.cos(rw.heading) + dy * Math.sin(rw.heading);
      const lateral = -dx * Math.sin(rw.heading) + dy * Math.cos(rw.heading);
      const edgeX = Math.max(0, Math.abs(along) - rw.length / 2);
      const edgeY = Math.max(0, Math.abs(lateral) - rw.width / 2);
      const edgeDist = Math.hypot(edgeX, edgeY);
      // Flat on the strip, blending back to the island profile over 120 m.
      const t = Math.min(1, edgeDist / 120);
      h *= t * t * (3 - 2 * t);
    }
    height = Math.max(height, h);
  }
  return height;
}

/** Is the point over land (inside any island's shore)? */
export function overLand(x, y) {
  for (const island of ISLANDS) {
    const dx = x - island.x;
    const dy = y - island.y;
    if (Math.sqrt(dx * dx + dy * dy) < island.r * 0.92) return island;
  }
  return null;
}

/**
 * Ring course for a sortie: waypoints from the sortie start island to its destination,
 * with altitudes that climb then settle. Sortie 5 has no small rings (crater ring only).
 */
function ringCourse(sortie, rng) {
  const start = islandById(sortie.id === 0 ? 'home' : sortie.id === 4 ? 'lighthouse' : SORTIES[sortie.id - 1].dest);
  const dest = islandById(sortie.dest);
  const count = sortie.rings;
  const rings = [];
  for (let i = 0; i < count; i += 1) {
    const t = (i + 1) / (count + 1);
    // Gentle S-curve between start and destination so the course is not a straight line.
    const bend = Math.sin(t * Math.PI) * 420 * (i % 2 === 0 ? 1 : -1);
    const px = start.x + (dest.x - start.x) * t;
    const py = start.y + (dest.y - start.y) * t;
    const nx = -((dest.y - start.y) / Math.max(1, Math.hypot(dest.x - start.x, dest.y - start.y)));
    const ny = (dest.x - start.x) / Math.max(1, Math.hypot(dest.x - start.x, dest.y - start.y));
    rings.push({
      x: px + nx * bend + range(rng, -40, 40),
      y: py + ny * bend + range(rng, -40, 40),
      // Never below the hillside: a ring must always be flyable.
      alt: Math.max(100 + Math.sin(t * Math.PI) * 70 + range(rng, -15, 15), groundHeightAt(px + nx * bend, py + ny * bend) + 60),
      passed: false,
    });
  }
  return rings;
}

/** Build the whole world for a seed. Rings regenerate per sortie on demand. */
export function createTerrain(seed) {
  const rng = createRandom(seed);
  const clouds = [];
  for (let i = 0; i < 26; i += 1) {
    clouds.push({
      x: range(rng, -3200, 3200),
      y: range(rng, -3200, 3200),
      alt: range(rng, 260, 520),
      r: range(rng, 90, 260),
      drift: range(rng, 0.4, 1.4),
    });
  }
  const smoke = [];
  for (let i = 0; i < 7; i += 1) {
    smoke.push({ t: rng(), r: range(rng, 14, 34) });
  }
  return {
    seed,
    islands: ISLANDS,
    clouds,
    smoke,
    ringsFor(sortieId) {
      const sortie = SORTIES[sortieId];
      if (sortie.rings === 0) {
        return [{ x: CRATER_RING.x, y: CRATER_RING.y, alt: CRATER_RING.alt, radius: CRATER_RING.radius, passed: false, crater: true }];
      }
      return ringCourse(sortie, createRandom(seed + sortieId * 97 + 13));
    },
    startFor(sortieId) {
      // Start on the strip of the previous destination (or home for sortie 1),
      // 200 m before its centre, lined up with the runway heading.
      const from = sortieId === 0 ? 'home' : SORTIES[sortieId - 1].dest;
      const island = islandById(from);
      const runway = island.runway;
      const back = 200;
      return {
        x: runway.x - Math.cos(runway.heading) * back,
        y: runway.y - Math.sin(runway.heading) * back,
        heading: runway.heading,
        alt: 0,
      };
    },
  };
}
