# Baja Dust

A Baja-style desert time-trial racer that runs in the browser. Realistic-looking trophy truck with
working long-travel suspension, arcade handling, third-person chase camera.

One track (a 3.4 km desert loop), one truck, one player.

## Run it

The game is plain ES modules with no build step, but browsers will not load modules from
`file://`, so serve the folder with any static file server:

```sh
cd ~/1_repos/baja-racer
python3 -m http.server 8080
# then open http://localhost:8080
```

Everything is local: three.js is vendored and the textures are in `assets/`. No network access,
accounts or external services are needed.

## Controls

| Action            | Keyboard            | Gamepad      |
|-------------------|---------------------|--------------|
| Throttle          | `W` / `↑`           | RT           |
| Brake / reverse   | `S` / `↓`           | LT           |
| Steer             | `A` `D` / `←` `→`   | Left stick   |
| Handbrake         | `Space`             | A / RB       |
| Reset to track    | `R`                 | Y            |
| Camera            | `C`                 | X            |
| Pause             | `P` / `Esc`         | Back         |
| Mute              | `M`                 |              |

Race format: 3 laps against the clock from a standing start, with six checkpoints per lap. Your
best lap is stored in the browser (localStorage) and replayed as a translucent ghost truck.

## How it is put together

| File                  | What it does |
|-----------------------|--------------|
| `js/track.js`         | Closed spline centreline, authored jumps / whoops / dips, nearest-point queries |
| `js/terrain.js`       | Procedural 2048² heightfield (hills, mesas, dry lake) with the track carved in |
| `js/vehicle.js`       | Rigid-body truck: ray-cast suspension, tyre model, chassis contacts, arcade stability aids |
| `js/autopilot.js`     | Centreline-following driver (menu attract mode, headless tests) |
| `js/race.js`          | Laps, checkpoints, splits, records, ghost recording |
| `js/terrainMesh.js`   | GPU geometry-clipmap terrain rendering + far mountains |
| `js/truckModel.js`    | Procedural truck model, livery textures, articulated suspension |
| `js/scenery.js`       | Rocks, cacti, scrub, course markers, start gantry |
| `js/particles.js`     | Dust |
| `js/sky.js`, `js/lighting.js` | HDRI sky, sun + shadows, cheap sky ambient |
| `js/chaseCamera.js`, `js/input.js`, `js/audio.js`, `js/hud.js`, `js/main.js` | Camera, input, synthesised sound, HUD/menus, game loop |

`track.js`, `terrain.js`, `vehicle.js`, `autopilot.js` and `race.js` have no DOM or three.js
dependencies, so the physics and race logic can be exercised from node.

Debug URL flags: `?nomenu` (start racing immediately), `?auto` (autopilot drives), `?s=1200`
(start at that distance along the lap), `?aa=0` (disable MSAA).

## Performance

The renderer lowers its internal resolution automatically if the frame rate drops, so it stays
playable on integrated graphics. `?aa=0` turns off multisampling for a little extra headroom.

## Credits and licences

- [three.js](https://threejs.org) r187 — MIT (see `vendor/three/LICENSE`).
- Textures and sky from [Poly Haven](https://polyhaven.com), all CC0 (public domain):
  `gravelly_sand`, `sandy_gravel_02`, `worn_rock_natural_01`, `mud_cracked_dry_03` (1k) and the
  HDRI `kloofendal_48d_partly_cloudy_puresky`.
- Everything else (truck, terrain, scenery, sounds) is generated in code. Sponsor names on the
  truck and banners are made up.
