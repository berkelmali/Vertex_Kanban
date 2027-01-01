/* ═══════════════════════════════════════════
   TOUR HAND — Uses the app in the tour the way a person does
   Vertex KANBAN System

   Runs in the copy of the app alone (js/sandbox.js). The pointer goes from one thing to the next,
   the further the longer; what it points at reacts as to a real mouse; it opens lists, picks days,
   types letter by letter and drags. It uses the app's own controls and nothing else, so whatever
   happens is what the app does.

   find   everywhere: a selector, an element, or a function returning one. It is looked up again and
          again, for the app may redraw what it points at
   quick  nothing is shown and nothing waits: with reduced motion, and while the tour catches up
          with a later step
   ═══════════════════════════════════════════ */

const Hand = Sandbox.inside ? (() => {
  /* How long a person takes, in ms, at normal speed. */
  const T = {
    reach: 420, further: 210, // one move: reach + further × log2(distance / 40 + 1)
    aim: 320,                 // on it, before the press
    press: 170,
    after: 480,               // to see what the press did
    letter: 105, space: 60, stop: 190, // typing; more after a word, more still after a sentence
    look: 900,
    key: 900,
    drag: 1.5                 // a drag goes slower than a bare move
  };

  const { copy } = Sandbox;
  const running = new Set();
  let rate = 1;
  let skipping = 0;       // the tour catches up: no movement at all
  let pointer = null;     // the arrow
  let at = null;          // where it stands, { x, y }
  let over = () => null;  // what it points at
  let marked = [];        // the elements that look pointed at now
  let pointed = null;
  let typing = () => null; // the field that has the (pretended) keyboard
  let inField = null;

  const quick = () => copy.calm || skipping > 0;
  const look = find => (typeof find === 'function' ? find() : typeof find === 'string' ? [...document.querySelectorAll(find)].find(el => el.checkVisibility()) : find) || null;
  const real = ms => new Promise(done => setTimeout(done, ms));

  /* ── Time ── */
  /** Every movement is an animation, so that the tour can pause it, and runs at the speed you chose. */
  async function animate(el, frames, options) {
    const animation = el.animate(frames, options);
    animation.playbackRate = rate;
    running.add(animation);
    try { await Sandbox.during(animation.finished); } finally { running.delete(animation); }
  }

  const pace = ms => (quick() ? Sandbox.during(null) : animate(document.body, [], { duration: ms }));

  function setRate(r) {
    rate = r;
    running.forEach(a => a.updatePlaybackRate(r));
  }

  /** The element, as soon as the app shows it. */
  async function wait(find) {
    for (const end = Date.now() + 5000; ;) {
      const el = look(find);
      if (el?.isConnected && el.checkVisibility()) return el;
      if (Date.now() > end) throw new Error(`The app does not show ${typeof find === 'string' ? find : find?.toString?.().slice(0, 90)}`);
      if (quick()) await Sandbox.during(real(15)); else await pace(40);
    }
  }

  /* ── Pointing ──
     A script cannot make :hover or :focus true. The stylesheet's rules for them are therefore there a
     second time, for two classes the pointer gives to what it is on. */
  function teach() {
    const twin = text => text.replace(/:hover/g, '.copy-over').replace(/:focus-within/g, '.copy-within').replace(/:focus(-visible)?(?![\w-])/g, '.copy-focus');
    const walk = (sheet, rules) => {
      for (let i = rules.length - 1; i >= 0; i--) {
        const rule = rules[i];
        if (/:hover|:focus/.test(rule.selectorText || '')) {
          try { sheet.insertRule(`${twin(rule.selectorText)}{${rule.style.cssText}}`, i + 1); } catch { /* a selector this browser does not know */ }
        } else if (rule.cssRules?.length && rule.insertRule) walk(rule, rule.cssRules);
      }
    };
    [...document.styleSheets].forEach(s => { try { walk(s, s.cssRules); } catch { /* not ours to read */ } });
  }

  const mouse = (type, el, extra = {}) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, {
    bubbles: !/enter|leave/.test(type), cancelable: true, composed: true, view: window, clientX: at?.x || 0, clientY: at?.y || 0,
    ...(type.startsWith('pointer') ? { pointerType: 'mouse', isPrimary: true } : {}), ...extra
  }));

  /** Keeps what the pointer is on looking like it, whatever the app redraws. */
  function follow() {
    if (!pointer) return;
    const el = look(over);
    const chain = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) chain.push(e);
    marked.filter(e => !chain.includes(e)).forEach(e => { e.classList.remove('copy-over'); mouse('mouseleave', e); });
    chain.filter(e => !e.classList.contains('copy-over')).forEach(e => { e.classList.add('copy-over'); mouse('mouseenter', e); });
    marked = chain;
    if (el !== pointed) { pointed = el; if (el) mouse('pointerover', el); else document.getElementById('board')?.dispatchEvent(new PointerEvent('pointerleave')); }
    const field = look(typing);
    if (field !== inField) { inField?.classList.remove('copy-focus'); inField = field; }
    inField?.classList.add('copy-focus');
    requestAnimationFrame(follow);
  }

  function show() {
    if (pointer) return;
    pointer = document.createElement('div');
    pointer.className = 'copy-hand';
    pointer.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M4 2l15.5 11.2-6.9 1.1 3.9 7.1-3 1.6-3.8-7.2L4.9 20.5z"/></svg>';
    at ??= { x: innerWidth * .55, y: innerHeight * .6 };
    pointer.style.transform = `translate(${at.x}px,${at.y}px)`;
    document.body.append(pointer);
    follow();
  }

  /** Takes the pointer away, and what it had opened or held. */
  function rest() {
    over = typing = () => null;
    marked.forEach(e => e.classList.remove('copy-over'));
    inField?.classList.remove('copy-focus');
    marked = [];
    pointed = inField = null;
    pointer?.remove();
    pointer = null;
    document.querySelectorAll('.copy-list, .copy-ghost, .copy-key').forEach(e => e.remove());
  }

  /** Where a person would press it: in the middle, of a wide thing nearer its beginning. */
  function spot(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + Math.min(r.width / 2, 90), y: r.top + Math.min(r.height / 2, 60) };
  }

  /** Brings it into view, gently, and waits until it stands still. */
  async function intoView(find) {
    let el = await wait(find);
    const inside = e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; };
    el.scrollIntoView({ block: inside(el) ? 'nearest' : 'center', inline: 'nearest', behavior: quick() ? 'auto' : 'smooth' });
    if (quick()) return el;
    let last = '';
    for (let i = 0; i < 25; i++) {
      await pace(60);
      el = await wait(find);
      const now = JSON.stringify(spot(el));
      if (now === last) break;
      last = now;
    }
    return el;
  }

  /** The way a hand goes: a slight curve, quick in the middle. */
  async function glide(to, slower = 1, along = null) {
    const from = at;
    const far = Math.hypot(to.x - from.x, to.y - from.y);
    at = to;
    if (!pointer || far < 2) return;
    const bend = Math.min(far * .12, 60) * (to.x > from.x ? -1 : 1);
    const middle = { x: (from.x + to.x) / 2 - (to.y - from.y) / far * bend, y: (from.y + to.y) / 2 + (to.x - from.x) / far * bend };
    const frames = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12, u = 1 - t;
      return { transform: `translate(${u * u * from.x + 2 * u * t * middle.x + t * t * to.x}px,${u * u * from.y + 2 * u * t * middle.y + t * t * to.y}px)` };
    });
    const options = { duration: (T.reach + T.further * Math.log2(far / 40 + 1)) * slower, easing: 'cubic-bezier(.45,.05,.25,1)' };
    pointer.style.transform = frames[12].transform;
    along?.animate(frames, options); // what it carries: paused and sped up below like the pointer itself
    const carried = along?.getAnimations().at(-1);
    if (carried) { carried.playbackRate = rate; running.add(carried); along.style.transform = frames[12].transform; }
    try { await animate(pointer, frames, options); } finally { if (carried) running.delete(carried); }
  }

  /** Points at it: the app reacts as to your mouse. */
  async function point(find) {
    const el = await intoView(find);
    if (quick()) { mouse('pointerover', el); return el; }
    show();
    await glide(spot(el));
    over = typeof find === 'function' || typeof find === 'string' ? find : () => (find.isConnected ? find : null);
    await pace(T.aim);
    // It may have moved: a card grows when you point at it, a window was still opening.
    const now = spot(await wait(find));
    if (Math.hypot(now.x - at.x, now.y - at.y) > 6) await glide(now);
    return wait(find);
  }

  /** Points at it and presses. right: with the right button. ours: it is drawn by the pointer, and the app must not notice. */
  async function press(find, { right = false, ours = false } = {}) {
    let el = await point(find);
    if (!quick()) {
      await animate(pointer.firstChild, [{ scale: 1 }, { scale: .8 }, { scale: 1 }], { duration: T.press });
      el = await wait(find);
    }
    const ring = quick() ? null : Object.assign(document.createElement('div'), { className: 'copy-press' });
    if (ring) {
      ring.style.cssText = `left:${at.x}px;top:${at.y}px`;
      document.body.append(ring);
      ring.animate([{ scale: .3, opacity: .9 }, { scale: 1.5, opacity: 0 }], { duration: 480, easing: 'ease-out' }).finished.then(() => ring.remove(), () => ring.remove());
    }
    if (ours) { await pace(T.after); return; }
    if (right) { mouse('contextmenu', el, { button: 2 }); await pace(T.after); return; }
    if (!el.contains(look(typing))) leaveField();
    const focused = document.activeElement; // the app may have given a field the real keyboard, and does not redraw the page meanwhile
    if (focused && focused !== document.body && !el.contains(focused)) focused.blur();
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) if (el.isConnected) mouse(type, el);
    if (el.matches('input:not([type="checkbox"]):not([type="radio"]), textarea, select')) enterField(find);
    if (el.isConnected) el.click();
    await pace(T.after);
  }

  /* ── Fields ── */
  function leaveField() {
    const field = look(typing);
    typing = () => null;
    if (!field) return;
    field.dispatchEvent(new FocusEvent('blur'));
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  }

  function enterField(find) {
    typing = typeof find === 'function' ? find : () => look(find);
    const field = look(typing);
    field.dispatchEvent(new FocusEvent('focus'));
    field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  }

  function put(field, value) {
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Goes to the field and types. What stands in it is replaced, or kept with add. */
  async function type(find, text, { add = false } = {}) {
    if (look(typing) !== look(find)) await press(find);
    const before = add ? (await wait(find)).value : '';
    if (quick()) { put(await wait(find), before + text); return; }
    if (!text) { await keys('Delete'); put(await wait(find), ''); return; }
    pointer.classList.add('writing'); // out of the way of the text
    let nth = 0;
    for (const letter of text) {
      nth++;
      // Uneven, as fingers are, but the same each time.
      await pace((T.letter + (letter === ' ' ? T.space : /[.,?!]/.test(letter) ? T.stop : 0)) * (.75 + (nth * 7919 % 50) / 100));
      put(await wait(find), before + text.slice(0, nth));
    }
    await pace(T.look / 2);
    pointer?.classList.remove('writing');
  }

  /** What was typed or chosen last counts when you leave the field. */
  function done() {
    const field = look(typing);
    if (field) field.dispatchEvent(new Event('change', { bubbles: true }));
    leaveField();
  }

  /* ── Lists and calendars ──
     A script cannot open the browser's own, so they are drawn here as it would show them. */
  function drop(field, html, cls = '') {
    const list = Object.assign(document.createElement('div'), { className: `copy-list ${cls}`, innerHTML: html });
    document.body.append(list);
    const r = field.getBoundingClientRect();
    if (!cls) list.style.minWidth = `${r.width}px`;
    const below = r.bottom + 4 + list.offsetHeight <= innerHeight - 8;
    list.style.left = `${Math.max(8, Math.min(r.left, innerWidth - list.offsetWidth - 8))}px`;
    list.style.top = `${Math.max(8, below ? r.bottom + 4 : r.top - 4 - list.offsetHeight)}px`;
    return list;
  }

  async function pick(list, item) {
    await pace(T.look / 2);
    await press(() => (list.isConnected ? list.querySelector(item) : null), { ours: true });
    list.remove();
  }

  /** Opens a list and chooses the option with this value. */
  async function choose(find, value) {
    await press(find);
    let field = await wait(find);
    if (!quick()) {
      const options = [...field.options];
      await pick(drop(field, options.map(o => `<div class="${o.value === field.value ? 'on' : ''}">${Utils.esc(o.textContent)}</div>`).join('')), `:nth-child(${options.findIndex(o => o.value === value) + 1})`);
      field = await wait(find);
    }
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    done();
    await pace(T.after);
  }

  /** The hours around this one, to pick it from. */
  async function clock(find, value) {
    const hours = [-2, -1, 0, 1, 2].map(n => `${String(Number(value.slice(0, 2)) + n).padStart(2, '0')}:00`);
    await pick(drop(await wait(find), hours.map(t => `<div data-time="${t}">${t}</div>`).join('')), `[data-time="${value}"]`);
  }

  async function time(find, value) {
    await press(find);
    if (!quick()) await clock(find, value);
    put(await wait(find), value);
    done();
    await pace(T.after);
  }

  /** Presses a button that asks for a file and gives it one. The window for files is the system's, so it is drawn here too. */
  async function file(button, field, name, make) {
    const stop = e => { if (e.target === look(field)) e.preventDefault(); }; // the real one stays closed
    document.addEventListener('click', stop, true);
    try { await press(button); } finally { document.removeEventListener('click', stop, true); }
    if (!quick()) await pick(drop(await wait(button), `<strong>Pictures</strong><div>🖼 ${Utils.esc(name)}</div>`), 'div');
    const files = new DataTransfer();
    files.items.add(await make());
    const input = look(field);
    input.files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await pace(T.after);
  }

  /** Picks a day, and with value "2027-01-15T09:00" a time too. */
  async function date(find, value) {
    await press(find);
    const [day, time] = value.split('T');
    if (!quick()) {
      const first = Utils.parseDay(`${day.slice(0, 8)}01`);
      const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      const cells = [...Array((first.getDay() + 6) % 7).fill('<i></i>'), ...Array.from({ length: days }, (_, i) => `<div data-day="${i + 1}">${i + 1}</div>`)];
      await pick(drop(await wait(find), `<strong>${first.toLocaleDateString('en', { month: 'long', year: 'numeric' })}</strong>${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => `<b>${d}</b>`).join('')}${cells.join('')}`, 'copy-days'), `[data-day="${Number(day.slice(8))}"]`);
      if (time) await clock(find, time);
    }
    put(await wait(find), value);
    done();
    await pace(T.after);
  }

  /* ── Keys ── */
  /** Presses keys, and shows which. The last one is the key itself, those before it are held. */
  const keys = (...names) => tap(names.slice(0, -1), [names.at(-1)]);
  /** Two keys, one right after the other. */
  const chord = (first, second) => tap([], [first, second]);

  async function tap(held, pressed) {
    const target = look(typing) || (document.activeElement?.closest?.('.copy-list') ? document.body : document.activeElement) || document.body;
    let cap = null;
    if (!quick()) {
      const caps = names => names.map(n => `<kbd>${{ ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc' }[n] || Utils.esc(n.length === 1 ? n.toUpperCase() : n)}</kbd>`);
      cap = Object.assign(document.createElement('div'), { className: 'copy-key', innerHTML: [...caps(held), caps(pressed).join(' ')].join(' + ') });
      document.body.append(cap);
      await pace(T.key / 2);
    }
    for (const key of pressed) {
      const options = { key, bubbles: true, cancelable: true, ctrlKey: held.includes('Ctrl'), shiftKey: held.includes('Shift') };
      const free = target.dispatchEvent(new KeyboardEvent('keydown', options));
      if (free && key === 'Enter' && target.form && target.matches('input')) target.form.requestSubmit(); // as the browser does
      target.dispatchEvent(new KeyboardEvent('keyup', options));
    }
    try { await pace(T.key); } finally { cap?.remove(); }
  }

  /** Goes to a card with Tab: from then on the keys are for it, and for the card they lead to. */
  async function take(find) {
    await intoView(find);
    if (!quick()) show();
    leaveField();
    await keys('Tab');
    (await wait(find)).focus({ preventScroll: true });
    typing = () => document.activeElement?.closest('.task-card') || null;
    await pace(T.look / 2);
  }

  /* ── Dragging ── */
  /** Takes it and lets it go on the other one. */
  async function drag(what, where) {
    const el = await point(what);
    const data = new DataTransfer();
    const event = (type, on) => on.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: at?.x || 0, clientY: at?.y || 0 }));
    let ghost = null;
    if (!quick()) {
      await pace(T.aim);
      const r = el.getBoundingClientRect();
      ghost = Object.assign(document.createElement('div'), { className: 'copy-ghost' });
      const card = el.cloneNode(true);
      card.classList.remove('copy-over');
      card.style.cssText = `width:${r.width}px;left:${r.left - at.x}px;top:${r.top - at.y}px`;
      ghost.append(card);
      ghost.style.transform = `translate(${at.x}px,${at.y}px)`;
      document.body.append(ghost);
    }
    over = () => null;
    event('dragstart', el);
    await intoView(where); // the page scrolls along while you hold something
    try {
      if (ghost) await glide(spot(await wait(where)), T.drag, ghost);
      const target = await wait(where);
      event('dragover', target);
      await pace(T.look / 2);
      event('drop', target);
    } finally {
      ghost?.remove();
      event('dragend', el);
    }
    await Sandbox.during(real(120)); // so long the board takes no click after a drag
    await pace(T.look);
  }

  return {
    point, press, type, choose, date, time, file, keys, chord, take, drag, done, pace, wait, rest, teach, setRate, look,
    see: (n = 1) => pace(T.look * n),
    /** Runs fn without showing it. */
    async hidden(fn) {
      skipping++;
      try { await fn(); } finally { skipping--; }
    }
  };
})() : null;
