---
name: run-game
description: Launch Baja Dust and look at it. Start the local server, take headless-Chrome screenshots on the real GPU, jump to any course, place, time of day or camera with URL flags, drive it with simulated key presses, and read game state through window.game. Use when asked to run, start, show or screenshot the game, or to confirm a change in the real app.
---

# Running and looking at Baja Dust

No build step: plain ES modules served as static files. Everything below runs from the repo root.

## For the user

```sh
python3 serve.py            # http://localhost:8080 (serve.py disables browser caching; use it, not http.server)
```

After a change, tell the user to reload the page. A stale mix of old and new modules was a real
problem before `serve.py` existed.

## For you: screenshots

```sh
node tools/dev/shot.mjs "<url query>" <out.png> [waitMs] [width] [height] ["<js to evaluate>"]
```

- Starts `serve.py` on port 8377 for the call if nothing is listening there, and stops it again.
  Do not start or `pkill` servers yourself: `pkill -f serve.py` also matches the shell running it.
- Uses the real GPU by default (`GL=swiftshader` for a machine without one).
- Waits for the game to finish loading, then `waitMs`, then evaluates the JavaScript (an async
  IIFE is fine; its value is printed as `eval:`), then captures. Console errors are printed: an
  empty tail means no shader or script errors.
- Write images to the session scratchpad, then open them with the Read tool. To compare several,
  paste them into one sheet with Pillow (system Python has Pillow but no numpy).
- Run one browser at a time; two at once distort timing and can exhaust the GPU.

### URL flags

| Flag | Effect |
|---|---|
| `track=mesa` / `ridge` / `wash` / `highway` / `pass` / `peak` / `proving` | course (otherwise the last one used); `highway` is the half-tarmac circuit (tarmac from s = 4280 round to 988, where the road is closed and the course turns off it, and from 1850 to 2730), `pass` the 8.5 km stage, `peak` the hill climb |
| `light=golden` / `midday` / `night` / `storm` | time of day (`storm`: the dust storm) |
| `nomenu` | skip the menu: race countdown, or free drive on the Proving Ground |
| `auto` | autopilot drives (follows the course centreline only) |
| `ff=<seconds>` | simulate that many seconds before the first frame (with `nomenu&auto`: laps; `track=pass&nomenu&auto&ff=282` ends on the stage's finish screen) |
| `s=<metres>` | start at that distance along the course centreline |
| `freeze` | physics stopped (stable framing for stills; key handling still works) |
| `nohud` | no HUD or gauges |
| `cam=x,y,z[,tx,ty,tz]` | camera fixed in the truck's frame (+x left, +y up, +z forward), looking at the target point |
| `fps`, `aa=0` | show the FPS overlay; disable MSAA |
| `touch` | show the on-screen touch controls and the touch menus without a touch screen (a key press takes them away again) |

World-space camera: pass any `cam=` (to switch the debug camera on), then evaluate
`game.debug.world = [x, y, z, lookX, lookY, lookZ]`.

Useful framings: rear of the truck `cam=0.9,0.9,-4.2,0,0.3,-2`; front `cam=2.2,0.5,4.4,0,0.25,1.5`;
side `cam=-5.2,0.6,-1.5,0,0.2,-0.3`. Proving Ground overview: `cam=0,3,-8` plus
`game.debug.world=[-250,90,230,-20,-2,-40]`.

### window.game

`game.vehicle` (`pos`, `vel`, `R`, `speed`, `wheels[]`, `reset(x, z, heading, speed)`; heading
`Math.PI/2` points along +x), `game.terrain` (`heightAt`, `surfaceAt`), `game.track`, `game.race`,
`game.truck` (`setDust`, `setHeadlights`), `game.chase`, `game.telemetry`, `game.audio`,
`game.scenery` (`landmarks`, `colliders`), `game.renderer`, `game.scene`, `game.camera`,
`game.startRace()`, `game.toMenu()`.

To look at something specific, put the truck there: `game.vehicle.reset(x, z, heading, speed)`.
Proving Ground obstacle positions are the `stamps` in `js/track.js` (lanes run along +x).

### Pressing keys

```js
window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' }));   // and 'keyup' to release
```

Always give both `code` and `key`. Driving and look keys are read by position (`code`: KeyW/A/S/D,
KeyQ/E), one-letter commands by label (`key`: r, c, p, m, h, f, g, x, t, l, b). On AZERTY, for
instance, the driving keys are Z Q S D and the look keys A E.

#### Touching the screen

With `touch` in the query the on-screen controls are there, and take pointer events made up in
the evaluated script. Give each finger its own `pointerId`; send `pointerdown` to the element
under it and the moves and `pointerup` to the layer (a real finger's are captured by it):

```js
const pad = document.querySelector('.touchpad');
const ev = (type, id, x, y, to = document.elementFromPoint(x, y)) => to.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
const r = document.querySelector('.tp.gas').getBoundingClientRect();
ev('pointerdown', 1, r.left + 20, r.top + 20);        // right thumb on the throttle (.tp.brk, .tp.hb)
ev('pointerdown', 2, 150, 300); ev('pointermove', 2, 190, 300, pad);   // left thumb: down, 40 px to the right
ev('pointerdown', 3, 0, 0, document.querySelector('[data-key=Escape]'));  // a button, by its key's name
```

`game.input.touch` is what the fingers ask for, `game.input.device` what the player drives with
(`keys`, `pad` or `touch`). Phone and tablet sizes to look at: 844x390, 390x844, 1024x768.

## A course from above, without a browser

```sh
node tools/dev/map.mjs <course id> <out.png> [pixels] [contour interval in metres]
```

Draws the relief, lake bed, soft ground and the route (a dot every kilometre, green at the start,
white at a stage's finish) and prints the course's length, steepest grades, tightest bend and how
close it comes to itself. With a contour interval it draws contour lines and prints a profile
(height, grade, steepest pitch and tightest bend for every 100 m). Use it to lay out or check a course.

## What a headless run does not show

- Dynamic resolution is idle (`document.hasFocus()` is false), so frame times are at full size.
- Motion: you only see stills. Take several, or measure state over time in the evaluated script.
- Sound: use `node tools/dev/audio-check.mjs` (see the verify-game skill).
- Feel: nobody has hand-driven a headless run. Say so when reporting.
- A phone: the pictures are Chrome on this machine at a phone's size. Safari, a real notch, a
  phone's GPU and what thumbs make of the controls are not in them.
