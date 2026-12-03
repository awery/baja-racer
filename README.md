# Baja Dust

**[Play it in your browser](https://awery.github.io/baja-racer/)**

A Baja-style desert time-trial racer that runs in the browser, on a computer, a tablet or a
phone. Realistic-looking trophy truck with working long-travel suspension, arcade handling,
third-person chase camera.

Four circuits, a long stage, a hill climb and a test area, one truck, one player:

- **Mesa Loop** — 3.4 km, fast and flowing, out across a dry lake bed.
- **Rattlesnake Ridge** — 2.1 km, hilly and rough: natural crests with grades up to 30%, three
  whoops sections and eight jumps.
- **Coyote Wash** — 2.0 km over changing ground: a tight hairpin into a sandy wash, a pass over
  dunes with the wind at your back, a pond to cross on the dry lake and a mud flat at its shore.
- **Ghost Highway** — 4.6 km, half of it tarmac: what is left of an old two-lane highway and the
  desert between its two stretches. Flat out across a dry lake and round a long bend to where
  the road is closed (drums, barricades, flashing lamps and a wall of concrete blocks) and the
  course swerves off it into the desert; washes, whoops and a jump on dirt; over a pass on the
  highway again, down to a hairpin; then, where the road is washed out, back through the hills.
  See [Tarmac](#tarmac).
- **Vulture Pass** — an 8.5 km point-to-point stage, one run from start to finish: flat out down
  a dry lake and through a pond at its far end, a winding canyon between mesas, hairpins up and
  over a 50 m pass, dunes with the wind at your back, a sandy wash and a last jump before the flag.
- **Picacho Climb** — a hill climb: 1.7 km from the flat to the top of a mountain, 180 m higher.
  A climbing traverse of its south face, a hairpin and a steep step onto the western shoulder, a
  second hairpin, then the skyline: over the west top, down into a saddle and up a wall to the
  summit, 32% on average and 40% at its steepest. A run takes about a minute and a quarter.
- **Proving Ground** — no race, no clock: a flat lake bed to drive anywhere on, laid out with
  marked obstacles for trying the truck and its suspension (see below).

Pick the track in the menu (click a card, or press `T`); each card shows the course's outline,
with a chequered flag on its start / finish line; the stage and the hill climb have an orange
flag at the start and the chequered one at the finish. The
outline also says what the road is like, which its shape alone does not (Mesa Loop and
Rattlesnake Ridge are much the same shape): white where it is gentle, salmon where it is steeper
than 8%, red above 15%, yellow, brown and blue through sand, mud and water, grey on tarmac, broken into dashes
over whoops, with a bead at each jump. Switching reloads the page, because the
whole landscape is regenerated for each course.

## Run it

The game is plain ES modules with no build step, but browsers will not load modules from
`file://`, so it needs a local web server. One is included:

```sh
cd baja-racer             # the folder you cloned
python3 serve.py          # then open http://localhost:8080
```

Any static file server works too (`python3 -m http.server 8080`), but `serve.py` also tells the
browser not to cache, so an updated game is never run as a mix of old and new files. If something
that should be there is missing after an update, hard-reload the page (`Ctrl+Shift+R`).

To try it on a phone or tablet on the same network, start it with `python3 serve.py 8080 lan` and
open the address it prints on that device. (From another device over plain http browsers
withhold the audio worklet the engine's sound is computed in, so there it is computed on the
page's main thread: the same sound, but it can crackle when the page is busy. The published
game, and `localhost`, use the worklet.)

Everything is local: three.js is vendored and the textures and models are in `assets/`. No
network access, accounts or external services are needed.

## Controls

| Action            | Keyboard            | Gamepad      |
|-------------------|---------------------|--------------|
| Throttle          | `W` / `↑`           | RT           |
| Brake / reverse   | `S` / `↓`           | LT           |
| Steer             | `A` `D` / `←` `→`   | Left stick   |
| Handbrake         | `Space`             | A / RB       |
| Reset to track    | `R`                 | Y            |
| Restart the race (Proving Ground: back to the start point) | `Backspace` | D-pad up |
| Camera: chase / far chase / low / bumper / helicopter | `C` | X |
| View the truck's left / right side (hold) | `Q` / `E` | Right stick, half way |
| View the truck's front (hold) | `B`, or `Q` + `E` | Right stick, fully over |
| Pause             | `P` / `Esc`         | Back         |
| Mute              | `M`                 |              |
| Headlights: off / low / high / full | `H` | LB      |
| FPS counter + plot| `F`                 |              |
| Suspension gauges | `G`                 |              |
| Slow motion (Proving Ground) | `X`      |              |
| Truck setup (Proving Ground) | `V`      |              |
| Low range, below 10 km/h (Proving Ground) | `L` | D-pad down |
| Switch track (menu)| `T`                |              |
| Time of day (menu) | `L`                |              |

The table shows a QWERTY keyboard. The driving keys (`W` `A` `S` `D`) and the two look keys
beside them (`Q` `E`) go by their position on the keyboard, so on AZERTY they are `Z` `Q` `S` `D`
with `A` and `E`, with nothing to configure; the in-game key list (`CONTROLS`, in the menu and the
pause menu) shows the letters printed on your keyboard. The single-letter commands (`R`, `C`, `P`, `M`, `H`, `F`, `T`, `L`, `B`) go by the
letter printed on the key.

The menu and the pause menu also have switches for sound, the gauges (pause menu), the FPS graph
and full screen, and a `CONTROLS` button that shows the key list.

### Touch screens

On a phone or tablet the game is driven with the thumbs, and shows its controls on the screen as
soon as the screen is touched (a key press or a gamepad takes them away again):

- **Steering**: put your left thumb down anywhere on the left half of the screen and slide it
  sideways. Where it lands is the centre, and how far it slides is how far the wheels turn: about
  a thumb's width for full lock. Slide past that and the centre follows, so turning back answers
  at once.
- **Pedals**, bottom right: `GAS`, `BRAKE` (reverse once stopped) and `HAND BRAKE`. A thumb can
  slide from one to the next without lifting.
- **Buttons** at the top, a picture each: pause, camera, reset to track, headlights; on the Proving Ground also
  truck setup, low range, slow motion and gauges. Restart is in the pause menu.

The side and front views (the look keys) have no touch control.

On a phone the gauges show the wheels, the pedals and the truck's pitch and roll, without the
jump read-out, which has no room there (a tablet has it); a record jump is still announced.

A phone is best held sideways; held upright the game still plays, through a wider lens. Full
screen (where the browser allows it: not Safari on an iPhone) hides the browser's bars and turns
the game on its side by itself on Android. On any phone, the browser's *Add to Home Screen* /
*Install* gives the game an icon of its own and opens it without the browser around it.

The bumper camera sits just ahead of the front bumper, low and bolted to the truck, so it pitches
and rolls with the body. There the look keys turn the view to either side, and the front view
(`B`) becomes the view back from the tail.

Race format: 3 laps against the clock from a standing start, with six checkpoints per lap (bars
across the course on the minimap: yellow for the next one, faint once passed; on the course, a
pair of orange feather flags that ripple and swing in the gusts, one flag after another as each
gust runs downwind). Your
best lap on each track is stored in the browser (localStorage) and replayed as a translucent ghost
truck.

Vulture Pass is a stage instead: one run against the clock from the start gantry to the finish
gantry, with a checkpoint about every kilometre that shows how far ahead of or behind your best
run you are. The HUD counts kilometres instead of laps, your best run is the ghost, and `R` puts
you back on the road where you last were on it. Its map is twice as wide as the others' (3 km
instead of 1.5 km) so that the route can go somewhere rather than fold back on itself; the ground
there is modelled a little more coarsely in exchange.

Picacho Climb is run the same way (one run, the ghost of your best), on the usual map, with its
checkpoints cutting the climb into four parts; the finish screen also gives the height gained.

Four times of day, chosen in the menu: **Golden hour** (default: low warm sun, long shadows),
**Midday**, **Night** (moonlight, stars, and the truck's headlights; the corner boards and the
stakes along the course are reflective and flare up in your beam) and **Dust storm**: a gale
lifting the desert into the air, the sun a pale disk in a brown sky, the view closed down to a few
hundred metres (less in the gusts, more in the lulls), sheets of dust streaming past low over the
ground, your own dust torn off sideways, the flags and windsocks straining, and the wind loud. The
truck does not feel the wind, so lap times stay comparable with the other times of day. Like the
track, changing it reloads the page.

The FPS overlay shows the frame rate, average / 1%-low / worst frame times, the current render
resolution, draw calls and triangles, plus a rolling frame-time plot with 60 and 30 fps guide
lines. Its on/off state is remembered.

## Proving Ground

Free drive starts in the middle of the obstacles, which run west to east in lanes, each with a
name board at its entry and an orange mark on the minimap:

| Lane | Obstacles |
|---|---|
| North | Articulation: eight holes a metre deep, alternately under the left and the right wheels, one wheelbase apart (see below) |
| 1 | Whoops (0.7 m rollers every 9 m), big whoops (1.1 m every 14 m) |
| 2 | Offset bumps (left and right wheels half a wave apart), washboard, speed bumps |
| 3 | Jumps: 1.0 m and 1.7 m kickers, then a 2.6 m tabletop |
| 4 | Three 0.8 m ledges (drop off them one way, climb them the other), diagonal ditches |
| 5 | Side slopes of 20° and 30° |
| 6 | Hill climbs at 25%, 40% and 70%, with open ground beyond for a run-up from either end |
| 7 | Soft sand pit; rock climb (a 12 m ridge that rises in benches, pitches up to about 45%, over a rock garden, two washouts and changing side slope, with boulders to thread between); mud bog; water splash (0.3 m, then 0.8 m deep) |
| East | Skid pad: two marked circles on open ground. Beyond it, a dune field about 160 m by 290 m: dunes up to 7 m high in rows across the wind, with long windward slopes and slip faces of about 35° |

The road round the outside has four corners. Three are banked, at 15°, 20° and 30° (orange on the
minimap, with a name board before each); the fourth is flat, to compare. The banking steepens over
its first few metres from the inside edge, so a fast truck rides high and a slow one can stay low.
The 30° turn can be taken at about 140 km/h, where the flat corner throws the truck off the road.
Behind each crest a slope leads back down, which can be driven too.

The whole lake bed counts as a driving surface, so there is no off-track drag. The boulders on
the rock climb are solid; the small stones and the lumps in its surface are there to drive over. The read-out at the
bottom left has one bar per wheel showing how far its suspension is compressed (the tick is the
ride height). The bar's colour is the load on that wheel: blue when it is carrying little, green
normally, amber when heavily loaded or into the bump stop, red when bottomed out, dimmed when the
wheel is off the ground. Beside them are your brake and throttle, steering and handbrake,
plus air time, the last jump, the highest jump so far on that course (kept between sessions), and
the body's pitch and roll, drawn as a tiny truck from the side and from behind that tilts with it
(amber past 25°, red past 40°) and carries the truck's lamps: tail lamps and the high stop bar
brighten when you brake, the reverse lamps come on in reverse, and the headlights follow `H`
(off, low, high, and full with the roof bar), with the light they throw ahead. `G` shows
or hides it on any course. `X` runs the world at quarter speed so you can watch the suspension
work, `R` puts the truck back on its wheels where it stands, and the look keys work as usual.

The obstacles are entries in the course's `terrain.stamps` list in `js/track.js`; the shapes are
in `js/stamps.js`.

### Truck setup

`V` opens a panel that changes the truck as you drive: spring stiffness, dampers, ride height,
anti-roll bars, engine power, final drive, the share of drive sent to the front wheels, the front
and rear differentials, the stability aid, tyre grip and tyre pressure, plus a few presets (Stock,
Soft, Stiff, Crawler, Sand, Rear-drive). Hover a setting for what it does.

The stock truck carries a stability aid: it straightens itself as soon as it starts to slide, and
wheels spun by the engine keep their side grip, so it puts its power down instead of going
sideways. Switched off (the Rear-drive preset does), wheelspin breaks the driven wheels loose and
the truck slides as far as you drive it to: flat out on full lock it spins, and steering into the
slide holds it, which is how to drift round the skid pad. A slide past about 30° is still reined
in a little, so it can be caught on a keyboard.

A shorter final drive (stock is 3.73 : 1) pulls harder at low speed and climbs better, but the
automatic shifts sooner and the shortest gearing runs out of revs at about 155 km/h; the stock
truck already reaches its top speed, so the gearing only goes shorter. Each differential can be
open (the wheel with less grip, or one in the air, sets the drive for both), limited-slip (stock)
or locked (the drive goes where the grip is, but the axle scrubs and pushes wide in turns).

The articulation lane is where the differentials show. Crawled at walking pace, two diagonally
opposite wheels are over holes at once: the truck rocks onto three wheels and the fourth hangs in
the air (dimmed on the gauges). With open differentials the hanging wheel takes the drive and the
truck stops, on any throttle and in low range too. The stock limited-slip ones get through on
half throttle and stall on a light one. Locked, it walks through on a light throttle. Taken at
speed the truck skims over the holes, so it is the slow way that tells.

`L` shifts the transfer case into low range and back, below 10 km/h (the gear shows as `L1`,
`L2`, ...). Low range multiplies the gearing by 2.72: about 85 km/h at most, and off the throttle
the engine holds the truck near its idle speed, creeping along at about 4 km/h on the flat and
holding it back downhill (12 km/h down the 40 % slopes of the climbs, against 41 km/h in high
range). Reverse does the same backwards (`LR`): it creeps back at about 3 km/h and backs down
that slope at 11 km/h, which is the way off a climb that did not work out. A truck rolling against
its gear, forwards in reverse or backwards in a forward gear, is held to a crawl of about 5 km/h
on that slope; on steeper ones it still gets away, and the brake is what stops it. Trophy trucks do not have one; rock-crawling racers do. It is not part of the setup and
starts off each time the Proving Ground loads.

Tyre pressure is a trade-off: aired down (stock is 22 psi), the tyres float over
the sand pit, the mud bog and the dunes and soak up the washboard, but the truck sits lower,
steers lazily and rolls harder on the lake bed, and below about 14 psi a big hit squashes a tyre
down to its rim (a clank, and a word on screen). Pumped up, the truck rides a little higher and is
sharp on hard ground but digs in where it is soft and feels every bump. The tyres flatten and
bulge where they meet the ground.
The setup is kept between sessions and applies on the Proving Ground only: races always use the
stock truck, so lap times and ghosts stay comparable. So does the truck driving itself behind the
menu, which could not get round with some setups (the autopilot cannot catch the slides of the
Rear-drive one). Extreme settings can roll the truck over;
that is the point of trying them here.

### Sand, mud and water

Three kinds of soft ground, each felt through the wheels and shown in its own way:

- **Dunes** are soft sand too, a little firmer than the pit. With the wind (west to east) you
  climb the long slopes and drop off the slip faces; against it each slip face is a wall of sand
  that wants a run-up, and stopping in a trough can leave you stuck.
- **Soft sand**: the wheels sink a little and the sand has to be ploughed through, most of all at
  low speed (above about 100 km/h the truck skims). Lift off and it stops. More dust than anywhere.
  The surface only undulates gently; the ripples you see are drawn, not driven over.
- **Mud**: half the grip, heavy drag, the truck sits down in it and the wheels spin; from a
  standstill it only crawls out on full throttle. Wet sheen on the ground, clods off the tyres,
  mud spattering up the bodywork, dark tracks leading out.
- **Water**: drag grows with depth and with the square of the speed, so hitting the deep part
  fast is like a wall. The surface reflects the sky and sun, shows the bed in the shallows, and
  rings spread from the wheels; spray flies, and the water rinses mud and dust off the truck.

On Coyote Wash the same three, and a smaller dune field, are part of the race. The dunes there
are worn down to about a third of their height where the course crosses them, so the line rolls
and floats over the crests instead of launching off every slip face. The minimap marks
sand in yellow, mud in brown and water in blue along the course. The pond is 0.3 m deep where you
enter and 0.55 m further on; driving round it means leaving the track.

### Tarmac

Ghost Highway is the one course with a paved road: about 2.2 of its 4.6 km, in two stretches.
The tarmac is a two-lane road 10 m wide down the middle of the course, with dirt shoulders.

- **Grip**: a quarter more than on packed dirt (the tyres are still knobbly off-road tyres), so
  the truck turns in harder and stops in four fifths of the distance; it also rolls freer. The
  suspension is still the desert one: it leans and dives.
- **Where you leave it**, the grip goes with it. The first stretch is closed at the end of a
  170 km/h bend: signs say ROAD CLOSED AHEAD and DETOUR, drums with flashing lamps run down the
  right-hand edge and across the lanes, and behind them barricades, arrow boards, an arrow panel
  and a wall of concrete blocks shut the road. The course swerves off to the left onto dirt; the
  highway carries on behind the wall to where the works stopped. The second stretch is washed
  out at the bottom of the pass: PAVEMENT ENDS, twice, and a barricade on each shoulder.
- **What you see and hear**: almost no dust. A tyre that has really let go (a handbrake turn, a
  spin, a locked wheel, wheelspin from a standstill) smokes and leaves rubber; hard cornering
  does not. For sixty metres or so after the dirt the tyres print the dust they carry. The
  rumble of loose ground gives way to the hum of the tread, and a slide squeals. The paint is
  old: worn, chipped and under the sand in places. At night it shines in the headlights.

A course gets tarmac from `paved: [[from, to], ...]` in its definition (metres along the lap).
The terrain smooths those stretches and marks them in the surface map's fourth channel; the
terrain shader draws the asphalt, `js/scenery.js` the markings, signs, guard rail, poles and
billboard. `spurs: [{ s, len, paved }]` makes the road carry straight on where the course turns
off it: the terrain grades and paves the spur, the scenery closes it. The Proving Ground has none.

They are stamp types with a `surface` (`sandpit`, `mudbog`, `ford`, `dunes`). A stamp is either a
lane in world space (the Proving Ground) or laid along a course (`s0`, `len`, `w`, following its
bends), where `natural: true` gives it a wandering outline instead of straight sides. The terrain keeps a surface
map (`terrain.surf`: sand, mud, water depth) that `vehicle.js` reads per wheel; `js/water.js`
draws the water. Courses without such stamps pay nothing for any of it.

## How it is put together

| File                  | What it does |
|-----------------------|--------------|
| `js/track.js`         | Course definitions (layout, jumps / whoops / dips, paved stretches, landscape parameters), spline centreline (a loop, or a line with two ends for a stage), nearest-point queries |
| `js/terrain.js`       | Procedural 2048² heightfield (hills, ranges and mountains, mesas, dry lake) with the track carved in; 0.75 m cells, or larger ones for a larger map |
| `js/vehicle.js`       | Rigid-body truck: ray-cast suspension, tyre model, chassis contacts, arcade stability aids |
| `js/autopilot.js`     | Centreline-following driver (menu attract mode, headless tests) |
| `js/race.js`          | Laps (or the one run of a stage), checkpoints, splits, records, ghost recording |
| `js/terrainMesh.js`   | GPU geometry-clipmap terrain rendering + far mountains |
| `js/truckModel.js`    | Procedural truck model, livery textures, LED lamps (stop, reverse, dust lights), articulated suspension |
| `js/helicopter.js`    | The film helicopter that follows the truck: model, flight, lights |
| `js/wreckTruck.js`    | Procedural 1940s pickup wreck (dented, rusted) for the scenery's wreck sites |
| `js/train.js`         | The freight trains on the railway out beyond the course: route, embankment, cars, lights |
| `js/dustDevils.js`    | Dust devils wandering across the flats by day |
| `js/vultures.js`      | Vultures circling in thermals by day |
| `js/blowingDust.js`   | Sheets of dust streaming past in a dust storm |
| `js/scenery.js`       | Rocks, cacti, scrub, trees, course markers, start gantry and paddock, windsocks and checkpoint flags in the wind, wreck sites; on tarmac the road markings, signs, guard rail, telegraph poles and billboard |
| `js/props.js`         | Loads the scanned props (boulders, shrub atlas, trees, paddock and wreck clutter) |
| `js/particles.js`     | Dust, spray and mud; at night the truck's lamps light them |
| `js/drawnTruck.js`    | The truck as it is drawn: between two physics steps, so it moves evenly at any frame rate |
| `js/resolution.js`    | Dynamic resolution: how many pixels this machine manages |
| `js/warmUp.js`        | Draws everything once behind the loading screen, so nothing is built during a race |
| `js/presets.js`       | Lighting presets (sun direction and colour, ambient, fog, colour grade, wind) |
| `js/sky.js`, `js/lighting.js` | Painted sky, sun + real-time shadows, sun glare; sky ambient, baked terrain shadows / occlusion, colour grading, shared detail noise |
| `js/stamps.js`        | Proving-ground obstacle shapes, pressed into the terrain (including sand, mud and water) |
| `js/water.js`         | Water surface: sky reflection, depth, rings from the wheels |
| `js/telemetry.js`     | Suspension gauges, air time and jump read-out |
| `js/setupPanel.js`    | Truck setup sliders and presets (Proving Ground) |
| `js/perfMeter.js`     | Optional FPS counter and frame-time plot |
| `js/audio.js`, `js/engineWorklet.js` | Synthesised sound (the wind in gusts, the trains' horns); the engine is a per-sample cross-plane V8 exhaust model (firing order, two banks that fill, saturate and arrive differently, pipe resonances) |
| `js/chaseCamera.js`, `js/input.js`, `js/hud.js`, `js/main.js` | Camera, input, HUD/menus, game loop |
| `js/touch.js`         | On-screen controls for touch screens: steering thumb, pedals, command buttons |
| `manifest.webmanifest`, `assets/icons/` | What a phone needs to put the game on its home screen: name, icon, full screen, landscape |

`track.js`, `terrain.js`, `stamps.js`, `vehicle.js`, `autopilot.js`, `race.js`, `drawnTruck.js` and
`resolution.js` have no DOM or three.js dependencies, so the physics and race logic can be exercised from node.

URL flags: `?track=mesa` / `?track=ridge` / `?track=wash` / `?track=highway` / `?track=pass` / `?track=peak` / `?track=proving` (course), `?light=golden` / `?light=midday` / `?light=night` / `?light=storm` (time of day), `?fps` (show the FPS overlay), `?nomenu` (start
racing immediately), `?touch` (show the touch controls without a touch screen), `?auto` (autopilot drives), `?s=1200` (start at that distance along the lap),
`?aa=0` (disable MSAA).

To add a course, append an entry to `TRACKS` in `js/track.js` (`open: true` makes it a stage).

## Development tools

- `node tools/dev/check.mjs` — physics and terrain regression checks (no browser).
- `node tools/dev/shot.mjs "<url query>" out.png` — screenshot the game in headless Chrome.
- `node tools/dev/map.mjs <course> out.png [pixels] [contour interval]` — draw a course's map
  (relief, lake, soft ground, the route with a mark every kilometre, contour lines if asked) and
  print its length, grades and tightest bends, with contours also a height and grade profile.
- `tools/dev/frametime.js` — frame-cost probe to pass to the screenshot tool.
- `node tools/dev/audio-check.mjs` — offline analysis of the engine sound.
- `tools/props/` — the Blender pipeline for the scanned props.

`CLAUDE.md` and `.claude/skills/` hold the working notes for AI coding sessions on this repo.

## Scenery props

Boulders, stones, shrubs, quiver trees and the paddock clutter (barriers, drums, tyres, covered
cars) are photo-scanned models from Poly Haven, cut down to game size: a boulder is about 1,100
triangles instead of 100,000, with its colour and surface detail re-baked into a texture and a
normal map. Shrubs are too leafy to draw 7,500 times as geometry, so each scanned plant was
rendered side-on into one atlas texture and is drawn as two crossed cut-out quads. Saguaros and
the course furniture are still generated in code. `tools/props/` has the conversion scripts.

Out in the scrub, a few old pickups have been left to rust: two or three per course (eight along
Vulture Pass), each 35 to 100 m off the road where it can be seen from it, none on the Proving
Ground. No CC0 scan of one exists, so the 1940s step-side pickup is built in code
(`js/wreckTruck.js`): lofted cab and hood, fenders swept round the wheels, dents, and a canvas
rust texture in two finishes (rust all over, or faded green gone to rust in patches). It sits on
scanned rusted rims, some with a flat tyre, some corners down where a wheel is gone, and around
it lie loose rims, a tyre, a faded drum, jerrycans and an oil can. You can crash into the truck
and the standing drums. The rims and cans are in `assets/props/wreck.glb`, built with
`PROPS_ONLY=rim_a,rim_b,jerrycan_a,jerrycan_b,oiltin PROPS_GLB=wreck.glb` (see `tools/props/`).

Out beyond the edge of the map a railway winds round the basin (`js/train.js`), and long mixed
freights run on it: three locomotives in a made-up livery, then blocks of boxcars, covered hoppers,
tank cars and double-stacked containers, about 1.2 km of train at 70-90 km/h, one after another in
alternate directions. The route is worked out when a course loads: on a ring of points just
outside the map, each scored by how many places round the course see it, the way through the
best-seen ground that bends least and keeps most to the contours; then the 240-degree stretch of
it seen best. The rails follow the ground, riding over small humps and cutting through crests
(where the train goes out of sight for a moment), and dip into a cutting at both ends, where the
trains come from and go. At night the lead locomotive's headlight and the red light on the last
car glow on the horizon. It is seen best from Picacho Climb and Coyote Wash, least from Vulture
Pass, whose map is twice as wide.

On a hot day there are dust devils: whirlwinds of dust a few hundred metres off, two or three at
a time at midday and fewer at golden hour, born on the flat (a dry lake if there is one), each
drifting downwind for a minute or so before it breaks up, sooner on rough ground. Each is one
open cylinder shaped into a column in its vertex shader (a skirt of dust at the foot, flaring and
leaning downwind above), with spinning, rising dust drawn in its fragment shader
(`js/dustDevils.js`). Turkey vultures circle in thermals near the course, a few to a group, banked
into the turn and rocking on their wings, with more of them over Vulture Pass (`js/vultures.js`).
Neither comes out at night or in a dust storm.

## The helicopter

A film helicopter shadows the truck on every course. It weaves from one side of the course to the
other 40 to 90 m ahead and 20 to 40 m up, so it drifts in and out of the chase camera's view,
banks into its turns, climbs over mesas, and hovers facing the truck when the truck stops. You
hear its rotor when it is close. It is not drawn in the menu or in the Helicopter camera, which
are the views from it.

## Sound

All of it is synthesised as you play; there are no recordings. Besides the engine, the tyres, the
water and the helicopter, the desert has its own wind: it swells, rises in pitch and moves from
ear to ear with the same gusts that run across the course and swing the checkpoint flags, and
in the strongest ones it whistles through the scrub; in a dust storm it roars. The railway has grade crossings for dirt
roads (one every 1.2 kilometres or so, not drawn), and the trains blow their five-chime horns for
each: long, long, short, and a long one held until the crossing. You hear it as from where the
locomotive is, a kilometre or more away: late, by the seconds the sound takes to arrive, mellowed
by the distance, a little higher or lower as the train comes or goes, and answered by an echo off
the basin.

## Sky

The sky is not a photograph: a shader paints it (gradient, sun or moon, clouds, stars and the
Milky Way at night) once when a course loads, into a 4k backdrop and a small copy that lights the
truck. After that it costs nothing per frame. Its horizon takes the fog colour and it goes through
the same tone curve and grade as the rest of the frame, so distant terrain fades into it without
a seam. Each lighting preset in `js/presets.js` carries the sky's colours and cloud cover, so a
new time of day is a few lines of data.

## Lighting

Shadows come from three sources that hand over to each other:

- a real-time shadow map around the truck (truck, nearby scenery);
- a light map baked at load time for the terrain shadowing itself (mesa and ridge shadows) plus a
  broad ambient-occlusion term — the truck and dust dim when they pass through these shadows;
- soft stand-in shadows under cacti, boulders and bushes beyond the real-time area.

At night the moon takes the sun's place in all three, dim and blue. The truck carries one wide
spot light (its light bar), a floodlight hangs over the start line, and the course markers,
corner boards and banners glow faintly so the track can be read beyond the beam. Those local
lights ignore the baked moon shadows, and are bent slightly towards surfaces they only graze so
that flat ground far ahead still catches the beam. The corner boards, the stakes and their tape,
and the Proving Ground's name boards are retroreflective: they send the beam back towards the
truck, so from behind it they shine in their own colour (the sheeting's colour squared, which
keeps its hue through the tone mapping), and an additive glint (one instanced draw call, worked
out in the vertex shader from the beam, and empty where the beam does not reach) gives them the
glow a reflector seems to have.

## Small things that help

- Boulders get fine world-space grain on top of their texture, so they stay crisp close up.
- Shrub cut-outs are made more opaque as they shrink, so far shrubs keep their bulk.
- The truck picks up a film of dust as it covers ground (thicker low down and at the tail), on
  top of the dust painted into its livery. It is reset at each start.
- The sky is dithered, which removes the banding an 8-bit gradient shows at night.
- At night the dust and spray behind the truck glow in its tail, brake and reverse lamps, and dust
  in front of it in the headlights.
- Dust the camera is about to pass through thins out instead of filling the picture.

## Performance

The renderer lowers its internal resolution automatically if the frame rate drops, so it stays
playable on integrated graphics. It raises it again when there is room, but a resolution that
proved too much is left alone for longer each time, and what the machine was found to manage is
remembered for the next course. `?aa=0` turns off multisampling for a little extra headroom.
Every shader, texture and model is drawn once while the loading screen is still up, which takes
a fraction of a second there and saves the first lap its stutters.
On a phone or tablet it never goes below 40% of the screen's own pixel density: a phone saving
power draws 30 frames a second whatever it is given, and lowering further would only blur it.

## Credits and licences

The game is released under the MIT licence (see `LICENSE`). Third-party parts keep their own:

- [three.js](https://threejs.org) r187 — MIT (see `vendor/three/LICENSE`).
- Ground textures from [Poly Haven](https://polyhaven.com), all CC0 (public domain):
  `gravelly_sand`, `sandy_gravel_02`, `worn_rock_natural_01`, `mud_cracked_dry_03` (1k).
- Scenery models from [Poly Haven](https://polyhaven.com/models), all CC0, reduced and re-baked
  for the game: `namaqualand_boulder_02`–`06`, `namaqualand_boulders_01`, `namaqualand_rocks_01`,
  `quiver_tree_01`, `quiver_tree_02`, `dead_quiver_trunk`, `wild_rooibos_bush`,
  `searsia_burchellii`, `othonna_cerarioides`, `shrub_02`, `shrub_03`, `old_tyre`, `Barrel_01`,
  `concrete_road_barrier`, `covered_car`, `rusted_wheel_rim_01`, `rusted_wheel_rim_02`,
  `metal_jerrycan`, `metal_jerrycan_green`, `oil_tin`.
- Everything else (truck, the wrecked pickups, the freight trains, the dust devils and vultures, terrain, sky, cacti, course furniture, sounds) is generated in code. Sponsor
  names on the truck and banners are made up.
