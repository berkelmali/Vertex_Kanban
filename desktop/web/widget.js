/* ═══════════════════════════════════════════
   DESKTOP WIDGETS — your day at a glance (desktop app only)
   Vertex KANBAN System

   Shows the feed the app window publishes (desktop/web/widget-feed.js).
   The widget holds no data of its own: ticking a time block or a Top 3 item,
   opening a task, or adding one, is sent to the app window, which applies it
   like any other change and answers with the next feed.
   There can be up to four, each in a window of its own with this page: Up next,
   Top 3, Due, or the whole Day. How one is laid out depends on its real size
   (a small Day shows what is up next). Board, colour, opacity, position and
   parts are chosen in its right-click menu, which also adds and removes widgets;
   Rust keeps all that (desktop/src-tauri/src/settings.rs).
   ═══════════════════════════════════════════ */

/** Pure rendering, kept apart from Tauri so it can be tested in Node. */
const WidgetView = (() => {
  const TABS = ['today', 'tomorrow', 'both'];
  const MODES = ['top', 'desktop', 'normal'];
  const MODE_LABELS = { top: 'On top of other windows', desktop: 'On the desktop', normal: 'Like a normal window' };
  /** Until Rust has answered (the same defaults as settings.rs). */
  const DEFAULTS = { kind: 'day', mode: 'top', board: null, colour: 'teal', opacity: 100, show: { focus: true, schedule: true, due: true } };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const color = value => (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#9a8b7a');
  const nextMode = mode => MODES[(MODES.indexOf(mode) + 1) % MODES.length];
  const validTab = tab => (TABS.includes(tab) ? tab : 'today');

  /** The layout for a window of this size (CSS pixels). */
  function layout(width, height) {
    if (width < 260) return 'small';
    if (height < 260) return 'medium';
    return width < 560 ? 'large' : 'wide';
  }

  /** What a widget of this kind shows at this size: 'next', 'focus', 'due' or 'day'. */
  const view = (kind, size) => (kind === 'day' && size === 'small' ? 'next' : kind);

  function dayName(date) {
    const [y, m, d] = String(date).split('-').map(Number);
    if (!y || !m || !d) return '';
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }

  /** The chosen board's name; '' for every board, also when the chosen one is gone. */
  function boardName(feed, id) {
    return (id && feed && (feed.boards || []).find(b => b.id === id)?.name) || '';
  }

  /** The feed with only the chosen board and, on a Day widget, the chosen parts. Time blocks and Top 3 items without a task belong to no board. */
  function filterFeed(feed, settings) {
    if (!feed || !feed.signedIn) return feed;
    const board = boardName(feed, settings.board) ? settings.board : null;
    const pick = (list, on) => (on ? list.filter(x => !board || x.board === board) : []);
    const { focus, schedule, due } = settings.kind === 'day' ? settings.show : DEFAULTS.show;
    return { ...feed, days: feed.days.map(d => ({ ...d, blocks: pick(d.blocks, schedule), focus: pick(d.focus, focus), due: pick(d.due, due) })) };
  }

  function openCount(day) {
    if (!day) return 0;
    return day.blocks.filter(b => !b.done).length + day.due.length;
  }

  function titleHtml(text, taskId) {
    return taskId
      ? `<button type="button" class="w-title" data-open-task="${esc(taskId)}" title="${esc(text)} (open in Vertex)">${esc(text)}</button>`
      : `<span class="w-title" title="${esc(text)}">${esc(text)}</span>`;
  }

  /** The tick box of a time block or a Top 3 item. Tasks have none: company tasks go through approval. */
  function tickHtml(item, date) {
    const what = item.slot === undefined ? `data-block="${esc(item.id)}"` : `data-focus="${esc(item.slot)}" data-title="${esc(item.title)}"`;
    return `<input type="checkbox" ${what} data-date="${esc(date)}" ${item.done ? 'checked' : ''}${item.locked ? ' disabled title="Its task is done"' : ''} aria-label="Mark ${esc(item.title)} done">`;
  }

  /** This moment as the feed counts it: { date, hour, minute }. */
  function clock(d = new Date()) {
    const two = n => String(n).padStart(2, '0');
    return { date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, hour: d.getHours(), minute: d.getMinutes() };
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

  /** Time blocks and Top 3 done out of all; null when nothing is planned. */
  function progress(day) {
    const all = day ? [...day.blocks, ...day.focus] : [];
    return all.length ? { done: all.filter(x => x.done).length, total: all.length } : null;
  }

  /** How long until a time block starts, or is left of it. */
  function until(block, now) {
    const minutes = (block.hour - now.hour) * 60 - now.minute;
    if (minutes <= 0) return `${60 + minutes} min left`;
    const [h, m] = [Math.floor(minutes / 60), minutes % 60];
    return `in ${[h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ')}`;
  }

  /**
   * The one thing to show when there is room for one: this hour's block, the next, one left open,
   * then the Top 3 and what is due, and tomorrow's first block once today is done. null: nothing at all.
   */
  function upNext(feed, now) {
    const [today, tomorrow] = feed.days;
    const open = today.date === now.date ? today.blocks.filter(b => !b.done) : [];
    const timed = open.find(b => b.hour === now.hour) || open.find(b => b.hour > now.hour);
    if (timed) return { label: timed.hour === now.hour ? 'Now' : 'Up next', item: timed, time: timed.time, when: until(timed, now), date: today.date };
    if (open.length) return { label: 'Still open', item: open.at(-1), time: open.at(-1).time, when: '', date: today.date };
    const focus = today.focus.find(f => !f.done);
    if (focus) return { label: 'Top 3', item: focus, time: '', when: '', date: today.date };
    if (today.due.length) return { label: today.due[0].overdue ? 'Overdue' : 'Due today', item: today.due[0], time: '', when: '' };
    const first = tomorrow.blocks.find(b => !b.done);
    return first ? { label: 'Tomorrow', item: first, time: first.time, when: '' } : null;
  }

  /** Up next. wide: with room for the board, and for what comes after it. */
  function nextHtml(feed, now, wide = false) {
    const n = upNext(feed, now);
    const [today, tomorrow] = feed.days;
    if (!n) return `<div class="w-empty">${progress(today) ? '<strong>All done</strong> for today.' : 'Nothing planned for today.'}</div>`;
    const more = n.label === 'Tomorrow' ? 0 : openCount(today) + today.focus.filter(f => !f.done).length - 1;
    const time = n.time ? `<div class="w-next-time">${esc(n.time)}</div>` : '';
    const tick = n.date ? tickHtml(n.item, n.date) : '';
    if (!wide) {
      return `<div class="w-next w-item${n.time ? '' : ' long'}">${time}
        ${titleHtml(n.item.title, n.item.taskId)}
        <div class="w-next-foot"><span>${esc(n.when || (more > 0 ? `+${more} more` : ''))}</span>${tick}</div>
      </div>`;
    }
    const blocks = (n.label === 'Tomorrow' ? tomorrow : today).blocks;
    const then = n.time ? blocks.slice(blocks.indexOf(n.item) + 1).find(b => !b.done) : null;
    const after = then ? `Then ${then.time} · ${then.title}` : more > 0 ? `+${more} more today` : '';
    const board = boardName(feed, n.item.board) || n.item.project || '';
    return `<div class="w-card">
      <div class="w-next wide w-item">${time}
        <div class="w-next-what">${titleHtml(n.item.title, n.item.taskId)}${board ? `<div class="w-next-board">${esc(board)}</div>` : ''}</div>${tick}
      </div>
      ${after ? `<div class="w-then" title="${esc(after)}">${esc(after)}</div>` : ''}
    </div>`;
  }

  const focusRow = (f, date) => `
        <li class="w-item${f.done ? ' done' : ''}">${tickHtml(f, date)}${titleHtml(f.title, f.taskId)}</li>`;
  const dueRow = t => `
        <li class="w-item">
          <span class="w-dot" style="background:${color(t.color)}"></span>
          ${titleHtml(t.title, t.taskId)}
          ${t.overdue ? '<span class="w-tag late">Overdue</span>' : `<span class="w-tag p-${esc(t.priority)}">${esc(t.priority)}</span>`}
        </li>`;

  /** The Top 3 and Due widgets: one list of today, nothing else. */
  function listHtml(view, day) {
    const rows = view === 'focus' ? day.focus.map(f => focusRow(f, day.date)) : day.due.map(dueRow);
    if (rows.length) return `<ul class="w-list">${rows.join('')}</ul>`;
    return `<div class="w-empty">${view === 'focus' ? 'Nothing in your Top 3 today.' : '<strong>All clear.</strong> Nothing is due today.'}</div>`;
  }

  function dayHtml(day, withHeading, now, parts) {
    const isToday = day.label === 'Today';
    const mark = highlight(day, now);
    const group = (title, rows) => (rows.length ? `<div class="w-group"><div class="w-section">${title}</div><ul class="w-list">${rows.join('')}</ul></div>` : '');
    const html = [
      withHeading ? `<div class="w-day-title">${esc(day.label)} · ${esc(dayName(day.date))}</div>` : '',
      group('Top 3', day.focus.map(f => focusRow(f, day.date))),
      group('Schedule', day.blocks.map(b => `
        <li class="w-item${b.done ? ' done' : ''}${mark[b.id] ? ` is-${mark[b.id].toLowerCase()}` : ''}">
          ${tickHtml(b, day.date)}
          <span class="w-time">${esc(b.time)}</span>
          ${b.color ? `<span class="w-dot" style="background:${color(b.color)}"></span>` : ''}
          ${titleHtml(b.title, b.taskId)}
          ${mark[b.id] ? `<span class="w-tag now">${mark[b.id]}</span>` : ''}
        </li>`)),
      group(isToday ? 'Due' : 'Due tomorrow', day.due.map(dueRow))
    ];
    if (!day.focus.length && !day.blocks.length && !day.due.length) {
      const all = !parts || Object.values(parts).every(Boolean);
      html.push(`<div class="w-empty">Nothing ${all ? 'planned' : 'to show'} for ${isToday ? 'today' : 'tomorrow'}.</div>`);
    }
    return `<section class="w-day">${html.join('')}</section>`;
  }

  /** The body for a feed and tab (signed out and loading included). */
  function body(feed, tab, now = null, parts = null) {
    if (!feed) return '<div class="w-empty">Waiting for Vertex…</div>';
    if (!feed.signedIn) return '<div class="w-empty"><strong>Sign in to Vertex</strong> to see your day here.<button type="button" data-open-app>Open Vertex</button></div>';
    const [today, tomorrow] = feed.days;
    if (tab === 'tomorrow') return dayHtml(tomorrow, false, now, parts);
    if (tab === 'both') return dayHtml(today, true, now, parts) + dayHtml(tomorrow, true, now, parts);
    return dayHtml(today, false, now, parts);
  }

  /** Which rows to leave out first when they do not all fit: done ones, then open ones from the end; Now / Next last. */
  function dropOrder(rows) {
    const at = keep => rows.map((r, i) => (keep(r) ? i : -1)).filter(i => i >= 0);
    return [...at(r => r.done), ...at(r => !r.done && !r.mark).reverse(), ...at(r => !r.done && r.mark).reverse()];
  }

  return { TABS, MODES, MODE_LABELS, DEFAULTS, esc, color, nextMode, validTab, layout, view, dayName, boardName, filterFeed, openCount, clock, highlight, progress, upNext, nextHtml, listHtml, body, dropOrder };
})();

/* ── Wiring (only inside the desktop app) ── */
(() => {
  const tauri = window.__TAURI__;
  if (!tauri || !tauri.core || !tauri.event) return;
  const { invoke } = tauri.core;
  // Which widget this is. Only what is sent to it: without a target, a page also hears the other widgets' events.
  const me = tauri.window ? tauri.window.getCurrentWindow().label : 'widget';
  const listen = (name, fn) => tauri.event.listen(name, fn, { target: me });
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  const TAB_KEY = me === 'widget' ? 'vertex_widget_tab' : `vertex_widget_tab:${me}`; // the widgets share one storage
  const OLD_MODE_KEY = 'vertex_widget_mode'; // versions before the menu kept the position here

  let published = null; // as the app window sent it
  let feed = null; // with only the chosen board and parts
  let settings = null; // until Rust has said which kind of widget this is, nothing is drawn
  let tab = WidgetView.validTab(localStorage.getItem(TAB_KEY));
  let layout = '';
  let view = 'day';
  let expanded = false; // "+N more" was pressed: the whole list, scrolling

  const shownDay = () => (feed && feed.signedIn ? feed.days[tab === 'tomorrow' && view === 'day' ? 1 : 0] : null);

  /** The list is drawn anew on every feed: the same control keeps the keyboard focus. */
  const KEYS = ['block', 'focus', 'openTask', 'more'];
  const keyOf = el => KEYS.filter(k => el.dataset[k] !== undefined).map(k => `${k}:${el.dataset.date || ''}:${el.dataset[k]}`).join();
  function drawBody() {
    const body = $('wBody');
    const at = document.activeElement;
    const key = at && body.contains(at) ? keyOf(at) : '';
    const now = WidgetView.clock();
    const shows = feed && feed.signedIn ? view : 'day'; // signed out and waiting look the same everywhere
    body.innerHTML = (shows === 'next' ? WidgetView.nextHtml(feed, now, layout !== 'small')
      : shows === 'day' ? WidgetView.body(feed, tab, now, settings.show) : WidgetView.listHtml(shows, feed.days[0]))
      + (shows === 'next' ? '' : '<button type="button" class="w-more" data-more="" hidden></button>');
    body.classList.toggle('both', tab === 'both' && shows === 'day');
    fit();
    if (key) [...body.querySelectorAll('input, button')].find(el => !el.closest('[hidden]') && keyOf(el) === key)?.focus();
  }

  /** Leaves out whole rows until the rest fits, and says how many. */
  function fit() {
    const body = $('wBody');
    const more = body.querySelector('[data-more]');
    // The whole list, scrolling. The window is not dragged by it then: that would catch its scroll bar.
    const scrolls = on => {
      body.classList.toggle('all', on);
      if (on) body.dataset.tauriDragRegion = 'false'; else delete body.dataset.tauriDragRegion;
    };
    scrolls(false);
    if (!more) return;
    const rows = [...body.querySelectorAll('.w-item')];
    const order = WidgetView.dropOrder(rows.map(r => ({ done: r.classList.contains('done'), mark: r.matches('.is-now, .is-next') })));
    const drop = n => {
      const out = new Set(order.slice(0, n));
      rows.forEach((r, i) => { r.hidden = out.has(i); });
      body.querySelectorAll('.w-group, .w-day').forEach(g => {
        const own = g.querySelectorAll('.w-item');
        g.hidden = own.length > 0 && [...own].every(r => r.hidden);
      });
      more.hidden = !n;
      more.textContent = `+${n} more`;
    };
    const fits = n => { drop(n); return body.scrollHeight <= body.clientHeight; };
    if (fits(0)) { expanded = false; return; }
    if (expanded) {
      scrolls(true);
      more.hidden = false;
      more.textContent = 'Show less';
      return;
    }
    let [few, enough] = [0, rows.length]; // few does not fit; all left out is the last resort
    while (enough - few > 1) {
      const n = (few + enough) >> 1;
      if (fits(n)) enough = n; else few = n;
    }
    drop(enough);
  }

  function render() {
    if (!settings) return;
    view = WidgetView.view(settings.kind, layout);
    root.dataset.view = view;
    feed = WidgetView.filterFeed(published, settings);
    const days = feed && feed.signedIn ? feed.days : [];
    const board = WidgetView.boardName(feed, settings.board);
    const next = view === 'next' && days.length ? WidgetView.upNext(feed, WidgetView.clock()) : null;
    const day = shownDay();
    const p = WidgetView.progress(view === 'focus' && day ? { blocks: [], focus: day.focus } : day);
    const heading = {
      next: () => [next ? next.label : 'Today', board],
      focus: () => ['Top 3', board],
      due: () => ['Due', board],
      day: () => (tab === 'both' ? [board || 'Today & tomorrow'] : [board || day.label, WidgetView.dayName(day.date)])
    };
    $('wTitle').textContent = day ? heading[view]().filter(Boolean).join(' · ') : 'Vertex';
    document.querySelector('.w-tabs').hidden = !day || view !== 'day';
    document.querySelectorAll('[data-tab]').forEach(b => {
      b.setAttribute('aria-selected', b.dataset.tab === tab ? 'true' : 'false');
      b.tabIndex = b.dataset.tab === tab ? 0 : -1;
    });
    $('cToday').textContent = days[0] ? String(WidgetView.openCount(days[0]) || '') : '';
    $('cTomorrow').textContent = days[1] ? String(WidgetView.openCount(days[1]) || '') : '';
    // At the right of the heading: how far you are, how many are open, or how long until it.
    const [short, long] = !day ? ['', '']
      : view === 'next' ? [layout === 'small' || !next ? '' : next.when]
        : view === 'due' ? [day.due.length ? `${day.due.length} open` : '']
          : p ? [`${p.done}/${p.total}`, `${p.done} of ${p.total} planned items done`] : [''];
    $('wDone').textContent = short;
    $('wDone').setAttribute('aria-label', long || short);
    $('wAdd').hidden = !day;
    $('wText').placeholder = tab === 'tomorrow' && view === 'day' ? 'Add a task for tomorrow…' : 'Add a task for today…';
    drawBody();
  }

  function setFeed(next) {
    published = next;
    render();
    if (next.reply) settleAdd(next.reply);
  }

  function setSettings(next) {
    settings = next;
    root.dataset.colour = next.colour;
    root.dataset.opacity = next.opacity;
    render();
  }

  function setTab(next) {
    if (next === tab || view !== 'day') return;
    const forward = WidgetView.TABS.indexOf(next) > WidgetView.TABS.indexOf(tab);
    tab = WidgetView.validTab(next);
    expanded = false;
    localStorage.setItem(TAB_KEY, tab);
    render();
    // The page turns towards the chosen day.
    $('wBody').classList.remove('turn-next', 'turn-back');
    void $('wBody').offsetWidth;
    $('wBody').classList.add(forward ? 'turn-next' : 'turn-back');
  }

  function showMore(all) {
    const hidden = [...$('wBody').querySelectorAll('.w-item[hidden]')];
    expanded = all;
    fit();
    // Go on with the first row that was not there; back at the top otherwise.
    const row = all ? hidden[0] : null;
    if (row) row.querySelector('input:enabled, button')?.focus();
    else $('wBody').querySelector('[data-more]')?.focus();
  }

  /* ── Quick add: the text stays until the app says the task exists ── */
  let adding = null; // { id, timer }
  let noteTimer = null;
  /** A passing note goes by itself; one about a failure stays until the next. */
  function note(text, bad = false, passing = false) {
    clearTimeout(noteTimer);
    $('wNote').textContent = text;
    $('wNote').classList.toggle('bad', bad);
    if (passing) noteTimer = setTimeout(() => note(''), 4000);
  }
  function openAdd() {
    if ($('wAdd').hidden) return;
    $('wAdd').classList.add('open');
    note('');
    $('wText').focus();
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
    note(reply.msg, !reply.ok, reply.ok);
  }

  function showHelp(open) {
    if ($('wHelp').hidden === !open) return;
    $('wHelp').hidden = !open;
    if (open) $('wHelp').focus();
  }

  /** Refused or not delivered: show what the feed says again. */
  const act = action => invoke('widget_action', { action }).catch(err => { console.error('widget_action', err); render(); });
  const openApp = () => act({ kind: 'open-app' });

  // Changes run one after another, in click order (commands run in parallel otherwise).
  // Rust answers every change, from here or from the menu, with a widget://settings event.
  let changes = Promise.resolve();
  const configure = change => {
    changes = changes.then(() => invoke('widget_configure', { change })).then(() => true, err => { console.error('widget_configure', err); return false; });
    return changes;
  };

  let wantedMode = null; // pressed again before Rust has answered: go on from here
  function cycleMode() {
    if (!settings) return;
    const mode = wantedMode = WidgetView.nextMode(wantedMode || settings.mode);
    note(WidgetView.MODE_LABELS[mode], false, true);
    const mine = configure({ mode });
    mine.then(() => { if (mine === changes) wantedMode = null; });
  }

  const openMenu = (x, y) => invoke('widget_menu', { x, y }).catch(err => console.error('widget_menu', err));

  document.addEventListener('click', e => {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) { setTab(tabBtn.dataset.tab); return; }
    const open = e.target.closest('[data-open-task]');
    if (open) { act({ kind: 'open-task', taskId: open.dataset.openTask }); return; }
    if (e.target.closest('[data-open-app]')) { openApp(); return; }
    if (e.target.closest('[data-more]')) { showMore(!expanded); return; }
    if (e.target.closest('#wHelp')) { showHelp(false); return; }
    if (e.target.closest('#wMenu')) {
      const at = $('wMenu').getBoundingClientRect();
      openMenu(at.left, at.bottom + 2);
    }
  });

  // Right-click, the menu key and Shift+F10. A text field keeps its own menu (paste).
  document.addEventListener('contextmenu', e => {
    if (e.target === $('wText')) return;
    e.preventDefault();
    openMenu(e.clientX, e.clientY);
  });

  $('wAdd').addEventListener('submit', e => { e.preventDefault(); submitAdd(); });
  $('wText').addEventListener('blur', () => { if (!$('wText').value && !adding) $('wAdd').classList.remove('open'); });

  document.addEventListener('change', e => {
    const box = e.target.closest('input[data-block], input[data-focus]');
    if (!box) return;
    box.closest('.w-item').classList.toggle('done', box.checked); // instant; the next feed confirms it
    const { date, block, focus, title } = box.dataset;
    act(block
      ? { kind: 'toggle-block', date, blockId: block, done: box.checked }
      : { kind: 'toggle-focus', date, slot: Number(focus), title, done: box.checked });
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
    const rows = [...$('wBody').querySelectorAll('.w-item:not([hidden]), .w-more:not([hidden])')]
      .map(r => (r.matches('button') ? r : r.querySelector('input:enabled, button'))).filter(Boolean);
    if (!rows.length) return;
    const here = document.activeElement;
    const at = rows.findIndex(el => el === here || el.closest('.w-item')?.contains(here));
    rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, at + step))].focus();
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      showHelp(false);
      // The line goes; what was typed is there again on the next N.
      if (document.activeElement === $('wText')) $('wText').blur();
      if (!adding) { $('wAdd').classList.remove('open'); note(''); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat && !/^Arrow/.test(e.key) || e.target === $('wText')) return;
    const key = e.key.toLowerCase();
    if (!$('wHelp').hidden && /^arrow/.test(key)) return; // scrolls the shortcuts
    const run = {
      n: openAdd,
      1: () => setTab('today'), 2: () => setTab('tomorrow'), 3: () => setTab('both'),
      arrowdown: () => walk(1), arrowup: () => walk(-1),
      p: cycleMode, o: openApp, '?': () => showHelp($('wHelp').hidden)
    }[key];
    if (run) { e.preventDefault(); run(); }
  });

  /* ── Size and time ── */
  function measure() {
    const next = WidgetView.layout(window.innerWidth, window.innerHeight);
    if (next === layout) { fit(); return; }
    layout = next;
    expanded = false;
    root.dataset.layout = next;
    render();
  }
  // The list's own room: the window's size, the quick-add line and its note all change it.
  new ResizeObserver(measure).observe($('wBody'));
  window.addEventListener('resize', measure);
  document.fonts?.ready.then(fit);

  // "Now" and "Next" move with the clock, also when no new feed arrives; Up next counts minutes.
  const moment = () => { const { date, hour, minute } = WidgetView.clock(); return [date, hour, view === 'next' ? minute : ''].join(); };
  let shown = moment();
  setInterval(() => { const m = moment(); if (m !== shown) { shown = m; render(); } }, 5000);

  /* ── Start ── */
  measure();
  listen('widget://feed', ({ payload }) => setFeed(payload));
  listen('widget://settings', ({ payload }) => setSettings(payload));
  listen('widget://keys', () => showHelp(true));
  invoke('widget_feed').then(f => { if (f && !published) setFeed(f); }).catch(err => console.error('widget_feed', err));
  invoke('widget_settings').catch(err => { console.error('widget_settings', err); return WidgetView.DEFAULTS; }).then(first => {
    if (!settings) setSettings(first); // a change that came in meanwhile is newer
    // Once: the position chosen in an earlier version, which had this widget only, moves over to the settings.
    if (me !== 'widget') return;
    const mode = localStorage.getItem(OLD_MODE_KEY);
    if (!WidgetView.MODES.includes(mode)) return;
    configure({ mode }).then(done => { if (done) localStorage.removeItem(OLD_MODE_KEY); });
  });
})();
