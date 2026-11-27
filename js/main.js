import * as THREE from 'three';
import { Track } from './track.js';
import { Terrain } from './terrain.js';
import { Vehicle } from './vehicle.js';
import { Autopilot } from './autopilot.js';
import { createTerrainMesh } from './terrainMesh.js';
import { setupSky } from './sky.js';
import { createTruck } from './truckModel.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.3, 16000);

async function loadTextures() {
  const loader = new THREE.TextureLoader();
  const names = ['sand', 'track', 'rock', 'playa'];
  const out = {};
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  await Promise.all(names.flatMap((n) => ['diff', 'nor'].map(async (k) => {
    const t = await loader.loadAsync(`assets/textures/${n}_${k}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (k === 'diff') t.colorSpace = THREE.SRGBColorSpace;
    out[n + (k === 'diff' ? 'Diff' : 'Nor')] = t;
  })));
  return out;
}

const track = new Track();
const terrain = new Terrain(track);
const [tex, sky] = await Promise.all([loadTextures(), setupSky(scene, renderer), terrain.generate()]);
const tm = createTerrainMesh(terrain, tex, renderer);
scene.add(tm.mesh, tm.farMesh);

const vehicle = new Vehicle(terrain);
const s0 = Number(params.get('s') ?? track.length - 14);
const st = track.sample(s0);
vehicle.reset(st.x, st.z, Math.atan2(st.tx, st.tz));
const truck = createTruck();
scene.add(truck.group);
const ap = new Autopilot(track);

// fast-forward
const ff = Number(params.get('ff') || 0);
for (let i = 0; i < ff * 240; i++) vehicle.step(1 / 240, params.get('auto') ? ap.update(vehicle) : { handbrake: true });

const camSpec = (params.get('cam') || '').split(',').map(Number);
function placeCamera() {
  const p = vehicle.pos;
  if (camSpec.length >= 3) {
    // offset in the truck's frame: left, up, forward
    const o = new THREE.Vector3();
    vehicle.localToWorld(camSpec[0], camSpec[1], camSpec[2], o);
    camera.position.copy(o);
    const gy = terrain.heightAt(o.x, o.z) + 0.3;
    if (camera.position.y < gy) camera.position.y = gy;
    const t = new THREE.Vector3();
    vehicle.localToWorld(camSpec[3] || 0, camSpec[4] || 0, camSpec[5] || 0, t);
    camera.lookAt(t);
  } else {
    const o = new THREE.Vector3();
    vehicle.localToWorld(0, 2.4, -7.5, o);
    camera.position.copy(o);
    camera.lookAt(p.x, p.y + 0.8, p.z);
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!params.get('freeze')) {
    const steps = Math.max(1, Math.round(dt * 240));
    for (let i = 0; i < steps; i++) vehicle.step(1 / 240, params.get('auto') ? ap.update(vehicle) : { handbrake: true });
  }
  truck.update(vehicle);
  placeCamera();
  tm.update(camera.position);
  sky.update(truck.group.position);
  renderer.render(scene, camera);
  window.__frames = (window.__frames || 0) + 1;
  requestAnimationFrame(frame);
}
window.game = { vehicle, track, terrain, camera, renderer, scene };
window.__ready = true;
requestAnimationFrame(frame);
addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
});
