# EMBERWIND COURIER

[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/Kabantuhi/best-flight-game-20261126-0057/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/Kabantuhi/best-flight-game-20261126-0057/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

**EMBERWIND COURIER: dawn medicine runs over a volcanic archipelago — 5 sorties, 2 views, 26 rings, fuel, damage, 3 airframes.**

You are a courier pilot flying the seaplane *Kestrel* across the Emberwind Archipelago at
dawn, delivering medicine to island clinics. Fly rings, mind your fuel, and land gently —
a hard touchdown costs you the airframe.

## Play it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. No network, no build step, no
libraries — plain static files under `game/`.

## How to fly

- **Arrows** — pitch (Up/Down) and bank (Left/Right)
- **W / S** — throttle up / down (fuel burn rises with the square of the throttle)
- **F** — flaps (slower stall speed, steadier approaches)
- **C** — switch between chase view and the instrument-lit cockpit
- **P** — pause · **M** — mute · **R** — restart the sortie · **Enter** — start / confirm

## The five sorties

1. **First Light** — 6 rings to North Clinic, land on its strip.
2. **Crosswind** — 8 rings in a gusting crosswind, land at South Beach.
3. **Storm Wall** — punch through the storm band, 5 rings, reach the observatory pad.
4. **Dusk Run** — low light, instruments lit, 7 rings, land at Lighthouse Isle.
5. **Ember Loop** — circle the volcano crater ring, then land home at Kestrel Bay.

Rings pay 100 points, with a streak combo (×2, ×3) for quick chains. A smooth landing
pays +300, plus time and fuel bonuses; damage and hard landings cost you. You have
3 airframes — lose them all and the run is over. The Kestrel is a floatplane: a gentle
ditching on open water lets you throttle up and lift off again.

## Screenshots

Four real renders of the game, in `screenshots/` (cover first):

1. `1-start.jpg` — title over the dawn archipelago, the Kestrel on the water.
2. `2-chase.jpg` — chase view mid-flight: rings ahead, volcano and islands, HUD lit.
3. `3-cockpit.jpg` — cockpit view: lit instruments, a ring ahead through the windshield.
4. `4-landing.jpg` — final approach, flaps down, runway lights ahead.

## Files

One clear job per file, named for what it does:

- `game/src/config.js` — tuning numbers, palette, missions
- `game/src/random.js` — seeded RNG
- `game/src/terrain.js` — the archipelago: islands, runways, rings, clouds
- `game/src/flight.js` — flight model, missions, scoring, events
- `game/src/input.js` — keyboard + mouse
- `game/src/audio.js` — synthesized WebAudio sound (engine, wind, chimes)
- `game/src/render.js` — chase view, cockpit view, HUD, instruments, screens
- `game/src/shots.js` — staged screenshot scenes + autopilot
- `game/src/main.js` — boot, fixed-step loop, screens

All art is procedural (drawn in code) and all sound is synthesized in the browser —
original names, art and sounds throughout.
