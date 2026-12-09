/* ═══════════════════════════════════════════
   DESKTOP WIDGET — today and tomorrow at a glance (desktop app only)
   Vertex KANBAN System

   Shows the feed the app window publishes (desktop/web/widget-feed.js).
   The widget holds no data of its own: ticking a time block or opening a
   task is sent to the app window, which applies it like any other change.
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

  function dayHtml(day, withHeading) {
    const parts = [];
    if (withHeading) parts.push(`<div class="w-day-title">${esc(day.label)} · ${esc(dayName(day.date))}</div>`);

    if (day.focus.length) {
      parts.push('<div class="w-section">Top 3</div><ul class="w-list">');
      day.focus.forEach(f => parts.push(`<li class="w-item${f.done ? ' done' : ''}"><span class="w-star" aria-hidden="true">★</span>${titleHtml(f.title, f.taskId)}</li>`));
      parts.push('</ul>');
    }

    if (day.blocks.length) {
      parts.push('<div class="w-section">Schedule</div><ul class="w-list">');
      day.blocks.forEach(b => parts.push(`
        <li class="w-item${b.done ? ' done' : ''}">
          <input type="checkbox" data-block="${esc(b.id)}" data-date="${esc(day.date)}" ${b.done ? 'checked' : ''} aria-label="Mark ${esc(b.title)} done">
          <span class="w-time">${esc(b.time)}</span>
          ${b.color ? `<span class="w-dot" style="background:${color(b.color)}"></span>` : ''}
          ${titleHtml(b.title, b.taskId)}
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
      parts.push(`<div class="w-empty">Nothing planned for ${day.label === 'Today' ? 'today' : 'tomorrow'}.<br>Use <strong>☀ Today</strong> on a task in Vertex to plan it.</div>`);
    }
    return `<section class="w-day">${parts.join('')}</section>`;
  }

  /** The body for a feed and tab (signed out and loading included). */
  function body(feed, tab) {
    if (!feed) return '<div class="w-empty">Waiting for Vertex…</div>';
    if (!feed.signedIn) return '<div class="w-empty"><strong>Sign in to Vertex</strong> to see your day here.</div>';
    const [today, tomorrow] = feed.days;
    if (tab === 'tomorrow') return dayHtml(tomorrow, false);
    if (tab === 'both') return dayHtml(today, true) + dayHtml(tomorrow, true);
    return dayHtml(today, false);
  }

  return { TABS, MODES, MODE_UI, esc, color, nextMode, validTab, validMode, dayName, openCount, body };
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

  function render() {
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab ? 'true' : 'false'));
    const days = feed && feed.signedIn ? feed.days : [];
    $('cToday').textContent = days[0] ? String(WidgetView.openCount(days[0]) || '') : '';
    $('cTomorrow').textContent = days[1] ? String(WidgetView.openCount(days[1]) || '') : '';
    $('wDate').textContent = days[0] ? `${WidgetView.dayName(days[0].date)}${feed.user ? ` · ${feed.user.name}` : ''}` : '';
    $('wBody').innerHTML = WidgetView.body(feed, tab);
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
  }

  const act = action => invoke('widget_action', { action }).catch(err => console.error('widget_action', err));

  // Layer changes run one after another, in click order (commands run in parallel otherwise).
  let layerQueue = Promise.resolve();
  const applyMode = next => {
    layerQueue = layerQueue.then(() => invoke('widget_set_mode', { mode: next })).catch(err => console.error('widget_set_mode', err));
    return layerQueue;
  };

  document.addEventListener('click', e => {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      tab = WidgetView.validTab(tabBtn.dataset.tab);
      localStorage.setItem(TAB_KEY, tab);
      render();
      return;
    }
    const open = e.target.closest('[data-open-task]');
    if (open) { act({ kind: 'open-task', taskId: open.dataset.openTask }); return; }
    if (e.target.closest('#wOpen')) { act({ kind: 'open-app' }); return; }
    if (e.target.closest('#wClose')) { invoke('widget_toggle', { open: false }).catch(console.error); return; }
    if (e.target.closest('#wMode')) {
      mode = WidgetView.nextMode(mode);
      localStorage.setItem(MODE_KEY, mode);
      renderMode();
      applyMode(mode);
    }
  });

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
    tab = WidgetView.TABS[(i + WidgetView.TABS.length) % WidgetView.TABS.length];
    localStorage.setItem(TAB_KEY, tab);
    render();
    $(`tab-${tab}`).focus();
  });

  listen('widget://feed', ({ payload }) => setFeed(payload));
  invoke('widget_feed').then(f => { if (f) setFeed(f); else render(); }).catch(() => render());
  applyMode(mode);
  renderMode();
  render();
})();
