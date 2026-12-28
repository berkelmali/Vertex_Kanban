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
  let dragging = null; // the card being dragged
  let draggedUntil = 0; // the click that may follow a drag is not a click
  let idleTimer = 0;
  let pulseTimer = 0;

  const isOpen = () => !$('tour').hidden;
  const hasMouse = () => matchMedia('(hover:hover) and (pointer:fine)').matches; // asked each time: devices change
  const shownTask = () => task || readTask(EXAMPLE);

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
    const shown = shownTask();
    const waiting = phase === 'waiting';
    clearStage();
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
    if (waiting) awaitIdle();
  }

  /** Focus goes to what the move is made with. */
  function takeFocus(move, waiting) {
    const root = $('tour');
    // On a touch screen a focused field would open the keyboard over the tour.
    const selector = { type: hasMouse() ? '.quick-add-input' : null, move: '.task-card', approve: '[data-tour="approve"]' }[waiting && move];
    const target = selector ? root.querySelector(selector) : root;
    root.removeAttribute('aria-describedby');
    if (waiting) target.setAttribute('aria-describedby', 'tourHint'); // said once, when focus arrives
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

  /* ── The hint asks again ──
     Once after a card is put in the wrong place, and once if nothing happens for a while. */
  function pulse() {
    const hint = $('tour').querySelector('.tour-hint');
    clearTimeout(pulseTimer);
    hint.classList.remove('pulse');
    void hint.offsetWidth; // so that it can start over
    hint.classList.add('pulse');
    // Not animationend: with reduced motion nothing animates.
    pulseTimer = setTimeout(() => hint.classList.remove('pulse'), 1500);
  }

  function awaitIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { idleTimer = 0; pulse(); }, 8000);
  }

  const stirred = () => { if (idleTimer) awaitIdle(); };

  /* ── The card ── */
  /** The move the card is waiting for ('move' or 'approve'), if any. */
  function cardMove() {
    const { move } = SCENES[at];
    return $('tour').dataset.phase === 'waiting' && move !== 'type' ? move : null;
  }

  // Everything in the tour that the card window covers.
  const covered = () => $('tour').querySelectorAll(':scope > :not(.tour-veil)');

  /** The card window: the same move as dragging, for every way of pressing a card. */
  function openSheet() {
    const [action, label] = cardMove() === 'move' ? ['start', '▶ Start'] : ['approve', '✅ Approve'];
    covered().forEach(el => { el.inert = true; });
    $('tour').insertAdjacentHTML('beforeend', `
      <div class="tour-veil">
        <div class="tour-sheet" role="dialog" aria-modal="true" aria-labelledby="tourSheetTitle">
          <h3 id="tourSheetTitle">${Utils.esc(shownTask().title)}</h3>
          <div class="tour-sheet-actions">
            <button type="button" class="btn btn-ghost" data-tour="close">Close</button>
            <button type="button" class="btn btn-primary" data-tour="${action}">${label}</button>
          </div>
        </div>
      </div>`);
    $('tour').querySelector(`.tour-sheet [data-tour="${action}"]`).focus();
  }

  const sheet = () => $('tour').querySelector('.tour-sheet');

  function closeSheet() {
    if (!sheet()) return;
    covered().forEach(el => { el.inert = false; });
    $('tour').querySelector('.tour-veil').remove();
    $('tour').querySelector('.task-card').focus({ preventScroll: true });
  }

  /** Tab goes round the window's buttons. */
  function tabInSheet(e) {
    const buttons = [...sheet().querySelectorAll('button')];
    const next = buttons.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1);
    e.preventDefault();
    buttons[(next + buttons.length) % buttons.length].focus();
  }

  /* Dragging uses the same events and classes as the board (board.js). */
  function onDragStart(e) {
    const card = e.target.closest?.('.task-card');
    if (!card) return;
    if (cardMove() !== 'move') { e.preventDefault(); return; }
    const board = card.closest('.board');
    dragging = card;
    card.classList.add('dragging');
    board.classList.add('is-dragging');
    // A drop redraws the board, so dragend is listened for on the card itself.
    card.addEventListener('dragend', endDrag, { once: true });
    e.dataTransfer.setData('text/plain', shownTask().title);
    e.dataTransfer.effectAllowed = 'move';
    board.querySelectorAll('.column').forEach(col => {
      if (col.contains(card)) return;
      col.classList.add(col.dataset.status === 'inprogress' ? 'drop-ok' : 'drop-denied');
    });
  }

  /** The column under the pointer, if it takes the card. */
  const dropTarget = e => (dragging ? e.target.closest?.('.column.drop-ok') : null);

  function onDragOver(e) {
    const column = dropTarget(e);
    if (!column) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    column.classList.add('drag-over');
  }

  function onDragLeave(e) {
    const column = e.target.closest?.('.column');
    if (column && !column.contains(e.relatedTarget)) column.classList.remove('drag-over');
  }

  function onDrop(e) {
    if (!dropTarget(e)) return;
    e.preventDefault();
    dragging = null;
    finishMove();
  }

  /** A card that was not taken stays where it was, and the hint says again what to do. */
  function endDrag(e) {
    draggedUntil = performance.now() + 100;
    if (dragging !== e.target) return; // taken, or the scene has changed meanwhile
    dragging = null;
    const board = e.target.closest('.board');
    board.classList.remove('is-dragging');
    e.target.classList.remove('dragging');
    board.querySelectorAll('.column').forEach(c => c.classList.remove('drag-over', 'drop-ok', 'drop-denied'));
    pulse();
  }

  /** Nothing of a scene outlives it: a running drag, the card window, the timers. */
  function clearStage() {
    clearTimeout(idleTimer);
    clearTimeout(pulseTimer);
    idleTimer = 0;
    dragging = null;
    closeSheet();
    $('tour').querySelector('.board').classList.remove('is-dragging'); // the cards and columns are redrawn
    $('tour').querySelector('.tour-hint').classList.remove('pulse');
  }

  const ACTIONS = {
    skip: () => close(),
    back: () => goTo(at - 1),
    forward: () => goTo(at + 1),
    next: () => goTo(at + 1),
    do: doMove,
    word: button => addWord(button.dataset.word),
    start: finishMove,
    approve: finishMove,
    close: closeSheet
  };

  function onClick(e) {
    const button = e.target.closest('[data-tour]');
    if (button) ACTIONS[button.dataset.tour]?.(button);
    else if (e.target.matches('.tour-veil')) closeSheet();
    else if (e.target.closest('.task-card') && cardMove() && performance.now() >= draggedUntil) openSheet();
  }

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
    clearStage();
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
    stirred();
    const card = e.target.closest?.('.task-card');
    const press = e.key === 'Enter' || e.key === ' ';
    const modified = e.ctrlKey || e.metaKey || e.altKey;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') e.preventDefault(); // the browser's own search bar
    else if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); sheet() ? closeSheet() : close(); }
    // A held key must not open the card window and then press what is in it.
    else if (press && e.repeat && (card || sheet())) e.preventDefault();
    else if (sheet()) { if (e.key === 'Tab') tabInSheet(e); } // nothing behind the window reacts
    else if (card && e.key === 'ArrowRight' && e.shiftKey && !modified && cardMove() === 'move') { e.preventDefault(); finishMove(); }
    // Only the card itself: a button inside it is pressed as usual.
    else if (press && e.target === card && cardMove()) { e.preventDefault(); openSheet(); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(modified || e.shiftKey) && !e.target.matches('input, textarea')) {
      e.preventDefault();
      goTo(at + (e.key === 'ArrowRight' ? 1 : -1));
    }
  }

  function init() {
    document.addEventListener('keydown', onKey, true);
    // The button itself is the opener: not every browser focuses a clicked button.
    ['tourBtn', 'authTourBtn'].forEach(id => $(id).addEventListener('click', e => start(e.currentTarget)));
    const root = $('tour');
    root.addEventListener('click', onClick);
    root.addEventListener('pointerdown', stirred);
    root.addEventListener('input', () => { stirred(); preview(); }); // the quick add is the only field
    root.addEventListener('submit', submitTyped);
    root.addEventListener('dragstart', onDragStart);
    root.addEventListener('dragover', onDragOver);
    root.addEventListener('dragleave', onDragLeave);
    root.addEventListener('drop', onDrop);
  }

  return { SCENES, EXAMPLE, readTask, describe, stateAt, cardHtml, init, start, close, isOpen };
})();
