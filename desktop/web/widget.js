/* ═══════════════════════════════════════════
   DESKTOP WIDGET — today and tomorrow at a glance (desktop app only)
   Vertex KANBAN System

   Shows the feed the app window publishes (desktop/web/widget-feed.js).
   The widget holds no data of its own: ticking a time block or opening a
   task, or adding one, is sent to the app window, which applies it like any
   other change and answers with the next feed.
   Remembers its tab and where it sits (on top / on the desktop / normal).
   ═══════════════════════════════════════════ */

/** Pure rendering, kept apart from Tauri so it can be tested in Node. */
const WidgetView = (() => {
  const TABS = ['today', 'tomorrow', 'both'];
  const MODES = ['top', 'desktop', 'normal'];
  const MODE_UI = {
    top: { icon: '📌', label: 'Pinned above other windows. Click to put it on the desktop.' },
    desktop: { icon: '🖥', label: 'On the desktop, behind your windows. Click for a normal window.' },
    normal: { icon: '▢', label: 'A normal window. Click to pin it above other windows.' }
  };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const color = value => (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#9a8b7a');
  const nextMode = mode => MODES[(MODES.indexOf(mode) + 1) % MODES.length];
  const validTab = tab => (TABS.includes(tab) ? tab : 'today');
  const validMode = mode => (MODES.includes(mode) ? mode : 'top');

  function dayName(date) {
    const [y, m, d] = String(date).split('-').map(Number);
    if (!y || !m || !d) return '';
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }

  function openCount(day) {
    if (!day) return 0;
    return day.blocks.filter(b => !b.done).length + day.due.length;
  }

  function titleHtml(text, taskId) {
    return taskId
      ? `<button type="button" class="w-title" data-open-task="${esc(taskId)}" title="Open in Vertex">${esc(text)}</button>`
      : `<span class="w-title">${esc(text)}</span>`;
  }

  /** This moment as the feed counts it: { date, hour }. */
  function clock(d = new Date()) {
    const two = n => String(n).padStart(2, '0');
    return { date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, hour: d.getHours() };
  }

  /** What deserves attention now: the open blocks of this hour, or else the next open one. { id: 'Now' | 'Next' } */
  function highlight(day, now) {
    if (!now || day.date !== now.date) return {};
    const open = day.blocks.filter(b => !b.done);
    const current = open.filter(b => b.hour === now.hour);
    if (current.length) return Object.fromEntries(current.map(b => [b.id, 'Now']));
    const next = open.find(b => b.hour > now.hour);
    return next ? { [next.id]: 'Next' } : {};
  }

  /** Time blocks and Top 3 done out of all, for the ring; null when nothing is planned. */
  function progress(day) {
    const all = day ? [...day.blocks, ...day.focus] : [];
    return all.length ? { done: all.filter(x => x.done).length, total: all.length } : null;
  }

  function dayHtml(day, withHeading, now) {
    const parts = [];
    if (withHeading) parts.push(`<div class="w-day-title">${esc(day.label)} · ${esc(dayName(day.date))}</div>`);

    if (day.focus.length) {
      parts.push('<div class="w-section">Top 3</div><ul class="w-list">');
      day.focus.forEach(f => parts.push(`<li class="w-item${f.done ? ' done' : ''}"><span class="w-star" aria-hidden="true">★</span>${titleHtml(f.title, f.taskId)}</li>`));
      parts.push('</ul>');
    }

    if (day.blocks.length) {
      const mark = highlight(day, now);
      parts.push('<div class="w-section">Schedule</div><ul class="w-list">');
      day.blocks.forEach(b => parts.push(`
        <li class="w-item${b.done ? ' done' : ''}${mark[b.id] ? ` is-${mark[b.id].toLowerCase()}` : ''}">
          <input type="checkbox" data-block="${esc(b.id)}" data-date="${esc(day.date)}" ${b.done ? 'checked' : ''} aria-label="Mark ${esc(b.title)} done">
          <span class="w-time">${esc(b.time)}</span>
          ${b.color ? `<span class="w-dot" style="background:${color(b.color)}"></span>` : ''}
          ${titleHtml(b.title, b.taskId)}
          ${mark[b.id] ? `<span class="w-tag now">${mark[b.id]}</span>` : ''}
        </li>`));
      parts.push('</ul>');
    }

    if (day.due.length) {
      parts.push(`<div class="w-section">${day.label === 'Today' ? 'Due' : 'Due tomorrow'}</div><ul class="w-list">`);
      day.due.forEach(t => parts.push(`
        <li class="w-item">
          <span class="w-dot" style="background:${color(t.color)}"></span>
          ${titleHtml(t.title, t.taskId)}
          ${t.overdue ? '<span class="w-tag late">Overdue</span>' : `<span class="w-tag p-${esc(t.priority)}">${esc(t.priority)}</span>`}
        </li>`));
      parts.push('</ul>');
    }

    if (!day.focus.length && !day.blocks.length && !day.due.length) {
      parts.push(`<div class="w-empty">Nothing planned for ${day.label === 'Today' ? 'today' : 'tomorrow'}.<br>Add a task below, or use <strong>☀ Today</strong> on one in Vertex.</div>`);
    }
    return `<section class="w-day">${parts.join('')}</section>`;
  }

  /** The body for a feed and tab (signed out and loading included). */
  function body(feed, tab, now = null) {
    if (!feed) return '<div class="w-empty">Waiting for Vertex…</div>';
    if (!feed.signedIn) return '<div class="w-empty"><strong>Sign in to Vertex</strong> to see your day here.</div>';
    const [today, tomorrow] = feed.days;
    if (tab === 'tomorrow') return dayHtml(tomorrow, false, now);
    if (tab === 'both') return dayHtml(today, true, now) + dayHtml(tomorrow, true, now);
    return dayHtml(today, false, now);
  }

  return { TABS, MODES, MODE_UI, esc, color, nextMode, validTab, validMode, dayName, openCount, clock, highlight, progress, body };
})();

/* ── Wiring (only inside the desktop app) ── */
(() => {
  const tauri = window.__TAURI__;
  if (!tauri || !tauri.core || !tauri.event) return;
  const { invoke } = tauri.core;
  const { listen } = tauri.event;
  const $ = id => document.getElementById(id);
  const TAB_KEY = 'vertex_widget_tab';
  const MODE_KEY = 'vertex_widget_mode';

  let feed = null;
  let tab = WidgetView.validTab(localStorage.getItem(TAB_KEY));
  let mode = WidgetView.validMode(localStorage.getItem(MODE_KEY));
  let receivedAt = null;

  /** The list is drawn anew on every feed: the same control keeps the keyboard focus. */
  function drawBody() {
    const at = document.activeElement;
    const key = at && $('wBody').contains(at) ? [at.dataset.block ? 'block' : 'openTask', at.dataset.block || at.dataset.openTask] : null;
    $('wBody').innerHTML = WidgetView.body(feed, tab, WidgetView.clock());
    if (key) [...$('wBody').querySelectorAll('[data-block], [data-open-task]')].find(el => el.dataset[key[0]] === key[1])?.focus();
  }

  const shownDay = () => (feed && feed.signedIn ? feed.days[tab === 'tomorrow' ? 1 : 0] : null);

  function drawRing() {
    const p = WidgetView.progress(shownDay());
    $('wRing').hidden = !p;
    $('wLogo').hidden = !!p;
    if (!p) return;
    $('wRing').style.setProperty('--p', String(p.done / p.total));
    $('wRing').dataset.text = p.done === p.total ? '✓' : `${p.done}/${p.total}`;
    $('wRing').setAttribute('aria-label', `${p.done} of ${p.total} planned items done`);
  }

  function render() {
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab ? 'true' : 'false'));
    const days = feed && feed.signedIn ? feed.days : [];
    $('cToday').textContent = days[0] ? String(WidgetView.openCount(days[0]) || '') : '';
    $('cTomorrow').textContent = days[1] ? String(WidgetView.openCount(days[1]) || '') : '';
    $('wDate').textContent = days[0] ? `${WidgetView.dayName(days[0].date)}${feed.user ? ` · ${feed.user.name}` : ''}` : '';
    drawBody();
    drawRing();
    $('wAdd').hidden = !(feed && feed.signedIn);
    $('wText').placeholder = tab === 'tomorrow' ? 'Add a task for tomorrow…' : 'Add a task for today…';
    $('wStatus').textContent = receivedAt ? `Updated ${receivedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '';
  }

  function renderMode() {
    const ui = WidgetView.MODE_UI[mode];
    $('wMode').textContent = ui.icon;
    $('wMode').title = ui.label;
    $('wMode').setAttribute('aria-label', ui.label);
  }

  function setFeed(next) {
    feed = next;
    receivedAt = new Date();
    render();
    if (next.reply) settleAdd(next.reply);
  }

  function setTab(next) {
    if (next === tab) return;
    const forward = WidgetView.TABS.indexOf(next) > WidgetView.TABS.indexOf(tab);
    tab = WidgetView.validTab(next);
    localStorage.setItem(TAB_KEY, tab);
    render();
    // The page turns towards the chosen day.
    $('wBody').classList.remove('turn-next', 'turn-back');
    void $('wBody').offsetWidth;
    $('wBody').classList.add(forward ? 'turn-next' : 'turn-back');
  }

  /* ── Quick add: the text stays until the app says the task exists ── */
  let adding = null; // { id, timer }
  function note(text, bad = false) {
    $('wNote').textContent = text;
    $('wNote').classList.toggle('bad', bad);
  }
  function submitAdd() {
    const text = $('wText').value.trim();
    const day = shownDay();
    if (!text || !day || adding) return;
    const id = crypto.randomUUID();
    const failed = msg => settleAdd({ id, ok: false, msg });
    adding = { id, timer: setTimeout(() => failed('Vertex did not answer. Check the app before adding it again.'), 8000) };
    $('wText').readOnly = true;
    note('Adding…');
    invoke('widget_action', { action: { kind: 'quick-add', requestId: id, day: day.date, text } }).catch(() => failed('Could not reach Vertex'));
  }
  function settleAdd(reply) {
    if (!adding || reply.id !== adding.id) return; // an old answer, or one for another widget
    clearTimeout(adding.timer);
    adding = null;
    $('wText').readOnly = false;
    if (reply.ok) $('wText').value = '';
    note(reply.msg, !reply.ok);
  }

  function showHelp(open) {
    $('wHelp').hidden = !open;
    $('wHelpBtn').setAttribute('aria-expanded', String(open));
  }
  const openApp = () => act({ kind: 'open-app' });

  const act = action => invoke('widget_action', { action }).catch(err => console.error('widget_action', err));

  // Layer changes run one after another, in click order (commands run in parallel otherwise).
  let layerQueue = Promise.resolve();
  const applyMode = next => {
    layerQueue = layerQueue.then(() => invoke('widget_set_mode', { mode: next })).catch(err => console.error('widget_set_mode', err));
    return layerQueue;
  };

  function cycleMode() {
    mode = WidgetView.nextMode(mode);
    localStorage.setItem(MODE_KEY, mode);
    renderMode();
    applyMode(mode);
  }

  document.addEventListener('click', e => {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      setTab(tabBtn.dataset.tab);
      return;
    }
    const open = e.target.closest('[data-open-task]');
    if (open) { act({ kind: 'open-task', taskId: open.dataset.openTask }); return; }
    if (e.target.closest('#wOpen')) { openApp(); return; }
    if (e.target.closest('#wHelpBtn')) { showHelp($('wHelp').hidden); return; }
    if (e.target.closest('#wClose')) { invoke('widget_toggle', { open: false }).catch(console.error); return; }
    if (e.target.closest('#wMode')) cycleMode();
  });

  $('wAdd').addEventListener('submit', e => { e.preventDefault(); submitAdd(); });

  document.addEventListener('change', e => {
    const box = e.target.closest('input[data-block]');
    if (!box) return;
    box.closest('.w-item').classList.toggle('done', box.checked); // instant; the next feed confirms it
    act({ kind: 'toggle-block', date: box.dataset.date, blockId: box.dataset.block, done: box.checked });
  });

  // Arrow keys move between tabs (WAI-ARIA tabs pattern).
  document.querySelector('.w-tabs').addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = WidgetView.TABS.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1);
    setTab(WidgetView.TABS[(i + WidgetView.TABS.length) % WidgetView.TABS.length]);
    $(`tab-${tab}`).focus();
  });

  /* ── Keyboard (while the widget has focus) ── */
  function walk(step) {
    const rows = [...$('wBody').querySelectorAll('.w-item')].map(li => li.querySelector('input, button')).filter(Boolean);
    if (!rows.length) return;
    const at = rows.findIndex(el => el.closest('.w-item').contains(document.activeElement));
    rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, at + step))].focus();
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { showHelp(false); if (document.activeElement === $('wText')) $('wText').blur(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat && !/^Arrow/.test(e.key) || e.target === $('wText')) return;
    const key = e.key.toLowerCase();
    const run = {
      n: () => { if (!$('wAdd').hidden) $('wText').focus(); },
      1: () => setTab('today'), 2: () => setTab('tomorrow'), 3: () => setTab('both'),
      arrowdown: () => walk(1), arrowup: () => walk(-1),
      p: cycleMode, o: openApp, '?': () => showHelp($('wHelp').hidden)
    }[key];
    if (run) { e.preventDefault(); run(); }
  });

  // "Now" and "Next" move with the clock, also when no new feed arrives.
  let shownHour = new Date().getHours();
  setInterval(() => { const h = new Date().getHours(); if (h !== shownHour) { shownHour = h; render(); } }, 20000);

  listen('widget://feed', ({ payload }) => setFeed(payload));
  invoke('widget_feed').then(f => { if (f) setFeed(f); else render(); }).catch(() => render());
  applyMode(mode);
  renderMode();
  render();
})();
