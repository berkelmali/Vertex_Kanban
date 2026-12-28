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
  const T = { rise: 4300, settle: 1700, letter: 70, typed: 500, move: 1700, day: 6200, team: 5600, seen: 1100, away: 2600,
    glide: 700, fly: 950, camera: 1200, lights: 700, land: 600, turn: 850, stamp: 420, beat: 600 };
  const EASE = 'cubic-bezier(.3,.7,.2,1)';
  const SWING = 'cubic-bezier(.6,0,.2,1)'; // the camera: starts and stops softly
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
  let behind = []; // what the tour made inert: everything on the page but itself and the messages
  let opener = null;
  let at = 0; // the scene on the stage
  let task = null; // what you typed, once entered
  let steps = false; // step by step: scenes stand still and you move between them
  let held = false; // you paused the film
  let run = 0; // which playing of a scene this is: whatever belongs to an earlier one is over
  const moving = new Set(); // the film's animations in this scene
  let dragging = null; // the card being dragged
  let shownAt = 0; // when the card window or the scene's buttons came up
  let restarted = false; // by Watch again: the opening scene's Next may then get the rest of that double-click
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
    <div class="tour-stage">
      <div class="tour-dark"></div>
      <div class="tour-3d" aria-hidden="true"></div>
      <div class="tour-camera">
        <div class="tour-set"><div class="tour-slab"></div><div class="board"></div></div>
        <aside class="tour-day" hidden></aside>
      </div>
    </div>
    <footer class="tour-foot">
      <p class="tour-caption" aria-live="polite"></p>
      <p class="tour-hint" id="tourHint" aria-live="polite"></p>
      <div class="tour-controls">
        <button type="button" class="btn btn-ghost btn-sm" data-tour="word" data-word="friday">friday</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="word" data-word="!high">!high</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="do">Do it for me</button>
        <button type="button" class="btn btn-primary" data-tour="next">Next</button>
      </div>
      <div class="tour-end" role="group" aria-label="What next" hidden></div>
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

  /** The ways on from the end. Without an account they are the sign-in page's own buttons, if it offers them now. */
  function endHtml() {
    const offered = id => $(id)?.checkVisibility() && !$(id).disabled;
    const ways = AuthManager.getCurrentUser() ? [['board', 'Go to my board']]
      : [...(offered('registerTab') ? [['signup', 'Create an account']] : []), ...(offered('demoBtn') ? [['demo', 'Try the demo company']] : [])];
    return `
      <div class="tour-ways">${[...ways, ['again', 'Watch again']].map(([action, label], i) =>
        `<button type="button" class="btn ${i ? 'btn-ghost' : 'btn-primary'}" data-tour="${action}">${label}</button>`).join('')}</div>
      <p class="tour-keys"><span><kbd>Ctrl</kbd> <kbd>K</kbd> find anything</span><span><kbd>?</kbd> all keys</span><span><kbd>H</kbd> this tour</span></p>`;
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
    // There from the start of the last scene, though not to be seen (style.css): the stage keeps its size when they come up.
    q('.tour-end').hidden = scene.id !== 'end';
    q('.tour-end').innerHTML = scene.id === 'end' ? endHtml() : '';
    // A move is made on the scene's outcome so far: only a playing film starts from the beginning.
    setStage(stateAt(index, phase === 'playing' ? 'start' : 'rest'));
    if (phase !== 'playing') standStill();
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
    showColumn();
    keepFocus();
  }

  /** Stacked or narrow boards scroll: this brings the column in question into view. */
  function showColumn() {
    const board = onStage('.board');
    const column = board.querySelector('.task-card')?.closest('.column') || board.firstElementChild;
    board.scrollTo(column.offsetLeft - 16, column.offsetTop - 12);
  }

  /** A long title or a low screen can leave the button the hint names below the edge: scrolls just far enough. */
  function showButton() {
    if ($('tour').dataset.phase !== 'waiting') return;
    const button = onStage('.board [data-tour]');
    const scroller = button.closest(stacked() ? '.board' : '.column-body');
    if (!scroller) return; // Add stands below its column's cards
    const hidden = boxOf(button).top + button.offsetHeight + 14 - boxOf(scroller).top - scroller.clientHeight;
    if (hidden > 0) scroller.scrollTo({ top: scroller.scrollTop + hidden, behavior: steps ? 'auto' : 'smooth' });
  }

  /** playing, waiting (for your move) or rest: what can be pressed, and where the focus is. */
  function setPhase(phase) {
    const root = $('tour');
    const { move } = SCENES[at];
    const waiting = phase === 'waiting';
    const typing = waiting && move === 'type';
    root.dataset.phase = phase;
    shownAt = performance.now();
    root.querySelectorAll('[data-tour="word"]').forEach(b => { b.hidden = !typing; });
    root.querySelector('[data-tour="do"]').hidden = !waiting;
    // The film goes on by itself.
    root.querySelector('[data-tour="next"]').hidden = !steps || waiting || at === SCENES.length - 1;
    const field = typedField();
    if (field) field.readOnly = !typing; // while it types itself
    if (typing) { field.value = readTask(EXAMPLE).title; preview(); }
    if (waiting) lightTarget();
    showHint(move, waiting);
    showButton();
    if (waiting) awaitIdle();
  }

  /** Says what to do, and the focus goes to what the move is made with; until then it stays on the button you are
      using. The hint is said once: with what the focus comes to, or as a live region when the focus stays where it is. */
  function showHint(move, waiting) {
    const root = $('tour');
    const hint = root.querySelector('.tour-hint');
    root.removeAttribute('aria-describedby');
    if (!waiting) {
      hint.setAttribute('aria-live', 'polite');
      hint.textContent = '';
      keepFocus();
      // At the end, unless you are using something else, it goes to the first way on.
      if (root.dataset.phase === 'rest' && document.activeElement === root) root.querySelector('.tour-end button')?.focus({ preventScroll: true });
      return;
    }
    // On a touch screen a focused field would open the keyboard over the tour, unless you tapped it.
    const field = hasMouse() || document.activeElement === typedField() ? '.quick-add-input' : null;
    const selector = { type: field, move: '.task-card', approve: '[data-tour="approve"]' }[move];
    const target = selector ? root.querySelector(selector) : root;
    // The field counts as new even with the focus on it: you have only just gone there (focusin).
    const there = target === document.activeElement && !target.matches('input');
    const stays = there || onMessage();
    if (!there) target.setAttribute('aria-describedby', 'tourHint');
    hint.setAttribute('aria-live', stays ? 'polite' : 'off'); // before the words, or they are not noticed
    hint.textContent = HINTS[move][hasMouse() ? 0 : 1];
    if (stays) return;
    target.focus({ preventScroll: true });
    if (target.matches('input')) target.setSelectionRange(target.value.length, target.value.length);
  }

  /** A redraw can take away what was focused: then the tour itself has the focus. */
  function keepFocus() {
    const now = document.activeElement;
    if (onMessage()) return;
    if (!now.matches('#tour :enabled, #tour [tabindex]') || !now.checkVisibility({ visibilityProperty: true })) $('tour').focus({ preventScroll: true });
  }

  /** You are on a message's button (Undo): the tour does not take you away from it. */
  const onMessage = () => !!document.activeElement.closest('#toastContainer');

  /** The column the card belongs in next. */
  function lightTarget() {
    if (SCENES[at].move === 'move') $('tour').querySelector('.column[data-status="inprogress"]').classList.add('drop-ok');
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
      onStage('.tour-camera').style.visibility = ''; // the still first scene and the closing hide it
      if (id !== 'open') { // which starts in the dark
        lightsUp();
        frame(id, T.camera);
        await inScene(carry(before));
      }
      await inScene(PLAY[id]());
    } catch (e) {
      if (e.name === 'AbortError') return;
      throw e;
    }
    if (move) setPhase('waiting');
    else if (at === SCENES.length - 1) {
      setPhase('rest');
      play(onStage('.tour-end'), APPEAR, { duration: T.glide, easing: EASE });
      reframe(); // the window may have changed on the way
    }
    else goTo(at + 1);
  }

  /** You act while the scene still plays: it stands at rest at once, so nothing of it follows your move. */
  function takeOver() {
    if ($('tour').dataset.phase !== 'playing') return;
    run++;
    moving.forEach(a => a.finish());
    clearCopies();
    onStage('.tour-3d').innerHTML = ''; // the opening may still have been fading
    frame(SCENES[at].id);
    resume();
    setPhase('waiting');
  }

  /* ── Movement ── */
  const APPEAR = [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }];
  const onStage = selector => $('tour').querySelector(selector);

  /** Where an element lies on the set (inside .tour-camera), however the camera looks at it. */
  function boxOf(el) {
    let left = 0;
    let top = 0;
    for (let e = el; !e.matches('.tour-camera'); e = e.offsetParent) {
      left += e.offsetLeft + (e === el ? 0 : e.clientLeft - e.scrollLeft);
      top += e.offsetTop + (e === el ? 0 : e.clientTop - e.scrollTop);
    }
    return { left, top, width: el.offsetWidth, height: el.offsetHeight };
  }
  const middle = box => [box.left + box.width / 2, box.top + box.height / 2];

  /** Where everything on the stage is now. */
  function places() {
    const board = onStage('.board');
    const day = onStage('.tour-day');
    const card = board.querySelector('.task-card');
    const field = board.querySelector('.quick-add');
    return {
      set: boxOf(onStage('.tour-set')),
      columns: Object.fromEntries([...board.children].map(c => [c.dataset.status, boxOf(c)])),
      card: card && { status: card.closest('.column').dataset.status, box: boxOf(card) },
      field: field && boxOf(field),
      day: day.hidden ? null : { el: day.cloneNode(true), box: boxOf(day) }
    };
  }

  /** Brings an element from another place to its own. */
  const glide = (el, from, to) => play(el, [
    { transform: `translate(${middle(from)[0] - middle(to)[0]}px,${from.top - to.top}px) scaleX(${from.width / to.width})` },
    { transform: 'none' }
  ], { duration: T.glide, easing: EASE });

  /** A copy that moves over the whole set: columns cut off what leaves them. */
  function copyOf(el, box) {
    const copy = el.cloneNode(true);
    copy.classList.add('tour-copy');
    copy.inert = true;
    Object.assign(copy.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    onStage('.tour-camera').append(copy);
    return copy;
  }

  function clearCopies() {
    $('tour').querySelectorAll('.tour-copy').forEach(copy => copy.remove());
    onStage('.board').classList.remove('gliding');
  }

  // Where a flight ends: just as the board's own landing of a card begins (cardLand, cardTurn), or flat.
  const ABOVE = { landed: [120, -24, 0], turned: [90, 0, 180], flat: [0, 0, 0] };

  /** A copy of the card travels through the air, towards you and down again, with its shadow on the board. */
  function fly(card, from, to, end) {
    const own = boxOf(card);
    const [x, y] = middle(own);
    const lean = Math.sign(middle(to)[0] - middle(from)[0]) * 14;
    const [height, tip, turn] = ABOVE[end];
    const air = stacked() ? 50 : 170; // on a phone the card is as wide as the screen
    // on: how far along the way it is, from 0 to 1.
    const point = (on, z, rx, ry, rz) => {
      const [fx, fy] = middle(from);
      const [tx, ty] = middle(to);
      const scale = (from.width + (to.width - from.width) * on) / own.width;
      return `translate(${fx + (tx - fx) * on - x}px,${fy + (ty - fy) * on - y}px) perspective(900px) translateZ(${z}px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg) scale(${scale})`;
    };
    const shadow = copyOf(document.createElement('div'), own);
    shadow.classList.add('tour-shadow');
    play(shadow, [
      { opacity: 0, transform: point(0, 0, 0, 0, 0) },
      { opacity: 1, transform: `${point(.14, 0, 0, 0, 0)} translateY(46px)`, offset: .3, easing: 'ease-in-out' },
      { opacity: 1, transform: `${point(.9, 0, 0, 0, 0)} translateY(46px)`, offset: .78 },
      { opacity: end === 'flat' ? 0 : .7, transform: `${point(1, 0, 0, 0, 0)} translateY(18px)` }
    ], { duration: T.fly });
    return play(copyOf(card, own), [
      { transform: point(0, 0, 0, 0, 0), opacity: 1, easing: 'ease-out' },
      { transform: point(.14, air, 8, lean, -3), opacity: 1, offset: .3, easing: 'ease-in-out' },
      { transform: point(.9, air, tip / 2, turn / 2 || -lean / 2, 1), opacity: 1, offset: .78, easing: 'ease-out' },
      { transform: point(1, height, tip, turn, 0), opacity: end === 'flat' ? 0 : 1 }
    ], { duration: T.fly });
  }

  /** Takes the stage from how it was to how it is drawn now. */
  async function carry(before) {
    const board = onStage('.board');
    board.classList.add('gliding'); // no scroll bars while columns pass each other
    const now = places();
    const all = [];
    if (before.set.width !== now.set.width) all.push(glide(onStage('.tour-slab'), before.set, now.set)); // the board under the columns
    [...board.children].forEach(column => {
      const from = before.columns[column.dataset.status];
      const to = now.columns[column.dataset.status];
      if (!from) all.push(play(column, [{ opacity: 0, transform: 'perspective(900px) translateY(60px) translateZ(-160px) rotateX(-38deg)' }, { opacity: 1, transform: 'none' }], { duration: T.glide, easing: EASE }));
      else if (from.left !== to.left || from.top !== to.top || from.width !== to.width) all.push(glide(column, from, to));
    });
    const card = board.querySelector('.task-card');
    const moved = !!card && before.card?.status !== now.card.status;
    const land = () => card.classList.add('landed', ...(now.card.status === 'done' ? ['landed-done'] : []));
    const from = moved && (before.card?.box || before.field); // a new card comes out of the line you typed
    if (from) {
      all.push(fly(card, from, now.card.box, now.card.status === 'done' ? 'turned' : 'landed'));
      all.push(play(card, [{ opacity: 0 }, { opacity: 0 }], { duration: T.fly }));
    } else if (moved) land(); // you have dropped it here
    if (now.day && !before.day) all.push(play(onStage('.tour-day'), [{ opacity: 0, transform: AWAY }, { opacity: 1, transform: 'none' }], { duration: T.glide, easing: EASE }));
    if (before.day && !now.day) all.push(play(copyOf(before.day.el, before.day.box), [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: AWAY }], { duration: T.glide, easing: 'ease-in', fill: 'forwards' }));
    await inScene(Promise.all(all)); // often nothing has to move
    clearCopies();
    if (from) land();
  }
  const AWAY = 'perspective(900px) translateX(160px) rotateY(-50deg)'; // where the day plan comes from and goes to

  /** Draws another state of the scene and moves the stage to it. */
  function change(state) {
    const before = places();
    setStage(state);
    return carry(before);
  }

  /** A copy of the card goes into its hour of the day plan. */
  async function flyToDay() {
    const card = onStage('.board .task-card');
    await fly(card, boxOf(card), boxOf(onStage('.tour-day [data-hour="10"] .hour-slot')), 'flat');
    clearCopies();
  }

  /* ── Camera and light ──
     Where the camera goes stays on the elements as a plain style and each move only animates
     towards it, so that a move that is cut short still ends in the right place. */
  const column = status => `.column[data-status="${status}"]`;
  /* What the camera shows, how near it goes at most, and how it leans (degrees across, degrees round). */
  const SHOTS = {
    open: [['.tour-set'], 1.4, 0, 0],
    type: [[column('todo'), column('inprogress')], 1.6, 9, 11],
    move: [[column('todo'), column('inprogress')], 1.45, 11, 4],
    day: [['.tour-set', '.tour-day'], 1.25, 9, -5],
    planned: [['.tour-day', column('inprogress')], 1.5, 7, -8],
    team: [[column('inprogress'), column('inreview'), column('done')], 1.4, 10, -4],
    end: [[column('inreview'), column('done')], 1.6, 9, -7],
    stamp: [['.board .task-card'], 2.3, 5, -9]
  };
  let shot = null; // what it shows now; null while the 3D board is the picture

  // Below this width the columns are stacked: there the board scrolls to the column in question (setStage) instead.
  const stacked = () => matchMedia('(max-width:768px)').matches;

  /** How far to shift the set and how much to enlarge it, for these elements to fill the stage without leaving it. */
  function aim(els, scale) {
    if (stacked()) return { x: 0, y: 0, k: 1 };
    const stage = onStage('.tour-stage');
    const camera = onStage('.tour-camera');
    const boxes = els.map(boxOf);
    const left = Math.min(...boxes.map(b => b.left));
    const top = Math.min(...boxes.map(b => b.top));
    const right = Math.max(...boxes.map(b => b.left + b.width));
    const bottom = Math.max(...boxes.map(b => b.top + b.height));
    return {
      x: camera.offsetWidth / 2 - (left + right) / 2,
      y: camera.offsetHeight / 2 - (top + bottom) / 2,
      k: Math.min(scale, .92 * stage.offsetWidth / (right - left), .92 * stage.offsetHeight / (bottom - top))
    };
  }

  /** Moves the camera to one or more elements; without a time it is there at once. */
  function focusOn(els, scale, tilt = 0, turn = 0, ms = 0) {
    const camera = onStage('.tour-camera');
    const from = getComputedStyle(camera).transform;
    const { x, y, k } = aim([].concat(els), scale);
    const to = stacked() ? 'none' : `rotateX(${tilt}deg) rotateY(${turn}deg) scale(${k}) translate(${x}px,${y}px)`;
    camera.style.transform = to;
    return play(camera, [{ transform: from }, { transform: to }], { duration: stacked() ? 0 : ms, easing: SWING });
  }

  function frame(name, ms) {
    shot = name;
    const [what, scale, tilt, turn] = SHOTS[name];
    return focusOn(what.map(onStage).filter(el => el?.checkVisibility()), scale, tilt, turn, ms); // not every one is there all the time
  }

  /** Changes how much of a layer shows: the dark ground, the 3D board, the flat one. */
  function fade(selector, to, duration, delay = 0) {
    const el = onStage(selector);
    const from = getComputedStyle(el).opacity;
    el.style.opacity = to;
    return play(el, [{ opacity: from }, { opacity: to }], { duration, delay, fill: 'backwards' });
  }

  /** The flat board in the light, whatever the scene before has left. */
  function lightsUp() {
    fade('.tour-dark', 0, T.lights);
    fade('.tour-camera', 1, T.lights / 2);
    fade('.tour-3d', 0, T.lights / 2).then(() => { onStage('.tour-3d').innerHTML = ''; }, () => {});
  }

  /** Builds the 3D board as the opening or the closing shows it; it keeps that look while the next scene fades it out. */
  function build(part) {
    onStage('.tour-3d').dataset.part = part;
    onStage('.tour-3d').innerHTML = SignInScene.markup();
  }

  /** How the 3D board can stand: small and steep in the distance, as on the sign-in page, or flat
      exactly where the flat board is. Stacked columns lie one below the other: for them it comes
      down on its side. */
  function stands() {
    const side = stacked();
    const stage = onStage('.tour-stage');
    const set = boxOf(onStage('.tour-set'));
    const { k } = aim([onStage('.tour-set')], SHOTS.open[1]);
    const size = Math.min(stage.offsetWidth / 660, stage.offsetHeight / 490);
    return {
      far: { y: 0, tilt: 68, turn: -58, z: 33, sx: size * .5, sy: size * .5 },
      pose: { y: stage.offsetHeight * .03, tilt: 50, turn: -26, z: 33, sx: size, sy: size },
      flat: { y: 0, tilt: 0, turn: side ? 90 : 0, z: 0, sx: (side ? set.height : set.width) * k / 500, sy: (side ? set.width : set.height) * k / 340 }
    };
  }

  const lay = (s, turn) => `translate(0px,${s.y}px) rotateX(${s.tilt}deg) rotateZ(${turn}deg)`;
  /** The transform that makes the 3D board stand so. Its top is 33px nearer than its middle; the flat board has no height. */
  const solid = s => { const near = s.z ? 1 : 1 - 33 / 1500; return `${lay(s, s.turn)} scale(${s.sx * near},${s.sy * near})`; };

  /** The 3D board and the flat one make the same move, one over the other, so that one can become the other. */
  function swing(from, to, duration, easing) {
    shot = null;
    const set = boxOf(onStage('.tour-set'));
    const { x, y } = aim([onStage('.tour-set')], 1);
    const side = stacked();
    const [across, down] = side ? ['sy', 'sx'] : ['sx', 'sy'];
    const size = { sx: 500, sy: 340 }; // of the 3D board
    const flat = s => `${lay(s, side ? s.turn - 90 : s.turn)} translateZ(${s.z}px) scale(${s[across] * size[across] / set.width},${s[down] * size[down] / set.height}) translate(${x}px,${y}px)`;
    const move = (selector, at) => {
      onStage(selector).style.transform = at(to);
      return play(onStage(selector), [{ transform: at(from) }, { transform: at(to) }], { duration, easing });
    };
    move('.tour-camera', flat);
    return move('.scene-world', solid);
  }

  /** The look of the stage, so that the next scene can start from it. */
  const picture = () => [...$('tour').querySelectorAll('.tour-dark, .tour-3d, .scene-world, .tour-camera')].map(el => {
    const { opacity, transform } = getComputedStyle(el);
    return [el, { opacity, transform }];
  });
  const hold = seen => seen.forEach(([el, look]) => Object.assign(el.style, look));

  /** Step by step the camera stays where it is, straight in front: the first scene is a picture of the
      3D board, the others show the flat one, and the lights are out in the first and the last. */
  function standStill() {
    const { id } = SCENES[at];
    const opening = id === 'open';
    onStage('.tour-dark').style.opacity = opening || id === 'end' ? 1 : 0;
    onStage('.tour-3d').style.opacity = opening ? 1 : 0;
    onStage('.tour-3d').innerHTML = '';
    Object.assign(onStage('.tour-camera').style, { opacity: opening ? 0 : 1, transform: '', visibility: opening ? 'hidden' : '' });
    if (opening) { build(id); pose3d(); }
  }

  /** The 3D board at rest. */
  function pose3d() {
    const { pose } = stands();
    swing(pose, pose, 0);
  }

  /** The window has another size: the column, and the camera or the 3D board at rest, are put right for it. */
  function reframe() {
    const { scene, phase } = $('tour').dataset;
    showColumn();
    showButton();
    if (shot && !steps) frame(shot);
    else if (phase === 'rest' && (scene === 'open' || !steps)) pose3d(); // on its way it is put right when it arrives
  }

  /* What each scene plays, after the stage has moved to its beginning and before it rests.
     A script leaves the stage as stateAt(at, 'rest') says. */
  const PLAY = {
    open: async () => {
      build('open');
      const { far, pose, flat } = stands();
      fade('.tour-dark', 1, T.lights / 2);
      fade('.tour-camera', 0, T.lights / 2);
      fade('.tour-3d', 1, T.lights * 2);
      await swing(far, pose, T.rise, 'cubic-bezier(.15,.6,.3,1)');
      fade('.tour-dark', 0, T.settle);
      fade('.tour-camera', 1, T.settle * .35, T.settle * .4);
      await swing(pose, flat, T.settle, SWING);
    },

    type: async () => {
      const field = typedField();
      const { title } = readTask(EXAMPLE);
      await wait(T.camera - T.beat);
      for (let i = 1; i <= title.length; i++) {
        await wait(T.letter);
        field.value = `${title.slice(0, i)}|`;
      }
      await wait(T.typed);
    },

    move: async () => {
      await wait(T.land);
      lightTarget();
      const up = 'perspective(900px) translateZ(70px) rotateX(-6deg) rotateY(7deg)';
      play(onStage('.board .task-card'), [{ transform: 'none' }, { transform: up, offset: .4 }, { transform: up, offset: .6 }, { transform: 'none' }], { duration: T.move * .8, easing: 'ease-in-out' });
      await wait(T.move);
    },

    day: async () => {
      const whole = wait(T.day);
      const rest = stateAt(at, 'rest');
      await wait(T.land);
      const opened = change({ ...rest, card: stateAt(at).card }); // the day plan, still empty
      frame('day', T.camera);
      await opened;
      await wait(T.beat);
      await flyToDay();
      setStage(rest);
      ['.tour-block', '.flag-today'].forEach(planned => play(onStage(planned), POP, { duration: T.stamp, easing: EASE }));
      frame('planned', T.camera);
      await whole;
    },

    team: async () => {
      const whole = wait(T.team);
      const rest = stateAt(at, 'rest');
      const opened = change({ ...rest, card: { ...rest.card, status: 'inprogress' } }); // the company's board, with its column
      frame('team', T.camera);
      await opened;
      await wait(T.beat);
      await change(rest);
      await whole;
    },

    end: async () => {
      await change(stateAt(at, 'rest'));
      play(onStage('.flag-stamp'), stamp(), { duration: T.stamp, delay: T.turn + T.beat, fill: 'backwards' });
      await wait(T.turn / 2);
      frame('stamp', T.camera);
      await wait(T.camera);
      // Built while the picture stands still, and just not to be seen: building it takes a moment.
      build('end');
      onStage('.tour-3d').style.opacity = .01;
      onStage('.scene-world').style.transform = solid(stands().flat);
      await wait(T.seen);
      await frame('open', T.camera);
      const { flat, pose } = stands(); // again: the window may have another size by now
      onStage('.tour-3d').style.opacity = 1; // it lies right under the flat board, which now fades
      fade('.tour-dark', 1, T.away * .7);
      fade('.tour-camera', 0, T.away * .3, T.away * .2);
      await swing(flat, pose, T.away, SWING);
      onStage('.tour-camera').style.visibility = 'hidden';
    }
  };
  const POP = [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1.08)', offset: .6 }, { opacity: 1, transform: 'none' }];
  // On a phone it comes from less near, or it would not fit the screen.
  const stamp = () => [{ opacity: 0, transform: `rotate(-16deg) scale(${stacked() ? 2.2 : 3.4})`, easing: 'ease-in' }, { opacity: 1, transform: 'rotate(-3deg) scale(.9)', offset: .6 }, { opacity: 1, transform: 'rotate(-1deg)' }];

  /* ── Scenes and moves ── */
  /** Starts a scene from its beginning; there is nothing before the first or after the last. */
  function goTo(index) {
    if (index < 0 || index >= SCENES.length) return;
    held = false;
    if (steps) { draw(index, SCENES[index].move ? 'waiting' : 'rest'); return; }
    const before = places();
    const seen = picture();
    draw(index, 'playing');
    hold(seen);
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
    shownAt = performance.now();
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

  /** The second half of a double-click or double-tap falls on what the first one brought up: the card window, the end's buttons
      or, after Watch again, the opening's Next. */
  function strayClick(e) {
    // A finger's second tap does not always say that it is one. Keys (detail 0) are never stray.
    return e.detail > 1 || (e.detail === 1 && e.pointerType !== 'mouse' && performance.now() - shownAt < 400);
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
    lightTarget();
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

  /* ── Ways on ── */
  function watchAgain() {
    task = null;
    onStage('.tour-3d').style.opacity = 0; // the opening's 3D board comes out of the dark, not out of this one
    restarted = true;
    goTo(0);
  }

  /** If your board is behind the tour already, only the tour goes. */
  function toBoard() {
    close({ restore: false });
    if (document.body.dataset.view === 'board') { focusBoard(); return; }
    window.addEventListener('hashchange', focusBoard, { once: true }); // the app's own listener, there first, has shown the page by then
    Router.go('board');
  }

  /** The board as a whole takes the focus: a focused card would stand out from the others. */
  function focusBoard() {
    const board = $('board');
    board.tabIndex = -1;
    board.addEventListener('blur', () => board.removeAttribute('tabindex'), { once: true });
    board.focus({ preventScroll: true });
  }

  /** Leaves by a button of the sign-in page. */
  function leaveBy(id) {
    close({ restore: false });
    $(id).click();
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
    close: closeSheet,
    again: watchAgain,
    board: toBoard,
    signup: () => { leaveBy('registerTab'); $('regName').focus(); },
    demo: () => leaveBy('demoBtn')
  };

  function onClick(e) {
    const button = e.target.closest('[data-tour]');
    const broughtUp = e.target.closest('.tour-veil, .tour-end') || (restarted && at === 0 && button?.dataset.tour === 'next');
    if (broughtUp && strayClick(e)) return;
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
    document.querySelectorAll('.context-menu, .popover-menu').forEach(m => m.remove()); // they lie outside the page's views
    behind = [...document.body.children].filter(el => !el.inert && el !== root && el !== $('toastContainer'));
    behind.forEach(el => { el.inert = true; });
    restarted = false;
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
    behind.forEach(el => { el.inert = false; });
    behind = [];
    const from = opener;
    opener = null;
    if (!restore) return;
    const visible = from?.isConnected && from.checkVisibility({ visibilityProperty: true });
    (visible ? from : $('tourBtn')).focus({ preventScroll: true });
  }

  /** A message that leads somewhere leads out of the tour, even when the address stays the same. */
  function onMessageClick(e) {
    if (!e.target.closest('.toast-action') && e.target.closest('.toast')?.querySelector('.toast-link')) close({ restore: false });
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
    // A held key must not open the card window and then press what is in it, nor what comes up at the end.
    else if (press && e.repeat && (card || sheet() || e.target.closest?.('.tour-end'))) e.preventDefault();
    else if (sheet()) { if (e.key === 'Tab') tabInSheet(e); } // nothing behind the window reacts
    // Wherever the focus is (a click on the stage takes it off the card), but not in a field or on the top bar.
    else if (e.key === 'ArrowRight' && e.shiftKey && !modified && cardMove() === 'move' && !e.target.closest('input, textarea, .tour-top')) { e.preventDefault(); finishMove(); }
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
    root.addEventListener('transitionend', e => { if (e.target.matches('.task-card-actions')) showButton(); }); // the card has grown by its button
    document.addEventListener('visibilitychange', () => { if (isOpen()) syncPause(); });
    window.addEventListener('resize', () => { if (isOpen()) reframe(); });
    window.addEventListener('hashchange', () => close({ restore: false })); // another page: its own focus counts
    $('toastContainer').addEventListener('click', onMessageClick, true); // before the message opens what it is about
    root.addEventListener('dragstart', onDragStart);
    root.addEventListener('dragover', onDragOver);
    root.addEventListener('dragleave', onDragLeave);
    root.addEventListener('drop', onDrop);
  }

  return { SCENES, EXAMPLE, readTask, describe, stateAt, cardHtml, init, start, close, isOpen };
})();
