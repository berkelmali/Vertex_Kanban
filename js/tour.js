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
  /* How long the film takes, in ms: the scenes, then the movements in them. */
  const T = { open: 5000, letter: 55, typed: 400, move: 1500, day: 6500, team: 6500, end: 6000, glide: 600, fly: 900, beat: 700 };
  const EASE = 'cubic-bezier(.3,.7,.2,1)';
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
  let steps = false; // step by step: scenes stand still and you move between them
  let held = false; // you paused the film
  let run = 0; // which playing of a scene this is: whatever belongs to an earlier one is over
  const moving = new Set(); // the film's animations in this scene
  let dragging = null; // the card being dragged
  let sheetAt = 0; // when the card window opened
  let draggedUntil = 0; // the click that may follow a drag is not a click
  let idleTimer = 0;
  let pulseTimer = 0;

  const isOpen = () => !$('tour').hidden;
  const hasMouse = () => matchMedia('(hover:hover) and (pointer:fine)').matches; // asked each time: devices change
  const shownTask = () => task || readTask(EXAMPLE);

  const icon = path => `<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`;
  const PAUSE_ICON = icon('M2 1h3v10H2zM7 1h3v10H7z');
  const PLAY_ICON = icon('M2.5 1v10L11 6z');

  const FRAME = `
    <header class="tour-top">
      <div class="tour-brand"><img src="logokanban.png" alt="" width="28" height="28"><strong>VERTEX</strong></div>
      <span class="tour-count"></span>
      <h2 class="tour-title"></h2>
      <div class="tour-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-tour="back" aria-label="Previous scene">‹</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="forward" aria-label="Next scene">›</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="pause"></button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="steps">Step by step</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="skip">Skip</button>
      </div>
    </header>
    <div class="tour-stage"><div class="tour-camera"><div class="board"></div><aside class="tour-day" hidden></aside></div></div>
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

  function dayHtml(entry, planned) {
    const block = `<div class="tour-block priority-${Utils.esc(entry.priority)}"><span>${Utils.esc(entry.title)}</span></div>`;
    return `<h3>My day</h3><div class="hours">${DAY_HOURS.map(hour => `
      <div class="hour-row" data-hour="${hour}">
        <span class="hour-label">${Utils.hourLabel(hour)}</span>
        <div class="hour-slot">${hour === 10 && planned ? block : ''}</div>
      </div>`).join('')}</div>`;
  }

  /** Puts one scene on the stage as it stands, without motion. */
  function draw(index, phase) {
    const root = $('tour');
    const q = selector => root.querySelector(selector);
    const scene = SCENES[index];
    clearStage();
    at = index;
    root.dataset.scene = scene.id;
    root.dataset.steps = steps;
    q('.tour-count').textContent = `${index + 1} / ${SCENES.length}`;
    q('.tour-title').textContent = scene.title;
    // Only when it is another one: a live region would say the same words again.
    if (q('.tour-caption').textContent !== scene.caption) q('.tour-caption').textContent = scene.caption;
    // A move is made on the scene's outcome so far: only a playing film starts from the beginning.
    setStage(stateAt(index, phase === 'playing' ? 'start' : 'rest'));
    q('[data-tour="back"]').disabled = index === 0;
    q('[data-tour="forward"]').disabled = index === SCENES.length - 1;
    q('[data-tour="steps"]').setAttribute('aria-pressed', steps);
    q('[data-tour="pause"]').disabled = steps;
    showPause();
    setPhase(phase);
  }

  /** The board and the day plan in the given state. */
  function setStage(state) {
    const q = selector => $('tour').querySelector(selector);
    const shown = shownTask();
    const typing = SCENES[at].move === 'type';
    const board = q('.board');
    board.dataset.columns = state.columns.length;
    board.innerHTML = state.columns.map(status => columnHtml(status,
      state.card?.status === status ? [cardHtml(shown, state.card)] : [],
      typing && status === 'todo' ? QUICK_ADD : '')).join('');
    q('.tour-day').hidden = !state.planner;
    q('.tour-day').innerHTML = state.planner ? dayHtml(shown, state.card.planned) : '';

    // Stacked or narrow boards scroll: bring the column in question into view.
    const column = q(`.column[data-status="${state.card?.status || 'todo'}"]`);
    board.scrollTo(column.offsetLeft - 16, column.offsetTop - 12);
    keepFocus();
  }

  /** playing, waiting (for your move) or rest: what can be pressed, and where the focus is. */
  function setPhase(phase) {
    const root = $('tour');
    const { move } = SCENES[at];
    const waiting = phase === 'waiting';
    const typing = waiting && move === 'type';
    root.dataset.phase = phase;
    root.querySelector('.tour-hint').textContent = waiting ? HINTS[move][hasMouse() ? 0 : 1] : '';
    root.querySelectorAll('[data-tour="word"]').forEach(b => { b.hidden = !typing; });
    root.querySelector('[data-tour="do"]').hidden = !waiting;
    // The film goes on by itself.
    root.querySelector('[data-tour="next"]').hidden = !steps || waiting || at === SCENES.length - 1;
    const field = typedField();
    if (field) field.readOnly = !typing; // while it types itself
    if (typing) { field.value = readTask(EXAMPLE).title; preview(); }
    takeFocus(move, waiting);
    if (waiting) awaitIdle();
  }

  /** Focus goes to what the move is made with; until then it stays on the button you are using. */
  function takeFocus(move, waiting) {
    const root = $('tour');
    root.removeAttribute('aria-describedby');
    if (!waiting) { keepFocus(); return; }
    // On a touch screen a focused field would open the keyboard over the tour, unless you tapped it.
    const field = hasMouse() || document.activeElement === typedField() ? '.quick-add-input' : null;
    const selector = { type: field, move: '.task-card', approve: '[data-tour="approve"]' }[move];
    const target = selector ? root.querySelector(selector) : root;
    target.setAttribute('aria-describedby', 'tourHint'); // said once, when focus arrives
    target.focus({ preventScroll: true });
    if (target.matches('input')) target.setSelectionRange(target.value.length, target.value.length);
  }

  /** A redraw can take away what was focused: then the tour itself has the focus. */
  function keepFocus() {
    const now = document.activeElement;
    if (!now.matches('#tour :enabled, #tour [tabindex]') || !now.checkVisibility()) $('tour').focus({ preventScroll: true });
  }

  /* ── Player ──
     The film is made of animations only, waits included, so that all of it can be paused,
     and cancelled when the scene changes. Then the promise a scene script is waiting for is
     rejected (AbortError), which ends the script right there. */
  const still = () => !steps && (held || document.hidden);

  /** Every wait of a script goes through here: if the scene has changed meanwhile, the script ends.
      Cancelling is not enough, for an animation may just have ended, or there was none to wait for. */
  async function inScene(promise) {
    const mine = run;
    await promise;
    if (mine !== run) throw new DOMException('The scene has changed', 'AbortError');
  }

  function play(el, frames, options) {
    const animation = el.animate(frames, options);
    moving.add(animation);
    if (still()) animation.pause();
    const done = inScene(animation.finished);
    done.catch(() => {}); // a script need not wait for every animation
    return done;
  }

  const wait = ms => play($('tour').querySelector('.tour-stage'), [], { duration: ms });

  const pause = () => { held = true; syncPause(); };
  const resume = () => { held = false; syncPause(); };

  /** The film stands still when you paused it or cannot see it. */
  function syncPause() {
    moving.forEach(a => {
      if (still() && a.playState === 'running') { a.pause(); a.currentTime = a.currentTime; } // stops now, not on the next frame
      else if (!still() && a.playState === 'paused') a.play();
    });
    showPause();
  }

  function showPause() {
    const button = $('tour').querySelector('[data-tour="pause"]');
    $('tour').dataset.paused = still();
    button.innerHTML = still() ? PLAY_ICON : PAUSE_ICON;
    button.setAttribute('aria-label', still() ? 'Play' : 'Pause');
  }

  /** Starts the scene's script; at its end the scene rests, waits for your move or makes way for the next. */
  async function perform(before) {
    const { id, move } = SCENES[at];
    try {
      play($('tour').querySelector('.tour-caption'), APPEAR, { duration: T.glide, easing: EASE });
      await inScene(carry(before));
      await inScene(PLAY[id]());
    } catch (e) {
      if (e.name === 'AbortError') return;
      throw e;
    }
    if (move) setPhase('waiting');
    else if (at === SCENES.length - 1) setPhase('rest');
    else goTo(at + 1);
  }

  /** You act while the scene still plays: it stands at rest at once, so nothing of it follows your move. */
  function takeOver() {
    if ($('tour').dataset.phase !== 'playing') return;
    run++;
    moving.forEach(a => a.finish());
    clearCopies();
    resume();
    setPhase('waiting');
  }

  /* ── Movement ── */
  const APPEAR = [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }];

  /** Where everything on the stage is now. */
  function places() {
    const board = $('tour').querySelector('.board');
    const day = $('tour').querySelector('.tour-day');
    const card = board.querySelector('.task-card');
    return {
      columns: Object.fromEntries([...board.children].map(c => [c.dataset.status, c.getBoundingClientRect()])),
      card: card && { status: card.closest('.column').dataset.status, box: card.getBoundingClientRect() },
      day: day.hidden ? null : { el: day.cloneNode(true), box: day.getBoundingClientRect() }
    };
  }

  /** Brings an element from another place to its own. */
  const glide = (el, from, to) => play(el, [
    { transform: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px,${from.top - to.top}px) scaleX(${from.width / to.width})` },
    { transform: 'none' }
  ], { duration: T.glide, easing: EASE });

  /** A copy that moves over the whole tour: columns cut off what leaves them. */
  function copyOf(el, box) {
    const copy = el.cloneNode(true);
    copy.classList.add('tour-copy');
    copy.inert = true;
    Object.assign(copy.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    $('tour').append(copy);
    return copy;
  }

  function clearCopies() {
    $('tour').querySelectorAll('.tour-copy').forEach(copy => copy.remove());
    $('tour').querySelector('.board').classList.remove('gliding');
  }

  /** Takes the stage from how it was to how it is drawn now. */
  async function carry(before) {
    const board = $('tour').querySelector('.board');
    board.classList.add('gliding'); // no scroll bars while columns pass each other
    const now = places();
    const all = [];
    const appear = el => all.push(play(el, APPEAR, { duration: T.glide, easing: EASE }));
    [...board.children].forEach(column => {
      const from = before.columns[column.dataset.status];
      const to = now.columns[column.dataset.status];
      if (!from) appear(column);
      else if (from.left !== to.left || from.top !== to.top || from.width !== to.width) all.push(glide(column, from, to));
    });
    const card = board.querySelector('.task-card');
    if (card && !before.card) appear(card);
    else if (card && before.card.status !== now.card.status) {
      all.push(glide(copyOf(card, now.card.box), before.card.box, now.card.box));
      all.push(play(card, [{ opacity: 0 }, { opacity: 0 }], { duration: T.glide }));
    }
    if (now.day && !before.day) appear($('tour').querySelector('.tour-day'));
    if (before.day && !now.day) all.push(play(copyOf(before.day.el, before.day.box), [{ opacity: 1 }, { opacity: 0 }], { duration: T.glide / 2, fill: 'forwards' }));
    await inScene(Promise.all(all)); // often nothing has to move
    clearCopies();
  }

  /** Draws another state of the scene and moves the stage to it. */
  function change(state) {
    const before = places();
    setStage(state);
    return carry(before);
  }

  /** A copy of the card goes into its hour of the day plan. */
  async function flyToDay() {
    const card = $('tour').querySelector('.board .task-card');
    const box = card.getBoundingClientRect();
    const slot = $('tour').querySelector('.tour-day [data-hour="10"] .hour-slot').getBoundingClientRect();
    const x = slot.left + slot.width / 2 - box.left - box.width / 2;
    const y = slot.top + slot.height / 2 - box.top - box.height / 2;
    const there = `translate(${x}px,${y}px) scale(${Math.min(1, slot.width / box.width)})`;
    await play(copyOf(card, box), [{ transform: 'none', opacity: 1 }, { transform: there, opacity: .9, offset: .8 }, { transform: there, opacity: 0 }], { duration: T.fly, easing: 'ease-in-out' });
    clearCopies();
  }

  /* What each scene plays, after the stage has moved to its beginning and before it rests.
     A script leaves the stage as stateAt(at, 'rest') says. */
  const PLAY = {
    open: () => wait(T.open),

    type: async () => {
      const field = typedField();
      const { title } = readTask(EXAMPLE);
      for (let i = 1; i <= title.length; i++) {
        await wait(T.letter);
        field.value = title.slice(0, i);
      }
      await wait(T.typed);
    },

    move: async () => {
      const card = $('tour').querySelector('.board .task-card');
      play(card, [{ transform: 'none' }, { transform: 'translate(10px,-5px) rotate(1deg)' }, { transform: 'none' }], { duration: T.move * .8, easing: 'ease-in-out' });
      await wait(T.move);
    },

    day: async () => {
      const whole = wait(T.day);
      const rest = stateAt(at, 'rest');
      await wait(T.beat);
      await change({ ...rest, card: stateAt(at).card }); // the day plan, still empty
      await wait(T.beat);
      await flyToDay();
      setStage(rest);
      ['.tour-block', '.flag-today'].forEach(planned => play($('tour').querySelector(planned), APPEAR, { duration: T.glide / 2, easing: EASE }));
      await whole;
    },

    team: async () => {
      const whole = wait(T.team);
      const rest = stateAt(at, 'rest');
      await wait(T.beat);
      await change({ ...rest, card: { ...rest.card, status: 'inprogress' } }); // the company's board, with its column
      await wait(T.beat);
      await change(rest);
      await whole;
    },

    end: async () => {
      const whole = wait(T.end);
      await wait(T.beat);
      await change(stateAt(at, 'rest'));
      await whole;
    }
  };

  /* ── Scenes and moves ── */
  /** Starts a scene from its beginning; there is nothing before the first or after the last. */
  function goTo(index) {
    if (index < 0 || index >= SCENES.length) return;
    held = false;
    if (steps) { draw(index, SCENES[index].move ? 'waiting' : 'rest'); return; }
    const before = places();
    draw(index, 'playing');
    perform(before);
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
    takeOver();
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
    idleTimer = setTimeout(() => {
      if (dragging || sheet() || held || document.hidden) { awaitIdle(); return; } // you would not see it
      idleTimer = 0;
      pulse();
    }, 8000);
  }

  const stirred = () => { if (idleTimer) awaitIdle(); };

  /* ── The card ── */
  /** The move the card can make ('move' or 'approve'), if any. While a scene plays that is as
      soon as the card has the move's button: then the stage is already as it will rest. */
  function cardMove() {
    const { move } = SCENES[at];
    const button = { move: 'start', approve: 'approve' }[move];
    return button && $('tour').querySelector(`.board [data-tour="${button}"]`) ? move : null;
  }

  // Everything in the tour that the card window covers.
  const covered = () => $('tour').querySelectorAll(':scope > :not(.tour-veil)');

  /** The card window: the same move as dragging, for every way of pressing a card. */
  function openSheet() {
    takeOver();
    sheetAt = performance.now();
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

  /** The second half of a double-click or double-tap on the card falls on the window it opened. */
  function strayClick(e) {
    // A finger's second tap does not always say that it is one. Keys (detail 0) are never stray.
    return e.detail > 1 || (e.detail === 1 && e.pointerType !== 'mouse' && performance.now() - sheetAt < 400);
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
    takeOver();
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
    dragging.remove(); // you have brought it here: the film must not carry it again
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

  /** Nothing of a scene outlives it: its script and animations, a running drag, the card window, the timers. */
  function clearStage() {
    run++;
    moving.forEach(a => a.cancel());
    moving.clear();
    clearCopies();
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
    pause: () => (held ? resume() : pause()),
    steps: () => { steps = !steps; goTo(at); },
    do: doMove,
    word: button => addWord(button.dataset.word),
    start: finishMove,
    approve: finishMove,
    close: closeSheet
  };

  function onClick(e) {
    const button = e.target.closest('[data-tour]');
    if (e.target.closest('.tour-veil') && strayClick(e)) return;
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
    steps = matchMedia('(prefers-reduced-motion: reduce)').matches;
    goTo(0);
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
    else if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault();
      if (!e.repeat) sheet() ? closeSheet() : close(); // held, it would close the window and then the tour
    }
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
    // Elsewhere Space belongs to what has the focus.
    else if (e.key === ' ' && !modified && !e.target.closest('button, input, .task-card')) {
      e.preventDefault();
      if (!steps && !e.repeat) ACTIONS.pause();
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
    root.addEventListener('focusin', e => { if (e.target === typedField()) takeOver(); }); // you want to type
    document.addEventListener('visibilitychange', () => { if (isOpen()) syncPause(); });
    root.addEventListener('dragstart', onDragStart);
    root.addEventListener('dragover', onDragOver);
    root.addEventListener('dragleave', onDragLeave);
    root.addEventListener('drop', onDrop);
  }

  return { SCENES, EXAMPLE, readTask, describe, stateAt, cardHtml, init, start, close, isOpen };
})();
