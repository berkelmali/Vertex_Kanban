/*
 * The board in a real browser engine: hover spotlight and drag and drop.
 * Serves the app with the production headers (tests/serve.mjs), opens it in a headless
 * Chrome, Edge or Chromium with a fresh profile, and signs in to the on-device demo
 * company. Pointer and drag input go through DevTools to that hidden window only: the
 * real mouse and keyboard are not used.
 *   node tests/app/browser.test.mjs
 * Another browser: VERTEX_BROWSER=<path to chrome / msedge / chromium>
 */
import { USES } from './tour-inventory.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { group, test, ok, eq, summary } from './harness.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BROWSERS = [
  process.env.VERTEX_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'
].filter(Boolean);
const BROWSER = BROWSERS.find(p => existsSync(p));
if (!BROWSER) {
  console.log('No Chrome, Edge or Chromium found. Set VERTEX_BROWSER to one.');
  process.exit(1);
}

const freePort = () => new Promise(done => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); }); });

/* ── App server and browser ── */
const port = await freePort();
const server = spawn(process.execPath, [ROOT + 'tests/serve.mjs', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((done, fail) => {
  server.stdout.on('data', d => { if (String(d).includes('Vertex on')) done(); });
  server.on('exit', code => fail(new Error(`tests/serve.mjs exited (${code})`)));
});
const profile = mkdtempSync(join(tmpdir(), 'vertex-browser-test-'));
const browser = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--no-default-browser-check', '--disable-extensions', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
const browserExit = new Promise(done => browser.on('exit', done));

async function finish(code) {
  browser.kill();
  server.kill();
  await Promise.race([browserExit, sleep(5000)]);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* the OS cleans temp */ }
  process.exit(code);
}

/* ── DevTools connection ── */
let send, evaluate;
const contexts = new Map(); // frame → where its scripts run
const events = [];
try {
  let devtools;
  for (let i = 0; i < 150 && !devtools; i++) {
    try { devtools = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim(); } catch { await sleep(100); }
  }
  ok(devtools, 'the browser did not open its DevTools port');
  const page = (await (await fetch(`http://127.0.0.1:${devtools}/json/list`)).json()).find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = () => fail(new Error('DevTools connection failed')); });
  let n = 0;
  const waiting = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); return; }
    if (m.method === 'Runtime.executionContextCreated' && m.params.context.auxData?.isDefault) contexts.set(m.params.context.auxData.frameId, m.params.context.id);
    events.push(m);
  };
  send = (method, params = {}) => new Promise((done, fail) => {
    const i = ++n;
    waiting.set(i, m => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : done(m.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  evaluate = async (expression, contextId) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
} catch (e) {
  console.log(`Could not drive ${BROWSER}: ${e.message}`);
  await finish(1);
}

async function until(expression, label, timeout = 20000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { if (await evaluate(expression)) return; } catch (e) { last = e.message; }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${label}${last ? ` (${last})` : ''}`);
}

/** Lets style changes land, then ends running transitions so their end state can be read. */
const settle = () => evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
  document.getAnimations().forEach(a => { try { a.finish(); } catch { /* endless */ } });
  requestAnimationFrame(() => done(true));
})))`);

/* ── Pointer input (DevTools events into the hidden page) ── */
const mouse = (type, { x, y }, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...extra });
const point = async at => { await mouse('mouseMoved', at); await settle(); };
async function click(at) {
  await mouse('mouseMoved', at);
  await mouse('mousePressed', at, { button: 'left', buttons: 1, clickCount: 1 });
  await mouse('mouseReleased', at, { button: 'left', buttons: 0, clickCount: 1 });
  await settle();
}
/** A real HTML5 drag: the browser starts it, DevTools carries it to `to` (or cancels it). */
async function drag(from, to, { cancel = false } = {}) {
  events.length = 0;
  await send('Input.setInterceptDrags', { enabled: true });
  try {
    await mouse('mouseMoved', from);
    await mouse('mousePressed', from, { button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 5; i++) await mouse('mouseMoved', { x: from.x + i * 12, y: from.y + i * 6 }, { button: 'left', buttons: 1 });
    let started;
    for (let i = 0; i < 60 && !started; i++) { started = events.find(e => e.method === 'Input.dragIntercepted'); if (!started) await sleep(50); }
    ok(started, 'the browser did not start a drag from the card');
    const data = started.params.data;
    if (cancel) {
      await send('Input.dispatchDragEvent', { type: 'dragCancel', ...to, data });
    } else {
      for (const type of ['dragEnter', 'dragOver', 'drop']) await send('Input.dispatchDragEvent', { type, ...to, data });
    }
    await mouse('mouseReleased', to, { button: 'left', buttons: 0, clickCount: 1 });
  } finally {
    await send('Input.setInterceptDrags', { enabled: false });
  }
  await sleep(250); // the board ignores clicks for 100 ms after a drag
  await settle();
}

/* ── The page ── */
const card = title => `#board .task-card[data-title-test="${title}"]`;
async function centre(selector) {
  const at = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(24, r.height / 2)) };
  })()`);
  ok(at, `${selector} is not on the page`);
  return at;
}
const column = status => `#board .column[data-status="${status}"] .column-body`;
const NOWHERE = { x: 20, y: 980 }; // the sidebar's foot: no card there

/** Every card's look: scale and vertical shift (from its transform), opacity, blur. */
async function looks() {
  return JSON.parse(await evaluate(`JSON.stringify(Object.fromEntries([...document.querySelectorAll('#board .task-card')].map(c => {
    const s = getComputedStyle(c);
    const m = s.transform.match(/matrix\\(([^)]+)\\)/);
    const v = m ? m[1].split(',').map(Number) : [1, 0, 0, 1, 0, 0];
    return [c.dataset.titleTest, { scale: v[0], y: v[5], opacity: Number(s.opacity), blur: s.filter.includes('blur') }];
  })))`));
}
const lifted = c => c.scale > 1 && c.y < 0 && c.opacity === 1 && !c.blur;
const receded = c => c.opacity < 1 && c.blur && c.scale < 1;
const plain = c => c.scale === 1 && c.y === 0 && c.opacity === 1 && !c.blur;
const show = c => JSON.stringify(c);

const boardState = () => evaluate(`JSON.stringify({ dragging: document.getElementById('board').classList.contains('is-dragging'), detailOpen: document.getElementById('taskDetailModal').classList.contains('active') })`).then(JSON.parse);

/** Closes the details window and waits out its fade (until then it still covers the board). */
async function closeDetails() {
  await evaluate(`ModalController.closeDetailModal()`);
  await settle();
}

/** The app has started: every script has run and it shows the sign-in page or the workspace. (The boot overlay alone says nothing: it is not up yet while scripts load.) */
const ready = `!document.getElementById('bootOverlay').classList.contains('active') && (document.getElementById('authView').classList.contains('active') || document.getElementById('appView').classList.contains('active'))`;

let boards = 0;
/** A new personal board: To Do holds Alpha, Beta and Gamma, In Progress holds Delta. */
async function freshBoard(density = 'comfort') {
  await closeDetails();
  const ids = await evaluate(`(() => {
    BoardRenderer.setDensity(${JSON.stringify(density)});
    const me = AuthManager.getCurrentUser().userId;
    const project = ProjectManager.create({ name: 'Spotlight check ${++boards}' }).project;
    const ids = {};
    for (const [title, status] of [['Alpha', 'todo'], ['Beta', 'todo'], ['Gamma', 'todo'], ['Delta', 'inprogress']]) {
      const r = TaskManager.create({ projectId: project.id, title, status, priority: 'medium', assigneeIds: [me],
        description: 'A description long enough to need a second line on the card.' });
      if (!r.ok) throw new Error(r.msg);
      ids[title] = r.task.id;
    }
    Router.go('board', project.id);
    return ids;
  })()`);
  await until(`Object.entries(${JSON.stringify(ids)}).every(([title, id]) => {
    const c = document.querySelector('#board .task-card[data-task-id="' + id + '"]');
    if (c) c.dataset.titleTest = title;
    return !!c;
  })`, 'the new board');
  await point(NOWHERE);
  return ids;
}
/** Re-labels the cards after the board redraws (a drop replaces them). */
const relabel = ids => evaluate(`Object.entries(${JSON.stringify(ids)}).forEach(([title, id]) => {
  const c = document.querySelector('#board .task-card[data-task-id="' + id + '"]');
  if (c) c.dataset.titleTest = title;
})`);

try {
  await send('Page.enable');
  await send('Runtime.enable');
  // Local mode, so the test never talks to Firebase.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { sessionStorage.setItem('vertex_mode', 'local'); } catch (e) {}" });
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  await until(ready, 'the app to start', 30000);
  ok(await evaluate(`matchMedia('(hover: hover) and (pointer: fine)').matches`), `${BROWSER} does not report a mouse (hover: hover, pointer: fine)`);
  await evaluate(`document.getElementById('demoBtn').click()`);
  await until(`Backend.active === 'local' && !!AuthManager.getCurrentUser() && document.getElementById('appView').classList.contains('active')`, 'the demo sign-in', 30000);
} catch (e) {
  console.log(`The app did not start in ${BROWSER}: ${e.message}`);
  await finish(1);
}

/* ═════════ U1. Spotlight ═════════ */
group('U1. Board spotlight');

await test('UI-1 pointing at a card lifts it, its column-mates recede, other columns stay as they are', async () => {
  await freshBoard();
  await point(await centre(card('Alpha')));
  const s = await looks();
  ok(lifted(s.Alpha), `Alpha is not lifted: ${show(s.Alpha)}`);
  ok(receded(s.Beta) && receded(s.Gamma), `Beta / Gamma do not recede: ${show(s.Beta)} ${show(s.Gamma)}`);
  ok(plain(s.Delta), `Delta in another column changed: ${show(s.Delta)}`);
  await point(NOWHERE);
  const after = await looks();
  ok(Object.values(after).every(plain), `cards stay changed after the pointer leaves: ${JSON.stringify(after)}`);
});

await test('UI-2 Stacked: pointing at a folded card lifts it and its column-mates recede', async () => {
  await freshBoard('compact');
  ok(await evaluate(`document.getElementById('board').classList.contains('density-compact')`), 'the board is not stacked');
  await point(await centre(card('Beta')));
  const s = await looks();
  ok(lifted(s.Beta), `Beta is not lifted: ${show(s.Beta)}`);
  ok(receded(s.Alpha) && receded(s.Gamma), `Alpha / Gamma do not recede: ${show(s.Alpha)} ${show(s.Gamma)}`);
});

/* ═════════ U2. Drag and drop ═════════ */
group('U2. After a drag');

await test('UI-3 a card dropped on another column moves, and the board leaves drag mode', async () => {
  const ids = await freshBoard();
  await drag(await centre(card('Beta')), await centre(column('inprogress')));
  eq(await evaluate(`TaskManager.getById(${JSON.stringify(ids.Beta)}).status`), 'inprogress', 'Beta did not move');
  eq((await boardState()).dragging, false, 'the board is still in drag mode after the drop');
});

await test('UI-4 after a drop, pointing at a card brings the spotlight back', async () => {
  const ids = await freshBoard();
  await drag(await centre(card('Beta')), await centre(column('inprogress')));
  await relabel(ids);
  await point(await centre(card('Alpha')));
  const s = await looks();
  ok(lifted(s.Alpha), `Alpha is not lifted after the drop: ${show(s.Alpha)}`);
  ok(receded(s.Gamma), `Gamma does not recede after the drop: ${show(s.Gamma)}`);
});

await test('UI-5 after a drop, clicking a card opens its details (as it does before any drag)', async () => {
  const ids = await freshBoard();
  await click(await centre(card('Gamma')));
  ok((await boardState()).detailOpen, 'clicking a card does not open its details (a drag in an earlier test may have left the board stuck)');
  await closeDetails();
  await drag(await centre(card('Beta')), await centre(column('inprogress')));
  await relabel(ids);
  await click(await centre(card('Alpha')));
  ok((await boardState()).detailOpen, 'clicking a card after a drop does not open its details');
  await closeDetails();
});

await test('UI-6 Stacked: after a drop, pointing at a folded card still opens it', async () => {
  const ids = await freshBoard('compact');
  await drag(await centre(card('Beta')), await centre(column('inprogress')));
  await relabel(ids);
  await point(await centre(card('Alpha')));
  const s = await looks();
  ok(lifted(s.Alpha) && receded(s.Gamma), `no spotlight in the stacked board after a drop: ${JSON.stringify(s)}`);
});

await test('UI-7 a drag that is let go nowhere moves nothing and leaves drag mode', async () => {
  const ids = await freshBoard();
  await drag(await centre(card('Beta')), NOWHERE, { cancel: true });
  eq(await evaluate(`TaskManager.getById(${JSON.stringify(ids.Beta)}).status`), 'todo', 'a cancelled drag moved the card');
  eq((await boardState()).dragging, false, 'the board is still in drag mode after a cancelled drag');
  await point(await centre(card('Alpha')));
  ok(lifted((await looks()).Alpha), 'no spotlight after a cancelled drag');
});

/* ═════════ U3. Today: close the day ═════════ */
group('U3. Today: close the day');

/** Today holds two open blocks, one ticked block and one open Top 3 focus; tomorrow is empty. Opens Today. */
async function freshDay() {
  await closeDetails();
  const days = await evaluate(`(() => {
    const me = AuthManager.getCurrentUser().userId;
    const today = Utils.dayStr();
    const tomorrow = Utils.addDays(today, 1);
    const plan = (date, top, blocks) => DataStore.put('plans', { id: me + '_' + date, userId: me, date, top, blocks, todos: [], notes: '' });
    plan(today, [{ text: 'Ship the release', taskId: null, done: false }, null, null], [
      { id: 'ui-b1', hour: 9, title: 'Write report', taskId: null, done: false },
      { id: 'ui-b2', hour: 10, title: 'Standup', taskId: null, done: true },
      { id: 'ui-b3', hour: 14, title: 'Call bank', taskId: null, done: false }]);
    plan(tomorrow, [null, null, null], []);
    document.getElementById('toastContainer').innerHTML = '';
    Router.go('today', today);
    return { today, tomorrow };
  })()`);
  await until(`document.querySelectorAll('#viewToday .plan-block').length === 3`, 'today\'s plan on the page');
  return days;
}
const CLOSE_DAY = '#viewToday [data-plan-action="close-day"]';
const blockIds = date => evaluate(`PersonalPlanner.getPlan(${JSON.stringify(date)}).blocks.map(b => b.id).sort().join(',')`);
const firstFocus = date => evaluate(`PersonalPlanner.getPlan(${JSON.stringify(date)}).top[0]?.text || null`);
const onPage = selector => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);

await test('UI-9 Close the day moves the unticked blocks and the open focus to tomorrow; the toast\'s Undo brings them back', async () => {
  const { today, tomorrow } = await freshDay();
  await click(await centre(CLOSE_DAY));
  await until(`document.querySelectorAll('#viewToday .plan-block').length === 1`, 'the page to show only the ticked block');
  eq(await blockIds(today), 'ui-b2', 'the ticked block should stay today');
  eq(await blockIds(tomorrow), 'ui-b1,ui-b3', 'the open blocks did not reach tomorrow');
  eq([await firstFocus(today), await firstFocus(tomorrow)], [null, 'Ship the release'], 'the open focus did not move');
  ok(!(await onPage(CLOSE_DAY)), 'the button is still there with nothing left to move');
  ok(/tomorrow/.test(await evaluate(`document.getElementById('toastContainer').textContent`)), 'no toast says what moved');

  await click(await centre('#toastContainer .toast-action'));
  await until(`document.querySelectorAll('#viewToday .plan-block').length === 3`, 'Undo to show the blocks today again');
  eq(await blockIds(today), 'ui-b1,ui-b2,ui-b3', 'Undo did not bring the blocks back');
  eq(await blockIds(tomorrow), '', 'Undo left blocks tomorrow');
  eq([await firstFocus(today), await firstFocus(tomorrow)], ['Ship the release', null], 'Undo did not bring the focus back');
  ok(await onPage(CLOSE_DAY), 'the button did not come back with the unfinished work');
});

await test('UI-10 the button is only on today\'s page, and only while something is unfinished', async () => {
  const { today, tomorrow } = await freshDay();
  ok(await onPage(CLOSE_DAY), 'no button on today with unfinished work');
  await evaluate(`Router.go('today', ${JSON.stringify(tomorrow)})`);
  await until(`!document.querySelector('#viewToday h2').textContent.startsWith('Today')`, 'tomorrow\'s page');
  ok(!(await onPage(CLOSE_DAY)), 'the button shows on another day');
  await evaluate(`(() => {
    const plan = PersonalPlanner.getPlan(${JSON.stringify(today)});
    DataStore.put('plans', { ...plan, top: [null, null, null], blocks: plan.blocks.map(b => ({ ...b, done: true })) });
    Router.go('today', ${JSON.stringify(today)});
  })()`);
  await until(`document.querySelector('#viewToday h2').textContent.startsWith('Today') && document.querySelectorAll('#viewToday .plan-block.done').length === 3`, 'today with every block ticked');
  ok(!(await onPage(CLOSE_DAY)), 'the button shows with everything ticked');
});

/* ═════════ U5. Quiet hours ═════════ */
group('U5. Quiet hours');
/** Brings a control into the middle of the window, as scrolling would, before pointer input. */
const scrollTo = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`).then(settle);

await test('UI-11 focus for an hour, set on the account page, holds back others\' notifications; ending it shows them again', async () => {
  await closeDetails();
  await evaluate(`(() => { document.getElementById('toastContainer').innerHTML = ''; Router.go('account'); })()`);
  await until(`!!document.querySelector('#viewAccount [data-acc="focus-hour"]')`, 'the Quiet hours card');
  await scrollTo('#viewAccount [data-acc="focus-hour"]');
  await click(await centre('#viewAccount [data-acc="focus-hour"]'));
  await until(`QuietHours.isQuiet()`, 'focus to start');
  await until(`!!document.querySelector('#viewAccount [data-acc="focus-end"]')`, 'the End focus button');
  await evaluate(`(() => {
    document.getElementById('toastContainer').innerHTML = '';
    const me = AuthManager.getCurrentUser().userId;
    DataStore.insert('notifications', { recipientId: me, actorId: 'other-1', actorName: 'Omar Other', type: 'comment', text: 'Held while focusing', taskTitle: 'Website', detail: '', taskId: '', projectId: '', orgId: '', link: '', read: false, createdAt: new Date().toISOString() });
    NotificationManager.onStoreChange(new Set(['notifications']), 'external');
  })()`);
  eq(await evaluate(`document.querySelectorAll('#toastContainer .toast').length`), 0, 'a notification from someone else was shown during focus');
  eq(await evaluate(`QuietHours.get().focusUntil !== null`), true, 'the focus was not saved');

  await scrollTo('#viewAccount [data-acc="focus-end"]');
  await click(await centre('#viewAccount [data-acc="focus-end"]'));
  await until(`!QuietHours.isQuiet()`, 'focus to end');
  await evaluate(`(() => {
    const me = AuthManager.getCurrentUser().userId;
    DataStore.insert('notifications', { recipientId: me, actorId: 'other-1', actorName: 'Omar Other', type: 'comment', text: 'Shown after focus', taskTitle: 'Website', detail: '', taskId: '', projectId: '', orgId: '', link: '', read: false, createdAt: new Date().toISOString() });
    NotificationManager.onStoreChange(new Set(['notifications']), 'external');
  })()`);
  await until(`document.querySelectorAll('#toastContainer .toast').length === 1`, 'the notification to show');
  ok(/Shown after focus/.test(await evaluate(`document.getElementById('toastContainer').textContent`)), 'the wrong notification was shown');
});

/* ═════════ U8. Undo, comments and tasks without a date ═════════ */
group('U8. Undo, comments and tasks without a date');
const toasts = () => evaluate(`[...document.querySelectorAll('#toastContainer .toast:not(.removing) .toast-msg')].map(t => t.textContent)`);
const press = (key, code, vk, modifiers = 0) => ['keyDown', 'keyUp'].reduce((p, type) => p.then(() => send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, modifiers })), Promise.resolve());
const noToasts = () => evaluate(`document.getElementById('toastContainer').innerHTML = ''`);

await test('UI-24 delete from the card menu, then Ctrl+Z brings the card back; without it the delete becomes final with the toast', async () => {
  const ids = await freshBoard();
  await noToasts();
  const remove = async () => {
    await evaluate(`document.querySelector('#board .task-card[data-task-id="${ids.Alpha}"] [data-card-action="menu"]').click()`);
    await evaluate(`document.querySelector('.context-menu [data-menu="delete"]').click()`);
    ok(/You can undo it/.test(await evaluate(`document.getElementById('confirmMsg').textContent`)), 'the question still says it cannot be undone');
    await evaluate(`document.getElementById('confirmOk').click()`);
    await until(`!document.querySelector('#board .task-card[data-task-id="${ids.Alpha}"]')`, 'the card to go');
  };
  await remove();
  eq(await toasts(), ['Task "Alpha" deleted']);
  await evaluate('document.activeElement.blur()');
  await press('z', 'KeyZ', 90, 2);
  await until(`!!document.querySelector('#board .task-card[data-task-id="${ids.Alpha}"]')`, 'the card to come back');
  await remove();
  ok(await evaluate(`!!DataStore.get('tasks', '${ids.Alpha}')`), 'deleted for good while Undo was on screen');
  // Newer toasts push it off the screen: the chance to undo is over.
  await evaluate(`[1, 2, 3, 4].forEach(n => NotificationManager.showToast('info', 'Note ' + n))`);
  await until(`!DataStore.get('tasks', '${ids.Alpha}')`, 'the delete to become final');
});

await test('UI-25 a move on a personal board offers Undo', async () => {
  const ids = await freshBoard();
  await noToasts();
  await evaluate(`TaskManager.moveTask('${ids.Beta}', 'done')`);
  await evaluate(`document.querySelector('#toastContainer .toast-action').click()`);
  await until(`!!document.querySelector('#board .column[data-status="todo"] .task-card[data-task-id="${ids.Beta}"]')`, 'Beta to be back in To Do');
});

await test('UI-26 comment box: counts down, refuses too much, and keeps the text until the comment is stored', async () => {
  const ids = await freshBoard();
  await evaluate(`ModalController.openDetailModal('${ids.Alpha}')`);
  await settle();
  const fill = text => evaluate(`(() => { const i = document.getElementById('commentInput'); i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const box = () => evaluate(`(() => { const g = id => document.getElementById(id); return { text: g('commentInput').value, count: g('commentCount').textContent, note: g('commentNote').textContent, off: g('commentPost').disabled, locked: g('commentInput').readOnly }; })()`);
  eq((await box()).count, '2000 left');
  await fill('x'.repeat(2003));
  eq([(await box()).count, (await box()).off], ['3 over the limit', true]);
  await fill('Call them on Monday');
  eq([(await box()).count, (await box()).off], ['1981 left', false]);
  // Someone else's change redraws the details, and the window is closed and opened again.
  await evaluate(`document.activeElement.blur(); TaskManager.update('${ids.Alpha}', { priority: 'high' }); ModalController.refreshDetail(); ModalController.closeDetailModal(); ModalController.openDetailModal('${ids.Alpha}')`);
  eq((await box()).text, 'Call them on Monday', 'a redraw lost the text');
  // The server has not answered yet, then refuses, then accepts.
  await evaluate(`(() => { window.realSaved = DataStore.saved; DataStore.saved = () => new Promise(done => { window.answer = done; }); document.getElementById('commentPost').click(); })()`);
  eq(await box(), { text: 'Call them on Monday', count: '1981 left', note: '', off: true, locked: true });
  await evaluate('answer(false)');
  await until(`/still here/.test(document.getElementById('commentNote').textContent)`, 'the refusal');
  eq([(await box()).text, (await box()).off, await evaluate(`TaskManager.getComments('${ids.Alpha}').length`)], ['Call them on Monday', false, 0]);
  await evaluate(`document.getElementById('commentPost').click()`);
  await evaluate('answer(true)');
  await until(`document.getElementById('commentInput').value === ''`, 'the box to clear');
  await evaluate('DataStore.saved = window.realSaved');
  eq(await evaluate(`[...document.querySelectorAll('#detailBody .activity-text')].map(t => t.textContent)`), ['Call them on Monday']);
  await closeDetails();
});

await test('UI-27 a task without a date can be edited without inventing one; a new task still asks for it', async () => {
  const ids = await freshBoard();
  const save = () => evaluate(`document.getElementById('taskModalSave').click()`);
  const isOpen = () => evaluate(`document.getElementById('taskModal').classList.contains('active')`);
  await evaluate(`ModalController.openTaskModal(null, '${ids.Alpha}'); document.getElementById('taskTitle').value = 'Alpha, renamed'`);
  ok(!(await evaluate(`document.getElementById('taskDueStar').checkVisibility() || document.getElementById('taskDue').required`)), 'the date is still marked as required');
  await save();
  eq([await isOpen(), await evaluate(`[TaskManager.getById('${ids.Alpha}').title, TaskManager.getById('${ids.Alpha}').dueDate]`)], [false, ['Alpha, renamed', '']]);
  await evaluate(`ModalController.openTaskModal('todo'); document.getElementById('taskTitle').value = 'New one'`);
  await save();
  eq([await isOpen(), await evaluate(`document.getElementById('dueDateError').classList.contains('show')`)], [true, true]);
  await evaluate('ModalController.closeTaskModal()');
  await settle();
});

await test('UI-29 the task form asks before it throws away what you typed; untouched, it just closes', async () => {
  const ids = await freshBoard();
  const state = () => evaluate(`[document.getElementById('taskModal').classList.contains('active'), document.getElementById('confirmOverlay').classList.contains('active')]`);
  const press = async key => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: key === 'Escape' ? 27 : 13 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key }); await settle(); };
  const open = async (arg = `'todo'`) => { await evaluate(`ModalController.openTaskModal(${arg})`); await settle(); await sleep(250); };
  const type = text => evaluate(`document.getElementById('taskDesc').focus(); document.getElementById('taskDesc').value = '${text}'`);
  const click2 = id => evaluate(`document.getElementById('${id}').click()`);

  await open(); await press('Escape');
  eq(await state(), [false, false], 'an untouched new task did not close');
  await open(`null, '${ids.Alpha}'`); await press('Escape');
  eq(await state(), [false, false], 'an untouched edit did not close');

  await open(); await type('A long note');
  await press('Escape');
  eq(await state(), [true, true], 'Escape did not ask');
  await sleep(250);
  eq(await evaluate('document.activeElement.id'), 'confirmCancel', 'Enter would not keep the text');
  await press('Escape');
  eq([await state(), await evaluate(`[document.getElementById('taskDesc').value, document.activeElement.id]`)], [[true, false], ['A long note', 'taskDesc']], 'keeping lost the text or the place');
  await click({ x: 20, y: 300 }); // beside the form
  eq(await state(), [true, true], 'a click outside did not ask');
  await click2('confirmCancel'); await click2('taskModalClose');
  eq(await state(), [true, true], 'the × did not ask');
  await click2('confirmOk');
  eq(await state(), [false, false], 'Discard did not close the form');

  await open(`null, '${ids.Alpha}'`); await type('Changed'); await click2('taskModalCancel');
  eq([await state(), await evaluate(`TaskManager.getById('${ids.Alpha}').description.startsWith('A description')`)], [[false, false], true], 'Cancel should discard at once');
  await open(); eq(await evaluate(`document.getElementById('taskDesc').value`), '', 'old text came back');
  await click2('taskModalCancel'); await settle();

  // Closed again before the form took the keyboard: the next key must not land in the hidden title.
  eq(await evaluate(`(async () => {
    const seen = new Set();
    for (const ms of [60, 120, 180]) {
      ModalController.openTaskModal('todo');
      await new Promise(r => setTimeout(r, ms));
      ModalController.closeTaskModal();
      document.activeElement.blur();
      for (let i = 0; i < 25; i++) { await new Promise(r => setTimeout(r, 10)); seen.add(document.activeElement.id); }
    }
    return [...seen];
  })()`), [''], 'the closed form took the keyboard');
});

await test('UI-28 several late things make one toast that leads to Today, and other tabs do not repeat it', async () => {
  const ids = await freshBoard();
  await evaluate('QuietHours.checkSummary()'); // UI-11 may have held something back
  await noToasts();
  await evaluate(`(() => {
    const ago = m => new Date(Date.now() - m * 60000).toISOString();
    DataStore.update('tasks', '${ids.Alpha}', { createdAt: ago(3000), reminder: ago(30) });
    DataStore.update('tasks', '${ids.Beta}', { dueDate: '2020-01-01' });
    NotificationManager.startReminderChecker();
  })()`);
  await until(`!!document.querySelector('#toastContainer .toast')`, 'the summary');
  await sleep(200);
  const all = await toasts();
  ok(all.length === 1 && /1 missed reminder and \d+ overdue task/.test(all[0]), JSON.stringify(all));
  await evaluate(`NotificationManager.startReminderChecker()`);
  await sleep(200);
  eq((await toasts()).length, 1, 'shown twice');
  await evaluate(`document.querySelector('#toastContainer .toast').click()`);
  await until(`document.body.dataset.view === 'today'`, 'Today');
});

/* ═════════ U6. Theme, board tools and keyboard ═════════ */
group('U6. Theme, board tools and keyboard');
const KEYS = { Tab: 9, Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
/** A real key press in the hidden page. modifiers: 2 = Ctrl, 8 = Shift. */
async function key(name, modifiers = 0) {
  const code = KEYS[name] || name.toUpperCase().charCodeAt(0);
  const text = name === 'Enter' ? '\r' : name.length === 1 && !modifiers ? name : undefined;
  await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: name, windowsVirtualKeyCode: code, modifiers, ...(text ? { text } : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, windowsVirtualKeyCode: code, modifiers });
  await sleep(60);
  await settle();
}
const type = async text => { await send('Input.insertText', { text }); await settle(); };
const quick = status => `[data-focus-key="quick-${status}"]`;

/** Text whose contrast with what is behind it is below WCAG AA (4.5, or 3 for large text). */
const lowContrast = root => evaluate(`(() => {
  const nums = c => { const m = c.match(/[\\d.]+/g).map(Number); return [m[0], m[1], m[2], m[3] ?? 1]; };
  const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
  const lum = c => c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // Every colour that can be behind the element (a gradient gives one per stop).
  const behind = el => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      const stops = s.backgroundImage.includes('gradient') && !s.backgroundImage.includes('repeating') ? s.backgroundImage.match(/rgba?\\([^)]+\\)/g).map(nums) : null;
      if (stops) { layers.push(stops); if (stops.every(c => c[3] === 1)) break; }
      const c = nums(s.backgroundColor);
      if (c[3] > 0) layers.push([c]);
      if (c[3] === 1) break;
    }
    return layers.reverse().reduce((under, tops) => under.flatMap(u => tops.map(t => over(t, u))), [[255, 255, 255]]);
  };
  const found = new Map();
  for (const el of document.querySelectorAll(${JSON.stringify(root)} + ' *')) {
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.data.trim()).join(' ').trim();
    if (!/[\\p{L}\\p{N}]/u.test(own) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest('[aria-hidden="true"], :disabled, option')) continue;
    const s = getComputedStyle(el);
    const size = parseFloat(s.fontSize);
    const need = size >= 24 || (size >= 18.66 && s.fontWeight >= 700) ? 3 : 4.5;
    const worst = Math.min(...behind(el).map(bg => ratio(over(nums(s.color), bg), bg)));
    const name = el.tagName.toLowerCase() + '.' + [...el.classList].join('.');
    if (worst < need && !found.has(name)) found.set(name, name + ' "' + own.slice(0, 24) + '" ' + worst.toFixed(2));
  }
  return [...found.values()];
})()`);

await test('UI-12 light and dark: text on every page is readable (WCAG AA contrast)', async () => {
  await closeDetails();
  const seeded = await evaluate(`DataStore.find('projects', p => p.name === 'Mobile App v2')[0].id`);
  const bad = [];
  for (const theme of ['light', 'dark']) {
    await evaluate(`Theme.set('${theme}')`);
    eq(await evaluate('document.documentElement.dataset.theme'), theme, 'the theme was not applied');
    for (const page of ['board', 'today', 'week', 'assigned', 'review', 'dashboard', 'team', 'account']) {
      await evaluate(`Router.go('${page}'${page === 'board' ? `, '${seeded}'` : ''})`);
      await until(`document.body.dataset.view === '${page}'`, page);
      await point(NOWHERE);
      await settle();
      for (const line of await lowContrast('#appView')) bad.push(`${theme} ${page}: ${line}`);
    }
    await evaluate(`Router.go('board', '${seeded}')`);
    await until(`document.body.dataset.view === 'board'`, 'the board');
    await evaluate(`ModalController.openDetailModal(DataStore.find('tasks', t => t.projectId === '${seeded}')[0].id)`);
    await settle();
    for (const line of await lowContrast('#taskDetailModal')) bad.push(`${theme} details: ${line}`);
    await closeDetails();
    await evaluate(`ModalController.openTaskModal('todo')`);
    await settle();
    for (const line of await lowContrast('#taskModal')) bad.push(`${theme} form: ${line}`);
    await key('Escape');
    await evaluate(`ModalController.closeTaskModal()`);
    await settle();
  }
  await evaluate(`Theme.set('light')`);
  if (process.env.VERTEX_VERBOSE) console.log([...new Set(bad)].join('\n'));
  eq([...new Set(bad)], [], 'hard to read');
});

// Company ids are random, so UI-12 sees only some of the palette. Here every element the app
// coloured from it takes each of the 8 colours in turn, set the way the app sets them.
await test('UI-35 initials and names are readable on all 8 avatar colours, light and dark', async () => {
  const seeded = await evaluate(`DataStore.find('projects', p => p.name === 'Mobile App v2')[0].id`);
  const colours = await evaluate('Utils.AVATAR_COLORS');
  eq(colours.length, 8, 'the palette');
  const seen = new Set();
  const bad = [];
  const tryColours = async where => {
    const names = await evaluate(`(() => {
      const probe = document.createElement('i');
      const palette = Utils.AVATAR_COLORS.map(c => { probe.style.background = c; return probe.style.backgroundColor; });
      window.__painted = [...document.querySelectorAll('[style*="background"]')].filter(el => palette.includes(el.style.backgroundColor) && el.textContent.trim());
      return [...new Set(__painted.map(el => el.tagName.toLowerCase() + '.' + [...el.classList].join('.')))];
    })()`);
    names.forEach(n => seen.add(n));
    for (const colour of colours) {
      await evaluate(`__painted.forEach(el => { el.style.background = '${colour}'; })`);
      await settle();
      for (const line of await lowContrast('body')) if (names.some(n => line.startsWith(n + ' '))) bad.push(`${where} ${colour}: ${line}`);
    }
  };
  for (const theme of ['light', 'dark']) {
    await evaluate(`Theme.set('${theme}')`);
    await evaluate(`Router.go('account')`);
    await until(`document.body.dataset.view === 'account'`, 'the account page');
    await tryColours(`${theme} account`);
    await evaluate(`Router.go('board', '${seeded}')`);
    await until(`document.body.dataset.view === 'board'`, 'the board');
    await evaluate(`ModalController.openTaskModal('todo', DataStore.find('tasks', t => t.projectId === '${seeded}' && (t.assigneeIds || []).length)[0].id)`);
    await settle();
    await tryColours(`${theme} board and form`);
    await evaluate(`ModalController.closeTaskModal()`);
    await settle();
  }
  await evaluate(`Theme.set('light'); delete window.__painted; Router.go('board', '${seeded}')`);
  await settle();
  for (const cls of ['org-mini', 'avatar', 'task-avatar', 'assignee-tag']) ok([...seen].some(n => n.split('.').includes(cls)), `no .${cls} was checked: ${[...seen]}`);
  eq(bad, [], 'hard to read');
});

await test('UI-13 quick add: typing a line and Enter adds the card and keeps the field ready for the next', async () => {
  await freshBoard();
  await click(await centre(quick('todo')));
  await type('Call the bank tomorrow !high');
  ok(/Due .+ · High/.test(await evaluate(`document.querySelector('[data-quick-add="todo"]').nextElementSibling.textContent`)), 'the preview is missing');
  await key('Enter');
  await until(`[...document.querySelectorAll('#board .column[data-status="todo"] .task-card-title')].some(t => t.textContent.trim() === 'Call the bank')`, 'the new card');
  const t = JSON.parse(await evaluate(`JSON.stringify(DataStore.find('tasks', t => t.title === 'Call the bank').map(t => [t.priority, t.dueDate === Utils.addDays(Utils.dayStr(), 1)]))`));
  eq(t, [['high', true]], 'the task');
  await until(`document.activeElement.matches('${quick('todo').replace(/"/g, '\\"')}') && document.activeElement.value === ''`, 'the field to be ready again');
});

await test('UI-14 filter and sort: the menu orders cards, hides what does not match, says so, and clears', async () => {
  const ids = await freshBoard();
  await evaluate(`(() => { TaskManager.update('${ids.Gamma}', { priority: 'critical', dueDate: Utils.addDays(Utils.dayStr(), -1) }); })()`);
  await settle();
  const titles = () => evaluate(`[...document.querySelectorAll('#board .column[data-status="todo"] .task-card')].map(c => TaskManager.getById(c.dataset.taskId).title)`);
  const pick = (field, value) => evaluate(`(() => { const f = document.getElementById('${field}'); f.value = '${value}'; f.dispatchEvent(new Event('change', { bubbles: true })); })()`).then(settle);
  await click(await centre('#filterBtn'));
  ok(await evaluate(`document.getElementById('filterPop').checkVisibility()`), 'the menu did not open');
  await pick('filterSort', 'priority');
  eq(await titles(), ['Gamma', 'Alpha', 'Beta'], 'order by priority');
  await pick('filterDue', 'overdue');
  eq(await titles(), ['Gamma'], 'overdue only');
  ok(/Showing 1 of 4/.test(await evaluate(`document.getElementById('boardSummary').textContent`)), 'the board does not say cards are hidden');
  eq(await evaluate(`document.getElementById('filterCount').textContent`), '1');
  await key('Escape');
  ok(!(await evaluate(`document.getElementById('filterPop').checkVisibility()`)), 'Escape did not close the menu');
  await click(await centre('#boardSummary [data-clear-filters]'));
  eq((await titles()).length, 3, 'Clear did not bring the cards back');
  await pick('filterSort', 'created');
});

await test('UI-15 Ctrl+K opens the search, and Enter opens the task it found', async () => {
  const ids = await freshBoard();
  await key('k', 2);
  await until(`document.activeElement.id === 'paletteInput'`, 'the field to take focus');
  await type('delta');
  eq(await evaluate(`document.querySelector('#paletteList [aria-selected="true"] .palette-label').textContent`), 'Delta');
  await key('Enter');
  await until(`document.getElementById('taskDetailModal').classList.contains('active')`, 'the details of Delta');
  ok(!(await evaluate(`document.getElementById('paletteOverlay').classList.contains('active')`)), 'the search stayed open');
  await closeDetails();
  await key('k', 2);
  await key('Escape');
  ok(!(await evaluate(`document.getElementById('paletteOverlay').classList.contains('active')`)), 'Escape did not close the search');
  ok(ids.Delta);
});

await test('UI-16 on a card, Shift+arrow moves it to the next column and keeps it focused; arrows walk', async () => {
  const ids = await freshBoard();
  const focused = () => evaluate(`document.activeElement.dataset.taskId || ''`);
  await evaluate(`document.querySelector('#board .task-card[data-task-id="${ids.Alpha}"]').focus()`);
  await key('ArrowDown');
  eq(await focused(), ids.Beta, 'arrow down');
  await key('ArrowRight', 8);
  await until(`TaskManager.getById('${ids.Beta}').status === 'inprogress' && document.activeElement.dataset.taskId === '${ids.Beta}'`, 'Beta to move with focus');
  await key('ArrowLeft');
  ok([ids.Alpha, ids.Gamma].includes(await focused()), 'arrow left did not reach To Do');
});

await test('UI-17 shortcuts work on the page but never while typing', async () => {
  await freshBoard();
  await evaluate('document.activeElement.blur()');
  await key('b');
  ok(await evaluate(`!document.getElementById('sidebar').checkVisibility()`), 'B did not hide the sidebar');
  await key('b');
  ok(await evaluate(`document.getElementById('sidebar').checkVisibility()`), 'B did not bring the sidebar back');
  await click(await centre('#searchInput'));
  await key('b');
  eq(await evaluate(`[document.getElementById('sidebar').checkVisibility(), document.getElementById('searchInput').value]`), [true, 'b'], 'typing b ran a shortcut');
  await evaluate(`BoardRenderer.clearFilters(); document.activeElement.blur()`);
  await key('g'); await key('t');
  await until(`document.body.dataset.view === 'today'`, 'G T to open Today');
});

await test('UI-18 phone, tablet and laptop widths: no page is wider than the window, and the bell stays reachable', async () => {
  const wide = [];
  try {
    for (const [width, height] of [[375, 812], [768, 1024], [1024, 768], [1280, 800]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      for (const page of ['board', 'today', 'dashboard', 'account']) {
        await evaluate(`Router.go('${page}'${page === 'board' ? ", DataStore.find('projects', p => p.name === 'Mobile App v2')[0].id" : ''})`);
        await until(`document.body.dataset.view === '${page}'`, page);
        await settle();
        const r = await evaluate(`(() => {
          const bar = document.querySelector('.topbar'), bell = document.getElementById('notifBtn').getBoundingClientRect();
          const view = document.querySelector('.view.active');
          return [document.documentElement.scrollWidth <= innerWidth, bar.scrollWidth <= bar.clientWidth, bell.right <= innerWidth && bell.left >= 0,
            '${page}' === 'board' || view.scrollWidth <= view.clientWidth];
        })()`);
        if (r.includes(false)) wide.push([width, page, r]);
      }
    }
  } finally {
    await send('Emulation.clearDeviceMetricsOverride');
    await settle();
  }
  eq(wide, [], 'too wide [page, top bar, bell, view]');
});

await test('UI-19 board keys: Q quick add, F filters, V stacked; on a card C duplicates and T plans it', async () => {
  const ids = await freshBoard();
  await evaluate('document.activeElement.blur()');
  await key('q');
  ok(await evaluate(`document.activeElement.matches('.quick-add-input') && document.activeElement.value === ''`), 'Q did not reach the empty quick add field');
  await evaluate('document.activeElement.blur()');
  await key('f');
  eq(await evaluate('document.activeElement.id'), 'filterSort', 'F did not open the filters');
  await key('Escape');
  await evaluate('document.activeElement.blur()');
  await key('v');
  eq(await evaluate('BoardRenderer.getDensity()'), 'compact');
  await key('v');
  const focus = id => evaluate(`document.querySelector('#board .task-card[data-task-id="${id}"]').focus()`);
  await focus(ids.Alpha);
  await key('c');
  await until(`DataStore.find('tasks', t => t.title === 'Alpha (copy)').length === 1 && document.activeElement.dataset.taskId === '${ids.Alpha}'`, 'the copy, with focus back on Alpha');
  await key('t');
  await until(`PersonalPlanner.isPlanned('${ids.Alpha}') && document.activeElement.dataset.taskId === '${ids.Alpha}'`, 'Alpha to be planned');
  await key('t');
  await until(`!PersonalPlanner.isPlanned('${ids.Alpha}')`, 'Alpha to leave the plan');
  await until(`document.activeElement.dataset.taskId === '${ids.Alpha}'`, 'focus on Alpha');
  await key('e');
  ok(await evaluate(`document.getElementById('taskModal').classList.contains('active') && document.getElementById('taskTitle').value === 'Alpha'`), 'E did not open Alpha for editing');
  await evaluate('ModalController.closeTaskModal(); document.activeElement.blur()');
  await settle();
  await evaluate(`Router.go('today')`);
  await until(`document.body.dataset.view === 'today'`, 'Today');
  const heading = () => evaluate(`document.querySelector('#viewToday h2').textContent`);
  const before = await heading();
  await key('.');
  ok((await heading()) !== before, '. did not go to the next day');
  await key(',');
  eq(await heading(), before, ', did not come back');
});

await test('UI-20 3D only when something happens: the card that changed column lands, others and later redraws stay flat', async () => {
  const ids = await freshBoard();
  const landed = () => evaluate(`[...document.querySelectorAll('#board .landed')].map(c => TaskManager.getById(c.dataset.taskId).title + (c.classList.contains('landed-done') ? ' turned' : ''))`);
  eq(await landed(), [], 'cards land when a board opens');
  await evaluate(`TaskManager.moveTask('${ids.Alpha}', 'inprogress')`);
  await until(`TaskManager.getById('${ids.Alpha}').status === 'inprogress'`, 'the move');
  await sleep(50);
  eq(await landed(), ['Alpha']);
  await evaluate(`TaskManager.moveTask('${ids.Beta}', 'done')`);
  await sleep(50);
  eq(await landed(), ['Beta turned']);
  await settle();
  await relabel(ids);
  await evaluate(`BoardRenderer.render()`);
  eq(await landed(), [], 'a plain redraw played it again');
});

await test('UI-23 the boxes of the sign-in scene stay 3D: nothing that flattens them is animated on a box', async () => {
  const flat = await evaluate(`(() => {
    const found = [];
    for (const sheet of document.styleSheets) {
      let rules; try { rules = [...sheet.cssRules]; } catch { continue; }
      const frames = new Map(rules.filter(r => r instanceof CSSKeyframesRule).map(r => [r.name, r]));
      for (const box of document.querySelectorAll('#authScene .box, #authScene .scene-world')) {
        for (const name of getComputedStyle(box).animationName.split(', ')) {
          if (frames.has(name) && /opacity|filter|clip-path/.test(frames.get(name).cssText)) found.push(name);
        }
      }
    }
    return [...new Set(found)];
  })()`);
  eq(flat, []);
});

await test('UI-21 with reduced motion nothing in the sign-in scene or on the board moves', async () => {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  try {
    const names = await evaluate(`(() => {
      const probe = document.createElement('div');
      probe.className = 'task-card landed landed-done';
      document.body.append(probe);
      const all = [...document.querySelectorAll('#authScene *'), probe].map(e => getComputedStyle(e).animationName);
      const check = getComputedStyle(document.querySelector('#authScene .mover .front'), '::after').animationName;
      probe.remove();
      return [...new Set([...all, check])];
    })()`);
    eq(names, ['none']);
  } finally {
    await send('Emulation.setEmulatedMedia', { features: [] });
  }
});

/* ═════════ U7. The desktop widget, with a stand-in for Tauri ═════════ */
group('U7. Desktop widget page');

/**
 * Opens the widget page with a stand-in for Tauri. The feed: today has a Top 3 item (done), a block of this
 * hour, one at 23:00 (done), two due tasks and `extra` more; tomorrow is empty.
 * label is the widget's window; like Tauri, the stand-in gives a page the events sent to that window, and all of them when it
 * listens without a target. settings and old (the position an earlier version kept) are what the widget starts with.
 */
async function withWidget({ width = 356, height = 372, settings = {}, old = null, extra = 0, label = 'widget' }, fn) {
  const all = { kind: 'day', mode: 'top', board: null, colour: 'teal', opacity: 100, show: { focus: true, schedule: true, due: true }, ...settings };
  const frame = `window.Tauri = { calls: [], on: {}, to: {}, settings: ${JSON.stringify(all)} }; window.__TAURI__ = {
    core: { invoke: (cmd, args) => { Tauri.calls.push([cmd, args]);
      if (cmd === 'widget_configure') { Object.assign(Tauri.settings, args.change); const s = { ...Tauri.settings }; setTimeout(() => Tauri.on['widget://settings']({ payload: s })); return Promise.resolve(s); }
      return Promise.resolve(cmd === 'widget_feed' ? Tauri.feed : cmd === 'widget_settings' ? { ...Tauri.settings } : null); } },
    window: { getCurrentWindow: () => ({ label: '${label}' }) },
    event: { listen: (name, fn, options) => { Tauri.on[name] = fn; Tauri.to[name] = options && options.target; return Promise.resolve(() => {}); } } };
    localStorage.removeItem('vertex_widget_tab');
    ${old ? `if (!sessionStorage.moved) { sessionStorage.moved = 1; localStorage.setItem('vertex_widget_mode', '${old}'); }` : ''}
    const day = (date, label, blocks, due) => ({ date, label, blocks, due, focus: label === 'Today' ? [{ slot: 1, title: 'Ship it', done: true, taskId: 't9', board: 'home' }] : [] });
    const pad = n => String(n).padStart(2, '0'), d = new Date(), today = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const more = Array.from({ length: ${extra} }, (_, i) => ({ taskId: 'x' + i, title: 'Extra ' + i, priority: 'low', overdue: false, color: '#22c55e', board: 'home' }));
    Tauri.feed = { version: 1, signedIn: true, user: { name: 'Pia' }, today, boards: [{ id: 'home', name: 'Home' }, { id: 'work', name: 'Work' }], days: [
      day(today, 'Today', [{ id: 'b1', hour: d.getHours(), time: '09:00', title: 'Write', done: false, taskId: 't1', color: '#22c55e', board: 'work' }, { id: 'b2', hour: 23, time: '23:00', title: 'Read', done: true, taskId: null, color: null, board: null }],
        [{ taskId: 't2', title: 'Late', priority: 'high', overdue: true, color: '#22c55e', board: 'work' }, { taskId: 't3', title: 'Soon', priority: 'critical', overdue: false, color: '#22c55e', board: 'home' }, ...more]),
      day('2099-01-02', 'Tomorrow', [], [])] };`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.pathname.endsWith('/widget.html')) { ${frame} }` });
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  try {
    await size(width, height);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/desktop/web/widget.html` });
    await until(`!!document.querySelector('#wBody .w-item')`, 'the widget');
    await evaluate('document.fonts.ready.then(() => true)');
    await settle();
    await fn({
      size: async (w, h) => { await size(w, h); await settle(); },
      calls: cmd => evaluate(`Tauri.calls.filter(c => c[0] === '${cmd}').map(c => c[1])`),
      set: async change => { await evaluate(`Tauri.on['widget://settings']({ payload: Object.assign(Tauri.settings, ${JSON.stringify(change)}) })`); await settle(); },
      feed: async change => { await evaluate(`Tauri.on['widget://feed']({ payload: { ...Tauri.feed, ...${JSON.stringify(change)} } })`); await settle(); },
      titles: () => evaluate(`[...document.querySelectorAll('#wBody .w-item')].filter(r => r.checkVisibility()).map(r => r.querySelector('.w-title').textContent)`)
    });
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await send('Emulation.clearDeviceMetricsOverride');
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    await until(ready, 'the app again', 30000);
  }
}

await test('UI-22 the widget works by keyboard, ticks blocks and the Top 3, and keeps a failed quick add', () => withWidget({}, async w => {
  eq(await evaluate(`[document.querySelector('.is-now .w-title').textContent, document.getElementById('wDone').textContent]`), ['Write', '2/3']);
  // Walk the list, and keep the place when a new feed redraws it.
  await key('ArrowDown'); await key('ArrowDown');
  eq(await evaluate('document.activeElement.dataset.block'), 'b1');
  await w.feed({});
  eq(await evaluate('document.activeElement.dataset.block'), 'b1', 'a redraw lost the focus');
  const { today } = await evaluate('Tauri.feed');
  await evaluate(`document.activeElement.click()`);
  await key('ArrowUp');
  await evaluate(`document.activeElement.click()`);
  eq((await w.calls('widget_action')).map(c => c.action), [
    { kind: 'toggle-block', date: today, blockId: 'b1', done: true },
    { kind: 'toggle-focus', date: today, slot: 1, title: 'Ship it', done: false }]);
  await key('2');
  eq(await evaluate(`document.querySelector('[aria-selected="true"]').dataset.tab`), 'tomorrow');
  // Quick add.
  await key('n');
  await type('Call the bank');
  eq(await evaluate(`document.querySelector('[aria-selected="true"]').dataset.tab + document.getElementById('wText').value`), 'tomorrowCall the bank');
  const adds = async () => (await w.calls('widget_action')).map(c => c.action).filter(a => a.kind === 'quick-add');
  const reply = async (done, msg) => {
    const action = (await adds()).at(-1);
    await w.feed({ reply: { id: action.requestId, ok: done, msg } });
    return action;
  };
  const field = () => evaluate(`[document.getElementById('wText').value, document.getElementById('wNote').textContent]`);
  await key('Enter'); await key('Enter');
  eq((await adds()).length, 1, 'Enter twice added it twice');
  const sent = await reply(false, 'No board');
  eq([sent.day, sent.text], ['2099-01-02', 'Call the bank']);
  eq(await field(), ['Call the bank', 'No board'], 'a failed add lost the text');
  await key('Enter');
  await reply(true, 'Added');
  eq(await field(), ['', 'Added']);
  await key('Escape');
  await key('p'); await key('p');
  await settle();
  eq((await w.calls('widget_configure')).map(c => c.change), [{ mode: 'desktop' }, { mode: 'normal' }]);
  await key('?');
  ok(await evaluate(`document.getElementById('wHelp').checkVisibility()`), '? did not show the keys');
}));

await test('UI-90 at every size the widget shows whole rows only, and "+N more" opens the rest', () => withWidget({ extra: 20 }, async w => {
  const state = () => evaluate(`(() => {
    const room = document.getElementById('wBody').getBoundingClientRect(), page = document.documentElement;
    const seen = [...document.querySelectorAll('#wBody .w-item, #wBody .w-more, #wBody .w-section')].filter(e => e.checkVisibility());
    const rows = seen.filter(e => e.matches('.w-item'));
    return { layout: page.dataset.layout, rows: rows.length, more: Number(document.querySelector('.w-more:not([hidden])')?.textContent.match(/\\d+/)?.[0] || 0),
      cut: seen.filter(e => { const r = e.getBoundingClientRect(); return r.bottom > room.bottom + .5 || r.right > room.right + .5 || r.top < room.top - .5; }).length, now: rows.some(r => r.matches('.is-now')),
      wide: document.getElementById('widget').scrollWidth > document.getElementById('widget').clientWidth };
  })()`);
  const seen = [];
  for (const [width, height] of [[356, 170], [260, 260], [356, 372], [340, 470], [700, 420], [356, 173], [356, 391]]) {
    await w.size(width, height);
    const s = await state();
    seen.push(s.layout);
    eq([s.cut, s.wide, s.now, s.rows + s.more], [0, false, true, 25], `at ${width}×${height}`);
    ok(s.rows >= 2, `only ${s.rows} rows at ${width}×${height}`);
  }
  eq(seen, ['medium', 'large', 'large', 'large', 'wide', 'medium', 'large']);
  // Small: the one thing up next, whole.
  await w.size(170, 170);
  eq(await w.titles(), ['Write']);
  const fits = await evaluate(`(() => { const b = document.getElementById('wBody'); return b.scrollHeight <= b.clientHeight && !!b.querySelector('input[data-block="b1"]'); })()`);
  ok(fits, 'the small widget is cut off or has no tick box');
  // "+N more" lists everything, scrolling, and goes on where the short list ended; then back.
  await w.size(356, 372);
  await evaluate(`document.querySelector('[data-more]').click()`);
  eq([(await w.titles()).length, await evaluate(`document.activeElement.closest('.w-item') !== null`)], [25, true]);
  await w.feed({});
  eq((await w.titles()).length, 25, 'a new feed folded the list');
  // Tauri drags the window by whatever this attribute covers: a list that scrolls must not be part of it.
  const drags = () => evaluate(`document.getElementById('wBody').closest('[data-tauri-drag-region]').dataset.tauriDragRegion`);
  eq(await drags(), 'false', 'pulling the scroll bar would move the window');
  await evaluate(`document.querySelector('[data-more]').click()`);
  eq([(await state()).cut, (await w.titles()).length < 25, await drags()], [0, true, 'deep']);
  // Small: a task that could not be added covers the foot of the widget only until Escape, and keeps its text.
  await w.size(170, 170);
  await key('n');
  await type('Call the bank');
  await key('Enter');
  const { action } = (await w.calls('widget_action')).at(-1);
  await w.feed({ reply: { id: action.requestId, ok: false, msg: 'Create a personal board in Vertex first' } });
  const covered = () => evaluate(`(() => { const r = document.querySelector('#wBody input').getBoundingClientRect(); return !document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.matches('#wBody input'); })()`);
  eq(await covered(), true);
  await key('Escape');
  await settle();
  eq([await covered(), await evaluate(`document.getElementById('wText').value`)], [false, 'Call the bank']);
}));

await test('UI-91 every colour, opacity and theme is readable, whatever is behind the widget', () => withWidget({}, async w => {
  const bad = new Set();
  await evaluate(`document.getElementById('wNote').textContent = 'Added to Home'`);
  for (const theme of ['light', 'dark']) for (const colour of ['teal', 'blue', 'purple', 'amber']) for (const opacity of [100, 85, 70]) {
    await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
    await w.set({ colour, opacity });
    for (const behind of opacity === 100 ? ['white'] : ['white', 'black']) {
      await evaluate(`document.documentElement.style.background = '${behind}'`);
      for (const line of await lowContrast('#widget')) bad.add(`${theme} ${colour} ${opacity}% on ${behind}: ${line}`);
    }
  }
  await key('?');
  for (const line of await lowContrast('#wHelp')) bad.add(`shortcuts: ${line}`);
  eq([...bad], [], 'hard to read');
}));

await test('UI-92 the widget is set up from its menu: right-click or ⋯; a change shows at once', () => withWidget({ old: 'desktop' }, async w => {
  // The position kept by an earlier version moves to the settings, once.
  await until(`localStorage.getItem('vertex_widget_mode') === null`, 'the old position to be handed over');
  eq((await w.calls('widget_configure')).map(c => c.change), [{ mode: 'desktop' }]);
  // Nothing but content until you point at the widget.
  const shown = () => evaluate(`getComputedStyle(document.getElementById('wMenu')).opacity`);
  await evaluate('document.activeElement.blur()');
  await mouse('mouseMoved', { x: 0, y: 0 });
  await sleep(200);
  eq(await shown(), '0', 'the menu button is there before you point at the widget');
  await click(await centre('#wMenu'));
  await sleep(200);
  eq(await shown(), '1');
  await evaluate(`document.querySelector('.w-title').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 60 }))`);
  const asked = await w.calls('widget_menu');
  eq([asked.length, asked[1]], [2, { x: 50, y: 60 }]);
  const field = await evaluate(`document.getElementById('wText').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
  eq([field, (await w.calls('widget_menu')).length], [true, 2], 'the text field lost its own menu');
  // What the menu changes.
  await w.set({ board: 'work' });
  eq([await w.titles(), await evaluate(`document.getElementById('wTitle').textContent.split(' · ')[0]`)], [['Write', 'Late'], 'Work']);
  await w.feed({ boards: [{ id: 'home', name: 'Home' }] });
  eq((await w.titles()).length, 5, 'a board that is gone should mean every board');
  await w.feed({});
  await w.set({ board: null, show: { focus: false, schedule: false, due: true }, colour: 'purple' });
  eq([await w.titles(), await evaluate('document.documentElement.dataset.colour')], [['Late', 'Soon'], 'purple']);
  await evaluate(`Tauri.on['widget://keys']({})`);
  ok(await evaluate(`document.getElementById('wHelp').checkVisibility()`), 'the menu did not show the keys');
}));

await test('UI-93 Up next, Top 3 and Due each show their one thing, whole, at every size and in every look', () => withWidget({ settings: { kind: 'next' }, extra: 9 }, async w => {
  const state = () => evaluate(`(() => {
    const card = document.getElementById('widget'), room = document.getElementById('wBody').getBoundingClientRect();
    const seen = [...document.querySelectorAll('#wBody .w-item, #wBody .w-more, #wBody .w-then, #wBody .w-next-time, #wBody .w-title, #wBody input')].filter(e => e.checkVisibility());
    return { title: document.getElementById('wTitle').textContent, side: document.getElementById('wDone').textContent.replace(/\\d+ min/, 'N min'),
      cut: seen.filter(e => { const r = e.getBoundingClientRect(); return r.bottom > room.bottom + .5 || r.right > room.right + .5 || r.top < room.top - .5; }).map(e => e.className || e.tagName),
      wide: card.scrollWidth > card.clientWidth, extras: [...document.querySelectorAll('.w-tabs, .w-add')].filter(e => e.checkVisibility()).length };
  })()`);
  const sizes = [[170, 170], [356, 170], [260, 260], [356, 372], [700, 420]];
  const expected = { next: ['Now', ['', 'N min left', 'N min left', 'N min left', 'N min left']], focus: ['Top 3', Array(5).fill('1/1')], due: ['Due', Array(5).fill('11 open')] };
  const bad = new Set();
  for (const [kind, [title, sides]] of Object.entries(expected)) {
    await w.set({ kind, colour: 'teal', opacity: 100 });
    for (const [i, [width, height]] of sizes.entries()) {
      await w.size(width, height);
      eq(await state(), { title, side: sides[i], cut: [], wide: false, extras: 0 }, `${kind} at ${width}×${height}`);
    }
    for (const theme of ['light', 'dark']) for (const opacity of [100, 70]) {
      await evaluate(`document.documentElement.dataset.theme = '${theme}'; document.documentElement.style.background = '${theme === 'light' ? 'black' : 'white'}'`);
      await w.set({ colour: 'amber', opacity });
      for (const line of await lowContrast('#widget')) bad.add(`${kind} ${theme} ${opacity}%: ${line}`);
    }
  }
  eq([...bad], [], 'hard to read');
  // Due is today's list, overdue first; the rest is counted, and opens.
  await w.size(356, 170);
  const few = await w.titles();
  ok(few[0] === 'Late' && few.length >= 3 && few.length < 11, `Due lists ${few}`);
  eq(await evaluate(`document.querySelector('.w-more').textContent`), `+${11 - few.length} more`);
  await evaluate(`document.querySelector('[data-more]').click()`);
  eq((await w.titles()).length, 11);
  // The days are for a Day widget; N adds a task anywhere, for today.
  await w.set({ kind: 'focus' });
  await key('2');
  eq(await w.titles(), ['Ship it']);
  await key('n');
  await type('Call the bank');
  await key('Enter');
  const { action } = (await w.calls('widget_action')).at(-1);
  eq([action.kind, action.day], ['quick-add', (await evaluate('Tauri.feed')).today]);
}));

await test('UI-94 a second widget keeps to itself: its own events, its own tab, and not the first one\'s old position', () => withWidget({ label: 'widget-2', old: 'desktop' }, async w => {
  eq([...new Set(await evaluate('Object.values(Tauri.to)'))], ['widget-2'], 'it hears what is sent to the others');
  eq(await w.calls('widget_configure'), [], 'it took the position that belongs to the first widget');
  await key('3');
  eq(await evaluate(`[localStorage.getItem('vertex_widget_tab'), localStorage.getItem('vertex_widget_tab:widget-2')]`), [null, 'both']);
  await evaluate(`localStorage.removeItem('vertex_widget_tab:widget-2'); localStorage.removeItem('vertex_widget_mode')`);
}));

await test('UI-100 a block whose task is done: shown done, its box locked, and the arrow keys still pass over it', () => withWidget({}, async w => {
  const { days } = await evaluate('Tauri.feed');
  days[0].blocks[1] = { ...days[0].blocks[1], hour: 0, title: 'Finished', done: true, locked: true, taskId: 't8' };
  days[0].blocks.reverse();
  await w.feed({ days });
  ok(await evaluate(`(() => { const b = document.querySelector('[data-block="b2"]'); return b.disabled && b.checked && b.closest('.w-item').classList.contains('done'); })()`), 'the box is not locked');
  eq(await evaluate(`document.querySelector('.is-now .w-title').textContent`), 'Write');
  await key('ArrowDown'); await key('ArrowDown');
  eq(await evaluate(`document.activeElement.textContent`), 'Finished', 'the row was skipped or stopped the keys');
  await key('ArrowDown');
  eq(await evaluate('document.activeElement.dataset.block'), 'b1');
}));

/* ═════════ U10. Backup ═════════ */
group('U10. Backup');

await test('UI-30 My account saves everything as JSON and the chosen board as a table; the choice survives a live update', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vertex-backup-test-'));
  try {
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
    // A file is complete once the browser has given it its final name.
    const saved = async pattern => {
      for (let i = 0; i < 100; i++) {
        const name = readdirSync(dir).find(f => pattern.test(f));
        if (name) return readFileSync(join(dir, name));
        await sleep(50);
      }
      throw new Error(`no file like ${pattern} was saved: ${readdirSync(dir)}`);
    };
    await freshBoard();
    const boardId = await evaluate(`ProjectManager.getActive()`);
    await evaluate(`document.getElementById('toastContainer').innerHTML = ''; Router.go('account')`);
    await until(`!!document.querySelector('#viewAccount [data-acc="backup-all"]')`, 'the Backup card');

    await scrollTo('#viewAccount [data-acc="backup-all"]');
    await click(await centre('#viewAccount [data-acc="backup-all"]'));
    const all = JSON.parse((await saved(/^vertex-backup-[\d-]+\.json$/)).toString('utf8'));
    eq(all.boards.find(b => b.id === boardId).tasks.map(t => t.title).sort(), ['Alpha', 'Beta', 'Delta', 'Gamma']);
    await until(`/Saved ${all.boards.length} boards/.test(document.getElementById('toastContainer').textContent)`, 'the message that says what was saved');

    await evaluate(`(() => { const s = document.getElementById('accBackupBoard'); s.value = ${JSON.stringify(boardId)}; s.dispatchEvent(new Event('change', { bubbles: true })); App.renderView(); })()`);
    eq(await evaluate(`document.getElementById('accBackupBoard').value`), boardId, 'a redraw forgot the chosen board');
    await scrollTo('#viewAccount [data-acc="backup-board"]');
    await click(await centre('#viewAccount [data-acc="backup-board"]'));
    const table = (await saved(/^vertex-spotlight-check-.*\.csv$/)).toString('utf16le').slice(1).trimEnd().split('\r\n');
    eq([table.length, table[0].split('\t')[0], table[4].split('\t').slice(0, 3)], [5, 'Title', ['Delta', 'A description long enough to need a second line on the card.', 'In Progress']]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/* ═════════ U11. Links in text ═════════ */
group('U11. Links in text');

const linkAddress = n => `http://127.0.0.1:${port}/logokanban.png?link=${n}`;
/** Clicks a link and checks that its page opens in a tab of its own, then closes that tab. */
async function opensTab(selector, address) {
  const targets = async () => (await send('Target.getTargets')).targetInfos.filter(t => t.type === 'page');
  const [vertex] = await targets();
  await scrollTo(selector);
  // A link can run over two lines: aim at the first, not between them.
  const at = await evaluate(`(r => ({ x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }))(document.querySelector(${JSON.stringify(selector)}).getClientRects()[0])`);
  // Not click(): the new tab covers this page, which then draws no frames to settle with.
  await mouse('mouseMoved', at);
  await mouse('mousePressed', at, { button: 'left', buttons: 1, clickCount: 1 });
  await mouse('mouseReleased', at, { button: 'left', buttons: 0, clickCount: 1 });
  let tab;
  for (let i = 0; i < 60 && !tab; i++) { tab = (await targets()).find(t => t.url === address); if (!tab) await sleep(50); }
  const extra = (await targets()).filter(t => t.targetId !== vertex.targetId);
  for (const t of extra) await send('Target.closeTarget', { targetId: t.targetId });
  await send('Target.activateTarget', { targetId: vertex.targetId });
  await settle();
  ok(tab, `${selector} did not open ${address}`);
  eq(extra.length, 1, 'tabs opened');
  ok(!tab.canAccessOpener, 'the opened page can reach Vertex');
}

await test('UI-31 addresses in descriptions and comments are links: they open a new tab and nothing else', async () => {
  const ids = await freshBoard();
  await evaluate(`(() => {
    TaskManager.update('${ids.Alpha}', { description: 'Plan: ${linkAddress(1)}, then <b>ask</b>' });
    TaskManager.addComment('${ids.Alpha}', 'Done, see ${linkAddress(2)}.');
    App.renderView();
    ModalController.openDetailModal('${ids.Alpha}');
  })()`);
  await settle();
  eq(await evaluate(`document.querySelector('#detailBody .desc').textContent`), `Plan: ${linkAddress(1)}, then <b>ask</b>`);
  await opensTab('#detailBody .desc a.text-link', linkAddress(1));
  await opensTab('#detailBody .activity-text a.text-link', linkAddress(2));
  ok((await boardState()).detailOpen, 'a link closed the task');
  for (const theme of ['light', 'dark']) {
    await evaluate(`Theme.set('${theme}')`);
    await settle();
    eq(await lowContrast('#detailBody'), [], `hard to read in ${theme}`);
  }
  await evaluate(`Theme.set('light')`);
  // A long address wraps instead of widening the window.
  await evaluate(`(() => { TaskManager.update('${ids.Alpha}', { description: 'https://a.test/' + 'x'.repeat(400) }); ModalController.openDetailModal('${ids.Alpha}'); })()`);
  await settle();
  ok(await evaluate(`(b => b.scrollWidth <= b.clientWidth)(document.getElementById('detailBody'))`), 'a long address runs out of the window');
  await closeDetails();
  // On a card the description stays plain text: a card is one thing to click or drag.
  eq(await evaluate(`document.querySelectorAll('#board a').length`), 0);
});

await test('UI-32 a link in a review note opens only the link, not the task behind it', async () => {
  // Stand-in data: only the click handling and the drawing are looked at here.
  await evaluate(`(() => {
    const task = TaskManager.getAll().find(t => t.scope === 'org');
    if (!task) throw new Error('the demo has no company task');
    window.realReview = [TaskManager.getAwaitingMyReview, TaskManager.getComments];
    TaskManager.getAwaitingMyReview = () => [task];
    TaskManager.getComments = () => [{ id: 'c', kind: 'submit', text: 'Ready: ${linkAddress(3)}', userId: task.createdBy, createdAt: task.createdAt }];
    Router.go('review');
  })()`);
  try {
    await until(`!!document.querySelector('#viewReview .ws-note a.text-link')`, 'the note with a link');
    await opensTab('#viewReview .ws-note a.text-link', linkAddress(3));
    ok(!(await boardState()).detailOpen, 'the task opened as well');
  } finally {
    await evaluate(`[TaskManager.getAwaitingMyReview, TaskManager.getComments] = window.realReview; ModalController.closeDetailModal(); Router.go('today')`);
  }
});

/* ═════════ U12. Handover note ═════════ */
group('U12. Handover note');

await test('UI-33 Close the day asks for handover notes on company tasks: keyboard, cancel keeps the text, notes land on the tasks', async () => {
  const { today, tomorrow } = await freshDay();
  const ids = await evaluate(`(() => {
    const me = AuthManager.getCurrentUser().userId;
    const orgId = AuthManager.getActiveOrgId();
    const project = ProjectManager.create({ name: 'Handover check', scope: 'org', orgId }).project;
    const made = ['First', 'Second'].map(title => TaskManager.create({ projectId: project.id, title: title + ' <b>task</b>', assigneeIds: [me] }).task.id);
    made.forEach((t, i) => PersonalPlanner.addTaskToDay(t, '${today}', 16 + i, { silent: true }));
    document.getElementById('toastContainer').innerHTML = '';
    App.renderView();
    return made;
  })()`);
  const open = () => evaluate(`document.getElementById('handoverOverlay').classList.contains('active')`);
  const field = i => `#handoverList .form-input[data-task-id="${ids[i]}"]`;
  const notes = i => evaluate(`TaskManager.getComments('${ids[i]}').filter(c => c.kind === 'handover').map(c => c.text)`);
  await scrollTo(CLOSE_DAY);
  await click(await centre(CLOSE_DAY));
  ok(await open(), 'the notes were not asked for');
  eq(await evaluate(`[...document.querySelectorAll('#handoverList label strong')].map(l => l.textContent)`), ['First <b>task</b>', 'Second <b>task</b>']);
  await until(`document.activeElement === document.querySelector(${JSON.stringify(field(0))})`, 'the first field to be ready');
  await type('Half done');
  for (const theme of ['light', 'dark']) {
    await evaluate(`Theme.set('${theme}')`);
    await settle();
    eq(await lowContrast('#handoverOverlay'), [], `hard to read in ${theme}`);
  }
  await evaluate(`Theme.set('light')`);
  await key('Escape');
  ok(!(await open()), 'Escape did not close it');
  eq([await blockIds(tomorrow), await notes(0)], ['', []], 'cancelling closed the day');
  await click(await centre(CLOSE_DAY));
  eq(await evaluate(`document.querySelector(${JSON.stringify(field(0))}).value`), 'Half done', 'cancelling lost the text');
  await until(`document.activeElement === document.querySelector(${JSON.stringify(field(0))})`, 'the first field again');
  await key('Enter');
  ok(await open() && await evaluate(`document.activeElement === document.querySelector(${JSON.stringify(field(1))})`), 'Enter should go to the next task');
  await key('Enter');
  ok(!(await open()), 'Enter in the last field should close the day');
  await until(`/Handover note left on 1 task/.test(document.getElementById('toastContainer').textContent)`, 'the message about the note');
  ok(!/New Comment/.test(await evaluate(`document.getElementById('toastContainer').textContent`)), 'your own note is announced as someone\'s comment');
  eq([await notes(0), await notes(1)], [['Half done'], []], 'an empty field should leave nothing');
  ok((await evaluate(`PersonalPlanner.getPlan('${tomorrow}').blocks.length`)) === 4, 'the open work did not move');

  await evaluate(`ModalController.openDetailModal('${ids[0]}')`);
  await settle();
  ok(/left a handover note/.test(await evaluate(`document.querySelector('#detailBody .kind-handover').textContent`)), 'the activity does not say what it is');
  for (const theme of ['light', 'dark']) {
    await evaluate(`Theme.set('${theme}')`);
    await settle();
    eq(await lowContrast('#detailBody'), [], `the task is hard to read in ${theme}`);
  }
  await evaluate(`Theme.set('light')`);
  await closeDetails();
});

await test('UI-34 a note that could not be saved waits in the task\'s comment box, after what was already there', async () => {
  const task = await evaluate(`TaskManager.getAll().find(t => t.title.startsWith('First <b>')).id`);
  await evaluate(`(() => {
    ModalController.openDetailModal('${task}');
    const i = document.getElementById('commentInput'); i.value = 'My draft'; i.dispatchEvent(new Event('input', { bubbles: true }));
    ModalController.closeDetailModal();
    window.realSaved = DataStore.saved; DataStore.saved = () => Promise.resolve(false);
    document.getElementById('toastContainer').innerHTML = '';
    return PersonalPlanner.leaveNotes([{ taskId: '${task}', text: 'Call them' }]).then(() => { DataStore.saved = window.realSaved; });
  })()`);
  ok(/comment box/.test(await evaluate(`document.getElementById('toastContainer').textContent`)), 'nothing says where the text is');
  await evaluate(`ModalController.openDetailModal('${task}')`);
  eq(await evaluate(`document.getElementById('commentInput').value`), 'My draft\nCall them');
  await evaluate(`(() => { const i = document.getElementById('commentInput'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await closeDetails();
});

await test('UI-102 inviting by Vertex ID in the Share window: the name shows as you type, a late answer never replaces a newer one', async () => {
  await freshBoard();
  const type = v => evaluate(`(() => { const i = document.getElementById('shareHandle'); i.value = '${v}'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const status = () => evaluate(`document.getElementById('shareHandleStatus').textContent`);
  try {
    await evaluate(`ShareDialog.open(ProjectManager.getActive())`);
    await until(`document.activeElement?.id === 'shareHandle'`, 'the field');
    await type('@can.ozturk');
    await until(`document.getElementById('shareHandleStatus').textContent.startsWith('✓ Can')`, 'the name');
    // The server is slow about the first ID and quick about the second.
    await evaluate(`(() => { const real = window.realLookup = AuthManager.lookupHandle;
      AuthManager.lookupHandle = async h => { if (h === 'can.ozturk') await new Promise(r => setTimeout(r, 250)); return real(h); }; })()`);
    await type('can.ozturk'); await type('nobody.here');
    await sleep(450);
    eq(await status(), 'No one has the Vertex ID @nobody.here');
    await type('can.ozturk');
    await key('Enter');
    await until(`document.getElementById('shareBody').textContent.includes('waiting for reply')`, 'the invitation');
    eq(await evaluate(`InviteManager.pendingForTarget({ projectId: ProjectManager.getActive() }).length`), 1);
    // Closing the window while the server is still asked breaks nothing.
    const broken = await evaluate(`(async () => {
      const errors = []; const note = e => errors.push(String(e.reason || e.message)); addEventListener('unhandledrejection', note); addEventListener('error', note);
      const i = document.getElementById('shareHandle'); i.value = 'can.ozturk'; i.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#shareBody [data-share="invite"]').click(); ShareDialog.close();
      await new Promise(r => setTimeout(r, 400));
      removeEventListener('unhandledrejection', note); removeEventListener('error', note);
      return errors;
    })()`);
    eq(broken, []);
  } finally { await evaluate(`if (window.realLookup) AuthManager.lookupHandle = window.realLookup; ShareDialog.close()`); await noToasts(); }
});

await test('UI-101 the approval box of your own company task is locked once approval was asked for; for the owner it is not', async () => {
  const signIn = email => evaluate(`AuthManager.login('${email}', DemoSeeder.DEMO_PASSWORD).then(r => r.ok)`);
  const box = task => evaluate(`(() => {
    ModalController.openTaskModal(null, '${task}');
    const b = document.getElementById('taskRequiresApproval');
    const state = [document.getElementById('taskModal').classList.contains('active'), b.checked, b.disabled, document.getElementById('approvalGroup').title !== ''];
    ModalController.closeTaskModal();
    return state;
  })()`);
  const make = requiresApproval => evaluate(`(() => {
    const me = AuthManager.getCurrentUser().userId;
    const project = ProjectManager.getAll().find(p => p.scope === 'org' && PermissionGuard.canCreateTaskIn(p));
    return TaskManager.create({ projectId: project.id, title: 'Approval box', dueDate: Utils.dayStr(), assigneeIds: [me], requiresApproval: ${requiresApproval} }).task.id;
  })()`);
  const owner = await evaluate('AuthManager.getProfile().email');
  let ids = [];
  try {
    ok(await signIn('can@vertex.demo'), 'sign-in');
    ids = [await make(true), await make(false)];
    eq(await box(ids[0]), [true, true, true, true]);
    eq(await box(ids[1]), [true, false, false, false], 'a task without approval is locked');
    ok(await signIn(owner), 'sign-in back');
    eq(await box(ids[0]), [true, true, false, false], 'locked for the owner');
  } finally {
    await signIn(owner);
    await evaluate(`${JSON.stringify(ids)}.forEach(id => TaskManager.deleteTask(id))`);
  }
});

/* ═════════ U14. Repeating tasks ═════════ */
group('U14. Repeating tasks');

const titled = title => evaluate(`TaskManager.getAll().filter(t => t.title === ${JSON.stringify(title)}).map(t => ({ id: t.id, status: t.status, dueDate: t.dueDate, repeat: t.repeat }))`);
const cardOf = id => `#board .task-card[data-task-id="${id}"]`;

await test('UI-36 a repeating task from the form: its card says so, Complete opens the next one, Undo takes it back', async () => {
  await freshBoard();
  await noToasts();
  await evaluate(`ModalController.openTaskModal('todo')`);
  await until(`document.activeElement === document.getElementById('taskTitle')`, 'the form');
  await type('Water plants');
  await scrollTo('#taskRepeat');
  await evaluate(`(() => { const s = document.getElementById('taskRepeat'); s.value = 'weekly'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  for (const theme of ['light', 'dark']) {
    await evaluate(`Theme.set('${theme}')`);
    await settle();
    eq(await lowContrast('#repeatGroup'), [], `hard to read in ${theme}`);
  }
  await click(await centre('#taskModalSave'));
  ok(await evaluate(`document.getElementById('taskModal').classList.contains('active') && document.getElementById('dueDateError').classList.contains('show')`), 'saved without a due date');
  const today = await evaluate(`(() => { const d = Utils.dayStr(); document.getElementById('taskDue').value = d; return d; })()`);
  await click(await centre('#taskModalSave'));
  const [first] = await titled('Water plants');
  eq([first.repeat, first.dueDate], ['weekly', today]);
  await settle();
  ok(/Every week/.test(await evaluate(`document.querySelector('${cardOf(first.id)} .flag-repeat').textContent`)), 'the card does not say it repeats');
  for (const theme of ['dark', 'light']) {
    await evaluate(`Theme.set('${theme}')`);
    await settle();
    eq(await lowContrast(`${cardOf(first.id)} .task-card-flags`), [], `the card is hard to read in ${theme}`);
  }

  await noToasts();
  await evaluate(`TaskManager.moveTask('${first.id}', 'done')`);
  await settle();
  const after = await titled('Water plants');
  const next = after.find(t => t.id !== first.id);
  eq([after.length, next.status, next.repeat, next.dueDate], [2, 'todo', 'weekly', await evaluate(`Utils.addDays('${today}', 7)`)]);
  ok(await onPage(cardOf(next.id)), 'the next one is not on the board');
  ok(!(await onPage(`${cardOf(first.id)} .flag-repeat`)), 'the finished one still says it repeats');
  ok((await toasts()).some(m => /The next one is due/.test(m)), 'nothing says when the next one is due');
  await evaluate(`document.activeElement.blur()`);
  await press('z', 'KeyZ', 90, 2);
  await settle();
  eq((await titled('Water plants')).map(t => [t.id, t.status, t.repeat]), [[first.id, 'todo', 'weekly']]);
});

await test('UI-37 editing keeps the repetition, deleting says it ends, a missed next one is opened from the details; company tasks do not offer it', async () => {
  const [task] = await titled('Water plants');
  await evaluate(`ModalController.openTaskModal(null, '${task.id}')`);
  eq(await evaluate(`document.getElementById('taskRepeat').value`), 'weekly');
  await key('Escape');
  ok(!(await evaluate(`document.getElementById('taskModal').classList.contains('active')`)), 'an unchanged form asked before closing');
  ok(/will not repeat any more/.test(await evaluate(`ModalController.deleteQuestion(TaskManager.getById('${task.id}'))`)), 'deleting does not say the series ends');

  // As after an assigned viewer finished it: done, and still waiting for its next one.
  await evaluate(`DataStore.update('tasks', '${task.id}', { status: 'done' })`);
  await evaluate(`ModalController.openDetailModal('${task.id}')`);
  await settle();
  const button = `[...document.querySelectorAll('#detailFooter button')].find(b => /Open the next one/.test(b.textContent))`;
  ok(/Every week/.test(await evaluate(`document.getElementById('detailBody').textContent`)), 'the details do not say it repeats');
  await evaluate(`${button}.click()`);
  await settle();
  ok(!(await evaluate(`!!${button}`)), 'the button is still there');
  eq((await titled('Water plants')).map(t => t.status).sort(), ['done', 'todo']);
  await closeDetails();

  await evaluate(`(() => {
    const p = ProjectManager.create({ name: 'Repeat check', scope: 'org', orgId: AuthManager.getActiveOrgId() }).project;
    ProjectManager.setActive(p.id);
    ModalController.openTaskModal('todo');
  })()`);
  eq(await evaluate(`document.getElementById('repeatGroup').offsetHeight`), 0, 'a company task offers to repeat');
  await key('Escape');
});

group('U15. Workload numbers');

/* ── Workload: from a number to its tasks ── */
const loadBtn = (show, member = '') => `#viewDashboard [data-load="${show}"][data-load-member="${member}"]`;
/** The page as on arrival. The address is set first, so that it is drawn at once. */
const ARRIVE = `Router.replace('dashboard'); Router.go('dashboard');`;
const listed = () => evaluate(`[...document.querySelectorAll('#viewDashboard .ws-list .ws-row')].map(r => r.dataset.openTask)`);
const detailsOpen = `document.getElementById('taskDetailModal').classList.contains('active')`;

/** The workload page of the demo company, with a board of its own holding the given tasks. */
async function freshLoad(tasks) {
  await closeDetails();
  const ids = await evaluate(`(() => {
    const me = AuthManager.getCurrentUser().userId;
    for (const p of DataStore.find('projects', p => p.name === 'Load check')) { TaskManager.deleteByProject(p.id); DataStore.remove('projects', p.id); }
    const p = ProjectManager.create({ name: 'Load check', scope: 'org', orgId: AuthManager.getActiveOrgId() }).project;
    const today = Utils.dayStr();
    return ${JSON.stringify(tasks)}.map(t => TaskManager.create({ projectId: p.id, status: t.status || 'todo', title: t.title, priority: 'medium', assigneeIds: [me],
      dueDate: t.days === undefined ? '' : Utils.addDays(today, t.days) }).task.id);
  })()`);
  await evaluate(`Router.go('dashboard')`);
  await until(`document.body.dataset.view === 'dashboard' && !!document.querySelector('#viewDashboard .kpi')`, 'the workload page');
  await noToasts();
  return ids;
}

await test('UI-38 every number on the workload page opens as many tasks as it says', async () => {
  await freshLoad([{ title: 'Late one', days: -2 }, { title: 'Late two', days: -1 }, { title: 'Due soon', days: 6 },
    ...Array.from({ length: 42 }, (_, i) => ({ title: `Bulk ${i}` }))]);
  const wrong = await evaluate(`(async () => {
    const wrong = [];
    const all = () => [...document.querySelectorAll('#viewDashboard [data-load]:not([data-load-clear])')];
    const names = all().map(b => [b.dataset.focusKey, Number(b.dataset.count)]);
    for (const [key, count] of names) {
      ${ARRIVE}
      const b = all().find(x => x.dataset.focusKey === key);
      if (!b.textContent.includes(String(count))) wrong.push(key + ': shows ' + b.textContent.trim() + ', not ' + count);
      const before = document.querySelectorAll('#viewDashboard .ws-list .ws-row').length;
      b.click();
      const open = document.getElementById('taskDetailModal').classList.contains('active');
      const rows = document.querySelectorAll('#viewDashboard .ws-list .ws-row').length;
      if (count === 1 ? !open || rows !== before : open || rows !== count) wrong.push(key + ': ' + count + ' tasks, but ' + rows + ' rows, details ' + (open ? 'open' : 'closed'));
      if (open) ModalController.closeDetailModal();
    }
    return { wrong, seen: names.length, single: names.filter(n => n[1] === 1).length, zero: names.filter(n => !n[1]).length };
  })()`);
  eq(wrong.wrong, []);
  ok(wrong.seen > 12 && wrong.single > 0, `too few numbers were tried: ${JSON.stringify(wrong)}`);
  eq(wrong.zero, 0, 'a 0 can be clicked');

  await evaluate(`${ARRIVE}`);
  eq((await listed()).length, 40, 'the plain list');
  ok(/first 40 of/.test(await evaluate(`document.querySelector('#viewDashboard').textContent`)), 'the page hides tasks without saying so');
});

await test('UI-39 a click on the late bar lists the late tasks, with a way back; one late task opens at once', async () => {
  const [one, two, soon] = await freshLoad([{ title: 'Late one', days: -2 }, { title: 'Late two', days: -1 }, { title: 'Due soon', days: 6 }]);
  const late = `#viewDashboard .bar-col.late`;
  await evaluate(`document.querySelector('${late}').scrollIntoView({ block: 'center' })`);
  ok(/Late|Overdue/.test(await evaluate(`document.querySelector('${late}').getAttribute('aria-label') || ''`)), 'the bar has no name');
  await click(await centre(late));
  let rows = await listed();
  ok(rows.includes(one) && rows.includes(two) && !rows.includes(soon), 'the list is not the late tasks');
  eq(await evaluate(`document.activeElement.id`), 'loadList', 'the focus did not go to the list');
  ok(await evaluate(`(() => { const r = document.getElementById('loadList').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`), 'the list is out of sight');
  ok(/Overdue/.test(await evaluate(`document.getElementById('loadList').textContent`)));
  eq(await evaluate(`document.querySelector('${late}').getAttribute('aria-pressed')`), 'true');

  // The choice survives a live update and a change of person, and × takes it away.
  await evaluate(`TaskManager.update('${soon}', { title: 'Due soon, renamed' })`);
  await sleep(300);
  eq(await listed(), rows, 'a live update lost the choice');
  await evaluate(`(() => { const s = document.getElementById('dashboardMember'); s.value = AuthManager.getCurrentUser().userId; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  rows = await listed();
  ok(rows.includes(one) && !rows.includes(soon), 'choosing a person lost the choice');
  await click(await centre('#viewDashboard [data-load-clear]'));
  ok((await listed()).includes(soon), '× did not bring the open tasks back');

  // By keyboard, from one person's row.
  const me = await evaluate(`AuthManager.getCurrentUser().userId`);
  await evaluate(`${ARRIVE} document.querySelector('${loadBtn('overdue', me)}').focus()`);
  await key('Enter');
  eq([await evaluate(`document.getElementById('dashboardMember').value`), (await listed()).includes(two)], [me, true]);

  // Everyone's number shows everyone's tasks, whoever was chosen before.
  await evaluate(`document.querySelector('${loadBtn('open')}, ${loadBtn('active')}').click()`);
  eq(await evaluate(`document.getElementById('dashboardMember').value`), '');

  // With one left, the number opens it.
  await evaluate(`(() => {
    for (const t of TaskManager.getAll()) if (t.scope === 'org' && t.id !== '${one}' && TaskManager.isOverdue(t)) DataStore.update('tasks', t.id, { dueDate: '' });
    ${ARRIVE}
  })()`);
  await sleep(300);
  await evaluate(`document.querySelector('${late}').scrollIntoView({ block: 'center' })`);
  await click(await centre(late));
  ok(await evaluate(detailsOpen), 'the only late task did not open');
  ok(/Late one/.test(await evaluate(`document.getElementById('taskDetailModal').textContent`)));
  await closeDetails();
});

await test('UI-40 a chosen number is readable in both themes and fits a phone', async () => {
  await freshLoad([{ title: 'Late one', days: -2 }, { title: 'Late two', days: -1 }]);
  await evaluate(`document.querySelector('${loadBtn('overdue')}').click()`);
  const bad = [];
  for (const theme of ['light', 'dark']) {
    await evaluate(`Theme.set('${theme}')`);
    await point(NOWHERE);
    await settle();
    for (const line of await lowContrast('#viewDashboard')) bad.push(`${theme}: ${line}`);
  }
  await evaluate(`Theme.set('light')`);
  eq([...new Set(bad)], []);
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: false });
  try {
    await settle();
    ok(await evaluate(`document.getElementById('viewDashboard').scrollWidth <= document.getElementById('viewDashboard').clientWidth`), 'the page scrolls sideways on a phone');
  } finally { await send('Emulation.clearDeviceMetricsOverride'); }
});

/* ═════════ U16. Shared boards, board links and small texts ═════════ */
group('U16. Shared boards and board links');

const asPerson = who => evaluate(`(() => {
  const sw = document.getElementById('demoSwitch');
  sw.value = ${JSON.stringify(who)};
  sw.dispatchEvent(new Event('change', { bubbles: true }));
  return AuthManager.getCurrentUser().userId;
})()`);
/** A board of the demo owner's, shared with Can as an editor; each of them added one task. */
async function sharedPair() {
  await closeDetails();
  const s = await evaluate(`(() => {
    const deniz = AuthManager.getCurrentUser().userId;
    const can = AuthManager.findByHandle('can.ozturk').id;
    const board = ProjectManager.create({ name: 'Delete check' }).project.id;
    const added = ProjectManager.addMember(board, can, 'editor');
    if (!added.ok) throw new Error(added.msg);
    const task = title => TaskManager.create({ projectId: board, title, priority: 'medium', assigneeIds: [deniz] }).task.id;
    return { deniz, can, board, hers: task('Added by the owner') };
  })()`);
  eq(await asPerson(s.can), s.can, 'could not switch to the editor');
  s.his = await evaluate(`TaskManager.create({ projectId: '${s.board}', title: 'Added by the editor', priority: 'medium', assigneeIds: ['${s.deniz}'] }).task.id`);
  return s;
}

await test('UI-41 shared board: Delete is offered only to who added the task and the board owner, in the menu and the details', async () => {
  const s = await sharedPair();
  const offers = async taskId => {
    await evaluate(`Router.go('board', '${s.board}')`);
    const menu = `#board .task-card[data-task-id="${taskId}"] [data-card-action="menu"]`;
    await until(`!!document.querySelector('${menu}')`, 'the card');
    const inMenu = await evaluate(`(() => {
      document.querySelector('${menu}').click();
      const has = name => !!document.querySelector('.context-menu [data-menu="' + name + '"]');
      const r = [has('edit'), has('delete')];
      document.querySelector('.context-menu').remove();
      return r;
    })()`);
    await evaluate(`ModalController.openDetailModal('${taskId}')`);
    const inDetails = await evaluate(`['edit', 'delete'].map(a => !!document.querySelector('#detailFooter [data-detail-action="' + a + '"]'))`);
    await closeDetails();
    return [...inMenu, ...inDetails];
  };
  try {
    eq(await offers(s.hers), [true, false, true, false], 'the editor, on the owner\'s task: edit but not delete');
    eq(await offers(s.his), [true, true, true, true], 'the editor, on their own task');
    await asPerson(s.deniz);
    eq(await offers(s.his), [true, true, true, true], 'the board owner, on the editor\'s task');
  } finally { await asPerson(s.deniz); }
});

const appReady = `!document.getElementById('bootOverlay').classList.contains('active') && document.getElementById('authView').classList.contains('active')`;
const signIn = async handle => {
  await evaluate(`(() => {
    document.getElementById('loginEmail').value = '@${handle}';
    document.getElementById('loginPassword').value = 'demo';
    document.getElementById('loginForm').requestSubmit();
  })()`);
  await until(`document.getElementById('appView').classList.contains('active') && AuthManager.getProfile()?.handle === '${handle}'`, `${handle} to be signed in`);
};
const where = () => evaluate(`({ hash: location.hash, view: document.body.dataset.view, board: ProjectManager.getActive() })`);

await test('UI-42 a board link opened before signing in leads to that board; signing out leaves no address behind', async () => {
  const s = await evaluate(`(() => {
    const first = ProjectManager.create({ name: 'Private board' }).project.id;
    const linked = ProjectManager.create({ name: 'Linked board' }).project.id;
    ProjectManager.setActive(first);
    Router.go('board', first);
    return { first, linked, owner: AuthManager.getProfile().handle };
  })()`);
  const link = `#/board/${s.linked}`;
  const openLink = async () => {
    await evaluate(`(() => { window.oldPage = true; location.hash = '${link}'; location.reload(); })()`);
    await until(`!window.oldPage && ${appReady}`, 'the sign-in page after opening the link');
    eq(await evaluate('location.hash'), link, 'the link was lost before signing in');
  };
  await signOut();
  eq(await evaluate('location.hash'), '', 'signing out left the last page in the address');
  await openLink();
  await evaluate(`document.getElementById('authTourBtn').click()`); // watching the tour first keeps the link
  ok(await evaluate(`!document.getElementById('tour').hidden`), 'the tour did not open');
  await key('Escape');
  await signIn(s.owner);
  eq(await where(), { hash: link, view: 'board', board: s.linked }, 'the link did not lead to its board');

  await signOut();
  eq(await evaluate('location.hash'), '', 'signing out left the board in the address');
  await signIn('can.ozturk');
  ok(!(await evaluate('location.hash')).includes(s.linked), 'the next person got the previous one\'s address');
  await signOut();
  await openLink();
  await signIn('can.ozturk');
  const there = await where();
  ok(there.board !== s.linked && !there.hash.includes(s.linked), `someone without access: ${JSON.stringify(there)}`);
  await signOut();
  await signIn(s.owner);
});

await test('UI-43 the guide says you can sign in with a Vertex ID only where that is true', async () => {
  const says = mode => evaluate(`(() => {
    const was = document.body.dataset.backend;
    document.getElementById('sidebarGuide').classList.add('open');
    document.body.dataset.backend = '${mode}';
    const item = [...document.querySelectorAll('#guideContent .guide-item')].find(i => i.querySelector('strong').textContent === 'Vertex ID');
    const text = item.querySelector('p').innerText.replace(/\\s+/g, ' ').trim();
    document.body.dataset.backend = was;
    document.getElementById('sidebarGuide').classList.remove('open');
    return text;
  })()`);
  eq(await says('local'), 'Your unique @username. Sign in with it. Share it so people can invite you. Click your name below to manage it.');
  eq(await says('cloud'), 'Your unique @username. Share it so people can invite you. Click your name below to manage it.');
});

await test('UI-44 the handover window opens with its first field ready to type in', async () => {
  const atOnce = await evaluate(`(() => {
    ModalController.askHandover([{ id: 'a', title: 'One', projectId: '' }, { id: 'b', title: 'Two', projectId: '' }]);
    return document.activeElement === document.querySelector('#handoverList .form-input');
  })()`);
  await key('Escape');
  ok(!(await evaluate(`document.getElementById('handoverOverlay').classList.contains('active')`)), 'Escape did not close it');
  ok(atOnce, 'the first field was not focused when the window opened');
});

/* ═════════ U19, U20. How to Use tour ═════════ */
group('U19. The copy of the app inside the tour');
const stores = () => evaluate(`JSON.stringify([localStorage, sessionStorage].map(s => Object.entries(s).sort()))`);
/** Runs code inside the copy, where its modules are in reach. */
const inCopy = async code => {
  const { frameTree } = await send('Page.getFrameTree');
  ok(frameTree.childFrames?.length === 1, 'there is no copy');
  return evaluate(code, contexts.get(frameTree.childFrames[0].frame.id));
};
const openCopy = () => evaluate(`(async () => {
  window.testHost = Object.assign(document.createElement('div'), { style: 'position:fixed;inset:0;z-index:3000' });
  document.body.append(testHost);
  try { window.testCopy = await Sandbox.open(testHost); return 'open'; } catch (e) { return String(e.message); }
})()`);
const closeCopy = () => evaluate(`window.testHost?.remove(); delete window.testCopy; delete window.testHost`);

await test('UI-110 the copy starts with the demo company and leaves your data, session and browser history as they were', async () => {
  await freshBoard(); await noToasts();
  const before = await stores();
  ok(JSON.parse(before)[0].length > 5, 'the storage is almost empty: the test shows nothing');
  const steps = await evaluate(`history.length`);
  try {
    await evaluate(`window.copyWrites = []; window.realStorage = ['setItem', 'removeItem', 'clear'].map(n => [n, Storage.prototype[n]]); realStorage.forEach(([n, f]) => { Storage.prototype[n] = function (...a) { copyWrites.push(n + ' ' + a[0]); return f.apply(this, a); }; })`);
    eq(await openCopy(), 'open');
    eq(await inCopy(`[Backend.active, Backend.cloudAvailable(), document.getElementById('appView').classList.contains('active'), DataStore.find('orgs', o => o.isDemo).length]`), ['local', false, true, 1]);
    const added = await inCopy(`(() => { Theme.set('dark'); Router.go('today'); Router.go('week'); Router.follow('#/account');
      const p = ProjectManager.create({ name: 'Only in the copy' }).project; Router.go('board', p.id);
      return TaskManager.create({ projectId: p.id, title: 'Nowhere else', status: 'todo', priority: 'low', assigneeIds: [AuthManager.getCurrentUser().userId] }).ok && document.querySelectorAll('#board .task-card').length >= 0 && localStorage.getItem('vx2:tasks').includes('Nowhere else'); })()`);
    eq(added, true, 'the copy does not work');
    eq(await inCopy(`location.hash.startsWith('#/board/')`), true);
    eq(await evaluate(`[DataStore.find('tasks', t => t.title === 'Nowhere else').length, history.length]`), [0, steps]);
  } finally {
    await closeCopy();
    await evaluate(`(window.realStorage || []).forEach(([n, f]) => { Storage.prototype[n] = f; })`);
  }
  eq(await evaluate(`copyWrites`), [], 'the copy wrote to the real storage');
  eq(await stores() === before, true, 'the copy left something behind');
});

await test('UI-111 where the storage cannot be replaced the copy never opens: not one script of it runs', async () => {
  await freshBoard(); await noToasts();
  const before = await stores();
  try {
    // A browser that keeps its own storage: the replacement is ignored, for one of the two and for both.
    for (const kept of [['localStorage'], ['sessionStorage'], ['localStorage', 'sessionStorage']]) {
      await evaluate(`window.realDefine = Object.defineProperty; Object.defineProperty = (o, name, d) => (${JSON.stringify(kept)}.includes(name) ? o : realDefine(o, name, d));
        window.copyScripts = 0; window.copyWatch = new MutationObserver(() => { copyScripts += document.querySelectorAll('iframe').length && [...document.querySelectorAll('iframe')].reduce((n, f) => n + (f.contentDocument?.scripts.length || 0), 0); }); copyWatch.observe(document.body, { childList: true, subtree: true })`);
      const said = await openCopy();
      ok(/storage/.test(said), `it opened with its own ${kept}: ${said}`);
      eq(await evaluate(`[copyScripts, document.querySelectorAll('iframe').length]`), [0, 0], 'scripts ran, or the frame stayed');
      await evaluate(`Object.defineProperty = realDefine; copyWatch.disconnect()`);
      await closeCopy();
    }
  } finally { await evaluate(`if (window.realDefine) Object.defineProperty = realDefine; window.copyWatch?.disconnect()`); await closeCopy(); }
  eq(await stores() === before, true);
});

await test('UI-112 the copy loads neither the cloud settings nor the desktop app\'s scripts', async () => {
  const kept = await evaluate(`(() => {
    const page = '<!DOCTYPE html><html><head><script src="js/theme.js"><\/script><link rel="stylesheet" href="css/style.css"><link rel="stylesheet" href="desktop/desktop.css"></head><body><p id="x">Hi</p>'
      + ['js/firebase-config.js', 'js/app.js', 'desktop/widget-feed.js', 'desktop/bridge.js', 'https://example.com/x.js'].map(s => '<script src="' + s + '"><\/script>').join('') + '<script>window.inline = 1<\/script></body></html>';
    const doc = new DOMParser().parseFromString(Sandbox.strip(page), 'text/html');
    return [[...doc.scripts].map(s => s.getAttribute('src')), [...doc.querySelectorAll('link')].map(l => l.getAttribute('href')), !!doc.getElementById('x'), Sandbox.strip(page).startsWith('<!DOCTYPE html>')];
  })()`);
  eq(kept, [['js/theme.js', 'js/app.js'], ['css/style.css'], true, true]);
});

await test('UI-113 in the copy nobody can sign out, watch the tour again or reach the cloud; what others do in your browser does not reach it', async () => {
  await freshBoard(); await noToasts();
  try {
    eq(await openCopy(), 'open');
    eq(await inCopy(`['logoutBtn', 'tourBtn', 'modePill', 'backToCloud'].filter(id => document.getElementById(id).checkVisibility())`), []);
    eq(await inCopy(`Palette.search('tour').filter(r => r.label.includes('tour')).length`), 0);
    await inCopy(`Tour.start(); document.querySelector('#demoSwitch').blur()`);
    eq(await inCopy(`document.getElementById('tour').hidden`), true, 'a tour inside the tour');
    const people = await inCopy(`DataStore.all('users').length`);
    await evaluate(`DataStore.insert('users', { name: 'Someone real', handle: 'someone.real', email: 'real@example.com' })`); await sleep(200);
    eq(await inCopy(`[DataStore.all('users').length, DataStore.find('users', u => u.handle === 'someone.real').length]`), [people, 0]);
  } finally { await closeCopy(); await evaluate(`DataStore.removeWhere('users', u => u.handle === 'someone.real')`); }
});

group('U20. How to Use tour');
const tour = () => evaluate(`(() => { const t = document.getElementById('tour'); return { open: !t.hidden, screen: t.dataset.screen, at: t.dataset.at, mode: t.dataset.mode, done: !!t.dataset.done, away: !!t.dataset.away, paused: t.dataset.paused === 'true' }; })()`);
const T = name => `#tour [data-tour="${name}"]`;
/** Is this button on the screen now? */
const offered = name => evaluate(`!!document.querySelector('${T(name)}')?.checkVisibility()`);
const press1 = async name => { ok(await offered(name), `no ${name} button`); await click(await centre(T(name))); };
const clickNow = name => evaluate(`document.querySelector('${T(name)}').click()`); // press1() ends animations first
/** Waits until the tour stands at this screen (and scene or step). It plays on meanwhile, as it does for people. */
async function tourAt(screen, at = '', done = false, ms = 25000) {
  let now;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(30)) {
    now = await tour();
    if (now.screen === screen && now.at === at && (!done || now.done)) return;
  }
  throw new Error(`the tour is at ${JSON.stringify(now)}, not at ${screen} ${at}${done ? ', done' : ''}`);
}
const focused = () => evaluate(`document.activeElement.id || document.activeElement.dataset.tour || document.activeElement.className || document.activeElement.tagName`);
/** What of the page the tour has made inert, and what it has left usable. */
const inertParts = () => evaluate(`[...document.body.children].filter(e => e.inert).map(e => e.id || e.className)`);
const usableParts = () => evaluate(`[...document.body.children].filter(e => !e.inert && !e.matches('script')).map(e => e.id || e.className)`);
async function signOut() { await evaluate(`document.getElementById('logoutBtn').click()`); await until(`document.getElementById('authView').classList.contains('active')`, 'the sign-in page'); await settle(); }
async function signInDemo() { await evaluate(`document.getElementById('demoBtn').click()`); await until(`document.getElementById('appView').classList.contains('active')`, 'the demo sign-in'); await settle(); }
/** press() (from U8) does not end animations as key() does, so the opening is still playing afterwards. */
const openFilm = async () => { await freshBoard(); await noToasts(); await press('h', 'KeyH', 72); await speed(1); };
/** Straight to the chapters. */
const toList = async () => { await clickNow('chapters'); await tourAt('list'); await settle(); };
const openList = async () => { await openFilm(); await toList(); };
const STEPS = 14;
/** How fast the tour plays. Faster than anybody can choose: the tests watch it to the end. */
const speed = rate => evaluate(`(() => { const s = document.querySelector('.tour-speed'); if (![...s.options].some(o => o.value === '${rate}')) s.add(new Option('${rate}×', '${rate}')); s.value = '${rate}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const tryIt = id => evaluate(`document.querySelector('#tour [data-tour="chapter-try"][data-chapter="${id}"]').click()`);
/** From the chapters to step n of Your board, to do it yourself, by the buttons alone. */
async function toStep(n) {
  await tryIt('board');
  for (let i = 1; i < n; i++) { await tourAt('step', `board/${i}`); await evaluate(`document.querySelector('${T('skip')}:not([hidden]), ${T('next')}:not([hidden])').click()`); }
  await tourAt('step', `board/${n}`);
  await onStage(); // and a window in the copy has given its first field the focus
}
/** Waits until a step to do yourself is there, lit, with nothing in front of it. */
const onStage = async () => { await sleep(350); await until(`getComputedStyle(document.querySelector('.tour-curtain')).opacity === '0' && !!document.querySelector('#tour iframe').contentDocument.querySelector('.copy-light')?.checkVisibility()`, 'the step to be on the stage').catch(() => {}); await sleep(450); };
/** The middle of an element in the copy, as seen on the whole page. */
async function centreIn(selector) {
  const inner = await inCopy(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + Math.min(24, r.height / 2) } : null; })()`);
  ok(inner, `${selector} is not in the copy`);
  const frame = await evaluate(`(() => { const r = document.querySelector('#tour iframe').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
  return { x: Math.round(inner.x + frame.x), y: Math.round(inner.y + frame.y) };
}
const offer = () => inCopy(`(() => { const t = TaskManager.getAll().find(t => t.title === 'Send the offer'); return t ? [t.status, t.priority, !!t.dueDate, TaskManager.getComments(t.id).length] : null; })()`);
/** Marks the card "Send the offer", so that it can be pointed at, and brings it into view. */
const OFFER = '#board .task-card[data-offer]';
const markOffer = () => inCopy(`(() => { const t = TaskManager.getAll().find(t => t.title === 'Send the offer'); const card = [...document.querySelectorAll('#board .task-card')].find(c => c.dataset.taskId === t.id); card.scrollIntoView({ block: 'center', behavior: 'instant' }); card.dataset.offer = ''; })()`);
async function phone() { await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true }); await send('Emulation.setTouchEmulationEnabled', { enabled: true }); await settle(); }
async function phoneOff() { await send('Emulation.setTouchEmulationEnabled', { enabled: false }); await send('Emulation.clearDeviceMetricsOverride'); await settle(); }
async function tap(at) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(400); await settle(); }

await test('UI-50 the tour opens from the sidebar, H, Ctrl+K and the sign-in page; Escape closes it and gives focus back', async () => {
  await freshBoard();
  await evaluate(`document.getElementById('tourBtn').focus()`);
  await key('Enter');
  eq((await tour()).open, true, 'the sidebar button');
  eq(await evaluate(`document.getElementById('sidebarGuide').classList.contains('open')`), false, 'the text guide opened too');
  await key('Escape');
  eq([(await tour()).open, await focused()], [false, 'tourBtn']);
  await evaluate(`document.querySelector('${card('Alpha')}').focus()`);
  await key('h');
  eq((await tour()).open, true, 'H');
  await press1('close');
  eq(await evaluate(`document.activeElement.dataset.titleTest`), 'Alpha', 'focus did not return to the card');
  await click(await centre('#searchInput')); await key('h');
  eq((await tour()).open, false, 'typing h opened it');
  await evaluate(`BoardRenderer.clearFilters(); document.getElementById('paletteBtn').focus()`);
  await key('k', 2); await type('watch the tour'); await key('Enter');
  eq((await tour()).open, true, 'Ctrl+K');
  await key('Escape');
  eq(await focused(), 'paletteBtn');
  await signOut();
  try {
    await scrollTo('#authTourBtn'); await click(await centre('#authTourBtn'));
    eq((await tour()).open, true, 'the sign-in page');
    await key('Escape');
    eq([(await tour()).open, await focused()], [false, 'authTourBtn']);
  } finally { await signInDemo(); }
});

await test('UI-51 while the tour is open the app behind it takes no keys and no focus, not even in a card menu left open', async () => {
  await freshBoard();
  await key('h');
  eq(await evaluate(`[document.getElementById('appView').inert, document.getElementById('authView').inert]`), [true, true]);
  eq(await evaluate(`[document.getElementById('notifPanel').inert, document.getElementById('toastContainer').inert]`), [true, false], 'the closed notification panel can be tabbed to, or messages cannot be answered');
  await key('b'); await key('n'); await key('?'); await key('k', 2); await key('h');
  eq(await evaluate(`[document.getElementById('sidebar').checkVisibility(), document.querySelectorAll('.modal-overlay.active').length]`), [true, 0], 'a shortcut ran behind the tour');
  await key('Escape');
  eq(await evaluate(`[document.getElementById('appView').inert, document.getElementById('authView').inert, document.getElementById('notifPanel').inert, document.getElementById('tour').innerHTML]`), [false, false, false, '']);
  await key('?');
  ok(await evaluate(`document.querySelector('#helpModal .key-list').textContent.includes('Watch the tour')`), 'H is not listed');
  await key('h');
  eq((await tour()).open, false, 'the tour opened over a window');
  await key('Escape');

  // An open card menu lies outside the page's views. press() and not a click, which would close the menu.
  await evaluate(`document.getElementById('shareModal').inert = true; document.querySelector('${card('Alpha')} [data-card-action="menu"]').click(); document.querySelector('.context-menu button').focus()`);
  try {
    await press('h', 'KeyH', 72);
    eq([(await tour()).open, await onPage('.context-menu, .popover-menu')], [true, false], 'the card menu stays open under the tour');
    eq(await usableParts(), ['tour', 'toastContainer'], 'something behind the tour can be reached');
    for (let i = 0; i < 8; i++) {
      await key('Tab');
      ok(await evaluate(`document.activeElement === document.body || !!document.activeElement.closest('#tour')`), 'Tab left the tour');
    }
    await evaluate(`Tour.start()`); // already open: it must still know what to give back
    await key('Escape');
    eq([await inertParts(), await focused()], [['shareModal'], 'tourBtn'], 'what was inert before, and the focus of a menu that is gone');
  } finally { await evaluate(`Tour.close(); document.getElementById('shareModal').inert = false; document.querySelectorAll('.context-menu').forEach(m => m.remove())`); }
});

await test('UI-52 trying it: Next and "Show me" alone lead through both board chapters; a skipped step does not spoil the ones after it', async () => {
  await leavesNothing(async () => {
    await speed(6);
    eq(await evaluate(`TourSteps.CHAPTERS.map(c => [c.id, c.steps.length])`), [['board', STEPS], ['cards', 10], ['day', 13], ['share', 19], ['company', 16], ['work', 16], ['find', 11], ['account', 10], ['everywhere', 4]]);
    await through('board', [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], {
      3: [`(() => { const t = ${taskIn('Send the offer')}; return [t.status, t.priority, !!t.dueDate]; })()`, ['todo', 'high', true]],
      7: [`(() => { const t = ${taskIn('Write the weekly report')}; return [t.status, t.priority, t.repeat, !!t.reminder]; })()`, ['inprogress', 'high', 'weekly', true]],
      9: [`${taskIn('Plan team offsite')}.status`, 'inprogress'],
      11: [`TaskManager.getComments(${taskIn('Send the offer')}.id).length`, 1],
      12: [`${taskIn('Send the offer')}.priority`, 'critical'],
      13: [`TaskManager.getAll().filter(t => t.title === 'Write the weekly report').map(t => t.status).sort()`, ['done', 'todo']],
      14: [`[!!${taskIn('Send the offer')}, document.querySelectorAll('.modal-overlay.active, .confirm-overlay.active').length]`, [true, 0]]
    });
    await through('cards', [1, 2, 4, 5, 6, 7, 8, 9, 10], {
      2: [`TaskManager.getChildren(${taskIn('Plan team offsite')}.id).length`, 2],
      6: [`TaskManager.getAll().filter(t => t.title.startsWith('Renew passport')).length`, 2],
      9: [`ProjectManager.getPersonal().map(p => p.name)`, ['Personal Goals', 'Garden']],
      10: [`ProjectManager.getPersonal().map(p => p.name)`, ['Personal Goals']]
    });
    // Straight to a later step, and backwards: the steps before are done for it, unseen.
    await toStep(12); await clickNow('do'); await tourAt('step', 'board/12', true); eq((await offer()).slice(1), ['critical', true, 1]);
    await tourAt('step', 'board/13');
    await clickNow('back'); await clickNow('back'); await clickNow('back'); await tourAt('step', 'board/10'); await sleep(900);
    eq(await offer(), ['inprogress', 'high', true, 0], 'what comes later is there already');
    await clickNow('do'); await tourAt('step', 'board/10', true);
    // Begun by yourself, then shown: from the start of the step again, not on top of what you did.
    await toList(); await toStep(3); await click(await centreIn('[data-focus-key="quick-todo"]')); await type('Half a sen');
    await clickNow('do'); await tourAt('step', 'board/3', true);
    eq(await inCopy(`TaskManager.getByProject(ProjectManager.getActive()).length`), 4);
  });
});

await test('UI-54 with the mouse: type in the copy, press Start on a card, drag one, open it, post a comment, delete and Undo', async () => {
  try {
    await openList(); await toStep(1);
    await clickIn('#sidebarNav .project-item[href*="board"]:not(.active)');
    if (!(await tour()).done) await inCopy(`[...document.querySelectorAll('#sidebarNav .project-item')].find(a => a.textContent.includes('Personal Goals')).click()`);
    await tourAt('step', 'board/2'); await sleep(300); await clickNow('next'); await tourAt('step', 'board/3'); await sleep(600);
    await clickIn('[data-focus-key="quick-todo"]'); await type('Send the offer friday !high'); await key('Enter');
    await didIt('board', 3);
    await clickNow('chapters'); await tourAt('list'); await settle(); await toStep(8); await sleep(900); await markOffer();
    await point(await centreIn(OFFER)); await sleep(500); await clickIn(`${OFFER} [data-card-action="start"]`);
    await tourAt('step', 'board/9'); eq((await offer())[0], 'inprogress'); await sleep(700);
    await inCopy(`[...document.querySelectorAll('#board .task-card')].find(c => c.textContent.includes('Plan team offsite')).dataset.plan = ''`);
    await drag(await centreIn('#board [data-plan]'), await centreIn('#board .column[data-status="inprogress"] .column-body'));
    await tourAt('step', 'board/10'); await sleep(700); await markOffer();
    await clickIn(`${OFFER} .task-card-title`);
    await tourAt('step', 'board/11'); await sleep(400);
    await clickIn('#commentInput'); await type('On my way'); await clickIn('#commentPost');
    await tourAt('step', 'board/12'); eq((await offer())[3], 1);
    await clickNow('skip'); await tourAt('step', 'board/13'); await clickNow('skip'); await tourAt('step', 'board/14'); await sleep(900); await markOffer();
    await point(await centreIn(OFFER)); await sleep(400); await clickIn(`${OFFER} .task-card-menu`); await clickIn('.context-menu [data-menu="delete"]'); await clickIn('#confirmOk');
    eq(await offer(), null); await sleep(300);
    await inCopy(`document.querySelectorAll('.toast.has-action').forEach((t, i, all) => { if (i === all.length - 1) t.dataset.mine = ''; })`);
    await clickIn('[data-mine] .toast-action');
    await didIt('board', 14); ok(await offer());
  } finally { await evaluate(`Tour.close()`); }
});

await test('UI-55 with the keyboard alone, from H into the steps, and out of the copy again', async () => {
  try {
    await openFilm(); await sleep(100);
    await until(`[...document.querySelectorAll('#tour button')].some(b => b.checkVisibility())`, 'the buttons');
    for (let i = 0; i < 6 && await focused() !== 'chapters'; i++) await key('Tab');
    eq(await focused(), 'chapters'); await key('Enter'); await tourAt('list');
    // The next chapter you have not done has the focus. Earlier tests may have done some; back to the first with Shift+Tab.
    const on = () => evaluate(`[document.activeElement.dataset.tour, document.activeElement.dataset.chapter].join()`);
    for (let i = 0; i < 30 && await on() !== 'chapter-try,board'; i++) await key('Tab', 8);
    eq(await on(), 'chapter-try,board'); await key('Enter');
    await tourAt('step', 'board/1'); await sleep(900); await key('Enter');
    await tourAt('step', 'board/2'); await sleep(500); eq(await focused(), 'next'); await key('Enter');
    await tourAt('step', 'board/3'); await sleep(700); await type('Send the offer friday !high'); await key('Enter');
    await tourAt('step', 'board/4'); await sleep(700); await key('Enter'); await sleep(400); await type('Write the weekly report'); await key('Tab'); await type('In three lines');
    await tourAt('step', 'board/5'); await sleep(500); await key('ArrowDown'); await key('Tab'); await key('ArrowDown');
    await tourAt('step', 'board/6'); await sleep(500);
    await clickNow('skip'); // a date field takes the keys of the browser's language
    await tourAt('step', 'board/7'); await sleep(1200); for (let i = 0; i < 3; i++) await key('ArrowDown');
    for (let i = 0; i < 4 && await inCopy(`document.activeElement.id`) !== 'taskModalSave'; i++) await key('Tab');
    await key('Enter');
    await tourAt('step', 'board/8'); await sleep(700); await key('ArrowRight', 8);
    await tourAt('step', 'board/9'); await sleep(700); await key('ArrowRight', 8);
    await tourAt('step', 'board/10'); await sleep(700); await key('Enter');
    await tourAt('step', 'board/11'); await sleep(500); await type('On my way'); await key('Tab'); await key('Enter');
    await tourAt('step', 'board/12'); eq(await offer(), ['inprogress', 'high', true, 1]); await sleep(500);
    // Out of the copy again.
    let out = false;
    for (let i = 0; i < 60 && !out; i++) { await key('Tab'); out = await evaluate(`!!document.activeElement.closest('#tour .tour-foot, #tour .tour-top')`); }
    ok(out, 'Tab does not lead out of the copy');
    await evaluate(`document.querySelector('${T('back')}').focus()`); await key('ArrowLeft'); await tourAt('step', 'board/11');
  } finally { await evaluate(`Tour.close()`); }
});

/** Brings it into view in the copy, as a finger would, and taps it. */
async function tapIn(selector) { await inCopy(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center', behavior: 'instant' })`); await sleep(150); await tap(await centreIn(selector)); }

await test('UI-56 on a phone: open the sidebar, tap the line and type, tap the card and Start, open it, post; every button is big enough to tap', async () => {
  try {
    await phone(); await openList();
    const small = async () => eq(await evaluate(`[...document.querySelectorAll('#tour :is(button, select)')].filter(b => b.checkVisibility() && (b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44)).map(b => b.dataset.tour || b.className)`), [], 'too small to tap');
    await small(); await sleep(450); await tap(await centre('.tour-chapter [data-tour="chapter"]')); // a tap right after another is taken for a stray one
    await tourAt('step', 'board/1'); eq((await tour()).mode, 'watch'); await small(); await sleep(450); await tap(await centre(T('try')));
    await until(`document.getElementById('tour').dataset.mode === 'try'`, 'your turn'); await small(); await sleep(900);
    await tapIn('#menuToggle'); await sleep(300);
    await inCopy(`[...document.querySelectorAll('#sidebarNav .project-item')].find(a => a.textContent.includes('Personal Goals')).dataset.goals = ''`);
    await tapIn('[data-goals]');
    await tourAt('step', 'board/2'); await sleep(450); await tap(await centre(T('next')));
    await tourAt('step', 'board/3'); await sleep(900);
    ok(/tap/.test(await evaluate(`document.querySelector('.tour-hint').textContent`)), 'the hint speaks of a mouse');
    await tapIn('[data-focus-key="quick-todo"]'); await type('Send the offer friday !high'); await key('Enter');
    await tourAt('step', 'board/4'); for (const i of [5, 6, 7, 8]) { await sleep(450); await tap(await centre(T('skip'))); await tourAt('step', `board/${i}`); }
    await sleep(900); await markOffer(); await tapIn(OFFER);
    eq([(await tour()).away, await inCopy(`ModalController.isDetailOpen()`)], [false, true], 'the way to Start counts as going astray');
    await inCopy(`document.querySelector('[data-detail-action="start"]').scrollIntoView({ block: 'center' })`); await sleep(300);
    await tapIn('[data-detail-action="start"]');
    await tourAt('step', 'board/9'); eq((await offer())[0], 'inprogress'); await sleep(500);
    eq([await offered('skip'), await offered('next'), /drag/.test(await evaluate(`document.querySelector('.tour-hint').textContent`))], [false, true, false], 'dragging is asked of a finger');
    await tap(await centre(T('next'))); await tourAt('step', 'board/10'); await sleep(900); await markOffer(); await tapIn(OFFER);
    await tourAt('step', 'board/11'); await sleep(500); await tapIn('#commentInput'); await type('On my way'); await tapIn('#commentPost');
    await tourAt('step', 'board/12'); eq((await offer())[3], 1);
  } finally { await evaluate(`Tour.close()`); await phoneOff(); }
});

/** Where every animation of the tour stands, and (with the app) those of the copy. */
const clock = (withApp = true) => evaluate(`[document, ${withApp} && document.querySelector('#tour iframe')?.contentDocument].filter(Boolean).flatMap(d => d.getAnimations()).filter(a => a.effect?.target && (a.effect.target.ownerDocument !== document || a.effect.target.closest('#tour'))).map(a => [a.playState, Math.round(a.currentTime)]).join()`);

await test('UI-57 it plays by itself, and stands still, the app in it too, while paused or hidden', async () => {
  try {
    await openFilm(); eq((await tour()).screen, 'open');
    await press(' ', 'Space', 32);
    eq((await tour()).paused, true, 'Space did not pause');
    // The stylesheet's animations (the 3D board) stop with the next frame.
    await until(`document.getAnimations().every(a => !a.pending)`, 'everything to stop');
    let still = await clock(false); await sleep(400);
    ok(still && await clock(false) === still, 'something moved while paused');
    await clickNow('pause'); await sleep(200);
    ok(!(await tour()).paused && await clock(false) !== still, 'it did not go on');
    await tourAt('step', 'board/1'); eq((await tour()).mode, 'watch');
    await until(`!!document.querySelector('#tour iframe').contentDocument.querySelector('.copy-hand')`, 'the pointer');
    await evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange'))`);
    eq((await tour()).paused, true, 'it plays in a hidden tab');
    await sleep(150); still = await clock(); await sleep(400);
    ok(still && await clock() === still, 'something moved in a hidden tab');
    await evaluate(`delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))`);
    eq((await tour()).paused, false);
    await tourAt('step', 'board/2');
  } finally { await evaluate(`delete document.hidden; Tour.close()`); }
});

await test('UI-67 a person\'s speed: a line is typed letter by letter, a caption stays long enough to read, and the speed you choose counts at once', async () => {
  try {
    await openFilm(); await clickNow('skip'); await tourAt('step', 'board/1');
    await clickNow('on'); await tourAt('step', 'board/2'); const began = Date.now(); await tourAt('step', 'board/3');
    const words = await evaluate(`[].concat(TourSteps.CHAPTERS[0].steps[1].say)[0].split(' ').length`);
    ok(Date.now() - began > words * 330, `${words} words in ${Date.now() - began} ms`);
    const field = `document.querySelector('#board [data-quick-add="todo"] .quick-add-input').value.length`;
    const until1 = async n => { for (const end = Date.now() + 9000; Date.now() < end; await sleep(10)) if (await inCopy(field) >= n) return Date.now(); throw new Error('nothing is typed'); };
    const slow = -(await until1(2)) + await until1(12);
    ok(slow > 800 && slow < 2500, `ten letters in ${slow} ms`);
    eq(await evaluate(`[...document.querySelector('.tour-speed').options].map(o => o.text + (o.selected ? ' *' : ''))`), ['0.5×', '0.75×', '1× *', '1.5×', '2×']);
    await clickNow('back'); await tourAt('step', 'board/2'); await clickNow('on'); await tourAt('step', 'board/3');
    await speed(2); const fast = -(await until1(2)) + await until1(12);
    ok(fast < slow * .8, `at double speed: ${fast} ms, before ${slow} ms`);
    // The arrow keys belong to the list of speeds while it has the focus.
    await evaluate(`document.querySelector('.tour-speed').focus()`); await key('ArrowLeft'); eq((await tour()).at, 'board/3');
  } finally { await evaluate(`Tour.close()`); }
});

await test('UI-68 left alone it plays every chapter to the end, one after the other, each under its title, and really uses what the inventory says it shows', async () => {
  const shown = USES.filter(u => u.step);
  ok(shown.length > 80);
  await leavesNothing(async () => {
    await inCopy(`window.said = []; const { error, warn } = console; console.error = (...a) => { said.push(a.join(' ')); error(...a); }; console.warn = (...a) => { said.push(a.join(' ')); warn(...a); }`);
    await evaluate(`window.tourSaid = []; window.realWarn = [console.warn, console.error]; console.warn = (...a) => tourSaid.push(a.map(String).join(' ')); console.error = console.warn; window.tourTitles = []; window.titleWatch = new MutationObserver(() => { const t = document.querySelector('.tour-opens strong')?.textContent; if (t && tourTitles.at(-1) !== t) tourTitles.push(t); }); titleWatch.observe(document.querySelector('.tour-opens'), { childList: true })`);
    // What is pressed, typed in, chosen or dropped in the copy, and during which step.
    await inCopy(`window.used = []; for (const type of ['click', 'input', 'change', 'keydown', 'drop', 'contextmenu']) document.addEventListener(type, e => { if (e.target.closest) used.push([parent.document.getElementById('tour').dataset.at, type, e.key || '', ${JSON.stringify(shown.flatMap(u => u.uses).filter(u => /^[#.[]/.test(u)))}.filter(s => e.target.closest(s))]); }, true)`);
    await clickNow('replay'); await speed(12);
    for (const { id, n } of await evaluate(`TourSteps.CHAPTERS.map(c => ({ id: c.id, n: c.steps.length }))`)) await tourAt('step', `${id}/${n}`, false, 120000);
    await tourAt('list');
    eq(await evaluate(`[tourSaid, tourTitles.length, document.querySelectorAll('.tour-chapter.done').length]`), [[], 9, 9]);
    eq(await inCopy(`said`), []);
    const used = await inCopy(`used`);
    const KEYS = { 'Esc': 'Escape', '←': 'ArrowLeft', '→': 'ArrowRight', '↑': 'ArrowUp', '↓': 'ArrowDown' };
    const isKey = (what, key) => what.split(' ').slice(1).filter(k => !['Ctrl', 'Shift', 'G'].includes(k)).some(k => (KEYS[k] || k.toLowerCase()) === key);
    const did = (at, what) => used.some(([where, type, key, on]) => where === at && (what.startsWith('drag') ? type === 'drop' : what === 'right-click' ? type === 'contextmenu' : what.startsWith('key ') ? type === 'keydown' && isKey(what, key) : on.includes(what)));
    eq(shown.filter(u => !u.uses.some(what => did(u.step, what))).map(u => `${u.step}: ${u.name}`), [], 'said to be shown, but not used there');
    if (process.env.VERTEX_TOUR_UNUSED) console.log(shown.flatMap(u => u.uses.filter(what => /^[#.[]/.test(what) && !used.some(([, , , on]) => on.includes(what)))).join('\n'));
  }).finally(() => evaluate(`window.titleWatch?.disconnect(); if (window.realWarn) [console.warn, console.error] = realWarn`));
});

await test('UI-58 fast skipping and closing halfway leave one screen, no copy and no running animation', async () => {
  const errors = `window.tourErrors ||= (() => { const seen = []; addEventListener('unhandledrejection', e => seen.push(String(e.reason))); addEventListener('error', e => seen.push(e.message)); return seen; })()`;
  await evaluate(errors);
  try {
    for (const wait of [0, 300, 1500]) { // before, while and after the copy starts
      await openFilm(); await sleep(wait); await evaluate(`Tour.close()`); await sleep(900);
      eq(await evaluate(`[document.querySelectorAll('iframe').length, document.getElementById('tour').innerHTML, document.getAnimations().filter(a => a.effect?.target?.closest?.('#tour')).length]`), [0, '', 0], `closed after ${wait} ms`);
    }
    // Closed while the opening is over and waits for the copy.
    await evaluate(`window.realFetch = window.fetch; window.fetch = () => new Promise(done => { window.letGo = () => done(realFetch(location.pathname)); })`);
    await openFilm(); await settle(); await sleep(100); await evaluate(`Tour.close(); letGo()`); await sleep(1500);
    eq(await evaluate(`[document.querySelectorAll('iframe').length, tourErrors]`), [0, []], 'closed while waiting for the copy');
    await evaluate(`window.fetch = realFetch`);
    await openFilm(); await clickNow('skip'); await tourAt('step', 'board/1');
    await until(`document.querySelector('#tour iframe').contentDocument.querySelectorAll('#board .task-card').length > 3`, 'the first step after a skipped opening', 3000);
    for (let i = 0; i < 9; i++) { await clickNow('on'); await sleep(40); }
    await tourAt('step', 'board/10'); await clickNow('back'); await clickNow('back'); await tourAt('step', 'board/8'); await sleep(900);
    eq([(await tour()).at, await offer(), await inCopy(`[Router.parse().view, document.querySelectorAll('.copy-hand').length <= 1]`)], ['board/8', ['todo', 'high', true, 0], ['board', true]]);
    await clickNow('chapters'); await tourAt('list'); await sleep(400);
    eq(await inCopy(`document.querySelectorAll('.copy-hand, .copy-light, .modal-overlay.active').length`), 0);
    // Do it for me, and away in the middle of it.
    await toStep(3); await clickNow('do'); await sleep(300); await clickNow('chapters'); await tourAt('list'); await sleep(2600);
    eq(await offer(), null, 'the hand went on after its step');
    await evaluate(`Tour.close()`);
    eq(await evaluate(`tourErrors`), []);
  } finally { await evaluate(`Tour.close(); if (window.realFetch) window.fetch = realFetch`); }
});

await test('UI-59 with reduced motion nothing moves or goes on by itself: each step shows what came of it, says how, and waits for Next', async () => {
  try {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await openFilm();
    eq([await focused(), await offered('pause'), await evaluate(`document.getAnimations().filter(a => a.effect?.target?.closest?.('#tour') && a.effect.getTiming().duration > 0).length`)], ['next', false, 0]);
    for (let i = 1; i <= STEPS; i++) {
      await key('Enter'); await tourAt('step', `board/${i}`); await sleep(500);
      eq([(await tour()).at, await focused(), await offered('pause'), await inCopy(`[document.querySelectorAll('.copy-hand').length, !!document.querySelector('.copy-light')?.checkVisibility(), document.querySelectorAll('.toast').length < 4]`)], [`board/${i}`, 'next', false, [0, true, true]]);
      if (i === 3) { eq((await offer())?.[0], 'todo', 'the result is not there'); ok(/^How: type/.test(await evaluate(`document.querySelector('.tour-hint').textContent`))); }
    }
    eq(await offer(), ['inprogress', 'critical', true, 1], 'at the end of the chapter');
    await toList(); await toStep(3); await key('Enter'); await sleep(200);
    eq((await tour()).done, false, 'an empty line counts');
    await clickNow('do'); await tourAt('step', 'board/3', true); await sleep(2000);
    eq([(await tour()).at, await focused()], ['board/3', 'next'], 'it went on by itself');
    await key('Enter'); await tourAt('step', 'board/4');
  } finally { await evaluate(`Tour.close()`); await send('Emulation.setEmulatedMedia', { features: [] }); }
});

await test('UI-60 the opening\'s 3D board swings flat into the app, and its boxes stay 3D', async () => {
  try {
    await openFilm();
    eq(await evaluate(`[document.querySelectorAll('#tour .tour-3d .scene-world').length, document.querySelectorAll('#authScene .scene-world').length]`), [1, 1]);
    const flattening = `document.getAnimations().filter(a => a.effect?.target?.matches?.('#tour .box, #tour .scene-world') && a.effect.getKeyframes().some(k => 'opacity' in k || 'filter' in k)).length`;
    eq(await evaluate(flattening), 0, 'a box is faded, which flattens it');
    await until(`document.querySelector('#tour .scene-world')?.style.transform.includes('rotateX(0deg)')`, 'the swing');
    // At its end the app lies exactly on the stage: no jump when the opening is over.
    const end = await evaluate(`(() => { const c = document.querySelector('.tour-camera'); c.getAnimations().forEach(a => a.pause()); c.getAnimations().forEach(a => { a.currentTime = a.effect.getComputedTiming().endTime - .01; });
      const a = c.getBoundingClientRect(), b = c.parentElement.getBoundingClientRect(); const off = ['left', 'top', 'right', 'bottom'].map(k => Math.abs(a[k] - b[k])); c.getAnimations().forEach(x => x.play()); return Math.max(...off); })()`);
    ok(end < 3, `the app is ${end}px off its place`);
    await tourAt('step', 'board/1');
    eq(await evaluate(`[document.querySelector('.tour-3d').innerHTML, document.querySelector('.tour-camera').style.transform]`), ['', ''], 'the 3D board is still there');
  } finally { await evaluate(`Tour.close()`); }
});

const ways = () => evaluate(`[...document.querySelectorAll('#tour .tour-ways [data-tour]')].map(b => b.textContent.trim())`);

await test('UI-61 beside the chapters it offers what fits: your board when signed in, which then has the focus, an account or the demo when not', async () => {
  try {
    await openList();
    eq(await ways(), ['Go to my board', 'Watch everything from the start']);
    await press1('board'); eq([(await tour()).open, await focused(), await inertParts()], [false, 'board', []], 'from the board');
    await evaluate(`Router.go('today')`); await until(`document.body.dataset.view === 'today'`, 'Today');
    await key('h'); await toList();
    await press1('board'); await until(`document.body.dataset.view === 'board'`, 'the board');
    eq([(await tour()).open, await focused(), await inertParts()], [false, 'board', []], 'from another page');
    await signOut();
    const fromSignIn = async () => { await evaluate(`Tour.start()`); await toList(); };
    await fromSignIn();
    eq(await ways(), ['Create an account', 'Try the demo company', 'Watch everything from the start']);
    await press1('signup');
    eq(await evaluate(`[document.getElementById('tour').hidden, document.getElementById('registerForm').classList.contains('hidden')]`), [true, false]);
    eq([await focused(), await inertParts()], ['regName', []]);
    await evaluate(`document.getElementById('loginTab').click(); document.getElementById('demoBtn').hidden = true`);
    await fromSignIn(); eq(await ways(), ['Create an account', 'Watch everything from the start'], 'a button the sign-in page does not offer');
    await evaluate(`Tour.close(); document.getElementById('demoBtn').hidden = false`);
    await fromSignIn(); await press1('demo');
    await until(`document.getElementById('appView').classList.contains('active')`, 'the demo');
    eq([(await tour()).open, await inertParts()], [false, []]);
  } finally { await evaluate(`Tour.close(); document.getElementById('demoBtn').hidden = false`); if (await evaluate(`!AuthManager.getCurrentUser()`)) await signInDemo(); }
});

await test('UI-62 a toast shows above the tour and leads out of it; a task opened from the widget, page change and sign-out close it; live updates do not', async () => {
  try {
    const ids = await freshBoard();
    await evaluate(`document.querySelector('${card('Alpha')}').focus()`);
    await key('h');
    await evaluate(`DataStore.put('tasks', { ...TaskManager.getById('${ids.Alpha}'), title: 'Renamed elsewhere' })`); await settle();
    eq([(await tour()).open, await evaluate(`document.getElementById('tour').contains(document.activeElement)`)], [true, true], 'a live update took the focus');
    await key('Escape');
    eq(await focused(), 'tourBtn', 'the redrawn card is gone, so focus belongs on the button');
    await noToasts(); await key('h');
    await evaluate(`NotificationManager.showToast('info', 'Look at this', '${ids.Beta}')`); await settle();
    const at = await centre('#toastContainer .toast');
    ok(await evaluate(`!!document.elementFromPoint(${at.x}, ${at.y}).closest('.toast')`), 'the toast is under the tour');
    await click(at);
    eq([(await tour()).open, (await boardState()).detailOpen, await inertParts()], [false, true, []], 'same board, so the address did not change');
    // The desktop widget opens a task without a message.
    await closeDetails(); await key('h');
    await evaluate(`App.openTask('no-such-task')`); await settle();
    eq((await tour()).open, true, 'a task that cannot be opened closed the tour');
    await evaluate(`App.openTask('${ids.Beta}')`); await settle();
    eq([(await tour()).open, (await boardState()).detailOpen, await inertParts()], [false, true, []], 'the task opened under the tour');
    await closeDetails(); await noToasts(); await key('h');
    await evaluate(`location.hash = '#/today'`); await until(`document.body.dataset.view === 'today'`, 'Today');
    eq([(await tour()).open, await inertParts()], [false, []], 'page change');
    // A message that only carries a link, to the page that is there already.
    await key('h'); await evaluate(`NotificationManager.showToast('info', 'See your day', null, null, '#/today')`); await settle();
    await click(await centre('#toastContainer .toast'));
    eq([(await tour()).open, await inertParts()], [false, []], 'a link to the same page');
    await key('h'); await signOut();
    eq([(await tour()).open, await inertParts()], [false, []], 'sign-out');
  } finally { await evaluate(`Tour.close()`); if (await evaluate(`!AuthManager.getCurrentUser()`)) await signInDemo(); await closeDetails(); await noToasts(); }
});

await test('UI-65 watching and trying write nothing to the browser\'s storage or history, and the Content-Security-Policy blocks nothing in them', async () => {
  await freshBoard(); await noToasts();
  try {
    const before = await stores();
    const steps = await evaluate(`history.length`);
    // Writes are noted too: an earlier tour may have left the same thing there already.
    await evaluate(`window.tourWrites = []; window.realStorage = ['setItem', 'removeItem', 'clear'].map(n => [n, Storage.prototype[n]]); realStorage.forEach(([n, f]) => { Storage.prototype[n] = function (...a) { tourWrites.push(n + ' ' + a[0]); return f.apply(this, a); }; });
      window.tourBlocked = []; document.addEventListener('securitypolicyviolation', window.tourCsp = e => tourBlocked.push(e.effectiveDirective))`);
    await press('h', 'KeyH', 72); await clickNow('skip'); await tourAt('step', 'board/1');
    await inCopy(`window.blocked = []; document.addEventListener('securitypolicyviolation', e => blocked.push(e.effectiveDirective)); window.storedIn = Object.getOwnPropertyDescriptor(Storage.prototype, 'length') && !(localStorage instanceof Storage)`);
    await speed(8); await tourAt('step', 'board/8'); await clickNow('chapters'); await tourAt('list'); await tryIt('cards');
    for (let i = 1; i <= 10; i++) { await tourAt('step', `cards/${i}`); await sleep(300); if (await offered('skip')) await clickNow('do'); else await clickNow('next'); }
    await tourAt('list');
    eq(await inCopy(`[storedIn, blocked]`), [true, []]);
    await key('Escape');
    eq(await evaluate(`[tourWrites, tourBlocked, history.length]`), [[], [], steps]);
    eq(await stores() === before, true, 'the tour left something behind');
  } finally {
    await evaluate(`(window.realStorage || []).forEach(([n, f]) => { Storage.prototype[n] = f; }); document.removeEventListener('securitypolicyviolation', window.tourCsp); Tour.close()`);
  }
});

await test('UI-66 every screen fits and is readable: phones (also on their side), tablet, laptop, light and dark', async () => {
  const bad = [];
  try {
    for (const [width, height] of [[375, 667], [812, 375], [768, 1024], [1280, 800]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await openFilm(); await clickNow('pause');
      const check = async (what, theme = '') => {
        await settle();
        const r = await evaluate(`(() => { const t = document.getElementById('tour');
          const seen = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); };
          return [t.scrollWidth <= innerWidth, ...[...t.querySelectorAll('.tour-top button, .tour-foot :is(button, select), .tour-caption')].filter(e => e.checkVisibility()).map(seen), t.querySelector('.tour-stage').offsetHeight > innerHeight * .65]; })()`); // the bars leave the app the most of it
        if (r.includes(false)) bad.push([width, height, what, r]);
        if (width === 1280) for (const theme of ['light', 'dark']) { await evaluate(`Theme.set('${theme}')`); await settle(); bad.push(...(await lowContrast('#tour')).map(l => `${theme} ${what}: ${l}`)); }
      };
      await check('open'); await clickNow('chapters'); await tourAt('list'); await check('list');
      eq(await evaluate(`(() => { const l = document.querySelector('.tour-list'); l.scrollTop = 1e6; return [...l.querySelectorAll('button')].every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }); })()`), true, 'the last buttons cannot be scrolled to');
      await clickNow('replay'); await tourAt('step', 'board/1'); await clickNow('pause'); await check('title'); await clickNow('pause'); await speed(8); await tourAt('step', 'board/2'); await clickNow('pause'); await check('watch'); await clickNow('chapters'); await tourAt('list');
      await toStep(3); await check('step'); await clickNow('do'); await tourAt('step', 'board/3', true); await check('done');
      await key('Escape'); await key('Escape'); // a window of the copy may have had the first
      await evaluate(`Tour.close()`);
    }
  } finally { await evaluate(`Theme.set('light'); Tour.close()`); await send('Emulation.clearDeviceMetricsOverride'); await settle(); }
  eq(bad, [], 'does not fit [page, buttons and caption, height of the app] or is hard to read');
});

await test('UI-70 the tour leaves a message\'s Undo button focused, whatever comes, and Undo leaves the tour open', async () => {
  const ids = await freshBoard();
  await noToasts();
  await evaluate(`TaskManager.moveTask('${ids.Alpha}', 'inprogress')`);
  const undo = '#toastContainer button.toast-action';
  await until(`!!document.querySelector('${undo}')`, 'the Undo button');
  try {
    await press('h', 'KeyH', 72);
    await evaluate(`document.querySelector('${undo}').focus()`);
    const kept = () => evaluate(`document.activeElement === document.querySelector('${undo}')`);
    ok(await kept(), 'Undo cannot be focused');
    await clickNow('skip'); await tourAt('step', 'board/1'); await clickNow('on'); await tourAt('step', 'board/2'); await sleep(200);
    ok(await kept(), 'a new step took the focus');
    await click(await centre('#toastContainer .toast-msg')); eq((await tour()).open, true, 'a message that leads nowhere closed the tour');
    await click(await centre(undo));
    eq([(await tour()).open, await evaluate(`TaskManager.getById('${ids.Alpha}').status`)], [true, 'todo']);
  } finally { await evaluate(`Tour.close()`); await noToasts(); }
});

await test('UI-80 the page behind the tour neither scrolls nor shows a scroll bar of its own, and is where you left it afterwards', async () => {
  await signOut();
  const wheel = async () => { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 200, y: 400, deltaX: 0, deltaY: 200 }); await sleep(400); };
  // Whether a scroll bar takes up room: never where scroll bars lie over the page (macOS).
  const page = () => evaluate(`[scrollY, innerWidth - document.documentElement.clientWidth > 0]`);
  try {
    await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
    await wheel();
    ok((await page())[0] > 0, 'the sign-in page no longer scrolls here: the test shows nothing');
    await evaluate(`scrollTo({ top: 40, behavior: 'instant' })`); await settle();
    const before = await page();
    await evaluate(`Tour.start()`); await settle();
    await wheel();
    eq(await page(), [40, false], 'with the tour open');
    await key('Escape');
    eq([before[0], await page()], [40, before], 'after closing');
  } finally { await evaluate(`Tour.close(); scrollTo({ top: 0, behavior: 'instant' })`); await send('Emulation.clearDeviceMetricsOverride'); await signInDemo(); }
});

await test('UI-81 the second half of a double-click, a quick second tap or a held Enter does not press what comes up next', async () => {
  try {
    await openList(); await toStep(2); await sleep(300);
    const at = await centre(T('next'));
    await mouse('mouseMoved', at);
    for (const clickCount of [1, 2]) { await mouse('mousePressed', at, { button: 'left', buttons: 1, clickCount }); await mouse('mouseReleased', at, { button: 'left', buttons: 0, clickCount }); }
    await sleep(200); eq((await tour()).at, 'board/3', 'a double-click');
    await toList(); await toStep(2); await evaluate(`document.querySelector('${T('next')}').focus()`);
    const enter = autoRepeat => send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', windowsVirtualKeyCode: 13, text: '\r', autoRepeat });
    await enter(false); await tourAt('step', 'board/3'); await enter(true); await enter(true); await sleep(200);
    eq((await tour()).at, 'board/3', 'a held Enter');
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', windowsVirtualKeyCode: 13 });
    await toList(); await toStep(1); await phone(); await evaluate(`window.tapClock = performance.now() + 1000; performance.now = () => tapClock`); // the page's clock stands still: every tap is quick
    const quickTap = async (name = 'next') => { const p = await centre(T(name)); await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(100); };
    await evaluate(`document.querySelector('${T('back')}').click()`); await tourAt('list'); await evaluate(`tapClock += 500`); await toStep(2); await evaluate(`tapClock += 500`);
    await quickTap(); await tourAt('step', 'board/3'); await quickTap('skip'); eq((await tour()).at, 'board/3', 'a quick second tap');
    await evaluate(`tapClock += 500`); await sleep(500); await quickTap('skip'); eq((await tour()).at, 'board/4', 'a deliberate tap did nothing');
  } finally { await evaluate(`delete performance.now; Tour.close()`); await phoneOff(); }
});

await test('UI-85 without a copy in time the tour says so and offers the ways on; a copy that comes later does not show up', async () => {
  try {
    await evaluate(`window.realFetch = window.fetch; window.fetch = () => new Promise(done => { window.letGo = () => done(realFetch(location.pathname)); })`);
    await signOut(); await evaluate(`Tour.start()`);
    const began = Date.now(); await tourAt('lost');
    ok(Date.now() - began < 8000, 'it took too long to say so');
    eq([await ways(), await offered('next'), await offered('chapters'), await offered('close')], [['Create an account', 'Try the demo company'], false, false, true]);
    await evaluate(`letGo()`); await sleep(2500);
    eq([(await tour()).screen, await evaluate(`document.querySelectorAll('iframe').length`)], ['lost', 0]);
    await evaluate(`Tour.close(); window.fetch = () => Promise.reject(new TypeError('offline')); Tour.start()`);
    await clickNow('chapters'); await tourAt('lost'); await press1('demo');
    await until(`document.getElementById('appView').classList.contains('active')`, 'the demo');
    eq((await tour()).open, false);
  } finally { await evaluate(`Tour.close(); window.fetch = realFetch`); if (await evaluate(`!AuthManager.getCurrentUser()`)) await signInDemo(); }
});

await test('UI-86 you may leave the path: Back to this step puts everything in place again, even if the board, the card or the person is another', async () => {
  try {
    await openList(); await toStep(3);
    const astray = {
      'another page': `Router.go('week')`,
      'another person': `(() => { const s = document.getElementById('demoSwitch'); s.selectedIndex = s.options.length - 1; s.dispatchEvent(new Event('change', { bubbles: true })); })()`,
      'the board deleted': `ProjectManager.deleteProject(ProjectManager.getActive()); App.renderView()`,
      'another window': `ModalController.openProjectModal('personal')`
    };
    for (const [what, code] of Object.entries(astray)) {
      eq([(await tour()).away, await offered('again')], [false, false], `before: ${what}`);
      await inCopy(code); await until(`!!document.getElementById('tour').dataset.away`, `the tour to notice: ${what}`);
      eq([await offered('again'), await offered('do')], [true, false], what);
      await press1('again'); await tourAt('step', 'board/3'); await sleep(500);
      eq(await inCopy(`[AuthManager.getCurrentUser().name, document.querySelectorAll('.modal-overlay.active').length, document.querySelectorAll('#board .task-card').length > 0]`), ['Deniz Arslan', 0, true], what);
    }
    await inCopy(`TaskManager.getByProject(ProjectManager.getActive()).forEach(t => TaskManager.deleteTask(t.id))`); await sleep(300);
    await clickNow('skip'); await tourAt('step', 'board/4'); await sleep(400);
    await clickNow('do'); await tourAt('step', 'board/4', true);
  } finally { await evaluate(`Tour.close()`); }
});

await test('UI-87 in the copy Escape closes the app\'s own window first, then the tour; the app\'s other keys work there', async () => {
  try {
    await openList(); await toStep(8); await sleep(900);
    await key('n'); eq(await inCopy(`document.getElementById('taskModal').classList.contains('active')`), true, 'N does nothing in the copy');
    await sleep(250); await key('Escape'); eq([(await tour()).open, await inCopy(`document.querySelectorAll('.modal-overlay.active').length`)], [true, 0]);
    await key('k', 2); eq(await inCopy(`document.getElementById('paletteOverlay').classList.contains('active')`), true); await key('Escape'); eq((await tour()).open, true, 'Escape in the palette closed the tour');
    await key('h'); eq(await inCopy(`document.getElementById('tour').hidden`), true, 'a tour in the tour');
    await key('Escape'); eq((await tour()).open, false);
    ok(await evaluate(`document.hasFocus()`), 'the page does not have the keyboard');
    await key('?'); eq(await evaluate(`document.getElementById('helpModal').classList.contains('active')`), true, 'the page does not hear keys any more'); await key('Escape');
  } finally { await evaluate(`Tour.close()`); }
});

function chapter(id) { return tryIt(id); }
/** You did what the step asks: it says so, and soon goes on by itself. A slow computer may show only the next step. */
async function didIt(id, i) {
  let now;
  for (const end = Date.now() + 15000; Date.now() < end; await sleep(20)) {
    now = await tour();
    if ((now.at === `${id}/${i}` && now.done) || now.at === `${id}/${i + 1}` || now.screen === 'list') return;
  }
  throw new Error(`${id}/${i} is not done: ${JSON.stringify(now)}`);
}
/** Clicks this in the copy, once it is there, stands still and has nothing over it (a closing window fades for a moment). */
async function clickIn(selector) {
  let last = '';
  for (const end = Date.now() + 8000; Date.now() < end; await sleep(120)) {
    const at = await centreIn(selector).catch(() => null);
    const free = await inCopy(`(() => { const e = document.querySelector(${JSON.stringify(selector)}), r = e?.getBoundingClientRect(); return !!r && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(24, r.height / 2))); })()`);
    if (at && free && JSON.stringify(at) === last) return click(at);
    last = JSON.stringify(at);
  }
  throw new Error(`${selector} did not come to rest`);
}
function taskIn(title) { return `TaskManager.getAll().find(t => t.title === '${title}')`; }
/** Goes through a chapter with Next and "Do it for me" alone. checks: { step: [code in the copy, what it should give] }, looked at once the step is done. */
async function through(id, asked, checks = {}) {
  await speed(8); // a step may take a person half a minute
  await chapter(id);
  const seen = [], dark = [];
  const count = await evaluate(`TourSteps.CHAPTERS.find(c => c.id === '${id}').steps.length`);
  for (let i = 1; i <= count; i++) {
    await tourAt('step', `${id}/${i}`); await onStage();
    if (!(await inCopy(`(() => { const r = document.querySelector('.copy-light')?.getBoundingClientRect(); return !!r && r.width > 30 && r.height > 20 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; })()`))) dark.push(i);
    const mine = await offered('skip');
    if (mine) { seen.push(i); await clickNow('do'); await didIt(id, i); }
    if (checks[i]) eq(await inCopy(checks[i][0]), checks[i][1], `${id}/${i}`);
    if (!mine) await clickNow('next');
  }
  await tourAt('list');
  eq([seen, dark], [asked, []], `${id}: the steps that ask, and those with nothing lit`);
  eq(await evaluate(`document.querySelector('[data-chapter="${id}"]').closest('.tour-chapter').classList.contains('done')`), true);
}
/** Runs fn with the chapters open, and checks that nothing of it stays behind or fails. */
async function leavesNothing(fn) {
  await freshBoard(); await noToasts();
  try {
    const before = [await stores(), await evaluate(`history.length`), await evaluate(`Theme.resolved()`)];
    await press('h', 'KeyH', 72); await toList();
    await inCopy(`window.failed = []; addEventListener('error', e => failed.push(e.message)); addEventListener('unhandledrejection', e => failed.push(String(e.reason))); document.addEventListener('securitypolicyviolation', e => failed.push(e.effectiveDirective))`);
    await fn();
    eq(await inCopy(`failed`), []);
    await evaluate(`Tour.close()`);
    eq([await stores(), await evaluate(`history.length`), await evaluate(`Theme.resolved()`)], before, 'the tour left something behind');
  } finally { await evaluate(`Tour.close()`); }
}

/** 1 to n, without some. */
const steps = (n, ...but) => Array.from({ length: n }, (_, i) => i + 1).filter(i => !but.includes(i));
const board = name => `DataStore.find('projects', p => p.name === '${name}')[0]`;
const company = name => `OrgManager.getMembers(DataStore.find('orgs', o => o.name === '${name}')[0].id).map(m => OrgManager.userName(m.userId).split(' ')[0]).sort()`;

await test('UI-120 Your day: the buttons alone lead through it, and each step does in the copy what it says', async () => {
  await leavesNothing(async () => {
    const plan = 'PersonalPlanner.getPlan(Utils.dayStr())';
    await through('day', steps(13), {
      2: [`[${plan}.top[1], ${plan}.top[2].text]`, [null, 'Call the bank']],
      3: [`${plan}.blocks.find(b => b.hour === 11).title`, 'Prepare the demo'],
      4: [`${plan}.blocks.some(b => b.title.includes('TypeScript'))`, false],
      5: [`${plan}.blocks.find(b => b.hour === 12).title`, 'Write a blog post about CSS :has()'],
      6: [`[${plan}.blocks.find(b => b.hour === 11).done, ${plan}.blocks.some(b => b.title === 'Gym')]`, [true, false]],
      7: [`${plan}.todos.map(t => t.done)`, [false, true]],
      8: [`${plan}.notes.endsWith('Show the new totals first.')`, true],
      12: [`document.getElementById('handoverOverlay').classList.contains('active')`, true],
      13: [`[${plan}.blocks.every(b => PersonalPlanner.isFinished(b)), DataStore.all('tasks').some(t => TaskManager.getComments(t.id).some(c => c.text.includes('two tests are missing')))]`, [true, true]]
    });
    // The next one you have not done; after UI-68 there is none left, and the way on has the focus.
    const left = await evaluate(`[...document.querySelectorAll('.tour-chapter:not(.done) [data-tour="chapter"]')].map(b => b.dataset.chapter)`);
    eq(await evaluate(`document.activeElement.dataset.chapter || document.activeElement.dataset.tour`), left.length ? 'share' : 'board', 'the focus');
  });
});

await test('UI-126 Share and join: both sides really happen in the copy, and your clipboard stays yours', async () => {
  await leavesNothing(() => through('share', steps(19), {
    2: [`InviteManager.pendingForTarget({ projectId: ${board('Film club')}.id }).length`, 1],
    3: [`InviteManager.pendingForTarget({ projectId: ${board('Film club')}.id }).length`, 1],
    4: [`(async () => { let wrote = 0; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { wrote++; } } }); await Utils.copyText('a link'); return [wrote, InviteManager.listLinks({ projectId: ${board('Film club')}.id }).length]; })()`, [0, 1]],
    5: [`InviteManager.listLinks({ projectId: ${board('Film club')}.id }).length`, 0],
    7: [`[InviteManager.pendingFor().length, ${board('Film club')}.members.length]`, [0, 1]],
    8: [`ProjectManager.getById(ProjectManager.getActive()).name`, 'Weekend Hackathon'],
    12: [`${taskIn('Pick the next film')}.repeat`, 'weekly'],
    14: [`${taskIn('Pick the next film')}.status`, 'done'],
    15: [`ProjectManager.getShared().map(p => p.name)`, ['Film club']],
    17: [`TaskManager.getAll().filter(t => t.title === 'Pick the next film').map(t => t.status).sort()`, ['done', 'todo']],
    18: [`${board('Film club')}.members.length`, 0],
    19: [`${board('Film club')}.scope`, 'personal']
  }));
});

await test('UI-121 Your company: starting one, inviting, joining with its code, leaving and removing really happen in the copy', async () => {
  await leavesNothing(() => through('company', steps(16), {
    2: [`OrgManager.getOrg(AuthManager.getActiveOrgId()).name`, 'Acme Design'],
    4: [`OrgManager.listInvites(AuthManager.getActiveOrgId()).length`, 1],
    6: [company('Acme Design'), ['Deniz', 'Mert']],
    8: [company('Acme Design'), ['Deniz']],
    10: [company('Acme Design'), ['Can', 'Deniz']],
    13: [`(m => [m.role, OrgManager.userName(m.managerId), m.department, m.jobTitle])(OrgManager.getMembers(AuthManager.getActiveOrgId()).find(m => OrgManager.userName(m.userId).startsWith('Can')))`, ['manager', 'Elif Demir', 'Design', 'Design engineer']],
    14: [company('Vertex Demo Co.'), ['Can', 'Deniz', 'Elif', 'Mert', 'Zeynep']],
    15: [`ProjectManager.getById(ProjectManager.getActive()).name`, 'Spring campaign']
  }));
});

await test('UI-127 Work in a company: delegate, ask, send for review, approve, send back and give to somebody else really happen in the copy', async () => {
  await leavesNothing(() => through('work', steps(16, 1, 6), {
    5: [`(() => { const t = ${taskIn('Write the launch email')}; return [t.assigneeIds.map(id => OrgManager.userName(id)), TaskManager.getById(t.parentTaskId).title, t.requiresApproval]; })()`, [['Can Öztürk'], 'Conversion & analytics launch', true]],
    9: [`${taskIn('Write the launch email')}.status`, 'inprogress'],
    10: [`TaskManager.getComments(${taskIn('SEO audit & meta tags')}.id).some(c => c.text.includes('until Friday'))`, true],
    11: [`['Implement pricing page', 'Write the launch email'].map(n => TaskManager.getAll().find(t => t.title === n).status)`, ['inreview', 'inreview']],
    13: [`['Implement pricing page', 'Write the launch email'].map(n => TaskManager.getAll().find(t => t.title === n).status)`, ['inprogress', 'done']],
    16: [`${taskIn('SEO audit & meta tags')}.assigneeIds.map(id => OrgManager.userName(id))`, ['Zeynep Şahin']]
  }));
});

await test('UI-122 Find and adjust: what was tried is put back, and the keys do what they are said to', async () => {
  await leavesNothing(async () => {
    const look = await evaluate(`Theme.resolved()`);
    await through('find', steps(11), {
      1: [`ModalController.isDetailOpen()`, true],
      5: [`BoardRenderer.getDensity()`, 'comfort'],
      6: [`Theme.resolved()`, look],
      10: [`${taskIn('Renew passport')}.status`, 'todo'],
      11: [`[TaskManager.getAll().filter(t => t.title.startsWith('Renew passport')).length, PersonalPlanner.getPlan(Utils.dayStr()).blocks.some(b => b.title === 'Renew passport')]`, [2, true]]
    });
  });
});

await test('UI-128 Your account: an account is made in the copy, its form is only to look at, nobody is signed out of yours, and no file is saved', async () => {
  await leavesNothing(async () => {
    const you = await evaluate(`AuthManager.getCurrentUser().userId`);
    await through('account', steps(10, 1, 2, 3, 10), {
      1: [`[document.getElementById('authView').inert, document.getElementById('authView').classList.contains('active')]`, [true, true]],
      4: [`[AuthManager.getCurrentUser().name, DataStore.find('projects', p => p.ownerId === AuthManager.getCurrentUser().userId).map(p => p.name)]`, ['Ayla Kılıç', ['My first board']]],
      5: [`AuthManager.getProfile().handle`, 'ayla'],
      6: [`AuthManager.getProfile().avatarPhoto.startsWith('data:image/')`, true],
      7: [`[QuietHours.get().quietOutsideHours, QuietHours.get().workStart, QuietHours.get().workEnd]`, [true, '08:00', '17:00']],
      9: [`Theme.get()`, 'system'],
      10: [`(() => { window.saved = 0; const make = URL.createObjectURL; URL.createObjectURL = () => { saved++; return 'about:blank'; }; document.querySelector('[data-acc="backup-all"]').click(); URL.createObjectURL = make; return saved; })()`, 0]
    });
    eq(await evaluate(`AuthManager.getCurrentUser().userId`), you);
    // And the next chapter begins with the demo company again.
    await tryIt('day'); await tourAt('step', 'day/1'); await onStage();
    eq(await inCopy(`[AuthManager.getCurrentUser().name, DataStore.find('users', u => u.name.startsWith('Ayla')).length]`), ['Can Öztürk', 0]);
  });
});

await test('UI-123 Everywhere is drawn, says so, fits and is readable; the app behind a drawing takes no keys, and comes back after it', async () => {
  const bad = [];
  try {
    for (const width of [375, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
      await openList(); await evaluate(`document.querySelector('#tour [data-tour="chapter"][data-chapter="everywhere"]').click()`);
      for (let i = 1; i <= 4; i++) {
        await tourAt('step', `everywhere/${i}`); await until(`getComputedStyle(document.querySelector('.tour-curtain')).opacity === '0' && document.getElementById('tour').dataset.at === 'everywhere/${i}'`, 'the drawing'); await clickNow('pause');
        eq(await evaluate(`[document.querySelector('.tour-drawing').checkVisibility(), document.querySelector('#tour iframe').inert, document.querySelector('#tour').contains(document.activeElement)]`), [true, true, true]);
        eq(await evaluate(`[document.querySelector('.tour-drawing figcaption')?.textContent ?? 'table', document.querySelectorAll('.tour-drawing :is(a, button, input)').length]`), [i === 2 ? 'table' : 'Illustration', 0]);
        eq(await evaluate(`document.getAnimations().filter(a => a.effect.target?.closest?.('.tour-drawing') && a.effect.getComputedTiming().endTime > 5000).length`), 0, 'it goes on moving');
        await sleep(300); // settle() would end what is paused
        if (await evaluate(`(() => { const d = document.querySelector('.tour-drawing'); return d.scrollWidth > d.clientWidth; })()`)) bad.push(`${width} ${i}: too wide`);
        for (const theme of ['light', 'dark']) { await evaluate(`Theme.set('${theme}')`); await sleep(500); bad.push(...(await lowContrast('.tour-drawing')).map(l => `${theme} ${i}: ${l}`)); }
        await clickNow('on');
      }
      await tourAt('list'); await chapter('day'); await tourAt('step', 'day/1');
      eq(await evaluate(`[document.querySelector('.tour-drawing').checkVisibility(), document.querySelector('#tour iframe').inert]`), [false, false]);
      await evaluate(`Tour.close()`);
    }
  } finally { await evaluate(`Theme.set('light'); Tour.close()`); await send('Emulation.clearDeviceMetricsOverride'); await settle(); }
  eq(bad, []);
});

await test('UI-124 your own way counts too: Ctrl+K with the keyboard, a revision with a note, and a day closed with a line written', async () => {
  try {
    await openList(); await chapter('find'); await tourAt('step', 'find/1'); await onStage();
    await key('k', 2); await sleep(200); await send('Input.insertText', { text: 'pricing' }); await sleep(200); await key('Enter');
    await didIt('find', 1);
    const upTo = async (id, n) => { await toList(); await chapter(id); for (let i = 1; i < n; i++) { await tourAt('step', `${id}/${i}`); await clickNow(await offered('skip') ? 'skip' : 'next'); } await tourAt('step', `${id}/${n}`); await onStage(); };
    await upTo('work', 13);
    await clickIn('#sidebarNav [data-nav="review"]'); await clickIn('#viewReview [data-ws-action="revise"]'); await clickIn('#promptOverlay.active #promptInput');
    await send('Input.insertText', { text: 'One total is still wrong' });
    await clickIn('#promptOk'); await didIt('work', 13);
    eq(await inCopy(`TaskManager.getAll().some(t => t.status === 'inprogress' && JSON.stringify(t).includes('One total is still wrong') || TaskManager.getComments(t.id).some(c => c.text.includes('One total is still wrong')))`), true);
    await upTo('day', 13);
    await send('Input.insertText', { text: 'Half of it stands' }); await key('Enter'); await key('Enter'); // the next line first, then the window
    await didIt('day', 13);
    eq(await inCopy(`DataStore.all('tasks').some(t => TaskManager.getComments(t.id).some(c => c.text.includes('Half of it stands')))`), true);
  } finally { await evaluate(`Tour.close()`); }
});

await test('UI-125 on a phone Today stays as wide as the screen, so + can be reached; Stacked, which needs a mouse, is only shown there', async () => {
  await phone();
  try {
    await openList(); await chapter('day'); for (let i = 1; i < 4; i++) { await tourAt('step', `day/${i}`); await clickNow('skip'); } await tourAt('step', 'day/4'); await onStage();
    eq(await inCopy(`(() => { const v = document.getElementById('viewToday'); return v.scrollWidth <= v.clientWidth; })()`), true, 'Today scrolls sideways');
    const plus = '#viewToday [data-plan-action="quick-plan"]';
    await inCopy(`document.querySelector('${plus}').scrollIntoView({ block: 'center' })`);
    await sleep(300); await tap(await centreIn(plus)); await didIt('day', 4);
    await toList(); await chapter('find');
    for (let i = 1; i < 5; i++) { await tourAt('step', `find/${i}`); await clickNow(await offered('skip') ? 'skip' : 'next'); }
    await tourAt('step', 'find/5');
    eq([await offered('skip'), await offered('next'), await evaluate(`document.querySelector('.tour-hint')?.textContent.trim() || ''`)], [false, true, '']);
  } finally { await evaluate(`Tour.close()`); await phoneOff(); }
});

await test('UI-88 watched again from the start, it begins with the demo company as it was at first', async () => {
  try {
    await openList(); await toStep(3); await clickNow('do'); await tourAt('step', 'board/4'); await toList();
    await inCopy(`Router.go('board', DataStore.find('projects', p => p.name === 'Website Relaunch')[0].id); TaskManager.moveTask(TaskManager.getAll().find(t => t.title === 'SEO audit & meta tags').id, 'inprogress')`);
    await clickNow('replay'); await tourAt('step', 'board/1');
    await until(`document.querySelector('#tour iframe').contentDocument.querySelector('.column[data-status="todo"]')?.textContent.includes('SEO audit')`, 'the board as it was');
    eq(await offer(), null, 'your card is still there');
  } finally { await evaluate(`Tour.close()`); }
});

/* ═════════ U4. App Check under the site's CSP ═════════ */
group('U4. App Check');

// Runs last: reCAPTCHA leaves its badge in the page's bottom-right corner, where toasts appear.
// Needs the internet (Google's CDN and reCAPTCHA). Uses a made-up project and site key:
// no real project and no real key are involved, and the token itself is refused, as expected.
const SDK_BASE = `https://www.gstatic.com/firebasejs/${readFileSync(ROOT + 'js/cloud.js', 'utf8').match(/SDK_VERSION = '([^']+)'/)[1]}`;
const online = await fetch(`${SDK_BASE}/firebase-app-check.js`, { method: 'HEAD', signal: AbortSignal.timeout(8000) }).then(r => r.ok, () => false);
if (!online) {
  console.log('  - UI-8 skipped: Google\'s CDN cannot be reached from here');
} else {
  await test('UI-8 App Check\'s SDK and reCAPTCHA load and run under the production CSP, with nothing blocked', async () => {
    const result = JSON.parse(await evaluate(`(async () => {
      window.cspBlocked = [];
      document.addEventListener('securitypolicyviolation', e => window.cspBlocked.push(e.effectiveDirective + ' ' + e.blockedURI));
      const { initializeApp } = await import('${SDK_BASE}/firebase-app.js');
      const AC = await import('${SDK_BASE}/firebase-app-check.js');
      const app = initializeApp({ apiKey: 'not-a-real-key', projectId: 'demo-csp-check', appId: '1:1:web:1' }, 'csp-check');
      const check = AC.initializeAppCheck(app, { provider: new AC.ReCaptchaV3Provider('not-a-real-site-key'), isTokenAutoRefreshEnabled: false });
      AC.getToken(check).catch(() => {}); // refused: the key is made up
      const frame = () => [...document.querySelectorAll('iframe')].find(f => /^https:\\/\\/www\\.google\\.com\\/recaptcha\\//.test(f.src));
      for (let i = 0; i < 100 && !(window.grecaptcha && frame()); i++) await new Promise(r => setTimeout(r, 100));
      return JSON.stringify({ grecaptcha: !!window.grecaptcha, frame: !!frame() });
    })()`));
    ok(result.grecaptcha, 'the reCAPTCHA script did not run');
    ok(result.frame, 'the reCAPTCHA frame did not open');
    // reCAPTCHA v3 keeps watching the page and reports back to www.google.com/recaptcha/ from it
    // (connect-src). Move the pointer as a person would, then give it time to do so.
    for (let i = 0; i < 8; i++) await point({ x: 500 + i * 50, y: 300 + i * 30 });
    await sleep(4000);
    eq(await evaluate('window.cspBlocked'), [], 'the CSP blocked part of App Check or reCAPTCHA');
  });
}

await finish(summary() ? 1 : 0);
