# TurboTat

A fast, browser-based, multiplayer-by-default arena shooter. Open a link, send it to friends, play.
Play at https://turbotat.com. The design plan is in [docs/PLAN.md](docs/PLAN.md).

## Play locally

```
npm install
npm run dev        # game server on :8787 + Vite client on :5173
```

Open http://localhost:5173, press **Create room**, and send the `/r/XXXX` link to a second browser tab.
One player can warm up alone; a match starts as soon as a second player joins.

Production build (what the deployed server runs):

```
npm run build && npm start   # serves the client and the WebSocket on $PORT (default 8787)
```

`npm test` runs the simulation, map generator and server tests.

## Controls

WASD move, Shift sprint, Space jump, C or Ctrl crouch (crouch while running fast to slide, jump out of a slide to keep speed),
left click to shoot, right click to aim down sights (scope on the Arc Lance), R reload, E swap for the weapon on the floor, Tab scores. Esc frees the mouse and shows the Settings button (invite link, graphics, sensitivity, FOV, volume, controls).

## How a match works

- 2 to 8 players per room. First to 5 round wins (7 with 3 or more players), then an automatic rematch.
- Every round is a new generated map (seed 1 to 999) with a mood and sometimes a twist (low gravity, ice floors).
- Duels start unarmed and scramble for floor weapons; with 3 or more players everyone starts with the Pipsqueak.
- One power weapon (Arc Lance, marked by a teal beam) spawns per map. Last player standing wins the round.

## Code layout

```
src/shared/            runs on client and server
  movement.ts          kinematic controller: run, sprint, crouch, slide, jump
  combat.ts            weapon timing, spread, hitboxes
  mapgen.ts            seed -> recipe -> boxes, spawns, weapons -> validation
  world.ts             box collision and raycasts
  protocol.ts          network messages
  content/             everything you add to the game lives here
    weapons/           one file per gun
    characters/        one file per character (cosmetic only)
    recipes/           one file per map style
    moods/             one file per lighting look
    twists/            per-map rule changes
    movement.ts        all movement feel numbers
src/server/            authoritative server: 60 Hz simulation, 30 Hz snapshots, lag-compensated hitscan, rounds
src/client/            three.js client: prediction and reconciliation, interpolation, retro render pipeline, HUD
```

## Adding content

**A new gun:** copy `src/shared/content/weapons/pipsqueak.ts`, change the numbers, sound and model, and add it to
`weapons/index.ts`. Stats are validated by a schema when the file loads, so a typo fails `npm test` instead of a match.
The model is drawn with a tiny kit (`profile` for extruded side outlines, `cylinder`, `box`, `ring`) so no 3D files are needed.
Gun feel works like a tactical shooter: `fire.spread` is the first-shot cone standing still, `moveSpread` is added
at full run speed, `sprayBloom` grows it per consecutive shot. `handling.recoil` / `recoilYaw` / `recoilClimb` shape a
fixed, learnable spray pattern (it climbs, then sways); the bullets follow it and it returns at `recover` degrees/second
once you stop firing. `kick` scales the cosmetic screen and viewmodel punch.
Gunshots are real recordings (CC0, see `public/sfx/guns/SOURCE.txt`): put `<weapon-id>-1.mp3` .. `-N.mp3` in
`public/sfx/guns/` and set `sfx.samples: N`; the synth recipe in `sfx` is the fallback and adds the sub thump.
`ammo.style` picks the reload: `mag` (faster tactical reload, slower `emptyReload`), `shells` (one at a time, firing
interrupts) or `cell`. Tag model shapes with `part: 'mag'` or `part: 'slide'` and the viewmodel animates them
(mag swap on reload; slide, bolt or pump cycling on each shot).
`hooks.onFire` / `hooks.onHit` add custom behavior (the Scattercan uses them for knockback).

**A new map style:** add a recipe in `content/recipes/` that returns a height grid (and optional pillars). The generator adds
climbing crates, cover, spawns and weapon spots, and rejects layouts where any area is unreachable.

**A new look:** add a mood in `content/moods/` (sky, fog, light and palette). **A new twist:** add an entry in `content/twists/`.

**A new character:** add a file in `content/characters/` using the character kit. Characters share one hitbox, so they are purely cosmetic.
