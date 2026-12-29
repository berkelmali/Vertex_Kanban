/*
 * Security rule tests for firestore.rules.
 * Needs the Firestore emulator on 127.0.0.1:8080:
 *   cd tests/rules && npm install && npm test
 * (or, with the emulators already running: node rules.test.mjs)
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, arrayUnion
} from 'firebase/firestore';

const rules = readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'demo-vertex-rules',
  firestore: { rules, host: '127.0.0.1', port: 8080 }
});
await env.clearFirestore();

const DAY = 86400000;
const future = Date.now() + 7 * DAY;
const past = Date.now() - DAY;
let passed = 0;
const failures = [];

async function check(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(name); console.log(`  ✗ ${name}\n      ${e.message.split('\n')[0]}`); }
}

const db = uid => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();

// ── Seed: company (owner → manager → employee, plus an outsider employee), boards, tasks ──
await env.withSecurityRulesDisabled(async ctx => {
  const d = ctx.firestore();
  for (const [id, name] of [['owner', 'Olga'], ['mgr', 'Mehmet'], ['emp', 'Elif'], ['emp2', 'Ece'], ['out', 'Oscar']]) {
    await setDoc(doc(d, 'users', id), { id, name, handle: id + '.x', createdAt: '2026-01-01' });
  }
  await setDoc(doc(d, 'orgs', 'acme'), { id: 'acme', name: 'Acme', ownerId: 'owner' });
  const member = (userId, role, managerId) => setDoc(doc(d, 'members', `acme_${userId}`), { id: `acme_${userId}`, orgId: 'acme', userId, role, managerId });
  await member('owner', 'owner', null);
  await member('mgr', 'manager', 'owner');
  await member('emp', 'employee', 'mgr');
  await member('emp2', 'employee', 'owner');
  await setDoc(doc(d, 'projects', 'web'), { id: 'web', scope: 'org', orgId: 'acme', ownerId: 'owner', name: 'Web' });
  await setDoc(doc(d, 'projects', 'web', 'tasks', 't-emp'), {
    id: 't-emp', projectId: 'web', orgId: 'acme', scope: 'org', title: 'Emp task',
    assigneeIds: ['emp'], createdBy: 'mgr', assignedBy: 'mgr', visibleTo: ['emp', 'mgr', 'owner']
  });
  await setDoc(doc(d, 'projects', 'web', 'tasks', 't-emp2'), {
    id: 't-emp2', projectId: 'web', orgId: 'acme', scope: 'org', title: 'Emp2 task',
    assigneeIds: ['emp2'], createdBy: 'owner', assignedBy: 'owner', visibleTo: ['emp2', 'owner']
  });
  await setDoc(doc(d, 'projects', 'hack'), {
    id: 'hack', scope: 'shared', ownerId: 'emp', name: 'Hack',
    members: [{ userId: 'emp2', role: 'viewer' }], memberIds: ['emp2'], editorIds: []
  });
  await setDoc(doc(d, 'projects', 'hack', 'tasks', 'h1'), { id: 'h1', projectId: 'hack', scope: 'shared', title: 'H1', assigneeIds: ['emp2'], createdBy: 'emp' });
  await setDoc(doc(d, 'projects', 'diary'), { id: 'diary', scope: 'personal', ownerId: 'out', name: 'Diary', memberIds: [], editorIds: [] });
  await setDoc(doc(d, 'plans', 'emp_2026-12-01'), { id: 'emp_2026-12-01', userId: 'emp', date: '2026-12-01', notes: 'private' });
  await setDoc(doc(d, 'invites', 'PJ-AAAA-BBBB'), {
    id: 'PJ-AAAA-BBBB', code: 'PJ-AAAA-BBBB', type: 'project', projectId: 'hack', role: 'editor', targetUserId: null,
    createdBy: 'emp', revoked: false, expiresAtMs: future, uses: 0, targetName: 'Hack'
  });
  await setDoc(doc(d, 'invites', 'PJ-OLD0-OLD0'), {
    id: 'PJ-OLD0-OLD0', code: 'PJ-OLD0-OLD0', type: 'project', projectId: 'hack', role: 'editor', targetUserId: null,
    createdBy: 'emp', revoked: false, expiresAtMs: past, uses: 0
  });
  await setDoc(doc(d, 'invites', 'VX-JOIN-ACME'), {
    id: 'VX-JOIN-ACME', code: 'VX-JOIN-ACME', type: 'org', orgId: 'acme', role: 'employee', managerId: 'mgr', targetUserId: null,
    createdBy: 'owner', revoked: false, expiresAtMs: future, uses: 0, targetName: 'Acme', ownerId: 'owner'
  });
  await setDoc(doc(d, 'notifications', 'n1'), { id: 'n1', recipientId: 'emp', actorId: 'mgr', read: false, text: 'hi' });
  await setDoc(doc(d, 'handles', 'emp.x'), { uid: 'emp' });
});

console.log('Profiles & Vertex IDs');
await check('signed-in users can read the profile of someone whose id they know', () => assertSucceeds(getDoc(doc(db('out'), 'users', 'emp'))));
await check('nobody can list or search the people who use Vertex', async () => {
  await assertFails(getDocs(collection(db('out'), 'users')));
  await assertFails(getDocs(query(collection(db('out'), 'users'), where('name', '==', 'emp'))));
  await assertFails(getDocs(collection(db('out'), 'handles')));
});
await check('visitors cannot read profiles', () => assertFails(getDoc(doc(db(null), 'users', 'emp'))));
await check('nobody edits someone else’s profile', () => assertFails(updateDoc(doc(db('out'), 'users', 'emp'), { name: 'Hacked' })));
await check('profiles cannot carry an email', () => assertFails(setDoc(doc(db('out'), 'users', 'out'), { id: 'out', name: 'O', email: 'o@x.io' })));
await check('anyone can check whether a Vertex ID is taken', () => assertSucceeds(getDoc(doc(db(null), 'handles', 'emp.x'))));
await check('a taken Vertex ID cannot be overwritten', () => assertFails(setDoc(doc(db('out'), 'handles', 'emp.x'), { uid: 'out' })));
await check('a free Vertex ID can be claimed for yourself', () => assertSucceeds(setDoc(doc(db('out'), 'handles', 'oscar.free'), { uid: 'out' })));

console.log('Company hierarchy');
await check('outsiders cannot read the company', () => assertFails(getDoc(doc(db('out'), 'orgs', 'acme'))));
await check('members can list their company’s members', () => assertSucceeds(getDocs(query(collection(db('emp'), 'members'), where('orgId', '==', 'acme')))));
await check('outsiders cannot list the members', () => assertFails(getDocs(query(collection(db('out'), 'members'), where('orgId', '==', 'acme')))));
await check('only the owner changes roles', () => assertFails(updateDoc(doc(db('mgr'), 'members', 'acme_emp'), { role: 'manager' })));
await check('the owner can change roles', () => assertSucceeds(updateDoc(doc(db('owner'), 'members', 'acme_emp2'), { managerId: 'mgr' })));
await check('nobody can join without an invite', () => assertFails(setDoc(doc(db('out'), 'members', 'acme_out'),
  { id: 'acme_out', orgId: 'acme', userId: 'out', role: 'employee', managerId: 'mgr', inviteId: 'NOPE' })));
await check('an invite cannot be used to join as manager when it says employee', () => assertFails(setDoc(doc(db('out'), 'members', 'acme_out'),
  { id: 'acme_out', orgId: 'acme', userId: 'out', role: 'manager', managerId: 'mgr', inviteId: 'VX-JOIN-ACME' })));
await check('a valid company invite lets you join', () => assertSucceeds(setDoc(doc(db('out'), 'members', 'acme_out'),
  { id: 'acme_out', orgId: 'acme', userId: 'out', role: 'employee', managerId: 'mgr', inviteId: 'VX-JOIN-ACME' })));

await check('members can list their company’s boards', () => assertSucceeds(getDocs(query(collection(db('emp'), 'projects'), where('orgId', '==', 'acme')))));
await check('outsiders cannot list a company’s boards', () => assertFails(getDocs(query(collection(db('out2'), 'projects'), where('orgId', '==', 'acme')))));

console.log('Company tasks follow the hierarchy');
await check('an employee reads their own task', () => assertSucceeds(getDoc(doc(db('emp'), 'projects', 'web', 'tasks', 't-emp'))));
await check('an employee cannot read a colleague’s task', () => assertFails(getDoc(doc(db('emp'), 'projects', 'web', 'tasks', 't-emp2'))));
await check('a manager reads their report’s task', () => assertSucceeds(getDoc(doc(db('mgr'), 'projects', 'web', 'tasks', 't-emp'))));
await check('listing company tasks needs the visibleTo filter', () => assertFails(getDocs(collection(db('emp'), 'projects', 'web', 'tasks'))));
await check('listing with visibleTo returns only your tasks', () => assertSucceeds(getDocs(query(collection(db('emp'), 'projects', 'web', 'tasks'), where('visibleTo', 'array-contains', 'emp')))));
await check('outsiders cannot list company tasks at all', () => assertFails(getDocs(query(collection(db('emp2'), 'projects', 'hack', 'tasks'), where('visibleTo', 'array-contains', 'nobody')))
  .then(() => getDocs(query(collection(db('out2'), 'projects', 'web', 'tasks'), where('visibleTo', 'array-contains', 'out2'))))));

console.log('Shared boards');
await check('members can list a shared board’s tasks', () => assertSucceeds(getDocs(collection(db('emp2'), 'projects', 'hack', 'tasks'))));
await check('non-members cannot', () => assertFails(getDocs(collection(db('mgr'), 'projects', 'hack', 'tasks'))));
await check('viewers cannot create tasks', () => assertFails(setDoc(doc(db('emp2'), 'projects', 'hack', 'tasks', 'h2'),
  { id: 'h2', projectId: 'hack', scope: 'shared', title: 'x', assigneeIds: ['emp2'], createdBy: 'emp2' })));
await check('viewers can move a task assigned to them', () => assertSucceeds(updateDoc(doc(db('emp2'), 'projects', 'hack', 'tasks', 'h1'), { status: 'inprogress' })));
await check('an expired link cannot be used to join', () => assertFails(updateDoc(doc(db('mgr'), 'projects', 'hack'), {
  scope: 'shared', members: arrayUnion({ userId: 'mgr', role: 'editor' }), memberIds: arrayUnion('mgr'), editorIds: arrayUnion('mgr'), joinInviteId: 'PJ-OLD0-OLD0'
})));
await check('a joiner cannot add someone else', () => assertFails(updateDoc(doc(db('mgr'), 'projects', 'hack'), {
  scope: 'shared', members: arrayUnion({ userId: 'owner', role: 'editor' }), memberIds: arrayUnion('owner'), joinInviteId: 'PJ-AAAA-BBBB'
})));
await check('a valid link lets you join a board', () => assertSucceeds(updateDoc(doc(db('mgr'), 'projects', 'hack'), {
  scope: 'shared', members: arrayUnion({ userId: 'mgr', role: 'editor' }), memberIds: arrayUnion('mgr'), editorIds: arrayUnion('mgr'), joinInviteId: 'PJ-AAAA-BBBB'
})));
await check('after joining as editor you can add tasks', () => assertSucceeds(setDoc(doc(db('mgr'), 'projects', 'hack', 'tasks', 'h3'),
  { id: 'h3', projectId: 'hack', scope: 'shared', title: 'by mgr', assigneeIds: ['mgr'], createdBy: 'mgr' })));
await check('an editor cannot delete a task someone else added', () => assertFails(deleteDoc(doc(db('mgr'), 'projects', 'hack', 'tasks', 'h1'))));
await check('an editor can delete a task they added', () => assertSucceeds(deleteDoc(doc(db('mgr'), 'projects', 'hack', 'tasks', 'h3'))));
await check('the board owner can delete any task on it', () => assertSucceeds(deleteDoc(doc(db('emp'), 'projects', 'hack', 'tasks', 'h1'))));
await check('a private board stays private', () => assertFails(getDoc(doc(db('emp'), 'projects', 'diary'))));

console.log('Invites, plans, notifications');
await check('anyone with the code can read a link invite', () => assertSucceeds(getDoc(doc(db(null), 'invites', 'PJ-AAAA-BBBB'))));
await check('nobody can list all invites', () => assertFails(getDocs(collection(db('emp2'), 'invites'))));
await check('an existing invite code cannot be taken over by someone else', () => assertFails(setDoc(doc(db('mgr'), 'invites', 'PJ-AAAA-BBBB'), {
  id: 'PJ-AAAA-BBBB', code: 'PJ-AAAA-BBBB', type: 'project', projectId: 'hack', role: 'editor', targetUserId: null,
  createdBy: 'mgr', revoked: false, expiresAtMs: future, uses: 0
})));
await check('nobody creates invites for a board they do not own', () => assertFails(setDoc(doc(db('emp2'), 'invites', 'PJ-EMP2-EMP2'), {
  id: 'PJ-EMP2-EMP2', code: 'PJ-EMP2-EMP2', type: 'project', projectId: 'hack', role: 'editor', targetUserId: null,
  createdBy: 'emp2', revoked: false, expiresAtMs: future, uses: 0
})));
await check('employees cannot create company invites', () => assertFails(setDoc(doc(db('emp'), 'invites', 'VX-EMPL-EMPL'), {
  id: 'VX-EMPL-EMPL', code: 'VX-EMPL-EMPL', type: 'org', orgId: 'acme', role: 'manager', targetUserId: null,
  createdBy: 'emp', revoked: false, expiresAtMs: future, uses: 0
})));
await check('the board owner can create a new invite code', () => assertSucceeds(setDoc(doc(db('emp'), 'invites', 'PJ-NEW0-NEW0'), {
  id: 'PJ-NEW0-NEW0', code: 'PJ-NEW0-NEW0', type: 'project', projectId: 'hack', role: 'viewer', targetUserId: null,
  createdBy: 'emp', revoked: false, expiresAtMs: future, uses: 0, inviterName: 'Elif'
})));
await check('a joiner can only increase the use count', () => assertFails(updateDoc(doc(db('mgr'), 'invites', 'PJ-AAAA-BBBB'), { role: 'viewer' })));
await check('personal plans are private, even from the boss', () => assertFails(getDoc(doc(db('owner'), 'plans', 'emp_2026-12-01'))));
await check('you can read your own plan', () => assertSucceeds(getDoc(doc(db('emp'), 'plans', 'emp_2026-12-01'))));
await check('nobody reads someone else’s notifications', () => assertFails(getDoc(doc(db('mgr'), 'notifications', 'n1'))));
await check('notifications cannot be forged in someone else’s name', () => assertFails(setDoc(doc(db('out'), 'notifications', 'n2'),
  { id: 'n2', recipientId: 'emp', actorId: 'owner', read: false, text: 'fake' })));
await check('you can notify someone as yourself', () => assertSucceeds(setDoc(doc(db('out'), 'notifications', 'n3'),
  { id: 'n3', recipientId: 'emp', actorId: 'out', actorName: 'Oscar', type: 'info', read: false, text: 'hello' })));

console.log('Quiet hours');
const prefsBody = (extra = {}) => ({
  id: 'emp', userId: 'emp', workStart: '09:00', workEnd: '18:00', timeZone: 'Europe/Istanbul',
  quietOutsideHours: true, focusUntil: null, updatedAt: '2026-12-10T10:00:00.000Z', ...extra
});
await check('your quiet-hours settings are readable only by you, not your boss', () => assertFails(getDoc(doc(db('owner'), 'prefs', 'emp'))));
await check('other signed-in people cannot read your quiet-hours settings', () => assertFails(getDoc(doc(db('out'), 'prefs', 'emp'))));
await check('you can save your own quiet-hours settings', () => assertSucceeds(setDoc(doc(db('emp'), 'prefs', 'emp'), prefsBody())));
await check('you can read your own quiet-hours settings', () => assertSucceeds(getDoc(doc(db('emp'), 'prefs', 'emp'))));
await check('nobody can save quiet-hours settings under someone else’s id', () => assertFails(setDoc(doc(db('out'), 'prefs', 'emp'), prefsBody())));
await check('quiet-hours settings cannot be saved for another user', () => assertFails(setDoc(doc(db('emp'), 'prefs', 'emp2'), prefsBody({ id: 'emp2', userId: 'emp2' }))));
await check('a time must be HH:MM', () => assertFails(setDoc(doc(db('emp'), 'prefs', 'emp'), prefsBody({ workStart: '25:00' }))));
await check('quiet-hours settings reject extra fields', () => assertFails(setDoc(doc(db('emp'), 'prefs', 'emp'), prefsBody({ role: 'owner' }))));
await check('focus end must be text or empty', () => assertFails(setDoc(doc(db('emp'), 'prefs', 'emp'), prefsBody({ focusUntil: 12 }))));
await check('you can clear your own quiet-hours settings', () => assertSucceeds(deleteDoc(doc(db('emp'), 'prefs', 'emp'))));

await env.clearFirestore();
await env.cleanup();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exitCode = failures.length ? 1 : 0; // no process.exit: on Windows it can crash Node while connections close, and npm test stops there
