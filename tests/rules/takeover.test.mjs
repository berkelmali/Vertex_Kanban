/*
 * Taking over a company or a board through invites and board changes: each attack must be
 * refused, and the matching legitimate action must still work.
 * Needs the Firestore emulator on 127.0.0.1:8080 (see tests/README.md).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, arrayUnion } from 'firebase/firestore';

const rules = readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'demo-vertex-takeover',
  firestore: { rules, host: '127.0.0.1', port: 8080 }
});

const DAY = 86400000;
const future = Date.now() + 7 * DAY;
let passed = 0;
const failures = [];
async function check(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(name); console.log(`  ✗ ${name}\n      ${String(e.message).split('\n')[0]}`); }
}
const db = uid => env.authenticatedContext(uid).firestore();
const at = (uid, ...path) => doc(db(uid), ...path);
// cloud.js saves a change as a merge of only the changed fields.
const merge = (uid, path, patch) => setDoc(at(uid, ...path.split('/')), patch, { merge: true });

const NAMES = { owner: 'Olga', mgr: 'Mehmet', emp: 'Elif', gone: 'Gokce', out: 'Oscar', bob: 'Bora', ed: 'Emre' };
const invite = (id, extra) => ({
  id, code: id, type: 'org', orgId: 'acme', projectId: null, role: 'employee', managerId: 'owner', targetUserId: null,
  createdBy: 'owner', revoked: false, expiresAtMs: future, uses: 0, targetName: 'Acme', inviterName: NAMES.owner, ownerId: 'owner', ...extra
});
const direct = (id, targetUserId, extra) => invite(id, { code: null, targetUserId, status: 'pending', ...extra });
const boardInvite = (id, extra) => invite(id, { type: 'project', orgId: null, projectId: 'band', role: 'editor', createdBy: 'bob', ownerId: 'bob', inviterName: NAMES.bob, targetName: 'Band', ...extra });

/**
 * Acme: owner, manager mgr, employee emp. `gone` was a manager, created the board "old", and was
 * removed. `out` belongs to nothing but his own board. "band" is bob's shared board with editor ed.
 */
async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    const put = (path, data) => setDoc(doc(d, ...path.split('/')), data);
    const board = (id, extra) => put(`projects/${id}`, { id, scope: 'org', orgId: 'acme', name: id, color: '#0984e3', members: [], memberIds: [], editorIds: [], ...extra });
    const member = (userId, role, managerId) => put(`members/acme_${userId}`, { id: `acme_${userId}`, orgId: 'acme', userId, role, managerId });
    const task = (pid, id, extra) => put(`projects/${pid}/tasks/${id}`, { id, projectId: pid, title: 'Secret', status: 'todo', ...extra });
    await Promise.all([
      ...Object.entries(NAMES).map(([uid, name]) => put(`users/${uid}`, { id: uid, name, handle: `${uid}.x` })),
      put('orgs/acme', { id: 'acme', name: 'Acme', ownerId: 'owner' }),
      put('orgs/fake', { id: 'fake', name: 'Fake', ownerId: 'out' }),
      member('owner', 'owner', null), member('mgr', 'manager', 'owner'), member('emp', 'employee', 'mgr'),
      board('old', { ownerId: 'gone' }), board('web', { ownerId: 'mgr' }), board('demoted', { ownerId: 'emp' }),
      board('band', { scope: 'shared', orgId: null, ownerId: 'bob', members: [{ userId: 'ed', role: 'editor', addedAt: 'x' }], memberIds: ['ed'], editorIds: ['ed'] }),
      board('mine', { scope: 'personal', orgId: null, ownerId: 'out' }),
      task('old', 't', { orgId: 'acme', scope: 'org', assigneeIds: ['emp'], createdBy: 'owner', visibleTo: ['emp', 'owner'] }),
      task('band', 't', { scope: 'shared', assigneeIds: ['bob'], createdBy: 'bob' })
    ]);
    const put2 = i => put(`invites/${i.id}`, i);
    await Promise.all([
      invite('VX-LINK'), invite('VX-REVOKED', { revoked: true }), invite('VX-EXPIRED', { expiresAtMs: Date.now() - DAY }),
      direct('D-WAITING', 'out'), direct('D-DECLINE', 'out'), direct('D-ACCEPTED', 'gone', { status: 'accepted', role: 'manager' }), direct('D-DECLINED', 'out', { status: 'declined' }),
      direct('D-CANCELLED', 'out', { status: 'cancelled', revoked: true }), direct('D-EXPIRED', 'out', { expiresAtMs: Date.now() - DAY }),
      boardInvite('PJ-LINK'), boardInvite('PJ-DIRECT', { code: null, targetUserId: 'emp', status: 'pending', role: 'viewer' }),
      boardInvite('PJ-MINE', { projectId: 'mine', createdBy: 'out', ownerId: 'out', inviterName: NAMES.out }),
      // Invites as they could already stand in the database, rewritten before these rules.
      invite('X-ORG', { role: 'manager', createdBy: 'out', inviterName: NAMES.out }),
      boardInvite('X-BOARD', { createdBy: 'out', inviterName: NAMES.out }),
      invite('X-TYPE', { orgId: 'fake', projectId: 'band', createdBy: 'out', ownerId: 'out' })
    ].map(put2));
  });
}

const joinOrg = (uid, inviteId, role = 'employee', managerId = 'owner') => setDoc(at(uid, 'members', `acme_${uid}`), {
  id: `acme_${uid}`, orgId: 'acme', userId: uid, role, managerId, inviteId, department: '', jobTitle: '', joinedAt: 'x'
});
const joinBoard = (uid, pid, inviteId, role = 'editor') => updateDoc(at(uid, 'projects', pid), {
  scope: 'shared', members: arrayUnion({ userId: uid, role, addedAt: 'x' }), memberIds: arrayUnion(uid),
  ...(role === 'editor' ? { editorIds: arrayUnion(uid) } : {}), joinInviteId: inviteId
});

const GROUPS = {
  async company() {
    console.log('1. An invite cannot be turned into a way into a company');
    const change = (uid, id, patch) => merge(uid, `invites/${id}`, patch);
    await check('T1 an outsider cannot make a company invite', () => assertFails(setDoc(at('out', 'invites', 'VX-BAD'), invite('VX-BAD', { createdBy: 'out', inviterName: NAMES.out }))));
    await check('T1 a manager cannot either (only the owner invites)', () => assertFails(setDoc(at('mgr', 'invites', 'VX-BAD'), invite('VX-BAD', { createdBy: 'mgr', inviterName: NAMES.mgr }))));
    await check('T2 its maker cannot rewrite a board invite into a manager invite', () => assertFails(change('out', 'PJ-MINE', { type: 'org', orgId: 'acme', role: 'manager', managerId: 'owner' })));
    await check('T2 no field of what an invite grants can change, not even by the owner, not even together with revoking', async () => {
      const patches = [{ type: 'project' }, { orgId: 'fake' }, { projectId: 'web' }, { role: 'manager' }, { managerId: 'mgr' }, { targetUserId: 'out' },
        { createdBy: 'mgr' }, { ownerId: 'mgr' }, { code: 'VX-OTHER' }, { expiresAtMs: future + DAY }, { inviterName: 'Support' }, { uses: 0, role: 'manager' }];
      for (const p of patches) { await assertFails(change('owner', 'VX-LINK', p)); await assertFails(change('owner', 'VX-LINK', { ...p, revoked: true })); }
    });
    await check('T3 an invite that was already rewritten does not work: it is not the company owner\'s', () => assertFails(joinOrg('out', 'X-ORG', 'manager')));
    await check('T4 the owner makes a link and an invitation by Vertex ID', async () => {
      await assertSucceeds(setDoc(at('owner', 'invites', 'VX-NEW'), invite('VX-NEW', { role: 'manager' })));
      await assertSucceeds(setDoc(at('owner', 'invites', 'D-NEW'), direct('D-NEW', 'bob')));
    });
    await check('T4 someone joins with the link, and the use is counted', async () => {
      await assertSucceeds(joinOrg('out', 'VX-LINK'));
      await assertSucceeds(change('out', 'VX-LINK', { uses: 1 }));
    });
    await check('T4 the owner revokes the link; then nobody can join with it', async () => {
      await assertSucceeds(change('owner', 'VX-LINK', { revoked: true }));
      await assertFails(joinOrg('bob', 'VX-LINK'));
    });
  },

  async board() {
    console.log('2. Nor into a shared board');
    await check('T5 an outsider cannot make an invite for someone else\'s board', () => assertFails(setDoc(at('out', 'invites', 'PJ-BAD'), boardInvite('PJ-BAD', { createdBy: 'out', inviterName: NAMES.out }))));
    await check('T5 a board editor cannot either', () => assertFails(setDoc(at('ed', 'invites', 'PJ-BAD'), boardInvite('PJ-BAD', { createdBy: 'ed', inviterName: NAMES.ed }))));
    await check('T6 its maker cannot point an invite at another board', () => assertFails(merge('out', 'invites/PJ-MINE', { projectId: 'band' })));
    await check('T7 an invite that was already rewritten does not work, and the tasks stay unreadable', async () => {
      await assertFails(joinBoard('out', 'band', 'X-BOARD'));
      await assertFails(getDoc(at('out', 'projects', 'band', 'tasks', 't')));
    });
    await check('T7 a company invite is not a board invite', () => assertFails(joinBoard('out', 'band', 'X-TYPE', 'employee')));
    await check('T8 the board owner makes a link; an editor joins with it and reads the tasks', async () => {
      await assertSucceeds(setDoc(at('bob', 'invites', 'PJ-NEW'), boardInvite('PJ-NEW')));
      await assertSucceeds(joinBoard('out', 'band', 'PJ-NEW'));
      await assertSucceeds(merge('out', 'invites/PJ-NEW', { uses: 1 }));
      await assertSucceeds(getDoc(at('out', 'projects', 'band', 'tasks', 't')));
    });
    await check('T8 someone invited by Vertex ID joins as viewer, then accepts', async () => {
      await assertSucceeds(joinBoard('emp', 'band', 'PJ-DIRECT', 'viewer'));
      await assertSucceeds(merge('emp', 'invites/PJ-DIRECT', { status: 'accepted', respondedAt: 'x' }));
    });
    await check('T8 the board owner changes a role, removes someone, revokes the link and makes the board private', async () => {
      const members = [{ userId: 'ed', role: 'viewer', addedAt: 'x' }];
      await assertSucceeds(merge('bob', 'projects/band', { members, memberIds: ['ed'], editorIds: [] }));
      await assertSucceeds(merge('bob', 'projects/band', { members: [], memberIds: [], editorIds: [] }));
      await assertSucceeds(merge('bob', 'invites/PJ-LINK', { revoked: true }));
      await assertSucceeds(merge('bob', 'invites/PJ-DIRECT', { revoked: true })); // already accepted
      await assertSucceeds(merge('bob', 'projects/band', { scope: 'personal' }));
      await assertSucceeds(merge('bob', 'projects/band', { scope: 'shared', members: [], memberIds: [], editorIds: [] }));
    });
  },

  async removedManager() {
    console.log('3. A removed manager has no hold on the company boards they created');
    await check('T9 they cannot turn it into a personal or shared board, or move it elsewhere', async () => {
      for (const p of [{ scope: 'personal' }, { scope: 'shared' }, { scope: 'personal', orgId: null }, { orgId: 'fake' }, { ownerId: 'out' }, { memberIds: ['gone'] }, { name: 'Mine now' }]) {
        await assertFails(merge('gone', 'projects/old', p));
      }
    });
    await check('T9 they cannot read its tasks, delete it, or invite people to it', async () => {
      await assertFails(getDoc(at('gone', 'projects', 'old', 'tasks', 't')));
      await assertFails(deleteDoc(at('gone', 'projects', 'old')));
      await assertFails(setDoc(at('gone', 'invites', 'PJ-OLD'), boardInvite('PJ-OLD', { projectId: 'old', createdBy: 'gone', ownerId: 'gone', inviterName: NAMES.gone })));
    });
    await check('T10 someone demoted to employee cannot change or delete the board they created', async () => {
      await assertFails(merge('emp', 'projects/demoted', { name: 'x' }));
      await assertFails(deleteDoc(at('emp', 'projects', 'demoted')));
    });
    await check('T11 even an active manager or the owner cannot take a company board out of the company', async () => {
      for (const uid of ['mgr', 'owner']) for (const p of [{ scope: 'personal' }, { scope: 'shared', orgId: null }, { orgId: 'fake' }, { ownerId: 'gone' }]) await assertFails(merge(uid, 'projects/web', p));
    });
    await check('T11 a personal board cannot be pushed into a company', () => assertFails(merge('out', 'projects/mine', { scope: 'org', orgId: 'acme' })));
    await check('T12 an active manager makes, edits and closes their company board; only the owner really deletes it', async () => {
      await assertSucceeds(setDoc(at('mgr', 'projects', 'new'), { id: 'new', scope: 'org', orgId: 'acme', ownerId: 'mgr', name: 'New', color: '#0984e3', members: [], memberIds: [], editorIds: [] }));
      await assertSucceeds(merge('mgr', 'projects/new', { name: 'Renamed', color: '#22c55e' }));
      await assertFails(deleteDoc(at('mgr', 'projects', 'new')));
      await assertSucceeds(merge('mgr', 'projects/new', { deletedAt: 'x', deletedBy: 'mgr' }));
      await assertSucceeds(deleteDoc(at('owner', 'projects', 'new')));
    });
    await check('T12 the company owner edits and deletes a board whose creator was removed', async () => {
      await assertSucceeds(merge('owner', 'projects/old', { name: 'Renamed' }));
      await assertSucceeds(deleteDoc(at('owner', 'projects', 'old')));
    });
  },

  async reopening() {
    console.log('4. A closed invitation stays closed');
    const answer = (uid, id, status, extra = {}) => merge(uid, `invites/${id}`, { status, respondedAt: 'y', ...extra });
    await check('T13 a removed member cannot reopen the invitation they accepted, or join with it again', async () => {
      await assertFails(answer('gone', 'D-ACCEPTED', 'pending'));
      await assertFails(joinOrg('gone', 'D-ACCEPTED', 'manager'));
    });
    await check('T13 declined, cancelled and expired invitations cannot be reopened, accepted or used', async () => {
      for (const id of ['D-DECLINED', 'D-CANCELLED', 'D-EXPIRED']) {
        await assertFails(answer('out', id, 'pending', { revoked: false }));
        await assertFails(answer('out', id, 'accepted'));
        await assertFails(joinOrg('out', id));
      }
    });
    await check('T14 revoking is one-way, also for the owner; so is an expired date', async () => {
      await assertFails(merge('owner', 'invites/VX-REVOKED', { revoked: false }));
      await assertFails(merge('owner', 'invites/D-CANCELLED', { revoked: false, status: 'pending' }));
      await assertFails(merge('owner', 'invites/D-CANCELLED', { status: 'pending' }));
      await assertFails(merge('owner', 'invites/VX-EXPIRED', { expiresAtMs: future }));
      for (const id of ['VX-REVOKED', 'VX-EXPIRED']) await assertFails(joinOrg('bob', id));
    });
    await check('T14 only the invited person answers, and only with yes or no', async () => {
      await assertFails(answer('bob', 'D-WAITING', 'accepted'));
      await assertFails(answer('out', 'D-WAITING', 'cancelled'));
      await assertFails(answer('out', 'D-WAITING', 'accepted', { role: 'manager' }));
      await assertFails(merge('bob', 'invites/D-WAITING', { revoked: true }));
    });
    await check('T15 the invited person joins, then accepts (the order the app uses)', async () => {
      await assertSucceeds(joinOrg('out', 'D-WAITING'));
      await assertSucceeds(answer('out', 'D-WAITING', 'accepted'));
    });
    await check('T15 or declines; and the owner cancels one that is waiting', async () => {
      await assertSucceeds(answer('out', 'D-DECLINE', 'declined'));
      await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'invites', 'D-LATER'), direct('D-LATER', 'bob')));
      await assertSucceeds(merge('owner', 'invites/D-LATER', { revoked: true, status: 'cancelled' }));
      await assertFails(joinOrg('bob', 'D-LATER'));
    });
  }
};

// node takeover.test.mjs [group …] runs only those groups.
for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(GROUPS)) { await seed(); await GROUPS[name](); }

await env.clearFirestore();
await env.cleanup();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exitCode = failures.length ? 1 : 0; // no process.exit: on Windows it can crash Node while connections close, and npm test stops there
