# Shooter: technical and design plan (v0.1)

Codename "shooter" until we pick a real name. Questions for Ian are marked **Q1, Q2, ...** and collected at the end.

## 1. What we are building

A fast, browser-first, multiplayer-by-default arena shooter. You open a link, type a nickname, send the link to friends, and you are fighting within seconds. Rounds are short (often under 30 seconds), every round drops you into a different small map, you grab guns off the floor, last one standing wins the round, first to N rounds wins the match. Then you hit "rematch" and do it again.

### Original game, same genre

This is an **original game in the same genre as STRAFTAT**, not a recreation of it. We take genre-level ideas (quick rounds, tons of small maps, floor weapons, run/slide/crouch/jump, a crunchy lo-fi 3D look) and build our own versions. We will **not** copy its name, its specific maps, its specific weapons, its characters, or its exact visual look. On art, you asked for something "very, very similar". What I propose instead is a look in the **same family** (low-poly, low-res textures, strong color and mood, big architectural spaces) with its own identity, described in section 6. That keeps us clear of copying someone's work, and honestly it is better for us: a game that looks like a knockoff is less fun to show friends than one with its own vibe.

## 2. Why the reference game is fun (research notes)

From reviews, the store page and coverage:

- **Rounds end in seconds.** A round ends when one survivor remains, and each round is set in a new arena. Short rounds mean losing never stings and you always want "one more".
- **Huge map variety.** It launched with 70 free maps and later added many more. Reviewers say each map has a "curveball" that makes you rethink your plan. Variety is the content, not progression or unlocks.
- **Weapons are on the map, not in a loadout.** Each map has its own weapon set, usually with one high-value weapon worth fighting over. Some guns are deliberately silly. Fights start with a scramble.
- **Movement is the skill ceiling.** Sprinting, sliding, wallrunning, plus leaning on some maps. Simple inputs, lots of expression.
- **No live-service clutter.** No microtransaction pressure, no grind. Just play.
- **Strong, moody art direction** built on simple low-poly geometry and big brutalist and neoclassical architecture.
- **Mastery loop.** As you learn maps and weapon spots you get into a flow state.

Sources: [PC Gamer review](https://www.pcgamer.com/games/fps/this-new-fps-is-so-good-its-almost-unfair-that-its-free-a-1v1-me-bro-simulator-with-70-maps-and-no-microtransactions-that-feels-like-the-sickest-counter-strike-source-mod-of-2007), [Steam page](https://store.steampowered.com/app/2386720/STRAFTAT), [Wikipedia](https://en.wikipedia.org/wiki/Straftat), [OpenCritic](https://opencritic.com/game/17602/-/reviews).

**Our design pillars**, derived from that:

1. **Time to first shot under 15 seconds** from clicking a link.
2. **Every round is a new place.** Map variety beats map polish.
3. **Twists over balance.** Each map can carry a modifier that changes how you play it.
4. **Movement feels great before anything else.** If running around an empty room is not fun, nothing else matters.
5. **Content is cheap to add.** A new gun or map should be one file and a few minutes of vibe coding.

## 3. Core game loop

- **Match:** 2 to 8 players. First to N round wins (default 5 in duels, 7 in free-for-all).
- **Round:** 3 second countdown in a freshly picked map. Players spawn unarmed (or with a weak sidearm, **Q1**). Weapons sit on pedestals or the floor. Last alive wins. If nobody wins in 60 seconds, a shrinking hazard or sudden-death rule kicks in.
- **Between rounds:** 2 to 3 seconds of scoreboard plus a preview of the next map and its twist.
- **Health:** low time-to-kill. Most guns kill in 1 to 3 hits. Simple health number, no armor, no regen.
- **Modes for v1:** Duel (1v1) and Free-for-all. 2v2 later (**Q2**).

Mock of the screen between rounds: who won, the score, and a preview of the next map and its twist.

![Between rounds mock](renders/between-rounds.png)

## 4. Movement

Movement is a Quake/Source-style kinematic controller (not physics-driven), so it feels crisp and is predictable for netcode.

| Action | Behavior | Starting numbers (to tune) |
|---|---|---|
| Run | Default speed, fast acceleration | 7.5 m/s, accel 60 m/s² |
| Sprint | Hold or toggle, cannot shoot or ADS while sprinting (**Q3**) | 10 m/s |
| Crouch | Lower hitbox, slower | 3.5 m/s |
| Slide | Crouch while above ~8 m/s. Short boost, low friction, steerable, ends on low speed | +3 m/s burst, 0.9 s, 1 s cooldown |
| Jump | Instant, with coyote time and jump buffering | 1.2 m apex, 120 ms coyote, 120 ms buffer |
| Slide-jump | Jumping out of a slide keeps most of the momentum | keeps 90% speed |
| Air strafe | Limited air control, Source-style so skilled players can curve | air accel 12 |
| Lean (maybe) | Q/E peek | **Q4** |
| Wallrun (maybe) | Short wall run on marked surfaces | **Q4** |

Feel details that matter a lot: camera bob and tilt during slides, FOV kick on sprint and slide, footstep and landing sounds, a little screen shake on landing from height, and zero input latency on the local player (client-side prediction, section 8).

All numbers live in one data file (`content/movement.ts`) with a live tuning panel in dev builds so we can tweak feel while playing.

## 5. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere | One language for client, server and shared sim. Best for vibe coding. |
| Rendering | Three.js (WebGL2, WebGPU later) | Most mature web 3D library, huge ecosystem, models know it extremely well, which matters when we vibe code content. |
| Collision | Rapier (WASM) for collision queries, our own character controller | Fast, runs identically on server and client. |
| Build | Vite, pnpm workspaces monorepo | Fast hot reload, simple. |
| Server | Node or Bun, authoritative game server | Shares the exact simulation code with the client. |
| Transport | WebSocket first, WebTransport datagrams second | See section 8. |
| Audio | WebAudio, with procedurally synthesized retro SFX (ZzFX-style parameters) | Every gun's sound is a few numbers in its definition, no asset hunting. |
| Hosting | Static client on Vercel or Cloudflare Pages, game server on Fly.io or Railway | Cheap, a region near your friends. You already have Railway and Vercel connected. (**Q5**) |

Alternatives considered: Babylon.js and PlayCanvas (both fine, smaller vibe-coding footprint), Godot web export (heavier download, weaker multiplayer in browser), Unity WebGL (big downloads, slow iteration). Three.js wins on load time and iteration speed.

**Performance target:** 60+ fps on a typical laptop with integrated graphics, under 10 MB first download, under 3 seconds to load into a lobby on decent wifi.

## 6. Art direction and how we get the look

### Proposed identity

Same family as the reference: low-poly geometry, small textures, chunky pixels, big architectural spaces, strong color and fog. To give it our own identity I propose a few directions to pick from (**Q6**):

- **A. "Sodium Night":** megastructures at night lit by orange sodium lamps and cyan signage, wet reflective floors, heavy fog.
- **B. "Sunbleached Monument":** pale stone plazas and terraces under a harsh sky, deep blue shadows, saturated accent colors on cover pieces.
- **C. "Overgrown Infrastructure":** dams, aqueducts and pump halls reclaimed by moss and water, green-gold light.
- **D. "Mixed moods":** each map picks one of several palettes (the generator chooses), so the game feels like a tour.

My recommendation is **D with A and B as the first two moods**, because map variety is the whole point and mood is the cheapest way to make 200 maps feel different.

### Concept renders

These are concept renders, not the game. A small throwaway script (`tools/concept-art`) builds mock arenas from boxes and runs them through the rendering recipe below, so they show the target look at the default internal resolution (720x405). Characters, weapons, names and the HUD are placeholders to react to.

**A. Sodium Night.** Duel, opponent sliding and firing.

![Sodium Night](renders/mood-sodium-night.png)

**B. Sunbleached Monument.** Free-for-all with a low gravity twist. The teal beam marks the power weapon.

![Sunbleached Monument](renders/mood-sunbleached-monument.png)

**C. Overgrown Infrastructure.** Flooded twist, match point, holding the power weapon.

![Overgrown Infrastructure](renders/mood-overgrown-infrastructure.png)

**Pixel size and grain.** Left is the first, chunkier pass (480x270 with heavy dithering). Right is the current default used for every render here: 720x405 with light dithering. Both are settings, so the game can go cleaner still, up to native resolution with no dithering.

![Chunky vs clean](renders/pixel-size-chunky-vs-clean.png)

### The rendering recipe

1. **Low internal resolution.** Render the 3D scene into an offscreen target (720x405 by default, with native resolution as an option), then upscale to the screen with nearest-neighbor filtering. This is the single biggest contributor to the lo-fi feel. Configurable per player (**Q7** on how crunchy).
2. **Small textures, nearest filtering.** 32x32 to 128x128 textures, no smoothing. Hand-drawn or generated (concrete, tile, metal, painted panels), stored as one texture atlas per material set.
3. **Color quantization and dithering.** A post pass slightly reduces color depth and adds a light ordered (Bayer) dither. It is kept subtle so the image stays clean, and its strength is a setting that can go to zero.
4. **Palette LUT per mood.** A post pass maps colors through a 3D lookup table, so one map can look like a foggy sodium-lit night and the next a bleached afternoon with the same geometry.
5. **Distance fog and simple lighting.** Exponential fog that fades to the mood color, one strong directional light, baked vertex ambient occlusion from the generator, and optionally a few point lights with hard falloff. No realtime shadows at first, fake blob shadows under players.
6. **Optional retro wobble.** Subtle vertex snapping (the old-console jitter) as a toggle. Off by default because it can feel nauseating at high speed.
7. **Viewmodels.** Guns drawn in a separate pass at their own FOV, with bob and sway. Low-poly but properly modeled, with real silhouettes, round barrels and textured metal and wood. They are generated in code at first so a new gun does not need a 3D artist.
8. **Characters.** Simple low-poly humanoids with blocky proportions, recolorable, plus hats or masks as cosmetic slots. Hitboxes are identical for every character for fairness.

The whole pipeline lives in one package (`packages/render-retro`) so every map and weapon automatically gets the look.

Before and after the retro pass on the same scene. Left is the plain high-resolution render, right is the low-resolution, dithered, color-graded result.

![Pipeline before and after](renders/pipeline-before-after.png)

The first three weapons as placeholder designs. Weapons are modeled, not box-built: each one is a side-profile silhouette extruded with beveled edges, plus round barrels, sights, trigger guards and small textures for metal and wood. The models are still generated from a few lines of code per gun, so a new weapon needs no 3D artist, and a hand-made glTF model can replace any of them later.

![Weapons](renders/weapons.png)

Placeholder characters: the same body and hitbox with different colors and hats.

![Characters](renders/characters.png)

## 7. Levels: hundreds of maps

Pure random noise produces bad arenas, so the plan is a **seeded, rule-based generator built from a kit of architectural pieces**, plus a validator, plus a way to "freeze" good maps.

### How a map is made

1. **Recipe.** A recipe is a small data file describing a style of arena: footprint size, height range, which kit pieces it uses, symmetry (none, mirror, rotational), density of cover, number of floors. Examples: "courtyard", "tower stack", "flooded hall", "catwalk maze", "pit".
2. **Layout pass.** Given a recipe and a seed, generate a coarse grid layout (rooms, platforms, ramps, bridges) with a mix of BSP splitting, random walks and wave function collapse on a tile grid.
3. **Dressing pass.** Replace grid cells with kit pieces (stairs, pillars, arches, railings, crates, pipes), add decoration, pick a mood palette, bake vertex AO.
4. **Gameplay pass.** Place spawn points (fair distances), weapon spawns (weighted, with one "power weapon" spot), jump pads and hazards.
5. **Twist (optional).** Apply a modifier: low gravity, darkness with flashlights, ice floors, bouncy floors, one weapon type only, rising lava, wind, conveyor floors, mirrored controls on a pickup, giant players. Twists are data plus small scripts, so adding one is easy.
6. **Validation.** Automatic checks: every spawn can reach every weapon (flood fill on a nav grid), no spawn has line of sight to another, map size fits player count, no unreachable floating junk, performance budget (triangles, draw calls). Maps that fail are discarded.

### Curating

The seed fully determines the map, so "map #137" is just recipe + seed + twist. We generate thousands, keep the ones that pass validation, and build a **curated list** that grows as we playtest. Players can thumbs-up or thumbs-down a map after each round so bad seeds fall out of rotation. Any seed can be **frozen** into a JSON map file and hand-edited for the extra-special ones. Later, a simple in-browser map editor can load and save those same files.

Both the client and server generate maps from the seed, so only a few bytes cross the network when a round starts.

Six arenas from a mock version of the generator: three recipes, three moods, six seeds. The real generator will have more recipes and kit pieces, but this shows how one seed number becomes a distinct map.

![Generated maps](renders/generated-maps.png)

## 8. Netcode and how friends connect

### Joining

- Open the site, enter a nickname (saved in the browser), press "Create room". You get a link like `play.example/r/K7QX`. Friends click it and are in. No accounts, no install (**Q8** on whether we ever want accounts).
- A public "quick play" list can come later.

### Model: authoritative server with client prediction

- **The server runs the real game** at a 60 Hz tick and sends snapshots to clients at 30 Hz. Clients send inputs every frame.
- **Your own movement is predicted locally** so it feels instant, and reconciled against the server when snapshots arrive (rewind and replay the inputs the server has not yet acknowledged).
- **Other players are interpolated** about 100 ms in the past, which keeps them smooth.
- **Lag compensation for hits:** when you fire a hitscan weapon, the server rewinds other players to where you saw them and checks the hit there. Projectiles are simulated on the server with a predicted visual on the client.
- **Shared sim code.** Movement, weapons and map generation are one package used by both client and server, which is what makes prediction match.
- **Binary messages** with quantized positions and angles to keep bandwidth small.

### Transport

- **WebSocket** works everywhere today and is good enough for friends playing in nearby regions.
- **WebTransport** with unreliable datagrams is better for shooters (no head-of-line blocking when a packet drops). Safari shipped it in 2026 so it is now available in all major browsers. We add it as an upgrade path behind the same network interface, and fall back to WebSocket automatically.

### Server hosting options (**Q5**)

| Option | Pros | Cons |
|---|---|---|
| **Dedicated server per region (recommended)** | Fair, no host advantage, simple to reason about | Small monthly cost, someone has to deploy it |
| One player hosts via WebRTC (peer to peer) | Free, no server | Host has an advantage, some networks block peer connections, host leaving ends the game |
| Edge objects (Cloudflare Durable Objects) | Scales with zero ops | WebSocket only, runs on less predictable timing |

Cheating is not a big concern for a friends game, but the authoritative server gives us basic protection for free.

## 9. Content system: built to vibe code hundreds of guns, maps and characters

Everything that is "content" is a **typed definition file registered in a registry**. Adding content means adding one file. No engine changes.

### Weapons

```ts
// packages/content/weapons/scattercan.ts
export default defineWeapon({
  id: "scattercan",
  name: "Scattercan",
  slot: "primary",
  fire: { mode: "semi", rpm: 70, pellets: 8, spread: 7 },
  damage: { base: 18, headMult: 1.5, falloff: [8, 20] },
  ammo: { mag: 2, reserve: 8, reload: 1.4 },
  projectile: { kind: "hitscan" },
  handling: { moveSpeedMult: 0.95, adsFov: null },
  spawn: { weight: 1.0, rarity: "common" },
  model: { kind: "procedural", profile: "break-action", barrels: 2, stock: "sawn", wood: "walnut" },
  sfx: { fire: [1.2, 0.05, 220, 0.01, 0.2, 0.3, 4] },
  hooks: {
    // optional custom behavior
    onHit(ctx, target) { ctx.knockback(target, 6); },
  },
});
```

- A **schema** (zod) validates every field so a vibe-coded weapon that is broken fails loudly in CI, not in a match.
- **Behavior hooks** (`onFire`, `onHit`, `onTick`, `onReload`, `onPickup`) let weird weapons exist (gravity guns, boomerangs, a gun that also jumps you) without touching core code. Hooks get a small, safe API (`ctx.spawnProjectile`, `ctx.damage`, `ctx.knockback`, `ctx.applyStatus`), which also keeps them deterministic for netcode.
- **Models** can be procedural (assembled from parts in code) or a small glTF file. Starting procedural means no art bottleneck.
- **Sounds** are synthesized from parameters, so every gun has its own sound instantly.

### Maps

Recipes, kit pieces, moods and twists are each their own registry (`content/recipes`, `content/kits`, `content/moods`, `content/twists`). New map styles come from new recipes and kits; new twists are a file each.

### Characters

`defineCharacter` with a body model, palette, voice/footstep sound set, and cosmetic slots. Gameplay stats are identical across characters (**Q9**), which keeps it fair and makes them pure fun content.

### The "lab" for fast iteration

A dev-only page (`/lab`) where you pick any weapon, map seed, twist or character and test it alone or against bots, with live reload when the file changes. This is the core of the vibe coding loop: "make me a gun that ..." becomes one file, saved, and you are shooting it two seconds later.

### Repo layout

```
apps/
  client/          # browser game (Three.js, UI, input)
  server/          # authoritative game server
packages/
  sim/             # shared simulation: movement, weapons, rounds (no rendering)
  net/             # protocol, serialization, transports
  mapgen/          # recipes -> layout -> dressing -> validation
  render-retro/    # low-res pipeline, dither, LUTs, fog, viewmodels
  content/         # weapons, characters, recipes, kits, moods, twists
tools/
  map-farm/        # batch-generate and validate thousands of seeds
docs/
  PLAN.md
```

## 10. First milestone (keep it tiny)

The goal is to prove the core feel before scaling content.

**Milestone 0: "Feels good alone" (local only)**
- Movement controller with run, sprint, crouch, slide, jump, slide-jump and tuning panel.
- Retro render pipeline (low-res, dither, fog, one mood).
- One hand-built greybox arena.
- One weapon (a pistol) and a target dummy.

**Milestone 1: "Friday night with friends"**
- Rooms via shareable link, 2 to 4 players, authoritative server with prediction and interpolation.
- Round loop: countdown, last-alive wins, scoreboard, first to 5, rematch.
- **3 weapons:** a sidearm, a shotgun-style close-range gun, and one long-range "power weapon".
- **1 character** with color variants.
- **Map generator v1:** 2 recipes, 2 moods, 2 twists, about 20 curated seeds.
- Deployed so you can actually send the link to friends.

**Milestone 2: "Scale the content"**
- 15 to 20 weapons, 6+ recipes, 4+ moods, 10+ twists, 100+ curated maps.
- Map voting, the `/lab` page polished for vibe coding, bots for testing.
- 2 to 3 characters plus cosmetics.

**Later:** 2v2, wallrun or lean if we want them, map editor, public quick play, mobile or controller support.

## 11. Risks

- **Movement feel is hard to get right.** Mitigated by doing it first and making every number tunable live.
- **Generated maps can feel samey or bad.** Mitigated by recipes, twists, validation and human curation instead of pure randomness.
- **Browser networking quirks.** Mitigated by WebSocket first and a transport interface so WebTransport is a drop-in upgrade.
- **Low-end laptops.** The low internal resolution actually helps a lot here.

## 12. Questions for Ian

- **Q1.** Spawn empty-handed (scramble for guns) or with a weak sidearm? I lean empty-handed for duels, sidearm for free-for-all.
- **Q2.** How many friends do you usually want in a game? Is 1v1 the main mode, or free-for-all with 4 to 8?
- **Q3.** Can you shoot while sprinting, or does sprint lower the gun?
- **Q4.** Do you want wallrunning and leaning in v1, or keep it to run, slide, crouch, jump first? I recommend leaving them for later.
- **Q5.** Server hosting: OK with a small monthly cost for a dedicated server (recommended), or do you want free peer-to-peer where one player hosts? Where are your friends located (one region or spread out)?
- **Q6.** Art direction: A (Sodium Night), B (Sunbleached Monument), C (Overgrown Infrastructure) or D (mixed moods, my pick)? Any other references you love?
- **Q7.** Pixel size and grain: the default is now the cleaner look (405 lines, light dithering) after your feedback that the first renders were too grainy. Is that right, or should it go cleaner still (native resolution, no dithering)?
- **Q8.** No accounts at all, or do you eventually want persistent stats and cosmetics?
- **Q9.** Should characters be purely cosmetic (same stats), or do you want character abilities someday?
- **Q10.** Do you have a name in mind? Any vibe for the guns (realistic, sci-fi, junk-built, silly)?
- **Q11.** Mouse and keyboard only to start, or should controllers work from day one?
