---
name: extend-game
description: How Baja Dust is put together and the recipes for extending it. Covers adding a course, a Proving Ground obstacle or ground type, a lighting preset or sky, truck parts and lamps, controls and HUD items, and the invariants that must not be broken (Mesa Loop terrain, scenery random sequence, no build step, the integrated-GPU budget, three.js shader hooks). Use before adding or changing a game feature.
---

# Extending Baja Dust

`README.md` has the file table and the player-facing description; keep it in step with what you
change. This skill is the part the README does not say: where things plug in and what breaks.

## Invariants

1. **Mesa Loop's terrain changes only slightly, and only on purpose; the driving physics not at
   all.** Stored ghost laps replay on them. `node tools/dev/check.mjs hash laps` must pass. Slight
   means that the road and its edge keep their heights, so the reference lap does not move, and
   the ground beside it moves smoothly by a few decimetres at most (the roadside blend of commit
   9294c41: 0.37 m). Then update `mesaHash` in the same commit and say in its message how far the
   ground moved. Anything else is an accident: new terrain or physics features are switched by
   data on the course (`terrain.stamps`, `terrain.freeRoam`, `terrain.surf`, `terrain.cell`,
   `terrain.ranges`, `open`, `paved`) and must be exact no-ops elsewhere: branch on the data, or multiply
   by a factor that is exactly 1 (`terrain.scale`, the scenery's `AREA`).
2. **Scenery placement uses one random sequence** (`rnd = mulberry32(4242)` in `scenery.js`).
   Consuming one more or one fewer number moves every rock, cactus and bush after it on every
   course. New placements take their own generator (`mulberry32(<new seed>)`).
3. **No build step, no network at run time.** Plain ES modules; three.js r187 is vendored in
   `vendor/three` and mapped in `index.html`. A new three.js addon is copied into
   `vendor/three/addons/` from the same release.
4. **Budget for integrated graphics.** Pixel shading is the limit. Terrain and scenery are
   Lambert with an injected sky/ground ambient; only the truck is PBR. No full-screen post
   passes. Each real light costs every lit pixel and adding or removing one recompiles every
   shader, so lights are created once per preset and switched by intensity; glows, light pools
   and distant shadows are additive sprites or decals. Texture reads on the terrain are counted.
5. **No paid services.** Assets must be CC0 or made here. Show third-party asset candidates to the
   owner before they are integrated.

## Where things plug in

| To add | Touch |
|---|---|
| Course | an entry in `TRACKS` (`js/track.js`): control points counter-clockwise, `features`, `autopilot`, `terrain` (seed, hills, `mesas`, `playa`). Menu, minimap, records and URL flag follow from the data. Lay it out with `node tools/dev/map.mjs <id> out.png`, which draws the map and prints length, grades, tightest bends and how close the route comes to itself. |
| Point-to-point stage | as above with `open: true` (the points are a line, not a loop), `start` (metres from the first point to the start line: at least 80, the paddock stands behind it) and `finish` (metres from the finish line to the last point: room to stop). `Track` then has `startS`, `finishS`, `gridS`, `raceLength`, and nothing wraps; the race is one "lap" with a checkpoint about every kilometre, or `sectors` equal parts (`checkpointsFor` in `js/race.js`), the scenery adds a finish gantry, the autopilot stops at the end of the road. Vulture Pass and Picacho Climb are the examples. |
| Larger map | `terrain.cell` (metres per height-map cell, 0.75 if absent). The grid is always 2048², so 1.5 gives a 3 km map for the same memory and load time, at half the ground detail. Drawing code reads the size from the terrain (`terrain.half`, `terrain.cell`) or from `world` in `js/terrain.js`, never from the `HALF` / `CELL` constants, which are only the usual values. Scenery counts follow the area; on a larger map `TiledInstances` tiles and the stand-in shadows get a draw distance (`far`), which the usual map does not use. Keep whoops at a wavelength of 10 m or more there. |
| Range of hills (a pass to climb) | `terrain.ranges: [[x0, z0, x1, z1, half width, height, furrows]]`: a rounded ridge between two points (`furrows`, 0.22 if absent, is how lumpy its flanks are). Cross it at an angle or by hairpins; check the grades with the map tool. |
| Hill climb | a stage that ends on top of a range (Picacho Climb: one range 200 m high with `furrows` 0.1, `profileWindow` 34 so the road is graded through the lumps). The real mountain is not the formula's tidy bell: its crest rises and falls and its foot wanders, so do not place the road by arithmetic. Draw contours and a grade profile with `node tools/dev/map.mjs <id> out.png 768 20`, read natural heights with `terrain._hills(x, z)`, and move points until the profile is what you want. A hairpin goes straight up the slope for its width, so it is as steep as the hillside it stands on (30% on a 45% face); put it where the ground eases, and end the road on level ground with the finish line `finish` metres before it. Two legs closer than about 75 m share the hillside between them (the carve blends every stretch of road in reach), so the ground there is as steep as their difference in height requires: `node tools/dev/check.mjs ground` reports it. |
| Tarmac on a course | `paved: [[from, to], ...]`, metres along the lap (on a loop, a stretch through the start line starts at a negative distance). Ghost Highway is the example. `Track` gets `paved` (per sample, null without any) and `pavedAt(s)`; the terrain smooths those stretches and writes them to `terrain.surf`'s alpha, edge to edge of the course, and the tarmac's width (`PAVED_HALF_WIDTH`) is cut from the distance to the centreline wherever it is read: `Terrain.surfaceAt` (`paved`, 0 under drifted sand), the `PAVED` block of `terrainMesh.js`, the markings in `scenery.js`. Grip and rolling are `TARMAC_MU` / `TARMAC_ROLL` in `vehicle.js`; dust, smoke, tyre marks and sound read `wheel.paved` / `vehicle.surfacePaved`, and judge a slide by slip angle, not sideways speed (at 160 km/h a tyre well inside its grip moves sideways faster than one sliding at 40). Rubber and smoke need a tyre that has let go: over 0.42 rad of slip (full lock in a hard corner reaches 0.2 to 0.4 at the front), locked, or spun up from rest; `wheel.spinning` alone is true most of the time under power. Keep jumps and whoops off it, end a stretch on a straight (a sand stamp or a `dip` there says why the road stops), and keep paved and unpaved legs more than 15 m apart: the surface map has 1.5 m texels. The signs, guard rail (outside paved bends tighter than 42 m), poles (first stretch only) and billboard follow from the data; the autopilot takes `aLatPaved`. On the usual map only: on a 3 km map the road's edge would be drawn from 1.5 m cells. |
| Road that goes on where the course leaves it (a closed road) | `spurs: [{ s, len, paved }]` on the course: from lap distance `s` the road carries straight on for `len` metres, the first `paved` of them tarmac. Put `s` where a paved stretch ends and the course starts to turn away. `Track.spurs` holds point and direction; `terrain.js` (step 5a) grades it, marks it as road in `lat` and as tarmac in the surface map; `Terrain.onSpur` keeps plants and rocks off it; `scenery.js` paints it, carries the poles along it and shuts it: drums along the course's right-hand edge, barricades, arrow boards, an arrow panel and a wall of concrete blocks placed where the course is clear of the road by itself (so the turn-off must leave the road within the paved length less 30 m), flashing lamps (`flashers`, blinked in `update`; additive sprites, no real lights). Keep the course's later legs 40 m from the spur. The detour is to the left: the drums and arrows assume it. |
| Free-drive course | as above with `playground: true`, `spawn`, `terrain.freeRoam`, `terrain.stamps` |
| Proving Ground obstacle | a shape in `TYPES` (`js/stamps.js`): `len(st)` and `at(st, x, z, out)` returning added height and setting `out.w` (coverage); then an entry in the course's `stamps` with a `label` (name board and minimap mark are automatic). Lanes run along +x; keep run-ups clear, the east end of lane 6 in particular. Add it to `tools/dev/check.mjs` if it needs its own drive test (the articulation lane has one: what it is for only shows at walking pace). The height map has 0.75 m cells, so a shape needs a few metres to exist at all. |
| Soft ground or an obstacle on a race course | the same stamp types with `s0` (lap distance), `len`, `w` instead of `x0` / `z`: `terrain.js` maps them along the course. Keep them off tight corners and away from s = 0; add `natural: true` for an irregular outline. A dune field stays a world-space stamp that the course drives through (wind towards +x); give it `worn` (Coyote Wash: 0.3), the fraction of dune height left on the driving line, or the truck spends the section in the air. The minimap colours them. Then set the course's reference lap in `tools/dev/check.mjs`. |
| Banked turn | a `bank` stamp along the course (`s0`, `len`, `w: 15`, `angle`, `ease`: metres to build up at each end), on the Proving Ground so far. Left-hand bends only. Give the corner an even arc first: the spline is only round with a control point every 25 to 30 m, one of them on the straight at either end. Its back slope reaches about 35 m out at 30°. Moving control points moves every `s0` after them. |
| Solid boulders on an obstacle | `boulders: [[metres along, metres across, size], ...]` on the stamp; `scenery.js` places them with collision |
| Ground type (like sand, mud, water) | `surface` on the stamp type; a channel of `terrain.surf` (all four are taken: red sand, green mud, blue water, alpha tarmac, so a new type needs a second map); per-wheel values in `Terrain.surfaceAt` and `vehicle.js` (grip in `mu`, drag in `plough`, sinkage in `comp`); look in the `SURFACES` block of `terrainMesh.js`; spray in `Dust.emitSoft`; sound in `audio.js`; tracks in `tyreTracks.js` |
| Time of day | an entry in `LIGHTING` (`js/presets.js`): light direction and colour, ambient, fog (also the sky's horizon colour), `sky` (zenith, glow, disk, clouds, stars), grade, dust colours; for night also `night: true`, `headlights.levels`, `floodlight`, `trackMarks`; optional weather: `dustDevils` (how many), `birds` (vultures; false at night by default), `wind` (scales the gusts of flags, windsocks and the sound; 1 if absent), `windVolume`, `dustDrift`, `fogGust` (fog thickening in gusts), `blowing` (sheets of blowing dust). Weather is never felt by the truck: lap times must stay comparable across times of day. Switching reloads the page. |
| Truck part | `buildBody` / `createTruck` in `js/truckModel.js`. Body frame: +x left, +y up, +z forward, origin at the centre of gravity. New materials go in `createMaterials` (they all pass through `addSunVisibility`). Moving parts update in `update(vehicle, dt)`. The ghost truck shares the materials but skips sprites. |
| Setup parameter | a field in `STOCK_SETUP` and `Vehicle.applySetup` (`js/vehicle.js`), used as a multiplier that is exactly 1 (or adds exactly 0) at stock, so race laps do not move; then a row in `PARAMS` in `js/setupPanel.js`. The panel exists on free-drive courses only. |
| Something that flies or moves by itself | `js/helicopter.js` (and `js/train.js`, out in the far field: set things there on `farSurface(terrain)` from `js/terrainMesh.js`, the drawn far mesh's height, not on `farHeight`) is the pattern (so are `js/vultures.js`, a flock in one instanced mesh posed on the CPU, and `js/dustDevils.js`, a shape made in a vertex shader): a procedural model with `addSkyAmbient(..., { noLightMap: true })`, a spring that follows a moving station, updated from `frame()` with world time (`dt * timeScale`), hidden when the camera is aboard. |
| Control | `js/input.js` (driving keys by position, one-letter commands by label; gamepad edges map to key names), `handleKeys` in `js/main.js`, a button with that key's name in `data-key` in `js/touch.js` (or, for a switch, an `opt` button in `touchHtml` in `js/hud.js` and its action in `hud.onAction`), the key list in `js/hud.js` (`data-code` on position keys), the README table |
| On-screen message | `hud.message(main, sub, seconds, 'small' | 'small good' | 'small bad')` |
| Scenery prop | the prop-pipeline skill, then `js/props.js` and `js/scenery.js` |

Two trucks in `main.js`: `vehicle` is the physics, `seen` is the truck as it is drawn, between two
physics steps (`js/drawnTruck.js`). Whatever is looked at or follows the truck (camera, models,
dust, marks, HUD) reads `seen`; controls, the autopilot, the clock and `reset` use `vehicle`. A new
field of a wheel or the body that moves and is drawn goes into that module's list, or it moves
unevenly beside the rest.

Everything in the scene is drawn once behind the loading screen (`js/warmUp.js`), so add an object
to the scene while loading, hidden if need be, not when it is first wanted: what is added later is
built in the middle of a race, which shows as a stutter.

The wind has one direction everywhere, towards (+0.93, +0.37) in x, z: the dust drift in
`particles.js`, `WIND` in `scenery.js` (windsocks) and the dunes' slip faces (which face +x) all
assume it. Change them together.

Browser storage keys: `bajadust.v1` (Mesa Loop records and ghost), `bajadust.v1.<course>` (a
stage's ghost is the whole run: about 140 kB for Vulture Pass),
`bajadust.jump.<course>`, `bajadust.setup`, `bajadust.track`, `bajadust.light`, `bajadust.fps`,
`bajadust.pixels` (how many pixels this machine manages; absent while it manages them all).

## Touch screens and small screens

- `html.touch` is set while `Input.device` is `'touch'` (last input used; phones start there).
  Everything touch-specific in the style sheet hangs on it: key captions (`.kb`, `button small`)
  and the CONTROLS button that opens the key list are hidden, `.tc` text and the lines on driving
  with the thumbs shown (the `.opts` switches are there for everyone), and the speed panel, the
  gauges and the setup panel move out from under the thumbs. A new HUD element goes through the
  same question: is it under the left thumb (bottom left), the pedals (bottom right) or the
  button row (top centre)?
- HUD boxes are scaled with `zoom: var(--ui-scale)`, so lengths inside them are in scaled pixels.
  The notch margins (`--st`, `--sr`, `--sb`, `--sl`) and the pedal size (`--tp`) are real pixels:
  divide them by `var(--ui-scale)` inside a zoomed box, as `.telemetry` and `.setup` do.
- Menus are `.overlay`s that scroll when the card is taller than the screen; the card is centred
  by auto margins, not by the flex container, which would cut its top off.
  The main menu's card first shrinks to fit (`Hud.fitMenu`, down to 80%: a third row of courses
  made it taller than any 16:9 window). It measures, so call it after anything that changes the
  card's height; phones lay the card out differently and ignore it.
- `html, body` have `touch-action: none`. Anything that must scroll by finger sets
  `touch-action: pan-y` itself.
- Look at it at 844x390 (a phone on its side), 390x844 (upright) and 1024x768 (a tablet) with
  `?touch` (run-game skill, which also shows how to press the controls with made-up fingers).

## Shader hooks (three.js r187)

- `addSkyAmbient(material, { upNormal, noLightMap, detail, ground, retro })` in `js/lighting.js` adds
  the hemisphere ambient, the baked terrain shadow / occlusion map and, optionally, close-up grain.
  Use it (via `lambert(...)` in `scenery.js`) for anything standing in the world. `ground` takes the
  shadow bias away: set it on what lies on the ground and receives shadows but never casts any
  (paint, small stones), or shadows on it start half a metre away from the tyres while those on the
  terrain around it do not. On something that casts shadows it would make it shade itself. `retro` makes a
  surface retroreflective (signs, reflector posts: the local lights come back towards the lamp);
  give such an object a glint too (`buildGlints` in `scenery.js`), or it hardly shows: the sign
  itself cannot get brighter than its colour.
- Local lights (headlights, floodlight) are separated from the sun in the light loop by
  `lightLoops()`: baked shadows only dim the sun or moon, and local lights are wrapped a little
  onto grazed surfaces. The marker it splits on is `NUM_SUN_LIGHTS` (new in recent three.js),
  falling back to `NUM_DIR_LIGHTS`.
- `installGrading()` rewrites `CustomToneMapping` in the tone-mapping chunk and must run before
  any material compiles. The painted sky calls the same function, so sky and fog match.
- A render target with an sRGB colour space used as `scene.background` is not tone mapped;
  a linear one is.
- The tone-mapping chunk already declares `toneMappingExposure`; declaring it again in a
  `ShaderMaterial` that includes the chunk is a compile error.
- Textures for geometry from the GLB use `flipY = false`, and normal maps `normalScale (s, -s)`.
- Chained `onBeforeCompile` hooks must each set `customProgramCacheKey`.
- Resizing the canvas wipes it. Change the size or pixel ratio only through `resDirty` in
  `main.js`, which applies it just before the next render; Firefox presents a canvas resized
  after the last draw as a black frame.
- The truck's lamps reach the dust through `lampUniforms` in `js/particles.js` (night only), worked
  out per corner of a puff, not per pixel: dust covers much of the screen several times over.

## Working habits that have paid off here

- Prototype physics in node first (the modules listed in the README as DOM-free), then look at
  it in the browser.
- For anything visual, take a screenshot before and after, from the chase camera first: that is
  the view the player lives in, and the truck's rear is what they see most.
- When a visual trick depends on lighting, check it at night as well.
- Comments say why, not what. Commit one feature at a time, with a message that says what the
  player will notice.
