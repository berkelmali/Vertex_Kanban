/*
 * The real app code (js/*.js, cloud mode) against firestore.rules: inviting, joining, answering,
 * revoking and managing boards must all be accepted, so a rule change cannot break the live app.
 * Needs the Firestore emulator on 127.0.0.1:8080 (see tests/README.md).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as firestore from 'firebase/firestore';
import { newWorld } from '../app/harness.mjs';

const rules = readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'demo-vertex-client',
  firestore: { rules, host: '127.0.0.1', port: 8080 }
});
await env.clearFirestore();

let passed = 0;
const failures = [];
async function check(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(name); console.log(`  ✗ ${name}\n      ${String(e.message).split('\n')[0]}`); }
}
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
async function until(fn, label) {
  for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error(`timed out waiting for ${label}`);
}

// The app runs in its own V8 context; the SDK only takes plain objects made in this one.
const plain = v => (v && typeof v === 'object' && !(v instanceof firestore.FieldValue) ? JSON.parse(JSON.stringify(v)) : v);
const fields = data => Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined).map(([k, v]) => [k, plain(v)]));

/** Someone using the app: signed in, live queries running, every refused write recorded. */
async function person(uid, name) {
  await env.withSecurityRulesDisabled(async ctx => {
    const handle = `${uid}.test`;
    await firestore.setDoc(firestore.doc(ctx.firestore(), 'handles', handle), { uid });
    await firestore.setDoc(firestore.doc(ctx.firestore(), 'users', uid), { id: uid, name, handle, avatarColor: null, createdAt: '2026-01-01' });
  });
  const w = newWorld();
  const db = env.authenticatedContext(uid).firestore();
  const writes = [];
  const track = p => { writes.push(p.catch(() => {})); return p; };
  const sdk = {
    'firebase-app': { initializeApp: () => ({}) },
    'firebase-auth': { initializeAuth: () => ({}), signOut: async () => {} },
    'firebase-firestore': {
      ...firestore,
      initializeFirestore: () => db,
      setDoc: (ref, data, options) => track(options ? firestore.setDoc(ref, fields(data), { merge: !!options.merge }) : firestore.setDoc(ref, fields(data))),
      updateDoc: (ref, data) => track(firestore.updateDoc(ref, fields(data))),
      deleteDoc: ref => track(firestore.deleteDoc(ref)),
      arrayUnion: (...items) => firestore.arrayUnion(...items.map(plain)),
      onSnapshot: (target, _options, next, error) => firestore.onSnapshot(target, { includeMetadataChanges: true }, next, error)
    }
  };
  const cloud = w.run('CloudBackend');
  const refused = [];
  w.run('console').warn = () => {};
  await cloud.start({ config: {}, emulator: false }, async module => sdk[module]);
  w.Backend.setActive('cloud');
  w.DataStore.init(cloud.adapter);
  cloud.adapter.onError((message, error) => refused.push(error.code || message));
  await cloud.adapter.connect(uid);
  w.AuthManager.setCloudUser({ uid, email: `${uid}@test.io` });
  /** Waits for every write so far, and fails when the rules refused one. */
  w.saved = async () => {
    for (let n = -1; n !== writes.length;) { n = writes.length; await Promise.all(writes); }
    ok(!refused.length, `the rules refused ${refused.length} write(s) of ${name}: ${refused.splice(0).join(', ')}`);
  };
  w.uid = uid;
  return w;
}
const stored = async (...path) => {
  let data;
  await env.withSecurityRulesDisabled(async ctx => { data = (await firestore.getDoc(firestore.doc(ctx.firestore(), ...path))).data(); });
  return data;
};

const [olga, mert, can, vera] = await Promise.all([person('olga', 'Olga Owner'), person('mert', 'Mert Manager'), person('can', 'Can Employee'), person('vera', 'Vera Viewer')]);
/** What the app does at sign-in and every 30 seconds. */
const finishDeletes = w => { w.ProjectManager.settleDeletes(); return true; };
const worked = (r, what) => { ok(r.ok, `${what}: ${r.msg}`); return r; };

await check('C0 signing in loads your own profile, not the other people who use Vertex', async () => {
  for (const w of [olga, mert, can, vera]) {
    const known = w.DataStore.all('users').map(u => u.id).join();
    ok(known === w.uid, `${w.uid} got ${known}`);
  }
});

console.log('Company');
let org;
await check('C1 found a company and invite by link; a new manager joins with it and the use is counted', async () => {
  org = olga.OrgManager.createOrg('Acme', 'olga').id;
  await olga.saved();
  await until(() => olga.OrgManager.getMember(org, 'olga'), 'the company');
  olga.AuthManager.setActiveOrg(org);
  const link = worked(olga.OrgManager.createInvite(org, { role: 'manager' }), 'link').invite.code;
  await olga.saved();
  worked(await mert.InviteManager.acceptCode(link), 'join');
  await mert.saved();
  mert.AuthManager.setActiveOrg(org);
  const inv = await stored('invites', link);
  ok(inv.uses === 1 && (await stored('members', `${org}_mert`)).role === 'manager', 'not a manager, or the use was not counted');
});
await check('C2 invite by Vertex ID; the person accepts in the app', async () => {
  const { id } = worked(await olga.InviteManager.inviteByHandle('can.test', { type: 'org', orgId: org, role: 'employee' }), 'invite').invite;
  await olga.saved();
  await until(() => can.InviteManager.pendingFor().length, 'the invitation');
  worked(await can.InviteManager.respond(id, true), 'accept');
  await can.saved();
  ok((await stored('invites', id)).status === 'accepted' && await stored('members', `${org}_can`), 'not accepted');
});
await check('C3 an invitation is declined, another cancelled, a link revoked', async () => {
  const invite = async () => worked(await olga.InviteManager.inviteByHandle('vera.test', { type: 'org', orgId: org, role: 'employee' }), 'invite').invite.id;
  const first = await invite();
  await olga.saved();
  await until(() => vera.InviteManager.pendingFor().length, 'the invitation');
  worked(await vera.InviteManager.respond(first, false), 'decline');
  await vera.saved();
  await until(() => olga.DataStore.get('invites', first).status === 'declined', 'the answer');
  const second = await invite();
  await olga.saved();
  worked(olga.InviteManager.revoke(second), 'cancel');
  const link = worked(olga.OrgManager.createInvite(org, { role: 'employee' }), 'link').invite.code;
  await olga.saved();
  worked(olga.InviteManager.revoke(link), 'revoke');
  await olga.saved();
  ok((await stored('invites', second)).status === 'cancelled' && (await stored('invites', link)).revoked, 'still open');
});
await check('C4 a manager makes a company board and deletes it; the owner deletes one after its manager was removed', async () => {
  const make = name => worked(mert.ProjectManager.create({ name, scope: 'org', orgId: org }), 'board').project.id;
  const [a, b] = [make('First'), make('Second')];
  await mert.saved();
  worked(mert.ProjectManager.deleteProject(a), 'delete');
  await mert.saved();
  await until(() => finishDeletes(olga) && !olga.DataStore.get('projects', a), 'the owner\'s app to finish the delete');
  await olga.saved();
  await until(() => olga.ProjectManager.getById(b) && olga.OrgManager.getMember(org, 'mert'), 'the board');
  worked(olga.OrgManager.removeMember(org, 'mert'), 'remove');
  await olga.saved();
  await until(() => olga.DataStore.boardLoaded(b), 'its tasks');
  worked(olga.ProjectManager.deleteProject(b), 'delete by owner');
  await olga.saved();
  ok(!(await stored('projects', a)) && !(await stored('projects', b)) && !(await stored('members', `${org}_mert`)), 'something is left');
});

await check('C6 closing the day with a handover note on a company task; the owner reads it', async () => {
  const board = worked(olga.ProjectManager.create({ name: 'Website', scope: 'org', orgId: org }), 'board').project.id;
  const task = worked(olga.TaskManager.create({ projectId: board, title: 'API', assigneeIds: ['can'] }), 'task').task.id;
  await olga.saved();
  can.AuthManager.setActiveOrg(org);
  await until(() => can.TaskManager.getById(task) && can.DataStore.boardLoaded(board), 'the task');
  const today = can.Utils.dayStr();
  worked(can.PersonalPlanner.addTaskToDay(task, today, 9, { silent: true }), 'plan');
  await can.saved();
  ok(can.PersonalPlanner.handoverTasks(today).length === 1, 'the task is not offered');
  worked(can.PersonalPlanner.rollOver(today, { silent: true }), 'close');
  const r = await can.PersonalPlanner.leaveNotes([{ taskId: task, text: 'API done, test at 11:00' }]);
  ok(r.sent === 1 && !r.failed.length, 'the note was not saved');
  await can.saved();
  const note = () => olga.TaskManager.getComments(task).find(c => c.kind === 'handover');
  await until(note, 'the note at the owner');
  ok(note().text === 'API done, test at 11:00' && note().userId === 'can', 'a different note');
});

console.log('Shared board');
await check('C5 share a personal board: one joins by link, one by Vertex ID; roles change, both leave, it is private again', async () => {
  const board = worked(olga.ProjectManager.create({ name: 'Weekend' }), 'board').project.id;
  worked(olga.TaskManager.create({ projectId: board, title: 'Buy wood' }), 'task');
  const link = worked(olga.InviteManager.createProjectLink(board, 'editor'), 'link').invite.code;
  const direct = worked(await olga.InviteManager.inviteByHandle('vera.test', { type: 'project', projectId: board, role: 'viewer' }), 'invite').invite.id;
  await olga.saved();
  worked(await can.InviteManager.acceptCode(link), 'join by link');
  await can.saved();
  await until(() => can.TaskManager.getByProject(board).length === 1, 'the tasks');
  await until(() => vera.InviteManager.pendingFor().some(i => i.id === direct), 'the invitation');
  worked(await vera.InviteManager.respond(direct, true), 'accept');
  await vera.saved();
  await until(() => olga.ProjectManager.getById(board).members.length === 2, 'both members');
  worked(olga.ProjectManager.setMemberRole(board, 'vera', 'editor'), 'role');
  worked(olga.ProjectManager.removeMember(board, 'vera'), 'remove');
  await olga.saved();
  await until(() => can.ProjectManager.getById(board).members.length === 1, 'the removal');
  worked(can.ProjectManager.leave(board), 'leave');
  await can.saved();
  await until(() => !olga.ProjectManager.getById(board).members.length, 'an empty board');
  worked(olga.ProjectManager.makePrivate(board), 'make private');
  await olga.saved();
  ok((await stored('projects', board)).scope === 'personal' && (await stored('invites', link)).revoked && (await stored('invites', direct)).revoked, 'still shared');
  worked(olga.ProjectManager.deleteProject(board), 'delete');
  await olga.saved();
});

await check('C7 a repeating task on a shared board: editor, assigned viewer and owner finish it; the next one comes each time', async () => {
  const board = worked(olga.ProjectManager.create({ name: 'Flat' }), 'board').project.id;
  const codes = ['editor', 'viewer'].map(role => worked(olga.InviteManager.createProjectLink(board, role), 'link').invite.code);
  await olga.saved();
  worked(await can.InviteManager.acceptCode(codes[0]), 'join');
  worked(await vera.InviteManager.acceptCode(codes[1]), 'join');
  await Promise.all([can.saved(), vera.saved()]);
  await until(() => olga.ProjectManager.getById(board).members.length === 2, 'both members');
  const today = olga.Utils.dayStr();
  const first = worked(olga.TaskManager.create({ projectId: board, title: 'Bins', dueDate: today, repeat: 'weekly', assigneeIds: ['can', 'vera'] }), 'task').task.id;
  await olga.saved();
  const open = w => w.TaskManager.getByProject(board).filter(t => t.status !== 'done');
  const due = weeks => olga.Utils.addDays(today, 7 * weeks);

  await until(() => can.TaskManager.getById(first), 'the task');
  worked(can.TaskManager.moveTask(first, 'done'), 'the editor finishes');
  await can.saved();
  await until(() => open(vera).length === 1 && open(vera)[0].dueDate === due(1), 'the second one');
  const second = open(vera)[0].id;
  worked(vera.TaskManager.moveTask(second, 'done'), 'the viewer finishes');
  await vera.saved();
  await until(() => olga.TaskManager.canRepeatNow(olga.TaskManager.getById(second)), 'the finished one at the owner');
  worked(olga.TaskManager.repeatNow(second), 'the owner opens the next');
  await olga.saved();
  await until(() => open(can).length === 1 && open(can)[0].dueDate === due(2), 'the third one');
  ok((await stored('projects', board, 'tasks', open(can)[0].id)).createdBy === 'olga', 'not stored');
  ok((await stored('projects', board, 'tasks', second)).repeat === '', 'the finished one still repeats');
});

await check('C8 two people finish a repeating task at the same moment: one next task, not two', async () => {
  const board = olga.ProjectManager.getAll().find(p => p.name === 'Flat').id;
  const open = w => w.TaskManager.getByProject(board).filter(t => t.status !== 'done');
  await until(() => open(olga).length === 1 && open(can).length === 1, 'the open task');
  const last = open(olga)[0].id;
  olga.TaskManager.moveTask(last, 'done');
  can.TaskManager.moveTask(last, 'done');
  const answers = await Promise.allSettled([olga.saved(), can.saved()]);
  ok(answers.filter(a => a.status === 'rejected').length <= 1, 'both were refused');
  await until(() => open(olga).length === 1 && open(can).length === 1 && open(can)[0].createdBy === open(olga)[0].createdBy, 'the same next task for both');
  ok(open(olga)[0].id === open(can)[0].id && open(olga)[0].id !== last && open(olga)[0].repeat === 'weekly', 'the series stopped or split');
});

/** Titles and details of what someone was told about a task, as stored on the server. */
const told = async (uid, title) => {
  let list;
  await env.withSecurityRulesDisabled(async ctx => {
    list = (await firestore.getDocs(firestore.query(firestore.collection(ctx.firestore(), 'notifications'), firestore.where('recipientId', '==', uid)))).docs.map(d => d.data());
  });
  return list.filter(n => n.taskTitle === title).map(n => `${n.type} ${n.detail}`);
};

await check('C9 an assigned viewer leaves a shared board: their open tasks go back, finished ones keep their name', async () => {
  const board = worked(olga.ProjectManager.create({ name: 'Garden' }), 'board').project.id;
  const codes = ['editor', 'viewer'].map(role => worked(olga.InviteManager.createProjectLink(board, role), 'link').invite.code);
  await olga.saved();
  worked(await can.InviteManager.acceptCode(codes[0]), 'join');
  worked(await vera.InviteManager.acceptCode(codes[1]), 'join');
  await Promise.all([can.saved(), vera.saved()]);
  await until(() => olga.ProjectManager.getById(board).members.length === 2, 'both members');
  const make = (title, assigneeIds) => worked(olga.TaskManager.create({ projectId: board, title, assigneeIds }), 'task').task.id;
  const [alone, both, finished] = [make('Alone', ['vera']), make('Both', ['can', 'vera']), make('Finished', ['vera'])];
  await olga.saved();
  await until(() => [alone, both, finished].every(t => vera.TaskManager.getById(t)), 'the tasks');
  worked(vera.TaskManager.moveTask(finished, 'done'), 'finish');
  worked(vera.ProjectManager.leave(board), 'leave');
  await vera.saved();
  const who = async t => (await stored('projects', board, 'tasks', t)).assigneeIds.join();
  ok(await who(alone) === 'olga' && await who(both) === 'can' && await who(finished) === 'vera', 'still assigned to the person who left');
  ok(!(await stored('projects', board)).memberIds.includes('vera'), 'still on the board');
});

await check('C10 nothing about a task reaches someone who was removed, from a shared board or from the company', async () => {
  const board = olga.ProjectManager.getAll().find(p => p.name === 'Garden').id;
  const fence = worked(can.TaskManager.create({ projectId: board, title: 'Fence', assigneeIds: ['olga'] }), 'task').task.id;
  await can.saved();
  await until(() => olga.TaskManager.getById(fence), 'the task');
  worked(olga.ProjectManager.removeMember(board, 'can'), 'remove');
  await worked(olga.TaskManager.addComment(fence, 'after the removal'), 'comment').saved;
  worked(olga.TaskManager.moveTask(fence, 'inprogress'), 'move');
  await olga.saved();
  ok(!(await told('can', 'Fence')).length, `the removed editor was told: ${(await told('can', 'Fence')).join(' | ')}`);

  const nina = await person('nina', 'Nina Manager');
  const link = worked(olga.OrgManager.createInvite(org, { role: 'manager' }), 'link').invite.code;
  await olga.saved();
  worked(await nina.InviteManager.acceptCode(link), 'join');
  await nina.saved();
  await until(() => olga.OrgManager.getMember(org, 'nina'), 'the manager');
  worked(olga.OrgManager.setManager(org, 'can', 'nina'), 'report to the manager');
  await olga.saved();
  nina.AuthManager.setActiveOrg(org);
  await until(() => nina.OrgManager.getMember(org, 'can')?.managerId === 'nina' && nina.ProjectManager.getAll().some(p => p.name === 'Website'), 'the team');
  const site = nina.ProjectManager.getAll().find(p => p.name === 'Website').id;
  const plan = worked(nina.TaskManager.create({ projectId: site, title: 'Plan', assigneeIds: ['can'] }), 'task').task.id;
  await nina.saved();
  await until(() => can.TaskManager.getById(plan) && olga.TaskManager.getById(plan), 'the task');
  worked(olga.OrgManager.removeMember(org, 'nina'), 'remove from the company');
  await olga.saved();
  await until(() => !can.OrgManager.getMember(org, 'nina'), 'the removal');
  const r = await can.PersonalPlanner.leaveNotes([{ taskId: plan, text: 'internal note' }]);
  ok(r.sent === 1, 'the note was not saved');
  await can.saved();
  ok(!(await told('nina', 'Plan')).length, `the removed manager was told: ${(await told('nina', 'Plan')).join(' | ')}`);
  nina.run('CloudBackend').adapter.disconnect();
});

/** A company board with a manager (mia) over an employee (eda), used by the checks below. */
const mia = await person('mia', 'Mia Manager');
const eda = await person('eda', 'Eda Employee');
let site;
await check('C11 a task goes from one person to another in the form: its notes follow, and everyone above still sees both', async () => {
  for (const [w, role] of [[mia, 'manager'], [eda, 'employee']]) {
    const link = worked(olga.OrgManager.createInvite(org, { role }), 'link').invite.code;
    await olga.saved();
    worked(await w.InviteManager.acceptCode(link), 'join');
    await w.saved();
    w.AuthManager.setActiveOrg(org);
    await until(() => olga.OrgManager.getMember(org, w.uid), 'the member');
  }
  for (const uid of ['eda', 'can']) worked(olga.OrgManager.setManager(org, uid, 'mia'), 'report to the manager');
  await olga.saved();
  await until(() => ['eda', 'can'].every(u => mia.OrgManager.getMember(org, u)?.managerId === 'mia'), 'the team');
  site = worked(mia.ProjectManager.create({ name: 'Shop', scope: 'org', orgId: org }), 'board').project.id;
  await mia.saved();
  const task = worked(mia.TaskManager.create({ projectId: site, title: 'Cart', assigneeIds: ['eda'] }), 'task').task.id;
  await mia.saved();
  await until(() => eda.TaskManager.getById(task) && eda.DataStore.boardLoaded(site), 'the task');
  ok(await worked(eda.TaskManager.addComment(task, 'half done'), 'comment').saved, 'the note was refused');
  await until(() => mia.TaskManager.getComments(task).length === 1, 'the note at the manager');
  worked(mia.TaskManager.update(task, { assigneeIds: ['can'] }), 'reassign');
  await mia.saved();
  const seen = ['can', 'mia', 'olga'].join();
  const cid = mia.TaskManager.getComments(task)[0].id;
  ok((await stored('projects', site, 'tasks', task)).visibleTo.join() === seen, 'the task');
  ok((await stored('projects', site, 'comments', cid)).visibleTo.join() === seen, 'the note');
  await until(() => can.TaskManager.getComments(task).length === 1 && !eda.TaskManager.getById(task), 'the new person');
});
await check('C12 an employee edits their own task, and cannot switch off the approval the owner asked for', async () => {
  const task = worked(eda.TaskManager.create({ projectId: site, title: 'Search', assigneeIds: ['eda'] }), 'task').task.id;
  await eda.saved();
  await until(() => olga.TaskManager.getById(task), 'the task');
  worked(olga.TaskManager.update(task, { requiresApproval: true, assigneeIds: ['eda'] }), 'ask for approval');
  await olga.saved();
  await until(() => eda.TaskManager.getById(task).requiresApproval, 'the gate');
  ok(!eda.TaskManager.update(task, { requiresApproval: false }).ok, 'the app let them switch it off');
  worked(eda.TaskManager.update(task, { title: 'Search box', requiresApproval: true, assigneeIds: ['eda'] }), 'edit');
  worked(eda.TaskManager.submitForReview(task, 'ready'), 'submit');
  await eda.saved();
  await until(() => mia.TaskManager.getById(task)?.status === 'inreview' && mia.TaskManager.getComments(task).length === 1, 'the review');
  worked(mia.TaskManager.requestRevision(task, 'smaller'), 'revision');
  await mia.saved();
  await until(() => eda.TaskManager.getById(task).status === 'inprogress', 'the revision');
  worked(eda.TaskManager.submitForReview(task, ''), 'submit again');
  await eda.saved();
  await until(() => mia.TaskManager.getById(task).status === 'inreview', 'the second review');
  worked(mia.TaskManager.approve(task, 'good'), 'approve');
  await mia.saved();
  const t = await stored('projects', site, 'tasks', task);
  ok(t.status === 'done' && t.approvedBy === 'mia', 'not approved');
});
await check('C13 pieces of a company task: delegated, renamed with their parent, and set free when it is deleted', async () => {
  const whole = worked(mia.TaskManager.create({ projectId: site, title: 'Launch', assigneeIds: ['mia'] }), 'task').task.id;
  const piece = worked(mia.TaskManager.create({ projectId: site, title: 'Banner', assigneeIds: ['can'], parentTaskId: whole }), 'piece').task.id;
  await mia.saved();
  worked(mia.TaskManager.update(whole, { title: 'Big launch' }), 'rename');
  await mia.saved();
  ok((await stored('projects', site, 'tasks', piece)).parentTitle === 'Big launch', 'the piece kept the old name');
  worked(mia.TaskManager.deleteTask(whole), 'delete');
  await mia.saved();
  ok((await stored('projects', site, 'tasks', piece)).parentTaskId === null, 'still linked');
});
await check('C14 an employee who made and works on a task leaves the company: it goes to their manager', async () => {
  const task = worked(eda.TaskManager.create({ projectId: site, title: 'Footer', assigneeIds: ['eda'] }), 'task').task.id;
  worked(eda.TaskManager.addComment(task, 'started'), 'comment');
  await eda.saved();
  worked(eda.OrgManager.leaveOrg(org), 'leave');
  await eda.saved();
  ok((await stored('projects', site, 'tasks', task)).assigneeIds.join() === 'mia', 'not handed over');
});

await check('C15 a manager deletes a board with a task they cannot see: it is gone for everyone, and nothing stays behind', async () => {
  const board = worked(mia.ProjectManager.create({ name: 'Fair', scope: 'org', orgId: org }), 'board').project.id;
  await mia.saved();
  await until(() => olga.ProjectManager.getById(board), 'the board at the owner');
  const hidden = worked(olga.TaskManager.create({ projectId: board, title: 'Budget', assigneeIds: ['olga'] }), 'task').task.id;
  await worked(olga.TaskManager.addComment(hidden, 'secret'), 'comment').saved;
  const note = olga.TaskManager.getComments(hidden)[0].id;
  const seen = worked(mia.TaskManager.create({ projectId: board, title: 'Stand', assigneeIds: ['can'] }), 'task').task.id;
  await Promise.all([olga.saved(), mia.saved()]);
  await until(() => can.TaskManager.getById(seen) && olga.TaskManager.getById(seen), 'the task');
  ok(!mia.TaskManager.getById(hidden), 'the manager sees the owner\'s own task');

  worked(mia.ProjectManager.deleteProject(board), 'delete');
  await mia.saved();
  ok(!mia.ProjectManager.getById(board) && !mia.TaskManager.getById(seen), 'still there for the manager');
  await until(() => [olga, can].every(w => !w.ProjectManager.getById(board) && !w.TaskManager.getById(seen)), 'the board to go');
  ok(!olga.TaskManager.getById(hidden), 'its tasks are still shown to the owner');
  await until(() => finishDeletes(olga) && !olga.DataStore.get('projects', board), 'the owner\'s app to finish the delete');
  await olga.saved();
  const left = await Promise.all([stored('projects', board), stored('projects', board, 'tasks', hidden), stored('projects', board, 'tasks', seen), stored('projects', board, 'comments', note)]);
  ok(left.every(x => !x), 'something is left on the server');
});

await check('C16 names come with the people you work with: colleagues, who wrote a note, and who invited you', async () => {
  const names = w => w.DataStore.all('users').map(u => u.id).sort().join();
  await until(() => ['mia', 'can'].every(u => olga.OrgManager.userName(u) !== 'Former member'), 'the names of the company');
  const zoe = await person('zoe', 'Zoe Stranger');
  ok(names(zoe) === 'zoe' && !olga.OrgManager.getUser('zoe'), 'strangers know each other');
  const board = worked(zoe.ProjectManager.create({ name: 'Choir' }), 'board').project.id;
  await zoe.saved();
  ok(!(await zoe.InviteManager.inviteByHandle('nobody.here', { type: 'project', projectId: board, role: 'viewer' })).ok, 'an unknown ID was accepted');
  const r = worked(await zoe.InviteManager.inviteByHandle('@Olga.Test', { type: 'project', projectId: board, role: 'viewer' }), 'invite');
  await zoe.saved();
  ok(r.user.name === 'Olga Owner' && names(zoe) === 'olga,zoe', `zoe got ${names(zoe)}`);
  await until(() => olga.OrgManager.getUser('zoe')?.name === 'Zoe Stranger', 'the name of who invited');
  zoe.run('CloudBackend').adapter.disconnect();
});

[mia, eda].forEach(w => w.run('CloudBackend').adapter.disconnect());
[olga, mert, can, vera].forEach(w => w.run('CloudBackend').adapter.disconnect());
await env.cleanup();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exitCode = failures.length ? 1 : 0; // no process.exit: on Windows it can crash Node while connections close, and npm test stops there
