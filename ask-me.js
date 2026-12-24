/*
 * Ask Me: the portfolio chatbot's button and chat window.
 *
 * Answers come from the FastAPI service in backend/ (retrieval over Vishal's resumes and project
 * notes, then a language model). Nothing here is scripted: with no service there are no answers,
 * and with no address in API below the button does not appear at all.
 */
(() => {
  'use strict';

  // The deployed service's address, without a trailing slash, e.g. 'https://ask-me.onrender.com'.
  const API = 'https://ask-me-a1mb.onrender.com';

  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const api = local ? 'http://localhost:8000' : API;
  if (!api || document.querySelector('.ask')) return;

  const EMAIL = 'vishal632005@gmail.com';
  const WELCOME = "Hi! I'm Ask Me. Curious about Vishal's AI/ML work, software engineering projects, technical skills, or experience? Ask away.";
  const IDEAS = ['Tell me about Vishal.', 'Explain his EMMI project.', 'What AI/ML technologies does he use?',
    'What backend experience does he have?', 'Tell me about his freelance experience.', 'What is he currently building?'];
  const KEY = 'ask-me';
  const small = matchMedia('(max-width: 767px)');

  /* ---------- DOM helpers ---------- */
  // Text always goes in as text nodes, so nothing an answer contains can become markup.
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    el.append(...kids.filter(k => k != null));
    return el;
  };
  const icon = (d, size = 18) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(svg.namespaceURI, 'path');
    for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    p.setAttribute('d', d); svg.append(p);
    return svg;
  };
  const link = (url, text) => {
    const ok = /^(https?:\/\/|mailto:)/i.test(url);
    return ok ? h('a', { href: url, ...(url.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noopener noreferrer' }) }, text) : text;
  };

  /* ---------- Markdown: paragraphs, headings, lists, code, bold, italic, links ---------- */
  const INLINE = /`([^`]+)`|\*\*(.+?)\*\*|\*([^*\s][^*]*?)\*|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?'"*])|([\w.+-]+@[\w-]+\.[\w.]*\w)/g;
  const inline = text => {
    const out = []; let at = 0;
    for (const m of text.matchAll(INLINE)) {
      if (m.index > at) out.push(text.slice(at, m.index));
      at = m.index + m[0].length;
      if (m[1]) out.push(h('code', {}, m[1]));
      else if (m[2]) out.push(h('strong', {}, ...inline(m[2])));
      else if (m[3]) out.push(h('em', {}, ...inline(m[3])));
      else if (m[4]) out.push(link(m[5], m[4]));
      else if (m[6]) out.push(link(m[6], m[6].replace(/^https?:\/\//, '')));
      else out.push(link('mailto:' + m[7], m[7]));
    }
    if (at < text.length) out.push(text.slice(at));
    return out;
  };
  const markdown = text => {
    const out = [], lines = text.split('\n');
    let para = [], list = null;
    const flush = () => { if (para.length) out.push(h('p', {}, ...inline(para.join(' ')))); para = []; list = null; };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]; let m;
      if (/^\s*```/.test(line)) {
        flush();
        const code = [];
        while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
        out.push(h('pre', {}, h('code', {}, code.join('\n'))));
      } else if ((m = line.match(/^\s*([-*•]|\d+[.)])\s+(.*)/))) {
        const tag = /\d/.test(m[1]) ? 'ol' : 'ul';
        if (!list || list.localName !== tag) { flush(); list = h(tag); out.push(list); }
        list.append(h('li', {}, ...inline(m[2])));
      } else if ((m = line.match(/^#{1,6}\s+(.*)/))) { flush(); out.push(h('h4', {}, ...inline(m[1]))); }
      else if (!line.trim()) { if (para.length) flush(); }
      else if (list && /^\s{2,}/.test(line)) list.lastChild.append(' ', ...inline(line.trim()));
      else { if (list) flush(); para.push(line.trim()); }
    }
    flush();
    return out;
  };

  /* ---------- State ---------- */
  let turns = []; // { role, content, sources? }
  try { turns = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch (e) {}
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(turns.slice(-40))); } catch (e) {} };
  let state = '', running = null, checking = null, timer = 0, ideas = IDEAS;

  /* ---------- View ---------- */
  const status = h('span', { class: 'ask-state', role: 'status', hidden: true });
  const log = h('div', { class: 'ask-log', role: 'log', 'aria-label': 'Conversation', tabindex: '0' });
  const input = h('textarea', { rows: 1, maxlength: 500, placeholder: "Ask about Vishal's work", 'aria-label': "Ask about Vishal's work", enterkeyhint: 'send' });
  const send = h('button', { type: 'submit' });
  const clear = h('button', { type: 'button', 'aria-label': 'Clear conversation', title: 'Clear conversation', onclick: () => reset() },
    icon('M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5'));
  const form = h('form', { class: 'ask-form', onsubmit: e => { e.preventDefault(); running ? running.abort() : ask(input.value); } }, input, send);
  const panel = h('section', { class: 'ask-panel', role: 'dialog', 'aria-label': 'Ask Me', hidden: true },
    h('header', { class: 'ask-head' },
      h('img', { src: 'img/avatar-badge.webp', alt: '', width: 38, height: 38 }),
      h('div', { class: 'ask-id' }, h('h2', { class: 'ask-name' }, 'Ask Me', status),
        h('p', { class: 'ask-tag' }, "Your AI guide to Vishal's work, skills, and projects.")),
      h('div', { class: 'ask-tools' }, clear,
        h('button', { type: 'button', 'aria-label': 'Minimize', title: 'Minimize', onclick: () => hide() }, icon('M6 18h12')),
        h('button', { type: 'button', 'aria-label': 'Close', title: 'Close', onclick: () => { running?.abort(); hide(); } }, icon('M6 6l12 12M18 6L6 18')))),
    log, form, h('p', { class: 'ask-note' }, "Answers come from Vishal's resumes and project notes. AI can make mistakes."));
  const opener = h('button', { class: 'ask-open', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => show() },
    icon('M20 11.5a7.5 7.5 0 0 1-11 6.6L4.5 19.5l1.4-4.2A7.5 7.5 0 1 1 20 11.5Z', 20), 'Ask Me');
  const root = h('div', { class: 'ask' }, opener, panel);

  const setState = next => {
    state = next;
    status.dataset.state = next;
    status.textContent = { online: 'Online', waking: 'Waking up', offline: 'Offline' }[next] || '';
    status.hidden = !status.textContent;
  };
  const setBusy = busy => {
    send.replaceChildren(busy ? icon('M8 8h8v8H8z') : icon('M12 19V5M6 11l6-6 6 6'));
    send.setAttribute('aria-label', busy ? 'Stop' : 'Send');
    send.disabled = !busy && !input.value.trim();
    clear.disabled = !busy && !turns.length;
    log.setAttribute('aria-busy', busy);
  };
  const atEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  const toEnd = () => { log.scrollTop = log.scrollHeight; };
  const fit = () => { input.style.height = ''; input.style.height = Math.min(120, input.scrollHeight) + 'px'; };

  const sources = list => {
    if (!list?.length) return null;
    const seen = new Set(), items = [];
    for (const s of list) {
      const key = s.document + s.url;
      if (!seen.has(key)) { seen.add(key); items.push(h('span', {}, s.url ? link(s.url, s.document) : s.document)); }
    }
    return h('p', { class: 'ask-src' }, h('span', {}, 'Sources:'), ...items);
  };
  const bubble = t => t.role === 'user' ? h('div', { class: 'ask-me' }, t.content) : h('div', { class: 'ask-bot' }, ...markdown(t.content), sources(t.sources));
  const render = () => {
    log.replaceChildren(h('div', { class: 'ask-bot' }, h('p', {}, WELCOME)));
    if (turns.length) log.append(...turns.map(bubble));
    else log.append(h('div', { class: 'ask-ideas' }, ...ideas.map(q => h('button', { type: 'button', onclick: () => ask(q) }, q, h('span', { 'aria-hidden': 'true' }, '→')))));
    toEnd();
  };

  /* ---------- Service ---------- */
  // The free host sleeps when idle and holds the first request while it wakes, for up to a minute.
  const check = () => checking ||= (async () => {
    const slow = setTimeout(() => setState('waking'), 1500);
    let ok = false;
    try {
      const r = await fetch(api + '/api/health', { signal: AbortSignal.timeout(90000) });
      ok = r.ok && (await r.json()).status === 'ok';
    } catch (e) {}
    clearTimeout(slow); clearTimeout(timer); checking = null;
    setState(ok ? 'online' : 'offline');
    if (!panel.hidden) timer = setTimeout(check, ok ? 60000 : 20000);
    return ok;
  })();
  const loadIdeas = async () => {
    try {
      const list = (await (await fetch(api + '/api/suggestions')).json()).suggestions;
      if (Array.isArray(list) && list.length) { ideas = list; if (!turns.length && !running) render(); }
    } catch (e) {}
  };

  // Reads the reply's server-sent events and hands each one to on(name, data).
  const readEvents = async (body, on) => {
    const reader = body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += value;
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        const name = block.match(/^event: (.*)$/m)?.[1], data = block.match(/^data: (.*)$/m)?.[1];
        if (name && data) on(name, JSON.parse(data));
      }
    }
  };

  const ask = async question => {
    question = question.trim();
    if (!question || running) return;
    const history = turns.slice(-8).map(({ role, content }) => ({ role, content: content.slice(0, 4000) }));
    if (!turns.length) log.querySelector('.ask-ideas')?.remove();
    log.querySelectorAll('.ask-err').forEach(el => el.remove());
    const mine = { role: 'user', content: question };
    turns.push(mine);
    input.value = ''; fit();
    const words = document.createTextNode("Looking through Vishal's work"), wait = h('div', { class: 'ask-wait' }, h('i', {}, h('b')), words);
    const asked = bubble(mine), out = h('div', { class: 'ask-bot', hidden: true });
    log.append(asked, out, wait); toEnd();
    if (!small.matches) input.focus({ preventScroll: true }); // the pressed suggestion is gone
    const job = running = new AbortController();
    const late = setTimeout(() => { words.data = state === 'online' ? 'Still working on it' : 'Waking the server up. This can take a minute'; }, 6000);
    // Give up only after silence, so a slow but steady answer is never cut off.
    let quiet, timedOut = false;
    const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => { timedOut = true; job.abort(); }, 120000); };
    alive(); setBusy(true);

    let text = '', final = null, problem = '';
    try {
      const r = await fetch(api + '/api/chat/stream', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: question, history }), signal: job.signal });
      if (!r.ok) {
        const detail = (await r.json().catch(() => ({}))).detail;
        problem = typeof detail === 'string' ? detail : 'Ask Me could not answer that.';
      } else {
        await readEvents(r.body, (name, data) => {
          if (job.signal.aborted) return;
          alive();
          const follow = atEnd();
          if (name === 'token') {
            text += data.text;
            clearTimeout(late); out.hidden = false; out.replaceChildren(...markdown(text)); wait.hidden = true;
          } else if (name === 'done') final = data;
          else if (name === 'error') problem = data.message;
          if (follow) toEnd();
        });
        if (!final && !problem) problem = 'The answer was cut off.';
      }
    } catch (e) {
      if (!job.signal.aborted || timedOut) problem = timedOut ? 'That took too long.' : "Ask Me can't be reached right now.";
    }
    clearTimeout(late); clearTimeout(quiet); wait.remove();
    if (running !== job) return; // cleared meanwhile
    running = null;

    if (final) {
      const reply = { role: 'assistant', content: final.answer, sources: final.sources };
      turns.push(reply); out.hidden = false; out.replaceChildren(...bubble(reply).childNodes); setState('online');
    } else if (problem || !text) {
      // An answer that failed or was stopped before it began leaves no trace in the conversation.
      turns.pop(); out.remove();
      if (problem) {
        log.append(h('div', { class: 'ask-err', role: 'alert' }, problem + ' You can also email Vishal at ', link('mailto:' + EMAIL, EMAIL), '.',
          h('button', { type: 'button', onclick: () => { asked.remove(); ask(question); } }, 'Try again')));
        check();
      } else { asked.remove(); input.value = question; fit(); if (!turns.length) render(); }
    } else turns.push({ role: 'assistant', content: text.trim() }); // stopped part-way: keep what was written
    save(); setBusy(false); toEnd();
  };

  const reset = () => {
    const job = running; running = null; job?.abort();
    turns = []; save(); render(); setBusy(false); input.focus();
  };

  /* ---------- Open and close ---------- */
  const show = () => {
    panel.hidden = false; opener.hidden = true; opener.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('ask-lock');
    toEnd(); check(); if (!show.done) { show.done = true; loadIdeas(); }
    if (!small.matches) input.focus({ preventScroll: true });
  };
  const hide = () => {
    panel.hidden = true; opener.hidden = false; opener.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('ask-lock');
    clearTimeout(timer); opener.focus({ preventScroll: true });
  };
  input.addEventListener('input', () => { fit(); if (!running) send.disabled = !input.value.trim(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!running) ask(input.value); }
  });
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); hide(); } });
  // On phones the on-screen keyboard shrinks the visible area; keep the input just above it.
  const vv = window.visualViewport;
  const size = () => { panel.style.setProperty('--ask-h', vv.height + 'px'); panel.style.setProperty('--ask-y', vv.offsetTop + 'px'); };
  if (vv) { vv.addEventListener('resize', size); vv.addEventListener('scroll', size); size(); }

  // "Let it snow" listens for presses anywhere on the page to scoop up snow. Keep presses on the chat
  // away from it. This runs first because snow.js only loads once the snow is turned on.
  addEventListener('pointerdown', e => { if (root.contains(e.target)) e.stopImmediatePropagation(); }, true);

  render(); setBusy(false);
  document.body.append(root);
})();
