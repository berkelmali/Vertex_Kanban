/* ═══════════════════════════════════════════
   HOW TO USE TOUR — The real app, shown and tried out
   Vertex KANBAN System

   After an opening on the 3D board it plays like a video in chapters: a pointer uses the app as a
   person does (js/tour-hand.js), and you can pause, go back and on, and set the speed. At every
   step you can take over and do it yourself. The app on the stage is a copy with a demo company
   that forgets everything (js/sandbox.js); what is shown and asked is listed in js/tour-steps.js.
   This file is the window around it: it never touches your data, nor the copy's.
   ═══════════════════════════════════════════ */

const Tour = (() => {
  const { CHAPTERS } = TourSteps;
  const OPENING = 'Boards for your day, your team and your company.';
  /* How long things take, in ms, at normal speed. ready: from pressing the button; without a copy by then the tour says so.
     A caption stays for think + word for each of its words; the pointer starts when half of that is over. */
  const T = { rise: 4300, settle: 1700, ready: 6000, think: 1100, word: 380, result: 1300, title: 2600, fade: 280, praise: 1500, look: 150 };
  const SPEEDS = [.5, .75, 1, 1.5, 2];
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
  let hands = false;    // you do the steps yourself; otherwise you watch
  let rate = 1;         // the speed you chose
  let ready = null;     // the step you do yourself is on the stage
  let touched = false;  // you have done something in the copy in this step
  let held = false;     // you paused it
  let at = { screen: 'open' }; // open, list, step (chapter, step) or lost
  let lastFocus = null; // where the keyboard was, outside the copy
  let run = 0;          // whatever belongs to an earlier run is over
  let watching = 0;     // the timer that looks whether you have done it
  let shownAt = 0;      // when the buttons now on the screen came up
  const moving = new Set(); // the animations of this run
  let stopped = [];     // the copy's own animations, while paused
  const finished = new Set(); // chapters, until the page is loaded again

  const isOpen = () => !$('tour').hidden;
  const hasMouse = () => matchMedia('(hover:hover) and (pointer:fine)').matches; // asked each time: devices change

  const icon = path => `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`;
  const PLAY = icon('M7 4.5v15l12-7.5z');
  const PAUSE = icon('M6 4.5h4.2v15H6zM13.8 4.5H18v15h-4.2z');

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
      <div class="tour-curtain"><div class="tour-opens"></div></div>
      <div class="tour-3d" aria-hidden="true"></div>
      <div class="tour-drawing" hidden></div>
      <div class="tour-list" hidden></div>
    </div>
    <div class="tour-progress" aria-hidden="true"></div>
    <footer class="tour-foot">
      <div class="tour-text">
        <p class="tour-caption" aria-live="polite"></p>
        <p class="tour-hint" aria-live="polite"></p>
      </div>
      <div class="tour-controls">
        <button type="button" class="btn btn-ghost btn-sm tour-icon" data-tour="back" aria-label="Back" title="Back (←)">${icon('M19 5v14L9 12zM5 5h2.6v14H5z')}</button>
        <button type="button" class="btn btn-ghost btn-sm tour-icon" data-tour="pause"></button>
        <button type="button" class="btn btn-ghost btn-sm tour-icon" data-tour="on" aria-label="Next" title="Next (→)">${icon('M5 5v14l10-7zM16.4 5H19v14h-2.6z')}</button>
        <select class="tour-speed" aria-label="Speed" title="Speed">${SPEEDS.map(r => `<option value="${r}">${r}×</option>`).join('')}</select>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="watch">▶ Watch</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="skip">Skip</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="again">Back to this step</button>
        <button type="button" class="btn btn-ghost btn-sm" data-tour="do">Show me</button>
        <button type="button" class="btn btn-primary btn-sm" data-tour="try">Try it yourself</button>
        <button type="button" class="btn btn-primary btn-sm" data-tour="next">Next</button>
      </div>
    </footer>`;

  /* ═════════ SCREENS ═════════ */
  const chapterNow = () => CHAPTERS.find(c => c.id === at.chapter);
  const stepNow = () => chapterNow()?.steps[at.step];
  const words = () => { const { say: s } = stepNow(); return Array.isArray(s) ? s[hasMouse() ? 0 : 1] : s; };
  const canDo = () => stepNow()?.ask?.[hasMouse() ? 0 : 1] || ''; // how you do this step yourself, if you can
  const askNow = () => (hands ? canDo() : '');                    // what you are asked to do now

  /** Ends what was going on and shows the words and buttons of another screen. */
  function turnTo(next) {
    clearStage();
    at = next;
    held = false;
    const root = $('tour');
    const step = stepNow();
    const all = step ? chapterNow().steps : [];
    root.dataset.screen = at.screen;
    root.dataset.at = step ? `${at.chapter}/${at.step + 1}` : '';
    root.dataset.mode = step ? (hands ? 'try' : 'watch') : '';
    delete root.dataset.done;
    delete root.dataset.away;
    inTour('.tour-title').textContent = step ? chapterNow().title : 'How Vertex works';
    inTour('.tour-count').textContent = step ? `${at.step + 1} / ${all.length}` : '';
    inTour('.tour-progress').innerHTML = all.map((_, i) => `<i class="${i < at.step ? 'over' : i === at.step ? 'now' : ''}"></i>`).join('');
    say(step ? words() : { open: OPENING, list: 'Watch a chapter, or try it yourself. Nothing you do here is saved.', lost: 'The live tour could not open here.' }[at.screen]);
    ask();
    inTour('.tour-drawing').innerHTML = step?.drawing ? TourDrawings[step.drawing]() : '';
    inTour('.tour-drawing').hidden = !step?.drawing;
    inTour('.tour-list').hidden = !['list', 'lost'].includes(at.screen);
    if (copy) copy.frame.inert = !step || !hands || !!step.drawing;
    showButtons();
  }

  /** What to do, when it is your turn. Where nothing moves, how the thing on the screen came about. */
  const ask = () => hint(askNow() ? `Your turn: ${askNow()[0].toLowerCase()}${askNow().slice(1)}` : steps && canDo() ? `How: ${canDo()[0].toLowerCase()}${canDo().slice(1)}` : '');

  // Only when it is another text: a live region would say the same words again.
  const put = (selector, text) => { if (inTour(selector).textContent !== text) inTour(selector).textContent = text; };
  const say = text => put('.tour-caption', text);
  const hint = text => put('.tour-hint', text);

  function showButtons() {
    const { screen } = at;
    const { done, away } = $('tour').dataset;
    const step = screen === 'step';
    const asked = !!askNow() && !done;
    const watching = step && !hands;
    const shown = {
      back: step,
      pause: !steps && (watching || screen === 'open'),
      on: watching && !steps,
      try: watching,
      watch: step && hands,
      skip: asked || (!steps && screen === 'open'),
      again: step && !!away,
      do: step && hands && stepNow().shown && !done && !away,
      next: (step && hands && !asked) || (steps && (watching || screen === 'open')),
      chapters: ['open', 'step'].includes(screen)
    };
    Object.entries(shown).forEach(([name, on]) => { inTour(`[data-tour="${name}"]`).hidden = !on; });
    inTour('.tour-speed').hidden = steps || !watching;
    inTour('[data-tour="chapters"]').textContent = step ? 'Chapters' : 'Skip intro';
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
      await inScene(copy.step(CHAPTERS[0].id, 0));
      fade('.tour-dark', 0, T.settle);
      fade('.tour-camera', 1, T.settle * .4, T.settle * .45);
      fade('.tour-3d', 0, T.settle * .35, T.settle * .65);
      await swing(pose, flat, T.settle, SWING);
      watch(CHAPTERS[0].id, 0, true);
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
    inTour('.tour-curtain').style.opacity = 0;
  }

  /* ── Watching ── */
  /** How long you need for a caption. */
  const reading = text => T.think + text.split(/\s+/).length * T.word;

  /** Hides the stage while something else is put on it. title: a chapter that begins here. atOnce: what is there now is not to be seen. */
  async function behindCurtain(change, title = null, atOnce = false) {
    const c = title && CHAPTERS.find(x => x.id === title);
    inTour('.tour-opens').innerHTML = c ? `<small>Chapter ${CHAPTERS.indexOf(c) + 1} of ${CHAPTERS.length}</small><strong>${c.title}</strong><span>${c.line}</span>` : '';
    if (atOnce) inTour('.tour-curtain').style.opacity = 1;
    else await fade('.tour-curtain', 1, T.fade);
    const whole = wait(c ? T.title : 0);
    await inScene(change());
    plainStage();
    inTour('.tour-curtain').style.opacity = 1;
    await whole;
    await fade('.tour-curtain', 0, T.fade);
  }

  const show = (chapter, index) => async () => { if (stepNow().drawing) copy.leave(); else await copy.step(chapter, index); };

  /** ready: the opening has put the step on the stage already. */
  async function watch(chapter, index, ready = false) {
    hands = false;
    const from = at;
    turnTo({ screen: 'step', chapter, step: index });
    const { drawing, shown } = stepNow();
    const read = reading(words());
    if (steps) {
      await playing(async () => {
        plainStage();
        await inScene(show(chapter, index)());
        if (shown) await inScene(copy.act().catch(acted));
        if (!drawing && !copy.look().done) copy.light();
        focusOn('next');
      });
      return;
    }
    keepFocus();
    await playing(async () => {
      if (ready) plainStage();
      else if (!drawing && copy.goesOn(chapter, index)) await inScene(copy.step(chapter, index));
      else await behindCurtain(show(chapter, index), index === 0 && (from.chapter !== chapter || from.screen === 'list') ? chapter : null, from.screen !== 'step');
      const whole = wait(read);
      if (shown) {
        await wait(read / 2);
        await perform(chapter, index);
      } else if (!drawing) copy.light();
      await whole;
      await wait(T.result);
      next();
    });
  }

  /** What the pointer does in this step. If the app was not where it should be, everything is put in place and it does it again. */
  async function perform(chapter, index) {
    const e = await inScene(copy.act().then(() => null, error => error));
    if (!e) return;
    if (e.name === 'AbortError') throw e;
    console.warn('[tour] Once more', e.message);
    await behindCurtain(show(chapter, index));
    await inScene(copy.act().catch(acted));
  }

  /** What came of the pointer's work: a step without its movement is still a step, and another one ends it. */
  function acted(e) {
    if (e.name !== 'AbortError') console.error('[tour]', e);
  }

  /* ── Chapters ── */
  function list() {
    const last = CHAPTERS.findIndex(c => c.id === at.chapter);
    turnTo({ screen: 'list' });
    plainStage();
    copy.leave();
    inTour('.tour-list').innerHTML = `
      <h3>What would you like to see?</h3>
      <div class="tour-chapters">${CHAPTERS.map((c, i) => `
        <section class="tour-chapter${finished.has(c.id) ? ' done' : ''}">
          <span class="tour-chapter-mark" aria-hidden="true">${finished.has(c.id) ? '✓' : i + 1}</span>
          <div><h4>${c.title}</h4><small>${c.line}</small><small class="tour-minutes">About ${c.minutes} min${finished.has(c.id) ? ' · done' : ''}</small>
            <div class="tour-chapter-ways">
              <button type="button" class="btn btn-ghost btn-sm" data-tour="chapter" data-chapter="${c.id}" aria-label="Watch: ${c.title}">▶ Watch</button>
              ${c.steps.some(s => s.ask) ? `<button type="button" class="btn btn-ghost btn-sm" data-tour="chapter-try" data-chapter="${c.id}" aria-label="Try it yourself: ${c.title}">Try it yourself</button>` : ''}
            </div></div>
        </section>`).join('')}</div>
      ${waysOn('<button type="button" class="btn btn-ghost btn-sm" data-tour="replay">Watch everything from the start</button>')}`;
    const open = [...CHAPTERS.slice(last + 1), ...CHAPTERS].find(c => !finished.has(c.id)); // the next one, else one you left out
    inTour(open ? `[data-tour="chapter"][data-chapter="${open.id}"]` : '.tour-ways button').focus();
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

  /* ── Your turn ── */
  async function attempt(chapter, index) {
    hands = true;
    touched = false;
    const from = at;
    turnTo({ screen: 'step', chapter, step: index });
    let begun;
    ready = new Promise(done => { begun = done; });
    await playing(async () => {
      if (stepNow().drawing) { plainStage(); copy.leave(); focusOn('next'); return; }
      if (steps || copy.goesOn(chapter, index)) { plainStage(); await inScene(copy.step(chapter, index)); } else await behindCurtain(show(chapter, index), null, from.screen !== 'step');
      begun();
      copy.light();
      const asked = !!askNow();
      if (!asked) focusOn('next');
      // A focused field would open the keyboard of a touch screen over the tour.
      else if (!hasMouse() || !copy.focus()) keepFocus();
      const mine = run;
      // A window of the app takes the focus as it opens; where nothing is asked, Next keeps it.
      if (!asked) setTimeout(() => { if (mine === run && document.activeElement === copy.frame) focusOn('next'); }, 300);
      else look();
    });
  }

  const go = (chapter, index) => (hands ? attempt(chapter, index) : watch(chapter, index));

  /** Looks at the app until it holds what the step asks for. */
  function look() {
    clearTimeout(watching);
    watching = setTimeout(() => {
      const { done, away } = copy.look();
      if (done) { praise(); return; }
      if (away !== !!$('tour').dataset.away) {
        if (away) $('tour').dataset.away = 'true';
        else delete $('tour').dataset.away;
        if (away) hint('You have gone somewhere else. Look around, and come back when you like.'); else ask();
        showButtons();
      }
      look();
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
    await ready;
    if (mine !== run) return;
    clearTimeout(watching); // the step is over when the pointer has finished, not as soon as the app holds what was asked
    if (touched) {
      // You have begun yourself: from the start of the step again, so that the pointer finds everything where it was.
      try { await behindCurtain(show(at.chapter, at.step)); } catch (e) { acted(e); return; }
      touched = false;
      copy.light();
    }
    await copy.act().catch(acted);
    if (mine === run && askNow()) look();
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
      if (ready) watch(CHAPTERS[0].id, 0); else lost();
    } else if (at.screen === 'step') {
      if (at.step + 1 < chapterNow().steps.length) { go(at.chapter, at.step + 1); return; }
      finished.add(at.chapter);
      const following = CHAPTERS[CHAPTERS.indexOf(chapterNow()) + 1];
      if (following && !hands) watch(following.id, 0); else list();
    }
  }

  function back() {
    if (at.screen !== 'step') return;
    if (at.step > 0) go(at.chapter, at.step - 1); else list();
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

  function setSpeed(r) {
    rate = r;
    moving.forEach(a => a.updatePlaybackRate(r));
    copy?.setRate(r);
  }

  /* ═════════ PLAYER ═════════
     What plays is made of animations only, waits included, so that all of it can be paused, and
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
    animation.playbackRate = rate;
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

  /** It stands still when you paused it or cannot see it, and the app in it with it. */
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
    const button = inTour('[data-tour="pause"]');
    button.innerHTML = still() ? PLAY : PAUSE;
    button.ariaLabel = button.title = still() ? 'Play' : 'Pause';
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
    if (at.screen === 'open' && steps) { const { pose } = stands(); swing(pose, pose, 0); }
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
    else if (e.target.matches?.('select')) return; // the speed: its own keys
    else if (!modified && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && ['open', 'step'].includes(at.screen)) {
      e.preventDefault();
      if (e.key === 'ArrowRight') next(); else back();
    } else if (e.key === ' ' && !modified && !button) {
      e.preventDefault();
      if (!e.repeat && !inTour('[data-tour="pause"]').hidden) togglePause();
    }
  }

  /** In the copy Escape closes what lies over the app there; with nothing left to close it closes the tour, if it was you and not the pointer. */
  function listenIn({ window: w, frame, covered }) {
    // A window that opens there while it plays takes the focus: the keys belong to the tour then.
    w.addEventListener('focusin', e => {
      if (!e.isTrusted || !frame.inert || !isOpen()) return;
      (lastFocus?.isConnected && lastFocus.checkVisibility() ? lastFocus : $('tour')).focus({ preventScroll: true });
    });
    ['pointerdown', 'keydown'].forEach(type => w.addEventListener(type, e => { if (e.isTrusted) touched = true; }, true));
    let wasCovered = false;
    w.addEventListener('keydown', e => { if (e.key === 'Escape') wasCovered = covered(); }, true);
    w.addEventListener('keydown', e => { if (e.key === 'Escape' && e.isTrusted && !wasCovered && !e.repeat && !e.isComposing && !e.defaultPrevented) close(); });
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
    on: () => next(),
    pause: togglePause,
    do: doIt,
    again: () => attempt(at.chapter, at.step),
    try: () => attempt(at.chapter, at.step),
    watch: () => watch(at.chapter, at.step),
    chapter: button => watch(button.dataset.chapter, 0),
    'chapter-try': button => attempt(button.dataset.chapter, 0),
    replay: () => watch(CHAPTERS[0].id, 0),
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
    hands = false;
    inTour('.tour-speed').value = rate;
    steps = matchMedia('(prefers-reduced-motion: reduce)').matches;
    openedAt = performance.now();
    const mine = ++visit;
    coming = Sandbox.open(inTour('.tour-camera'), { theme: Theme.get() }).then(opened => {
      if (mine !== visit) { opened.frame.remove(); return null; }
      opened.frame.inert = true;
      listenIn(opened);
      opened.setRate(rate);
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
    $('tour').addEventListener('change', e => { if (e.target.matches('.tour-speed')) setSpeed(Number(e.target.value)); });
    document.addEventListener('focusin', e => { if (isOpen() && e.target !== copy?.frame) lastFocus = e.target; });
    document.addEventListener('visibilitychange', () => { if (isOpen()) syncPause(); });
    window.addEventListener('resize', () => { if (isOpen()) reframe(); });
    window.addEventListener('hashchange', () => close({ restore: false })); // another page: its own focus counts
    $('toastContainer').addEventListener('click', onMessageClick, true); // before the message opens what it is about
  }

  return { init, start, close, isOpen };
})();
