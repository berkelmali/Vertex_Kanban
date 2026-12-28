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
const worked = (r, what) => { ok(r.ok, `${what}: ${r.msg}`); return r; };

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
  const { id } = worked(olga.InviteManager.inviteByHandle('can.test', { type: 'org', orgId: org, role: 'employee' }), 'invite').invite;
  await olga.saved();
  await until(() => can.InviteManager.pendingFor().length, 'the invitation');
  worked(await can.InviteManager.respond(id, true), 'accept');
  await can.saved();
  ok((await stored('invites', id)).status === 'accepted' && await stored('members', `${org}_can`), 'not accepted');
});
await check('C3 an invitation is declined, another cancelled, a link revoked', async () => {
  const invite = () => worked(olga.InviteManager.inviteByHandle('vera.test', { type: 'org', orgId: org, role: 'employee' }), 'invite').invite.id;
  const first = invite();
  await olga.saved();
  await until(() => vera.InviteManager.pendingFor().length, 'the invitation');
  worked(await vera.InviteManager.respond(first, false), 'decline');
  await vera.saved();
  await until(() => olga.DataStore.get('invites', first).status === 'declined', 'the answer');
  const second = invite();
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
  await until(() => olga.ProjectManager.getById(b) && olga.OrgManager.getMember(org, 'mert'), 'the board');
  worked(olga.OrgManager.removeMember(org, 'mert'), 'remove');
  await olga.saved();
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
  const direct = worked(olga.InviteManager.inviteByHandle('vera.test', { type: 'project', projectId: board, role: 'viewer' }), 'invite').invite.id;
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

[olga, mert, can, vera].forEach(w => w.run('CloudBackend').adapter.disconnect());
await env.cleanup();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
