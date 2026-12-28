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
  // Everything behind the tour that could still be tabbed to. Messages stay usable.
  const BEHIND = ['appView', 'authView', 'notifPanel'];
  let opener = null;

  const isOpen = () => !$('tour').hidden;

  const FRAME = `
    <header class="tour-top">
      <div class="tour-brand"><img src="logokanban.png" alt="" width="28" height="28"><strong>VERTEX</strong></div>
      <span class="tour-count"></span>
      <h2 class="tour-title"></h2>
      <div class="tour-actions"><button type="button" class="btn btn-ghost btn-sm" data-tour="skip">Skip</button></div>
    </header>
    <div class="tour-stage"><div class="tour-camera"><div class="board"></div></div></div>
    <footer class="tour-foot">
      <p class="tour-caption" aria-live="polite"></p>
      <p class="tour-hint"></p>
    </footer>`;

  function columnHtml(status, cards) {
    return `
      <div class="column" data-status="${status}">
        <div class="column-header">
          <div class="column-status" style="background:var(--status-${status === 'inprogress' ? 'progress' : status === 'inreview' ? 'review' : status})"></div>
          <div class="column-title">${COLUMN_TITLES[status]}</div>
          <div class="column-count">${cards.length}</div>
        </div>
        <div class="column-body">${cards.join('')}</div>
      </div>`;
  }

  /** Puts one scene on the stage as it stands, without motion. */
  function draw(index, phase) {
    const root = $('tour');
    const scene = SCENES[index];
    const state = stateAt(index, phase === 'rest' ? 'rest' : 'start');
    const task = state.card && readTask(EXAMPLE);
    root.dataset.scene = scene.id;
    root.dataset.phase = phase;
    root.querySelector('.tour-count').textContent = `${index + 1} / ${SCENES.length}`;
    root.querySelector('.tour-title').textContent = scene.title;
    root.querySelector('.tour-caption').textContent = scene.caption;
    root.querySelector('.board').innerHTML = state.columns
      .map(status => columnHtml(status, state.card?.status === status ? [cardHtml(task, state.card)] : []))
      .join('');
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
    root.focus({ preventScroll: true });
  }

  /** restore: give focus back to what opened the tour, or to the sidebar button if that is gone. */
  function close({ restore = true } = {}) {
    if (!isOpen()) return;
    const root = $('tour');
    root.hidden = true;
    root.innerHTML = '';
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
  }

  function init() {
    document.addEventListener('keydown', onKey, true);
    // The button itself is the opener: not every browser focuses a clicked button.
    ['tourBtn', 'authTourBtn'].forEach(id => $(id).addEventListener('click', e => start(e.currentTarget)));
    $('tour').addEventListener('click', e => { if (e.target.closest('[data-tour="skip"]')) close(); });
  }

  return { SCENES, EXAMPLE, readTask, describe, stateAt, cardHtml, init, start, close, isOpen };
})();
