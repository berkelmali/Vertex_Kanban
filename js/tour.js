/* ═══════════════════════════════════════════
   HOW TO USE TOUR — One example task, start to finish
   Vertex KANBAN System

   The tour never reads or writes your data: what it shows is worked out
   here from the scene number and the one line you type.
   ═══════════════════════════════════════════ */

const Tour = (() => {
  const SCENES = [
    { id: 'open', title: 'One card', caption: 'One task, start to finish.', move: null },
    { id: 'type', title: 'Type it', caption: "Type it the way you'd say it.", move: 'type' },
    { id: 'move', title: 'Move it', caption: 'Move it when you start.', move: 'move' },
    { id: 'day', title: 'Plan it', caption: 'Plan your day. Only you can see it.', move: null },
    { id: 'team', title: 'Approve it', caption: 'On company boards, finished work waits for approval.', move: 'approve' },
    { id: 'end', title: 'Done', caption: "That's the whole loop.", move: null }
  ];
  const EXAMPLE = 'Send the offer friday !high';
  // What each move asks for: with a mouse, then on a touch screen.
  const HINTS = {
    type: ['Your turn: add when and how important, then press Enter', 'Your turn: tap friday and !high, then Add'],
    move: ['Your turn: drag the card to In Progress, or press Shift + →', 'Your turn: tap the card, then ▶ Start'],
    approve: ['Your turn, as the manager: press Approve', 'Your turn, as the manager: tap the card, then ✅ Approve']
  };
  const PRIORITY = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' };

  /* ── Story ── */
  function readTask(text, today = Utils.dayStr()) {
    const { title, priority, dueDate } = QuickAdd.parse(text, { today });
    return title ? { title, priority, dueDate } : null;
  }

  function describe(task) {
    const due = task.dueDate ? `Due ${Utils.dayName(task.dueDate)}, ${Utils.fmtShort(task.dueDate)}` : 'No due date';
    return `${due} · ${PRIORITY[task.priority]}`;
  }

  const card = (status, { planned = false, team = false, approved = false } = {}) => ({ status, planned, team, approved });

  /* How each scene begins and how it rests. The approver cannot see your plan, so
     "Planned" is gone once the company is there. */
  const STATES = [
    [{ world: true }, {}],
    [{}, {}],
    [{ card: card('todo') }, { card: card('todo') }],
    [{ card: card('inprogress') }, { card: card('inprogress', { planned: true }), planner: true }],
    [{ card: card('inprogress', { planned: true }) }, { card: card('inreview', { team: true }) }],
    [{ card: card('inreview', { team: true }) }, { card: card('done', { team: true, approved: true }), end: true }]
  ];

  function stateAt(index, phase = 'start') {
    const s = { card: null, world: false, planner: false, end: false, ...STATES[index][phase === 'rest' ? 1 : 0] };
    // In Review exists only on company boards.
    const columns = s.card?.team ? ['todo', 'inprogress', 'inreview', 'done'] : ['todo', 'inprogress', 'done'];
    return { columns, ...s, card: s.card && { ...s.card } };
  }

  /* ── Card ──
     The same tags and classes as a card on the board (board.js renderCard), so it
     looks like the real one. Only the move being taught is a button that works. */
  function cardHtml(task, { status, planned, team, approved }) {
    const esc = Utils.esc;
    const overdue = !!task.dueDate && status !== 'done' && task.dueDate < Utils.dayStr();

    const flags = [];
    if (team && !approved) flags.push('<span class="card-flag flag-approval" title="Needs approval to be marked Done">🔒 Approval</span>');
    if (approved) flags.push('<span class="card-flag flag-approved flag-stamp" title="Approved by you">✓ Approved · YOU</span>');
    if (planned) flags.push('<button type="button" class="card-flag flag-today flag-toggle" inert>☀ Planned <span aria-hidden="true">×</span></button>');

    let primary = '';
    if (status === 'todo') primary = '<button class="card-action primary" data-tour="start">Start</button>';
    else if (team && status === 'inreview') primary = '<button class="card-action primary" data-tour="approve">Approve</button>';

    return `
      <div class="task-card priority-${esc(task.priority)}" draggable="true" tabindex="0">
        <div class="task-card-header">
          <div class="task-card-title">${esc(task.title)}</div>
          <button class="btn-icon task-card-menu" aria-label="Task menu" inert>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
          </button>
        </div>
        <div class="task-card-details">
          ${flags.length ? `<div class="task-card-flags">${flags.join('')}</div>` : ''}
          <div class="task-card-footer">
            <div class="task-card-meta">
              <span class="task-badge badge-${esc(task.priority)}">${esc(task.priority)}</span>
              ${task.dueDate ? `<span class="task-date ${overdue ? 'overdue' : ''}">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                ${Utils.fmtShort(task.dueDate)}
              </span>` : ''}
            </div>
            ${team ? `<div class="assignee-stack">${Utils.avatar('you', 'You')}</div>` : ''}
          </div>
        </div>
        <div class="task-card-actions">${primary}</div>
      </div>`;
  }

  /* ── Stage ──
     The frame is built once per opening, so the caption's live region stays in place
     while scenes change inside it. */
  const $ = id => document.getElementById(id);
  const COLUMN_TITLES = { todo: 'To Do', inprogress: 'In Progress', inreview: 'In Review', done: 'Done' };
  const COLUMN_COLORS = { todo: 'todo', inprogress: 'progress', inreview: 'review', done: 'done' }; // --status-*
  const DAY_HOURS = [9, 10, 11];
  // Everything behind the tour that could still be tabbed to. Messages stay usable.
  const BEHIND = ['appView', 'authView', 'notifPanel'];
  let opener = null;
  let at = 0; // the scene on the stage
  let task = null; // what you typed, once entered
  let steps = true; // step by step: scenes stand still and you move between them

  const isOpen = () => !$('tour').hidden;
  const hasMouse = () => matchMedia('(hover:hover) and (pointer:fine)').matches; // asked each time: devices change

  const FRAME = `
    <header class="tour-top">
      <div class="tour-brand"><img src="logokanban.png" alt="" width="28" height="28"><strong>VERTEX</strong></div>
      <span class="tour-count"></span>
      <h2 class="tour-title"></h2>
      <div class="tour-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-tour="back" aria-label="Previous scene">‹</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="forward" aria-label="Next scene">›</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="steps" disabled>Step by step</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="skip">Skip</button>
      </div>
    </header>
    <div class="tour-stage"><div class="tour-camera"><div class="board"></div><aside class="tour-day"></aside></div></div>
    <footer class="tour-foot">
      <p class="tour-caption" aria-live="polite"></p>
      <p class="tour-hint" id="tourHint"></p>
      <div class="tour-controls">
        <button type="button" class="btn btn-ghost btn-sm" data-tour="word" data-word="friday">friday</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="word" data-word="!high">!high</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="do">Do it for me</button>
        <button type="button" class="btn btn-primary" data-tour="next">Next</button>
      </div>
    </footer>`;

  // Only To Do, and only while you are asked to type.
  const QUICK_ADD = `
    <div class="column-footer">
      <form class="quick-add" autocomplete="off">
        <input class="quick-add-input" maxlength="240" aria-label="Quick add a task to To Do">
        <button type="submit" class="btn btn-primary btn-sm" data-tour="add">Add</button>
      </form>
      <div class="quick-hint" aria-live="polite"></div>
    </div>`;

  function columnHtml(status, cards, footer = '') {
    return `
      <div class="column" data-status="${status}">
        <div class="column-header">
          <div class="column-status" style="background:var(--status-${COLUMN_COLORS[status]})"></div>
          <div class="column-title">${COLUMN_TITLES[status]}</div>
          <div class="column-count">${cards.length}</div>
        </div>
        <div class="column-body">${cards.join('')}</div>${footer}
      </div>`;
  }

  function dayHtml(entry) {
    const block = `<div class="tour-block priority-${Utils.esc(entry.priority)}"><span>${Utils.esc(entry.title)}</span></div>`;
    return `<h3>My day</h3><div class="hours">${DAY_HOURS.map(hour => `
      <div class="hour-row" data-hour="${hour}">
        <span class="hour-label">${Utils.hourLabel(hour)}</span>
        <div class="hour-slot">${hour === 10 ? block : ''}</div>
      </div>`).join('')}</div>`;
  }

  /** Puts one scene on the stage as it stands, without motion. */
  function draw(index, phase) {
    const root = $('tour');
    const q = selector => root.querySelector(selector);
    const scene = SCENES[index];
    // A move is made on the scene's outcome so far: only a playing film starts from the beginning.
    const state = stateAt(index, phase === 'playing' ? 'start' : 'rest');
    const shown = task || readTask(EXAMPLE);
    const waiting = phase === 'waiting';
    at = index;
    root.dataset.scene = scene.id;
    root.dataset.phase = phase;
    q('.tour-count').textContent = `${index + 1} / ${SCENES.length}`;
    q('.tour-title').textContent = scene.title;
    q('.tour-caption').textContent = scene.caption;
    q('.tour-hint').textContent = waiting ? HINTS[scene.move][hasMouse() ? 0 : 1] : '';

    const board = q('.board');
    board.dataset.columns = state.columns.length;
    board.innerHTML = state.columns.map(status => columnHtml(status,
      state.card?.status === status ? [cardHtml(shown, state.card)] : [],
      waiting && scene.move === 'type' && status === 'todo' ? QUICK_ADD : '')).join('');
    const field = typedField();
    if (field) { field.value = readTask(EXAMPLE).title; preview(); }
    q('.tour-day').hidden = !state.planner;
    q('.tour-day').innerHTML = state.planner ? dayHtml(shown) : '';

    q('[data-tour="back"]').disabled = index === 0;
    q('[data-tour="forward"]').disabled = index === SCENES.length - 1;
    q('[data-tour="steps"]').setAttribute('aria-pressed', steps);
    root.querySelectorAll('[data-tour="word"]').forEach(b => { b.hidden = !(waiting && scene.move === 'type'); });
    q('[data-tour="do"]').hidden = !waiting;
    q('[data-tour="next"]').hidden = waiting || index === SCENES.length - 1;

    // Stacked or narrow boards scroll: bring the column in question into view.
    const column = q(`.column[data-status="${state.card?.status || 'todo'}"]`);
    board.scrollTo(column.offsetLeft - 16, column.offsetTop - 12);
    takeFocus(scene.move, waiting);
  }

  /** Focus goes to what the move is made with. */
  function takeFocus(move, waiting) {
    const root = $('tour');
    // On a touch screen a focused field would open the keyboard over the tour.
    const selector = { type: hasMouse() ? '.quick-add-input' : null, move: '.task-card', approve: '[data-tour="approve"]' }[waiting && move];
    const target = selector ? root.querySelector(selector) : root;
    if (selector) target.setAttribute('aria-describedby', 'tourHint'); // said once, when focus arrives
    target.focus({ preventScroll: true });
    if (target.matches('input')) target.setSelectionRange(target.value.length, target.value.length);
  }

  /* ── Scenes and moves ── */
  /** Starts a scene from its beginning; there is nothing before the first or after the last. */
  function goTo(index) {
    if (index < 0 || index >= SCENES.length) return;
    draw(index, SCENES[index].move ? 'waiting' : 'rest');
  }

  const finishMove = () => goTo(at + 1);

  function doMove() {
    if (SCENES[at].move === 'type') task = readTask(EXAMPLE);
    finishMove();
  }

  const typedField = () => $('tour').querySelector('.quick-add-input');

  /** The line under the field says what the text will become, as on the board. */
  function preview() {
    const typed = readTask(typedField().value);
    $('tour').querySelector('.quick-hint').textContent = typed ? describe(typed) : '';
  }

  function addWord(word) {
    const field = typedField();
    const words = field.value.split(/\s+/).filter(Boolean);
    if (!words.some(w => w.toLowerCase() === word)) field.value = [...words, word].join(' ');
    preview();
  }

  function submitTyped(e) {
    e.preventDefault();
    const typed = readTask(typedField().value);
    if (!typed) { $('tour').querySelector('.quick-hint').textContent = 'Type a title for the task'; return; }
    task = typed;
    finishMove();
  }

  const ACTIONS = {
    skip: () => close(),
    back: () => goTo(at - 1),
    forward: () => goTo(at + 1),
    next: () => goTo(at + 1),
    do: doMove,
    word: button => addWord(button.dataset.word),
    start: finishMove,
    approve: finishMove
  };

  /* ── Opening and closing ── */
  function start(from = document.activeElement) {
    if (isOpen() || document.querySelector('.modal-overlay.active, .confirm-overlay.active, .boot-overlay.active')) return;
    const root = $('tour');
    opener = from;
    root.innerHTML = FRAME;
    root.hidden = false;
    BEHIND.forEach(id => { $(id).inert = true; });
    draw(0, 'rest');
  }

  /** restore: give focus back to what opened the tour, or to the sidebar button if that is gone. */
  function close({ restore = true } = {}) {
    if (!isOpen()) return;
    const root = $('tour');
    root.hidden = true;
    root.innerHTML = '';
    task = null;
    BEHIND.forEach(id => { $(id).inert = false; });
    const from = opener;
    opener = null;
    if (!restore) return;
    const visible = from?.isConnected && from.checkVisibility({ visibilityProperty: true });
    (visible ? from : $('tourBtn')).focus({ preventScroll: true });
  }

  /* While the tour is open no key reaches the app: this listens first (capture) and stops
     every one, which covers each shortcut and each window's Escape in one place. */
  function onKey(e) {
    if (!isOpen()) return;
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') e.preventDefault(); // the browser's own search bar
    else if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close(); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) && !e.target.matches('input, textarea')) {
      e.preventDefault();
      goTo(at + (e.key === 'ArrowRight' ? 1 : -1));
    }
  }

  function init() {
    document.addEventListener('keydown', onKey, true);
    // The button itself is the opener: not every browser focuses a clicked button.
    ['tourBtn', 'authTourBtn'].forEach(id => $(id).addEventListener('click', e => start(e.currentTarget)));
    $('tour').addEventListener('click', e => {
      const button = e.target.closest('[data-tour]');
      ACTIONS[button?.dataset.tour]?.(button);
    });
    $('tour').addEventListener('input', preview); // the quick add is the only field
    $('tour').addEventListener('submit', submitTyped);
  }

  return { SCENES, EXAMPLE, readTask, describe, stateAt, cardHtml, init, start, close, isOpen };
})();
