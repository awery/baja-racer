---
name: verify-game
description: Checks to run before committing a change to Baja Dust. Covers the physics and terrain regression script with its exact reference lap times, visual checks, frame-time comparison against the previous commit, and the offline engine-sound analysis, plus what none of them can prove. Use after changing physics, terrain, courses, shaders, scenery, audio or anything that could cost frame time.
---

# Verifying a change

Pick the checks by what you touched. All commands run from the repo root.

| You changed | Run |
|---|---|
| `vehicle.js`, `terrain.js`, `track.js`, `stamps.js`, `autopilot.js`, `race.js`, `noise.js`, `drawnTruck.js`, `resolution.js` | `node tools/dev/check.mjs` |
| anything drawn (shaders, materials, scenery, HUD, CSS) | screenshots (run-game skill), on the courses and lighting presets it can affect, night included |
| shaders, geometry counts, textures, lights, particles | frame-time comparison (below) |
| `audio.js`, `engineWorklet.js` | `node tools/dev/audio-check.mjs [prefix]` |

## Physics and terrain: `node tools/dev/check.mjs`

About two minutes, no browser. Groups can be named: `hash ground laps tarmac obstacles banks soft climb
dunes setup articulation frames resolution`.

- **hash**: Mesa Loop's terrain must match the reference; players' stored ghost laps replay on it.
  A slight change made on purpose is allowed (the road keeps its heights, the ground beside it
  moves a few decimetres at most: see the extend-game skill) and updates the reference.
- **ground**: within 40 m of each course's road no two neighbouring height cells differ by more
  than twice their width. A seam in the carve (two stretches of road pulling the same hillside to
  different heights) shows up here; Picacho Climb's hairpins are the steepest place (1.2 m).
- **laps**: the autopilot's first lap must take exactly 120.74166666663902 s (Mesa Loop),
  93.00833333333091 s (Rattlesnake Ridge), 76.15416666667957 s (Coyote Wash) and
  153.36249999994268 s (Ghost Highway), and its run of
  the Vulture Pass stage exactly 278.783333333162 s and of Picacho Climb exactly
  75.96250000001308 s, after each of which it must stop before the road ends. Any accidental change to the driving physics moves
  these. New physics terms must be exact no-ops where they do not apply (multiply by a zero
  mask, or branch), not merely small.
- **tarmac**: only Ghost Highway has any. There the truck must stop 8 to 30% shorter from
  160 km/h than on the same ground with the tarmac taken away, roll freer, stay on its wheels
  when thrown from lock to lock at 160 km/h, and be on dirt again on the shoulder.
- **banks**: the Proving Ground's banked turns have the angle on their boards and no step along
  them, and the 30° one holds the truck on the road at 140 km/h where the flat corner does not.
- **obstacles / soft / climb**: the truck must get over every Proving Ground obstacle, be slowed
  by sand, mud and water within the expected ranges, pull away from rest in each, and be able
  to thread the rock climb.
- **articulation**: crawled at walking pace, the articulation lane must stop open differentials
  on full throttle, stop the stock limited-slip ones on a light throttle but let them through
  on half, and let locked ones through on a light throttle.

- **frames**: fed frame times as Firefox has them, the drawn truck must move evenly (within 5% of
  its speed from frame to frame, in slow motion too) and the physics must not notice it is there.
- **resolution**: against a simulated GPU, the dynamic resolution must settle instead of trying the
  same thing again and again, and come back up when there is room.

If you change physics or a course on purpose, update the reference values at the top of
`tools/dev/check.mjs` in the same commit and say so in the message. The user should be told
that lap records and ghosts from before are no longer comparable.

## Frame time

The target is integrated graphics, where pixel shading is the bottleneck. Rough
levels at 1280x720 in a headless run: 12-14 ms a frame on the race tracks, about 20 ms on the
Proving Ground start view. The game lowers its resolution by itself above about 19.5 ms.

Readings drift by 1 ms or more between runs (heat, background load), so a single before/after
pair proves nothing. Compare alternately, at least twice per version, at the same place:

```sh
git worktree add -f "$SCRATCH/base" HEAD            # the last commit, next to your working tree
( cd "$SCRATCH/base" && python3 serve.py 8378 & )   # note the PID and kill it by PID afterwards
for i in 1 2 3; do for port in 8378 8377; do
  PORT=$port node tools/dev/shot.mjs "nomenu&freeze&s=640" "$SCRATCH/x.png" 1200 1280 720 "$(cat tools/dev/frametime.js)" | grep eval
done; done
git worktree remove --force "$SCRATCH/base"
```

`s=640` on Mesa Loop is the densest view; also try `s=1400`, `s=40`, and the Proving Ground.
On Vulture Pass (`track=pass`, a map four times the area) try `s=4000` and `s=6200`: draw calls
and triangles there should stay near Mesa Loop's (about 550 and 0.75 M), which is what the
scenery's draw distances are for.
Stutters are another matter than frame time: a shader built or a texture handed over in the middle
of a race. `renderer.info.programs.length` must not grow after the menu has appeared (wrap
`game.renderer.render` in the evaluated script, start a race with `auto` and watch it for half a
minute; `js/warmUp.js` is what keeps it still).

Report differences under about 1 ms as "not measurable", not as zero. To find what costs time,
hide things in the evaluated script (`object.visible = false`) and measure again.

## Engine sound: `node tools/dev/audio-check.mjs [prefix]`

Renders 13 s offline and checks that the strongest tone is the firing frequency (sounded rpm /
15; the engine sounds at `ENGINE_PITCH` = 0.8 of the game's revs) or one of its rumble tones, at
idle, under load, at the redline, on the overrun and cruising, with no clipping. It also prints
what gives the sound its weight: the share of energy per band, the centre of the spectrum, and
the level of the cross-plane rumble (3/8, 1/2 and 5/8 of the firing frequency) in the two
channels added together. Reference for a big V8: over three quarters of the energy below 300 Hz
at mid revs under load, rumble about 8 to 10 dB under the firing tone. The rumble has to be
measured in mono: a rumble that only exists as a left/right difference cancels on speakers. With a prefix
it also writes a WAV the user can listen to and a spectrogram you can read. You cannot hear it:
say so, and ask the user how it sounds.

## What these checks do not prove

Driving feel, motion (camera, antenna, particles, water) and sound quality. Nobody has
hand-driven the build you tested. State that plainly in the report, and name which of the checks
above you actually ran.

Nor what another browser presents: every screenshot comes from Chrome. Firefox shows a canvas
that was resized after the frame's last draw as one black frame, where Chrome keeps the old
picture, so a flicker reported from Firefox will not appear in Chrome captures. (This is why
`main.js` only resizes the canvas just before rendering, through `resDirty`.) Firefox can be
driven headless over Marionette, and `windowUtils.startCompositionRecording()` in its chrome
context returns every frame it composited; keep such recordings to a couple of seconds.
