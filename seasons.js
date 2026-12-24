/*
 * Seasonal effects and the "Let it snow" Easter egg switch.
 *
 * - Pongal, monsoon and Diwali play automatically on their dates: one fixed canvas over the page,
 *   and the nav's snowflake button turns them off and on (remembered in localStorage).
 * - Winter is opt-in: the snowflake button, or Ctrl+Shift+S, loads snow.js ("Let it snow").
 *   Outside the festival dates the button is the Easter egg's switch all year round.
 *
 * Reads window.SEASONS_CONFIG (seasons.config.js), which must load first.
 * Test a season with ?season=winter|pongal|monsoon|diwali|none (or #season-winter where query
 * strings are stripped). Add ?snow=on to start the snow straight away.
 */
(() => {
  const C = window.SEASONS_CONFIG;
  if (!C) return;
  const btns = document.querySelectorAll('[data-fx-toggle]');

  /* ---------- pick the season ---------- */
  const pad = n => String(n).padStart(2, '0');
  const now = new Date();
  const md = pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  const ymd = now.getFullYear() + '-' + md;
  // String compare works because both sides are zero-padded. "MM-DD" ranges may wrap the year.
  const hit = ([a, b]) => a.length > 5 ? ymd >= a && ymd <= b
    : a <= b ? md >= a && md <= b : md >= a || md <= b;
  const query = new URLSearchParams(location.search);
  const forced = query.get('season') || (location.hash.match(/^#season-(\w+)$/) || [])[1];
  const season = forced
    ? C.seasons.find(s => s.id === forced) || null
    : C.seasons.find(s => s.enabled && s.ranges.some(hit)) || null;
  const ambient = season && !season.easterEgg ? season : null;

  // On/off for the ambient seasons, remembered across visits.
  const store = {
    get() { try { return localStorage.getItem(C.storageKey) !== 'off'; } catch { return true; } },
    set(v) { try { localStorage.setItem(C.storageKey, v ? 'on' : 'off'); } catch {} }
  };
  let on = store.get();

  /* ---------- Let it snow: loaded on demand ---------- */
  const EGG = C.snow;
  let egg = null, loading = null;
  const session = {
    get() { try { return sessionStorage.getItem(EGG.sessionKey); } catch { return null; } },
    set(v) { try { sessionStorage.setItem(EGG.sessionKey, v); } catch {} }
  };
  function loadEgg() {
    return loading || (loading = new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = EGG.src; s.dataset.css = EGG.css; s.onload = () => ok(window.LetItSnow); s.onerror = fail;
      document.body.append(s);
    }));
  }
  async function setSnow(want) {
    const L = await loadEgg().catch(() => null);
    if (!L) return;
    egg = L;
    want ? L.start() : L.stop();
    session.set(want ? 'on' : 'off');
    paint();
  }
  const snowOn = () => !!(egg && egg.isOn());
  // Ctrl+Shift+S toggles the snow anywhere on the page. (Some browsers keep this shortcut for
  // their own screenshot tool; the nav button always works.)
  addEventListener('keydown', e => {
    if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === 'KeyS') {
      e.preventDefault(); setSnow(!snowOn());
    }
  });
  // The panel's close button turns the snow off from inside snow.js.
  addEventListener('letitsnow', e => { session.set(e.detail.on ? 'on' : 'off'); paint(); });

  /* ---------- nav button ---------- */
  function paint() {
    const label = ambient
      ? `Turn seasonal effects ${on ? 'off' : 'on'}`
      : `${snowOn() ? 'Stop' : 'Let it'} snow`;
    btns.forEach(b => {
      b.style.visibility = 'visible';
      b.setAttribute('aria-pressed', ambient ? on : snowOn());
      b.setAttribute('aria-label', label);
      b.setAttribute('aria-keyshortcuts', 'Control+Shift+S');
      b.title = `${label} (Ctrl+Shift+S)`;
    });
  }
  btns.forEach(b => b.addEventListener('click', () => {
    if (ambient) { on = !on; store.set(on); paint(); sync(); }
    else setSnow(!snowOn());
  }));

  // Back on in the same session (or forced with ?snow=on): pick up where the visitor left off.
  if (query.get('snow') === 'on' || session.get() === 'on') setSnow(true);

  /* ---------- ambient seasons (Pongal, monsoon, Diwali) ---------- */
  paint();
  if (!ambient) return;

  let visible = !document.hidden, running = false, raf = 0, last = 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const small = matchMedia('(max-width: 640px)');
  const rnd = ([a, b]) => a + Math.random() * (b - a);
  const pick = a => a[Math.random() * a.length | 0];
  const s = ambient;

  const cv = document.createElement('canvas');
  cv.className = 'season-fx';
  cv.setAttribute('aria-hidden', 'true');
  document.body.append(cv);
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, parts = [], puffs = [];
  // While the visitor has the snow on, the seasonal effect steps aside.
  addEventListener('letitsnow', e => { cv.hidden = e.detail.on; });

  // Diya glow is drawn once to a small sprite and stamped, far cheaper than shadowBlur per frame.
  const glow = {};
  const sprite = col => glow[col] || (glow[col] = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, '#FFF7E0'); r.addColorStop(0.18, col); r.addColorStop(1, 'rgba(249,115,22,0)');
    g.fillStyle = r; g.fillRect(0, 0, 32, 32); return c;
  })());

  // Each particle gets a fresh start; `first` scatters the initial batch over the whole screen.
  function spawn(p, first) {
    const dur = rnd(s.duration);
    p.size = rnd(s.size); p.a = rnd(s.alpha); p.c = pick(s.colors);
    p.x = Math.random() * W;
    p.v = (H + 40) / dur;                 // px per second
    p.ph = Math.random() * 6.28;          // sway phase
    p.sw = s.id === 'monsoon' ? 0 : rnd([6, 18]); // sway amplitude
    p.f = rnd([0.3, 0.8]);                // sway speed
    p.ox = p.vx = p.vy = 0;               // pointer push: offset and velocity
    p.rot = Math.random() * 6.28; p.leaf = s.id === 'pongal' && Math.random() < 0.6;
    if (s.id === 'diwali') p.y = first ? Math.random() * H : H + 10;
    else p.y = first ? Math.random() * H : -20;
    return p;
  }

  function resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(rnd(small.matches ? s.countMobile : s.count));
    parts = Array.from({ length: still.matches ? Math.round(n / 3) : n }, () => spawn({}, true));
    if (!running) frame(0);
  }

  function draw(p, t) {
    const x = p.x + p.ox + Math.sin(t * p.f + p.ph) * p.sw;
    ctx.globalAlpha = p.a;
    switch (s.id) {
      case 'monsoon': // thin diagonal streak, falling left to right
        ctx.strokeStyle = p.c; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, p.y); ctx.lineTo(x + p.size * 0.35, p.y + p.size); ctx.stroke();
        break;
      case 'diwali': { // fades out as it rises
        ctx.globalAlpha = p.a * Math.max(0, Math.min(1, p.y / H));
        const z = p.size * 6;
        ctx.drawImage(sprite(p.c), x - z / 2, p.y - z / 2, z, z);
        break;
      }
      default: // pongal
        ctx.fillStyle = p.c;
        if (p.leaf) { // slim sugarcane leaf, slowly turning
          ctx.save(); ctx.translate(x, p.y); ctx.rotate(p.rot + t * 0.3);
          ctx.beginPath(); ctx.ellipse(0, 0, p.size * 0.28, p.size * 1.3, 0, 0, 6.28); ctx.fill(); ctx.restore();
        } else { ctx.beginPath(); ctx.arc(x, p.y, p.size * 0.35, 0, 6.28); ctx.fill(); } // kolam dot
    }
  }

  // Pointer is tracked on window (the canvas never takes events). Particles near it are nudged away
  // and ease back; a press throws a small puff. Both are off with reduced motion.
  const R = 110, PUSH = 900;
  const ptr = { x: -1e4, y: -1e4 };
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { ptr.x = e.clientX; ptr.y = e.clientY; } }, { passive: true });
  document.addEventListener('pointerleave', () => { ptr.x = ptr.y = -1e4; });
  addEventListener('pointerdown', e => {
    if (!running || s.id === 'monsoon' || cv.hidden) return;
    for (let i = 0; i < 12; i++) {
      const p = spawn({}, true), a = Math.random() * 6.28, sp = rnd([90, 260]);
      Object.assign(p, { x: e.clientX, y: e.clientY, sw: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, base: p.a, size: p.size * 0.8 });
      puffs.push(p);
    }
  }, { passive: true });

  function frame(ts) {
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
    const t = ts / 1000, up = s.id === 'diwali', damp = Math.pow(0.03, dt);
    ctx.clearRect(0, 0, W, H);
    if (on && !(still.matches && s.id === 'monsoon')) {
      for (const p of parts) {
        p.y += (up ? -p.v : p.v) * dt;
        if (s.id !== 'monsoon') { // rain just falls through
          const dx = p.x + p.ox - ptr.x, dy = p.y - ptr.y, d = Math.hypot(dx, dy);
          if (d < R && d > 0.1) { const k = PUSH * (1 - d / R) * dt / d; p.vx += dx * k; p.vy += dy * k; }
          p.vx -= p.ox * 2 * dt;          // spring back toward its own column
          p.vx *= damp; p.vy *= damp; p.ox += p.vx * dt; p.y += p.vy * dt;
        }
        if (up ? p.y < -20 : p.y > H + 20) spawn(p, false);
        draw(p, t);
      }
      // Puffs: fly out, slow down, drift with the season (leaves sink, diyas rise) and fade.
      puffs = puffs.filter(p => (p.life -= dt * 0.9) > 0);
      for (const p of puffs) {
        p.vx *= damp; p.vy = p.vy * damp + (up ? -40 : 40) * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.a = p.base * p.life;
        draw(p, t);
      }
    }
    ctx.globalAlpha = 1;
    if (running) raf = requestAnimationFrame(frame);
  }

  // Animate only when on, motion allowed and the tab visible.
  function sync() {
    const go = on && visible && !still.matches;
    if (go && !running) { running = true; last = 0; raf = requestAnimationFrame(frame); }
    if (!go && running) { running = false; cancelAnimationFrame(raf); }
    if (!go) { last = 0; frame(0); } // one static frame (or a clear canvas when off)
  }

  let rt;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(resize, 150); });
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; sync(); });
  still.addEventListener('change', () => { resize(); sync(); });
  document.documentElement.dataset.season = s.id;
  resize(); sync();
})();
