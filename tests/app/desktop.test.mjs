/*
 * Desktop app tests: the widget feed (real app code, local mode), the widget's
 * rendering, the desktop web build, and the Tauri permission contract.
 *   node tests/app/desktop.test.mjs
 * Rust unit tests: cd desktop/src-tauri && cargo test
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newWorld, group, test, ok, eq, summary, signUp, as, id } from './harness.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// Line endings normalised: a Windows checkout (core.autocrlf) has CRLF.
const read = file => readFileSync(ROOT + file, 'utf8').replace(/\r\n/g, '\n');
const DESKTOP = { extra: ['desktop/web/widget-feed.js', 'desktop/web/widget.js'] };

/** Pia, signed in, with a personal board. Toasts are not shown in Node. */
async function person() {
  const w = newWorld(DESKTOP);
  await signUp(w, 'Pia Planner', 'pia@t.io');
  const board = w.ProjectManager.create({ name: 'Mine', scope: 'personal', color: '#22c55e' }).project;
  const today = w.Utils.dayStr();
  const tomorrow = w.Utils.addDays(today, 1);
  const task = (title, dueDate, extra = {}) => w.TaskManager.create({ projectId: board.id, title, dueDate, ...extra }).task;
  const feed = () => w.run('WidgetFeed.build()');
  return { w, board, today, tomorrow, task, feed };
}

/* ═════════ W1. Feed ═════════ */
group('W1. Widget feed');

await test('DESK-1 signed out: an empty, versioned feed', async () => {
  const w = newWorld(DESKTOP);
  eq(w.run('WidgetFeed.build()'), { version: 1, signedIn: false, days: [] });
});

await test('DESK-2 today and tomorrow: time blocks in hour order, with live titles and colours', async () => {
  const { w, today, tomorrow, task, feed } = await person();
  const late = task('Write report', tomorrow);
  const early = task('Call bank', tomorrow);
  w.PersonalPlanner.addTaskToDay(late.id, today, 15, { silent: true });
  w.PersonalPlanner.addTaskToDay(early.id, today, 9, { silent: true });
  w.PersonalPlanner.addTaskToDay(early.id, tomorrow, 11, { silent: true });
  ok(w.TaskManager.update(late.id, { title: 'Write the Q4 report' }).ok, 'rename failed');
  const f = feed();
  eq(f.days.map(d => [d.label, d.date]), [['Today', today], ['Tomorrow', tomorrow]]);
  eq(f.days[0].blocks.map(b => [b.time, b.title]), [['09:00', 'Call bank'], ['15:00', 'Write the Q4 report']]);
  eq(f.days[0].blocks[0].color, '#22c55e');
  eq(f.days[1].blocks.map(b => b.time), ['11:00']);
  eq(f.days[0].counts, { blocks: 2, done: 0, due: 0 });
});

await test('DESK-3 due tasks: today lists overdue first, no duplicates of planned or done tasks', async () => {
  const { w, today, tomorrow, task, feed } = await person();
  const yesterday = w.Utils.addDays(today, -1);
  task('Low today', today, { priority: 'low' });
  task('High today', today, { priority: 'high' });
  task('Late one', yesterday, { priority: 'low' });
  task('For tomorrow', tomorrow);
  const planned = task('Planned today', today);
  w.PersonalPlanner.addTaskToDay(planned.id, today, 10, { silent: true });
  task('Finished', today, { status: 'done' });
  const [d0, d1] = feed().days;
  eq(d0.due.map(t => t.title), ['Late one', 'High today', 'Low today']);
  ok(d0.due[0].overdue && !d0.due[1].overdue, 'overdue flag wrong');
  eq(d1.due.map(t => t.title), ['For tomorrow'], 'tomorrow shows the wrong tasks');
  ok(!d0.due.some(t => t.title === 'Planned today'), 'a planned task is listed twice');
});

await test('DESK-4 Top 3 and ticks come from the person\'s own plan', async () => {
  const { w, today, task, feed } = await person();
  const t = task('Ship it', today);
  const r = w.PersonalPlanner.addTaskToDay(t.id, today, 10, { silent: true });
  const plan = w.PersonalPlanner.getPlan(today);
  w.DataStore.put('plans', { ...plan, top: [{ taskId: t.id, text: '', done: false }, { taskId: null, text: 'Gym', done: true }, null] });
  const blockId = plan.blocks[0].id;
  ok(w.PersonalPlanner.setBlockDone(today, blockId, true).ok, 'tick refused');
  ok(!w.PersonalPlanner.setBlockDone(today, blockId, true).ok, 'ticking twice reported a change');
  ok(!w.PersonalPlanner.setBlockDone(today, 'missing', true).ok, 'unknown block accepted');
  const d0 = feed().days[0];
  eq(d0.focus, [{ title: 'Ship it', done: false, taskId: t.id }, { title: 'Gym', done: true, taskId: null }]);
  eq([d0.blocks[0].done, d0.counts.done], [true, 1]);
  ok(r.ok, 'plan failed');
});

await test('DESK-5 privacy: only the signed-in person\'s plan and tasks, never a colleague\'s', async () => {
  const w = newWorld(DESKTOP);
  const { orgId } = await signUp(w, 'Olga Owner', 'olga@t.io', { mode: 'create', orgName: 'Acme' });
  const link = w.OrgManager.createInvite(orgId, { role: 'employee' }).invite.code;
  await signUp(w, 'Can Employee', 'can@t.io', { mode: 'join', inviteCode: link });
  await signUp(w, 'Zeynep Employee', 'zeynep@t.io', { mode: 'join', inviteCode: link });
  await as(w, 'olga@t.io');
  const today = w.Utils.dayStr();
  const project = w.ProjectManager.create({ name: 'Web', scope: 'org', orgId }).project;
  const forCan = w.TaskManager.create({ projectId: project.id, title: 'Can: fix login', dueDate: today, assigneeIds: [id(w, 'can.employee')] }).task;
  w.TaskManager.create({ projectId: project.id, title: 'Zeynep: secret launch', dueDate: today, assigneeIds: [id(w, 'zeynep.employee')] });
  await as(w, 'zeynep@t.io');
  const zTask = w.TaskManager.getAll().find(t => t.title.startsWith('Zeynep'));
  w.PersonalPlanner.addTaskToDay(zTask.id, today, 9, { silent: true });
  await as(w, 'can@t.io');
  const json = JSON.stringify(w.run('WidgetFeed.build()'));
  ok(json.includes('Can: fix login'), 'Can does not see his task');
  ok(!json.includes('Zeynep'), 'a colleague\'s task or plan leaked into the feed');
  eq(w.run('WidgetFeed.build()').days[0].due.map(t => t.taskId), [forCan.id]);
});

await test('DESK-6 the feed is stable and bounded (nothing to re-send, never huge)', async () => {
  const { today, task, feed } = await person();
  for (let i = 0; i < 70; i++) task(`Task ${String(i).padStart(2, '0')} ${'x'.repeat(150)}`, today);
  const a = JSON.stringify(feed());
  eq(JSON.stringify(feed()), a, 'two builds differ');
  eq(JSON.parse(a).days[0].due.length, 40, 'list not capped');
  ok(a.length < 256 * 1024, `feed is ${a.length} bytes`);
});

/* ═════════ W2. Widget view ═════════ */
group('W2. Widget view');

const sampleFeed = {
  version: 1, signedIn: true, user: { name: 'Pia' }, today: '2026-12-07',
  days: [
    { date: '2026-12-07', label: 'Today', focus: [{ title: 'Ship <b>it</b>', done: false, taskId: 't1' }],
      blocks: [{ id: 'b1', hour: 9, time: '09:00', title: '<img src=x onerror=alert(1)>', done: false, taskId: 't2', color: 'red;background:url(//evil)' }],
      due: [{ taskId: 't3', title: 'Late', status: 'todo', priority: 'high', overdue: true, color: '#22c55e', project: 'Mine' }],
      counts: { blocks: 1, done: 0, due: 1 } },
    { date: '2026-12-08', label: 'Tomorrow', focus: [], blocks: [], due: [], counts: { blocks: 0, done: 0, due: 0 } }
  ]
};

await test('DESK-7 titles and colours cannot inject markup', async () => {
  const w = newWorld(DESKTOP);
  const html = w.run(`WidgetView.body(${JSON.stringify(sampleFeed)}, 'today')`);
  ok(!html.includes('<img') && html.includes('&lt;img'), 'title not escaped');
  ok(!html.includes('<b>'), 'focus title not escaped');
  ok(!html.includes('evil') && html.includes('background:#9a8b7a'), 'colour not validated');
  ok(html.includes('data-open-task="t2"') && html.includes('data-block="b1"'), 'actions missing');
  ok(html.includes('Overdue'), 'overdue tag missing');
});

await test('DESK-8 tabs: today, tomorrow, both; empty days and signed-out text', async () => {
  const w = newWorld(DESKTOP);
  const body = tab => w.run(`WidgetView.body(${JSON.stringify(sampleFeed)}, ${JSON.stringify(tab)})`);
  ok(body('tomorrow').includes('Nothing planned for tomorrow'), 'empty tomorrow text missing');
  const both = body('both');
  ok(both.includes('Today · Mon, Dec 7') && both.includes('Tomorrow · Tue, Dec 8'), 'Both tab lacks day headings');
  ok(w.run(`WidgetView.body({ version: 1, signedIn: false, days: [] }, 'today')`).includes('Sign in to Vertex'), 'signed-out text missing');
  ok(w.run('WidgetView.body(null, "today")').includes('Waiting'), 'loading text missing');
  eq(w.run(`WidgetView.openCount(${JSON.stringify(sampleFeed.days[0])})`), 2);
  eq(w.run('["top","desktop","normal"].map(WidgetView.nextMode)'), ['desktop', 'normal', 'top']);
  eq(w.run('[WidgetView.validTab("evil"), WidgetView.validMode("fullscreen")]'), ['today', 'top']);
});

await test('DESK-17 "Now" marks this hour\'s open blocks, otherwise "Next" the first one after; only today', async () => {
  const w = newWorld(DESKTOP);
  const block = (blockId, hour, done = false) => ({ id: blockId, hour, time: hour + ':00', title: blockId, done, taskId: null, color: null });
  const day = { date: '2026-12-24', label: 'Today', focus: [{ title: 'F', done: true, taskId: null }], due: [], blocks: [block('a', 9, true), block('b', 10), block('c', 14)] };
  const mark = (date, hour) => w.run(`WidgetView.highlight(${JSON.stringify(day)}, { date: '${date}', hour: ${hour} })`);
  eq([mark('2026-12-24', 10), mark('2026-12-24', 9), mark('2026-12-24', 11), mark('2026-12-24', 20), mark('2026-12-25', 10)],
    [{ b: 'Now' }, { b: 'Next' }, { c: 'Next' }, {}, {}]);
  eq(w.run(`WidgetView.progress(${JSON.stringify(day)})`), { done: 2, total: 4 });
  eq(w.run('WidgetView.progress({ blocks: [], focus: [] })'), null);
});

await test('DESK-18 quick add goes on your own board, due on the day shown unless the text says otherwise', async () => {
  const { w, board, today, tomorrow, feed } = await person();
  const shared = w.ProjectManager.create({ name: 'Team', scope: 'shared' }).project;
  w.ProjectManager.setActive(shared.id);
  const mine = w.ProjectManager.getPersonal()[0];
  const add = (text, day = tomorrow) => w.run('WidgetFeed').quickAdd({ requestId: 'r1', day, text });
  const r = add('Call the bank !high');
  eq([r.id, r.ok, r.msg.startsWith('Added to ' + mine.name)], ['r1', true, true]);
  const made = w.TaskManager.getAll().find(t => t.title === 'Call the bank');
  eq([made.projectId, made.dueDate, made.priority, made.status], [mine.id, tomorrow, 'high', 'todo']);
  eq(feed().days[1].due.map(t => t.title), ['Call the bank'], 'the widget would not show it');
  add('Pay rent today');
  eq(w.TaskManager.getAll().find(t => t.title === 'Pay rent').dueDate, today);
  eq(w.TaskManager.getByProject(shared.id).length, 0, 'added to a shared board');
  const count = w.TaskManager.getAll().length;
  ok(!add('!high').ok && w.TaskManager.getAll().length === count, 'a task without a title was added');
  await w.AuthManager.logout();
  eq([add('Sneak in').ok, w.DataStore.all('tasks').length], [false, count], 'added while signed out');
  ok(board);
});

await test('DESK-19 what the widget sends is what Rust accepts, and a reply travels with a feed only once', async () => {
  const js = read('desktop/web/widget.js');
  const rust = read('desktop/src-tauri/src/widget.rs');
  const sent = [...js.matchAll(/kind: '([a-z-]+)'/g)].map(m => m[1]).sort();
  const known = rust.slice(rust.indexOf('pub enum Action'), rust.indexOf('impl Action')).match(/^    [A-Z]\w+(?= \{)/gm)
    .map(n => n.trim().replace(/(?!^)([A-Z])/g, '-$1').toLowerCase()).sort();
  eq(sent, known, 'the widget and Rust disagree on the actions');
  ok(/deny_unknown_fields/.test(rust), 'unknown fields are let through');
  const max = rust.match(/MAX_QUICK_ADD_CHARS: usize = (\d+)/)[1];
  ok(read('desktop/web/widget.html').includes(`maxlength="${max}"`), 'the field and Rust have different limits');
  const bridge = read('desktop/web/bridge.js');
  const at = bridge.indexOf('lastFeed = feed;');
  ok(at > 0 && at < bridge.indexOf('...JSON.parse(feed), reply'), 'the reply became part of the remembered feed');
});

/* ═════════ W3. Desktop build and permissions ═════════ */
group('W3. Desktop build and permissions');

await test('DESK-9 the desktop build adds the bridge; the website never ships it', async () => {
  execFileSync(process.execPath, ['desktop/build-web.mjs'], { cwd: ROOT, stdio: 'pipe' });
  const built = read('desktop/dist/index.html');
  const app = built.indexOf('js/app.js');
  ok(app > 0 && built.indexOf('desktop/widget-feed.js') > app && built.indexOf('desktop/bridge.js') > app, 'desktop scripts missing or before app.js');
  ok(built.includes('desktop/desktop.css'), 'desktop stylesheet missing');
  ok(!read('index.html').includes('desktop/'), 'the website loads desktop files');
  ['desktop/widget.html', 'desktop/widget.js', 'js/theme.js', 'css/style.css', 'logokanban.png'].forEach(f => ok(existsSync(ROOT + 'desktop/dist/' + f), `${f} missing`));
  ['tests', 'desktop/src-tauri', 'firestore.rules'].forEach(f => ok(!existsSync(ROOT + 'desktop/dist/' + f), `${f} shipped in the app`));
});

const kebab = name => `allow-${name.replace(/_/g, '-')}`;
const invokes = file => [...new Set([...read(file).matchAll(/invoke\('([a-z_]+)'/g)].map(m => m[1]))].sort();
const capability = name => JSON.parse(read(`desktop/src-tauri/capabilities/${name}.json`));

await test('DESK-10 every command a page calls is declared in Rust and granted to that window only', async () => {
  const declared = [...read('desktop/src-tauri/build.rs').matchAll(/"([a-z_]+)"/g)].map(m => m[1]);
  const handler = read('desktop/src-tauri/src/lib.rs').match(/generate_handler!\[([^\]]+)\]/)[1];
  const pages = { main: invokes('desktop/web/bridge.js'), widget: invokes('desktop/web/widget.js') };
  for (const [win, cmds] of Object.entries(pages)) {
    const granted = capability(win).permissions;
    eq(capability(win).windows, [win], `${win} capability covers other windows`);
    cmds.forEach(c => {
      ok(declared.includes(c), `${c} is not declared in build.rs`);
      ok(handler.includes(c), `${c} is not registered in generate_handler!`);
      ok(granted.includes(kebab(c)), `${win} calls ${c} without permission`);
    });
    const appGrants = granted.filter(p => p.startsWith('allow-')).sort();
    eq(appGrants, cmds.map(kebab).sort(), `${win} is granted commands it never calls`);
  }
  const widget = capability('widget').permissions;
  ok(!widget.includes('core:default') && !widget.some(p => p.startsWith('notification')), 'the widget has broad permissions');
});

await test('DESK-11 the app window uses the same CSP as the website, plus Tauri IPC', async () => {
  const conf = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
  const tauri = conf.app.security.csp;
  const web = Object.fromEntries(JSON.parse(read('vercel.json')).headers[0].headers
    .find(h => h.key === 'Content-Security-Policy').value.split(';').map(s => s.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  for (const [directive, sources] of Object.entries(web)) {
    if (directive === 'frame-ancestors') continue; // not applicable to an app window
    const mine = (tauri[directive] || '').split(/\s+/);
    sources.forEach(s => ok(mine.includes(s), `${directive} lacks ${s}`));
  }
  ok(tauri['connect-src'].includes('ipc:') && tauri['connect-src'].includes('http://ipc.localhost'), 'IPC blocked');
  ok(!/unsafe-eval/.test(tauri['script-src']) && !/unsafe-inline/.test(tauri['script-src']), 'scripts may run inline');
  eq(conf.app.windows.map(w => w.label), ['main']);
  eq(conf.app.withGlobalTauri, true);
});

await test('DESK-12 window work never runs in a synchronous command or on the tray\'s main thread', async () => {
  // A sync command runs on the main thread; creating a WebView2 window there freezes the app on Windows.
  const lib = read('desktop/src-tauri/src/lib.rs');
  const touchesWindows = /show_main_window|toggle_widget|set_widget_visible|widget_window|get_webview_window|set_always_on/;
  const commands = lib.split('#[tauri::command]').slice(1).map(chunk => {
    const head = chunk.match(/^\s*(async\s+)?fn\s+(\w+)/);
    return { name: head[2], async: !!head[1], body: chunk.slice(0, chunk.indexOf('\n}\n')) };
  });
  ok(commands.length >= 5, 'commands not found in lib.rs');
  commands.filter(c => touchesWindows.test(c.body))
    .forEach(c => ok(c.async, `${c.name} works with windows but is not async`));
  ok(commands.some(c => c.name === 'widget_toggle' && c.async), 'widget_toggle must be async');
  const trayArm = lib.match(/"widget" => \{([\s\S]*?)\n            \}/);
  ok(trayArm && /async_runtime::spawn/.test(trayArm[1]), 'the tray toggles the widget on the main thread');
});

await test('DESK-13 pin modes: one change at a time, in click order, settled synchronously', async () => {
  // tao's z-order calls are asynchronous and Windows can drop one; parallel changes can interleave.
  const lib = read('desktop/src-tauri/src/lib.rs');
  const setMode = lib.slice(lib.indexOf('async fn widget_set_mode'), lib.indexOf('\n}\n', lib.indexOf('async fn widget_set_mode')));
  ok(/LAYER_LOCK\.lock\(\)/.test(setMode), 'widget_set_mode does not take the layer lock');
  ok(/settle_layer\(&w, mode\)\s*$/.test(setMode.trim()), 'widget_set_mode does not end by settling the layer');
  ok(setMode.indexOf('set_always_on_bottom(false)') < setMode.indexOf('set_always_on_top(true)'), 'the desktop layer is not cleared before pinning');
  ok(/fn settle_layer[\s\S]*?SetWindowPos\(hwnd, mode\.insert_after\(\)/.test(lib), 'settle_layer does not call SetWindowPos');
  const flags = lib.match(/let flags = ([^;]+);/);
  ok(flags && !/ASYNC|0x4000/.test(flags[1]), 'settle_layer must be synchronous');

  const js = read('desktop/web/widget.js');
  eq([...js.matchAll(/invoke\('widget_set_mode'/g)].length, 1, 'widget_set_mode is called outside the queue');
  ok(/layerQueue = layerQueue\.then\(\(\) => invoke\('widget_set_mode'/.test(js), 'mode changes are not queued');
  eq([...js.matchAll(/applyMode\(mode\)/g)].length, 2, 'start-up and the mode button should both use the queue');
});

await test('DESK-14 drag and drop reaches the page: the app window turns off Tauri\'s file-drop handler', async () => {
  // On Windows, Tauri replaces WebView2's drag and drop with its own file-drop handler unless
  // dragDropEnabled is false: a dragged card then never gets a dragover or drop, so it can't
  // be dropped on another column (or a task on the day planner).
  const dropping = readdirSync(ROOT + 'js').filter(f => /addEventListener\('drop'/.test(read('js/' + f)));
  ok(dropping.includes('board.js') && dropping.includes('planner.js'), `expected HTML5 drop handlers in board.js and planner.js, found ${dropping}`);
  const conf = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
  eq(conf.app.windows.find(w => w.label === 'main').dragDropEnabled, false, 'the app window must set "dragDropEnabled": false');
});

await test('DESK-15 "on the desktop" belongs to the desktop: owned by it, kept just above it, and stays on Win+D', async () => {
  // Without the desktop as owner, Win+D (Show desktop) brings the desktop over the widget and hides it.
  const lib = read('desktop/src-tauri/src/lib.rs');
  const setMode = lib.slice(lib.indexOf('async fn widget_set_mode'), lib.indexOf('\n}\n', lib.indexOf('async fn widget_set_mode')));
  const leave = setMode.indexOf('on_desktop(&w, false)');
  const enter = setMode.indexOf('on_desktop(&w, true)');
  ok(leave >= 0 && leave < setMode.indexOf('set_always_on_top(true)'), 'the widget must leave the desktop before it is pinned on top');
  ok(/if mode\.on_desktop\(\) \{\s*on_desktop\(&w, true\)\?;/.test(setMode), 'desktop mode must put the widget on the desktop');
  ok(enter > setMode.indexOf('set_always_on_bottom(true)') && enter < setMode.indexOf('settle_layer('), 'the widget goes on the desktop after its flags and before it is settled');

  const layer = read('desktop/src-tauri/src/desktop_layer.rs');
  ok(layer.includes('"Progman\\0"'), 'the owner must be the desktop window (Progman)');
  ok(/SetWindowLongPtrW\(hwnd, GWLP_HWNDPARENT, desktop as isize\)/.test(layer), 'the widget is not given the desktop as its owner');
  ok(/SetWindowLongPtrW\(hwnd, GWLP_HWNDPARENT, 0\)/.test(layer), 'leaving the desktop must clear the owner');
  ok(/SetWinEventHook\(\s*EVENT_SYSTEM_FOREGROUND/.test(layer), 'no foreground hook: Show desktop can leave the widget above other windows');
  ok(/std::thread::spawn\(watch_foreground\)/.test(layer) && /GetMessageW/.test(layer), 'the hook needs a thread of its own that waits for messages');
  const onForeground = layer.slice(layer.indexOf('fn on_foreground'));
  ok(/desktop_window\(\)/.test(onForeground) && /tie\(widget, desktop\)/.test(onForeground), 'the hook must tie the widget to the current desktop window (Explorer can restart)');
  const sink = layer.match(/const SINK: u32 = ([^;]+);/);
  ok(sink && !/ASYNC/.test(sink[1]) && /HWND_BOTTOM/.test(layer), 'the widget must be put back down synchronously, with HWND_BOTTOM');
});

/* ═════════ W4. Quiet hours and the desktop bridge ═════════ */
group('W4. Quiet hours and the desktop bridge');

await test('DESK-16 while quiet, your own reminder reaches the desktop bridge and the overdue one does not', async () => {
  const { w, board } = await person();
  const toBridge = [];
  w.NotificationManager.onToast(t => toBridge.push(t));
  w.QuietHours.save({ focusUntil: new Date(Date.now() + 3600000).toISOString() });
  w.TaskManager.create({ projectId: board.id, title: 'Call the bank', dueDate: '2026-12-20', reminder: new Date().toISOString() });
  w.TaskManager.create({ projectId: board.id, title: 'Pay tax', dueDate: '2020-01-01' });
  w.NotificationManager.startReminderChecker();
  w.NotificationManager.stopReminderChecker();
  eq(toBridge.filter(t => t.type === 'reminder').map(t => t.message), ['Reminder: "Call the bank"'], 'the bridge got the wrong reminders');
  const system = read('desktop/web/bridge.js').match(/SYSTEM_TYPES = new Set\(\[([^\]]*)\]\)/);
  ok(system && /'reminder'/.test(system[1]), 'the bridge would not pass a reminder to Windows');
});

await test('DESK-20 links open in the person\'s own browser: only http(s), and never as a window of the app', async () => {
  // Without a new-window handler, Tauri drops the click on a target="_blank" link without a word.
  const lib = read('desktop/src-tauri/src/lib.rs');
  const conf = JSON.parse(read('desktop/src-tauri/tauri.conf.json')).app.windows.find(w => w.label === 'main');
  eq(conf.create, false, 'Tauri would make the window itself, without the handler');
  const handler = lib.match(/\.on_new_window\(([\s\S]*?)\n\s*\}\)/);
  ok(handler && /links::open\(/.test(handler[1]) && /NewWindowResponse::Deny/.test(handler[1]), 'the app window does not hand links to the browser');
  ok(!/NewWindowResponse::(Allow|Create)/.test(lib), 'a link may open a window of the app');
  const links = read('desktop/src-tauri/src/links.rs');
  ok(/pub fn open[\s\S]*?if !is_web_address\(url\)[\s\S]*?return/.test(links), 'an address is opened without a check');
});

process.exit(summary() ? 1 : 0);
