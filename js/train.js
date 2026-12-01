// A freight train out beyond the course, a kilometre or two away: a line on a low embankment that
// winds round the basin through the lowest ground just outside the map (graded gently, so it runs
// on fills over the dips, and dipping into cuttings at both ends, where the trains come from and
// go), and a long mixed freight on it, three
// locomotives and some sixty cars, rolling along at 70-90 km/h. Trains come one after another in
// alternate directions, a different one each time; one is already on its way when a course loads.
// At night the lead locomotive's headlight and ditch lights glow, and a red light marks the end.
// The line has a grade crossing every 1.2 kilometres or so (dirt roads out in the desert, not
// drawn), and a train blows its horn for each one; `horns` queues the calls for the sound.
//
// Everything is far away: plain boxes and cylinders, a few instanced draw calls. Car frame:
// +x left, +y up, +z forward (the way it travels), the rails at y = 0.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addSkyAmbient } from './lighting.js';
import { farSurface } from './terrainMesh.js';
import { mulberry32 } from './noise.js';

const STEP = 25;                   // profile samples (m)
const GRADE = 0.06;                // grade the rails are held to (steep for a railway, but far away; short humps rise more)

// a box coloured `c` ([r, g, b] 0..1; white is the instance's paint)
function block(w, h, l, x, y, z, c = [1, 1, 1]) {
  const g = new THREE.BoxGeometry(w, h, l).translate(x, y, z);
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) col.set(c, i);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
function drum(r, l, y, c = [1, 1, 1]) {
  const g = new THREE.CylinderGeometry(r, r, l, 12).rotateX(Math.PI / 2).translate(0, y, 0);
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) col.set(c, i);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };   // (linear: vertex and instance colours are)
const DARK = hex(0x221e1b);
// underframe and two trucks (bogies) under a car of length l
const chassis = (l, y = 1.15) => [block(2.7, 0.35, l - 0.6, 0, y, 0, DARK), block(2.5, 0.85, 3.2, 0, 0.5, l / 2 - 3, DARK), block(2.5, 0.85, 3.2, 0, 0.5, -l / 2 + 3, DARK)];

// The cars: geometry, length; paints to pick from (faded)
function carTypes() {
  return {
    // a road-switcher locomotive in a made-up livery: slate grey, a yellow band, the cab windows dark
    loco: {
      len: 22, paints: null,
      geo: mergeGeometries([
        ...chassis(22, 1.25),
        block(2.9, 2.7, 15, 0, 2.75, -3.2, hex(0x4a5560)),                  // long hood
        block(3.1, 3.2, 3.4, 0, 3.0, 5.9, hex(0x4a5560)),                   // cab
        block(3.15, 0.75, 3.45, 0, 3.6, 5.9, hex(0x1b1d20)),                // its windows
        block(2.8, 1.8, 3.0, 0, 2.3, 9.1, hex(0x4a5560)),                   // short hood, the nose
        block(3.0, 0.32, 21, 0, 1.75, 0, hex(0xd8a23a)),                    // yellow band
        block(2.2, 0.5, 1.4, 0, 4.3, -5, hex(0x2c3036)),                    // radiator fans on the roof
      ]),
    },
    boxcar: { len: 17.5, paints: [0x6b3a26, 0x7a2e1e, 0x5c4a3a, 0x4f5d4a, 0x8a5a3a].map(hex), geo: mergeGeometries([...chassis(17.5), block(3.1, 3.6, 16.6, 0, 3.15, 0)]) },
    hopper: {
      len: 18, paints: [0x9a9a94, 0xb0aba0, 0x8e8a80, 0xa69a84].map(hex),
      geo: mergeGeometries([...chassis(18), block(3.1, 2.9, 17, 0, 3.2, 0), block(2.6, 0.9, 4, 0, 1.4, 4.4), block(2.6, 0.9, 4, 0, 1.4, -4.4), block(2.4, 0.35, 16.6, 0, 4.8, 0)]),
    },
    tank: { len: 18, paints: [0x1d1d1f, 0x26282a, 0xcfcac0, 0x3a3a3c].map(hex), geo: mergeGeometries([...chassis(18), drum(1.45, 16.4, 3.0), block(1.1, 0.5, 1.1, 0, 4.6, 0)]) },
    // a well car carries two containers, one on the other (the containers are their own instances)
    well: { len: 21, paints: null, geo: mergeGeometries([...chassis(21, 0.9), block(0.35, 1.2, 20, 1.35, 1.2, 0, DARK), block(0.35, 1.2, 20, -1.35, 1.2, 0, DARK)]) },
    box: { len: 12.2, paints: [0xb5342a, 0x2f5b8f, 0xdcdad2, 0x3f6b3a, 0xc47a2a, 0x6e6e72, 0x8a2f5a, 0x2a6a7a].map(hex), geo: mergeGeometries([block(2.5, 2.6, 12.2, 0, 1.3, 0)]) },
  };
}

// glow sprite for the lights at night
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d'), g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,255,255,0.6)'); g.addColorStop(0.45, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createTrain(terrain, track, lightDef) {
  const group = new THREE.Group();
  group.name = 'train';
  const rnd = mulberry32((track.def.terrain.seed ^ 0x7a17) >>> 0);
  const ground = farSurface(terrain);

  // --- the route: round the basin just outside the map, through the ground best seen from the
  // course. A ring of points (every 4 degrees, 100 to 700 m out from the map's edge) is scored by the
  // share of sight lines from round the course (eye 2.4 m up) that reach 4 m above the ground
  // there; dynamic programming finds the way through the best of them that bends least and keeps
  // most to the contours.
  const H = terrain.half, sc = terrain.scale, K = 90, J = 13, DR = 50 * sc, ARC = 60;
  const height = (x, z) => (terrain.inBounds(x, z) ? terrain.heightAt(x, z) : ground(x, z));
  const eyes = [];
  for (let cs = 0; cs < track.length; cs += track.length / 24) { const c = track.sample(cs, {}); eyes.push([c.x, height(c.x, c.z) + 2.4, c.z]); }
  const seen = (x, z, top) => {
    let n = 0;
    for (const [cx, cy, cz] of eyes) {
      let ok = true;
      for (let k = 1; k < 32 && ok; k++) { const f = k / 32; ok = height(cx + (x - cx) * f, cz + (z - cz) * f) < cy + (top - cy) * f; }
      n += ok;
    }
    return n / eyes.length;
  };
  const rad = (k, j) => { const th = (k / K) * 2 * Math.PI; return H / Math.max(Math.abs(Math.cos(th)), Math.abs(Math.sin(th))) + (100 + j * 50) * sc; };
  const vis = new Float32Array(K * J), gh = new Float32Array(K * J);
  for (let k = 0; k < K; k++) for (let j = 0; j < J; j++) {
    const th = (k / K) * 2 * Math.PI, r = rad(k, j), x = r * Math.cos(th), z = r * Math.sin(th);
    gh[k * J + j] = ground(x, z);
    vis[k * J + j] = seen(x, z, gh[k * J + j] + 4);
  }
  const cost = new Float32Array(K * J), back = new Int16Array(K * J);
  for (let k = 0; k < K; k++) for (let j = 0; j < J; j++) {
    const here = -vis[k * J + j] + 0.01 * j;
    if (!k) { cost[j] = here; continue; }
    let best = Infinity, bi = 0;
    for (let i = Math.max(0, j - 2); i <= Math.min(J - 1, j + 2); i++) {
      // (and keeping to the contours: a railway climbs little)
      const c = cost[(k - 1) * J + i] + 0.08 * Math.abs(i - j) + 0.06 * Math.abs(gh[k * J + j] - gh[(k - 1) * J + i]);
      if (c < best) { best = c; bi = i; }
    }
    cost[k * J + j] = best + here; back[k * J + j] = bi;
  }
  const ring = new Float32Array(K), ringVis = new Float32Array(K);
  let j = 0;
  for (let i = 1; i < J; i++) if (cost[(K - 1) * J + i] < cost[(K - 1) * J + j]) j = i;
  for (let k = K - 1; k >= 0; k--) { ring[k] = rad(k, j); ringVis[k] = vis[k * J + j]; j = back[k * J + j]; }
  const ringS = ring.map((_, k) => { let a = 0; for (let d = -3; d <= 3; d++) a += ring[(k + d + K) % K]; return a / 7; });
  // a stretch of it, from step k0, as points every STEP metres; its rails' heights: the ground
  // smoothed over 200 m, a metre and a half up, never steeper than GRADE
  const stretch = (k0) => {
    const pts = [];
    for (let k = 0; k <= ARC; k++) { const kk = (k0 + k) % K, th = (kk / K) * 2 * Math.PI; pts.push([ringS[kk] * Math.cos(th), ringS[kk] * Math.sin(th)]); }
    const acc = [0];
    for (let k = 1; k < pts.length; k++) acc.push(acc[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    const len = acc[acc.length - 1], cnt = Math.floor(len / STEP) + 1, px = new Float32Array(cnt), pz = new Float32Array(cnt);
    for (let i = 0, k = 0; i < cnt; i++) {
      const s = i * STEP;
      while (k < pts.length - 2 && acc[k + 1] < s) k++;
      const f = (s - acc[k]) / (acc[k + 1] - acc[k]);
      px[i] = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f; pz[i] = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f;
    }
    const raw = Float32Array.from({ length: cnt }, (_, i) => ground(px[i], pz[i]));
    const rail = new Float32Array(cnt), W = 4;
    for (let i = 0; i < cnt; i++) { let a = 0, n = 0; for (let k = -W; k <= W; k++) { const q = i + k; if (q >= 0 && q < cnt) { a += raw[q]; n++; } } rail[i] = a / n + 1.5; }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < cnt; i++) rail[i] = Math.min(rail[i], rail[i - 1] + GRADE * STEP);
      for (let i = cnt - 2; i >= 0; i--) rail[i] = Math.min(rail[i], rail[i + 1] + GRADE * STEP);
      for (let i = 1; i < cnt; i++) rail[i] = Math.max(rail[i], rail[i - 1] - GRADE * STEP);
      for (let i = cnt - 2; i >= 0; i--) rail[i] = Math.max(rail[i], rail[i + 1] - GRADE * STEP);
    }
    // over a small hump it rides on top (no car half sunk in the ground), smoothed a little so the
    // cars do not jolt; a crest it cuts through, and the train goes out of sight behind it for a
    // moment. Then the cuttings at the ends.
    for (let i = 0; i < cnt; i++) if (raw[i] + 1.2 - rail[i] < 5) rail[i] = Math.max(rail[i], raw[i] + 1.2);
    const lifted = rail.slice();
    for (let i = 2; i < cnt - 2; i++) rail[i] = Math.max(lifted[i] - 0.5, (lifted[i - 2] + lifted[i - 1] + lifted[i] + lifted[i + 1] + lifted[i + 2]) / 5);
    for (let i = 0; i < cnt; i++) { const e = Math.min(i, cnt - 1 - i) * STEP; if (e < 300) rail[i] = Math.min(rail[i], raw[i] - 9 * (1 - e / 300)); }
    return { px, pz, rail, cnt, len: (cnt - 1) * STEP };
  };
  // the 240-degree stretch with the most of the ring's visibility in its middle part
  let k0 = 0, bestV = -1;
  for (let k = 0; k < K; k++) { let v = 0; for (let d = 8; d <= ARC - 8; d++) v += ringVis[(k + d) % K]; if (v > bestV) { bestV = v; k0 = k; } }
  const { px, pz, rail, cnt, len: LINE } = stretch(k0), s0 = 0, scores = [bestV / (ARC - 15)];
  const at = (s) => {
    const f = Math.min(cnt - 1.001, Math.max(0, s / STEP)), i = Math.floor(f), t = f - i;
    return [px[i] + (px[i + 1] - px[i]) * t, pz[i] + (pz[i + 1] - pz[i]) * t];
  };
  // the way along the line at s (unit x, z)
  const along = (s) => { const [ax, az] = at(s - 5), [bx, bz] = at(s + 5), l = Math.hypot(bx - ax, bz - az) || 1; return [(bx - ax) / l, (bz - az) / l]; };
  const railAt = (s) => {
    const f = Math.min(cnt - 1.001, Math.max(0, s / STEP)), i = Math.floor(f);
    return rail[i] + (rail[i + 1] - rail[i]) * (f - i);
  };

  // --- the embankment: ballast on top, its sides running down well into the ground
  {
    const prof = [[-26, -24, 0], [-3.4, -0.5, 0], [-2.6, -0.25, 1], [2.6, -0.25, 1], [3.4, -0.5, 0], [26, -24, 0]];
    const pos = [], col = [], idx = [], ballast = hex(0x58514a), fill = hex(0x9a7a5c);
    for (let i = 0; i < cnt; i++) {
      const [x, z] = at(i * STEP), [ax, az] = along(i * STEP);
      for (const [u, h, top] of prof) { pos.push(x - az * u, rail[i] + h, z + ax * u); col.push(...(top ? ballast : fill)); }
    }
    const M = prof.length;
    for (let i = 0; i < cnt - 1; i++) for (let k = 0; k < M - 1; k++) { const a = i * M + k; idx.push(a, a + M, a + 1, a + 1, a + M, a + M + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, addSkyAmbient(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { noLightMap: true }));
    m.frustumCulled = false;
    group.add(m);
  }

  // --- the rolling stock: one instanced mesh per kind of car
  const types = carTypes(), MAXC = 90;
  const mats = addSkyAmbient(new THREE.MeshLambertMaterial({ vertexColors: true }), { noLightMap: true });
  const meshes = {};
  for (const [k, t] of Object.entries(types)) {
    const im = new THREE.InstancedMesh(t.geo, mats, k === 'box' ? MAXC * 2 : MAXC);
    im.frustumCulled = false; im.count = 0;
    if (t.paints) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array((k === 'box' ? MAXC * 2 : MAXC) * 3).fill(1), 3);
    meshes[k] = im; group.add(im);
  }

  // a train: three locomotives, then blocks of one kind of car; each car's paint
  const makeConsist = () => {
    const cars = [{ k: 'loco' }, { k: 'loco' }, { k: 'loco' }];
    const kinds = ['boxcar', 'hopper', 'tank', 'well', 'well'];
    while (cars.length < 60) {
      const k = kinds[Math.floor(rnd() * kinds.length)], n = 3 + Math.floor(rnd() * 10);
      for (let i = 0; i < n && cars.length < 63; i++) {
        const c = { k };
        if (types[k].paints) c.paint = types[k].paints[Math.floor(rnd() * types[k].paints.length)];
        if (k === 'well') c.boxes = [0, 1].map(() => types.box.paints[Math.floor(rnd() * types.box.paints.length)]);
        cars.push(c);
      }
    }
    let off = 0;
    for (const c of cars) { c.off = off + types[c.k].len / 2; off += types[c.k].len + 1.0; }
    return { cars, length: off };
  };

  // a run: the head travels from one end of the line to the other at `speed`, `dir` +1 or -1
  let run = null, wait = 0, nextDir = 1;
  const newRun = (dir, head = null) => {
    const consist = makeConsist(), speed = 19 + rnd() * 6;
    run = { ...consist, dir, speed, head: head ?? (dir > 0 ? s0 - 30 : s0 + LINE + 30) };
  };
  // already under way when the course loads, its head somewhere in the middle part of the line
  newRun(rnd() < 0.5 ? 1 : -1);
  run.head = LINE * (0.5 + (rnd() - 0.5) * 0.4) + run.dir * run.length * 0.4;

  // lights at night: headlight and ditch lights on the lead locomotive, a red light on the last car
  const night = !!lightDef.night;
  const lights = [];
  if (night) {
    const tex = glowTexture();
    const sprite = (color, size) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
      sp.scale.setScalar(size); group.add(sp); lights.push(sp);
      return sp;
    };
    // (glows far larger than the lamps: that is how a lamp a kilometre or two away looks at night)
    lights.head = sprite(0xfff2d6, 42); lights.ditchL = sprite(0xfff2d6, 18); lights.ditchR = sprite(0xfff2d6, 18); lights.tail = sprite(0xff3018, 12);
  }

  const o = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), col = new THREE.Color();
  const yaw = (s, dir) => { const [ax, az] = along(s); return Math.atan2(ax * dir, az * dir); };
  // where a point of a car at distance s along the line is, its nose towards `dir`
  const pose = (s, len, dir) => {
    const [x, z] = at(s), y = railAt(s), pitch = Math.atan2(railAt(s + dir * len / 2) - railAt(s - dir * len / 2), len);
    o.position.set(x, y, z);
    o.quaternion.setFromAxisAngle(up, yaw(s, dir)).multiply(q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -pitch));
  };
  const place = () => {
    for (const im of Object.values(meshes)) im.count = 0;
    for (const sp of lights) sp.visible = false;
    if (!run) return;
    for (const c of run.cars) {
      const s = run.head - run.dir * c.off;
      if (s < s0 - 60 || s > s0 + LINE + 60) continue;         // not yet out of the mountain, or gone back into it
      const t = types[c.k];
      pose(s, t.len, run.dir); o.scale.set(1, 1, 1); o.updateMatrix();
      const im = meshes[c.k], i = im.count++;
      im.setMatrixAt(i, o.matrix);
      if (c.paint) im.setColorAt(i, col.fromArray(c.paint));
      if (c.boxes) {
        // the two containers, the bottom one down in the well (1.45 m up), the other on top of it
        const base = o.position.clone(), lift = new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion);
        c.boxes.forEach((p, k) => {
          o.position.copy(base).addScaledVector(lift, 1.45 + k * 2.62);
          o.updateMatrix();
          const b = meshes.box, j = b.count++;
          b.setMatrixAt(j, o.matrix); b.setColorAt(j, col.fromArray(p));
        });
      }
    }
    for (const im of Object.values(meshes)) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    if (night) {
      const v = new THREE.Vector3();
      const put = (sp, s, len, x, y, z) => { pose(s, len, run.dir); v.set(x, y, z).applyQuaternion(o.quaternion).add(o.position); sp.position.copy(v); sp.visible = s > s0 && s < s0 + LINE; };
      const lead = run.head - run.dir * run.cars[0].off, last = run.head - run.dir * run.cars[run.cars.length - 1].off;
      put(lights.head, lead, 22, 0, 4.4, 10.8); put(lights.ditchL, lead, 22, 1.1, 1.6, 10.8); put(lights.ditchR, lead, 22, -1.1, 1.6, 10.8);
      put(lights.tail, last, types[run.cars[run.cars.length - 1].k].len, 0, 2.5, -types[run.cars[run.cars.length - 1].k].len / 2 - 0.3);
    }
  };

  // grade crossings, one every 1.2 km or so along the line (so a horn about once a minute while a
  // train is out). A train blows for each from about 13 s out:
  // long, long, short, and a last long one held until it reaches the crossing
  const nX = Math.max(2, Math.round(LINE / 1200)), crossings = [];
  for (let i = 0; i < nX; i++) crossings.push(s0 + LINE * (i + 0.5) / nX);
  const LEAD_TIME = 13, horns = [];
  const blow = () => {
    const [x, z] = at(run.head), [ax, az] = along(run.head);
    const j = () => 0.85 + Math.random() * 0.3;      // the engineer's hand is not a metronome
    const b = [[2.2 * j(), 0.6], [2.2 * j(), 0.6], [0.8 * j(), 0.6]];
    b.push([Math.max(2.5, LEAD_TIME - b.reduce((a, [on, off]) => a + on + off, 0)), 0]);
    horns.push({ x, y: railAt(run.head) + 4.6, z, vx: ax * run.dir * run.speed, vz: az * run.dir * run.speed, blasts: b });
    if (horns.length > 4) horns.shift();
  };

  const update = (dt) => {
    if (run) {
      const before = run.head;
      run.head += run.dir * run.speed * dt;
      for (const c of crossings) {
        const p = c - run.dir * run.speed * LEAD_TIME;
        if ((before - p) * (run.head - p) <= 0 && before !== p && p > s0 && p < s0 + LINE) blow();
      }
      const tail = run.head - run.dir * run.length;
      // gone: the next one comes the other way, half a minute to a minute later
      if ((run.dir > 0 && tail > s0 + LINE + 60) || (run.dir < 0 && tail < s0 - 60)) { nextDir = -run.dir; run = null; wait = 20 + rnd() * 40; }
    } else if ((wait -= dt) <= 0) newRun(nextDir);
    place();
  };
  place();
  return { group, update, horns, line: { at, railAt, length: LINE, seen: scores, crossings } };
}
