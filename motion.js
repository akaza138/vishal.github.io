// Shared motion: section reveals, counters, step-through flows, signing avatar.
// Everything stays in its finished state when the visitor prefers reduced motion.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const still = reduce.matches;
  const all = (s, r = document) => [...r.querySelectorAll(s)];
  const onView = (el, fn, opt) => {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting || e.boundingClientRect.bottom < 0) { io.disconnect(); fn(e.isIntersecting); } }), opt);
    io.observe(el);
  };

  // Sections settle in as they enter the screen
  if (!still) {
    all('.d section:not(#top) > .in > *, .d section.in > *, .m section:not(#m-top) > *, body > div > section > .in > *, body > div > section.in > *, body > div > header > *').forEach(el => {
      el.classList.add('rv');
      onView(el, () => {
        el.classList.add('on');
        setTimeout(() => el.classList.remove('rv', 'on'), 1000);
      }, { rootMargin: '0px 0px -8% 0px' });
    });
    // Metrics count up from zero
    all('span').filter(s => !s.children.length && ['−40%', '54', '7.93', '9.7%', '~170 MB', '22'].includes(s.textContent.trim())).forEach(el => {
      const end = el.textContent, num = parseFloat(end.replace(/[^\d.]/g, '')), dp = (end.match(/\.(\d+)/)?.[1] || '').length;
      const show = v => { el.textContent = end.replace(/[\d.]+/, v.toFixed(dp)); };
      onView(el, seen => {
        if (!seen) return;
        const t0 = performance.now();
        const step = t => {
          const p = Math.min(1, Math.max(0, (t - t0) / 1400));
          show(num * (1 - (1 - p) ** 4));
          if (p < 1) requestAnimationFrame(step); else el.textContent = end;
        };
        show(0); requestAnimationFrame(step);
      }, { rootMargin: '0px 0px -10% 0px' });
    });
  }

  // Flows light up step by step: once on arrival, again on hover or tap
  const flow = (box, steps, rows) => {
    if (!box || still) return;
    box.classList.add('flow'); if (rows) box.classList.add('rows');
    steps.forEach(s => s.classList.add('step'));
    let busy = false;
    const play = () => {
      if (busy) return; busy = true;
      box.classList.add('run');
      steps.forEach((s, i) => setTimeout(() => { steps.forEach(x => x.classList.toggle('hot', x === s)); }, i * 420));
      setTimeout(() => { box.classList.remove('run'); steps.forEach(s => s.classList.remove('hot')); busy = false; }, steps.length * 420 + 300);
    };
    onView(box, seen => seen && setTimeout(play, 600), { threshold: 0.6 });
    box.addEventListener('pointerenter', play);
    box.addEventListener('click', play);
  };
  const leaf = (text, root = document) => all('span', root).filter(s => !s.children.length && s.textContent.trim() === text);
  leaf('Draw').filter(s => s.closest('#desk')).forEach(s => { const b = s.parentElement.parentElement; flow(b, [...b.children]); });
  leaf('Draw → Prepare → Input').forEach(s => { const b = s.parentElement.parentElement; flow(b, [...b.children], true); });
  leaf('Speech').forEach(s => { const b = s.parentElement; flow(b, all('.chip', b)); });
  const node = document.querySelector('.node'); if (node) flow(node.parentElement, all('.node'));

  // Avatar signs a sentence: forearms and hands move between poses, tracking markers follow
  const R = [98, 262], LFT = [306, 270];
  const POSES = [ // right arm, right wrist, left arm, left wrist, wave size
    [12, 14, 8, 0, 1], [-10, -16, -14, 8, 2], [8, 22, -10, -14, 5], [-14, 8, 14, 18, 2], [4, -10, -16, -20, 4]
  ];
  const rot = ([x, y], a, [cx, cy]) => {
    const r = a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
  };
  all('svg[viewBox="70 110 260 275"]').forEach(svg => {
    const kids = t => [...svg.children].filter(e => e.tagName === t);
    const paths = kids('path'), gs = kids('g'), circles = kids('circle'), palm = kids('ellipse')[2];
    const fingers = [...gs[1].children], skel = [...gs[2].children], joints = [...gs[3].children], boxes = [...gs[4].children], labels = [...gs[5].children];
    const eyes = [circles[2], circles[3]];
    const scene = svg.parentElement; scene.classList.add('scene');
    const bars = all('[style*="width: 3px"]', scene), barH = bars.map(b => parseFloat(b.style.height));
    const count = all('span', scene).find(s => /^Signing word/.test(s.textContent));
    const line = all('span', scene).find(s => s.children.length === 1 && /^Good\s/.test(s.textContent));
    let words = [];
    if (line && !still) {
      const lit = line.children[0].getAttribute('style');
      line.replaceChildren(...['Good', 'morning', 'how', 'are', 'you?'].flatMap((w, i) => {
        const s = document.createElement('span'); s.textContent = w; words.push(s); return i ? [' ', s] : [s];
      }));
      words.lit = lit;
    }
    let word = 1, at = 0, cur = [0, 0, 0, 0, 0], raf = 0, yaw = 0, pitch = 0, toYaw = 0, toPitch = 0, from = null;
    const say = i => {
      word = i;
      words.forEach((s, k) => k === i ? s.setAttribute('style', words.lit) : s.removeAttribute('style'));
      if (count) count.textContent = `Signing word ${i + 1} of 5`;
    };
    const tilt = () => {
      yaw += (toYaw - yaw) * 0.12; pitch += (toPitch - pitch) * 0.12;
      svg.style.transform = `translate(-50%, -50%) perspective(900px) rotateX(${pitch.toFixed(2)}deg) rotateY(${yaw.toFixed(2)}deg)`;
    };
    const frame = t => {
      if (!at) at = t;
      if (t - at > 1300) { at = t; say((word + 1) % 5); }
      const p = POSES[word], w = Math.sin(t / 130) * cur[4];
      cur = cur.map((v, i) => v + (p[i] - v) * 0.09);
      const [a, b, c, d] = [cur[0] + w * 0.5, cur[1] + w * 2, cur[2] - w * 0.5, cur[3] - w * 2];
      const ra = `rotate(${a} ${R})`, la = `rotate(${c} ${LFT})`, rh = `${ra} rotate(${b} 119 194)`, lh = `${la} rotate(${d} 276 212)`;
      paths[6].setAttribute('transform', ra); paths[7].setAttribute('transform', la);
      palm.setAttribute('transform', rh); circles[4].setAttribute('transform', lh);
      fingers.forEach((f, i) => f.setAttribute('transform', i < 5 ? `${rh} rotate(${Math.sin(t / 260 + i) * cur[4] * 0.8} 121 182)` : lh));
      const rw = rot([118, 192], a, R), lw = rot([276, 210], c, LFT);
      skel[2].setAttribute('d', `M142 298 L98 262 L${rw}`); skel[3].setAttribute('d', `M258 298 L306 270 L${lw}`);
      joints[5].setAttribute('cx', rw[0]); joints[5].setAttribute('cy', rw[1]);
      joints[6].setAttribute('cx', lw[0]); joints[6].setAttribute('cy', lw[1]);
      const rm = rot([120, 172], a, R), lm = rot([271, 190], c, LFT);
      const rt = `translate(${rm[0] - 120} ${rm[1] - 172})`, lt = `translate(${lm[0] - 271} ${lm[1] - 190})`;
      boxes[0].setAttribute('transform', rt); labels[0].setAttribute('transform', rt);
      boxes[1].setAttribute('transform', lt); labels[1].setAttribute('transform', lt);
      const shut = t % 3400 < 130;
      eyes.forEach(e => e.setAttribute('transform', shut ? 'translate(0 192.6) scale(1 .1)' : ''));
      bars.forEach((el, i) => { el.style.height = Math.max(4, barH[i] * (0.65 + 0.5 * Math.sin(t / 110 + i * 1.7))) + 'px'; });
      tilt(); raf = requestAnimationFrame(frame);
    };
    if (!still) {
      say(1);
      new IntersectionObserver(es => {
        const on = es[es.length - 1].isIntersecting;
        if (on && !raf) { at = 0; raf = requestAnimationFrame(frame); }
        if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
      }).observe(scene);
      all('[aria-label="Replay"]', scene).forEach(b => b.addEventListener('click', () => { at = 0; say(0); }));
    }
    // Drag turns the figure; it eases back on release
    scene.addEventListener('pointerdown', e => {
      if (still || e.target.closest('button')) return;
      from = [e.clientX, e.clientY]; scene.setPointerCapture(e.pointerId); scene.classList.add('drag');
    });
    scene.addEventListener('pointermove', e => {
      if (!from) return;
      toYaw = Math.max(-50, Math.min(50, (e.clientX - from[0]) * 0.35));
      toPitch = Math.max(-18, Math.min(18, (from[1] - e.clientY) * 0.15));
    });
    const drop = () => { from = null; toYaw = toPitch = 0; scene.classList.remove('drag'); };
    scene.addEventListener('pointerup', drop); scene.addEventListener('pointercancel', drop);
  });

  // Emmi: a drawn character feeds a small network, layer by layer
  const net = document.querySelector('[data-net]');
  if (net) {
    const NS = 'http://www.w3.org/2000/svg';
    const add = (tag, a, text) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); if (text) e.textContent = text; net.appendChild(e); return e; };
    const GLYPHS = [
      ['7', ['.........', '.#######.', '.#######.', '......##.', '.....##..', '....##...', '....##...', '...##....', '...##....', '.........']],
      ['A', ['.........', '...###...', '..##.##..', '..##.##..', '.##...##.', '.#######.', '.#######.', '.##...##.', '.##...##.', '.........']],
      ['+', ['.........', '....#....', '....#....', '....#....', '.#######.', '.#######.', '....#....', '....#....', '....#....', '.........']],
      ['3', ['.........', '.######..', '......##.', '......##.', '..#####..', '......##.', '......##.', '......##.', '.######..', '.........']]
    ];
    const OUT = ['3', '7', 'A', 'k', '+'], S = 20, X = 40, Y = 90;
    const cells = GLYPHS[0][1].flatMap((r, y) => [...r].map((_, x) => add('rect', { x: X + x * S + 1, y: Y + y * S + 1, width: S - 2, height: S - 2, rx: 3 })));
    const hid = Array.from({ length: 9 }, (_, i) => [390, 62 + i * 32]), out = OUT.map((_, i) => [590, 78 + i * 56]);
    const wires = (a, b) => a.map((p, i) => b.map((q, k) => ({ i, k, el: add('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: '#C2410C' }) }))).flat();
    const src = Array.from({ length: 6 }, (_, i) => [X + 9 * S + 4, Y + 15 + i * 34]);
    const W1 = wires(src, hid), W2 = wires(hid, out);
    const H = hid.map(p => add('circle', { cx: p[0], cy: p[1], r: 10, stroke: '#C2410C' }));
    const O = out.map(p => add('circle', { cx: p[0], cy: p[1], r: 20, stroke: '#C2410C' }));
    const T = out.map((p, i) => add('text', { x: p[0], y: p[1] + 6, 'text-anchor': 'middle', 'font-family': "'Space Grotesk', sans-serif", 'font-weight': 600, 'font-size': 18 }, OUT[i]));
    [['784 pixels', X + 90], ['192 hidden', 390], ['60 outputs', 590]].forEach(([s, x]) => add('text', { x, y: 372, 'text-anchor': 'middle', fill: '#C2410C', 'font-family': "'JetBrains Mono', monospace", 'font-size': 13 }, s));
    const clamp = v => Math.min(1, Math.max(0, v));
    // neurons fade from the page background (--net-rgb, set per theme) to the accent as they fire
    let base = [255, 255, 255];
    const readBase = () => { const v = getComputedStyle(document.documentElement).getPropertyValue('--net-rgb').split(',').map(Number); if (v.length === 3 && !v.some(isNaN)) base = v; };
    const heat = k => `rgb(${[194, 65, 12].map((c, j) => Math.round(base[j] + (c - base[j]) * k))})`;
    readBase();
    addEventListener('themechange', () => { readBase(); if (still) paint(0, 1e5); });
    const paint = (g, t) => { // t in ms: ink, then hidden layer, then outputs
      const [ch, rows] = GLYPHS[g], ink = rows.join(''), total = [...ink].filter(c => c === '#').length;
      let n = 0;
      cells.forEach((c, i) => { const on = ink[i] === '#' && n++ / total < t / 1100; c.setAttribute('fill', on ? '#C2410C' : 'currentColor'); c.setAttribute('fill-opacity', on ? 1 : 0.06); });
      const h = hid.map((_, i) => clamp((t - 1200 - i * 60) / 400) * (0.15 + 0.85 * ((i * 5 + g * 7) % 9) / 8));
      const o = OUT.map((c, i) => clamp((t - 2200) / 500) * (c === ch ? 1 : 0.06 + 0.03 * ((i + g) % 4)));
      W1.forEach(w => w.el.setAttribute('stroke-opacity', 0.05 + 0.3 * h[w.k] * ((w.i + w.k) % 3 ? 0.4 : 1)));
      W2.forEach(w => w.el.setAttribute('stroke-opacity', 0.05 + 0.5 * h[w.i] * o[w.k]));
      H.forEach((e, i) => e.setAttribute('fill', heat(h[i])));
      O.forEach((e, i) => e.setAttribute('fill', heat(o[i])));
      T.forEach((e, i) => e.setAttribute('fill', o[i] > 0.5 ? '#FFFFFF' : 'currentColor'));
    };
    paint(0, 1e5);
    if (!still) {
      let raf = 0, t0 = 0;
      const tick = t => { if (!t0) t0 = t; const e = t - t0; paint(Math.floor(e / 4400) % GLYPHS.length, e % 4400); raf = requestAnimationFrame(tick); };
      new IntersectionObserver(es => {
        const on = es[es.length - 1].isIntersecting;
        if (on && !raf) { t0 = 0; raf = requestAnimationFrame(tick); }
        if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
      }).observe(net);
    }
  }
})();
