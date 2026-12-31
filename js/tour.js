/* ═══════════════════════════════════════════
   HOW TO USE TOUR — The real app, shown and tried out
   Vertex KANBAN System

   An opening on the 3D board, an overview that plays by itself, and chapters in which you do
   things yourself. The app on the stage is a copy with a demo company that forgets everything
   (js/sandbox.js); what is shown and asked is listed in js/tour-steps.js. This file is the
   window around it: it never touches your data, nor the copy's.
   ═══════════════════════════════════════════ */

const Tour = (() => {
  const { FILM, CHAPTERS } = TourSteps;
  const OPENING = 'Boards for your day, your team and your company.';
  /* How long things take, in ms. ready: from pressing the button; without a copy by then the tour says so. */
  const T = { rise: 4300, settle: 1700, ready: 6000, scene: 6800, lead: 900, camera: 1200, fade: 280, praise: 1500, look: 150 };
  const EASE = 'cubic-bezier(.3,.7,.2,1)';
  const SWING = 'cubic-bezier(.6,0,.2,1)'; // the camera: starts and stops softly

  const $ = id => document.getElementById(id);
  const inTour = selector => $('tour').querySelector(selector);

  let behind = [];      // what the tour made inert: everything on the page but itself and the messages
  let opener = null;
  let visit = 0;        // which opening of the tour this is
  let openedAt = 0;
  let copy = null;      // the copy of the app, once it runs
  let coming = null;    // the promise of it
  let steps = false;    // nothing goes on by itself (reduced motion)
  let held = false;     // you paused the overview
  let at = { screen: 'open' }; // open, film (scene), list, step (chapter, step) or lost
  let shot = null;      // what the camera looks at
  let run = 0;          // whatever belongs to an earlier run is over
  let watching = 0;     // the timer that looks whether you have done it
  let shownAt = 0;      // when the buttons now on the screen came up
  const moving = new Set(); // the animations of this run
  let stopped = [];     // the copy's own animations, while paused
  const finished = new Set(); // chapters, until the page is loaded again

  const isOpen = () => !$('tour').hidden;
  const hasMouse = () => matchMedia('(hover:hover) and (pointer:fine)').matches; // asked each time: devices change
  const narrow = () => matchMedia('(max-width:768px)').matches;

  const FRAME = `
    <header class="tour-top">
      <div class="tour-brand"><img src="logokanban.png" alt="" width="28" height="28"><strong>VERTEX</strong></div>
      <h2 class="tour-title"></h2>
      <span class="tour-count"></span>
      <div class="tour-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-tour="chapters">Chapters</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="close">Close</button>
      </div>
    </header>
    <div class="tour-stage">
      <div class="tour-camera"></div>
      <div class="tour-dark"></div>
      <div class="tour-3d" aria-hidden="true"></div>
      <div class="tour-drawing" hidden></div>
      <div class="tour-list" hidden></div>
    </div>
    <footer class="tour-foot">
      <div class="tour-text">
        <p class="tour-caption" aria-live="polite"></p>
        <p class="tour-hint" aria-live="polite"></p>
      </div>
      <div class="tour-controls">
        <button type="button" class="btn btn-ghost btn-sm" data-tour="back">Back</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="pause"></button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="skip">Skip</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="again">Back to this step</button>
        <button type="button" class="btn btn-primary btn-sm" data-tour="do">Do it for me</button>
        <button type="button" class="btn btn-primary btn-sm" data-tour="next">Next</button>
      </div>
    </footer>`;

  /* ═════════ SCREENS ═════════ */
  const chapterNow = () => CHAPTERS.find(c => c.id === at.chapter);
  const stepNow = () => chapterNow()?.steps[at.step];
  const askNow = () => stepNow()?.ask?.[hasMouse() ? 0 : 1] || ''; // what you are asked to do, if anything

  /** Ends what was going on and shows the words and buttons of another screen. */
  function turnTo(next) {
    clearStage();
    at = next;
    held = false;
    const root = $('tour');
    const scene = FILM[at.scene];
    const step = stepNow();
    root.dataset.screen = at.screen;
    root.dataset.at = scene?.id || (step ? `${at.chapter}/${at.step + 1}` : '');
    delete root.dataset.done;
    delete root.dataset.away;
    inTour('.tour-title').textContent = scene ? scene.title : step ? chapterNow().title : 'How Vertex works';
    inTour('.tour-count').textContent = scene ? `${at.scene + 1} / ${FILM.length}` : step ? `${at.step + 1} / ${chapterNow().steps.length}` : '';
    say(scene?.say || step?.say || { open: OPENING, list: 'Try it yourself. Nothing you do here is saved.', lost: 'The live tour could not open here.' }[at.screen]);
    hint(askNow());
    inTour('.tour-drawing').innerHTML = step?.drawing ? TourDrawings[step.drawing]() : '';
    inTour('.tour-drawing').hidden = !step?.drawing;
    inTour('.tour-list').hidden = !['list', 'lost'].includes(at.screen);
    if (copy) copy.frame.inert = at.screen !== 'step' || !!step.drawing;
    showButtons();
  }

  // Only when it is another text: a live region would say the same words again.
  const put = (selector, text) => { if (inTour(selector).textContent !== text) inTour(selector).textContent = text; };
  const say = text => put('.tour-caption', text);
  const hint = text => put('.tour-hint', text);

  function showButtons() {
    const { screen } = at;
    const { done, away } = $('tour').dataset;
    const asked = !!askNow() && !done;
    const shown = {
      back: screen === 'step' || (screen === 'film' && at.scene > 0),
      pause: !steps && ['open', 'film'].includes(screen),
      skip: asked || (!steps && screen === 'open'),
      again: screen === 'step' && !!away,
      do: asked && !away,
      next: (screen === 'step' && !asked) || screen === 'film' || (steps && screen === 'open'),
      chapters: ['open', 'film', 'step'].includes(screen)
    };
    Object.entries(shown).forEach(([name, on]) => { inTour(`[data-tour="${name}"]`).hidden = !on; });
    inTour('[data-tour="chapters"]').textContent = screen === 'step' ? 'Chapters' : 'Skip intro';
    inTour('[data-tour="do"]').disabled = false;
    shownAt = performance.now();
    showPause();
  }

  /* ── Opening ── */
  async function opening() {
    turnTo({ screen: 'open' });
    build();
    inTour('.tour-dark').style.opacity = 1;
    inTour('.tour-camera').style.opacity = 0;
    if (steps) {
      inTour('.tour-3d').style.opacity = 1;
      const { pose } = stands();
      swing(pose, pose, 0);
      focusOn('next');
      return;
    }
    await playing(async () => {
      const { far, pose, flat } = stands();
      fade('.tour-3d', 1, 1400);
      await swing(far, pose, T.rise, 'cubic-bezier(.15,.6,.3,1)');
      if (!await inScene(copyInTime())) { lost(); return; }
      copy.film(0);
      copy.frame.inert = true;
      fade('.tour-dark', 0, T.settle);
      fade('.tour-camera', 1, T.settle * .4, T.settle * .45);
      fade('.tour-3d', 0, T.settle * .35, T.settle * .65);
      await swing(pose, flat, T.settle, SWING);
      film(0, true);
    });
  }

  /** The copy, if it is ready within the time the opening has. */
  function copyInTime() {
    const left = Math.max(0, openedAt + T.ready - performance.now());
    return Promise.race([coming, new Promise(done => setTimeout(() => done(copy), left))]);
  }

  /** The app alone on the stage, in the light and straight in front. */
  function plainStage() {
    inTour('.tour-3d').innerHTML = '';
    inTour('.tour-3d').style.opacity = 0;
    inTour('.tour-dark').style.opacity = 0;
    Object.assign(inTour('.tour-camera').style, { opacity: 1, transform: '' });
    shot = null;
  }

  /* ── Overview ── */
  /** ready: the opening has put the scene on the stage already. */
  async function film(scene, ready = false) {
    turnTo({ screen: 'film', scene });
    if (steps) {
      plainStage();
      copy.film(scene);
      copy.act().catch(acted).then(() => { if (at.scene === scene) lookAt(scene, 1); });
      focusOn('next');
      return;
    }
    keepFocus();
    await playing(async () => {
      if (ready) plainStage();
      else {
        await fade('.tour-camera', 0, T.fade);
        plainStage();
        copy.film(scene);
        fade('.tour-camera', 1, T.fade);
      }
      const whole = wait(T.scene);
      await wait(T.lead);
      await lookAt(scene, 0);
      await inScene(copy.act().catch(acted));
      await wait(T.fade);
      await lookAt(scene, 1);
      await whole;
      next();
    });
  }

  /** What came of the copy's own hands: a scene without its movement is still a scene, and another one ends it. */
  function acted(e) {
    if (e.name !== 'AbortError') console.error('[tour]', e);
  }

  /* ── Chapters ── */
  function list() {
    const last = CHAPTERS.findIndex(c => c.id === at.chapter);
    turnTo({ screen: 'list' });
    plainStage();
    copy.endFilm();
    copy.leave();
    inTour('.tour-list').innerHTML = `
      <h3>What would you like to try?</h3>
      <div class="tour-chapters">${CHAPTERS.map((c, i) => `
        <button type="button" class="tour-chapter${finished.has(c.id) ? ' done' : ''}" data-tour="chapter" data-chapter="${c.id}">
          <span class="tour-chapter-mark" aria-hidden="true">${finished.has(c.id) ? '✓' : i + 1}</span>
          <span><strong>${c.title}</strong><small>${c.line}</small><small class="tour-minutes">About ${c.minutes} min${finished.has(c.id) ? ' · done' : ''}</small></span>
        </button>`).join('')}</div>
      ${waysOn('<button type="button" class="btn btn-ghost btn-sm" data-tour="replay">Watch the intro again</button>')}`;
    const open = [...CHAPTERS.slice(last + 1), ...CHAPTERS].find(c => !finished.has(c.id)); // the next one, else one you left out
    inTour(open ? `[data-chapter="${open.id}"]` : '.tour-ways button').focus();
  }

  /** The copy did not open: at least the ways on. */
  function lost() {
    turnTo({ screen: 'lost' });
    inTour('.tour-camera').innerHTML = ''; // should it still be on its way, this ends it
    inTour('.tour-list').innerHTML = `<h3>Have a look around yourself</h3><p>The tour runs a copy of Vertex inside this page, and that did not start in time. The demo company shows the same.</p>${waysOn('')}`;
    (inTour('.tour-ways button') || inTour('[data-tour="close"]')).focus({ preventScroll: true });
  }

  /** The ways on. Without an account they are the sign-in page's own buttons, if it offers them now. */
  function waysOn(more) {
    const offered = id => $(id)?.checkVisibility() && !$(id).disabled;
    const ways = AuthManager.getCurrentUser() ? [['board', 'Go to my board']]
      : [...(offered('registerTab') ? [['signup', 'Create an account']] : []), ...(offered('demoBtn') ? [['demo', 'Try the demo company']] : [])];
    return `
      <div class="tour-ways">${ways.map(([action, label]) => `<button type="button" class="btn btn-ghost btn-sm" data-tour="${action}">${label}</button>`).join('')}${more}</div>
      <p class="tour-keys"><span><kbd>Ctrl</kbd> <kbd>K</kbd> find anything</span><span><kbd>?</kbd> all keys</span><span><kbd>H</kbd> this tour</span></p>`;
  }

  /* ── Steps ── */
  function step(chapter, index) {
    turnTo({ screen: 'step', chapter, step: index });
    plainStage();
    copy.endFilm();
    if (stepNow().drawing) { copy.leave(); focusOn('next'); return; }
    copy.step(chapter, index);
    const asked = !!askNow();
    if (!asked) focusOn('next');
    // A focused field would open the keyboard of a touch screen over the tour.
    else if (!hasMouse() || !copy.focus()) keepFocus();
    const mine = run;
    // A window of the app takes the focus as it opens; where nothing is asked, Next keeps it.
    if (!asked) setTimeout(() => { if (mine === run && document.activeElement === copy.frame) focusOn('next'); }, 300);
    else watch();
  }

  /** Looks at the app until it holds what the step asks for. */
  function watch() {
    clearTimeout(watching);
    watching = setTimeout(() => {
      const { done, away } = copy.look();
      if (done) { praise(); return; }
      if (away !== !!$('tour').dataset.away) {
        if (away) $('tour').dataset.away = 'true';
        else delete $('tour').dataset.away;
        hint(away ? 'You have gone somewhere else. Look around, and come back when you like.' : askNow());
        showButtons();
      }
      watch();
    }, T.look);
  }

  /** You have done it: a moment to see what came of it, then on. */
  function praise() {
    $('tour').dataset.done = 'true';
    delete $('tour').dataset.away;
    hint('✓ That is it.');
    showButtons();
    if (steps) { focusOn('next'); return; }
    keepFocus();
    playing(async () => {
      await wait(T.praise);
      next();
    });
  }

  async function doIt() {
    inTour('[data-tour="do"]').disabled = true;
    const mine = run;
    keepFocus();
    await copy.act().catch(acted);
    // If nothing came of it, you can press it again.
    if (mine === run) setTimeout(() => { if (mine === run && isOpen()) inTour('[data-tour="do"]').disabled = false; }, 600);
  }

  /* ── From one to the next ── */
  async function next() {
    if (at.screen === 'open') {
      const mine = run;
      if (!copy) hint('Getting the demo company ready…');
      const ready = copy || await copyInTime();
      if (mine !== run) return;
      if (ready) film(0); else lost();
    } else if (at.screen === 'film') {
      if (at.scene + 1 < FILM.length) film(at.scene + 1); else list();
    } else if (at.screen === 'step') {
      if (at.step + 1 < chapterNow().steps.length) step(at.chapter, at.step + 1);
      else { finished.add(at.chapter); list(); }
    }
  }

  function back() {
    if (at.screen === 'film' && at.scene > 0) film(at.scene - 1);
    else if (at.screen === 'step') { if (at.step > 0) step(at.chapter, at.step - 1); else list(); }
  }

  /** To the chapters, as soon as there is a copy to try them in. */
  async function toChapters() {
    const mine = run;
    if (!copy) {
      hint('Getting the demo company ready…');
      await copyInTime();
      if (mine !== run) return;
    }
    if (copy) list(); else lost();
  }

  function replay() {
    copy.startFilm();
    film(0);
  }

  /* ═════════ PLAYER ═════════
     The film is made of animations only, waits included, so that all of it can be paused, and
     cancelled when the screen changes. Then the promise a script is waiting for is rejected
     (AbortError), which ends the script right there. */
  const still = () => !steps && (held || document.hidden);

  async function playing(script) {
    try { await script(); } catch (e) { if (e.name !== 'AbortError') throw e; }
  }

  /** Every wait of a script goes through here: if the screen has changed meanwhile, the script ends.
      Cancelling is not enough, for an animation may just have ended, or there was none to wait for. */
  async function inScene(promise) {
    const mine = run;
    const result = await promise;
    if (mine !== run) throw new DOMException('The screen has changed', 'AbortError');
    return result;
  }

  function play(el, frames, options) {
    const animation = el.animate(frames, options);
    moving.add(animation);
    if (still()) animation.pause();
    const done = inScene(animation.finished);
    done.catch(() => {}); // a script need not wait for every animation
    return done;
  }

  const wait = ms => play(inTour('.tour-stage'), [], { duration: ms });

  function togglePause() {
    held = !held;
    syncPause();
  }

  /** The film stands still when you paused it or cannot see it, and the app in it with it. */
  function syncPause() {
    moving.forEach(a => {
      if (still() && a.playState === 'running') { a.pause(); a.currentTime = a.currentTime; } // stops now, not on the next frame
      else if (!still() && a.playState === 'paused') a.play();
    });
    if (copy && still() && !stopped.length) {
      stopped = copy.frame.contentDocument.getAnimations().filter(a => a.playState === 'running');
      stopped.forEach(a => a.pause());
    } else if (!still()) {
      stopped.forEach(a => { if (a.playState === 'paused') a.play(); });
      stopped = [];
    }
    showPause();
  }

  function showPause() {
    $('tour').dataset.paused = still();
    inTour('[data-tour="pause"]').textContent = still() ? 'Play' : 'Pause';
  }

  /** Nothing of a screen outlives it. */
  function clearStage() {
    run++;
    clearTimeout(watching);
    moving.forEach(a => a.cancel());
    moving.clear();
    stopped.forEach(a => { if (a.playState === 'paused') a.play(); });
    stopped = [];
  }

  /* ── Camera and light ──
     Where things end up stays on the elements as a plain style and an animation only leads
     there, so that one that is cut short still ends in the right place. */
  function fade(selector, to, duration, delay = 0) {
    const el = inTour(selector);
    const from = getComputedStyle(el).opacity;
    el.style.opacity = to;
    return play(el, [{ opacity: from }, { opacity: to }], { duration, delay, fill: 'backwards' });
  }

  /** The transform that brings a part of the app near, without showing what lies beyond its edges. */
  function aim(selector) {
    const box = copy.boxOf(selector);
    if (!box) return 'none';
    const { offsetWidth: w, offsetHeight: h } = inTour('.tour-stage');
    const k = Math.max(1, Math.min(1.5, .86 * w / box.width, .86 * h / box.height));
    const shift = (middle, size) => size / 2 - Math.min(Math.max(middle, size / 2 / k), size - size / 2 / k);
    return `scale(${k}) translate(${shift(box.left + box.width / 2, w)}px,${shift(box.top + box.height / 2, h)}px)`;
  }

  /** Before (0) and after (1) what happens in a scene. A phone shows little enough at a time: there the app scrolls. */
  function lookAt(scene, i) {
    if (narrow()) { if (FILM[scene].phone) copy.bring(FILM[scene].phone[i]); return steps ? null : wait(T.camera); }
    return steps ? null : look(FILM[scene].shots[i], T.camera);
  }

  function look(selector, duration) {
    shot = selector;
    const camera = inTour('.tour-camera');
    const from = getComputedStyle(camera).transform;
    const to = aim(selector);
    camera.style.transform = to;
    return play(camera, [{ transform: from }, { transform: to }], { duration, easing: SWING });
  }

  /* ── The 3D board of the opening ── */
  function build() {
    inTour('.tour-3d').innerHTML = SignInScene.markup();
  }

  /** How it can stand: small and steep in the distance, as on the sign-in page, or flat and as large
      as the stage, where it turns into the app. On a tall screen it comes down on its side. */
  function stands() {
    const { offsetWidth: w, offsetHeight: h } = inTour('.tour-stage');
    const side = h > w;
    const size = Math.min(w / 660, h / 490);
    return {
      far: { y: 0, tilt: 68, turn: -58, z: 33, sx: size * .5, sy: size * .5 },
      pose: { y: h * .03, tilt: 50, turn: -26, z: 33, sx: size, sy: size },
      flat: { y: 0, tilt: 0, turn: side ? 90 : 0, z: 0, sx: (side ? h : w) / 500, sy: (side ? w : h) / 340 }
    };
  }

  const lay = (s, turn) => `translate(0px,${s.y}px) rotateX(${s.tilt}deg) rotateZ(${turn}deg)`;
  /** Its top is 33px nearer than its middle; the app has no height. */
  const solid = s => { const near = s.z ? 1 : 1 - 33 / 1500; return `${lay(s, s.turn)} scale(${s.sx * near},${s.sy * near})`; };

  /** The 3D board and the app make the same move, one over the other, so that one can become the other. */
  function swing(from, to, duration, easing) {
    const { offsetWidth: w, offsetHeight: h } = inTour('.tour-stage');
    const side = h > w;
    const flat = s => `perspective(1500px) ${lay(s, side ? s.turn - 90 : s.turn)} translateZ(${s.z}px) scale(${side ? s.sy * 340 / w : s.sx * 500 / w},${side ? s.sx * 500 / h : s.sy * 340 / h})`;
    const move = (selector, how) => {
      inTour(selector).style.transform = how(to);
      return play(inTour(selector), [{ transform: how(from) }, { transform: how(to) }], { duration, easing });
    };
    move('.tour-camera', flat);
    return move('.scene-world', solid);
  }

  /** The window has another size. */
  function reframe() {
    if (at.screen === 'film' && shot) look(shot, 0);
    else if (at.screen === 'open' && steps) { const { pose } = stands(); swing(pose, pose, 0); }
  }

  /* ═════════ FOCUS AND KEYS ═════════ */
  const focusOn = name => inTour(`[data-tour="${name}"]`).focus({ preventScroll: true });

  /** You are on a message's button (Undo): the tour does not take you away from it. */
  const onMessage = () => !!document.activeElement.closest('#toastContainer');

  /** The button you were on may be gone now: then the tour itself has the focus. */
  function keepFocus() {
    const now = document.activeElement;
    if (onMessage() || (now === copy?.frame && !now.inert)) return;
    if (!now.matches('#tour button:enabled') || !now.checkVisibility()) $('tour').focus({ preventScroll: true });
  }

  /* While the tour is open no key reaches the app behind it: this listens first (capture) and stops
     every one. Keys pressed in the copy never come here. */
  function onKey(e) {
    if (!isOpen()) return;
    e.stopPropagation();
    const modified = e.ctrlKey || e.metaKey || e.altKey || e.shiftKey;
    const button = e.target.closest?.('button');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') e.preventDefault(); // the browser's own search bar
    else if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); if (!e.repeat) close(); }
    // A held key must not press what comes up in the place of what it has pressed.
    else if (button && (e.key === 'Enter' || e.key === ' ') && e.repeat) e.preventDefault();
    else if (!modified && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && ['open', 'film', 'step'].includes(at.screen)) {
      e.preventDefault();
      if (e.key === 'ArrowRight') next(); else back();
    } else if (e.key === ' ' && !modified && !button) {
      e.preventDefault();
      if (!e.repeat && !inTour('[data-tour="pause"]').hidden) togglePause();
    }
  }

  /** In the copy Escape closes what lies over the app there; with nothing left to close it closes the tour. */
  function listenIn({ window: w, frame, covered }) {
    // A window that opens there while the overview plays takes the focus: the keys belong to the tour then.
    w.addEventListener('focusin', () => { if (frame.inert) (steps ? inTour('[data-tour="next"]') : $('tour')).focus({ preventScroll: true }); });
    let wasCovered = false;
    w.addEventListener('keydown', e => { if (e.key === 'Escape') wasCovered = covered(); }, true);
    w.addEventListener('keydown', e => { if (e.key === 'Escape' && !wasCovered && !e.repeat && !e.isComposing && !e.defaultPrevented) close(); });
  }

  /* ── Ways on ── */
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
    close: () => close(),
    chapters: toChapters,
    skip: () => next(),
    back,
    next: () => next(),
    pause: togglePause,
    do: doIt,
    again: () => step(at.chapter, at.step),
    chapter: button => step(button.dataset.chapter, 0),
    replay,
    board: toBoard,
    signup: () => { leaveBy('registerTab'); $('regName').focus(); },
    demo: () => leaveBy('demoBtn')
  };

  function onClick(e) {
    const button = e.target.closest('[data-tour]');
    if (!button) return;
    // The second half of a double-click or double-tap falls on what the first one brought up. Keys (detail 0) are never stray.
    const fresh = performance.now() - shownAt < 400;
    if (fresh && (e.detail > 1 || (e.detail === 1 && e.pointerType !== 'mouse'))) return;
    ACTIONS[button.dataset.tour]?.(button);
  }

  /* ═════════ OPENING AND CLOSING ═════════ */
  function start(from = document.activeElement) {
    if (Sandbox.inside || isOpen() || document.querySelector('.modal-overlay.active, .confirm-overlay.active, .boot-overlay.active')) return;
    const root = $('tour');
    opener = from;
    root.innerHTML = FRAME;
    root.hidden = false;
    document.querySelectorAll('.context-menu, .popover-menu').forEach(m => m.remove()); // they lie outside the page's views
    behind = [...document.body.children].filter(el => !el.inert && el !== root && el !== $('toastContainer'));
    behind.forEach(el => { el.inert = true; });
    steps = matchMedia('(prefers-reduced-motion: reduce)').matches;
    openedAt = performance.now();
    const mine = ++visit;
    coming = Sandbox.open(inTour('.tour-camera'), { theme: Theme.get() }).then(opened => {
      if (mine !== visit) { opened.frame.remove(); return null; }
      opened.frame.inert = true;
      listenIn(opened);
      return (copy = opened);
    }, e => {
      if (mine === visit) console.warn('[tour]', e.message);
      return null;
    });
    root.focus({ preventScroll: true });
    opening();
  }

  /** restore: give focus back to what opened the tour, or to the sidebar button if that is gone. */
  function close({ restore = true } = {}) {
    if (!isOpen()) return;
    const root = $('tour');
    clearStage();
    visit++;
    copy = null;
    coming = null;
    root.hidden = true;
    root.innerHTML = '';
    behind.forEach(el => { el.inert = false; });
    behind = [];
    const from = opener;
    opener = null;
    if (!restore) return;
    window.focus(); // the copy may have had it
    const visible = from?.isConnected && from.checkVisibility({ visibilityProperty: true });
    (visible ? from : $('tourBtn')).focus({ preventScroll: true });
  }

  /** A message that leads somewhere leads out of the tour, even when the address stays the same. */
  function onMessageClick(e) {
    if (!e.target.closest('.toast-action') && e.target.closest('.toast')?.querySelector('.toast-link')) close({ restore: false });
  }

  function init() {
    if (Sandbox.inside) return;
    document.addEventListener('keydown', onKey, true);
    // The button itself is the opener: not every browser focuses a clicked button.
    ['tourBtn', 'authTourBtn'].forEach(id => $(id).addEventListener('click', e => start(e.currentTarget)));
    $('tour').addEventListener('click', onClick);
    document.addEventListener('visibilitychange', () => { if (isOpen()) syncPause(); });
    window.addEventListener('resize', () => { if (isOpen()) reframe(); });
    window.addEventListener('hashchange', () => close({ restore: false })); // another page: its own focus counts
    $('toastContainer').addEventListener('click', onMessageClick, true); // before the message opens what it is about
  }

  return { init, start, close, isOpen };
})();
