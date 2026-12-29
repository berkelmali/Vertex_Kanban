/*
 * Who may do what inside a board or a company: nobody is put on a board without an invite, an
 * approval gate is only opened by someone who may approve, nobody hides work from the people above,
 * and notes on a task say who really wrote or approved. Each attack must be refused, and the
 * matching legitimate action must still work.
 * Needs the Firestore emulator on 127.0.0.1:8080 (see tests/README.md).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';

const rules = readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'demo-vertex-authority',
  firestore: { rules, host: '127.0.0.1', port: 8080 }
});

let passed = 0;
const failures = [];
async function check(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(name); console.log(`  ✗ ${name}\n      ${String(e.message).split('\n')[0]}`); }
}
const at = (uid, path) => doc(env.authenticatedContext(uid).firestore(), ...path.split('/'));
const put = (uid, path, data) => setDoc(at(uid, path), { id: path.split('/').at(-1), ...data });
// cloud.js saves a change as a merge of only the changed fields.
const merge = (uid, path, patch) => setDoc(at(uid, path), patch, { merge: true });

const CHAIN = ['emp', 'mgr', 'owner'];
const companyTask = extra => ({
  projectId: 'web', orgId: 'acme', scope: 'org', title: 'Task', description: '', status: 'inprogress', assigneeIds: ['emp'],
  createdBy: 'emp', assignedBy: 'emp', requiresApproval: false, approvedBy: null, approvedAt: null, visibleTo: CHAIN, ...extra
});
const comment = (taskId, userId, extra) => ({ projectId: 'web', taskId, userId, kind: 'comment', text: 'hi', visibleTo: CHAIN, createdAt: 'x', ...extra });
const members = (...list) => ({
  members: list.map(([userId, role]) => ({ userId, role, addedAt: 'x' })), memberIds: list.map(([u]) => u), editorIds: list.filter(([, r]) => r === 'editor').map(([u]) => u)
});
const BAND = members(['ed', 'editor'], ['vi', 'viewer']);

/** Acme: owner → mgr → emp; emp2 reports to the owner. "band" is bob's shared board with editor ed and viewer vi (once an editor). */
async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const set = (path, data) => setDoc(doc(ctx.firestore(), ...path.split('/')), { id: path.split('/').at(-1), ...data });
    const member = (userId, role, managerId) => set(`members/acme_${userId}`, { orgId: 'acme', userId, role, managerId });
    const shared = (id, extra) => set(`projects/band/tasks/${id}`, { projectId: 'band', scope: 'shared', title: id, status: 'todo', assigneeIds: ['bob'], createdBy: 'bob', ...extra });
    await Promise.all([
      set('orgs/acme', { name: 'Acme', ownerId: 'owner' }),
      member('owner', 'owner', null), member('mgr', 'manager', 'owner'), member('emp', 'employee', 'mgr'), member('emp2', 'employee', 'owner'),
      set('projects/web', { scope: 'org', orgId: 'acme', ownerId: 'owner', name: 'Web', ...members() }),
      set('projects/band', { scope: 'shared', orgId: null, ownerId: 'bob', name: 'Band', ...BAND }),
      set('projects/web/tasks/own', companyTask()),
      set('projects/web/tasks/gated', companyTask({ requiresApproval: true })),
      set('projects/web/tasks/approved', companyTask({ requiresApproval: true, status: 'done', approvedBy: 'mgr', approvedAt: 'x' })),
      set('projects/web/tasks/given', companyTask({ createdBy: 'mgr', assignedBy: 'mgr', requiresApproval: true })),
      set('projects/web/tasks/both', companyTask({ assigneeIds: ['emp', 'emp2'], visibleTo: ['emp', 'emp2', 'mgr', 'owner'] })),
      set('projects/web/tasks/secret', companyTask({ createdBy: 'owner', assignedBy: 'owner', assigneeIds: ['emp2'], visibleTo: ['emp2', 'owner'] })),
      set('projects/web/comments/c1', comment('given', 'mgr', { text: 'please redo' })),
      shared('piece', { parentTaskId: 'whole', parentTitle: 'Whole' }), shared('whole'),
      shared('old', { createdBy: 'vi', assigneeIds: ['ed'] }), shared('eds', { createdBy: 'ed' }), shared('hers', { createdBy: 'vi', assigneeIds: ['vi', 'ed'] })
    ]);
  });
}
const web = id => `projects/web/tasks/${id}`;
const band = id => `projects/band/tasks/${id}`;
const note = id => `projects/web/comments/${id}`;

const GROUPS = {
  async boards() {
    console.log('1. Nobody is put on a board without an invite');
    const board = extra => ({ scope: 'shared', orgId: null, ownerId: 'out', name: 'Spam', ...members(), ...extra });
    await check('A1 a new board cannot have people on it already', async () => {
      for (const [i, bad] of [members(['bob', 'editor']), { memberIds: ['bob'] }, { editorIds: ['bob'] }, { members: [null] }, { members: 5 }, { members: {} }].entries()) {
        await assertFails(put('out', `projects/spam${i}`, board(bad)));
      }
      await assertFails(put('mgr', 'projects/spamorg', board({ scope: 'org', orgId: 'acme', ownerId: 'mgr', memberIds: ['bob'] })));
    });
    await check('A1 an empty personal, shared or company board can be made', async () => {
      await assertSucceeds(put('out', 'projects/mine', board({ scope: 'personal' })));
      await assertSucceeds(put('out', 'projects/ours', board()));
      await assertSucceeds(put('mgr', 'projects/team', board({ scope: 'org', orgId: 'acme', ownerId: 'mgr' })));
    });
    await check('A2 the board owner cannot add someone who did not join', async () => {
      const more = members(['ed', 'editor'], ['vi', 'viewer'], ['out', 'editor']);
      await assertFails(merge('bob', 'projects/band', more));
      await assertFails(merge('bob', 'projects/band', { memberIds: more.memberIds }));
      await assertFails(merge('bob', 'projects/band', { editorIds: ['ed', 'out'] }));
      await assertFails(merge('bob', 'projects/band', members(['out', 'viewer'])));
      await assertFails(merge('owner', 'projects/web', members(['out', 'viewer'])));
    });
    await check('A2 nor break the lists of the people on it', async () => {
      for (const bad of [{ members: 5 }, { members: {} }, { memberIds: 'ed' }, { memberIds: null }]) await assertFails(merge('bob', 'projects/band', bad));
    });
    await check('A3 the owner still changes roles, removes people and renames the board', async () => {
      await assertSucceeds(merge('bob', 'projects/band', members(['ed', 'viewer'], ['vi', 'editor'])));
      await assertSucceeds(merge('bob', 'projects/band', { name: 'The band', color: '#22c55e' }));
      await assertSucceeds(merge('bob', 'projects/band', members(['vi', 'editor'])));
      await assertSucceeds(merge('bob', 'projects/band', members()));
    });
  },

  async approval() {
    console.log('2. The approval gate');
    await check('A4 someone working on their own task cannot switch approval off, nor pass it in the same write', async () => {
      await assertFails(merge('emp', web('gated'), { requiresApproval: false }));
      await assertFails(merge('emp', web('gated'), { requiresApproval: false, status: 'done' }));
      await assertFails(merge('emp', web('gated'), { requiresApproval: null }));
      await assertFails(merge('emp', web('gated'), { status: 'done' }));
    });
    await check('A4 they still edit it, send it for review, and may ask for approval themselves', async () => {
      await assertSucceeds(merge('emp', web('gated'), { title: 'Clearer', requiresApproval: true }));
      await assertSucceeds(merge('emp', web('gated'), { status: 'inreview', submittedAt: 'x', submittedBy: 'emp' }));
      await assertSucceeds(merge('emp', web('own'), { requiresApproval: true }));
    });
    await check('A5 the manager above and the owner can switch it off', async () => {
      await assertSucceeds(merge('mgr', web('gated'), { requiresApproval: false }));
      await assertSucceeds(merge('owner', web('given'), { requiresApproval: false }));
    });
    await check('A6 an approval is signed by the person who gives it', async () => {
      await assertFails(merge('mgr', web('given'), { status: 'done', approvedBy: 'owner', approvedAt: 'x' }));
      await assertFails(merge('owner', web('given'), { status: 'done', approvedBy: 'mgr', approvedAt: 'x' }));
      await assertSucceeds(merge('mgr', web('given'), { status: 'done', approvedBy: 'mgr', approvedAt: 'x' }));
    });
    await check('A6 approved work: its maker cannot take the approval off; the owner edits it, and reopens it', async () => {
      await assertFails(merge('emp', web('approved'), { status: 'inprogress', approvedBy: null, approvedAt: null }));
      await assertSucceeds(merge('owner', web('approved'), { title: 'Renamed' }));
      await assertSucceeds(merge('owner', web('approved'), { status: 'inprogress', approvedBy: null, approvedAt: null }));
    });
  },

  async hiding() {
    console.log('3. Handing work to others, and hiding it');
    await check('A7 an employee cannot give their own task to a colleague', async () => {
      await assertFails(merge('emp', web('own'), { assigneeIds: ['emp2'], visibleTo: ['emp', 'emp2', 'mgr', 'owner'] }));
      await assertFails(merge('emp', web('own'), { assigneeIds: ['emp', 'emp2'] }));
      await assertFails(merge('emp', web('own'), { assigneeIds: [] }));
    });
    await check('A7 they can take a colleague off a task they made, with what follows from it', () => assertSucceeds(
      merge('emp', web('both'), { assigneeIds: ['emp'], visibleTo: CHAIN })));
    await check('A7 a manager gives their own task to someone on their team (in one write, or as 1.3.0 did, in two)', async () => {
      await assertSucceeds(put('mgr', web('m1'), companyTask({ createdBy: 'mgr', assignedBy: 'mgr', assigneeIds: ['mgr'], visibleTo: ['mgr', 'owner'] })));
      await assertSucceeds(merge('mgr', web('m1'), { assigneeIds: ['emp'], visibleTo: CHAIN }));
      await assertSucceeds(merge('mgr', web('m1'), { assigneeIds: ['mgr'] }));
      await assertSucceeds(merge('mgr', web('m1'), { visibleTo: ['mgr', 'owner'] }));
    });
    await check('A8 nobody hides a task from the people above them', async () => {
      for (const visibleTo of [['emp'], ['emp', 'mgr'], ['emp', 'owner'], []]) await assertFails(merge('emp', web('own'), { visibleTo }));
      await assertFails(merge('mgr', web('given'), { visibleTo: ['emp', 'mgr'] }));
      await assertFails(merge('mgr', web('given'), { visibleTo: ['mgr', 'owner'] }));
      await assertFails(merge('emp', web('own'), { scope: 'personal' }));
    });
    await check('A8 nor makes one that is hidden from the start', async () => {
      for (const visibleTo of [['emp'], ['emp', 'mgr'], ['emp', 'owner']]) await assertFails(put('emp', web('hidden'), companyTask({ visibleTo })));
      await assertFails(put('emp', web('hidden'), companyTask({ scope: 'personal' })));
      await assertSucceeds(put('emp', web('open'), companyTask()));
    });
    await check('A8 when their manager\'s membership is gone, the owner is enough', async () => {
      await env.withSecurityRulesDisabled(ctx => deleteDoc(doc(ctx.firestore(), 'members', 'acme_mgr')));
      await assertSucceeds(put('emp', web('later'), companyTask({ visibleTo: ['emp', 'owner'] })));
    });
    await check('A8 the owner refreshes who sees a task after the team changed', () => assertSucceeds(merge('owner', web('own'), { visibleTo: ['emp', 'owner'] })));
  },

  async comments() {
    console.log('4. Notes and history on company tasks');
    await check('A9 nobody writes on a task they cannot see, whoever they say may read it', async () => {
      await assertFails(put('emp', note('x1'), comment('secret', 'emp', { visibleTo: ['emp', 'emp2', 'owner'] })));
      await assertFails(put('emp', note('x1'), comment('secret', 'emp', { visibleTo: ['emp2', 'owner'] })));
      await assertFails(put('emp', note('x1'), comment('no-such-task', 'emp')));
    });
    await check('A9 a note is seen by the same people as its task', async () => {
      await assertFails(put('emp', note('x2'), comment('given', 'emp', { visibleTo: ['emp'] })));
      await assertSucceeds(put('emp', note('x2'), comment('given', 'emp')));
      await assertSucceeds(put('emp', note('x3'), comment('given', 'emp', { kind: 'handover' })));
    });
    await check('A10 only someone who may approve leaves "approved" or "asked for a revision" in the history', async () => {
      for (const kind of ['approve', 'revision', 'approved', 5]) await assertFails(put('emp', note('x4'), comment('given', 'emp', { kind, text: '' })));
      await assertFails(put('emp', note('x4'), comment('own', 'emp', { kind: 'approve', text: '' })));
      await assertSucceeds(put('mgr', note('x5'), comment('given', 'mgr', { kind: 'approve', text: '' })));
      await assertSucceeds(put('owner', note('x6'), comment('given', 'owner', { kind: 'revision', text: 'again' })));
      for (const kind of ['submit', 'request', 'delegate']) await assertSucceeds(put('emp', note(`x-${kind}`), comment('given', 'emp', { kind })));
    });
    await check('A11 nobody hides a note from the people who see its task, or changes what it says', async () => {
      await assertFails(merge('emp', note('c1'), { visibleTo: ['emp'] }));
      await assertFails(merge('mgr', note('c1'), { visibleTo: ['emp', 'mgr'] }));
      await assertFails(merge('mgr', note('c1'), { text: 'never mind' }));
    });
    await check('A11 when the task is given to someone else, its notes follow', async () => {
      const next = ['emp2', 'mgr', 'owner'];
      await assertSucceeds(merge('owner', web('given'), { assigneeIds: ['emp2'], visibleTo: next }));
      await assertSucceeds(merge('owner', note('c1'), { visibleTo: next }));
    });
  },

  async viewers() {
    console.log('5. Viewers of a shared board');
    await check('A12 a viewer cannot rename the parent of a piece, or cut the piece loose', async () => {
      await assertFails(merge('vi', band('piece'), { parentTitle: 'Mine' }));
      await assertFails(merge('vi', band('piece'), { parentTaskId: null, parentTitle: '' }));
    });
    await check('A12 the editor and the owner can; a parent\'s title has a limit on company boards too', async () => {
      await assertSucceeds(merge('ed', band('piece'), { parentTitle: 'New name' }));
      await assertSucceeds(merge('bob', band('piece'), { parentTaskId: null, parentTitle: '' }));
      await assertFails(merge('emp', web('given'), { parentTitle: 'x'.repeat(201) }));
      await assertSucceeds(merge('emp', web('given'), { parentTitle: 'x'.repeat(200) }));
    });
    await check('A13 someone who was made a viewer no longer edits or deletes what they once added', async () => {
      await assertFails(merge('vi', band('old'), { title: 'changed' }));
      await assertFails(merge('vi', band('old'), { assigneeIds: ['bob'] }));
      await assertFails(deleteDoc(at('vi', band('old'))));
    });
    await check('A13 they still move it when it is theirs, and hand it back when they leave', async () => {
      await assertSucceeds(merge('vi', band('hers'), { status: 'inprogress' }));
      await assertSucceeds(merge('vi', band('hers'), { assigneeIds: ['ed'] }));
    });
    await check('A13 an editor still edits and deletes what they added; the owner deletes anything', async () => {
      await assertSucceeds(merge('ed', band('eds'), { title: 'changed' }));
      await assertSucceeds(deleteDoc(at('ed', band('eds'))));
      await assertSucceeds(deleteDoc(at('bob', band('old'))));
    });
  }
};

// node authority.test.mjs [group …] runs only those groups.
for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(GROUPS)) { await seed(); await GROUPS[name](); }

await env.clearFirestore();
await env.cleanup();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exitCode = failures.length ? 1 : 0; // no process.exit: on Windows it can crash Node while connections close, and npm test stops there
