/*
 * Security hardening tests for firestore.rules: each attack must fail,
 * and the matching legitimate action must still succeed.
 * Needs the Firestore emulator on 127.0.0.1:8080 (see tests/README.md).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, arrayUnion } from 'firebase/firestore';

const rules = readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'demo-vertex-hardening',
  firestore: { rules, host: '127.0.0.1', port: 8080 }
});

const future = Date.now() + 7 * 86400000;
let passed = 0;
const failures = [];
async function check(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(name); console.log(`  ✗ ${name}\n      ${String(e.message).split('\n')[0]}`); }
}
const db = uid => env.authenticatedContext(uid).firestore();
const NAMES = { owner: 'Olga Owner', mgr: 'Mehmet Manager', emp: 'Elif Employee', emp2: 'Ece Employee', out: 'Oscar Outsider' };

async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    for (const [uid, name] of Object.entries(NAMES)) {
      await setDoc(doc(d, 'users', uid), { id: uid, name, handle: `${uid}.x`, avatarColor: null, createdAt: '2026-01-01' });
      await setDoc(doc(d, 'handles', `${uid}.x`), { uid });
    }
    await setDoc(doc(d, 'orgs', 'acme'), { id: 'acme', name: 'Acme', ownerId: 'owner' });
    const member = (userId, role, managerId) => setDoc(doc(d, 'members', `acme_${userId}`), { id: `acme_${userId}`, orgId: 'acme', userId, role, managerId });
    await member('owner', 'owner', null);
    await member('mgr', 'manager', 'owner');
    await member('emp', 'employee', 'mgr');
    await member('emp2', 'employee', 'owner');
    await setDoc(doc(d, 'projects', 'web'), { id: 'web', scope: 'org', orgId: 'acme', ownerId: 'owner', name: 'Web', color: '#0984e3' });
    const task = (id, extra) => setDoc(doc(d, 'projects', 'web', 'tasks', id), {
      id, projectId: 'web', orgId: 'acme', scope: 'org', title: 'Approve me', description: '', priority: 'medium',
      status: 'inprogress', assigneeIds: ['emp'], createdBy: 'mgr', assignedBy: 'mgr', requiresApproval: true,
      approvedBy: null, approvedAt: null, submittedAt: null, completedAt: null, revisionCount: 0,
      visibleTo: ['emp', 'mgr', 'owner'], parentTaskId: null, parentTitle: '', ...extra
    });
    await task('t-appr', {});
    await task('t-leave', { title: 'Leave me', requiresApproval: false });
    await setDoc(doc(d, 'projects', 'hack'), {
      id: 'hack', scope: 'shared', ownerId: 'emp', name: 'Hack', color: '#ec4899',
      members: [{ userId: 'emp2', role: 'viewer', addedAt: '2026-01-01' }], memberIds: ['emp2'], editorIds: []
    });
    for (const [id, assigneeIds] of [['s-alone', ['emp2']], ['s-both', ['mgr', 'emp2']], ['s-other', ['mgr']]]) {
      await setDoc(doc(d, 'projects', 'hack', 'tasks', id), {
        id, projectId: 'hack', scope: 'shared', title: id, status: 'todo', assigneeIds, createdBy: 'emp', assignedBy: 'emp'
      });
    }
    const link = (id, role) => setDoc(doc(d, 'invites', id), {
      id, code: id, type: 'project', projectId: 'hack', orgId: null, role, targetUserId: null, createdBy: 'emp',
      revoked: false, expiresAtMs: future, uses: 0, targetName: 'Hack', inviterName: NAMES.emp, ownerId: 'emp'
    });
    await link('PJ-VIEW-VIEW', 'viewer');
    await link('PJ-EDIT-EDIT', 'editor');
    await setDoc(doc(d, 'invites', 'VX-JOIN-ACME'), {
      id: 'VX-JOIN-ACME', code: 'VX-JOIN-ACME', type: 'org', orgId: 'acme', projectId: null, role: 'employee', managerId: 'mgr',
      targetUserId: null, createdBy: 'owner', revoked: false, expiresAtMs: future, uses: 0, targetName: 'Acme',
      inviterName: NAMES.owner, ownerId: 'owner'
    });
  });
}

const note = (extra = {}) => ({
  id: 'n1', recipientId: 'emp', actorId: 'out', actorName: NAMES.out, type: 'info', text: 'hello', taskTitle: '',
  detail: '', taskId: '', projectId: '', orgId: '', link: '', read: false, createdAt: '2026-12-07T10:00:00.000Z', ...extra
});

await seed();
console.log('Profiles');
await check('H1 avatarColor cannot carry markup', () => assertFails(updateDoc(doc(db('out'), 'users', 'out'), { avatarColor: 'red" onmouseover="alert(1)' })));
await check('H1 avatarColor cannot carry CSS beyond a colour', () => assertFails(updateDoc(doc(db('out'), 'users', 'out'), { avatarColor: 'url(https://evil.example/x)' })));
await check('H2 a #rrggbb avatar colour is accepted', () => assertSucceeds(updateDoc(doc(db('out'), 'users', 'out'), { avatarColor: '#1a8a7d' })));
await check('H3 a profile cannot claim someone else’s Vertex ID', () => assertFails(updateDoc(doc(db('out'), 'users', 'out'), { handle: 'emp.x' })));
await check('H3 a profile keeps its creation date, so an app that did not find it cannot start it anew', async () => {
  await assertFails(setDoc(doc(db('out'), 'users', 'out'), { id: 'out', name: 'out', handle: 'out.x', avatarColor: null, createdAt: '2026-12-29' }, { merge: true }));
});
await check('H3 a profile can use its own Vertex ID', () => assertSucceeds(updateDoc(doc(db('out'), 'users', 'out'), { name: 'Oscar O.' })));

console.log('Profile photos');
const PHOTO_HEAD = 'data:image/webp;base64,';
const setPhoto = (as, userId, avatarPhoto) => updateDoc(doc(db(as), 'users', userId), { avatarPhoto });
await check('H26 a person can set a small JPEG, PNG or WebP photo on their own profile', async () => {
  for (const type of ['jpeg', 'png', 'webp']) await assertSucceeds(setPhoto('out', 'out', `data:image/${type};base64,${'QUJD'.repeat(2000)}`));
});
await check('H26 a photo exactly at the 64 KiB limit is accepted', () => assertSucceeds(setPhoto('out', 'out', PHOTO_HEAD + 'A'.repeat(65536 - PHOTO_HEAD.length))));
await check('H26 a person can remove their photo', () => assertSucceeds(setPhoto('out', 'out', null)));
// cloud.js writes profile changes as a merge of only the changed fields.
await check('H26 the app’s own write (a merge of just the photo) is accepted', async () => {
  await assertSucceeds(setDoc(doc(db('out'), 'users', 'out'), { avatarPhoto: PHOTO_HEAD + 'QUJD' }, { merge: true }));
  await assertSucceeds(setDoc(doc(db('out'), 'users', 'out'), { avatarPhoto: null }, { merge: true }));
});
await check('H27 a merge write cannot put a photo on someone else’s profile', () => assertFails(
  setDoc(doc(db('out'), 'users', 'emp'), { avatarPhoto: PHOTO_HEAD + 'QUJD' }, { merge: true })));
await check('H27 nobody can set another person’s photo', () => assertFails(setPhoto('out', 'emp', PHOTO_HEAD + 'QUJD')));
await check('H27 nobody can remove another person’s photo', () => assertFails(setPhoto('out', 'emp', null)));
// Sending a Vertex ID the attacker owns gets past the handle check: only the uid check is left.
await check('H27 nobody can set another person’s photo, even with a Vertex ID they own', () => assertFails(
  updateDoc(doc(db('out'), 'users', 'emp'), { avatarPhoto: PHOTO_HEAD + 'QUJD', handle: 'out.x' })));
await check('H28 a photo over 64 KiB is refused', () => assertFails(setPhoto('out', 'out', PHOTO_HEAD + 'A'.repeat(65536 - PHOTO_HEAD.length + 1))));
await check('H29 a photo must be a base64 JPEG, PNG or WebP data URL', async () => {
  const refused = [
    'https://evil.example/me.png', '//evil.example/me.png', 'javascript:alert(1)', 'blob:https://x.example/0b1e',
    'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+', 'data:image/gif;base64,R0lGODlh', 'data:text/html;base64,PGI+',
    'data:image/png,<svg onload=alert(1)>', 'data:image/png;base64,QUJD" onerror="alert(1)', 'data:image/png;base64,QUJD\nPGI+',
    'DATA:IMAGE/PNG;BASE64,QUJD', 'data:image/png;base64,', 42, { src: 'data:image/png;base64,QUJD' }
  ];
  for (const value of refused) await assertFails(setPhoto('out', 'out', value));
});

console.log('Shared board joins and leaves');
await check('H5 a viewer link cannot make you an editor', () => assertFails(updateDoc(doc(db('out'), 'projects', 'hack'), {
  scope: 'shared', members: arrayUnion({ userId: 'out', role: 'viewer', addedAt: 'x' }), memberIds: arrayUnion('out'),
  editorIds: arrayUnion('out'), joinInviteId: 'PJ-VIEW-VIEW'
})));
await check('H5 a viewer link cannot record you as editor in members', () => assertFails(updateDoc(doc(db('out'), 'projects', 'hack'), {
  scope: 'shared', members: arrayUnion({ userId: 'out', role: 'editor', addedAt: 'x' }), memberIds: arrayUnion('out'), joinInviteId: 'PJ-VIEW-VIEW'
})));
await check('H7 a joiner cannot rewrite other members’ roles', () => assertFails(updateDoc(doc(db('out'), 'projects', 'hack'), {
  scope: 'shared', members: [{ userId: 'emp2', role: 'editor', addedAt: '2026-01-01' }, { userId: 'out', role: 'editor', addedAt: 'x' }],
  memberIds: ['emp2', 'out'], editorIds: ['emp2', 'out'], joinInviteId: 'PJ-EDIT-EDIT'
})));
await check('H6 joining with a viewer link as viewer works', () => assertSucceeds(updateDoc(doc(db('out'), 'projects', 'hack'), {
  scope: 'shared', members: arrayUnion({ userId: 'out', role: 'viewer', addedAt: 'x' }), memberIds: arrayUnion('out'), joinInviteId: 'PJ-VIEW-VIEW'
})));
const handBack = (task, assigneeIds, extra = {}) => updateDoc(doc(db('emp2'), 'projects', 'hack', 'tasks', task), { assigneeIds, ...extra });
await check('H30 a viewer cannot pass their task to someone else', () => assertFails(handBack('s-alone', ['mgr'])));
await check('H30 a viewer cannot leave their task with nobody', () => assertFails(handBack('s-alone', [])));
await check('H30 a viewer cannot add people while handing back', () => assertFails(handBack('s-alone', ['emp', 'mgr'])));
await check('H30 a viewer cannot take the others off a task', () => assertFails(handBack('s-both', ['emp'])));
await check('H30 a viewer cannot change anything else while handing back', () => assertFails(handBack('s-alone', ['emp'], { title: 'Mine' })));
await check('H30 a viewer cannot touch who works on someone else’s task', () => assertFails(handBack('s-other', ['emp'])));
await check('H31 a leaving viewer hands their task back to the board owner', () => assertSucceeds(handBack('s-alone', ['emp'])));
await check('H31 a leaving viewer comes off a task others still work on', () => assertSucceeds(handBack('s-both', ['mgr'])));
await check('H8 a leaver cannot promote someone else on the way out', () => assertFails(updateDoc(doc(db('emp2'), 'projects', 'hack'), {
  members: [{ userId: 'out', role: 'editor', addedAt: 'x' }], memberIds: ['out'], editorIds: ['out']
})));
await check('H8 leaving cleanly works', () => assertSucceeds(updateDoc(doc(db('emp2'), 'projects', 'hack'), {
  members: [{ userId: 'out', role: 'viewer', addedAt: 'x' }], memberIds: ['out'], editorIds: []
})));

console.log('Company membership');
const join = managerId => setDoc(doc(db('out'), 'members', 'acme_out'), {
  id: 'acme_out', orgId: 'acme', userId: 'out', role: 'employee', managerId, inviteId: 'VX-JOIN-ACME', department: '', jobTitle: '', joinedAt: 'x'
});
await check('H9 joining cannot drop the manager from the invite', () => assertFails(join(null)));
await check('H9 joining cannot pick a different manager', () => assertFails(join('emp2')));
await check('H9 joining with the invite’s manager works', () => assertSucceeds(join('mgr')));

console.log('Company tasks');
await seed();
const asEmp = patch => updateDoc(doc(db('emp'), 'projects', 'web', 'tasks', 't-appr'), patch);
await check('H10 an assignee cannot switch off approval', () => assertFails(asEmp({ requiresApproval: false })));
await check('H11 an assignee cannot mark an approval task Done', () => assertFails(asEmp({ status: 'done', completedAt: 'x' })));
await check('H12 an assignee cannot approve their own task', () => assertFails(asEmp({ approvedBy: 'emp', approvedAt: 'x' })));
await check('H13 an assignee cannot rewrite the task', () => assertFails(asEmp({ title: 'Something else', priority: 'low' })));
await check('H13 an assignee cannot change who sees it', () => assertFails(asEmp({ visibleTo: ['emp'] })));
await check('H14 an assignee can send it for review', () => assertSucceeds(asEmp({ status: 'inreview', submittedAt: 'x', submittedBy: 'emp', updatedAt: 'x' })));
await check('H15 the manager above can approve it', () => assertSucceeds(updateDoc(doc(db('mgr'), 'projects', 'web', 'tasks', 't-appr'), {
  status: 'done', approvedBy: 'mgr', approvedAt: 'x', completedAt: 'x', updatedAt: 'x'
})));
await check('H15 an approved task cannot be reopened by the assignee', () => assertFails(asEmp({ status: 'inprogress', updatedAt: 'y' })));
const newTask = (uid, assigneeIds, managers = []) => setDoc(doc(db(uid), 'projects', 'web', 'tasks', `new-${uid}-${assigneeIds.join('-')}`), {
  id: 'x', projectId: 'web', orgId: 'acme', scope: 'org', title: 'New', status: 'todo', priority: 'medium',
  assigneeIds, createdBy: uid, assignedBy: uid, requiresApproval: false, approvedBy: null, approvedAt: null,
  visibleTo: [...new Set([uid, ...assigneeIds, ...managers, 'owner'])]
});
await check('H16 an employee cannot assign a colleague', () => assertFails(newTask('emp', ['emp2'])));
await check('H16 an employee can create a task for themselves', () => assertSucceeds(newTask('emp', ['emp'], ['mgr'])));
await check('H16 a task cannot be created already approved', () => assertFails(setDoc(doc(db('emp'), 'projects', 'web', 'tasks', 'pre-approved'), {
  id: 'x', projectId: 'web', orgId: 'acme', scope: 'org', title: 'New', status: 'done', assigneeIds: ['emp'], createdBy: 'emp',
  assignedBy: 'emp', requiresApproval: false, approvedBy: 'emp', approvedAt: 'x', visibleTo: ['emp', 'owner']
})));
const leave = assigneeIds => updateDoc(doc(db('emp'), 'projects', 'web', 'tasks', 't-leave'), {
  assigneeIds, visibleTo: [...new Set([...assigneeIds, 'mgr', 'owner'])], updatedAt: 'x'
});
await check('H18 a leaver cannot hand work to an arbitrary colleague', () => assertFails(leave(['emp2'])));
await check('H17 a leaver can hand their work to their manager', () => assertSucceeds(leave(['mgr'])));

console.log('Notifications and invites');
await check('H19 a notification cannot pretend to come from someone else', () => assertFails(setDoc(doc(db('out'), 'notifications', 'n1'), note({ actorName: NAMES.owner }))));
await check('H20 a notification cannot link outside the app', () => assertFails(setDoc(doc(db('out'), 'notifications', 'n2'), note({ id: 'n2', link: 'https://evil.example' }))));
await check('H21 a notification cannot carry a huge text', () => assertFails(setDoc(doc(db('out'), 'notifications', 'n3'), note({ id: 'n3', text: 'x'.repeat(5000) }))));
await check('H21 a notification cannot add unknown fields', () => assertFails(setDoc(doc(db('out'), 'notifications', 'n4'), note({ id: 'n4', html: '<img>' }))));
await check('H19 a normal notification works', () => assertSucceeds(setDoc(doc(db('out'), 'notifications', 'n5'), note({ id: 'n5', link: '#/board/web' }))));
const invite = (id, extra) => setDoc(doc(db('owner'), 'invites', id), {
  id, code: id, type: 'org', orgId: 'acme', projectId: null, role: 'employee', managerId: 'mgr', targetUserId: null,
  createdBy: 'owner', revoked: false, expiresAtMs: future, uses: 0, targetName: 'Acme', inviterName: NAMES.owner, ownerId: 'owner', ...extra
});
await check('H22 an invite cannot show a fake inviter name', () => assertFails(invite('VX-FAKE-NAME', { inviterName: 'Support Team' })));
await check('H23 an invite cannot grant the owner role', () => assertFails(invite('VX-ROLE-OWNR', { role: 'owner' })));
await check('H23 an invite cannot start with uses already counted', () => assertFails(invite('VX-USES-FAKE', { uses: 5 })));
await check('H22 a normal company invite works', () => assertSucceeds(invite('VX-GOOD-GOOD', {})));

console.log('Boards');
await check('H24 a board colour cannot carry markup', () => assertFails(updateDoc(doc(db('owner'), 'projects', 'web'), { color: '#fff" onmouseover="x' })));
await check('H24 a #rrggbb board colour is accepted', () => assertSucceeds(updateDoc(doc(db('owner'), 'projects', 'web'), { color: '#22c55e' })));

console.log('Leaving managers');
const repoint = (as, memberId, managerId) => updateDoc(doc(db(as), 'members', memberId), { managerId });
await check('H25 a manager cannot hand their team to a colleague', () => assertFails(repoint('mgr', 'acme_emp', 'emp2')));
await check("H25 nobody can repoint another person's report", () => assertFails(repoint('emp2', 'acme_emp', 'emp2')));
await check('H25 a manager cannot change other fields of a report', () => assertFails(updateDoc(doc(db('mgr'), 'members', 'acme_emp'), { managerId: 'owner', role: 'manager' })));
await check('H25 a leaving manager passes their team up to their own manager', () => assertSucceeds(repoint('mgr', 'acme_emp', 'owner')));

await env.clearFirestore();
await env.cleanup();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exitCode = failures.length ? 1 : 0; // no process.exit: on Windows it can crash Node while connections close, and npm test stops there
