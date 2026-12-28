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
  const { w, board, today, task, feed } = await person();
  const t = task('Ship it', today);
  const r = w.PersonalPlanner.addTaskToDay(t.id, today, 10, { silent: true });
  const plan = w.PersonalPlanner.getPlan(today);
  w.DataStore.put('plans', { ...plan, top: [{ taskId: t.id, text: '', done: false }, { taskId: null, text: 'Gym', done: true }, null] });
  const blockId = plan.blocks[0].id;
  ok(w.PersonalPlanner.setBlockDone(today, blockId, true).ok, 'tick refused');
  ok(!w.PersonalPlanner.setBlockDone(today, blockId, true).ok, 'ticking twice reported a change');
  ok(!w.PersonalPlanner.setBlockDone(today, 'missing', true).ok, 'unknown block accepted');
  const d0 = feed().days[0];
  eq(d0.focus, [{ slot: 0, title: 'Ship it', done: false, taskId: t.id, board: board.id }, { slot: 1, title: 'Gym', done: true, taskId: null, board: null }]);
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

await test('DESK-21 ticking a Top 3 item: only the item the widget showed, only in your own plan', async () => {
  const { w, today, task } = await person();
  const t = task('Ship it', today);
  const setTop = top => w.DataStore.put('plans', { ...w.PersonalPlanner.getPlan(today), top });
  const tick = (slot, title, done = true) => w.PersonalPlanner.setFocusDone(today, slot, title, done).ok;
  const ticks = () => w.PersonalPlanner.getPlan(today).top.map(s => !!(s && s.done));
  setTop([null, { taskId: t.id, text: 'Old name', done: false }, { taskId: null, text: 'Gym', done: false }]);
  ok(tick(1, 'Ship it') && tick(2, 'Gym'), 'a tick was refused');
  eq(ticks(), [false, true, true]);
  ok(!tick(1, 'Ship it'), 'ticking twice reported a change');
  ok(tick(1, 'Ship it', false), 'untick refused');
  setTop([null, { taskId: null, text: 'Something else', done: false }, null]);
  ok(!tick(1, 'Ship it') && !tick(0, '') && !tick(2, 'Gym') && !tick(9, 'Gym'), 'a tick landed on another item');
  eq(ticks(), [false, false, false]);
  const plans = w.DataStore.all('plans').length;
  await w.AuthManager.logout();
  ok(!tick(1, 'Something else') && w.DataStore.all('plans').length === plans, 'ticked while signed out');
});

await test('DESK-22 the feed names your boards, and says which board each item is from', async () => {
  const { w, board, today, task, feed } = await person();
  const planned = task('Call bank', today);
  w.PersonalPlanner.addTaskToDay(planned.id, today, 9, { silent: true });
  w.DataStore.put('plans', { ...w.PersonalPlanner.getPlan(today), blocks: [...w.PersonalPlanner.getPlan(today).blocks, { id: 'free', hour: 10, title: 'Lunch', taskId: null, done: false }] });
  task('Pay rent', today);
  const f = feed();
  eq(f.boards.map(b => [b.id, b.name]), w.ProjectManager.getVisible().map(p => [p.id, p.name]));
  ok(f.boards.some(b => b.id === board.id && b.name === 'Mine'), 'my board is not listed');
  eq(f.days[0].blocks.map(b => b.board), [board.id, null], 'blocks have the wrong board');
  eq(f.days[0].due.map(t => t.board), [board.id], 'due tasks have the wrong board');
  // Someone else's boards are not named.
  await signUp(w, 'Zoe Other', 'zoe@t.io');
  ok(!JSON.stringify(feed()).includes(board.id), 'another person\'s board is in the feed');
});

await test('DESK-30 a finished task is done in the widget too: not "Now", not "Up next", and its box is locked', async () => {
  const { w, today, task, feed } = await person();
  const [a, b] = [task('Finished work', today), task('Open work', today)];
  w.PersonalPlanner.addTaskToDay(a.id, today, 9, { silent: true });
  w.PersonalPlanner.addTaskToDay(b.id, today, 10, { silent: true });
  w.DataStore.put('plans', { ...w.PersonalPlanner.getPlan(today), top: [{ taskId: a.id, text: '', done: false }, { taskId: b.id, text: '', done: false }, null] });
  w.TaskManager.moveTask(a.id, 'done');
  const f = feed();
  eq(f.days[0].blocks.map(x => [x.title, x.done]), [['Finished work', true], ['Open work', false]]);
  eq(f.days[0].focus.map(x => [x.title, x.done]), [['Finished work', true], ['Open work', false]]);
  eq(f.days[0].counts, { blocks: 2, done: 1, due: 0 });
  const view = (call, hour) => w.run(`WidgetView.${call.replace('NOW', `{ date: '${today}', hour: ${hour}, minute: 0 }`)}`);
  const up = view('upNext(WidgetFeed.build(), NOW)', 9);
  eq([up.label, up.item.title], ['Up next', 'Open work']);
  const boxes = view(`body(WidgetFeed.build(), 'today', NOW)`, 9).match(/<input type="checkbox"[^>]*>/g);
  eq(boxes.map(x => [/ checked/.test(x), / disabled/.test(x)]), [[true, true], [false, false], [true, true], [false, false]]);
  // One ticked by hand can still be unticked.
  w.PersonalPlanner.setBlockDone(today, f.days[0].blocks[1].id, true);
  ok(!/ disabled/.test(view(`body(WidgetFeed.build(), 'today', NOW)`, 9).match(/<input type="checkbox" data-block[^>]*>/g)[1]), 'a ticked block is locked');
  eq(w.PersonalPlanner.getPlan(today).blocks[0].done, false, 'the plan itself was changed');
});

/* ═════════ W2. Widget view ═════════ */
group('W2. Widget view');

const sampleFeed = {
  version: 1, signedIn: true, user: { name: 'Pia' }, today: '2026-12-07',
  days: [
    { date: '2026-12-07', label: 'Today', focus: [{ slot: 0, title: 'Ship <b>it</b> "now"', done: false, taskId: 't1' }],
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
  ok(!html.includes('<b>') && html.includes('data-title="Ship &lt;b&gt;it&lt;/b&gt; &quot;now&quot;"'), 'focus title not escaped');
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
  eq(w.run('WidgetView.validTab("evil")'), 'today');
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

/** A feed of two days: blocks as [id, hour, done, board], Top 3 as [title, done, board], due as [title, board]. */
const makeFeed = ({ blocks = [], focus = [], due = [], tomorrow = [] }) => {
  const list = rows => rows.map(([id, hour, done = false, board = null]) => ({ id, hour, time: `${String(hour).padStart(2, '0')}:00`, title: id, done, taskId: null, color: null, board }));
  return {
    version: 1, signedIn: true, user: { name: 'Pia' }, today: '2026-12-24', boards: [{ id: 'b1', name: 'Finance' }, { id: 'b2', name: 'Home' }],
    days: [
      { date: '2026-12-24', label: 'Today', blocks: list(blocks), focus: focus.map(([title, done = false, board = null], slot) => ({ slot, title, done, board, taskId: null })),
        due: due.map(([title, board = 'b1']) => ({ taskId: title, title, priority: 'high', overdue: false, color: '#22c55e', board })) },
      { date: '2026-12-25', label: 'Tomorrow', blocks: list(tomorrow), focus: [], due: [] }]
  };
};
const settings = extra => ({ kind: 'day', mode: 'top', board: null, colour: 'teal', opacity: 100, show: { focus: true, schedule: true, due: true }, ...extra });

await test('DESK-23 the layout follows the real size of the window, not a name', async () => {
  const w = newWorld(DESKTOP);
  const layout = (width, height) => w.run(`WidgetView.layout(${width}, ${height})`);
  eq([layout(170, 170), layout(356, 170), layout(356, 372), layout(340, 470), layout(700, 420), layout(200, 600), layout(900, 200)],
    ['small', 'medium', 'large', 'large', 'wide', 'small', 'medium']);
});

await test('DESK-24 what does not fit goes in this order: done, then the last open ones; "Now" and "Next" stay longest', async () => {
  const w = newWorld(DESKTOP);
  const rows = [{ done: false }, { done: true }, { done: false, mark: true }, { done: true }, { done: false }];
  eq(w.run(`WidgetView.dropOrder(${JSON.stringify(rows)})`), [1, 3, 4, 0, 2]);
});

await test('DESK-25 board and parts: only what was chosen; a board that is gone means every board', async () => {
  const w = newWorld(DESKTOP);
  const feed = makeFeed({ blocks: [['Budget', 9, false, 'b1'], ['Lunch', 12], ['Tidy', 18, false, 'b2']], focus: [['Gym'], ['Report', false, 'b1']], due: [['Tax', 'b1'], ['Rent', 'b2']] });
  const seen = s => { const [d] = w.run(`WidgetView.filterFeed(${JSON.stringify(feed)}, ${JSON.stringify(settings(s))})`).days; return [d.blocks, d.focus, d.due].map(l => l.map(x => x.title)); };
  const all = [['Budget', 'Lunch', 'Tidy'], ['Gym', 'Report'], ['Tax', 'Rent']];
  eq(seen({}), all);
  eq(seen({ board: 'b1' }), [['Budget'], ['Report'], ['Tax']]);
  eq(seen({ board: 'deleted' }), all);
  eq(seen({ show: { focus: false, schedule: true, due: false } }), [all[0], [], []]);
  eq(seen({ kind: 'due', show: { focus: false, schedule: true, due: false } }), all, 'parts are for a Day widget only');
  eq(w.run(`[WidgetView.boardName(${JSON.stringify(feed)}, 'b2'), WidgetView.boardName(${JSON.stringify(feed)}, 'deleted'), WidgetView.boardName(null, 'b2')]`), ['Home', '', '']);
  eq(w.run(`WidgetView.filterFeed({ version: 1, signedIn: false, days: [] }, ${JSON.stringify(settings())}).days`), [], 'signed out');
});

await test('DESK-26 Up next: now, next, still open, Top 3, due, and tomorrow once today is done', async () => {
  const w = newWorld(DESKTOP);
  const next = (parts, hour, minute = 0) => {
    const n = w.run(`WidgetView.upNext(${JSON.stringify(makeFeed(parts))}, { date: '2026-12-24', hour: ${hour}, minute: ${minute} })`);
    return n && [n.label, n.item.title, n.when];
  };
  const day = { blocks: [['A', 9, true], ['B', 10], ['C', 14]], focus: [['Done', true], ['F']], due: [['D']], tomorrow: [['T', 8]] };
  eq(next(day, 10, 35), ['Now', 'B', '25 min left']);
  eq(next(day, 9, 35), ['Up next', 'B', 'in 25 min']);
  eq(next(day, 11, 55), ['Up next', 'C', 'in 2 h 5 min']);
  eq(next(day, 12, 0), ['Up next', 'C', 'in 2 h']);
  eq(next(day, 15), ['Still open', 'C', '']);
  eq(next({ ...day, blocks: [['A', 9, true]] }, 15), ['Top 3', 'F', '']);
  eq(next({ due: [['D']], tomorrow: [['T', 8]] }, 15), ['Due today', 'D', '']);
  eq(next({ blocks: [['A', 9, true]], tomorrow: [['T', 8]] }, 15), ['Tomorrow', 'T', '']);
  eq(next({}, 15), null);
  const html = parts => w.run(`WidgetView.nextHtml(${JSON.stringify(makeFeed(parts))}, { date: '2026-12-24', hour: 15, minute: 0 })`);
  ok(html({ due: [['D']] }).includes('data-open-task="D"') && !html({ due: [['D']] }).includes('checkbox'), 'a company task could be ticked past its approval');
  ok(!html({ tomorrow: [['T', 8]] }).includes('checkbox'), 'tomorrow can be ticked today');
  ok(html({ focus: [['F']] }).includes('data-focus="0"') && html({ blocks: [['B', 15]] }).includes('data-block="B"'), 'no tick box');
  ok(html({ blocks: [['<img src=x>', 15]] }).includes('&lt;img') , 'title not escaped');
  ok(html({}).includes('Nothing planned') && html({ blocks: [['A', 9, true]] }).includes('All done'), 'empty texts missing');
});

await test('DESK-28 four kinds: Up next with what follows, the Top 3, what is due; a small Day is Up next', async () => {
  const w = newWorld(DESKTOP);
  eq(w.run(`[['day', 'small'], ['day', 'medium'], ['next', 'large'], ['focus', 'small'], ['due', 'wide']].map(a => WidgetView.view(...a))`), ['next', 'day', 'next', 'focus', 'due']);
  const parts = { blocks: [['A', 9, true], ['<b>', 10, false, 'b1'], ['C', 14, true], ['D & E', 16]], focus: [['F'], ['G', true]], due: [['Tax'], ['Rent', 'b2']] };
  const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const wide = (p, hour) => w.run(`WidgetView.nextHtml(${JSON.stringify(makeFeed(p))}, { date: '2026-12-24', hour: ${hour}, minute: 0 }, true)`);
  eq(text(wide(parts, 9)), '10:00 &lt;b&gt; Finance Then 16:00 · D &amp; E', 'the board, and the next open block');
  eq(text(wide({ ...parts, blocks: [['A', 9]] }, 9)), '09:00 A +3 more today');
  eq(text(wide({ blocks: [['A', 9]] }, 9)), '09:00 A');
  eq(text(wide({ blocks: [['A', 9, true]], tomorrow: [['T', 8], ['U', 9]] }, 12)), '08:00 T Then 09:00 · U');
  eq(text(wide({}, 9)), 'Nothing planned for today.');
  const list = (view, p) => w.run(`WidgetView.listHtml('${view}', ${JSON.stringify(makeFeed(p).days[0])})`);
  eq([text(list('focus', parts)), text(list('due', parts))], ['F G', 'Tax high Rent high']);
  ok(list('focus', parts).includes('data-focus="1"') && !list('due', parts).includes('checkbox'), 'the Top 3 is ticked here; a company task never');
  ok(text(list('focus', {})).includes('Nothing in your Top 3') && text(list('due', {})).includes('Nothing is due'), 'empty texts missing');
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
  const sent = [...js.replace(/const DEFAULTS = .*/, '').matchAll(/kind: '([a-z-]+)'/g)].map(m => m[1]).sort();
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
  const labels = read('desktop/src-tauri/src/settings.rs').match(/LABELS: \[&str; \d\] = \[([^\]]+)\]/)[1].match(/[\w-]+/g);
  eq(labels.length, 4);
  for (const [win, cmds] of Object.entries(pages)) {
    const granted = capability(win).permissions;
    eq(capability(win).windows, win === 'widget' ? labels : [win], `${win} capability covers other windows, or not every widget`);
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
  const touchesWindows = /show_main_window|toggle_widgets|set_widgets_visible|open_widget|add_widget|remove_widget|get_webview_window|set_always_on|set_layer|configure\(|popup_menu/;
  const commands = lib.split('#[tauri::command]').slice(1).map(chunk => {
    const head = chunk.match(/^\s*(async\s+)?fn\s+(\w+)/);
    return { name: head[2], async: !!head[1], body: chunk.slice(0, chunk.indexOf('\n}\n')) };
  });
  ok(commands.length >= 7, 'commands not found in lib.rs');
  commands.filter(c => touchesWindows.test(c.body))
    .forEach(c => ok(c.async, `${c.name} works with windows but is not async`));
  ok(commands.some(c => c.name === 'widget_toggle' && c.async), 'widget_toggle must be async');
  const trayArm = lib.match(/"widget" => \{([\s\S]*?)\n            \}/);
  ok(trayArm && /async_runtime::spawn/.test(trayArm[1]), 'the tray toggles the widget on the main thread');
});

/** The body of a Rust function in lib.rs. */
const rustFn = (lib, name) => { const at = lib.indexOf(`fn ${name}(`); return at < 0 ? '' : lib.slice(at, lib.indexOf('\n}\n', at)); };

await test('DESK-13 positions: one change at a time, in click order, settled synchronously', async () => {
  // tao's z-order calls are asynchronous and Windows can drop one; parallel changes can interleave.
  const lib = read('desktop/src-tauri/src/lib.rs');
  const setLayer = rustFn(lib, 'set_layer');
  ok(/settle_layer\(w, mode\)\s*$/.test(setLayer.trim()), 'set_layer does not end by settling the layer');
  ok(setLayer.indexOf('set_always_on_bottom(false)') < setLayer.indexOf('set_always_on_top(true)'), 'the desktop layer is not cleared before pinning');
  const takesLockFirst = (caller, before) => {
    const body = rustFn(lib, caller);
    ok(body.indexOf('widget_lock()?') >= 0 && body.indexOf('widget_lock()?') < body.indexOf(before), `${caller} does not take the widget lock before ${before}`);
  };
  takesLockFirst('configure', 'set_layer(');
  ['add_widget', 'set_widgets_visible'].forEach(caller => takesLockFirst(caller, 'open_widget('));
  takesLockFirst('remove_widget', 'close_widget(');
  const callers = name => [...lib.matchAll(new RegExp(`(?<!fn )\\b${name}\\(`, 'g'))].length;
  eq([callers('set_layer'), callers('open_widget'), callers('close_widget')], [2, 2, 2], 'a caller this test does not check');
  ok(!/widget_lock\(\)\?/.test(rustFn(lib, 'open_widget')), 'open_widget waits for the lock its caller holds');
  ok(/None if visible => open_widget/.test(rustFn(lib, 'set_widgets_visible')), 'a widget made hidden would never get its saved position');
  ok(/fn settle_layer[\s\S]*?SetWindowPos\(hwnd, mode\.insert_after\(\)/.test(lib), 'settle_layer does not call SetWindowPos');
  const flags = lib.match(/let flags = ([^;]+);/);
  ok(flags && !/ASYNC|0x4000/.test(flags[1]), 'settle_layer must be synchronous');

  const js = read('desktop/web/widget.js');
  eq([...js.matchAll(/invoke\('widget_configure'/g)].length, 1, 'widget_configure is called outside the queue');
  ok(/changes = changes\.then\(\(\) => invoke\('widget_configure'/.test(js), 'changes are not queued');
});

await test('DESK-27 the widget menu and the page change settings through one checked place, off the main thread', async () => {
  const lib = read('desktop/src-tauri/src/lib.rs');
  ok(/configure\(&window, &change\)/.test(rustFn(lib, 'widget_configure')) && /configure\(&w, &change\)/.test(rustFn(lib, 'menu_choice')), 'two ways to change the settings');
  ok(/async_runtime::spawn/.test(rustFn(lib, 'menu_choice')), 'a menu choice works with windows on the main thread');
  const rust = read('desktop/src-tauri/src/settings.rs');
  ok(/deny_unknown_fields\)\]\npub struct Change/.test(rust), 'unknown settings are let through');
  // Every colour and opacity Rust accepts has its look in the stylesheet.
  const css = read('desktop/web/widget.css');
  const colours = rust.slice(rust.indexOf('pub enum Colour')).match(/\{([\s\S]*?)\}/)[1].match(/[A-Z]\w+/g).map(c => c.toLowerCase());
  eq(colours, ['teal', 'blue', 'purple', 'amber']);
  colours.slice(1).forEach(c => eq([...css.matchAll(new RegExp(`data-colour="${c}"`, 'g'))].length, 2, `${c} needs a light and a dark version`));
  const opacities = rust.match(/OPACITIES: \[u8; \d\] = \[([^\]]+)\]/)[1].split(',').map(n => n.trim());
  opacities.slice(1).forEach(o => ok(css.includes(`data-opacity="${o}"`), `opacity ${o} has no look`));
});

await test('DESK-29 several widgets: each hears only its own events, and one that is removed lets go of the desktop', async () => {
  // A page's listen() without a target also gets what Rust sends to another window: a colour chosen for one would change all.
  const js = read('desktop/web/widget.js');
  eq([...js.matchAll(/event\.listen\(/g)].length, 1, 'an event is listened to past the target');
  ok(/tauri\.event\.listen\(name, fn, \{ target: me \}\)/.test(js) && /me = tauri\.window \? tauri\.window\.getCurrentWindow\(\)\.label/.test(js), 'the widget listens without a target');
  const lib = read('desktop/src-tauri/src/lib.rs');
  ok(/LABELS\.iter\(\)\.map\(\|label\| app\.emit_to\(\*label, FEED_EVENT/.test(rustFn(lib, 'widget_publish')), 'the feed does not go to every widget');
  const close = rustFn(lib, 'close_widget');
  ok(close.indexOf('on_desktop(w, false)') >= 0 && close.indexOf('on_desktop(w, false)') < close.indexOf('w.destroy()'), 'the desktop would keep a window that is gone');
  // The plugin locks its list while it asks the main thread for sizes: from any other thread that can hang the app.
  ok(/run_on_main_thread\(move \|\| \{\s*if let Err\(why\) = handle\.save_window_state/.test(rustFn(lib, 'remember_places')), 'window places are saved off the main thread');
  eq([...lib.matchAll(/\.save_window_state\(/g)].length, 1);
  // Each has a tab of its own, though they share one storage.
  ok(/TAB_KEY = me === 'widget' \? 'vertex_widget_tab' : `vertex_widget_tab:\$\{me\}`/.test(js), 'the widgets share one tab');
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
  const setMode = rustFn(lib, 'set_layer');
  const leave = setMode.indexOf('on_desktop(w, false)');
  const enter = setMode.indexOf('on_desktop(w, true)');
  ok(leave >= 0 && leave < setMode.indexOf('set_always_on_top(true)'), 'the widget must leave the desktop before it is pinned on top');
  ok(/if mode\.on_desktop\(\) \{\s*on_desktop\(w, true\)\?;/.test(setMode), 'desktop mode must put the widget on the desktop');
  ok(enter > setMode.indexOf('set_always_on_bottom(true)') && enter < setMode.indexOf('settle_layer('), 'the widget goes on the desktop after its flags and before it is settled');

  const layer = read('desktop/src-tauri/src/desktop_layer.rs');
  ok(layer.includes('"Progman\\0"'), 'the owner must be the desktop window (Progman)');
  ok(/SetWindowLongPtrW\(hwnd, GWLP_HWNDPARENT, desktop as isize\)/.test(layer), 'the widget is not given the desktop as its owner');
  ok(/SetWindowLongPtrW\(hwnd, GWLP_HWNDPARENT, 0\)/.test(layer), 'leaving the desktop must clear the owner');
  ok(/SetWinEventHook\(\s*EVENT_SYSTEM_FOREGROUND/.test(layer), 'no foreground hook: Show desktop can leave the widget above other windows');
  ok(/std::thread::spawn\(watch_foreground\)/.test(layer) && /GetMessageW/.test(layer), 'the hook needs a thread of its own that waits for messages');
  ok(/static ON_DESKTOP: \[AtomicIsize; super::settings::LABELS\.len\(\)\]/.test(layer), 'there is not a place for every widget');
  const onForeground = layer.slice(layer.indexOf('fn on_foreground'));
  ok(/for place in &ON_DESKTOP/.test(onForeground), 'only one widget is put back');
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
