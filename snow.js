/*
 * Let it snow: an opt-in winter Easter egg.
 *
 * Snow falls with wind and gravity and settles on cards, buttons, section edges and along the
 * bottom of the screen. Drag through settled snow to scoop up a snowball, throw it or roll it to
 * make it bigger, then stack three (or press "Build snowman") to make a snowman you can dress,
 * move and remove.
 *
 * Loaded on demand by seasons.js (nav snowflake button or Ctrl+Shift+S) and exposes
 * window.LetItSnow = { start, stop, isOn }. No dependencies; everything is drawn on one fixed
 * <canvas> that never takes pointer events. The page is only touched when a press lands on snow,
 * a snowball or the snowman; then that press is kept from selecting text or clicking a link.
 *
 * Sections of this file:
 *   CONFIG, helpers
 *   SnowAccumulation  heightmaps of settled snow along surfaces           (physics)
 *   SnowfallEngine    falling flakes: gravity, wind, sway, landing         (physics)
 *   Snowball, Puffs   snowball and snow-dust physics                        (physics)
 *   Snowman           the snowman: model, animation and drawing
 *   Renderer          draws piles, flakes, snowballs and dust
 *   SnowControlPanel  floating controls and the intro message             (DOM)
 *   App               input, the animation loop, start/stop
 */
(() => {
  'use strict';
  if (window.LetItSnow) return;

  /* ====================== CONFIG ====================== */
  const CONFIG = {
    // Where snow settles. Sections count only when they draw a top border (a section boundary).
    surfaces: '.card, .btn, nav .fx, section',
    col: 4,                 // heightmap column width, px
    density: 95,            // flakes per 1600×1000 px of screen
    surfaceMax: 9,          // tallest pile on an element, px (kept low so it never covers content)
    groundMax: 24,          // tallest drift along the bottom of the screen, px
    gain: 2.4,              // how much one flake adds where it lands
    gravity: 1500,          // px/s², snowballs and the snowman
    maxBalls: 10,
    maxRadius: 46,
    message: 'Let it snow! ❄ Collect some snow and build your own snowman.',
    accessories: [['eyes', 'Eyes'], ['nose', 'Carrot nose'], ['buttons', 'Buttons'], ['arms', 'Arms'], ['scarf', 'Scarf'], ['hat', 'Hat']]
  };
  const KEY = { paused: 'let-it-snow-paused', panel: 'let-it-snow-panel' };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const ss = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch {} }
  };

  /* ====================== SnowAccumulation ====================== */
  // One surface = one element's top edge (or the bottom of the screen) with a heightmap of snow.
  class Surface {
    constructor(el) {
      this.el = el;                 // null for the ground
      this.inNav = !!(el && el.closest('nav'));
      this.h = null;                // Float32Array, one column per CONFIG.col px
      this.r = null;                // last measured rect, viewport px
      this.max = CONFIG.surfaceMax;
    }
    get ground() { return !this.el; }
    // Re-read the rect; resize the heightmap (keeping its snow) when the width changed.
    measure(W, H) {
      const r = this.el ? this.el.getBoundingClientRect() : { left: 0, right: W, top: H, bottom: H, width: W };
      this.r = r;
      if (r.width < 8) return false;
      const n = Math.ceil(r.width / CONFIG.col) + 1;
      if (!this.h || this.h.length !== n) {
        const old = this.h, h = new Float32Array(n);
        if (old) for (let i = 0; i < n; i++) h[i] = old[Math.floor(i * old.length / n)];
        this.h = h;
      }
      this.max = this.ground ? CONFIG.groundMax : clamp(r.width / 26, 4, CONFIG.surfaceMax);
      return r.bottom > -40 && r.top < H + 60;
    }
    idx(x) { return Math.round((x - this.r.left) / CONFIG.col); }
    covers(x) { return x >= this.r.left && x <= this.r.right; }
    depth(x) { const i = this.idx(x); return i < 0 || i >= this.h.length ? 0 : this.h[i]; }
    top(x) { return this.r.top - this.depth(x); } // y of the snow's surface at x
    // Add snow around x, spread over a few columns so a single flake makes a soft lump.
    add(x, amount) {
      const i = this.idx(x), h = this.h;
      for (let k = -2; k <= 2; k++) {
        const j = i + k;
        if (j >= 0 && j < h.length) h[j] = Math.min(this.max, h[j] + amount / (1 + k * k));
      }
    }
    // Remove the snow within radius of x; returns the area taken, px².
    take(x, radius, keep = 0) {
      const a = Math.max(0, this.idx(x - radius)), b = Math.min(this.h.length - 1, this.idx(x + radius));
      let got = 0;
      for (let i = a; i <= b; i++) if (this.h[i] > keep) { got += this.h[i] - keep; this.h[i] = keep; }
      return got * CONFIG.col;
    }
    // Settled snow slumps: a column much taller than its neighbour sheds into it.
    relax() {
      const h = this.h;
      for (let i = 0; i < h.length - 1; i++) {
        const d = h[i] - h[i + 1];
        if (d > 1.3 || d < -1.3) { const m = (d - Math.sign(d) * 1.3) * 0.25; h[i] -= m; h[i + 1] += m; }
      }
    }
    // A light, uneven dusting so the page looks snowed-on the moment it starts.
    dust(level) {
      const h = this.h, ph = Math.random() * 6;
      for (let i = 0; i < h.length; i++)
        h[i] = Math.min(this.max, level * (0.65 + 0.25 * Math.sin(i * 0.23 + ph) + 0.2 * Math.random()));
    }
  }

  class SnowAccumulation {
    constructor() { this.list = []; this.ground = new Surface(null); this.live = []; }
    // Find the elements snow can sit on. Keeps the snow already on elements found before.
    collect(skip) {
      const old = new Map(this.list.map(s => [s.el, s]));
      this.list = [...document.querySelectorAll(CONFIG.surfaces)]
        .filter(el => !skip.contains(el) && (el.tagName !== 'SECTION' || parseFloat(getComputedStyle(el).borderTopWidth) > 0))
        .map(el => old.get(el) || new Surface(el));
    }
    // Measure every surface; `live` keeps the ones on screen, ground last. Surfaces that have
    // scrolled up under the sticky nav (navBottom) drop out until they come back into view.
    measure(W, H, navBottom = 0) {
      this.live = this.list.filter(s => s.measure(W, H) && (s.inNav || s.r.top >= navBottom));
      this.ground.measure(W, H);
      this.live.push(this.ground);
      return this.live;
    }
    // The surface a point is resting on or falling onto: the highest snow top at x below y0.
    under(x, y0) {
      let best = null, bt = Infinity;
      for (const s of this.live) {
        if (!s.covers(x)) continue;
        const t = s.top(x);
        if (t >= y0 - 1 && t < bt) { bt = t; best = s; }
      }
      return best;
    }
    dustAll(level, groundLevel) {
      for (const s of this.list) if (s.h) s.dust(level);
      if (this.ground.h) this.ground.dust(groundLevel);
    }
    clear() { for (const s of [...this.list, this.ground]) if (s.h) s.h.fill(0); }
    relax() { for (const s of this.live) s.relax(); }
  }

  /* ====================== SnowfallEngine ====================== */
  class SnowfallEngine {
    constructor(acc) { this.acc = acc; this.flakes = []; this.wind = 0; }
    resize(W, H) {
      const n = clamp(Math.round(CONFIG.density * W * H / 1.6e6), 24, 170);
      this.flakes = Array.from({ length: n }, () => this.spawn({}, W, H, true));
    }
    // Depth z (0 far … 1 near) sets size, speed, sway and opacity together, so the snow has depth.
    spawn(f, W, H, anywhere) {
      const z = Math.random() ** 1.7;   // mostly small, distant flakes
      f.z = z;
      f.r = 0.7 + z * 2.4;
      f.fall = 28 + z * 75;             // terminal fall speed, px/s
      f.a = 0.45 + z * 0.5;
      f.sway = rnd(0.5, 1.4); f.amp = 6 + z * 16; f.ph = Math.random() * 6.28;
      f.x = rnd(-20, W + 20); f.y = anywhere ? rnd(-10, H) : rnd(-40, -6);
      f.vx = 0; f.vy = f.fall;
      return f;
    }
    // ptr: { x, y, vx, vy, on } pointer state; moving the pointer stirs nearby flakes.
    step(dt, t, W, H, ptr) {
      // Wind: slow gusts from a few summed sines (cheap smooth noise), stronger on near flakes.
      this.wind = 16 * Math.sin(t * 0.11) + 10 * Math.sin(t * 0.29 + 1.7) + 6 * Math.sin(t * 0.73 + 0.4);
      const live = this.acc.live, kx = Math.min(1, dt * 1.6), ky = Math.min(1, dt * 2.5);
      for (const f of this.flakes) {
        let tx = this.wind * (0.35 + 0.65 * f.z) + Math.cos(t * f.sway + f.ph) * f.amp * f.sway;
        let ty = f.fall;
        if (ptr.on) {
          const dx = f.x - ptr.x, dy = f.y - ptr.y, d2 = dx * dx + dy * dy;
          if (d2 < 8100) { const k = 1 - Math.sqrt(d2) / 90; tx += ptr.vx * k * 0.8; ty += ptr.vy * k * 0.5; }
        }
        f.vx += (tx - f.vx) * kx;       // air drag pulls each flake toward the wind
        f.vy += (ty - f.vy) * ky;       // and toward its terminal speed (gravity vs drag)
        const py = f.y;
        f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.x < -30) f.x += W + 60; else if (f.x > W + 30) f.x -= W + 60;
        if (f.y > H + 10 || f.y < -60) { this.spawn(f, W, H, false); continue; }
        // Landing: did it cross the top of any snow it's above?
        for (const s of live) {
          if (!s.covers(f.x)) continue;
          const top = s.top(f.x);
          if (py <= top && f.y >= top) { s.add(f.x, f.r * CONFIG.gain); this.spawn(f, W, H, false); break; }
        }
      }
    }
  }

  /* ====================== Snowball, Puffs ====================== */
  class Snowball {
    constructor(x, y, area) {
      this.x = x; this.y = y; this.vx = 0; this.vy = 0; this.rot = 0;
      this.area = area;     // the snow it's made of, px²; radius follows from it
      this.on = null;       // resting: { s: Surface, rx } or stacked: { ball }
      this.held = false;
      this.born = performance.now();
    }
    get r() { return clamp(Math.sqrt(this.area / Math.PI), 3, CONFIG.maxRadius); }
    grow(a) { this.area = Math.min(Math.PI * CONFIG.maxRadius ** 2, this.area + a); }
    get moving() { return this.held || !this.on || Math.abs(this.vx) > 2; }
  }

  // Snow dust: little particles for impacts, scooping and the snowman.
  class Puffs {
    constructor() { this.p = []; }
    burst(x, y, n, speed, up = 1) {
      for (let i = 0; i < n && this.p.length < 320; i++) {
        const a = -Math.PI / 2 + rnd(-1.3, 1.3) * up, v = rnd(0.3, 1) * speed;
        this.p.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: rnd(0.6, 1.8), life: 1, fade: rnd(1.1, 1.8) });
      }
    }
    step(dt) {
      const d = Math.pow(0.15, dt);
      this.p = this.p.filter(q => (q.life -= dt * q.fade) > 0);
      for (const q of this.p) { q.vx *= d; q.vy = q.vy * d + 520 * dt; q.x += q.vx * dt; q.y += q.vy * dt; }
    }
  }

  /* ====================== Snowman ====================== */
  class Snowman {
    constructor(radii, x, y) {
      this.r = radii;                 // [base, middle, head]
      this.x = x; this.y = y;         // base ball centre
      this.vy = 0; this.on = null; this.held = false;
      this.wear = Object.fromEntries(CONFIG.accessories.map(([k]) => [k, true]));
      this.phase = Math.random() * 6.28;
      this.blinkAt = 0; this.nextBlink = performance.now() / 1000 + rnd(2, 4);
      this.dustIn = rnd(0.6, 1.4);
    }
    // Ball centres, bottom to top; each ball sinks a little into the one below.
    centres() {
      const [a, b, c] = this.r, y1 = this.y - a - b * 0.78, y2 = y1 - b - c * 0.8;
      return [[this.x, this.y, a], [this.x, y1, b], [this.x, y2, c]];
    }
    hit(px, py) {
      return this.centres().some(([x, y, r]) => (px - x) ** 2 + (py - y) ** 2 < (r + 4) ** 2)
        || (this.wear.hat && Math.abs(px - this.x) < this.r[2] && py < this.centres()[2][1] && py > this.centres()[2][1] - this.r[2] * 2.1);
    }
    // Physics: rest on a surface (moving with it as the page scrolls), fall when dropped.
    step(dt, acc, gravity) {
      if (this.held) return;
      if (this.on) {
        const s = this.on.s;
        this.x = s.r.left + this.on.rx;
        if (!s.covers(this.x)) { this.on = null; this.vy = 0; }
        else { this.y = s.top(this.x) - this.r[0] + 2; return; }
      }
      const prev = this.y + this.r[0];
      this.vy += gravity * dt; this.y += this.vy * dt;
      const s = acc.under(this.x, prev - 1);
      if (s && this.y + this.r[0] >= s.top(this.x)) { this.on = { s, rx: this.x - s.r.left }; this.vy = 0; return 'landed'; }
    }
    draw(ctx, t, dark, still) {
      const [[x0, y0, a], [x1, y1, b], [x2, y2, c]] = this.centres();
      const sway = still ? 0 : Math.sin(t * 0.9 + this.phase) * 0.025;  // a gentle lean
      // contact shadow
      ctx.fillStyle = dark ? 'rgba(0,0,0,.35)' : 'rgba(42,27,18,.13)';
      ctx.beginPath(); ctx.ellipse(x0 + 3, y0 + a - 1, a * 0.95, 3.2, 0, 0, 6.28); ctx.fill();
      Renderer.ball(ctx, x0, y0, a, 0.4, dark);
      ctx.save();
      ctx.translate(x0, y0 - a * 0.5); ctx.rotate(sway); ctx.translate(-x0, -(y0 - a * 0.5));
      const w = this.wear, stick = dark ? '#7A5236' : '#5B3A24', coal = '#221A15';
      if (w.arms) { // twig arms with a little fork, waving very slightly
        const wave = still ? 0 : Math.sin(t * 1.4 + this.phase) * 0.12;
        ctx.strokeStyle = stick; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.6, b * 0.08);
        for (const side of [-1, 1]) {
          const ang = side < 0 ? Math.PI + 0.45 - wave : -0.45 + wave, sx = x1 + side * b * 0.82, sy = y1 - b * 0.1;
          const len = b * 1.35, ex = sx + Math.cos(ang) * len, ey = sy + Math.sin(ang) * len;
          ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey);
          const fx = sx + Math.cos(ang) * len * 0.62, fy = sy + Math.sin(ang) * len * 0.62;
          ctx.moveTo(fx, fy); ctx.lineTo(fx + Math.cos(ang - side * 0.7) * len * 0.3, fy + Math.sin(ang - side * 0.7) * len * 0.3);
          ctx.stroke();
        }
      }
      Renderer.ball(ctx, x1, y1, b, 0.4, dark);
      if (w.buttons) {
        ctx.fillStyle = coal;
        for (const k of [-0.35, 0.05, 0.45]) { ctx.beginPath(); ctx.arc(x1, y1 + k * b, Math.max(1.3, b * 0.075), 0, 6.28); ctx.fill(); }
      }
      Renderer.ball(ctx, x2, y2, c, 0.4, dark);
      if (w.scarf) { // a wrap at the neck and a tail that swings
        const ny = y2 + c * 0.78, sw = still ? 0 : Math.sin(t * 1.7 + this.phase) * 0.15;
        ctx.fillStyle = '#C2410C';
        ctx.beginPath(); ctx.ellipse(x2, ny, c * 1.02, c * 0.24, 0, 0, 6.28); ctx.fill();
        ctx.save(); ctx.translate(x2 + c * 0.45, ny); ctx.rotate(sw);
        ctx.fillRect(-c * 0.16, 0, c * 0.34, c * 1.05);
        ctx.fillStyle = '#F97316'; ctx.fillRect(-c * 0.16, c * 0.5, c * 0.34, c * 0.14); ctx.fillRect(-c * 0.16, c * 0.8, c * 0.34, c * 0.14);
        ctx.restore();
        ctx.fillStyle = '#F97316'; ctx.beginPath(); ctx.ellipse(x2, ny, c * 1.02, c * 0.07, 0, 0, 6.28); ctx.fill();
      }
      if (w.eyes) { // coal eyes that blink now and then
        const now = t;
        if (!still && now > this.nextBlink) { this.blinkAt = now; this.nextBlink = now + rnd(2.5, 6); }
        const k = still ? 1 : clamp(Math.abs(now - this.blinkAt - 0.08) / 0.08, 0.08, 1);
        ctx.fillStyle = coal;
        for (const side of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x2 + side * c * 0.32, y2 - c * 0.18, c * 0.09, c * 0.1 * k, 0, 0, 6.28); ctx.fill(); }
      }
      if (w.nose) { // carrot
        ctx.fillStyle = '#F97316';
        ctx.beginPath(); ctx.moveTo(x2, y2 - c * 0.08); ctx.lineTo(x2 + c * 0.85, y2 + c * 0.06); ctx.lineTo(x2, y2 + c * 0.14); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#C2410C'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(x2 + c * 0.25, y2 - c * 0.04); ctx.lineTo(x2 + c * 0.3, y2 + c * 0.08); ctx.moveTo(x2 + c * 0.5, y2); ctx.lineTo(x2 + c * 0.54, y2 + c * 0.08); ctx.stroke();
      }
      if (w.hat) { // top hat with an orange band
        const hy = y2 - c * 0.72;
        ctx.fillStyle = dark ? '#0E0B09' : '#2A1B12';
        ctx.beginPath(); ctx.ellipse(x2, hy, c * 0.95, c * 0.16, -0.08, 0, 6.28); ctx.fill();
        ctx.fillRect(x2 - c * 0.58, hy - c * 1.0, c * 1.16, c * 1.0);
        ctx.fillStyle = '#C2410C'; ctx.fillRect(x2 - c * 0.58, hy - c * 0.32, c * 1.16, c * 0.2);
        if (dark) { ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1; ctx.strokeRect(x2 - c * 0.58, hy - c * 1.0, c * 1.16, c * 1.0); }
      }
      ctx.restore();
    }
  }

  /* ====================== Renderer ====================== */
  const Renderer = {
    // A pile of settled snow: smoothed, uneven top; soft shading; ends rounded off.
    pile(ctx, s, dark) {
      const h = s.h, n = h.length, L = s.r.left, T = s.r.top, Wd = s.r.width;
      let peak = 0;
      for (let i = 0; i < n; i++) if (h[i] > peak) peak = h[i];
      if (peak < 0.35) return;
      const edge = i => s.ground ? 1 : Math.min(1, (i + 0.6) / 2.5, (n - i - 0.4) / 2.5);
      const g = ctx.createLinearGradient(0, T - peak, 0, T + 2);
      g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, dark ? '#C9D4E2' : '#E3EBF4');
      ctx.fillStyle = g;
      ctx.shadowColor = dark ? 'rgba(0,0,0,.45)' : 'rgba(42,27,18,.2)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1;
      // The snow's upper outline, smoothed through column midpoints.
      const top = () => {
        let px = L - 1.5, py = T - h[0] * edge(0);
        ctx.lineTo(px, py);
        for (let i = 1; i < n; i++) {
          const x = L + Math.min(i * CONFIG.col, Wd) + (i === n - 1 ? 1.5 : 0), y = T - h[i] * edge(i);
          ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
          px = x; py = y;
        }
        ctx.lineTo(px, py);
      };
      ctx.beginPath(); ctx.moveTo(L - 1.5, T + 2); top(); ctx.lineTo(L + Wd + 1.5, T + 2); ctx.closePath(); ctx.fill();
      ctx.shadowColor = 'transparent';
      if (!dark) { // a faint blue-grey edge so white snow still reads on a white page
        ctx.strokeStyle = 'rgba(120,142,170,.38)'; ctx.lineWidth = 0.75;
        ctx.beginPath(); ctx.moveTo(L - 1.5, T + 2); top(); ctx.lineTo(L + Wd + 1.5, T + 2); ctx.stroke();
      }
    },
    // A snowball: blue-white shading lit from the top left, a few flecks that turn as it rolls.
    ball(ctx, x, y, r, rot, dark) {
      const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r);
      g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.65, dark ? '#E9EEF4' : '#F3F6FA'); g.addColorStop(1, dark ? '#B9C5D3' : '#D3DDE8');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.fill();
      ctx.strokeStyle = dark ? 'rgba(255,255,255,.22)' : 'rgba(80,100,125,.22)'; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.fillStyle = 'rgba(120,135,155,.3)';
      for (let k = 0; k < 5; k++) {
        const a = rot + k * 1.9, d = r * (0.25 + 0.13 * k);
        ctx.beginPath(); ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9, Math.max(0.7, r * 0.04), 0, 6.28); ctx.fill();
      }
    },
    // Flakes in three opacity bands so each band is one path and one fill.
    flakes(ctx, flakes, dark) {
      ctx.fillStyle = '#FFFFFF';
      if (!dark) { ctx.strokeStyle = 'rgba(110,132,160,.5)'; ctx.lineWidth = 0.6; }
      for (const [lo, hi, a] of [[0, 0.34, 0.55], [0.34, 0.67, 0.8], [0.67, 1.01, 0.95]]) {
        ctx.globalAlpha = a; ctx.beginPath();
        for (const f of flakes) if (f.z >= lo && f.z < hi) { ctx.moveTo(f.x + f.r, f.y); ctx.arc(f.x, f.y, f.r, 0, 6.28); }
        ctx.fill(); if (!dark) ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
    dust(ctx, puffs, dark) {
      ctx.fillStyle = '#FFFFFF';
      for (const q of puffs) {
        ctx.globalAlpha = q.life * 0.9; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.28); ctx.fill();
        if (!dark) { ctx.strokeStyle = 'rgba(110,132,160,.4)'; ctx.lineWidth = 0.5; ctx.stroke(); }
      }
      ctx.globalAlpha = 1;
    }
  };

  /* ====================== SnowControlPanel ====================== */
  class SnowControlPanel {
    constructor(app) {
      this.app = app;
      const el = this.el = document.createElement('div');
      el.className = 'lis-panel';
      el.setAttribute('role', 'region');
      el.setAttribute('aria-label', 'Let it snow controls');
      el.innerHTML = `
        <div class="lis-head">
          <button type="button" class="lis-title" data-act="fold" aria-expanded="true" aria-controls="lis-body"><span aria-hidden="true">❄</span> Let it snow</button>
          <button type="button" class="lis-x" data-act="close" aria-label="Turn snow off" title="Turn snow off (Ctrl+Shift+S)">×</button>
        </div>
        <div class="lis-body" id="lis-body">
          <p class="lis-hint" aria-live="polite"></p>
          <div class="lis-row">
            <button type="button" data-act="pause" aria-pressed="false">Pause snowfall</button>
            <button type="button" data-act="clear">Clear snow</button>
          </div>
          <div class="lis-row">
            <button type="button" data-act="roll">Roll a snowball</button>
            <button type="button" data-act="build">Build snowman</button>
          </div>
          <div class="lis-man" hidden>
            <div class="lis-chips" role="group" aria-label="Snowman accessories">
              ${CONFIG.accessories.map(([k, l]) => `<button type="button" class="lis-chip" data-wear="${k}" aria-pressed="true">${l}</button>`).join('')}
            </div>
            <button type="button" data-act="remove">Remove snowman</button>
          </div>
        </div>`;
      this.toast = document.createElement('div');
      this.toast.className = 'lis-toast';
      this.toast.setAttribute('role', 'status');
      el.addEventListener('click', e => this.click(e));
      document.body.append(el, this.toast);
      const pref = ss.get(KEY.panel); // folded by default on phones, where it would cover the page
      this.fold(pref ? pref === 'folded' : matchMedia('(max-width: 640px)').matches);
    }
    click(e) {
      const b = e.target.closest('button');
      if (!b) return;
      const a = this.app, act = b.dataset.act, wear = b.dataset.wear;
      if (wear) { a.wear(wear); return; }
      if (act === 'fold') this.fold(b.getAttribute('aria-expanded') === 'true');
      else if (act === 'close') a.stop(true);
      else if (act === 'pause') a.setPaused(!a.paused);
      else if (act === 'clear') a.clearSnow();
      else if (act === 'roll') a.rollBall();
      else if (act === 'build') a.buildSnowman();
      else if (act === 'remove') a.removeSnowman();
    }
    fold(folded) {
      this.el.classList.toggle('folded', folded);
      this.el.querySelector('[data-act=fold]').setAttribute('aria-expanded', !folded);
      ss.set(KEY.panel, folded ? 'folded' : 'open');
    }
    // Reflect the app's state: pause label, what to do next, snowman accessories.
    update() {
      const a = this.app, q = s => this.el.querySelector(s);
      const p = q('[data-act=pause]');
      p.setAttribute('aria-pressed', a.paused); p.textContent = a.paused ? 'Resume snowfall' : 'Pause snowfall';
      const loose = a.balls.filter(b => !b.held).length;
      q('[data-act=build]').disabled = loose < 3;
      q('[data-act=build]').title = loose < 3 ? `Roll ${3 - loose} more snowball${3 - loose === 1 ? '' : 's'} first` : 'Stack your three biggest snowballs';
      q('.lis-man').hidden = !a.snowman;
      if (a.snowman) this.el.querySelectorAll('[data-wear]').forEach(c => c.setAttribute('aria-pressed', a.snowman.wear[c.dataset.wear]));
      const hint = a.snowman ? 'Drag your snowman to move it. Dress it below.'
        : loose >= 3 ? 'Drop one snowball onto another to stack them, or press Build snowman.'
        : loose ? 'Throw it, or roll it along the snow to make it bigger.'
        : 'Drag through settled snow to scoop up a snowball.';
      const h = q('.lis-hint');
      if (h.textContent !== hint) h.textContent = hint;
    }
    say(text) {
      this.toast.textContent = text;
      this.toast.classList.add('on');
      clearTimeout(this.tt);
      this.tt = setTimeout(() => this.toast.classList.remove('on'), 4200);
    }
    remove() { clearTimeout(this.tt); this.el.remove(); this.toast.remove(); }
  }

  /* ====================== App ====================== */
  const App = {
    on: false, paused: false, balls: [], snowman: null,

    start() {
      if (this.on) return;
      this.on = true;
      this.still = matchMedia('(prefers-reduced-motion: reduce)');
      this.ac = new AbortController();
      const sig = { signal: this.ac.signal };
      const cv = this.cv = document.createElement('canvas');
      cv.className = 'lis-canvas'; cv.setAttribute('aria-hidden', 'true');
      document.body.append(cv);
      this.ctx = cv.getContext('2d');
      this.acc = new SnowAccumulation();
      this.snow = new SnowfallEngine(this.acc);
      this.puffs = new Puffs();
      this.panel = new SnowControlPanel(this);
      this.ptr = { x: -1e4, y: -1e4, vx: 0, vy: 0, on: false, hist: [] };
      this.grab = null; this.eat = false; this.last = 0; this.raf = 0;
      this.paused = ss.get(KEY.paused) === '1';
      this.resize();
      this.acc.dustAll(this.still.matches ? 5 : 2.2, this.still.matches ? 14 : 8);

      addEventListener('resize', () => { clearTimeout(this.rt); this.rt = setTimeout(() => this.resize(), 120); }, sig);
      addEventListener('scroll', () => this.kick(), { passive: true, ...sig });
      document.addEventListener('visibilitychange', () => this.kick(), sig);
      this.still.addEventListener('change', () => this.kick(), sig);
      addEventListener('pointermove', e => this.move(e), { passive: true, ...sig });
      addEventListener('pointerdown', e => this.down(e), { capture: true, ...sig });
      addEventListener('pointerup', e => this.up(e), sig);
      addEventListener('pointercancel', e => this.up(e), sig);
      // Stop the page scrolling only while a touch is carrying snow.
      addEventListener('touchstart', e => { if (this.grab) e.preventDefault(); }, { passive: false, ...sig });
      addEventListener('touchmove', e => { if (this.grab) e.preventDefault(); }, { passive: false, ...sig });
      // A press that picked up snow must not also click or select what's underneath.
      addEventListener('click', e => { if (this.eat) { e.preventDefault(); e.stopPropagation(); this.eat = false; } }, { capture: true, ...sig });
      addEventListener('selectstart', e => { if (this.grab) e.preventDefault(); }, sig);
      document.addEventListener('pointerleave', () => { this.ptr.on = false; }, sig);
      // Theme switches recolour the canvas.
      this.mo = new MutationObserver(() => this.kick());
      this.mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

      this.panel.update();
      this.panel.say(CONFIG.message);
      dispatchEvent(new CustomEvent('letitsnow', { detail: { on: true } }));
      this.kick();
    },

    // Remove everything the snow added; seasons.js hears 'letitsnow' and updates the nav button.
    stop() {
      if (!this.on) return;
      this.on = false;
      cancelAnimationFrame(this.raf); this.raf = 0;
      clearTimeout(this.rt);
      this.ac.abort(); this.mo.disconnect();
      this.cv.remove(); this.panel.remove();
      this.balls = []; this.snowman = null; this.grab = null;
      document.documentElement.classList.remove('lis-grabbing');
      dispatchEvent(new CustomEvent('letitsnow', { detail: { on: false } }));
    },

    isOn() { return this.on; },

    resize() {
      const dpr = Math.min(2, devicePixelRatio || 1);
      this.W = innerWidth; this.H = innerHeight;
      this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.acc.collect(this.panel.el);
      this.acc.measure(this.W, this.H);
      this.snow.resize(this.W, this.H);
      this.kick();
    },

    /* ---------- loop ---------- */
    // Run the loop only while something moves: falling snow, a moving ball, dust, the snowman's
    // idle animation. Otherwise draw once on demand (scroll, resize, theme change).
    busy() {
      if (document.hidden) return false;
      const still = this.still.matches;
      return (!this.paused && !still) || this.grab || this.puffs.p.length
        || this.balls.some(b => b.moving) || (this.snowman && (!still || this.snowman.held || !this.snowman.on));
    },
    kick() { if (this.on && !this.raf && !document.hidden) this.raf = requestAnimationFrame(ts => this.frame(ts)); },

    frame(ts) {
      this.raf = 0;
      if (!this.on) return;
      const dt = this.last && ts - this.last < 200 ? Math.min(0.033, (ts - this.last) / 1000) : 0.016;
      this.last = ts;
      const t = ts / 1000, still = this.still.matches, { W, H, ctx } = this;
      // The sticky nav's bottom edge: snow below it is clipped there so it never paints over the nav.
      let nav = 0;
      for (const n of document.querySelectorAll('nav')) { const b = n.getBoundingClientRect(); if (b.width && b.top <= 1 && b.bottom > nav) nav = b.bottom; }
      this.acc.measure(W, H, nav);
      if (!this.paused && !still) this.snow.step(dt, t, W, H, this.ptr);
      this.stepBalls(dt);
      if (this.snowman) this.stepSnowman(dt, t, still);
      this.puffs.step(dt);
      this.acc.relax();
      // ---- draw ----
      const dark = document.documentElement.dataset.theme === 'dark';
      ctx.clearRect(0, 0, W, H);
      for (const s of this.acc.live) if (s.inNav) Renderer.pile(ctx, s, dark);
      ctx.save(); ctx.beginPath(); ctx.rect(0, nav, W, H - nav); ctx.clip();
      for (const s of this.acc.live) if (!s.inNav) Renderer.pile(ctx, s, dark);
      if (this.snowman) this.snowman.draw(ctx, t, dark, still);
      for (const b of this.balls) {
        if (b.held) continue;
        if (b.on) { ctx.fillStyle = dark ? 'rgba(0,0,0,.3)' : 'rgba(42,27,18,.12)'; ctx.beginPath(); ctx.ellipse(b.x + 2, b.y + b.r - 1, b.r * 0.85, 2.4, 0, 0, 6.28); ctx.fill(); }
        Renderer.ball(ctx, b.x, b.y, b.r, b.rot, dark);
      }
      ctx.restore();
      if (!still || !this.paused) Renderer.flakes(ctx, this.snow.flakes, dark);
      Renderer.dust(ctx, this.puffs.p, dark);
      const g = this.grab;
      if (g && g.ball) Renderer.ball(ctx, g.ball.x, g.ball.y, g.ball.r, g.ball.rot, dark);
      if (this.panelDirty) { this.panelDirty = false; this.panel.update(); }
      if (this.busy()) this.kick();
    },

    /* ---------- snowballs ---------- */
    stepBalls(dt) {
      const acc = this.acc, W = this.W, g = CONFIG.gravity, balls = this.balls;
      for (const b of balls) {
        if (b.held) continue;
        if (b.on && b.on.ball) { // stacked: ride on the ball below
          const B = b.on.ball;
          if (!balls.includes(B) || B.held) { b.on = null; b.vy = 0; }
          else { b.x = B.x; b.y = B.y - B.r - b.r * 0.8; b.vx = 0; continue; }
        }
        if (b.on) { // rolling or resting on snow: moves with its element as the page scrolls
          const s = b.on.s;
          b.on.rx += b.vx * dt;
          b.x = s.r.left + b.on.rx;
          if (!s.covers(b.x)) { b.on = null; b.vy = 0; continue; } // rolled off the edge
          b.vx *= Math.pow(0.3, dt);      // snow is sticky
          if (Math.abs(b.vx) < 2) b.vx = 0;
          b.rot += b.vx * dt / b.r;
          // Rolling picks up the snow it passes over, so the ball grows.
          if (b.vx) b.grow(s.take(b.x, b.r * 0.5, 0.6));
          b.y = s.top(b.x) - b.r + 1.5;
          if (b.x < b.r || b.x > W - b.r) { b.vx = -b.vx * 0.5; b.on.rx = clamp(b.x, b.r, W - b.r) - s.r.left; }
          continue;
        }
        // flying
        const prevBottom = b.y + b.r;
        b.vy += g * dt; b.vx *= Math.pow(0.85, dt);
        b.x += b.vx * dt; b.y += b.vy * dt;
        b.rot += b.vx * dt / b.r * 0.5;
        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.5; }
        else if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.5; }
        const s = acc.under(b.x, prevBottom - 2);
        if (s && b.y + b.r >= s.top(b.x) && b.vy > 0) {
          const top = s.top(b.x), hit = b.vy;
          b.y = top - b.r + 1.5;
          if (hit > 340) { // bounce, kicking up snow
            b.vy = -hit * 0.3; b.vx *= 0.75;
            this.puffs.burst(b.x, top, 6 + Math.min(14, hit / 60 | 0), Math.min(260, hit * 0.35));
          } else {
            b.vy = 0; b.on = { s, rx: b.x - s.r.left };
            if (hit > 140) this.puffs.burst(b.x, top, 4, 90);
            this.panelDirty = true;
          }
        }
      }
      // Ball against ball: stack a smaller ball dropped on a bigger one, otherwise bounce apart.
      for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i], c = balls[j];
        if (a.held || c.held || (a.on && a.on.ball === c) || (c.on && c.on.ball === a)) continue;
        const dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy), min = a.r + c.r;
        if (d >= min || d < 0.01) continue;
        const nx = dx / d, ny = dy / d;
        const [top, bot] = a.y < c.y ? [a, c] : [c, a];
        const rel = Math.hypot(top.vx - bot.vx, top.vy - bot.vy);
        if (bot.on && !top.on && Math.abs(ny) > 0.7 && top.r < bot.r * 1.2 && rel < 1100 && !this.stackedOn(bot, top)) {
          top.on = { ball: bot }; top.vx = top.vy = 0;
          this.puffs.burst(top.x, top.y + top.r, 5, 80);
          this.panelDirty = true;
          this.checkSnowman(top);
          continue;
        }
        // separate (resting balls only slide sideways) and exchange momentum
        const ma = a.r * a.r, mc = c.r * c.r, over = min - d;
        const pa = mc / (ma + mc), pc = ma / (ma + mc);
        if (a.on) { if (a.on.s) a.on.rx -= nx * over * pa; } else { a.x -= nx * over * pa; a.y -= ny * over * pa; }
        if (c.on) { if (c.on.s) c.on.rx += nx * over * pc; } else { c.x += nx * over * pc; c.y += ny * over * pc; }
        const vn = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
        if (vn < 0) {
          const imp = -(1 + 0.4) * vn / (1 / ma + 1 / mc);
          a.vx -= imp * nx / ma; c.vx += imp * nx / mc;
          if (!a.on) a.vy -= imp * ny / ma;
          if (!c.on) c.vy += imp * ny / mc;
          if (-vn > 200) this.puffs.burst(a.x + nx * a.r, a.y + ny * a.r, 8, Math.min(240, -vn * 0.4));
        }
      }
    },
    stackedOn(bot, top) { for (let b = bot; b && b.on; b = b.on.ball) if (b === top) return true; return false; },

    // Three balls stacked, biggest at the bottom, on snow: that's a snowman.
    checkSnowman(top) {
      const mid = top.on && top.on.ball, base = mid && mid.on && mid.on.ball;
      if (!base || !base.on || !base.on.s) return;
      this.makeSnowman([base, mid, top]);
    },

    makeSnowman(three) {
      three.sort((p, q) => q.r - p.r);
      const [b0] = three;
      // Make sure the three sizes clearly step down.
      const r0 = Math.max(12, three[0].r), r1 = Math.max(9, Math.min(three[1].r, r0 * 0.8)), r2 = Math.max(7, Math.min(three[2].r, r1 * 0.78));
      const surf = b0.on && b0.on.s ? b0.on.s : this.acc.under(b0.x, b0.y) || this.acc.ground;
      if (this.snowman) this.poof(this.snowman);
      const m = new Snowman([r0, r1, r2], clamp(b0.x, r0, this.W - r0), b0.y);
      m.on = { s: surf, rx: m.x - surf.r.left };
      this.snowman = m;
      this.balls = this.balls.filter(b => !three.includes(b) && !(b.on && three.includes(b.on.ball)));
      this.puffs.burst(m.x, m.y - r0, 16, 160);
      this.panel.say('You built a snowman! ⛄ Dress it up in the snow panel.');
      this.panelDirty = true;
    },

    stepSnowman(dt, t, still) {
      const m = this.snowman;
      if (m.step(dt, this.acc, CONFIG.gravity) === 'landed') this.puffs.burst(m.x, m.y + m.r[0], 10, 140);
      // Now and then a little snow dust falls off its shoulders.
      if (!still && !m.held && (m.dustIn -= dt) < 0) {
        m.dustIn = rnd(0.7, 1.8);
        const [, [x1, y1, b]] = m.centres();
        this.puffs.burst(x1 + rnd(-b, b) * 0.7, y1 - b * 0.6, 2, 30);
      }
    },

    poof(m) { for (const [x, y, r] of m.centres()) this.puffs.burst(x, y, 10, r * 6); },

    /* ---------- input ---------- */
    move(e) {
      const p = this.ptr, now = performance.now();
      p.hist.push([now, e.clientX, e.clientY]);
      while (p.hist.length > 2 && now - p.hist[0][0] > 90) p.hist.shift();
      const [t0, x0, y0] = p.hist[0], span = Math.max(16, now - t0) / 1000;
      p.vx = (e.clientX - x0) / span; p.vy = (e.clientY - y0) / span;
      p.x = e.clientX; p.y = e.clientY; p.on = e.pointerType === 'mouse' || !!this.grab;
      const g = this.grab;
      if (!g) return;
      if (g.ball) {
        g.ball.x = p.x; g.ball.y = p.y;
        g.ball.rot += p.vx * 0.0015;
        const got = this.scoop(p.x, p.y, Math.max(10, g.ball.r * 0.9));
        if (got) g.ball.grow(got);
      } else if (g.man) { g.man.x = clamp(p.x + g.dx, g.man.r[0], this.W - g.man.r[0]); g.man.y = p.y + g.dy; }
      this.kick();
    },

    // Take the settled snow near (x, y). A new press (`strict`) must land on the snow itself, never
    // more than a few px inside the element under it, so buttons and links keep their clicks.
    scoop(x, y, radius, strict) {
      let got = 0;
      for (const s of this.acc.live) {
        if (x < s.r.left - radius || x > s.r.right + radius) continue;
        const d = s.depth(clamp(x, s.r.left, s.r.right));
        if (d < 0.6) continue;
        if (strict ? y > s.r.top + strict || y < s.r.top - d - 10 : Math.abs(y - (s.r.top - d / 2)) > radius + d / 2 + 6) continue;
        got += s.take(x, radius);
      }
      if (got > 4) this.puffs.burst(x, y, 2, 70);
      return got;
    },

    hitBall(x, y) {
      for (let i = this.balls.length - 1; i >= 0; i--) {
        const b = this.balls[i];
        if ((x - b.x) ** 2 + (y - b.y) ** 2 < (b.r + 8) ** 2) return b;
      }
      return null;
    },

    down(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (this.panel.el.contains(e.target)) return;
      const x = e.clientX, y = e.clientY, touch = e.pointerType !== 'mouse';
      this.move(e);
      let grab = null;
      const m = this.snowman;
      if (m && m.hit(x, y)) {
        m.held = true; m.on = null;
        grab = { man: m, dx: m.x - x, dy: m.y - y };
      } else {
        const b = this.hitBall(x, y);
        if (b) {
          b.held = true; b.on = null;
          for (const o of this.balls) if (o.on && o.on.ball === b) { o.on = null; o.vy = 0; } // what sat on it tumbles
          grab = { ball: b };
        } else if (this.balls.length < CONFIG.maxBalls + 2) {
          const got = this.scoop(x, y, touch ? 18 : 12, touch ? 6 : 3);
          if (got > 6) {
            const nb = new Snowball(x, y, Math.max(30, got));
            nb.held = true;
            this.balls.push(nb);
            grab = { ball: nb };
            this.trim();
          }
        }
      }
      if (!grab) return;
      this.grab = grab;
      this.eat = true;
      this.panelDirty = true;
      e.preventDefault();
      document.documentElement.classList.add('lis-grabbing');
      this.kick();
    },

    up() {
      const g = this.grab;
      if (!g) return;
      this.grab = null;
      setTimeout(() => { this.eat = false; }); // the click (if any) has fired by now
      document.documentElement.classList.remove('lis-grabbing');
      const p = this.ptr, still = this.still.matches, now = performance.now();
      // Throw speed: how far the pointer went over the last ~90 ms. Holding still before letting go
      // (no recent moves) just drops the ball.
      const recent = p.hist.filter(h => now - h[0] < 90);
      if (recent.length < 2) p.vx = p.vy = 0;
      else { const [t0, x0, y0] = recent[0], span = Math.max(16, now - t0) / 1000; p.vx = (p.x - x0) / span; p.vy = (p.y - y0) / span; }
      if (g.ball) { // throw with the pointer's recent velocity
        const b = g.ball;
        b.held = false;
        b.vx = still ? 0 : clamp(p.vx, -1800, 1800);
        b.vy = still ? 0 : clamp(p.vy, -1800, 1800);
        this.settle(b.x, b.y, b.r, (top, s) => { b.y = top - b.r + 1.5; b.vy = 0; if (Math.abs(b.vx) < 120) { b.vx = 0; b.on = { s, rx: b.x - s.r.left }; } });
      }
      if (g.man) {
        const m = g.man; m.held = false; m.vy = 0;
        this.settle(m.x, m.y, m.r[0], (top, s) => { m.y = top - m.r[0] + 2; m.on = { s, rx: m.x - s.r.left }; });
      }
      if (!this.ptr.on) this.ptr.x = this.ptr.y = -1e4;
      this.panelDirty = true;
      this.kick();
    },

    // Let go with a ball sunk into the snow it was scooped from: lift it onto that surface rather
    // than let it drop through to whatever is below.
    settle(x, y, r, put) {
      for (const s of this.acc.live) {
        if (!s.covers(x)) continue;
        const top = s.top(x);
        if (top > y - r && top < y + r) { put(top, s); return; }
      }
    },

    // Keep the number of loose snowballs in check: the oldest crumbles.
    trim() {
      const loose = this.balls.filter(b => !b.held);
      if (loose.length <= CONFIG.maxBalls) return;
      const old = loose.sort((p, q) => p.born - q.born)[0];
      this.puffs.burst(old.x, old.y, 10, old.r * 5);
      this.balls = this.balls.filter(b => b !== old && !(b.on && b.on.ball === old));
    },

    /* ---------- panel actions ---------- */
    setPaused(v) {
      this.paused = v; ss.set(KEY.paused, v ? '1' : '0');
      this.panel.update(); this.kick();
    },
    clearSnow() {
      this.acc.clear();
      for (const b of this.balls) this.puffs.burst(b.x, b.y, 8, b.r * 5);
      this.balls = [];
      this.panel.update(); this.kick();
    },
    // Keyboard and touch friendly: roll a snowball along the bottom drift. Successive balls come
    // out big, medium, small, ready to stack.
    rollBall() {
      const sizes = [26, 19, 13], n = this.balls.length % 3, r = sizes[n], G = this.acc.ground;
      const x = clamp(this.W * (0.25 + 0.25 * n) + rnd(-30, 30), r, this.W - r);
      G.take(x, r * 1.2, 0.6);
      const b = new Snowball(x, G.top(x) - r, Math.PI * r * r);
      b.on = { s: G, rx: x }; b.vx = this.still.matches ? 0 : rnd(-60, 60);
      this.balls.push(b); this.trim();
      this.puffs.burst(x, G.r.top, 6, 90);
      this.panel.update(); this.kick();
    },
    buildSnowman() {
      const loose = this.balls.filter(b => !b.held).sort((p, q) => q.r - p.r);
      if (loose.length < 3) return;
      this.makeSnowman(loose.slice(0, 3));
      this.panel.update(); this.kick();
    },
    removeSnowman() {
      if (!this.snowman) return;
      this.poof(this.snowman); this.snowman = null;
      this.panel.update(); this.kick();
    },
    wear(k) {
      if (!this.snowman) return;
      this.snowman.wear[k] = !this.snowman.wear[k];
      this.panel.update(); this.kick();
    }
  };

  // Turn the styles on with the script, so pages pay nothing until the snow is wanted.
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = (document.currentScript && document.currentScript.dataset.css) || 'snow.css';
  document.head.append(css);

  window.LetItSnow = { start: () => App.start(), stop: () => App.stop(), isOn: () => App.on };
})();
