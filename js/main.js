// Baja Dust — boot + game loop.
import * as THREE from 'three';
import { Track, TRACKS, trackById } from './track.js';
import { Terrain } from './terrain.js';
import { Vehicle, SPEC, STOCK_SETUP } from './vehicle.js';
import { DrawnTruck } from './drawnTruck.js';
import { Resolution } from './resolution.js';
import { warmUp } from './warmUp.js';
import { Autopilot } from './autopilot.js';
import { createTerrainMesh } from './terrainMesh.js';
import { setupSky } from './sky.js';
import { LIGHTING, lightingById } from './presets.js';
import { lightUniforms, installGrading } from './lighting.js';
import { createTruck } from './truckModel.js';
import { createScenery } from './scenery.js';
import { loadProps } from './props.js';
import { Dust, lampUniforms } from './particles.js';
import { TyreTracks } from './tyreTracks.js';
import { ChaseCamera } from './chaseCamera.js';
import { Input } from './input.js';
import { TouchControls } from './touch.js';
import { GameAudio } from './audio.js';
import { Race, formatTime, bestLapFor } from './race.js';
import { Hud } from './hud.js';
import { PerfMeter } from './perfMeter.js';
import { Telemetry } from './telemetry.js';
import { createWater } from './water.js';
import { SetupPanel } from './setupPanel.js';
import { createHelicopter } from './helicopter.js';
import { createTrain } from './train.js';
import { createDustDevils } from './dustDevils.js';
import { createVultures } from './vultures.js';
import { createBlowingDust } from './blowingDust.js';
import { stampSurface } from './stamps.js';

const params = new URLSearchParams(location.search);
const DEBUG = { auto: params.has('auto'), nomenu: params.has('nomenu'), cam: (params.get('cam') || '').split(',').filter(Boolean).map(Number), ff: Number(params.get('ff') || 0), s: params.get('s'), freeze: params.has('freeze'), nohud: params.has('nohud') };
const PHYS_DT = 1 / 240;

const canvas = document.getElementById('view');
function fatal(msg) {
  document.getElementById('ui').innerHTML = `<div class="overlay loading"><div class="title">BAJA <em>DUST</em></div><div class="loadmsg" style="max-width:36em;text-align:center;text-transform:none">${msg}</div></div>`;
}
window.addEventListener('unhandledrejection', (e) => fatal(`Something went wrong while loading: ${e.reason?.message || e.reason}`));
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: params.get('aa') !== '0', powerPreference: 'high-performance' });
} catch (err) {
  fatal('This game needs WebGL 2, which this browser or graphics driver does not provide.');
  throw err;
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
// How far the resolution may be lowered. On a phone or tablet not below 40% of the screen's own
// pixel density: where the browser holds the frame rate down (a phone saving power draws 30
// frames a second whatever it is given), lowering never brings the frames back, and without
// that floor the picture would end up a blur a third as sharp for nothing.
const MIN_PIXEL_RATIO = matchMedia('(pointer: coarse)').matches ? Math.min(maxPixelRatio, Math.max(0.55, 0.4 * (window.devicePixelRatio || 1))) : 0.55;
// Changing course or time of day reloads the page: start with as many pixels as this machine was
// found to manage, if it did not manage them all.
const pixelBudget = () => { try { return Number(localStorage.getItem('bajadust.pixels')) || Infinity; } catch { return Infinity; } };
const resolution = new Resolution(maxPixelRatio, MIN_PIXEL_RATIO, Math.sqrt(pixelBudget() / (window.innerWidth * window.innerHeight)));
function keepPixelBudget() {
  try {
    if (resolution.ratio >= maxPixelRatio) localStorage.removeItem('bajadust.pixels');
    else localStorage.setItem('bajadust.pixels', String(Math.round(window.innerWidth * window.innerHeight * resolution.ratio ** 2)));
  } catch { /* storage unavailable */ }
}
function resize() {
  document.documentElement.style.setProperty('--ui-scale', Math.min(1.7, Math.max(0.7, Math.min(window.innerHeight / 760, window.innerWidth / 1180))).toFixed(3));
  renderer.setPixelRatio(resolution.ratio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  // An upright screen (a phone or tablet held that way) gets a wider lens, or the truck would
  // all but fill its width. No change at 6:5 or wider, which is every screen lying on its side.
  camera.zoom = Math.min(1, Math.pow(camera.aspect / 1.2, 0.6));
  camera.updateProjectionMatrix();
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 16000);
resize();
// Resizing wipes the canvas, so once frames are being drawn it is only ever done just before
// drawing one (see frame()); a resize outside that would show as a black frame in Firefox.
let resDirty = false;
addEventListener('resize', () => { resDirty = true; });

// which course: ?track=<id> wins, otherwise the one used last time
const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const trackDef = trackById(params.get('track') || stored('bajadust.track') || TRACKS[0].id);
const track = new Track(trackDef);
const PLAY = !!trackDef.playground;         // proving ground: free drive, no race
const trackList = TRACKS.map((def) => {
  const t = def === trackDef ? track : new Track(def), a = {}, b = {}, play = !!def.playground;
  // The course's shape for its menu card: about 160 points of the centreline and its two lines,
  // and what the road is like between each point and the next (`shade`), which is what tells two
  // courses of the same shape apart: 0 gentle, 1 steep (over 8%), 2 very steep (over 15%),
  // 3 sand, 4 mud, 5 water, 6 tarmac. The grades come from the landscape's formula along the route (a few
  // milliseconds a course), not from a generated terrain.
  const n = t.count, every = Math.ceil(n / 160), outline = [], shade = [];
  const h = play ? null : new Terrain(t).roadProfile();
  const at = t.open ? (i) => Math.max(0, Math.min(n - 1, i)) : (i) => ((i % n) + n) % n;
  const soft = (i) => {
    for (const st of def.terrain.stamps || []) {
      const kind = stampSurface(st);
      if (!kind) continue;
      const inside = st.s0 !== undefined ? i * t.step >= st.s0 && i * t.step <= st.s0 + st.len
        : t.px[i] > st.x0 && t.px[i] < st.x1 && Math.abs(t.pz[i] - st.z) < st.w / 2;
      if (inside) return kind === 'sand' ? 3 : kind === 'mud' ? 4 : 5;
    }
    if (t.paved && t.paved[i] > 0.5) return 6;
    return 0;
  };
  for (let i = 0; i < n; i += every) {
    outline.push([t.px[i], t.pz[i]]);
    if (play) { shade.push(0); continue; }
    let g = 0, c = 0, ground = 0;
    for (let k = i; k < Math.min(i + every, n); k++) { g += Math.abs(h[at(k + 10)] - h[at(k - 10)]) / (20 * t.step); c++; ground = ground || soft(k); }
    shade.push(ground || (g / c > 0.15 ? 2 : g / c > 0.08 ? 1 : 0));
  }
  if (t.open) outline.push([t.px[n - 1], t.pz[n - 1]]);
  t.sample(t.startS, a); t.sample(t.finishS, b);
  const jumps = def.features.filter((f) => f.type === 'jump').map((f) => { const p = t.sample(f.s, {}); return [p.x, p.z]; });
  const whoops = def.features.filter((f) => f.type === 'whoops').map((f) => { const run = []; for (let s = f.s0; s <= f.s1; s += 6) { const p = t.sample(s, {}); run.push([p.x, p.z]); } return run; });
  return {
    id: def.id, name: def.name, blurb: def.blurb, playground: play, length: t.raceLength, best: bestLapFor(def.id),
    outline, shade, jumps, whoops, open: t.open, start: [a.x, a.z, a.tx, a.tz], finish: [b.x, b.z], stamps: play ? def.terrain.stamps : [],
  };
});
// time of day: ?light=<id> wins, otherwise the one used last time
const lightDef = lightingById(params.get('light') || stored('bajadust.light'));
installGrading(renderer, lightDef.grade, lightDef.exposure);
const lightList = Object.values(LIGHTING).map((l) => ({ id: l.id, name: l.name, sel: l === lightDef }));
const hud = new Hud(document.getElementById('ui'), track, trackList, lightList, trackDef);
const perf = new PerfMeter(document.getElementById('ui'));
const telemetry = new Telemetry(document.getElementById('ui'), trackDef.id);
let timeScale = 1;                          // slow motion (proving ground only)
if (params.has('fps') || stored('bajadust.fps') === '1') perf.setVisible(true);
hud.show('loading');
const tick = () => new Promise((r) => setTimeout(r, 0));

async function loadTextures() {
  const loader = new THREE.TextureLoader();
  const out = {};
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  await Promise.all(['sand', 'track', 'rock', 'playa'].flatMap((n) => ['diff', 'nor'].map(async (k) => {
    const t = await loader.loadAsync(`assets/textures/${n}_${k}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(k === 'diff' ? 4 : 2, maxAniso);
    if (k === 'diff') t.colorSpace = THREE.SRGBColorSpace;
    out[n + (k === 'diff' ? 'Diff' : 'Nor')] = t;
  })));
  return out;
}

// ---------------------------------------------------------------------------------------
// world
// ---------------------------------------------------------------------------------------
const terrain = new Terrain(track);
const assets = Promise.all([loadTextures(), setupSky(scene, renderer, lightDef), loadProps(renderer)]);
await terrain.generate(async (f, text) => { hud.setLoading(f * 0.9, text); await tick(); });
await terrain.bakeLight(lightDef.sunDir, async (f) => { hud.setLoading(0.81 + 0.1 * f, 'Casting shadows'); await tick(); });
const [tex, sky, props] = await assets;
const race = new Race(track);
const terrainView = createTerrainMesh(terrain, tex, renderer);
scene.add(terrainView.mesh, terrainView.farMesh);
hud.setLoading(0.93, 'Planting cacti'); await tick();
// (checkpoint flags: not at the line that ends the lap, which has its gantry)
const scenery = createScenery(terrain, track, tex, PLAY ? [] : race.cpS.slice(1), sky, props);
scene.add(scenery.group);
// the film helicopter that shadows the truck (not drawn when the camera is the one aboard it)
const heli = createHelicopter(terrain, lightDef);
scene.add(heli.group);
// a freight train out beyond the course
const train = createTrain(terrain, track, lightDef);
scene.add(train.group);
const devils = createDustDevils(terrain, lightDef);
scene.add(devils.group);
const vultures = createVultures(terrain, track, lightDef);
scene.add(vultures.group);
const blowing = createBlowingDust(lightDef);
scene.add(blowing.group);
hud.setLoading(0.98, 'Warming up the engine'); await tick();

const vehicle = new Vehicle(terrain);
vehicle.colliders = scenery.colliders;
// the truck as it is drawn, between two physics steps: everything that is looked at goes by `seen`
const drawn = new DrawnTruck(vehicle), seen = drawn.truck;
// setup panel: free drive only, so times on the race courses are always set with the stock truck
const setupPanel = PLAY ? new SetupPanel(document.getElementById('ui'), (s) => { vehicle.applySetup(s); hud.setCustomSetup(!setupPanel.isStock); }) : null;
// (the truck setup applies to free drive; behind the menu the autopilot drives the stock truck,
// which it can get round the loop: it cannot catch the slides of a rear-drive setup with no aid)
if (setupPanel) hud.setCustomSetup(!setupPanel.isStock);
const truck = createTruck({ night: lightDef.night });
// headlights: 0 off, 1 low, 2 high, 3 full (with the roof bar). H steps through them.
const HEADLIGHT_NAMES = ['OFF', 'LOW', 'HIGH', 'FULL'];
const hornTo = new THREE.Vector3(), hornRight = new THREE.Vector3();
let beam = null, headlightLevel = 2;
function setHeadlights(level) {
  headlightLevel = level;
  truck.setHeadlights(level);
  telemetry.setHeadlights(level);
  if (!beam) return;
  const L = lightDef.headlights.levels[level];
  // "off" dims the beam to nothing rather than removing it: taking a light out of the scene would recompile every shader
  beam.intensity = L ? L.intensity : 0;
  if (L) { beam.distance = L.distance; beam.angle = L.angle; beam.target.position.set(0, L.aim[0], L.aim[1]); }
}
if (lightDef.headlights) {
  // one wide spot from the roof bar, aimed at the ground some way ahead; it rides with the truck
  const h = lightDef.headlights;
  beam = new THREE.SpotLight(new THREE.Color().fromArray(h.color), 0, 100, 0.5, h.penumbra, h.decay);
  beam.position.set(0, 1.2, 0.9);
  truck.group.add(beam, beam.target);
  setHeadlights(headlightLevel);
  scenery.setLamp(beam);
}

// At night the tail lamps throw a red pool on the ground behind the truck, stronger under braking.
// It is a flat additive patch laid on the terrain (a real light would cost every pixel on screen).
let rearGlow = null, rearGlowLevel = 0;
if (lightDef.night) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g2 = c.getContext('2d'), grad = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,0.45)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g2.fillStyle = grad; g2.fillRect(0, 0, 64, 64);
  rearGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(c), color: 0xff2408, blending: THREE.AdditiveBlending, transparent: true, opacity: 0,
    depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }));
  rearGlow.renderOrder = 4;
  scene.add(rearGlow);
}
const _gn = { x: 0, y: 1, z: 0 }, _gup = new THREE.Vector3(0, 1, 0), _gv = new THREE.Vector3();
function updateRearGlow(dt) {
  const fx = seen.R[2], fz = seen.R[8], fl = Math.hypot(fx, fz) || 1;
  const x = seen.pos.x - (fx / fl) * 4.4, z = seen.pos.z - (fz / fl) * 4.4, y = terrain.heightAt(x, z);
  const n = terrain.normalAt(x, z, _gn);
  rearGlow.position.set(x, y + 0.06, z);
  rearGlow.quaternion.setFromUnitVectors(_gup, _gv.set(n.x, n.y, n.z));
  rearGlowLevel += ((seen.brake > 0.05 ? 1 : 0) - rearGlowLevel) * Math.min(1, 12 * dt);
  // fades as the tail lifts away from the ground (jumps, crests)
  const near = Math.max(0, 1 - Math.max(0, seen.pos.y - SPEC.cgHeight - y - 0.4) / 2.5) * Math.max(0, seen.upY);
  rearGlow.material.opacity = (0.2 + 0.55 * rearGlowLevel) * near;
  rearGlow.scale.setScalar(5.5 + 2.5 * rearGlowLevel);
}
// The truck's lamps light the dust and the spray it throws up (js/particles.js): at night only, by
// day they would not show.
function updateLampLight() {
  const u = lampUniforms, R = seen.R, L = truck.rearLights;
  seen.localToWorld(L.lampX, L.lampY, L.lampZ, u.uRear.value[0]);
  seen.localToWorld(-L.lampX, L.lampY, L.lampZ, u.uRear.value[1]);
  u.uRearDir.value.set(-R[2], -R[5], -R[8]);
  // red, swelling with the brakes as the pool on the ground does, and the white of the reverse lamps
  const red = 0.3 + 1.1 * rearGlowLevel, white = vehicle.gear < 0 ? 0.9 : 0;
  u.uRearColor.value.setRGB(red + white, red * 0.07 + white * 0.9, red * 0.02 + white * 0.72);
  beam.getWorldPosition(u.uBeam.value);
  u.uBeamDir.value.copy(beam.target.getWorldPosition(_gv)).sub(u.uBeam.value).normalize();
  u.uBeamCos.value = Math.cos(beam.angle);
  u.uBeamColor.value.copy(beam.color).multiplyScalar(beam.intensity * 0.012);
}
scene.add(truck.group);
const ghostTruck = createTruck({ ghost: true, materials: truck.materials });
ghostTruck.group.visible = false;
scene.add(ghostTruck.group);
const dust = new Dust(scene, { lamps: lightDef.night });
dust.sunVis = (x, z) => terrain.sunVisAt(x, z);
// soft ground: water sheets, spray and thrown mud
const water = createWater(terrain, terrainView.surfTex, lightDef);
if (water) scene.add(water.group);
const splash = terrain.surf ? Dust.splash(scene, lightDef.night ? 0.22 : 1, lightDef.night) : null;
if (splash) splash.sunVis = dust.sunVis;
const softState = {};
let mudLevel = 0, rippleTimer = 0;
dust.material.uniforms.uColor.value.fromArray(lightDef.dustLit);
if (lightDef.dustPale) dust.material.uniforms.uColorPale.value.fromArray(lightDef.dustPale);
else dust.material.uniforms.uColorPale.value.fromArray(lightDef.dustLit).lerp(new THREE.Color(0.9, 0.86, 0.78), 0.55);
dust.material.uniforms.uColorShade.value.fromArray(lightDef.dustShade);
dust.windK = lightDef.dustDrift ?? 1;
const tyreTracks = new TyreTracks(scene, terrain);
if (lightDef.trackMarks) tyreTracks.material.uniforms.uColor.value.fromArray(lightDef.trackMarks);
const chase = new ChaseCamera(camera, terrain);
const input = new Input();
input.onLabels = (labels) => hud.setKeyLabels(labels);      // show Z Q S D on AZERTY, and so on
hud.setKeyLabels(input.labels);
// On-screen controls: there while the screen is what the player drives with (?touch forces that,
// for looking at them without a touch screen). `touch` on the page says so to the style sheet,
// which moves what would lie under the thumbs and swaps key captions for buttons.
const touch = new TouchControls(hud.hud, input, PLAY);
if (params.has('touch')) input.device = 'touch';
let touchUi = null;
function syncTouch() {
  const on = input.device === 'touch';
  if (on !== touchUi) {
    touchUi = on;
    document.documentElement.classList.toggle('touch', on);
    hud.fitMenu();                // (the foot of the menu's card is not the same height for keys as for thumbs)
  }
  touch.show(on && mode === 'race');
}
const audio = new GameAudio();
const autopilot = new Autopilot(track, trackDef.autopilot);

// ---------------------------------------------------------------------------------------
// game state
// ---------------------------------------------------------------------------------------
let mode = 'menu';            // menu | race | paused | finished
const ghostPose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
let ghostVisible = false;
let prevImpact = 0, prevHit = 0, wasAir = 0, prevRim = 0, rimNote = 0;
const smp = {};

let dustLevel = 0.2;                        // dust film on the truck's paint: builds up with distance
function placeOnGrid(s = track.gridS) {
  dustLevel = 0.2; mudLevel = 0; truck.setDust(dustLevel, mudLevel);
  if (splash) splash.clear();
  track.sample(s, smp);
  vehicle.reset(smp.x, smp.z, Math.atan2(smp.tx, smp.tz));
  telemetry.cancelJump();
  autopilot.hint = -1;
  chase.reset();
  dust.clear();
  tyreTracks.cut();
}

function toMenu() {
  mode = 'menu';
  race.resetState();
  placeOnGrid(DEBUG.s != null ? Number(DEBUG.s) : 40);
  hud.setRecords(race);
  setSlowMotion(false); telemetry.setVisible(false); syncToggles();
  if (setupPanel) { setupPanel.setVisible(false); vehicle.applySetup(STOCK_SETUP); vehicle.setLowRange(false); }
  hud.show('menu'); hud.showHud(false);
  ghostTruck.group.visible = false;
  chase.mode = 0;
}

function setSlowMotion(on) {
  timeScale = on ? 0.25 : 1;
  telemetry.setSlow(on);
}

function startRace() {
  audio.start();
  mode = 'race';
  setSlowMotion(false);
  hud.show(null); hud.showHud(!DEBUG.nohud);
  if (PLAY) {
    // free drive: start in the middle of the obstacles, no countdown, with the truck as set up
    // (before placing it: the ride height decides how high it is put down)
    vehicle.applySetup(setupPanel.values);
    if (DEBUG.s != null) placeOnGrid(Number(DEBUG.s));
    else {
      const [x, z, deg] = trackDef.spawn;
      placeOnGrid();
      vehicle.reset(x, z, (deg * Math.PI) / 180);
    }
    race.startFree();
    telemetry.setVisible(!DEBUG.nohud); syncToggles();
    hud.message('FREE DRIVE', 'no clock: go anywhere', 2.4, 'small');
    return;
  }
  placeOnGrid(DEBUG.s != null ? Number(DEBUG.s) : undefined);
  race.startCountdown();
  hud.message('', '', 0);
}

function resetToTrack() {
  if (PLAY) {
    // back on its wheels where it stands (or at the start point if it has left the map)
    const p = vehicle.pos;
    if (isFinite(p.x + p.z) && terrain.inBounds(p.x, p.z, 40)) vehicle.reset(p.x, p.z, Math.atan2(vehicle.R[2], vehicle.R[8]));
    else vehicle.reset(trackDef.spawn[0], trackDef.spawn[1], (trackDef.spawn[2] * Math.PI) / 180);
    telemetry.cancelJump();
    chase.reset(); tyreTracks.cut();
    hud.message('RESET', '', 0.9, 'small');
    return;
  }
  track.sample(race.lastSafeS, smp);
  vehicle.reset(smp.x, smp.z, Math.atan2(smp.tx, smp.tz));
  telemetry.cancelJump();
  race.hint = -1; autopilot.hint = -1;
  chase.reset(); tyreTracks.cut();
  hud.message('RESET', '', 0.9, 'small');
}

// Changing course reloads the page on the other track: the whole landscape is regenerated anyway.
function selectTrack(id) {
  if (id === track.id) return;
  try { localStorage.setItem('bajadust.track', id); } catch { /* ignore */ }
  hud.show('loading'); hud.setLoading(0, 'Loading ' + trackById(id).name);
  const url = new URL(location.href);
  url.searchParams.set('track', id);
  location.assign(url);
}

// Same for the time of day: sky, baked shadows and colours are all rebuilt
function selectLighting(id) {
  if (id === lightDef.id) return;
  try { localStorage.setItem('bajadust.light', id); } catch { /* ignore */ }
  hud.show('loading'); hud.setLoading(0, LIGHTING[id].name);
  const url = new URL(location.href);
  url.searchParams.set('light', id);
  location.assign(url);
}

// The switches of the touch menus (sound, gauges, FPS, full screen) show what is on.
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
const syncToggles = () => hud.setToggles({ sound: !audio.muted, gauges: telemetry.visible, fps: perf.visible, full: isFullscreen() });
function toggleMute() { audio.start(); audio.setMuted(!audio.muted); syncToggles(); }
function toggleFullscreen() {
  const d = document, e = d.documentElement;
  if (isFullscreen()) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
  const request = e.requestFullscreen || e.webkitRequestFullscreen;
  if (!request) return;
  // a phone held upright: the game turns on its side by itself, where the browser can do that
  Promise.resolve(request.call(e)).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
}
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, syncToggles);

hud.onAction = (act) => {
  if (act.startsWith('track:')) selectTrack(act.slice(6));
  else if (act.startsWith('light:')) selectLighting(act.slice(6));
  else if (act === 'start' || act === 'restart') startRace();
  else if (act === 'resume') { mode = 'race'; hud.show(null); }
  else if (act === 'menu') toMenu();
  else if (act === 'clear') { race.clearRecords(); hud.setRecords(race); }
  else if (act === 'mute') toggleMute();
  else if (act === 'gauges') { telemetry.toggle(); syncToggles(); }
  else if (act === 'fps') { perf.toggle(); syncToggles(); }
  else if (act === 'fullscreen') toggleFullscreen();
};

function handleKeys() {
  // the CONTROLS panel is open: the keys close it and do nothing else
  if (hud.controlsOpen) { if (input.hit('Escape', 'Enter', 'NumpadEnter', 'Backspace', 'KeyP')) hud.showControls(false); return; }
  if (input.hit('KeyM')) { toggleMute(); hud.message(audio.muted ? 'SOUND OFF' : 'SOUND ON', '', 0.8, 'small'); }
  if (input.hit('KeyF')) { perf.toggle(); syncToggles(); }
  if (input.hit('KeyH')) { setHeadlights((headlightLevel + 1) % 4); hud.message('HEADLIGHTS ' + HEADLIGHT_NAMES[headlightLevel], '', 0.8, 'small'); }
  if (mode === 'menu') {
    if (input.hit('Enter', 'NumpadEnter')) startRace();
    if (input.hit('KeyT')) selectTrack(TRACKS[(TRACKS.indexOf(trackDef) + 1) % TRACKS.length].id);
    if (input.hit('KeyL')) { const ids = Object.keys(LIGHTING); selectLighting(ids[(ids.indexOf(lightDef.id) + 1) % ids.length]); }
  } else if (mode === 'race') {
    // start again from the grid (free drive: from the start point). Backspace: out of the way of
    // the driving keys, and the same key on every keyboard layout
    if (input.hit('Backspace')) { startRace(); return; }
    if (input.hit('KeyP', 'Escape')) { mode = 'paused'; hud.show('pause'); }
    if (input.hit('KeyR') && (race.state === 'racing' || PLAY)) resetToTrack();
    if (input.hit('KeyG')) { telemetry.toggle(); syncToggles(); }
    if (input.hit('KeyV')) {
      if (setupPanel) setupPanel.toggle();
      else hud.message('TRUCK SETUP', 'on the Proving Ground only', 1.6, 'small');
    }
    if (input.hit('KeyL', 'PadLow')) {
      if (!PLAY) hud.message('LOW RANGE', 'on the Proving Ground only', 1.6, 'small');
      else if (Math.abs(vehicle.speed) > 3) hud.message('LOW RANGE', 'slow down below 10 km/h to shift', 1.4, 'small');
      else {
        vehicle.setLowRange(!vehicle.lowRange);
        hud.message(vehicle.lowRange ? 'LOW RANGE' : 'HIGH RANGE', vehicle.lowRange ? 'crawls, climbs, holds the truck back downhill' : '', 1.4, 'small');
      }
    }
    if (PLAY && input.hit('KeyX')) { setSlowMotion(timeScale === 1); hud.message(timeScale === 1 ? 'NORMAL SPEED' : 'SLOW MOTION', '', 0.9, 'small'); }
    if (input.hit('KeyC')) { chase.nextMode(); hud.message(chase.modeName.toUpperCase(), '', 0.8, 'small'); }
  } else if (mode === 'paused') {
    if (input.hit('Backspace')) startRace();
    else if (input.hit('KeyP', 'Escape', 'Enter')) { mode = 'race'; hud.show(null); }
  } else if (mode === 'finished') {
    if (input.hit('Enter', 'NumpadEnter', 'Backspace')) startRace();
    if (input.hit('Escape')) toMenu();
    if (input.hit('KeyC')) chase.nextMode();
  }
}

function handleRaceEvents() {
  for (const ev of race.events) {
    if (ev.type === 'count') { hud.message(String(ev.n), '', 0.8, 'count'); audio.beep(440, 0.16); }
    else if (ev.type === 'go') { hud.message('GO!', '', 1.0, 'go'); audio.beep(880, 0.5, 0.24); }
    else if (ev.type === 'checkpoint') {
      if (ev.delta != null) hud.message(formatTime(ev.time), formatTime(ev.delta, true), 1.8, 'small ' + (ev.delta <= 0 ? 'good' : 'bad'));
      else hud.message(formatTime(ev.time), 'CHECKPOINT', 1.4, 'small');
      audio.beep(660, 0.08, 0.1);
    } else if (ev.type === 'lap') {
      const sub = ev.best ? 'NEW BEST LAP' : ev.delta != null ? formatTime(ev.delta, true) : '';
      if (ev.lap < race.laps) hud.message(`LAP ${ev.lap}  ${formatTime(ev.time)}`, sub, 2.6, 'small ' + (ev.best ? 'good' : 'bad'));
      audio.beep(990, 0.12, 0.14);
    } else if (ev.type === 'finish') {
      mode = 'finished';
      hud.setResults(ev, race);
      hud.show('finish');
      autopilot.hint = -1;
    }
  }
  race.events.length = 0;
}

const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: true };
function currentInput(dt) {
  const player = input.update(dt);
  if (mode === 'menu' || mode === 'finished') {
    const auto = autopilot.update(vehicle);
    // a stage has an end: in the menu, the truck that has driven it all starts over
    if (mode === 'menu' && autopilot.done && Math.abs(vehicle.speed) < 0.5) placeOnGrid(40);
    return auto;
  }
  if (race.state === 'countdown') { IDLE.steer = player.steer; return IDLE; }
  if (DEBUG.auto) return autopilot.update(vehicle);
  return player;
}

function effects(dt) {
  // the truck is heard only in a race, as its engine and tyres are (not driving itself behind the menu)
  const heard = mode === 'race' || mode === 'finished';
  dust.emitFromVehicle(seen, dt);
  // landings and crashes
  if (vehicle.impact > 0.9 && prevImpact <= 0.9) {
    if (heard) audio.thump(vehicle.impact / 3);
    if (wasAir > 0.2) for (const w of seen.wheels) if (w.contact) dust.burst(w.cx, w.cy, w.cz, Math.min(1.5, vehicle.impact / 2));
  }
  if (vehicle.hit > 2 && prevHit <= 2) {
    if (heard) audio.thump(vehicle.hit / 12);
    dust.burst(seen.pos.x, seen.pos.y - 0.6, seen.pos.z, 1);
  }
  // aired-down tyres squashed to the rim (Proving Ground setups only): a clank, and now and then a word
  rimNote = Math.max(0, rimNote - dt);
  if (vehicle.rimHit > 0.08 && prevRim <= 0.08) {
    if (heard) audio.rim(vehicle.rimHit / 0.3);
    if (vehicle.rimHit > 0.15 && rimNote === 0) { hud.message('RIM HIT', 'not enough air in the tyres for that', 1.4, 'small bad'); rimNote = 5; }
  }
  prevImpact = vehicle.impact; prevHit = vehicle.hit; prevRim = vehicle.rimHit;
  if (vehicle.airTime > 0) wasAir = vehicle.airTime; else if (vehicle.impact < 0.2) wasAir = 0;
  dust.update(dt);
  tyreTracks.update(dt, seen);
  // about 5 km of driving takes the paint from lightly dusted to caked
  if (vehicle.groundedWheels > 0 && dustLevel < 1) dustLevel = Math.min(1, dustLevel + (Math.abs(vehicle.speed) * dt) / 7000);
  if (splash) {
    splash.emitSoft(seen, dt, softState, (s) => { if (heard) audio.splash(s); });
    splash.update(dt);
    if (water) water.update(dt);          // (a course can have soft ground or tarmac and no pool)
    let wet = 0, mud = 0, wx = 0, wz = 0, nw = 0;
    for (const w of seen.wheels) if (w.contact) { mud += w.mud * (w.spinning ? 2.5 : 1); if (w.water > 0.04) { wet += w.water; wx += w.cx; wz += w.cz; nw++; } }
    const sp = Math.abs(vehicle.speed);
    // mud cakes on within a few truck lengths of churning; water rinses mud and dust off again
    mudLevel = Math.min(1, mudLevel + mud * (0.04 + sp * 0.012) * dt);
    if (nw) { const rinse = Math.min(1, wet) * (0.15 + sp * 0.03) * dt; mudLevel = Math.max(0, mudLevel - rinse); dustLevel = Math.max(0.05, dustLevel - rinse); }
    // rings spreading from where the truck wades
    rippleTimer -= dt;
    if (water && nw && sp > 0.6 && rippleTimer <= 0) { water.ripple(wx / nw, wz / nw, Math.min(0.5, 0.12 + sp * 0.02)); rippleTimer = 0.22; }
  }
  truck.setDust(dustLevel, mudLevel);
}

function safety() {
  const p = vehicle.pos;
  const out = !terrain.inBounds(p.x, p.z, 30);
  if (vehicle.upsideDownTime > 2.2 || out || !isFinite(p.x + p.y + p.z)) {
    if (mode === 'race' && (race.state === 'racing' || PLAY)) resetToTrack();
    else { placeOnGrid(race.lastSafeS); }
  }
}

// ---------------------------------------------------------------------------------------
// loop
// ---------------------------------------------------------------------------------------
let last = performance.now(), acc = 0;
const camFocus = new THREE.Vector3();

function debugCamera() {
  // game.debug.world = [x, y, z, lookX, lookY, lookZ] pins the camera in world coordinates
  if (DEBUG.world) { camera.position.fromArray(DEBUG.world); camera.lookAt(DEBUG.world[3], DEBUG.world[4], DEBUG.world[5]); return; }
  const c = DEBUG.cam, o = new THREE.Vector3(), t = new THREE.Vector3();
  seen.localToWorld(c[0], c[1], c[2], o);
  o.y = Math.max(o.y, terrain.heightAt(o.x, o.z) + 0.25);
  seen.localToWorld(c[3] || 0, c[4] || 0, c[5] || 0, t);
  camera.position.copy(o); camera.lookAt(t);
}

function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = (now - last) / 1000; last = now;
  const dt = Math.min(0.05, Math.max(0.001, rawDt));
  input.pollPad();
  handleKeys();
  syncTouch();

  if (mode !== 'paused' && !DEBUG.freeze) {
    const inp = currentInput(dt);
    const sdt = dt * timeScale;                 // the world's clock; the camera and controls keep real time
    acc += sdt;
    while (acc >= PHYS_DT) {
      drawn.beforeStep();
      vehicle.step(PHYS_DT, inp);
      acc -= PHYS_DT;
    }
    safety();
    drawn.update(acc / PHYS_DT);
    if (mode !== 'menu') { race.update(sdt, vehicle, seen); handleRaceEvents(); }
    effects(sdt);
    if (telemetry.update(seen, terrain, mode === 'race' && !DEBUG.auto, inp)) hud.message('HIGHEST JUMP', telemetry.best.h.toFixed(1) + ' m', 1.8, 'small good');
  } else { input.update(dt); drawn.update(acc / PHYS_DT); }

  truck.update(seen, mode === 'paused' || DEBUG.freeze ? 0 : dt * timeScale);
  if (rearGlow) { updateRearGlow(dt); updateLampLight(); }
  // the truck dims when it drives into a mesa's baked shadow
  {
    const vis = terrain.sunVisAt(seen.pos.x, seen.pos.z);
    lightUniforms.uSunVis.value += (vis - lightUniforms.uSunVis.value) * Math.min(1, 10 * dt);
    scene.environmentIntensity = lightDef.envIntensity * (0.62 + 0.38 * lightUniforms.uSunVis.value);
  }

  // ghost of the best lap
  ghostVisible = mode === 'race' && race.state === 'racing' && race.ghostPose(race.lapTime, ghostPose);
  if (ghostVisible) {
    const g = ghostTruck.group;
    g.position.set(ghostPose.x, ghostPose.y, ghostPose.z);
    g.quaternion.set(ghostPose.qx, ghostPose.qy, ghostPose.qz, ghostPose.qw);
    const d = g.position.distanceTo(truck.group.position);
    g.visible = d > 4.5;
  } else ghostTruck.group.visible = false;

  // camera
  if (DEBUG.cam.length >= 3) debugCamera();
  else if (mode === 'menu') {
    // the helicopter shot, swinging wide and framed for the menu
    chase.lookTarget = 0;
    chase.helicopter(dt, seen, { drift: 0.95, offset: 0.11 });
  } else { chase.lookTarget = input.state.look; chase.update(dt, seen); }
  truck.setCameraOnNose(mode !== 'menu' && chase.onBumper && DEBUG.cam.length < 3);

  terrainView.update(camera.position);
  scenery.update(camera.position, mode === 'paused' ? 0 : dt * timeScale);
  // centre the shadow map a little ahead of the truck, in the direction the camera looks
  camera.getWorldDirection(camFocus);
  camFocus.y = 0; camFocus.normalize().multiplyScalar(lightDef.shadowRange * 0.55).add(truck.group.position);
  sky.update(camFocus, camera);

  if (mode !== 'menu' && !DEBUG.nohud) hud.update(dt, seen, race, ghostVisible ? ghostPose : null);
  else if (mode === 'menu') hud.tickMessage(dt);
  // the helicopter flies on in every mode; it is hidden in the menu and in the helicopter camera,
  // which are filmed from it
  const aboard = mode === 'menu' || chase.modeName === 'Helicopter';
  if (mode !== 'paused' && !DEBUG.freeze) { heli.update(dt * timeScale, seen); train.update(dt * timeScale); }
  devils.update(mode === 'paused' ? 0 : dt * timeScale, camera);
  if (mode !== 'paused') vultures.update(dt * timeScale);
  blowing.update(mode === 'paused' ? 0 : dt * timeScale, camera);
  heli.group.visible = !aboard || DEBUG.cam.length >= 3;
  const hearing = mode === 'race' || mode === 'finished';
  const gust = scenery.gustAt(camera.position.x, camera.position.z);
  audio.update(seen, hearing, aboard ? 9 : heli.group.position.distanceTo(camera.position), gust, (lightDef.wind ?? 1) * (lightDef.windVolume ?? 1));
  // in a dust storm the gusts thicken the air and the lulls let the view open out
  if (lightDef.fogGust && scene.fog) scene.fog.density = lightDef.fogDensity * (1 + lightDef.fogGust * (gust - 0.85));
  // the train's horn: from where the locomotive is, pitched by its speed towards or away from us
  while (train.horns.length) {
    const h = train.horns.shift();
    if (!hearing) continue;
    hornTo.set(h.x - camera.position.x, h.y - camera.position.y, h.z - camera.position.z);
    const d = hornTo.length();
    hornTo.divideScalar(d);
    const toward = -(h.vx * hornTo.x + h.vz * hornTo.z);
    audio.horn(d, hornRight.setFromMatrixColumn(camera.matrixWorld, 0).dot(hornTo), 343 / (343 - toward), h.blasts);
  }
  // A change of resolution decided at the end of the last frame is applied here, before drawing:
  // resizing a canvas wipes it, and Firefox presents that wiped canvas as a black frame if
  // nothing is drawn after the resize within the same frame.
  if (resDirty) { resDirty = false; resize(); hud.fitMenu(); }
  renderer.render(scene, camera);
  input.endFrame();
  {
    const ri = renderer.info.render;
    perf.sample(rawDt * 1000, { pixelRatio: resolution.ratio, width: canvas.width, height: canvas.height, calls: ri.calls, triangles: ri.triangles });
  }

  // dynamic resolution (applied just before the next frame is drawn)
  if (resolution.frame(rawDt, document.hasFocus() && mode !== 'paused')) { resDirty = true; keepPixelBudget(); }
  window.__frames = (window.__frames || 0) + 1;
}

// first interaction unlocks audio
addEventListener('pointerdown', () => audio.start(), { once: true });
addEventListener('keydown', () => audio.start(), { once: true });
// (Safari on a phone lets sound start when a finger lifts, not when it lands, and stops it
// when the page is left for a call or another app: a tap sets it going again)
for (const ev of ['pointerup', 'touchend']) addEventListener(ev, () => audio.start());
document.addEventListener('visibilitychange', () => {
  // the frame loop stops in a hidden tab, so nothing would fade the sound out: stop it outright
  audio.setHidden(document.hidden);
  if (document.hidden && mode === 'race') { mode = 'paused'; hud.show('pause'); }
});

await warmUp(renderer, scene, camera);
syncTouch(); syncToggles();
toMenu();
if (DEBUG.nomenu) startRace();
for (let i = 0; i < DEBUG.ff * 240; i++) {
  const inp = mode !== 'race' || DEBUG.auto ? autopilot.update(vehicle) : IDLE;
  if (mode !== 'menu') { race.update(PHYS_DT, vehicle); handleRaceEvents(); }
  vehicle.step(PHYS_DT, race.state === 'countdown' ? IDLE : inp);
}
window.game = { input, touch, perf, telemetry, setupPanel, audio, heli, train, devils, vultures, blowing, truck, vehicle, seen, resolution, track, terrain, camera, renderer, scene, scenery, race, chase, dust, autopilot, startRace, toMenu, debug: DEBUG };
window.__ready = true;
requestAnimationFrame(frame);
