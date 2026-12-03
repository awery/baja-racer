// DOM heads-up display, menus and the minimap.
import { formatTime, lapsFor, checkpointsFor } from './race.js';
import { stampBounds, stampSurface, stampLength } from './stamps.js';

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

// The key list of the CONTROLS panel. Keys that go by position carry data-code, so their caption
// can follow the keyboard layout. The Proving Ground's own commands are greyed out when a race
// course is selected.
const controlsHtml = (play) => `
  <div class="keys${play ? '' : ' race'}">
    <div><kbd data-code="KeyW">W</kbd><kbd>↑</kbd><span>Throttle</span></div>
    <div><kbd data-code="KeyS">S</kbd><kbd>↓</kbd><span>Brake / reverse</span></div>
    <div><kbd data-code="KeyA">A</kbd><kbd data-code="KeyD">D</kbd><kbd>←</kbd><kbd>→</kbd><span>Steer</span></div>
    <div><kbd>Space</kbd><span>Handbrake</span></div>
    <div><kbd>R</kbd><span>Reset to track</span></div>
    <div><kbd>Backspace</kbd><span>${play ? 'Back to the start point' : 'Restart'}</span></div>
    <div><kbd>C</kbd><span>Camera</span></div>
    <div><kbd data-code="KeyQ">Q</kbd><kbd data-code="KeyE">E</kbd><kbd>B</kbd><span>Hold: view sides / front</span></div>
    <div><kbd>P</kbd><span>Pause</span></div>
    <div><kbd>M</kbd><span>Mute</span></div>
    <div><kbd>H</kbd><span>Headlights: off / low / high / full</span></div>
    <div><kbd>F</kbd><span>FPS graph</span></div>
    <div><kbd>G</kbd><span>Suspension gauges</span></div>
    <div class="pg"><kbd>X</kbd><span>Slow motion (Proving Ground)</span></div>
    <div class="pg"><kbd>V</kbd><span>Truck setup (Proving Ground)</span></div>
    <div class="pg"><kbd>L</kbd><span>Low range, below 10 km/h (Proving Ground)</span></div>
    <div><kbd>T</kbd><span>Next track (in the menu)</span></div>
    <div><kbd>L</kbd><span>Time of day (in the menu)</span></div>
  </div>
  <p class="pad">Gamepad: left stick steer · RT throttle · LT brake · A handbrake · Y reset · D-pad up restart · LB headlights · right stick look</p>`;

// The foot of the menu and of the pause card: switches (`opt` buttons light up when what they
// switch is on, see setToggles; FULL SCREEN is only there where the browser can do it) and how
// to drive. For keys and gamepad that is a button that opens the CONTROLS panel; a touch screen
// has two lines on driving with the thumbs in its place (the style sheet swaps them).
const canFullscreen = () => { const d = document.documentElement; return !!(d.requestFullscreen || d.webkitRequestFullscreen); };
const optionsHtml = (inRace) => `
  <p class="touchhelp">Slide your left thumb sideways to steer, anywhere on the left of the screen. Throttle, brake and handbrake are under your right thumb.<span class="turn"> Turn the screen sideways for a wider view.</span></p>
  <div class="opts">
    <button class="kb" data-act="controls">CONTROLS</button>
    <button data-act="mute" data-opt="sound">SOUND</button>
    ${inRace ? '<button data-act="gauges" data-opt="gauges">GAUGES</button>' : ''}
    <button data-act="fps" data-opt="fps">FPS</button>
    ${canFullscreen() ? '<button data-act="fullscreen" data-opt="full">FULL SCREEN</button>' : ''}
  </div>`;

// A course drawn small for its menu card, the same way up as the minimap: the centreline, a
// flag on its start / finish line (two on a point-to-point course), and a free-drive course's
// obstacles. Lines keep their width whatever the course's size.
// The line also says what the road is like (t.shade, one value per stretch between two points):
// white where it is gentle, salmon where it is steep, red where it is very steep, and the
// minimap's yellow, brown and blue through sand, mud and water, and grey on tarmac. Whoops break it into dashes and
// each jump is a bead on it. Two loops of the same shape then look as different as they drive.
function previewSvg(t) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of t.outline) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const size = Math.max(x1 - x0, z1 - z0) * 1.16, u = size / 60;          // u: one pixel of the drawing
  const f = (v) => v.toFixed(0);
  const d = 'M' + t.outline.map(([x, z]) => f(x) + ' ' + f(z)).join('L') + (t.open ? '' : 'Z');
  const P = t.outline, at = (j) => P[j % P.length];
  let marks = '';
  for (const kind of [1, 2, 3, 4, 5, 6]) {
    // one path per kind: a run of stretches of that kind is one stroke
    let run = '';
    (t.shade || []).forEach((s, j) => {
      if (s !== kind || (t.open && j + 1 >= P.length)) return;
      run += (t.shade[j - 1] === kind ? '' : 'M' + f(P[j][0]) + ' ' + f(P[j][1])) + 'L' + f(at(j + 1)[0]) + ' ' + f(at(j + 1)[1]);
    });
    if (run) marks += `<path d="${run}" class="ln k${kind}"/>`;
  }
  for (const w of t.whoops || []) marks += `<path d="M${w.map(([x, z]) => f(x) + ' ' + f(z)).join('L')}" class="wh"/>`;
  const beads = (t.jumps || []).map(([x, z]) => `<circle cx="${f(x)}" cy="${f(z)}" r="${(1.7 * u).toFixed(1)}" class="jp"/>`).join('');
  let extra = '';
  for (const st of t.stamps) {
    if (st.s0 !== undefined) continue;
    if (st.type === 'ring') { extra += `<circle cx="${f(st.cx)}" cy="${f(st.cz)}" r="${f(st.r)}" class="ob ring"/>`; continue; }
    const b = stampBounds(st), hw = Math.max((st.w || 10) / 2, 1.2 * u), kind = stampSurface(st);
    // soft ground in the colours the routes use for it; a whole field (the dunes) as a pale wash
    const cls = hw > 30 ? ' field' : kind === 'sand' ? ' k3' : kind === 'mud' ? ' k4' : kind === 'water' ? ' k5' : '';
    extra += `<rect x="${f(b.x0)}" y="${f(st.z - hw)}" width="${f(b.x1 - b.x0)}" height="${f(2 * hw)}" class="ob${cls}"/>`;
  }
  // Flags instead of marks: a chequered one planted on the start / finish line of a circuit;
  // on a point-to-point course a plain orange one at the start and the chequered one at the
  // finish. Upright whatever way the road runs; the cloth is 4 by 3 squares of two pixels.
  const n1 = (v) => v.toFixed(1);
  const flag = (x, z, chequered) => {
    const top = z - 10 * u, c = 2 * u;
    let cloth = `<rect x="${n1(x)}" y="${n1(top)}" width="${n1(4 * c)}" height="${n1(3 * c)}" class="cloth${chequered ? '' : ' go'}"/>`;
    if (chequered) {
      let dark = '';
      for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) if ((r + k) % 2 === 0) dark += `M${n1(x + k * c)} ${n1(top + r * c)}h${n1(c)}v${n1(c)}h${n1(-c)}z`;
      cloth += `<path d="${dark}" class="chk"/>`;
    }
    return `<line x1="${n1(x)}" y1="${n1(z)}" x2="${n1(x)}" y2="${n1(top)}" class="pole"/>${cloth}`;
  };
  // (none on a free-drive course: there is no race to start or finish)
  const flags = t.playground ? '' : t.open ? flag(t.start[0], t.start[1], false) + flag(t.finish[0], t.finish[1], true) : flag(t.start[0], t.start[1], true);
  return `<svg class="prev" viewBox="${f((x0 + x1 - size) / 2)} ${f((z0 + z1 - size) / 2)} ${f(size)} ${f(size)}" aria-hidden="true">${extra}<path d="${d}" class="ln"/>${marks}${beads}${flags}</svg>`;
}

export class Hud {
  // tracks: [{ id, name, blurb, length, best }] for the menu's course picker
  // lights: [{ id, name, sel }] for the time-of-day picker
  // def: the selected course's definition (a `playground` course gets a free-drive HUD and menu)
  constructor(root, track, tracks = [], lights = [], def = {}) {
    this.root = root; this.track = track; this.tracks = tracks; this.lights = lights;
    for (const t of tracks) t.preview = t.outline ? previewSvg(t) : '';
    const play = (this.play = !!def.playground);
    const stage = (this.stage = track.open);            // one run from start to finish, no laps
    const laps = (this.laps = lapsFor(track));
    this.km = (track.raceLength / 1000).toFixed(1);
    this.stamps = (def.terrain && def.terrain.stamps) || [];
    root.innerHTML = '';
    root.classList.toggle('play', play);

    // --- loading
    this.loading = el('div', 'overlay loading', `<div class="title">BAJA <em>DUST</em></div><div class="bar"><i></i></div><div class="loadmsg">Loading</div>`);
    root.append(this.loading);

    // --- in-race HUD
    const hud = (this.hud = el('div', 'hud hidden'));
    this.lapBox = el('div', 'panel tl', play ? `
      <div class="row trackname"><span class="lbl">${track.name.toUpperCase()}</span></div>
      <div class="row big"><span class="val">FREE DRIVE</span></div>
      <div class="row"><span class="lbl" data-k="freeNote">NO CLOCK · GO ANYWHERE</span></div>` : stage ? `
      <div class="row trackname"><span class="lbl">${track.name.toUpperCase()}</span></div>
      <div class="row big"><span class="lbl">KM</span><span class="val" data-k="lap">0.0/${this.km}</span></div>
      <div class="row time"><span class="val" data-k="time">0:00.00</span></div>
      <div class="row"><span class="lbl">SPLIT</span><span class="val" data-k="last">--:--.--</span></div>
      <div class="row"><span class="lbl">BEST</span><span class="val" data-k="best">--:--.--</span></div>` : `
      <div class="row trackname"><span class="lbl">${track.name.toUpperCase()}</span></div>
      <div class="row big"><span class="lbl">LAP</span><span class="val" data-k="lap">1/${laps}</span></div>
      <div class="row time"><span class="val" data-k="time">0:00.00</span></div>
      <div class="row"><span class="lbl">LAST</span><span class="val" data-k="last">--:--.--</span></div>
      <div class="row"><span class="lbl">BEST</span><span class="val" data-k="best">--:--.--</span></div>`);
    this.speedBox = el('div', 'panel br', `
      <div class="rpm"><i data-k="rpm"></i></div>
      <div class="speedrow"><span class="gear" data-k="gear">1</span><span class="speed" data-k="speed">0</span><span class="unit">KM/H</span></div>`);
    this.mapBox = el('div', 'panel tr');
    this.map = el('canvas'); this.map.width = this.map.height = 200;
    this.mapBox.append(this.map);
    this.msg = el('div', 'msg', '<div class="main"></div><div class="sub"></div>');
    this.warn = el('div', 'warn hidden', 'WRONG WAY');
    this.hint = el('div', 'hint', play
      ? '<kbd>R</kbd> back on wheels &nbsp; <kbd>Backspace</kbd> start point &nbsp; <kbd>V</kbd> setup &nbsp; <kbd>L</kbd> low range &nbsp; <kbd>X</kbd> slow motion &nbsp; <kbd>G</kbd> gauges &nbsp; <kbd>C</kbd> camera &nbsp; <kbd>P</kbd> pause'
      : '<kbd>R</kbd> reset &nbsp; <kbd>Backspace</kbd> restart &nbsp; <kbd>C</kbd> camera &nbsp; <kbd>G</kbd> gauges &nbsp; <kbd>P</kbd> pause');
    hud.append(this.lapBox, this.speedBox, this.mapBox, this.msg, this.warn, this.hint);
    root.append(hud);
    this.k = {};
    hud.querySelectorAll('[data-k]').forEach((e) => (this.k[e.dataset.k] = e));

    // --- menu
    this.menu = el('div', 'overlay menu hidden', `
      <div class="card">
        <div class="title">BAJA <em>DUST</em></div>
        <div class="tag">Desert time trial &nbsp;·&nbsp; ${stage ? 'one run, start to finish' : laps + ' laps'}</div>
        <div class="tracks" data-k="tracks"></div>
        <button class="go" data-act="start">${play ? 'FREE DRIVE' : stage ? 'START STAGE' : 'START RACE'} <small>Enter</small></button>
        <div class="records" data-k="records"></div>
        ${optionsHtml(false)}
      </div>`);
    this.pause = el('div', 'overlay pause hidden', `
      <div class="card small">
        <div class="h">PAUSED</div>
        <button class="go" data-act="resume">RESUME <small>P</small></button>
        <button data-act="restart">${play ? 'BACK TO THE START POINT' : stage ? 'RESTART STAGE' : 'RESTART RACE'} <small>Backspace</small></button>
        <button data-act="menu">QUIT TO MENU</button>
        ${optionsHtml(true)}
      </div>`);
    this.finish = el('div', 'overlay finish hidden', `
      <div class="card small">
        <div class="h">FINISH</div>
        <div class="results" data-k="results"></div>
        <button class="go" data-act="restart">${stage ? 'RUN IT AGAIN' : 'RACE AGAIN'} <small>Enter</small></button>
        <button data-act="menu">MENU <small>Esc</small></button>
      </div>`);
    // the in-race HUD is hidden in the menu, so key toasts (M, H, F) show here instead
    this.menuMsg = el('div', 'msg note', '<div class="main"></div><div class="sub"></div>');
    this.menu.append(this.menuMsg);
    // the key list, opened from the menu or the pause card and lying over it
    this.controls = el('div', 'overlay controls hidden', `
      <div class="card small">
        <div class="h">CONTROLS</div>
        ${controlsHtml(play)}
        <button data-act="controls-close">BACK <small>Esc</small></button>
      </div>`);
    root.append(this.menu, this.pause, this.finish, this.controls);
    this.recordsEl = this.menu.querySelector('[data-k="records"]');
    this.tracksEl = this.menu.querySelector('[data-k="tracks"]');
    this.resultsEl = this.finish.querySelector('[data-k="results"]');
    this.onAction = () => {};
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      // hand the keyboard back: Enter would press a button that kept the focus, as well as start the race
      if (b) b.blur();
      if (b && b.dataset.act === 'controls') this.showControls(true);
      else if ((b && b.dataset.act === 'controls-close') || e.target === this.controls) this.showControls(false);      // (or a click beside the panel)
      else if (b) this.onAction(b.dataset.act);
    });

    this._msgTimer = 0;
    this._last = {};
    this._buildMap();
  }

  setLoading(frac, text) {
    this.loading.querySelector('.bar i').style.width = `${Math.round(frac * 100)}%`;
    if (text) this.loading.querySelector('.loadmsg').textContent = text;
  }

  show(which) {
    for (const [name, e] of [['loading', this.loading], ['menu', this.menu], ['pause', this.pause], ['finish', this.finish]]) e.classList.toggle('hidden', name !== which);
    this.showControls(false);
    if (which === 'menu') this.fitMenu();
  }
  showHud(on) { this.hud.classList.toggle('hidden', !on); }
  // the CONTROLS panel; while it is open the keys only close it (main.js asks controlsOpen)
  showControls(on) { this.controlsOpen = on; this.controls.classList.toggle('hidden', !on); }

  // The menu's card is drawn just small enough to fit the window when it is taller than that
  // (with three rows of courses it is, on any wide screen), down to 80% of its size; a window
  // lower still scrolls the menu. The size is searched for, not worked out: text wraps
  // differently from one size to the next, so the card's height does not follow its scale.
  // Call it again whenever the card or the window changes (shown, resized, records or the foot
  // of the card changed). Phones lay the card out their own way and do not use it (see the style sheet).
  fitMenu() {
    const m = this.menu;
    if (m.classList.contains('hidden')) return;
    const fits = (f) => { m.style.setProperty('--menu-fit', f.toFixed(4)); return m.scrollHeight <= m.clientHeight; };
    if (fits(1)) return;
    let lo = 0.8, hi = 1;
    if (!fits(lo)) return;
    for (let k = 0; k < 6; k++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    fits(lo);
  }

  setRecords(race) {
    this._fillRecords(race);
    this.fitMenu();
  }

  _fillRecords(race) {
    // (the cards in a grid of their own: its rows are all one height, which the hint line below is not part of)
    this.tracksEl.innerHTML = '<div class="trkgrid">' + this.tracks.map((t) => {
      const best = t.id === this.track.id ? race.bestLap : t.best;
      return `<button class="trk${t.id === this.track.id ? ' sel' : ''}" data-act="track:${t.id}">
        ${t.preview}<b>${t.name}</b><span>${t.blurb}</span>
        <i>${t.playground ? 'Free drive, no clock' : (t.length / 1000).toFixed(1) + ' km · ' + (best != null ? 'Best ' + formatTime(best) : 'No time yet')}</i></button>`;
    }).join('') + `</div><div class="lights">${this.lights.map((l) => `<a class="lt${l.sel ? ' sel' : ''}" data-act="light:${l.id}">${l.name}</a>`).join('')}</div>`;
    if (this.play) { this.recordsEl.innerHTML = '<span>No race here: drive anywhere and try the marked obstacles. The read-out shows what each wheel\'s suspension is doing<span class="kb">; <kbd>V</kbd> changes the truck\'s setup</span><span class="tc">; SETUP changes the truck</span>.</span>'; return; }
    if (this.stage) {
      this.recordsEl.innerHTML = race.bestLap != null
        ? `<span>Best time <b>${formatTime(race.bestLap)}</b></span><a data-act="clear">clear</a>`
        : '<span>No time set yet — your best run will race you as a ghost.</span>';
      return;
    }
    this.recordsEl.innerHTML = race.bestLap != null
      ? `<span>Best lap <b>${formatTime(race.bestLap)}</b></span>${race.bestRace != null ? `<span>Best race <b>${formatTime(race.bestRace)}</b></span>` : ''}<a data-act="clear">clear</a>`
      : '<span>No lap set yet — your best lap will race you as a ghost.</span>';
  }

  setResults(ev, race) {
    if (this.stage) {
      // one run: its time, how fast that was, and how it compares with the best so far
      const kmh = (this.track.raceLength / ev.total) * 3.6, smp = {};
      // a hill climb is measured in height too (a stage that ends about where it began is not)
      const gain = this.track.sample(this.track.finishS, smp).y - this.track.sample(this.track.startS, smp).y;
      const note = race.newBest ? (ev.delta != null ? `New best time: ${formatTime(ev.delta, true)} s.` : 'First time on the board.') : `${formatTime(ev.delta, true)} s off your best, ${formatTime(race.bestLap)}.`;
      this.resultsEl.innerHTML = `<div class="r total"><span>Stage time</span><b>${formatTime(ev.total)}</b></div>
        <div class="r"><span>Average over ${this.km} km</span><b>${kmh.toFixed(0)} km/h</b></div>${gain > 50 ? `
        <div class="r"><span>Height gained</span><b>${gain.toFixed(0)} m</b></div>` : ''}
        <div class="note">${note}</div>`;
      return;
    }
    const rows = ev.laps.map((t, i) => `<div class="r${t === race.bestLap ? ' best' : ''}"><span>Lap ${i + 1}</span><b>${formatTime(t)}</b></div>`).join('');
    this.resultsEl.innerHTML = `${rows}<div class="r total"><span>Total</span><b>${formatTime(ev.total)}</b></div>
      <div class="note">${race.newBest ? 'New best lap! ' : ''}${ev.recordRace ? 'New race record.' : `Race record ${formatTime(race.bestRace)}`}</div>`;
  }

  // free drive: say so when the truck is not the stock one (easy to forget with the panel closed)
  setCustomSetup(custom) { if (this.k.freeNote) this.k.freeNote.innerHTML = custom ? 'CUSTOM SETUP<span class="kb"> · V TO CHANGE</span>' : 'NO CLOCK · GO ANYWHERE'; }

  // on: { sound, gauges, fps, full } - which of the touch menus' switches are on
  setToggles(on) {
    for (const b of this.root.querySelectorAll('[data-opt]')) b.classList.toggle('on', !!on[b.dataset.opt]);
  }

  // labels: { KeyW: 'Z', ... } - what is printed on the keys that the game reads by position
  setKeyLabels(labels) {
    this.keyLabels = labels;
    for (const k of this.root.querySelectorAll('kbd[data-code]')) if (labels[k.dataset.code]) k.textContent = labels[k.dataset.code];
  }

  message(main, sub = '', seconds = 2, cls = '') {
    const inMenu = !this.menu.classList.contains('hidden');
    const m = inMenu ? this.menuMsg : this.msg;
    (inMenu ? this.msg : this.menuMsg).classList.remove('show');
    m.className = (inMenu ? 'msg note show ' : 'msg show ') + cls;
    m.children[0].textContent = main;
    m.children[1].textContent = sub;
    this._msgTimer = seconds;
  }

  // counts the current message down (update() does this in a race)
  tickMessage(dt) {
    if (this._msgTimer > 0) {
      this._msgTimer -= dt;
      if (this._msgTimer <= 0) { this.msg.classList.remove('show'); this.menuMsg.classList.remove('show'); }      // keep the size class while it fades
    }
  }

  _set(key, text) {
    if (this._last[key] !== text) { this._last[key] = text; this.k[key].textContent = text; }
  }

  update(dt, v, race, ghostPose) {
    this.tickMessage(dt);
    if (!this.play) {
      if (this.stage) {
        const done = race.state === 'finished' ? this.track.raceLength : Math.min(this.track.raceLength, Math.max(0, race.s - this.track.startS));
        this._set('lap', `${(done / 1000).toFixed(1)}/${this.km}`);
        // time at the last checkpoint passed, which is what its on-screen delta compared
        this._set('last', formatTime(race.lastSplit));
      } else {
        this._set('lap', `${Math.min(race.lap, this.laps)}/${this.laps}`);
        this._set('last', formatTime(race.lapTimes.length ? race.lapTimes[race.lapTimes.length - 1] : null));
      }
      this._set('time', formatTime(race.state === 'racing' ? race.lapTime : race.state === 'finished' && this.stage ? race.lapTimes[0] : 0));
      this._set('best', formatTime(race.bestLap));
    }
    this._set('speed', String(Math.round(Math.abs(v.speed) * 3.6)));
    this._set('gear', (v.lowRange ? 'L' : '') + (v.gear < 0 ? 'R' : String(v.gear)));
    const r = Math.min(1, v.rpm / 7200);
    this.k.rpm.style.width = `${(r * 100).toFixed(1)}%`;
    this.k.rpm.classList.toggle('red', r > 0.9);
    this.warn.classList.toggle('hidden', !(race.wrongWay > 1.2));
    this._drawMap(v, race, ghostPose);
  }

  _mapXY(x, z) {
    const s = this._mapScale;
    return [100 + (x - this._mapCx) * s, 100 + (z - this._mapCz) * s];
  }

  _buildMap() {
    const tr = this.track;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (let i = 0; i < tr.count; i++) { minX = Math.min(minX, tr.px[i]); maxX = Math.max(maxX, tr.px[i]); minZ = Math.min(minZ, tr.pz[i]); maxZ = Math.max(maxZ, tr.pz[i]); }
    this._mapCx = (minX + maxX) / 2; this._mapCz = (minZ + maxZ) / 2;
    this._mapScale = 176 / Math.max(maxX - minX, maxZ - minZ, 1);
    const c = (this._mapBg = document.createElement('canvas'));
    c.width = c.height = 200;
    const ctx = c.getContext('2d');
    const path = () => {
      ctx.beginPath();
      for (let i = 0; i < tr.count; i += 3) { const [x, y] = this._mapXY(tr.px[i], tr.pz[i]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      if (!tr.open) ctx.closePath();
    };
    ctx.lineJoin = 'round';
    // obstacles and soft ground lying in world space (those laid along the course are drawn on it, below)
    for (const st of this.stamps) {
      if (st.s0 !== undefined) continue;
      ctx.fillStyle = 'rgba(255,122,26,0.55)'; ctx.strokeStyle = 'rgba(255,122,26,0.8)'; ctx.lineWidth = 1.5;
      if (st.type === 'ring') { const [x, y] = this._mapXY(st.cx, st.cz); ctx.beginPath(); ctx.arc(x, y, st.r * this._mapScale, 0, 7); ctx.stroke(); continue; }
      const b = stampBounds(st), hw = (st.w || 10) / 2, kind = stampSurface(st);
      if (hw > 30) ctx.fillStyle = 'rgba(240,190,110,0.3)';          // a whole field (the dunes): a pale wash
      else if (kind) ctx.fillStyle = kind === 'water' ? '#3d9bff' : kind === 'mud' ? '#a0693c' : '#e9b64f';   // as along a course
      const [x0, y0] = this._mapXY(b.x0, st.z - hw), [x1, y1] = this._mapXY(b.x1, st.z + hw);
      ctx.fillRect(x0, y0, x1 - x0, Math.max(2, y1 - y0));
    }
    path(); ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 8; ctx.stroke();
    path(); ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = 3.5; ctx.stroke();
    // tarmac: the paved stretches in grey
    if (tr.paved) {
      ctx.strokeStyle = '#7f8a99'; ctx.lineWidth = 3.5; ctx.lineCap = 'butt';
      for (let i = 0, on = false; i <= tr.count; i++) {
        const k = i % tr.count, p = i < tr.count || !tr.open ? tr.paved[k] > 0.5 : false;
        if (p) { const [x, y] = this._mapXY(tr.px[k], tr.pz[k]); if (on) ctx.lineTo(x, y); else { ctx.beginPath(); ctx.moveTo(x, y); on = true; } }
        if (on && (!p || i === tr.count)) { ctx.stroke(); on = false; }
      }
    }
    // soft ground along the course: sand yellow, mud brown, water blue; a banked turn in the obstacles' orange
    for (const st of this.stamps) {
      if (st.s0 === undefined) continue;
      const kind = stampSurface(st);
      ctx.strokeStyle = st.type === 'bank' ? '#ff7a1a' : kind === 'water' ? '#3d9bff' : kind === 'mud' ? '#a0693c' : '#e9b64f';
      ctx.lineWidth = 5.5; ctx.lineCap = 'butt';
      ctx.beginPath();
      const i0 = Math.round(st.s0 / tr.step), i1 = Math.round((st.s0 + stampLength({ ...st, x0: 0, x1: st.len, z: 0 })) / tr.step);
      for (let i = i0; i <= i1; i++) { const [x, y] = this._mapXY(tr.px[i % tr.count], tr.pz[i % tr.count]); if (i === i0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // start line (and, on a stage, the finish line: chequered)
    const smp = {};
    tr.sample(tr.startS, smp);
    const [sx, sy] = this._mapXY(smp.x, smp.z);
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(Math.atan2(smp.tz, smp.tx));
    ctx.fillStyle = '#ff7a1a'; ctx.fillRect(-2, -8, 4, 16); ctx.restore();
    if (tr.open) {
      tr.sample(tr.finishS, smp);
      const [fx, fy] = this._mapXY(smp.x, smp.z);
      ctx.save(); ctx.translate(fx, fy); ctx.rotate(Math.atan2(smp.tz, smp.tx));
      ctx.fillStyle = '#111'; ctx.fillRect(-4, -9, 8, 18);
      ctx.fillStyle = '#fff'; for (let k = 0; k < 8; k++) ctx.fillRect(k % 2 ? 0 : -3, -8 + k * 2, 3, 2);
      ctx.restore();
    }
    // checkpoints (the same places as race.cpS, whose first is the line that ends the lap). They
    // are drawn every frame, because the one to reach next is picked out and the ones behind are dimmed.
    this._mapCps = [];
    if (!this.play) {
      for (const s of checkpointsFor(tr).slice(1)) {
        tr.sample(s, smp);
        const [x, y] = this._mapXY(smp.x, smp.z);
        this._mapCps.push({ x, y, a: Math.atan2(smp.tz, smp.tx) });
      }
    }
  }

  _drawMap(v, race, ghostPose) {
    const ctx = this.map.getContext('2d');
    ctx.clearRect(0, 0, 200, 200);
    ctx.drawImage(this._mapBg, 0, 0);
    // a bar across the course at each checkpoint: yellow for the next one, white for those still
    // to come this lap, faint for those already passed (nextCp 0 = only the finish line is left)
    const next = race ? race.nextCp : 1;
    this._mapCps.forEach((c, k) => {
      const i = k + 1, isNext = i === next, done = next === 0 || i < next;
      const l = isNext ? 8 : 6, w = isNext ? 2 : 1.5;
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.a);
      ctx.globalAlpha = done ? 0.6 : 1;
      ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(-w - 1, -l - 1, 2 * w + 2, 2 * l + 2);
      ctx.fillStyle = isNext ? '#ffd23f' : done ? '#9a9a9a' : '#ffffff'; ctx.fillRect(-w, -l, 2 * w, 2 * l);
      ctx.restore();
    });
    if (ghostPose) {
      const [gx, gy] = this._mapXY(ghostPose.x, ghostPose.z);
      ctx.fillStyle = 'rgba(160,220,255,0.9)'; ctx.beginPath(); ctx.arc(gx, gy, 4, 0, 7); ctx.fill();
    }
    const [x, y] = this._mapXY(v.pos.x, v.pos.z);
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(v.R[8], v.R[2]));
    ctx.fillStyle = '#ff7a1a'; ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-5, 5); ctx.lineTo(-2.5, 0); ctx.lineTo(-5, -5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}
