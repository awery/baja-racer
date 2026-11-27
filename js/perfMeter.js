// Optional performance overlay: FPS readout plus a rolling frame-time plot. Toggle with F.
const W = 280, H = 72, MAX_MS = 50, HISTORY = 600;

export class PerfMeter {
  constructor(root) {
    this.el = document.createElement('div');
    this.el.className = 'perf hidden';
    this.el.innerHTML = `<div class="perf-top"><b data-k="fps">--</b><span>FPS</span><i data-k="line1"></i></div><canvas width="${W}" height="${H}"></canvas><div class="perf-sub" data-k="line2"></div>`;
    root.append(this.el);
    this.k = {};
    this.el.querySelectorAll('[data-k]').forEach((e) => (this.k[e.dataset.k] = e));
    this.ctx = this.el.querySelector('canvas').getContext('2d');
    this.ms = new Float32Array(HISTORY);
    this.head = 0; this.count = 0;
    this.textTimer = 0;
    this.visible = false;
    this._sorted = new Float32Array(HISTORY);
  }

  setVisible(on) {
    this.visible = on;
    this.el.classList.toggle('hidden', !on);
    try { localStorage.setItem('bajadust.fps', on ? '1' : '0'); } catch { /* ignore */ }
  }
  toggle() { this.setVisible(!this.visible); return this.visible; }

  // call once per rendered frame; info = { pixelRatio, width, height, calls, triangles }
  sample(frameMs, info) {
    if (frameMs > 500) return;          // loading hitch or a backgrounded tab, not a real frame
    this.ms[this.head] = frameMs;
    this.head = (this.head + 1) % HISTORY;
    if (this.count < HISTORY) this.count++;
    if (!this.visible) return;
    this._draw();
    this.textTimer -= frameMs;
    if (this.textTimer > 0) return;
    this.textTimer = 250;

    // average over the last half second, worst + 1% low over the whole history
    let sum = 0, n = 0, t = 0;
    for (let i = 1; i <= this.count && t < 500; i++) { const v = this.ms[(this.head - i + HISTORY) % HISTORY]; sum += v; t += v; n++; }
    const avg = sum / Math.max(1, n);
    const s = this._sorted.subarray(0, this.count);
    for (let i = 0; i < this.count; i++) s[i] = this.ms[i];
    s.sort();
    const p99 = s[Math.min(this.count - 1, Math.floor(this.count * 0.99))];
    const worst = s[this.count - 1];
    this.k.fps.textContent = String(Math.round(1000 / avg));
    this.k.fps.className = avg < 18.5 ? 'good' : avg < 34 ? 'ok' : 'bad';
    this.k.line1.textContent = `${avg.toFixed(1)} ms · 1% low ${Math.round(1000 / p99)} · worst ${worst.toFixed(0)} ms`;
    this.k.line2.textContent = `render ${info.width}×${info.height} (${Math.round(info.pixelRatio * 100)}%) · ${info.calls} draws · ${(info.triangles / 1e6).toFixed(2)} M tris`;
  }

  _draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const y = (ms) => H - Math.min(1, ms / MAX_MS) * H;
    // guides at 60 and 30 fps
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(0, Math.round(y(16.67)), W, 1); ctx.fillRect(0, Math.round(y(33.33)), W, 1);
    const n = Math.min(this.count, W);
    for (let i = 0; i < n; i++) {
      const v = this.ms[(this.head - 1 - i + HISTORY) % HISTORY];
      ctx.fillStyle = v < 18.5 ? '#5fe38a' : v < 34 ? '#ffc247' : '#ff5a45';
      const top = y(v);
      ctx.fillRect(W - 1 - i, top, 1, H - top);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '10px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('60', 2, y(16.67) - 2); ctx.fillText('30', 2, y(33.33) - 2);
  }
}
