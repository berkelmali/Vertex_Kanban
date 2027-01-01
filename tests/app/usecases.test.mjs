/*
 * Use-case tests for the Vertex management system (local mode, real app code).
 *   node tests/app/usecases.test.mjs
 * Each test name starts with its use-case id (see tests/README.md).
 */
import { controls, USES } from './tour-inventory.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import {
  newWorld, group, test, ok, eq, summary, signUp, as, id, PASSWORD, FakeElement, fakeDom, fakeImaging, imageFile, MAGIC
} from './harness.mjs';

const src = file => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

const CODE_RE = /^(VX|PJ)-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

/** Company: Olga (owner) → Mert (manager) → Can, Zeynep (employees); Ece reports to Olga. */
async function company() {
  const w = newWorld();
  const { orgId } = await signUp(w, 'Olga Owner', 'olga@t.io', { mode: 'create', orgName: 'Acme' });
  const mgrLink = w.OrgManager.createInvite(orgId, { role: 'manager' }).invite.code;
  await signUp(w, 'Mert Manager', 'mert@t.io', { mode: 'join', inviteCode: mgrLink });
  await as(w, 'olga@t.io');
  const empLink = w.OrgManager.createInvite(orgId, { role: 'employee', managerId: id(w, 'mert.manager') }).invite.code;
  const toOlga = w.OrgManager.createInvite(orgId, { role: 'employee' }).invite.code;
  await signUp(w, 'Can Employee', 'can@t.io', { mode: 'join', inviteCode: empLink });
  await signUp(w, 'Zeynep Employee', 'zeynep@t.io', { mode: 'join', inviteCode: empLink });
  await signUp(w, 'Ece Employee', 'ece@t.io', { mode: 'join', inviteCode: toOlga });
  await as(w, 'olga@t.io');
  const project = w.ProjectManager.create({ name: 'Website', scope: 'org', orgId }).project;
  return { w, orgId, project };
}

/* ═════════ A. Accounts and Vertex ID ═════════ */
group('A. Accounts and Vertex ID');

await test('UC-A1 sign-up suggests a Vertex ID from a Turkish name', async () => {
  const w = newWorld();
  await signUp(w, 'Çağla Şenyiğit', 'cagla@t.io');
  eq(w.AuthManager.getProfile().handle, 'cagla.senyigit');
});

await test('UC-A2 duplicate email, taken / reserved / malformed IDs are refused', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const dupEmail = await w.AuthManager.register({ name: 'Ada Two', email: 'ADA@t.io', password: PASSWORD });
  ok(!dupEmail.ok && /already registered/.test(dupEmail.msg), dupEmail.msg);
  const taken = w.AuthManager.validateHandle('ada.lovelace');
  ok(!taken.ok && taken.suggestion === 'ada.lovelace2', JSON.stringify(taken));
  ok(!w.AuthManager.validateHandle('admin').ok, 'reserved ID accepted');
  ok(!w.AuthManager.validateHandle('9lives').ok, 'ID starting with a digit accepted');
  ok(!w.AuthManager.validateHandle('a..b').ok, 'double dot accepted');
  ok(!w.AuthManager.validateHandle('ab').ok, 'too short accepted');
});

await test('UC-A3 sign in with email or @Vertex ID; wrong password refused', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  await w.AuthManager.logout();
  ok((await w.AuthManager.login('ada@t.io', PASSWORD)).ok, 'email login failed');
  await w.AuthManager.logout();
  ok((await w.AuthManager.login('@ada.lovelace', PASSWORD)).ok, 'Vertex ID login failed');
  await w.AuthManager.logout();
  ok(!(await w.AuthManager.login('ada@t.io', 'wrong-pass')).ok, 'wrong password accepted');
});

await test('UC-A4 renaming a Vertex ID frees the old one', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  ok((await w.AuthManager.updateProfile({ handle: 'countess.ada' })).ok, 'rename failed');
  await signUp(w, 'Another Ada', 'ada2@t.io', { handle: 'ada.lovelace' });
  eq(w.AuthManager.getProfile().handle, 'ada.lovelace');
});

/* ═════════ B. Invite codes ═════════ */
group('B. Invite codes');

await test('UC-B1 company link: VX- code, stored under the code itself', async () => {
  const { w, orgId } = await company();
  const inv = w.OrgManager.createInvite(orgId, { role: 'employee' }).invite;
  ok(CODE_RE.test(inv.code) && inv.code.startsWith('VX-'), inv.code);
  eq(inv.id, inv.code, 'document id should be the code');
  eq([inv.targetName, inv.ownerId === w.OrgManager.getOrg(orgId).ownerId], ['Acme', true]);
});

await test('UC-B2 every board link gets its own code; codes differ across boards', async () => {
  const w = newWorld();
  await signUp(w, 'Bora Owner', 'bora@t.io');
  const a = w.ProjectManager.create({ name: 'Board A', scope: 'personal' }).project;
  const b = w.ProjectManager.create({ name: 'Board B', scope: 'personal' }).project;
  const codes = [
    w.InviteManager.createProjectLink(a.id, 'editor').invite.code,
    w.InviteManager.createProjectLink(a.id, 'viewer').invite.code,
    w.InviteManager.createProjectLink(b.id, 'editor').invite.code
  ];
  ok(codes.every(c => CODE_RE.test(c) && c.startsWith('PJ-')), codes.join(', '));
  eq(new Set(codes).size, 3, 'codes are not unique');
  eq(w.InviteManager.listLinks({ projectId: a.id }).length, 2);
  eq(w.ProjectManager.getById(a.id).scope, 'shared', 'creating a link should share the board');
});

await test('UC-B3 600 links across 3 boards and a company are all unique', async () => {
  const { w, orgId } = await company();
  const boards = [1, 2, 3].map(n => w.ProjectManager.create({ name: `Board ${n}`, scope: 'personal' }).project);
  const codes = [];
  for (let i = 0; i < 150; i++) {
    boards.forEach(b => codes.push(w.InviteManager.createProjectLink(b.id, 'viewer').invite.code));
    codes.push(w.OrgManager.createInvite(orgId, { role: 'employee' }).invite.code);
  }
  eq(codes.length, 600);
  eq(new Set(codes).size, 600, 'duplicate code generated');
  ok(codes.every(c => CODE_RE.test(c)), 'a code has the wrong format');
});

await test('UC-B4 codes are found case-insensitively and inside pasted links', async () => {
  const { w, orgId } = await company();
  const code = w.OrgManager.createInvite(orgId, { role: 'employee' }).invite.code;
  ok(w.InviteManager.findByCode(code.toLowerCase()), 'lower-case code not found');
  ok(w.InviteManager.findByCode(`http://localhost:8765/?invite=${code}`), 'code inside a link not found');
  ok(!w.InviteManager.findByCode('VX-NOPE-NOPE'), 'unknown code found');
});

await test('UC-B5 a board code joins only its own board, with the link role', async () => {
  const w = newWorld();
  await signUp(w, 'Bora Owner', 'bora@t.io');
  const a = w.ProjectManager.create({ name: 'Board A', scope: 'personal' }).project;
  const b = w.ProjectManager.create({ name: 'Board B', scope: 'personal' }).project;
  const viewerCode = w.InviteManager.createProjectLink(a.id, 'viewer').invite.code;
  w.InviteManager.createProjectLink(b.id, 'editor');
  const joined = await signUp(w, 'Ida Invited', 'ida@t.io', { mode: 'join', inviteCode: viewerCode });
  ok(joined.joined.ok, joined.joined.msg);
  eq([w.ProjectManager.roleOf(w.ProjectManager.getById(a.id)), w.ProjectManager.roleOf(w.ProjectManager.getById(b.id))], ['viewer', null]);
});

await test('UC-B6 revoked and expired codes are refused; uses count new members only', async () => {
  const w = newWorld();
  await signUp(w, 'Bora Owner', 'bora@t.io');
  const board = w.ProjectManager.create({ name: 'Board', scope: 'personal' }).project;
  const live = w.InviteManager.createProjectLink(board.id, 'editor').invite;
  const revoked = w.InviteManager.createProjectLink(board.id, 'editor').invite;
  const expired = w.InviteManager.createProjectLink(board.id, 'editor').invite;
  w.InviteManager.revoke(revoked.id);
  w.DataStore.update('invites', expired.id, { expiresAtMs: Date.now() - 1000, expiresAt: new Date(Date.now() - 1000).toISOString() });
  ok(!w.InviteManager.findByCode(revoked.code), 'revoked code still works');
  ok(!w.InviteManager.findByCode(expired.code), 'expired code still works');
  await signUp(w, 'First Joiner', 'j1@t.io', { mode: 'join', inviteCode: live.code });
  const again = await w.InviteManager.acceptCode(live.code);
  ok(again.ok && again.already, 'second accept by the same person should be a no-op');
  await signUp(w, 'Second Joiner', 'j2@t.io', { mode: 'join', inviteCode: live.code });
  eq(w.DataStore.get('invites', live.id).uses, 2, 'use count');
});

await test('UC-B7 invitation by Vertex ID: only the invited person can accept', async () => {
  const w = newWorld();
  await signUp(w, 'Tara Target', 'tara@t.io');
  await signUp(w, 'Omar Other', 'omar@t.io');
  await signUp(w, 'Bora Owner', 'bora@t.io');
  const board = w.ProjectManager.create({ name: 'Board', scope: 'personal' }).project;
  ok(!(await w.InviteManager.inviteByHandle('@bora.owner', { type: 'project', projectId: board.id })).ok, 'could invite yourself');
  ok(!(await w.InviteManager.inviteByHandle('@nobody.here', { type: 'project', projectId: board.id })).ok, 'unknown ID accepted');
  const inv = await w.InviteManager.inviteByHandle('@tara.target', { type: 'project', projectId: board.id, role: 'editor' });
  ok(inv.ok, inv.msg);
  ok(!(await w.InviteManager.inviteByHandle('@tara.target', { type: 'project', projectId: board.id })).ok, 'duplicate invitation accepted');
  await as(w, 'omar@t.io');
  ok(!(await w.InviteManager.respond(inv.invite.id, true)).ok, 'someone else accepted the invitation');
  await as(w, 'tara@t.io');
  eq(w.InviteManager.pendingFor().length, 1, 'pending invitations for Tara');
  ok((await w.InviteManager.respond(inv.invite.id, true)).ok, 'Tara could not accept');
  eq(w.ProjectManager.roleOf(w.ProjectManager.getById(board.id)), 'editor');
});

await test('UC-B8 declining notifies the inviter and gives no access', async () => {
  const w = newWorld();
  await signUp(w, 'Tara Target', 'tara@t.io');
  await signUp(w, 'Bora Owner', 'bora@t.io');
  const board = w.ProjectManager.create({ name: 'Board', scope: 'personal' }).project;
  const inv = (await w.InviteManager.inviteByHandle('tara.target', { type: 'project', projectId: board.id })).invite;
  await as(w, 'tara@t.io');
  ok((await w.InviteManager.respond(inv.id, false)).declined, 'decline failed');
  eq(w.ProjectManager.roleOf(w.ProjectManager.getById(board.id)), null);
  await as(w, 'bora@t.io');
  ok(w.NotificationManager.mine().some(n => /declined/.test(n.text)), 'inviter not told');
});

await test('UC-B9 company link sets role and manager; project link lands on the project', async () => {
  const { w, orgId, project } = await company();
  const projLink = w.OrgManager.createInvite(orgId, { role: 'employee', managerId: id(w, 'mert.manager'), projectId: project.id }).invite.code;
  const r = await signUp(w, 'New Hire', 'new@t.io', { mode: 'join', inviteCode: projLink });
  eq([r.joined.projectId, w.OrgManager.getRole(orgId, id(w, 'new.hire'))], [project.id, 'employee']);
  eq(w.OrgManager.getMember(orgId, id(w, 'new.hire')).managerId, id(w, 'mert.manager'));
});

/* ═════════ C. Hierarchy and management ═════════ */
group('C. Hierarchy and management');

await test('UC-C1 who may assign whom (owner all, manager own team, employee self)', async () => {
  const { w, orgId } = await company();
  const names = ids => ids.map(x => w.OrgManager.userName(x).split(' ')[0]).sort();
  eq(names(w.PermissionGuard.assignableUserIds(orgId)), ['Can', 'Ece', 'Mert', 'Olga', 'Zeynep']);
  await as(w, 'mert@t.io');
  eq(names(w.PermissionGuard.assignableUserIds(orgId)), ['Can', 'Mert', 'Zeynep']);
  await as(w, 'can@t.io');
  eq(names(w.PermissionGuard.assignableUserIds(orgId)), ['Can']);
});

await test('UC-C2 reporting lines cannot form a loop; employees cannot be managers', async () => {
  const { w, orgId } = await company();
  ok(!w.OrgManager.setManager(orgId, id(w, 'mert.manager'), id(w, 'can.employee')).ok, 'loop accepted');
  ok(!w.OrgManager.setManager(orgId, id(w, 'ece.employee'), id(w, 'zeynep.employee')).ok, 'employee accepted as manager');
  ok(w.OrgManager.setManager(orgId, id(w, 'ece.employee'), id(w, 'mert.manager')).ok, 'valid move refused');
});

await test('UC-C3 demoting a manager moves the team up and updates who sees their tasks', async () => {
  const { w, orgId, project } = await company();
  const t = w.TaskManager.create({ projectId: project.id, title: 'Can task', dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee')] }).task;
  ok(t.visibleTo.includes(id(w, 'mert.manager')), 'manager should see report task');
  ok(w.OrgManager.setRole(orgId, id(w, 'mert.manager'), 'employee').ok, 'demotion failed');
  eq(w.OrgManager.getMember(orgId, id(w, 'can.employee')).managerId, id(w, 'olga.owner'));
  ok(!w.TaskManager.getById(t.id).visibleTo.includes(id(w, 'mert.manager')), 'former manager still in visibleTo');
});

await test('UC-C4 removing a member: open tasks move to their manager, done tasks stay', async () => {
  const { w, orgId, project } = await company();
  const can = id(w, 'can.employee');
  const open = w.TaskManager.create({ projectId: project.id, title: 'Open', dueDate: '2026-12-20', assigneeIds: [can] }).task;
  const done = w.TaskManager.create({ projectId: project.id, title: 'Done', dueDate: '2026-12-20', assigneeIds: [can], status: 'done' }).task;
  ok(!w.OrgManager.removeMember(orgId, id(w, 'olga.owner')).ok, 'owner removed');
  ok(w.OrgManager.removeMember(orgId, can).ok, 'remove failed');
  eq(w.TaskManager.getById(open.id).assigneeIds, [id(w, 'mert.manager')]);
  eq(w.TaskManager.getById(done.id).assigneeIds, [can]);
  await as(w, 'mert@t.io');
  ok(!w.OrgManager.removeMember(orgId, id(w, 'zeynep.employee')).ok, 'manager removed a member');
});

await test('UC-C5 a manager with a team cannot leave; an employee can', async () => {
  const { w, orgId } = await company();
  await as(w, 'mert@t.io');
  ok(!w.OrgManager.leaveOrg(orgId).ok, 'manager with reports left');
  await as(w, 'ece@t.io');
  ok(w.OrgManager.leaveOrg(orgId).ok, 'employee could not leave');
  ok(!w.OrgManager.getMember(orgId, id(w, 'ece.employee')), 'still a member');
});

await test('UC-C6 only owner/managers create company projects; deletion rights', async () => {
  const { w, orgId } = await company();
  await as(w, 'can@t.io');
  ok(!w.ProjectManager.create({ name: 'Nope', scope: 'org', orgId }).ok, 'employee created a company project');
  await as(w, 'mert@t.io');
  const mine = w.ProjectManager.create({ name: 'Team board', scope: 'org', orgId }).project;
  ok(mine, 'manager could not create a company project');
  await as(w, 'can@t.io');
  ok(!w.ProjectManager.deleteProject(mine.id).ok, 'employee deleted a project');
  await as(w, 'olga@t.io');
  ok(w.ProjectManager.deleteProject(mine.id).ok, 'owner could not delete');
});

/* ═════════ D. Tasks, approval, visibility ═════════ */
group('D. Tasks, approval, visibility');

await test('UC-D1 employees can only assign themselves', async () => {
  const { w, project } = await company();
  await as(w, 'can@t.io');
  const r = w.TaskManager.create({ projectId: project.id, title: 'x', dueDate: '2026-12-20', assigneeIds: [id(w, 'zeynep.employee')] });
  ok(!r.ok, 'assigned a colleague');
  const self = w.TaskManager.create({ projectId: project.id, title: 'mine', dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee'), id(w, 'zeynep.employee')] });
  eq(self.task.assigneeIds, [id(w, 'can.employee')], 'colleague should be dropped');
});

await test('UC-D2 approval flow: Done → In Review → approve / revision with note', async () => {
  const { w, project } = await company();
  await as(w, 'mert@t.io');
  const t = w.TaskManager.create({ projectId: project.id, title: 'Pricing', dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee')], requiresApproval: true }).task;
  await as(w, 'can@t.io');
  ok(w.NotificationManager.mine().some(n => n.type === 'assigned'), 'assignee not notified');
  w.TaskManager.moveTask(t.id, 'inprogress');
  w.TaskManager.moveTask(t.id, 'done');
  eq(w.TaskManager.getById(t.id).status, 'inreview', 'should wait for approval');
  await as(w, 'mert@t.io');
  ok(w.NotificationManager.mine().some(n => n.type === 'submitted'), 'reviewer not notified');
  ok(!w.TaskManager.requestRevision(t.id, '').ok, 'revision without a note');
  ok(w.TaskManager.requestRevision(t.id, 'Fix totals').ok, 'revision failed');
  eq(w.TaskManager.getById(t.id).status, 'inprogress');
  await as(w, 'can@t.io');
  w.TaskManager.submitForReview(t.id, 'fixed');
  await as(w, 'mert@t.io');
  ok(w.TaskManager.approve(t.id).ok, 'approve failed');
  eq([w.TaskManager.getById(t.id).status, w.TaskManager.getById(t.id).approvedBy], ['done', id(w, 'mert.manager')]);
  await as(w, 'can@t.io');
  ok(!w.TaskManager.moveTask(t.id, 'inprogress').ok, 'approved task reopened by assignee');
});

await test('UC-D3 visibleTo = assignee + assigner + owner + managers above', async () => {
  const { w, project } = await company();
  const t = w.TaskManager.create({ projectId: project.id, title: 'x', dueDate: '2026-12-20', assigneeIds: [id(w, 'zeynep.employee')] }).task;
  const who = t.visibleTo.map(x => w.OrgManager.userName(x).split(' ')[0]).sort();
  eq(who, ['Mert', 'Olga', 'Zeynep']);
});

await test('UC-D4 colleagues do not see each other’s tasks; managers see their team', async () => {
  const { w, project } = await company();
  const t = w.TaskManager.create({ projectId: project.id, title: 'Zeynep only', dueDate: '2026-12-20', assigneeIds: [id(w, 'zeynep.employee')] }).task;
  await as(w, 'can@t.io');
  ok(!w.PermissionGuard.canViewTask(w.TaskManager.getById(t.id)), 'colleague can see it');
  await as(w, 'ece@t.io');
  ok(!w.PermissionGuard.canViewTask(w.TaskManager.getById(t.id)), 'other team can see it');
  await as(w, 'mert@t.io');
  ok(w.PermissionGuard.canViewTask(w.TaskManager.getById(t.id)), 'manager cannot see it');
});

await test('UC-D5 assignees request changes instead of editing', async () => {
  const { w, project } = await company();
  const t = w.TaskManager.create({ projectId: project.id, title: 'Spec', dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee')] }).task;
  await as(w, 'can@t.io');
  ok(!w.TaskManager.update(t.id, { dueDate: '2027-01-01' }).ok, 'assignee edited the due date');
  ok(w.TaskManager.requestChange(t.id, 'Need one more week').ok, 'request failed');
  await as(w, 'olga@t.io');
  ok(w.NotificationManager.mine().some(n => n.type === 'request'), 'assigner not told');
});

await test('UC-D6 whoever works on their own task cannot switch off the approval asked for it; the owner and the manager above can', async () => {
  const { w, project } = await company();
  const T = w.TaskManager;
  await as(w, 'can@t.io');
  const t = T.create({ projectId: project.id, title: 'Invoice', dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee')] }).task;
  await as(w, 'olga@t.io');
  ok(T.update(t.id, { requiresApproval: true }).ok, 'the owner could not ask for approval');
  await as(w, 'can@t.io');
  const r = T.update(t.id, { title: 'Sneaky', requiresApproval: false, status: 'done' });
  ok(!r.ok && /approv/i.test(r.msg), 'they switched it off');
  eq([T.getById(t.id).title, T.getById(t.id).requiresApproval, T.getById(t.id).status], ['Invoice', true, 'todo'], 'part of the refused change was kept');
  ok(T.update(t.id, { title: 'Invoice 7', requiresApproval: true }).ok, 'they can no longer edit their own task');
  ok(!w.PermissionGuard.canLiftApproval(T.getById(t.id)), 'the form would offer it');
  const free = T.create({ projectId: project.id, title: 'Free', dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee')] }).task;
  ok(T.update(free.id, { requiresApproval: false }).ok && T.update(free.id, { requiresApproval: true }).ok, 'a task without approval, or asking for it');
  await as(w, 'mert@t.io');
  ok(w.PermissionGuard.canLiftApproval(T.getById(t.id)), 'the manager above may not');
  await as(w, 'olga@t.io');
  ok(T.update(t.id, { requiresApproval: false }).ok && !T.getById(t.id).requiresApproval, 'the owner may not');
});

await test('UC-D7 giving a company task to someone else and showing it to them is one change', async () => {
  const { w, project } = await company();
  await as(w, 'mert@t.io');
  const t = w.TaskManager.create({ projectId: project.id, title: 'Cart', dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee')] }).task;
  w.TaskManager.addComment(t.id, 'half done');
  const writes = [];
  const real = w.DataStore.update;
  w.DataStore.update = (name, docId, patch) => { if (docId === t.id) writes.push(Object.keys(patch)); return real(name, docId, patch); };
  ok(w.TaskManager.update(t.id, { assigneeIds: [id(w, 'zeynep.employee')] }).ok);
  w.DataStore.update = real;
  ok(writes.length === 1 && writes[0].includes('assigneeIds') && writes[0].includes('visibleTo'), `writes: ${JSON.stringify(writes)}`);
  const seen = w.TaskManager.getById(t.id).visibleTo;
  ok(seen.includes(id(w, 'zeynep.employee')) && !seen.includes(id(w, 'can.employee')), 'the wrong people see it');
  eq(w.TaskManager.getComments(t.id)[0].visibleTo, seen, 'the comment stayed with the old people');
});

/* ═════════ E. Shared boards ═════════ */
group('E. Shared boards');

async function sharedBoard() {
  const w = newWorld();
  await signUp(w, 'Vera Viewer', 'vera@t.io');
  await signUp(w, 'Emre Editor', 'emre@t.io');
  await signUp(w, 'Bora Owner', 'bora@t.io');
  const board = w.ProjectManager.create({ name: 'Side project', scope: 'personal' }).project;
  const seed = w.TaskManager.create({ projectId: board.id, title: 'Seed', dueDate: '2026-12-20' }).task;
  const ed = w.InviteManager.createProjectLink(board.id, 'editor').invite.code;
  const vi = w.InviteManager.createProjectLink(board.id, 'viewer').invite.code;
  await as(w, 'emre@t.io'); await w.InviteManager.acceptCode(ed);
  await as(w, 'vera@t.io'); await w.InviteManager.acceptCode(vi);
  await as(w, 'bora@t.io');
  return { w, board, seed };
}

await test('UC-E1 sharing turns the board and its tasks into shared ones', async () => {
  const { w, board, seed } = await sharedBoard();
  eq([w.ProjectManager.getById(board.id).scope, w.TaskManager.getById(seed.id).scope], ['shared', 'shared']);
  eq(w.ProjectManager.getById(board.id).memberIds.length, 2);
  eq(w.ProjectManager.getById(board.id).editorIds, [id(w, 'emre.editor')]);
});

await test('UC-E2 editors add and assign; viewers only move their own tasks', async () => {
  const { w, board } = await sharedBoard();
  await as(w, 'emre@t.io');
  const t = w.TaskManager.create({ projectId: board.id, title: 'For Vera', dueDate: '2026-12-20', assigneeIds: [id(w, 'vera.viewer')] });
  ok(t.ok, t.msg);
  await as(w, 'vera@t.io');
  ok(!w.TaskManager.create({ projectId: board.id, title: 'x', dueDate: '2026-12-20' }).ok, 'viewer created a task');
  ok(!w.TaskManager.update(t.task.id, { title: 'hacked' }).ok, 'viewer edited a task');
  ok(w.TaskManager.moveTask(t.task.id, 'inprogress').ok, 'viewer could not move own task');
});

await test('UC-E3 leaving returns open tasks to the owner; private only when empty', async () => {
  const { w, board } = await sharedBoard();
  const t = w.TaskManager.create({ projectId: board.id, title: 'Emre work', dueDate: '2026-12-20', assigneeIds: [id(w, 'emre.editor')] }).task;
  ok(!w.ProjectManager.makePrivate(board.id).ok, 'made private with members');
  await as(w, 'emre@t.io');
  ok(w.ProjectManager.leave(board.id).ok, 'leave failed');
  eq(w.TaskManager.getById(t.id).assigneeIds, [id(w, 'bora.owner')]);
  await as(w, 'bora@t.io');
  ok(w.ProjectManager.removeMember(board.id, id(w, 'vera.viewer')).ok, 'remove failed');
  ok(w.ProjectManager.makePrivate(board.id).ok, 'could not make private when empty');
});

await test('UC-E5 private again: what an editor added stays with the board owner, in every view, and is no longer the editor\'s', async () => {
  const { w, board } = await sharedBoard();
  await as(w, 'emre@t.io');
  const t = w.TaskManager.create({ projectId: board.id, title: 'Added by Emre', dueDate: '2026-01-05', assigneeIds: [id(w, 'emre.editor')] }).task;
  await as(w, 'bora@t.io');
  w.ProjectManager.removeMember(board.id, id(w, 'emre.editor'));
  w.ProjectManager.removeMember(board.id, id(w, 'vera.viewer'));
  ok(w.ProjectManager.makePrivate(board.id).ok, 'could not make private');
  const now = () => w.TaskManager.getById(t.id);
  ok(w.TaskManager.getByProject(board.id).some(x => x.id === t.id), 'the task left the owner\'s board');
  ok(w.PersonalPlanner.plannableTasks().some(x => x.id === t.id), 'the task is missing from Today\'s open tasks');
  ok(w.TaskManager.update(t.id, { ...now(), title: 'Renamed by Bora' }).ok, 'the owner could not edit it');
  ok(w.TaskManager.moveTask(t.id, 'inprogress').ok, 'the owner could not move it');
  ok(w.PermissionGuard.canDelegate(now()), 'the owner could not split it');
  ok(w.PersonalPlanner.addTaskToDay(t.id, w.Utils.dayStr(), 10).ok !== false, 'the owner could not plan it');
  ok(check(w).length === 1, 'the owner was not told that it is overdue');
  await as(w, 'emre@t.io');
  eq([w.PermissionGuard.canViewTask(now()), w.PermissionGuard.canEditTask(now()), w.PersonalPlanner.plannableTasks().some(x => x.id === t.id)],
    [false, false, false], 'the removed editor still has it');
  eq(check(w), [], 'the removed editor is still reminded');
  await as(w, 'bora@t.io');
  ok(w.TaskManager.deleteTask(t.id).ok, 'the owner could not delete it');
});

await test('UC-E6 on a shared board a task is deleted only by who added it or the board owner; a refused delete touches nothing', async () => {
  const { w, board, seed } = await sharedBoard();
  const [bora, emre] = [id(w, 'bora.owner'), id(w, 'emre.editor')];
  const add = title => w.TaskManager.create({ projectId: board.id, title, dueDate: '2026-12-20', assigneeIds: [bora] }).task;
  const piece = w.TaskManager.create({ projectId: board.id, title: 'Piece', dueDate: '2026-12-20', parentTaskId: seed.id, assigneeIds: [bora] }).task;
  const extra = add('Added by Bora');
  await as(w, 'emre@t.io');
  const mine = add('Added by Emre');
  const second = add('Emre again');
  const third = add('Emre once more');
  ok(w.TaskManager.addComment(seed.id, 'My own comment').ok, 'an editor could not comment');
  const told = () => w.DataStore.find('notifications', n => n.type === 'deleted').length;

  const seedTask = w.TaskManager.getById(seed.id);
  ok(w.PermissionGuard.canEditTask(seedTask) && !w.PermissionGuard.canDeleteTask(seedTask), 'an editor should edit it but not delete it');
  const refused = w.TaskManager.deleteTask(seed.id);
  ok(!refused.ok && /added this task or the board owner/.test(refused.msg), refused.msg);
  ok(w.TaskManager.getById(seed.id), 'the task is gone');
  eq(w.TaskManager.getComments(seed.id).filter(c => c.text === 'My own comment').length, 1, 'the refused delete took a comment');
  eq(w.TaskManager.getById(piece.id).parentTaskId, seed.id, 'the refused delete unlinked a sub-task');
  eq(told(), 0, 'people were told about a delete that did not happen');

  ok(w.TaskManager.deleteTask(mine.id).ok && !w.TaskManager.getById(mine.id), 'an editor could not delete their own task');
  await as(w, 'bora@t.io');
  ok(w.TaskManager.deleteTask(second.id).ok && !w.TaskManager.getById(second.id), 'the board owner could not delete an editor\'s task');
  ok(w.TaskManager.deleteTask(extra.id).ok, 'the board owner could not delete their own task');
  ok(w.ProjectManager.setMemberRole(board.id, emre, 'viewer').ok);
  await as(w, 'emre@t.io');
  ok(!w.TaskManager.deleteTask(third.id).ok && w.TaskManager.getById(third.id), 'a viewer deleted a task');
});

await test('UC-E7 who left or was removed from a shared board hears nothing more about its tasks; those still on it do', async () => {
  const { w, board } = await sharedBoard();
  await as(w, 'emre@t.io');
  const t = w.TaskManager.create({ projectId: board.id, title: 'Added by Emre', dueDate: '2026-12-20', assigneeIds: [id(w, 'vera.viewer')] }).task;
  const heard = () => w.NotificationManager.mine().filter(n => n.taskTitle === 'Added by Emre').length;
  await as(w, 'bora@t.io');
  w.TaskManager.addComment(t.id, 'While Emre is here');
  ok(w.ProjectManager.removeMember(board.id, id(w, 'emre.editor')).ok, 'remove failed');
  w.TaskManager.addComment(t.id, 'After Emre was removed');
  ok(w.TaskManager.moveTask(t.id, 'inprogress').ok, 'move failed');
  ok(w.TaskManager.update(t.id, { title: 'Added by Emre', priority: 'high' }).ok, 'edit failed');
  await as(w, 'emre@t.io');
  eq(heard(), 1, 'Emre should only have heard the first comment');
  await as(w, 'vera@t.io');
  eq(heard(), 5, 'Vera should have heard all of it');
});

await test('UC-E4 only the board owner manages people', async () => {
  const { w, board } = await sharedBoard();
  await as(w, 'emre@t.io');
  ok(!w.ProjectManager.removeMember(board.id, id(w, 'vera.viewer')).ok, 'editor removed a member');
  ok(!w.InviteManager.createProjectLink(board.id, 'editor').ok, 'editor created an invite link');
});

/* ═════════ F. Privacy ═════════ */
group('F. Privacy');

await test('UC-F1 day plans are private, even from the owner', async () => {
  const { w } = await company();
  await as(w, 'can@t.io');
  const plan = w.PersonalPlanner.getPlan('2026-12-10');
  plan.notes = 'secret';
  w.DataStore.put('plans', { ...plan });
  await as(w, 'olga@t.io');
  eq(w.PersonalPlanner.getPlan('2026-12-10').notes, '', 'owner sees Can’s plan');
  ok(!w.PermissionGuard.canViewPlan(w.DataStore.get('plans', `${id(w, 'can.employee')}_2026-12-10`)), 'canViewPlan allowed it');
});

await test('UC-F2 notifications reach only their recipient', async () => {
  const { w, project } = await company();
  w.TaskManager.create({ projectId: project.id, title: 'For Can', dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee')] });
  await as(w, 'zeynep@t.io');
  ok(!w.NotificationManager.mine().some(n => n.taskTitle === 'For Can'), 'Zeynep got Can’s notification');
});

await test('UC-F3 a manager who was removed hears nothing more about the tasks they assigned; reviews and requests go to who is in charge now', async () => {
  const { w, orgId, project } = await company();
  await as(w, 'mert@t.io');
  const make = title => w.TaskManager.create({ projectId: project.id, title, dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee')], requiresApproval: true }).task.id;
  const [a, b] = [make('First'), make('Second')];
  const heard = () => w.NotificationManager.mine().filter(n => ['First', 'Second'].includes(n.taskTitle)).map(n => n.type).sort();
  await as(w, 'olga@t.io');
  ok(w.OrgManager.removeMember(orgId, id(w, 'mert.manager')).ok, 'remove failed');
  await as(w, 'can@t.io');
  w.TaskManager.addComment(a, 'Internal news');
  ok(w.TaskManager.moveTask(a, 'inprogress').ok, 'move failed');
  ok(w.TaskManager.submitForReview(a, 'Internal result').ok, 'submit failed');
  ok(w.TaskManager.requestChange(b, 'Internal question').ok, 'request failed');
  await as(w, 'olga@t.io');
  eq(heard(), ['request', 'submitted'], 'the owner should hear what waits for an answer');
  await as(w, 'mert@t.io');
  eq(heard(), [], 'the removed manager still hears');
});

/* ═════════ G. Sample company project ═════════ */
group('G. Sample: "Örnek Yazılım" mobile app project');

await test('UC-G1 a company runs a project from invite to approval', async () => {
  const w = newWorld();
  const { orgId } = await signUp(w, 'Selin Kaya', 'selin@ornek.io', { mode: 'create', orgName: 'Örnek Yazılım A.Ş.' });
  const leadCode = w.OrgManager.createInvite(orgId, { role: 'manager' }).invite.code;
  await signUp(w, 'Kerem Aydın', 'kerem@ornek.io', { mode: 'join', inviteCode: leadCode });
  await as(w, 'selin@ornek.io');
  const devCode = w.OrgManager.createInvite(orgId, { role: 'employee', managerId: id(w, 'kerem.aydin') }).invite.code;
  await signUp(w, 'Ayşe Demir', 'ayse@ornek.io', { mode: 'join', inviteCode: devCode });
  await signUp(w, 'Burak Şahin', 'burak@ornek.io', { mode: 'join', inviteCode: devCode });

  await as(w, 'kerem@ornek.io');
  const app = w.ProjectManager.create({ name: 'Mobil Uygulama v1', scope: 'org', orgId, color: '#0984e3' }).project;
  const mk = (title, who, extra = {}) => w.TaskManager.create({ projectId: app.id, title, dueDate: '2026-12-15', assigneeIds: [id(w, who)], requiresApproval: true, ...extra }).task;
  const login = mk('Giriş ekranı', 'ayse.demir', { priority: 'high' });
  const api = mk('API bağlantısı', 'burak.sahin', { priority: 'critical' });
  mk('Ayarlar sayfası', 'ayse.demir', { priority: 'low' });

  await as(w, 'ayse@ornek.io');
  w.TaskManager.moveTask(login.id, 'inprogress');
  w.TaskManager.submitForReview(login.id, 'Tasarım tamam');
  await as(w, 'burak@ornek.io');
  w.TaskManager.moveTask(api.id, 'inprogress');
  w.TaskManager.moveTask(api.id, 'done'); // needs approval → In Review
  await as(w, 'kerem@ornek.io');
  ok(w.TaskManager.approve(login.id, 'Harika').ok, 'approve failed');
  ok(w.TaskManager.requestRevision(api.id, 'Hata yönetimi eksik').ok, 'revision failed');

  const board = s => w.TaskManager.getByProject(app.id).filter(t => t.status === s).map(t => t.title);
  eq({ todo: board('todo'), inprogress: board('inprogress'), inreview: board('inreview'), done: board('done') },
    { todo: ['Ayarlar sayfası'], inprogress: ['API bağlantısı'], inreview: [], done: ['Giriş ekranı'] });
  eq(w.OrgManager.getMembers(orgId).map(m => `${w.OrgManager.userName(m.userId)}:${m.role}`),
    ['Selin Kaya:owner', 'Kerem Aydın:manager', 'Ayşe Demir:employee', 'Burak Şahin:employee']);
  await as(w, 'burak@ornek.io');
  eq(w.TaskManager.getByProject(app.id).map(t => t.title), ['API bağlantısı'], 'Burak should only see his task');
});

/* ═════════ H. Cascade delegation & task chains ═════════ */
group('H. Cascade delegation & task chains');

await test('UC-H1 manager delegates owner task; employee sees piece + parentTitle only', async () => {
  const { w, project } = await company();
  const root = w.TaskManager.create({
    projectId: project.id, title: 'Launch v2', dueDate: '2026-12-20',
    assigneeIds: [id(w, 'mert.manager')], requiresApproval: true
  }).task;

  await as(w, 'mert@t.io');
  ok(w.PermissionGuard.canDelegate(root), 'manager should be able to delegate assigned task');
  const p1 = w.TaskManager.create({
    projectId: project.id, parentTaskId: root.id, title: 'Build UI', dueDate: '2026-12-18',
    assigneeIds: [id(w, 'can.employee')], requiresApproval: true
  });
  const p2 = w.TaskManager.create({
    projectId: project.id, parentTaskId: root.id, title: 'Build API', dueDate: '2026-12-19',
    assigneeIds: [id(w, 'zeynep.employee')]
  });
  ok(p1.ok && p2.ok, p1.msg || p2.msg);
  eq(w.TaskManager.getChainStats(root.id).total, 2);

  await as(w, 'can@t.io');
  const fam = w.TaskManager.getFamilyIds(p1.task.id);
  eq([fam.parentVisible, fam.childIds], [false, [p1.task.id]], 'employee must not see parent or sibling');
  eq(w.TaskManager.getById(p1.task.id).parentTitle, 'Launch v2');

  await as(w, 'olga@t.io');
  const ownerFam = w.TaskManager.getFamilyIds(root.id);
  eq([ownerFam.parentVisible, ownerFam.childIds.length], [true, 2]);
});

await test('UC-H2 hierarchy, depth (1 level) and done guards for delegation', async () => {
  const { w, project } = await company();
  const root = w.TaskManager.create({
    projectId: project.id, title: 'Core', dueDate: '2026-12-20', assigneeIds: [id(w, 'mert.manager')]
  }).task;
  const doneTask = w.TaskManager.create({
    projectId: project.id, title: 'Finished', dueDate: '2026-12-10', status: 'done', assigneeIds: [id(w, 'mert.manager')]
  }).task;

  await as(w, 'mert@t.io');
  ok(!w.PermissionGuard.canDelegate(doneTask), 'done task should not be delegatable');
  ok(!w.TaskManager.create({
    projectId: project.id, parentTaskId: doneTask.id, title: 'Sub', dueDate: '2026-12-11', assigneeIds: [id(w, 'can.employee')]
  }).ok, 'delegated from done task');
  ok(!w.TaskManager.create({
    projectId: project.id, parentTaskId: root.id, title: 'Outside team', dueDate: '2026-12-18', assigneeIds: [id(w, 'ece.employee')]
  }).ok, 'manager delegated outside subtree');

  const child = w.TaskManager.create({
    projectId: project.id, parentTaskId: root.id, title: 'Child', dueDate: '2026-12-18', assigneeIds: [id(w, 'can.employee')]
  }).task;
  ok(!w.PermissionGuard.canDelegate(child), 'child task should not allow 2nd level');
  ok(!w.TaskManager.create({
    projectId: project.id, parentTaskId: child.id, title: 'Grandchild', dueDate: '2026-12-19', assigneeIds: [id(w, 'zeynep.employee')]
  }).ok, '2nd level delegation accepted');

  await as(w, 'can@t.io');
  ok(!w.PermissionGuard.canDelegate(child), 'employee cannot delegate');
});

await test('UC-H3 roll-up stats, delegate activity log, and allDone notification', async () => {
  const { w, project } = await company();
  const root = w.TaskManager.create({
    projectId: project.id, title: 'Release', dueDate: '2026-12-20', assigneeIds: [id(w, 'mert.manager')]
  }).task;
  await as(w, 'mert@t.io');
  const a = w.TaskManager.create({
    projectId: project.id, parentTaskId: root.id, title: 'Part A', dueDate: '2026-12-18',
    assigneeIds: [id(w, 'can.employee')], requiresApproval: true
  }).task;
  const b = w.TaskManager.create({
    projectId: project.id, parentTaskId: root.id, title: 'Part B', dueDate: '2026-12-18',
    assigneeIds: [id(w, 'zeynep.employee')]
  }).task;
  ok(w.TaskManager.getComments(root.id).some(c => c.kind === 'delegate'), 'missing delegate activity on parent');

  await as(w, 'can@t.io');
  w.TaskManager.moveTask(a.id, 'inprogress');
  w.TaskManager.submitForReview(a.id, 'ready');
  await as(w, 'mert@t.io');
  w.TaskManager.approve(a.id);
  let stats = w.TaskManager.getChainStats(root.id);
  eq([stats.done, stats.open, stats.allDone], [1, 1, false]);
  ok(!w.NotificationManager.mine().some(n => n.type === 'completed' && n.taskId === root.id), 'premature completed notification when sibling still open');

  await as(w, 'zeynep@t.io');
  w.TaskManager.moveTask(b.id, 'done');
  await as(w, 'mert@t.io');
  stats = w.TaskManager.getChainStats(root.id);
  eq([stats.done, stats.open, stats.allDone], [2, 0, true]);
  ok(w.NotificationManager.mine().some(n => n.type === 'completed' && n.taskId === root.id), 'manager not notified when all pieces finished');

  // Employee A finishes directly while hidden sibling Employee B is still open: no premature notification
  await as(w, 'olga@t.io');
  const root2 = w.TaskManager.create({
    projectId: project.id, title: 'Parallel Release', dueDate: '2026-12-21', assigneeIds: [id(w, 'mert.manager')]
  }).task;
  await as(w, 'mert@t.io');
  const pA = w.TaskManager.create({
    projectId: project.id, parentTaskId: root2.id, title: 'Piece A', dueDate: '2026-12-19',
    assigneeIds: [id(w, 'can.employee')]
  }).task;
  const pB = w.TaskManager.create({
    projectId: project.id, parentTaskId: root2.id, title: 'Piece B', dueDate: '2026-12-19',
    assigneeIds: [id(w, 'zeynep.employee')]
  }).task;

  await as(w, 'can@t.io');
  w.TaskManager.moveTask(pA.id, 'done');
  await as(w, 'mert@t.io');
  ok(!w.NotificationManager.mine().some(n => n.type === 'completed' && n.taskId === root2.id), 'employee finishing first piece triggered premature parent notification');

  await as(w, 'zeynep@t.io');
  w.TaskManager.moveTask(pB.id, 'done');
  await as(w, 'mert@t.io');
  ok(w.NotificationManager.mine().some(n => n.type === 'completed' && n.taskId === root2.id), 'manager not notified after second employee finished');
});

await test('UC-H4 renaming parent syncs parentTitle; deleting parent unlinks children', async () => {
  const { w, project } = await company();
  const root = w.TaskManager.create({
    projectId: project.id, title: 'Old Title', dueDate: '2026-12-20', assigneeIds: [id(w, 'mert.manager')]
  }).task;
  await as(w, 'mert@t.io');
  const child = w.TaskManager.create({
    projectId: project.id, parentTaskId: root.id, title: 'Sub piece', dueDate: '2026-12-19', assigneeIds: [id(w, 'can.employee')]
  }).task;
  await as(w, 'olga@t.io');
  w.TaskManager.update(root.id, { title: 'New Title' });
  eq(w.TaskManager.getById(child.id).parentTitle, 'New Title');
  w.TaskManager.deleteTask(root.id);
  const orphan = w.TaskManager.getById(child.id);
  ok(orphan, 'child should remain after parent deleted');
  eq([orphan.parentTaskId, orphan.parentTitle], [null, '']);
});

await test('UC-H5 shared and personal board splitting respects Editor / Viewer roles', async () => {
  const { w, board, seed } = await sharedBoard();
  const sharedSeed = w.TaskManager.getById(seed.id);
  const ownSub = w.TaskManager.create({
    projectId: board.id, parentTaskId: sharedSeed.id, title: 'Owner sub-task', dueDate: '2026-12-19', assigneeIds: [id(w, 'bora.owner')]
  });
  ok(ownSub.ok, ownSub.msg);
  await as(w, 'emre@t.io');
  ok(w.PermissionGuard.canDelegate(sharedSeed), 'editor should be able to split task');
  const edSub = w.TaskManager.create({
    projectId: board.id, parentTaskId: sharedSeed.id, title: 'Editor sub-task', dueDate: '2026-12-19', assigneeIds: [id(w, 'emre.editor')]
  });
  ok(edSub.ok, edSub.msg);
  await as(w, 'vera@t.io');
  ok(!w.PermissionGuard.canDelegate(sharedSeed), 'viewer must not split task');
  ok(!w.TaskManager.create({
    projectId: board.id, parentTaskId: sharedSeed.id, title: 'Viewer nope', dueDate: '2026-12-19', assigneeIds: [id(w, 'vera.viewer')]
  }).ok, 'viewer created sub-task');
});

/* ═════════ I. ☀ Today and undo ═════════ */
group('I. ☀ Today and undo');

/** Pia, signed in, with a personal board and two open tasks. Toasts are recorded, not shown. */
async function planner() {
  const w = newWorld();
  await signUp(w, 'Pia Planner', 'pia@t.io');
  const board = w.ProjectManager.create({ name: 'Mine', scope: 'personal' }).project;
  const mk = title => w.TaskManager.create({ projectId: board.id, title, dueDate: '2026-12-20' }).task;
  const toasts = [];
  w.NotificationManager.showUndo = (type, msg, undo) => toasts.push({ msg, undo });
  const today = w.Utils.dayStr();
  const P = w.PersonalPlanner;
  return { w, P, toasts, a: mk('Write report'), b: mk('Call bank'), today, tomorrow: w.Utils.addDays(today, 1),
    blocks: date => P.getPlan(date).blocks, putPlan: (date, extra) => w.DataStore.put('plans', { ...P.getPlan(date), ...extra }) };
}

await test('UC-I1 ☀ Today offers Undo; Undo removes exactly that block, once', async () => {
  const { P, toasts, a, today, blocks } = await planner();
  const r = P.addTaskToDay(a.id);
  ok(r.ok && typeof r.undo === 'function', 'no undo returned');
  eq(toasts.length, 1, 'no Undo toast');
  ok(toasts[0].undo === r.undo, 'toast undoes something else');
  ok(P.isPlanned(a.id), 'not planned');
  const u = r.undo();
  ok(u.ok, u.msg);
  ok(!P.isPlanned(a.id), 'still planned after undo');
  eq(blocks(today).length, 0);
  ok(!r.undo().ok, 'undo ran twice');
  P.addTaskToDay(a.id, today, null, { silent: true });
  eq(toasts.length, 1, 'silent add showed a toast');
});

await test('UC-I2 Undo keeps everything else changed in the plan meanwhile', async () => {
  const { P, a, b, today, putPlan } = await planner();
  const r = P.addTaskToDay(a.id);
  P.addTaskToDay(b.id);
  putPlan(today, { notes: 'keep me', todos: [{ id: 't1', text: 'water plants', done: false }] });
  ok(r.undo().ok, 'undo failed');
  const after = P.getPlan(today);
  eq(after.blocks.map(x => x.taskId), [b.id], 'the other block was touched');
  eq([after.notes, after.todos.length], ['keep me', 1], 'notes or to-dos lost');
});

await test('UC-I3 moving a planned task to another hour can be undone', async () => {
  const { P, a, tomorrow, blocks } = await planner();
  eq(P.addTaskToDay(a.id, tomorrow, 9).hour, 9);
  const move = P.addTaskToDay(a.id, tomorrow, 15);
  eq(blocks(tomorrow).map(x => x.hour), [15]);
  ok(move.undo().ok, 'undo failed');
  eq(blocks(tomorrow).map(x => x.hour), [9], 'hour not restored');
  ok(P.isPlanned(a.id), 'undoing a move unplanned the task');
});

await test('UC-I4 "Remove from my plan" clears every day and Top 3; Undo puts all back', async () => {
  const { P, toasts, a, today, tomorrow, blocks, putPlan } = await planner();
  P.addTaskToDay(a.id, today, 10, { silent: true });
  P.addTaskToDay(a.id, tomorrow, 11, { silent: true });
  putPlan(today, { top: [null, { taskId: a.id, text: '', done: false }, null] });
  const r = P.removeTaskFromPlan(a.id);
  ok(r.ok, r.msg);
  eq(r.removed.length, 2, 'not removed from both days');
  ok(!P.isPlanned(a.id), 'still planned');
  eq(P.getPlan(today).top[1], null, 'Top 3 slot kept');
  ok(toasts.at(-1).undo === r.undo, 'no Undo toast for removal');
  ok(r.undo().ok, 'undo failed');
  ok(P.isPlanned(a.id), 'not planned after undo');
  eq(P.getPlan(today).top[1].taskId, a.id, 'Top 3 slot not restored');
  eq([blocks(today)[0].hour, blocks(tomorrow)[0].hour], [10, 11], 'blocks not restored at their hours');
});

await test('UC-I5 the Today list "−" removes one day only and leaves Top 3', async () => {
  const { P, a, b, today, tomorrow, blocks, putPlan } = await planner();
  P.addTaskToDay(a.id, today, 10, { silent: true });
  P.addTaskToDay(a.id, tomorrow, 11, { silent: true });
  putPlan(today, { top: [{ taskId: a.id, text: '', done: false }, null, null] });
  ok(P.removeTaskFromPlan(a.id, { date: today, includeTop3: false, silent: true }).ok, 'remove failed');
  eq(blocks(today).length, 0);
  eq(P.getPlan(today).top[0].taskId, a.id, 'Top 3 touched');
  eq(blocks(tomorrow).length, 1, 'another day touched');
  ok(!P.removeTaskFromPlan(b.id).ok, 'removed a task that was never planned');
});

await test('UC-I6 an undo never touches another person\'s plan', async () => {
  const { w, P, a, today } = await planner();
  const r = P.addTaskToDay(a.id);
  await signUp(w, 'Oskar Other', 'oskar@t.io');
  const before = JSON.stringify(P.getPlan(today));
  ok(!r.undo().ok, 'undo ran as someone else');
  eq(JSON.stringify(P.getPlan(today)), before, 'Oskar\'s plan changed');
  await as(w, 'pia@t.io');
  ok(P.isPlanned(a.id), 'Pia\'s plan was changed while Oskar was signed in');
});

await test('UC-I7 a stale undo says so instead of guessing', async () => {
  const { P, a, today, blocks } = await planner();
  const r = P.addTaskToDay(a.id);
  P.removeTaskFromPlan(a.id, { silent: true });
  const u = r.undo();
  ok(!u.ok && /changed/.test(u.msg), 'stale undo reported success');
  eq(blocks(today).length, 0);
});

/* ═════════ J. Notifications panel ═════════ */
group('J. Notifications panel: your recent activity');

await test('UC-J1 your own move is listed under your activity, not sent to yourself', async () => {
  const { w, project } = await company();
  const t = w.TaskManager.create({ projectId: project.id, title: 'Create a project for each team', dueDate: '2026-12-20', assigneeIds: [id(w, 'olga.owner')] }).task;
  const before = w.NotificationManager.mine().length;
  ok(w.TaskManager.moveTask(t.id, 'inprogress').ok, 'move failed');
  eq(w.NotificationManager.mine().length, before, 'a notification was sent to yourself');
  const [latest] = w.NotificationManager.myActivity();
  eq([latest.type, latest.text], ['moved', '"Create a project for each team" moved to In Progress']);
});

await test('UC-J2 activity is per person; other people\'s actions arrive as notifications instead', async () => {
  const { w, project } = await company();
  w.TaskManager.create({ projectId: project.id, title: 'For Can', dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee')] });
  ok(w.NotificationManager.myActivity().some(a => a.text.includes('For Can')), 'Olga\'s own action not recorded');
  await as(w, 'can@t.io');
  eq(w.NotificationManager.myActivity(), [], 'Can sees Olga\'s activity');
  ok(w.NotificationManager.mine().some(n => n.taskTitle === 'For Can'), 'Can got no notification');
});

await test('UC-J3 errors and hints are not activity; the list keeps the last 30; Clear All empties it', async () => {
  const { w } = await company();
  const before = w.NotificationManager.myActivity().length;
  w.NotificationManager.showToast('info', 'You can only plan tasks that are assigned to you');
  w.NotificationManager.showToast('reminder', 'Reminder: "x"');
  eq(w.NotificationManager.myActivity().length, before, 'an error or reminder was recorded');
  for (let i = 0; i < 40; i++) w.NotificationManager.showToast('updated', `Task "t${i}" updated`);
  const list = w.NotificationManager.myActivity();
  eq(list.length, 30, 'list not capped');
  eq(list[0].text, 'Task "t39" updated', 'newest is not first');
  w.NotificationManager.clearAll();
  eq(w.NotificationManager.myActivity(), [], 'Clear All kept the activity');
});

await test('UC-J4 approving a task says "Task Approved", not "Task Created", and is listed under your activity', async () => {
  const { w, project } = await company();
  const t = w.TaskManager.create({ projectId: project.id, title: 'Pricing', dueDate: '2026-12-20', assigneeIds: [id(w, 'can.employee')], requiresApproval: true }).task;
  await as(w, 'can@t.io');
  w.TaskManager.moveTask(t.id, 'inprogress');
  ok(w.TaskManager.submitForReview(t.id, '').ok, 'submit failed');
  await as(w, 'olga@t.io');
  const shown = [];
  const stop = w.NotificationManager.onToast(n => shown.push([n.title, n.message]));
  ok(w.TaskManager.approve(t.id).ok, 'approve failed');
  stop();
  eq(shown, [['Task Approved', '"Pricing" approved']]);
  const [latest] = w.NotificationManager.myActivity();
  eq([latest.type, latest.text], ['approved', '"Pricing" approved']);
});

/* ═════════ K. Profile photos ═════════ */
group('K. Profile photos');

const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

await test('UC-K1 a person saves a photo, colleagues see it, and it can be removed later', async () => {
  const { w } = await company();
  const olga = id(w, 'olga.owner');
  eq(w.Utils.photoOf(olga), null, 'a new account already has a photo');
  ok((await w.AuthManager.updateProfile({ avatarPhoto: PHOTO })).ok, 'saving the photo failed');
  eq(w.AuthManager.getProfile().avatarPhoto, PHOTO, 'photo not on the profile');
  await as(w, 'can@t.io');
  eq(w.Utils.photoOf(olga), PHOTO, 'a colleague does not see the photo');
  eq(w.Utils.photoOf(id(w, 'can.employee')), null, 'someone without a photo got one');
  await as(w, 'olga@t.io');
  ok((await w.AuthManager.updateProfile({ avatarPhoto: null })).ok, 'removing the photo failed');
  eq(w.DataStore.get('users', olga).avatarPhoto, null, 'photo not removed');
  eq(w.Utils.photoOf(olga), null, 'a removed photo still shows');
});

await test('UC-K2 saving name, Vertex ID or colour keeps the photo and does not send it again', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  ok((await w.AuthManager.updateProfile({ avatarPhoto: PHOTO })).ok, 'saving the photo failed');
  const patches = [];
  const update = w.DataStore.update;
  w.DataStore.update = (col, docId, patch) => { if (col === 'users') patches.push(patch); return update(col, docId, patch); };
  try {
    ok((await w.AuthManager.updateProfile({ name: 'Ada King', handle: 'ada.king', email: 'ada@t.io', avatarColor: '#0984e3' })).ok, 'profile save failed');
  } finally {
    w.DataStore.update = update;
  }
  eq(patches.length, 1, 'expected one profile write');
  ok(!('avatarPhoto' in patches[0]), 'the photo was written again with the other fields');
  const me = w.AuthManager.getProfile();
  eq([me.name, me.handle, me.avatarColor, me.avatarPhoto], ['Ada King', 'ada.king', '#0984e3', PHOTO]);
});

await test('UC-K3 the demo company: a demo person sets a photo and the others see it', async () => {
  const w = newWorld();
  const owner = await w.DemoSeeder.ensureDemoCompany();
  const demo = w.DataStore.find('users', u => u.isDemo);
  const ece = demo.find(u => u.name === 'Ece Koç');
  ok(w.AuthManager.switchDemoUser(ece.id).ok, 'could not switch to Ece');
  ok((await w.AuthManager.updateProfile({ avatarPhoto: PHOTO })).ok, 'demo person could not save a photo');
  ok(w.AuthManager.switchDemoUser(owner.id).ok, 'could not switch back to the owner');
  eq(w.Utils.photoOf(ece.id), PHOTO, 'the owner does not see Ece\'s photo');
  eq(demo.filter(u => w.Utils.photoOf(u.id)).map(u => u.name), ['Ece Koç'], 'photo on the wrong demo people');
});

await test('UC-K4 the photo shows wherever the person\'s avatar is drawn; without one avatars stay as they were', async () => {
  const { w } = await company();
  const olga = id(w, 'olga.owner');
  const can = id(w, 'can.employee');
  const plain = w.Utils.avatar(can, 'Can Employee');
  eq(plain, `<div class="task-avatar" title="Can Employee" style="background:${w.Utils.colorFor(can)}">CE</div>`, 'an avatar without a photo changed');
  ok((await w.AuthManager.updateProfile({ avatarPhoto: PHOTO })).ok, 'saving the photo failed');
  eq(w.Utils.avatar(can, 'Can Employee'), plain, 'someone else\'s avatar changed');
  ok(w.Utils.avatar(olga, 'Olga Owner', 'avatar').includes(`data-avatar-of="${olga}"`), 'the photo holder\'s avatar is not marked');

  // A rendered list (team table, assignees, comments…): marked avatars get the photo, others keep their initials.
  fakeDom(w);
  const list = new FakeElement('div');
  const withPhoto = list.appendChild(new FakeElement('div', { dataset: { avatarOf: olga } }));
  const without = list.appendChild(new FakeElement('div'));
  w.Utils.paintAvatars(list);
  eq([withPhoto.children.length && withPhoto.children[0].src, without.children.length], [PHOTO, 0]);

  // Every view draws people with Utils.avatar(); the two avatars written by hand are painted explicitly.
  const handMade = [];
  for (const file of readdirSync(new URL('../../js/', import.meta.url)).filter(f => f.endsWith('.js') && f !== 'utils.js')) {
    const code = src(`js/${file}`);
    for (const [tag] of code.matchAll(/class="(?:task-)?avatar\b[^"]*"[^>]*/g)) handMade.push(`${file}: ${tag}`);
  }
  eq(handMade.map(h => h.replace(/ style=.*/, '')), ['account.js: class="avatar avatar-xl" id="accAvatar"', 'board.js: class="task-avatar more" title="${assignees.length - 3} more"'],
    'an avatar is built by hand instead of with Utils.avatar()');
  ok(src('js/account.js').includes("Utils.paintAvatar($('accAvatar')"), 'the account page avatar does not show the photo');
  ok(src('js/app.js').includes("Utils.paintAvatar($('userAvatar'), Utils.photoOf(user.userId))"), 'the sidebar avatar does not show the photo');
  ok(/async function init\(\) \{\s+Utils\.watchAvatars\(document\.body\);/.test(src('js/app.js')), 'avatars added by views are not painted');
});

await test('UC-K5 a chosen image is cropped to its centred square, drawn at 256 × 256 and re-encoded before saving', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const landscape = fakeImaging(w, { bitmap: { width: 1200, height: 800 } });
  const file = imageFile(MAGIC.jpeg, 'image/jpeg');
  const r = await w.ProfilePhoto.prepare(file);
  ok(r.ok, r.msg);
  ok(landscape.decoded.length === 1 && landscape.decoded[0] === file, 'the chosen file was not the one decoded');
  eq(landscape.draws.map(d => [d.size, ...d.args]), [[256, 200, 0, 800, 800, 0, 0, 256, 256]], 'not the centred square at 256 px');
  eq(landscape.encodes, [{ type: 'image/webp', quality: 0.85, size: 256 }]);
  eq([r.size, r.photo.slice(0, 23), landscape.closed], [256, 'data:image/webp;base64,', 1]);

  const portrait = fakeImaging(w, { bitmap: { width: 600, height: 1000 } });
  ok((await w.ProfilePhoto.prepare(imageFile(MAGIC.png, 'image/png'))).ok, 'a PNG was refused');
  eq(portrait.draws[0].args, [0, 200, 600, 600, 0, 0, 256, 256], 'portrait not cropped to its centre');

  // Browsers that cannot write WebP get JPEG, with transparent parts on white.
  const noWebp = fakeImaging(w, { webp: false });
  const jpeg = await w.ProfilePhoto.prepare(imageFile(MAGIC.webp, 'image/webp'));
  ok(jpeg.ok && jpeg.photo.startsWith('data:image/jpeg;base64,'), 'no JPEG fallback');
  eq(noWebp.fills.map(f => [f.size, f.color]), [[256, '#ffffff']], 'transparency not flattened onto white');

  ok((await w.AuthManager.updateProfile({ avatarPhoto: r.photo })).ok, 'the prepared photo could not be saved');
  eq(w.Utils.photoOf(w.AuthManager.getProfile().id), r.photo);
});

await test('UC-K6 a photo that does not fit is compressed further; nothing over 64 KiB is produced', async () => {
  const w = newWorld();
  const MAX = w.Utils.AVATAR_PHOTO_MAX;
  const tryAll = async length => {
    const log = fakeImaging(w, { length });
    const r = await w.ProfilePhoto.prepare(imageFile(MAGIC.png, 'image/png'));
    return { r, steps: log.encodes.map(e => [e.size, e.quality]) };
  };
  // Too big at the first two qualities: the third one fits.
  let { r, steps } = await tryAll((type, q, size) => (size === 256 && q > 0.7 ? MAX : 30000));
  eq(steps, [[256, 0.85], [256, 0.72], [256, 0.6]]);
  ok(r.ok && r.size === 256 && r.photo.length <= MAX, 'not compressed further');
  // Too big at 256 px whatever the quality: a smaller size is used.
  ({ r, steps } = await tryAll((type, q, size) => (size === 256 ? 90000 : 40000)));
  eq(steps.length, 4);
  ok(r.ok && r.size === 192 && r.photo.length <= MAX, 'not made smaller');
  // Never fits: refused, nothing to save.
  ({ r, steps } = await tryAll(() => MAX));
  eq(steps.length, 9);
  ok(!r.ok && /could not be made small enough/.test(r.msg) && !r.photo, 'an oversized photo was produced');
});

/* ═════════ L. Close the day ═════════ */
group('L. Close the day: unfinished work moves to tomorrow');

const slot = (text, done = false) => ({ text, taskId: null, done });
const block = (id, hour, title, taskId = null, done = false) => ({ id, hour, title, taskId, done });

await test('UC-L1 unticked time blocks and Top 3 move to tomorrow at the same hours; ticked ones, to-dos and notes stay', async () => {
  const { P, toasts, a, b, today, tomorrow, putPlan } = await planner();
  putPlan(today, {
    top: [slot('Ship the release'), slot('Inbox zero', true), null],
    blocks: [block('b1', 9, 'Write report', a.id), block('b2', 10, 'Standup', null, true), block('b3', 14, 'Call bank', b.id)],
    todos: [{ id: 't1', text: 'water plants', done: false }],
    notes: 'today notes'
  });
  const r = P.rollOver(today);
  ok(r.ok, r.msg);
  const t = P.getPlan(today);
  const n = P.getPlan(tomorrow);
  eq(t.blocks.map(x => x.id), ['b2'], 'only the ticked block should stay today');
  eq(n.blocks.map(x => [x.id, x.hour, x.done]).sort(), [['b1', 9, false], ['b3', 14, false]], 'blocks did not arrive at their hours');
  eq(t.top.map(s => s && s.text), [null, 'Inbox zero', null], 'Top 3 today');
  eq(n.top.map(s => s && s.text), ['Ship the release', null, null], 'Top 3 tomorrow');
  eq([t.todos.length, t.notes, n.todos.length, n.notes], [1, 'today notes', 0, ''], 'to-dos or notes moved');
  eq([r.moved.blocks, r.moved.top, r.kept], [2, 1, 0]);
  eq(toasts.length, 1, 'no Undo toast');
  ok(toasts[0].undo === r.undo && /tomorrow/.test(toasts[0].msg), `toast: ${toasts[0].msg}`);
});

await test('UC-L2 a taken hour moves the block to the next free one; nothing is planned twice; a full Top 3 keeps the focus today', async () => {
  const { P, a, b, today, tomorrow, putPlan } = await planner();
  putPlan(tomorrow, {
    top: [slot('A'), slot('B'), slot('C')],
    blocks: [block('n1', 9, 'Dentist'), block('n2', 15, 'Call bank', b.id)]
  });
  putPlan(today, {
    top: [slot('Ship'), null, null],
    blocks: [block('b1', 9, 'Write report', a.id), block('b3', 14, 'Call bank', b.id)]
  });
  const r = P.rollOver(today);
  ok(r.ok, r.msg);
  const t = P.getPlan(today);
  const n = P.getPlan(tomorrow);
  const moved = n.blocks.find(x => x.id === 'b1');
  ok(moved && moved.hour === 10, `09:00 is taken tomorrow, so 10:00 was expected, got ${moved && moved.hour}`);
  eq(n.blocks.filter(x => x.taskId === b.id).length, 1, '"Call bank" is planned twice tomorrow');
  eq(t.blocks.map(x => x.id), ['b3'], 'a task already planned tomorrow should stay today');
  eq(t.top[0] && t.top[0].text, 'Ship', 'tomorrow\'s Top 3 is full, so the focus should stay today');
  eq(n.top.map(s => s.text), ['A', 'B', 'C'], 'tomorrow\'s Top 3 changed');
  eq([r.moved.blocks, r.moved.top, r.kept], [1, 0, 2]);
  ok(/2 .*stay/i.test(r.msg), `the message should say what stays: ${r.msg}`);
});

await test('UC-L3 Undo puts everything back where it was, keeps other changes, and runs once', async () => {
  const { P, a, today, tomorrow, putPlan } = await planner();
  putPlan(tomorrow, { blocks: [block('n1', 11, 'Dentist')] });
  putPlan(today, { top: [slot('Ship'), null, null], blocks: [block('b1', 9, 'Write report', a.id)] });
  const r = P.rollOver(today);
  putPlan(tomorrow, { notes: 'keep me' });
  const u = r.undo();
  ok(u.ok, u.msg);
  const t = P.getPlan(today);
  const n = P.getPlan(tomorrow);
  eq(t.blocks.map(x => [x.id, x.hour, x.done]), [['b1', 9, false]], 'today\'s block did not come back');
  eq(t.top.map(s => s && s.text), ['Ship', null, null], 'today\'s focus did not come back');
  eq(n.blocks.map(x => x.id), ['n1'], 'tomorrow lost its own block or kept the moved one');
  eq([n.top.filter(Boolean).length, n.notes], [0, 'keep me'], 'tomorrow\'s other changes were lost');
  ok(!r.undo().ok, 'undo ran twice');
});

await test('UC-L4 Undo brings back only what is still in tomorrow\'s plan, and says so when nothing is', async () => {
  const { P, a, b, today, tomorrow, putPlan } = await planner();
  putPlan(today, { blocks: [block('b1', 9, 'Write report', a.id), block('b3', 14, 'Call bank', b.id)] });
  const r = P.rollOver(today);
  putPlan(tomorrow, { blocks: P.getPlan(tomorrow).blocks.filter(x => x.id !== 'b3') }); // removed by hand tomorrow
  ok(r.undo().ok, 'undo failed');
  eq(P.getPlan(today).blocks.map(x => x.id), ['b1'], 'a block deleted tomorrow came back');

  const again = await planner();
  again.putPlan(again.today, { blocks: [block('b1', 9, 'Write report', again.a.id)] });
  const r2 = again.P.rollOver(again.today);
  again.putPlan(again.tomorrow, { blocks: [] });
  const u = r2.undo();
  ok(!u.ok && /changed/.test(u.msg), `a stale undo should say the plan changed: ${JSON.stringify(u)}`);
});

await test('UC-L5 Undo never drops a focus: if today\'s Top 3 has filled up meanwhile, it stays tomorrow', async () => {
  const { P, a, today, tomorrow, putPlan } = await planner();
  putPlan(today, { top: [slot('Ship'), null, null], blocks: [block('b1', 9, 'Write report', a.id)] });
  const r = P.rollOver(today);
  putPlan(today, { top: [slot('X'), slot('Y'), slot('Z')] });
  ok(r.undo().ok, 'undo failed');
  eq(P.getPlan(today).top.map(s => s.text), ['X', 'Y', 'Z'], 'today\'s new Top 3 changed');
  eq(P.getPlan(tomorrow).top.map(s => s && s.text), ['Ship', null, null], 'the focus was lost');
  eq(P.getPlan(today).blocks.map(x => x.id), ['b1'], 'the block did not come back');
});

await test('UC-L6 with nothing unfinished it says so: no toast, no plan for tomorrow is created', async () => {
  const { w, P, toasts, today, tomorrow, putPlan } = await planner();
  putPlan(today, { top: [slot('Done already', true), null, null], blocks: [block('b2', 10, 'Standup', null, true)] });
  const r = P.rollOver(today);
  ok(!r.ok && /nothing/i.test(r.msg), JSON.stringify(r));
  eq(toasts.length, 0, 'a toast was shown');
  const me = w.AuthManager.getCurrentUser().userId;
  ok(!w.DataStore.get('plans', `${me}_${tomorrow}`), 'an empty plan was saved for tomorrow');
});

await test('UC-L7 closing the day changes only your own plan', async () => {
  const { w, P, today, tomorrow } = await planner();
  await signUp(w, 'Omar Other', 'omar@t.io');
  const omar = w.AuthManager.getCurrentUser().userId;
  w.DataStore.put('plans', { id: `${omar}_${today}`, userId: omar, date: today, top: [slot('Omar focus'), null, null],
    blocks: [block('o1', 9, 'Omar block')], todos: [], notes: '' });
  await as(w, 'pia@t.io');
  const pia = w.AuthManager.getCurrentUser().userId;
  w.DataStore.put('plans', { ...P.getPlan(today), blocks: [block('b1', 9, 'Pia block')] });
  ok(P.rollOver(today).ok, 'Pia could not close her day');
  eq(w.DataStore.get('plans', `${omar}_${today}`).blocks.map(x => x.id), ['o1'], 'Omar\'s day changed');
  ok(!w.DataStore.get('plans', `${omar}_${tomorrow}`), 'a plan was written for Omar');
  eq(w.DataStore.get('plans', `${pia}_${tomorrow}`).blocks.map(x => x.id), ['b1']);
});

/** Can (employee) signed in, with a company task from Olga, one for Ece only, a personal task, and a plan for today. */
async function handover() {
  const { w, orgId, project } = await company();
  const task = (title, people, more = {}) => w.TaskManager.create({ projectId: project.id, title, assigneeIds: people, ...more }).task;
  const can = id(w, 'can.employee');
  const api = task('API', [can]);
  const design = task('Design', [can, id(w, 'zeynep.employee')]);
  const ece = task('Only for Ece', [id(w, 'ece.employee')]);
  const finished = task('Finished', [can]);
  w.DataStore.update('tasks', finished.id, { status: 'done' });
  await as(w, 'can@t.io');
  const mine = w.ProjectManager.create({ name: 'Mine', scope: 'personal' }).project;
  const own = w.TaskManager.create({ projectId: mine.id, title: 'Own' }).task;
  const today = w.Utils.dayStr();
  w.DataStore.put('plans', { id: `${can}_${today}`, userId: can, date: today, todos: [], notes: '',
    top: [{ text: '', taskId: design.id, done: false }, slot('Free text'), null],
    blocks: [block('b1', 9, 'API', api.id, true), block('b2', 10, 'API again', api.id), block('b3', 11, 'Own', own.id),
      block('b4', 12, 'Finished', finished.id), block('b5', 13, 'Ece', ece.id), block('b6', 14, 'Gone', 'no-such-task'), block('b7', 15, 'Lunch')] });
  return { w, P: w.PersonalPlanner, T: w.TaskManager, can, api, design, ece, own, finished, today };
}
const inbox = (w, taskId) => w.DataStore.find('notifications', n => n.taskId === taskId && n.type === 'comment');

await test('UC-L8 a handover note can be left on each open company task of the day, ticked or not, and on nothing else', async () => {
  const { P, today } = await handover();
  eq(P.handoverTasks(today).map(t => t.title), ['API', 'Design']);
  eq(P.handoverTasks('2020-01-01'), []);
});

await test('UC-L9 the note is one line in the task\'s activity, for the people who see the task; the others on it hear about it', async () => {
  const { w, T, P, can, design, today } = await handover();
  const before = JSON.stringify(P.getPlan(today));
  const r = T.addHandover(design.id, '  API is done,\n\ttest it at 11:00  ');
  ok(r.ok, r.msg);
  ok(await r.saved, 'not saved');
  const [note] = T.getComments(design.id).filter(c => c.kind === 'handover');
  eq([note.text, note.userId], ['API is done, test it at 11:00', can]);
  eq(note.visibleTo, w.DataStore.get('tasks', design.id).visibleTo);
  eq(inbox(w, design.id).map(n => n.recipientId).sort(), [id(w, 'olga.owner'), id(w, 'zeynep.employee')].sort());
  ok(inbox(w, design.id).every(n => /handover/.test(n.text) && n.detail === note.text), 'the notification does not say what it is');
  eq(JSON.stringify(P.getPlan(today)), before, 'the plan changed');
});

await test('UC-L10 an empty or too long note, or one on a personal, hidden or finished task, is refused', async () => {
  const { w, T, api, own, ece, finished } = await handover();
  const count = () => w.DataStore.find('comments', c => c.kind === 'handover').length;
  for (const [taskId, text] of [[api.id, ' \n '], [api.id, 'x'.repeat(T.HANDOVER_MAX + 1)], [own.id, 'Hi'], [ece.id, 'Hi'], [finished.id, 'Hi'], ['nope', 'Hi']]) ok(!T.addHandover(taskId, text).ok, `${taskId}: ${text.slice(0, 5)}`);
  eq(count(), 0);
  ok(T.addHandover(api.id, 'x'.repeat(T.HANDOVER_MAX)).ok, 'the longest allowed note was refused');
});

await test('UC-L11 a note the server refuses leaves no trace and nobody hears of it; the caller learns which one', async () => {
  const { w, P, T, api, design } = await handover();
  const real = w.DataStore.saved;
  w.DataStore.saved = (name, docId) => (w.DataStore.get(name, docId).taskId === api.id ? Promise.resolve(false) : real(name, docId));
  const r = await P.leaveNotes([{ taskId: api.id, text: 'Lost?' }, { taskId: design.id, text: 'Kept' }]);
  eq([r.sent, r.failed], [1, [{ taskId: api.id, text: 'Lost?' }]]);
  eq([T.getComments(api.id).filter(c => c.kind === 'handover').length, inbox(w, api.id).length], [0, 0]);
  eq(T.getComments(design.id).filter(c => c.kind === 'handover').map(c => c.text), ['Kept']);
});

await test('UC-L12 a finished task is not unfinished work: its unticked block and Top 3 slot stay on their day', async () => {
  const { w, P, a, b, today, tomorrow, putPlan } = await planner();
  putPlan(today, { top: [{ text: '', taskId: a.id, done: false }, { text: '', taskId: b.id, done: false }, null], blocks: [block('b1', 9, 'Write report', a.id), block('b3', 14, 'Call bank', b.id)] });
  w.TaskManager.moveTask(a.id, 'done');
  const r = P.rollOver(today);
  eq([r.moved.blocks, r.moved.top, r.kept], [1, 1, 0]);
  eq([P.getPlan(today).blocks.map(x => x.id), P.getPlan(tomorrow).blocks.map(x => x.id)], [['b1'], ['b3']]);
  eq([P.getPlan(today).top.map(s => s && s.taskId), P.getPlan(tomorrow).top.map(s => s && s.taskId)], [[a.id, null, null], [b.id, null, null]]);
  ok(r.undo().ok && P.getPlan(today).blocks.length === 2, 'undo');
  w.TaskManager.moveTask(b.id, 'done');
  const again = P.rollOver(today);
  ok(!again.ok && /nothing unfinished/i.test(again.msg), JSON.stringify(again));
  // A task that was deleted is not finished: its block still moves, as before.
  putPlan(today, { top: [null, null, null], blocks: [block('b9', 9, 'Old name', 'gone')] });
  ok(P.rollOver(today).ok, 'a block without its task no longer moves');
});

/* ═════════ M. Quiet hours ═════════ */
group('M. Quiet hours: your working window and focus');

/** Pia, signed in, with a recorder for every toast that is shown. */
async function quietPerson() {
  const w = newWorld();
  await signUp(w, 'Pia Planner', 'pia@t.io');
  const heard = [];
  w.NotificationManager.onToast(t => heard.push(t));
  return { w, Q: w.QuietHours, heard, me: w.AuthManager.getCurrentUser().userId };
}
const at = iso => new Date(iso);
const later = (ms) => new Date(Date.now() + ms).toISOString();

await test('UC-M1 outside your working hours is quiet, inside is not, and the time zone is yours', async () => {
  const { Q } = await quietPerson();
  // 09:00–18:00 in Istanbul (UTC+3): 06:30 UTC is 09:30 there, 16:00 UTC is 19:00 there.
  const prefs = { workStart: '09:00', workEnd: '18:00', timeZone: 'Europe/Istanbul', quietOutsideHours: true, focusUntil: null };
  eq(Q.isQuietFor(prefs, at('2026-12-10T06:30:00Z')), false, 'inside the window was quiet');
  eq(Q.isQuietFor(prefs, at('2026-12-10T16:00:00Z')), true, 'after 19:00 was not quiet');
  // The same instant in New York (UTC-5) is 01:30, outside the window.
  eq(Q.isQuietFor({ ...prefs, timeZone: 'America/New_York' }, at('2026-12-10T06:30:00Z')), true, 'the time zone was ignored');
  // Quiet hours off: never quiet, whatever the time.
  eq(Q.isQuietFor({ ...prefs, quietOutsideHours: false }, at('2026-12-10T16:00:00Z')), false, 'quiet while the setting is off');
});

await test('UC-M2 a window that runs over midnight is quiet outside its hours, e.g. a night shift 22:00–07:00', async () => {
  const { Q } = await quietPerson();
  const night = { workStart: '22:00', workEnd: '07:00', timeZone: 'Europe/Istanbul', quietOutsideHours: true, focusUntil: null };
  eq(Q.isQuietFor(night, at('2026-12-10T22:30:00Z')), false, '01:30 local is inside the night shift');
  eq(Q.isQuietFor(night, at('2026-12-10T12:00:00Z')), true, '15:00 local is outside the night shift');
});

await test('UC-M3 focus silences notifications even inside your window, and ends by itself', async () => {
  const { Q, w } = await quietPerson();
  const prefs = { workStart: '00:00', workEnd: '23:59', timeZone: 'Europe/Istanbul', quietOutsideHours: false, focusUntil: later(3600000) };
  ok(Q.isQuietFor(prefs), 'focus did not make it quiet');
  ok(!Q.isQuietFor({ ...prefs, focusUntil: later(-60000) }), 'an expired focus is still quiet');
  Q.save({ focusUntil: later(3600000) });
  ok(Q.isQuiet(), 'saved focus is not in effect');
  Q.save({ focusUntil: null });
  ok(!Q.isQuiet(), 'ending focus did not end the quiet');
});

/** Puts notifications in Pia's inbox as if they had just arrived from the store, and shows the new ones. */
function arrive(w, items) {
  const me = w.AuthManager.getCurrentUser().userId;
  items.forEach(n => w.DataStore.insert('notifications', {
    recipientId: me, actorId: 'other-1', actorName: 'Omar Other', type: 'comment', text: 'a note', taskTitle: 'Website',
    detail: '', taskId: '', projectId: '', orgId: '', link: '', read: false, createdAt: new Date().toISOString(), ...n
  }));
  w.NotificationManager.onStoreChange(new Set(['notifications']), 'external');
}

await test('UC-M4 while quiet, notifications from other people are not shown; your own confirmations still are', async () => {
  const { Q, w, heard } = await quietPerson();
  Q.save({ focusUntil: later(3600000) });
  arrive(w, [{ type: 'comment' }, { type: 'assigned' }]);
  eq(heard.length, 0, 'a notification from someone else was shown while quiet');
  w.NotificationManager.showToast('planned', '"Write report" planned for today at 10:00');
  const board = w.ProjectManager.create({ name: 'Mine', scope: 'personal' }).project;
  const t = w.TaskManager.create({ projectId: board.id, title: 'Call bank', dueDate: '2026-12-20' }).task;
  w.TaskManager.deleteTask(t.id);
  eq(heard.map(x => x.type), ['planned', 'created', 'deleted'], 'your own confirmations were held back');
});

await test('UC-M5 when quiet ends you get one summary of what was held back, then none', async () => {
  const { Q, w, heard } = await quietPerson();
  Q.save({ focusUntil: later(3600000) });
  arrive(w, [{ type: 'comment', text: 'one' }, { type: 'assigned', text: 'two' }]);
  eq(heard.length, 0, 'held notifications were shown');
  Q.save({ focusUntil: null });
  Q.checkSummary();
  eq(heard.map(t => [t.type, t.message]), [['info', '2 notifications arrived during your quiet time']], 'no summary when quiet ends');
  Q.checkSummary();
  eq(heard.length, 1, 'the summary was repeated');
});

await test('UC-M6 nothing is quiet by default, so existing people see no change', async () => {
  const { Q, w, heard } = await quietPerson();
  eq(Q.isQuiet(), false, 'quiet with no settings');
  w.NotificationManager.showToast('comment', 'still shown');
  eq(heard.length, 1, 'a notification was hidden without settings');
});

await test('UC-M7 your hours are only yours: another person never sees them', async () => {
  const { w, Q } = await quietPerson();
  Q.save({ focusUntil: later(3600000), quietOutsideHours: true });
  await signUp(w, 'Omar Other', 'omar@t.io');
  const omar = Q.get();
  eq([omar.focusUntil, omar.quietOutsideHours], [null, false], 'another person saw Pia\'s settings');
  ok(!w.DataStore.get('prefs', w.AuthManager.getCurrentUser().userId), 'Omar\'s settings are not saved');
});

await test('UC-M8 invalid settings are refused and nothing is saved', async () => {
  const { Q, w } = await quietPerson();
  const before = Q.get();
  eq(Q.save({ workStart: '25:00' }).ok, false, '25:00 accepted');
  eq(Q.save({ workEnd: '7:00' }).ok, false, 'a time without two digits accepted');
  eq(Q.save({ timeZone: 'Mars/Base' }).ok, false, 'an unknown time zone accepted');
  eq(Q.save({ focusUntil: 'tomorrow' }).ok, false, 'a focus end that is not a date accepted');
  eq(Q.get().workStart, before.workStart, 'a refused change was saved');
  eq(w.DataStore.get('prefs', before.userId), null, 'a refused change was written to the store');
});

await test('UC-M9 while quiet, your own reminder still rings and is not counted in the summary', async () => {
  const { Q, w, heard } = await quietPerson();
  Q.save({ focusUntil: later(3600000) });
  const board = w.ProjectManager.create({ name: 'Mine', scope: 'personal' }).project;
  w.TaskManager.create({ projectId: board.id, title: 'Call the bank', dueDate: w.Utils.addDays(w.Utils.dayStr(), 7), reminder: new Date().toISOString() });
  w.NotificationManager.startReminderChecker();
  w.NotificationManager.stopReminderChecker();
  const reminders = heard.filter(t => t.type === 'reminder');
  eq(reminders.map(t => t.message), ['Reminder: "Call the bank"'], 'your own reminder was held back');
  Q.save({ focusUntil: null });
  Q.checkSummary();
  eq(heard.filter(t => t.type === 'info').length, 0, 'your own reminder was counted in a summary');
});

await test('UC-M10 while quiet, the overdue reminder is held back and counted; it rings once quiet ends', async () => {
  const { Q, w, heard } = await quietPerson();
  Q.save({ focusUntil: later(3600000) });
  const board = w.ProjectManager.create({ name: 'Mine', scope: 'personal' }).project;
  w.TaskManager.create({ projectId: board.id, title: 'Pay tax', dueDate: '2020-01-01' });
  heard.length = 0; // the 'created' confirmation is not what this test is about
  w.NotificationManager.startReminderChecker();
  w.NotificationManager.stopReminderChecker();
  eq(heard.filter(t => t.type === 'reminder').length, 0, 'the overdue reminder was shown while quiet');
  Q.save({ focusUntil: null });
  Q.checkSummary();
  eq(heard.map(t => t.message), ['1 notification arrived during your quiet time'], 'the held overdue reminder was not counted');
});

await test('UC-M11 a notification with no actor (your own note) is never held back', async () => {
  const { Q, w, heard } = await quietPerson();
  Q.save({ focusUntil: later(3600000) });
  arrive(w, [{ type: 'assigned', actorId: null, text: 'your own note' }]);
  eq(heard.map(t => t.type), ['assigned'], 'a note with no actor was held back');
});

/* ═════════ O. Late alerts, comments and undo on personal boards ═════════ */
group('O. Late alerts, comments and undo on personal boards');

const MIN = 60000;
/** Pia with a personal board; make(title, { ago, ...fields }) adds a task created two days ago whose reminder was `ago` minutes back. */
async function latePerson() {
  const { w, heard, Q, me } = await quietPerson();
  const board = w.ProjectManager.create({ name: 'Mine', scope: 'personal' }).project;
  const make = (title, { ago = null, ...fields } = {}) => {
    const t = w.TaskManager.create({ projectId: board.id, title, ...fields, reminder: ago === null ? '' : later(-ago * MIN) }).task;
    return w.DataStore.update('tasks', t.id, { createdAt: later(-48 * 60 * MIN) });
  };
  return { w, heard, Q, me, board, make };
}
/** Runs one reminder check in w and returns the reminder toasts it showed. */
function check(w) {
  const shown = [];
  const stop = w.NotificationManager.onToast(t => shown.push(t));
  w.NotificationManager.startReminderChecker();
  w.NotificationManager.stopReminderChecker();
  stop();
  return shown.filter(t => t.type === 'reminder');
}
/** As if the tab that deleted something had been gone for longer than others wait for it. */
function graceOver(w, me) {
  const key = `vertex_trash:${me}`;
  const age = e => (typeof e === 'number' ? 1 : { ...e, due: 1 });
  w.storage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(w.storage.getItem(key))).map(([id, e]) => [id, age(e)]))));
}
const panel = w => w.NotificationManager.mine().filter(n => n.type === 'reminder').map(n => n.taskTitle).sort();

await test('UC-O1 what came due while Vertex was closed arrives in one summary, once; the panel lists each reminder', async () => {
  const { w, make } = await latePerson();
  make('Five minutes ago', { ago: 5 });
  make('Last night', { ago: 600 });
  make('Two days ago', { ago: 25 * 60 });
  make('In an hour', { ago: -60 });
  make('Finished', { ago: 30, status: 'done' });
  make('Pay tax', { dueDate: '2020-01-01' });
  const shown = check(w);
  eq(shown.map(t => t.message), ['2 missed reminders and 1 overdue task']);
  eq(shown[0].detail, '"Five minutes ago", "Last night", "Pay tax"');
  eq(panel(w), ['Five minutes ago', 'Last night']);
  eq(check(w), [], 'shown again at the next check');
});

await test('UC-O2 one late thing is named; a reminder at its time keeps its own toast; one set in the past is not "missed"', async () => {
  const { w, make, board } = await latePerson();
  const tax = make('Pay tax', { dueDate: '2020-01-01' });
  eq(check(w).map(t => [t.message, t.taskId]), [['"Pay tax" is overdue!', tax.id]]);
  make('Call mum', { ago: 20 });
  eq(check(w).map(t => t.message), ['Missed reminder: "Call mum"']);
  make('Stand-up', { ago: 0 });
  eq(check(w).map(t => t.message), ['Reminder: "Stand-up"']);
  w.TaskManager.create({ projectId: board.id, title: 'Typo in the time', reminder: later(-30 * MIN) });
  eq(check(w), [], 'a reminder set to a past time was called missed');
});

await test('UC-O3 two tabs of one browser: the first visible one shows an alert, the other stays silent', async () => {
  const { w, make } = await latePerson();
  make('Missed', { ago: 10 });
  make('Pay tax', { dueDate: '2020-01-01' });
  const other = newWorld({ storage: w.storage });
  await other.AuthManager.login('pia@t.io', 'pass1234');
  other.NotificationManager.primeSeen();
  const echoed = [];
  other.NotificationManager.onToast(t => echoed.push(t));
  eq(check(w).length, 1);
  other.fire('storage', { key: 'vx2:notifications' });
  other.NotificationManager.onStoreChange(new Set(['notifications']), 'external');
  eq(echoed, [], 'the other tab repeated the reminder when its panel entry arrived');
  eq(check(other), [], 'the other tab showed it again');
  eq(panel(other), ['Missed'], 'the panel lists it twice, or not at all');
});

await test('UC-O4 a background tab leaves alerts for a tab you can see', async () => {
  const { w, make } = await latePerson();
  make('Missed', { ago: 10 });
  w.run('document').hidden = true;
  w.run('document').documentElement = { dataset: {} };
  eq(check(w), [], 'shown where nobody looks');
  w.run('document').documentElement.dataset.desktop = 'true';
  eq(check(w).length, 1, 'the Windows app must still get it while hidden');
  make('Later', { ago: 10 });
  w.run('document').documentElement.dataset.desktop = undefined;
  w.run('document').hidden = false;
  eq(check(w).map(t => t.message), ['Missed reminder: "Later"']);
});

await test('UC-O5 another device: a reminder you already got is not "missed" there; at its time it rings on both', async () => {
  const { w, make, me } = await latePerson();
  make('Stand-up', { ago: 0 });
  eq(check(w).length, 1);
  w.storage.removeItem(`vertex_alerts:${me}`); // what was shown is kept per browser; the rest syncs
  const second = newWorld({ storage: w.storage });
  await second.AuthManager.login('pia@t.io', 'pass1234');
  eq(check(second).map(t => t.message), ['Reminder: "Stand-up"']);
  eq(panel(second), ['Stand-up'], 'the panel lists it twice');
  const t = second.TaskManager.getAll().find(x => x.title === 'Stand-up');
  const at = later(-10 * MIN);
  second.DataStore.update('tasks', t.id, { reminder: at });
  second.DataStore.insert('notifications', { id: `rem_${me}_${t.id}_${Date.parse(at)}`, recipientId: me, actorId: null, type: 'reminder', text: 'Reminder for', taskTitle: 'Stand-up', read: true, createdAt: at });
  eq(check(second), [], 'reported as missed although another device had shown it');
});

await test('UC-O6 while quiet, the summary has your missed reminders but not the overdue tasks (they are counted for later)', async () => {
  const { w, Q, make, heard } = await latePerson();
  Q.save({ focusUntil: later(3600000) });
  make('One', { ago: 10 });
  make('Two', { ago: 20 });
  make('Pay tax', { dueDate: '2020-01-01' });
  eq(check(w).map(t => t.message), ['2 missed reminders']);
  heard.length = 0;
  Q.save({ focusUntil: null });
  Q.checkSummary();
  eq(heard.length, 1, 'the held overdue task was not counted');
});

await test('UC-O7 a comment has 1 to 2000 characters; a longer one is refused, not cut', async () => {
  const { w, make } = await latePerson();
  const t = make('Write');
  const add = text => w.TaskManager.addComment(t.id, text);
  eq([add('x'.repeat(2000)).saved, add('x'.repeat(2001)).ok, add('   ').ok], [true, false, false]);
  eq(w.TaskManager.getComments(t.id).map(c => c.text.length), [2000]);
});

await test('UC-O8 a comment that cannot be stored says so, leaves no trace, and nobody is told about it', async () => {
  const { w, seed } = await sharedBoard();
  w.TaskManager.update(seed.id, { assigneeIds: [id(w, 'vera.viewer')] });
  const before = w.DataStore.all('notifications').length;
  const setItem = w.storage.setItem;
  w.storage.setItem = (k, v) => { if (k === 'vx2:comments') throw new Error('QuotaExceededError'); setItem(k, v); };
  const errors = w.run('console').error;
  w.run('console').error = () => {};
  try { eq(w.TaskManager.addComment(seed.id, 'Lost?').saved, false); } finally { w.run('console').error = errors; }
  eq([w.TaskManager.getComments(seed.id).length, w.DataStore.all('notifications').length], [0, before]);
  w.storage.setItem = setItem;
  eq(w.TaskManager.addComment(seed.id, 'Lost?').saved, true, 'trying again failed');
  eq([w.TaskManager.getComments(seed.id).length, w.DataStore.all('notifications').length], [1, before + 1]);
});

await test('UC-O9 deleting on a personal board hides the task; Undo brings back the task, its pieces and its comments', async () => {
  const { w, make, board } = await latePerson();
  const t = make('Plan trip', { dueDate: '2027-01-10' });
  const piece = w.TaskManager.create({ projectId: board.id, parentTaskId: t.id, title: 'Book hotel' }).task;
  w.TaskManager.addComment(t.id, 'Ask Ada');
  const before = JSON.stringify([w.DataStore.get('tasks', t.id), w.DataStore.get('tasks', piece.id)]);
  const r = w.TaskManager.deleteTask(t.id);
  eq([w.TaskManager.getById(t.id), w.TaskManager.getByProject(board.id).map(x => x.title)], [null, ['Book hotel']]);
  ok(r.undo().ok, 'undo failed');
  eq(JSON.stringify([w.TaskManager.getById(t.id), w.TaskManager.getById(piece.id)]), before, 'something changed on the way');
  eq(w.TaskManager.getComments(t.id).map(c => [c.kind, c.text]), [['delegate', 'Book hotel'], ['comment', 'Ask Ada']]);
});

await test('UC-O10 without Undo the task is really deleted with its comments when the page closes; its pieces stay', async () => {
  const { w, make, board } = await latePerson();
  const t = make('Plan trip');
  const piece = w.TaskManager.create({ projectId: board.id, parentTaskId: t.id, title: 'Book hotel' }).task;
  w.TaskManager.addComment(t.id, 'Ask Ada');
  const r = w.TaskManager.deleteTask(t.id);
  w.fire('pagehide');
  eq([w.DataStore.get('tasks', t.id), w.DataStore.all('comments').length], [null, 0]);
  eq([w.DataStore.get('tasks', piece.id).parentTaskId, w.DataStore.get('tasks', piece.id).parentTitle], [null, '']);
  ok(!r.undo().ok, 'undo claimed to work after the end');
  w.TaskManager.settleDeletes();
  eq(w.storage.getItem(`vertex_trash:${w.AuthManager.getCurrentUser().userId}`), null, 'the id is still listed');
});

await test('UC-O11 other tabs hide it too, and finish the job only after the tab that deleted it is long gone', async () => {
  const { w, make, me } = await latePerson();
  const t = make('Plan trip');
  const other = newWorld({ storage: w.storage });
  await other.AuthManager.login('pia@t.io', 'pass1234');
  ok(other.TaskManager.getById(t.id));
  w.TaskManager.deleteTask(t.id);
  let redrawn = 0;
  other.DataStore.subscribe(c => { if (c.has('tasks')) redrawn++; });
  other.fire('storage', { key: `vertex_trash:${me}` });
  await null;
  eq([other.TaskManager.getById(t.id), redrawn], [null, 1]);
  other.TaskManager.settleDeletes();
  ok(other.DataStore.get('tasks', t.id), 'deleted while the first tab still offered Undo');
  graceOver(w, me);
  other.TaskManager.settleDeletes();
  eq(other.DataStore.get('tasks', t.id), null);
});

await test('UC-O12 moving on a personal board can be undone, also out of Done; a stale undo says so', async () => {
  const { w, make } = await latePerson();
  const t = make('Plan trip');
  const done = w.TaskManager.moveTask(t.id, 'done');
  const finishedAt = done.task.completedAt;
  const back = w.TaskManager.moveTask(t.id, 'todo');
  ok(back.undo().ok);
  eq([w.TaskManager.getById(t.id).status, w.TaskManager.getById(t.id).completedAt], ['done', finishedAt], 'the finish date was lost');
  ok(done.undo().ok);
  eq([w.TaskManager.getById(t.id).status, w.TaskManager.getById(t.id).completedAt], ['todo', null]);
  const r = w.TaskManager.moveTask(t.id, 'inprogress');
  w.TaskManager.moveTask(t.id, 'done');
  eq([r.undo().ok, w.TaskManager.getById(t.id).status], [false, 'done']);
});

await test('UC-O13 shared and company boards are as before: no Undo, and a delete is immediate', async () => {
  const { w, seed } = await sharedBoard();
  eq(w.TaskManager.moveTask(seed.id, 'inprogress').undo, undefined);
  eq(w.TaskManager.deleteTask(seed.id).undo, undefined);
  eq(w.DataStore.get('tasks', seed.id), null);
});

/** Pia in a new tab of the same browser; `shown` collects every toast of that tab. */
async function newTab(w) {
  const tab = newWorld({ storage: w.storage });
  await tab.AuthManager.login('pia@t.io', 'pass1234');
  tab.NotificationManager.primeSeen();
  const shown = [];
  tab.NotificationManager.onToast(t => shown.push(t.message));
  return { tab, shown };
}
/** Puts a tab in the background or brings it to the front. */
function setHidden(w, hidden, desktop = false) {
  w.run('document').hidden = hidden;
  w.run('document').documentElement = { dataset: desktop ? { desktop: 'true' } : {} };
}

await test('UC-O14 held in quiet hours, tab closed, opened again afterwards: the overdue task and the summary still come, once', async () => {
  const { w, Q, make } = await latePerson();
  make('Pay tax', { dueDate: '2020-01-01' });
  Q.save({ focusUntil: later(3600000) });
  eq(check(w), [], 'shown while quiet');
  arrive(w, [{ id: 'note-1', type: 'comment' }]);
  // The same comment reaches a second open tab: it is one notification, not two.
  const { tab: second } = await newTab(w);
  arrive(second, [{ id: 'note-1', type: 'comment' }]);
  check(second);
  Q.save({ focusUntil: null });

  const { tab, shown } = await newTab(w);
  check(tab);
  eq(shown, ['2 notifications arrived during your quiet time', '"Pay tax" is overdue!']);
  check(tab);
  eq(shown.length, 2, 'repeated in the same tab');
  const again = await newTab(w);
  check(again.tab);
  eq(again.shown, [], 'repeated in the next tab');
});

await test('UC-O15 the summary waits for a tab you can see, and comes in one tab only', async () => {
  const { w, Q, heard } = await latePerson();
  Q.save({ focusUntil: later(3600000) });
  arrive(w, [{ id: 'note-1', type: 'comment' }]);
  Q.save({ focusUntil: null });
  heard.length = 0;
  setHidden(w, true);
  check(w);
  setHidden(w, true, true); // the Windows app's window, hidden: Windows never shows this summary
  check(w);
  eq(heard, [], 'spent where nobody looks');
  const { tab, shown } = await newTab(w);
  setHidden(tab, true);
  check(tab);
  setHidden(w, false);
  check(w);
  eq(heard.map(t => t.message), ['1 notification arrived during your quiet time']);
  setHidden(tab, false);
  check(tab);
  eq(shown, [], 'the other tab repeated it');
});

await test('UC-O16 an unfinished delete gives way to a later edit or comment, and is finished when nothing changed', async () => {
  for (const [change, survives] of [['edit', true], ['comment', true], ['nothing', false]]) {
    const { w, me, make } = await latePerson();
    const t = make('Plan trip');
    w.TaskManager.addComment(t.id, 'Ask Ada');
    w.TaskManager.deleteTask(t.id);
    // The tab is gone before it could finish; meanwhile the task is used on the phone.
    const { tab } = await newTab(w);
    if (change === 'edit') tab.DataStore.update('tasks', t.id, { title: 'Plan trip to Rome', updatedAt: later(1000) });
    if (change === 'comment') tab.DataStore.insert('comments', { taskId: t.id, projectId: t.projectId, visibleTo: [], userId: me, kind: 'comment', text: 'Booked!', createdAt: later(1000) });
    graceOver(tab, me);
    check(tab);
    eq([!!tab.TaskManager.getById(t.id), tab.DataStore.find('comments', c => c.taskId === t.id).length], [survives, survives ? (change === 'comment' ? 2 : 1) : 0], change);
    eq(tab.storage.getItem(`vertex_trash:${me}`), null, `${change}: the delete is still waiting`);
  }
});

await test('UC-O17 an edit that arrives while Undo is still on screen also wins', async () => {
  const { w, make } = await latePerson();
  const t = make('Plan trip');
  const r = w.TaskManager.deleteTask(t.id);
  w.DataStore.update('tasks', t.id, { title: 'Plan trip to Rome', updatedAt: later(1000) });
  w.fire('pagehide');
  eq(w.TaskManager.getById(t.id)?.title, 'Plan trip to Rome');
  ok(!r.undo().ok);
});

/* ═════════ N. Quick add, sorting, duplicate, search and charts ═════════ */
group('N. Quick add, sorting, duplicate, search and charts');

const THURSDAY = '2026-12-24';

await test('UC-N1 quick add reads priority, people and a due date at the end; the rest is the title', async () => {
  const Q = newWorld().run('QuickAdd');
  const people = [{ id: 'u1', handle: 'elif.demir' }];
  const parse = text => Q.parse(text, { today: THURSDAY, people });
  eq(parse('Send the offer friday !high @Elif.Demir'), { title: 'Send the offer', priority: 'high', dueDate: '2026-12-25', assigneeIds: ['u1'] });
  eq(['today', 'tomorrow', 'thu', 'monday', '+3d', '2027-01-15'].map(d => parse('Task ' + d).dueDate),
    ['2026-12-24', '2026-12-25', '2026-12-31', '2026-12-28', '2026-12-27', '2027-01-15'], 'due dates');
  eq(parse('Pay rent by monday').title, 'Pay rent', '"by" stayed in the title');
});

await test('UC-N2 quick add leaves words alone that only look like a command', async () => {
  const Q = newWorld().run('QuickAdd');
  const parse = text => Q.parse(text, { today: THURSDAY });
  eq(parse('Monday report draft'), { title: 'Monday report draft', priority: 'medium', dueDate: '', assigneeIds: [] });
  eq(parse('Today').title, 'Today', 'a single word was taken as a date');
  eq([parse('Ship 2027-02-31').title, parse('Ship 2027-02-31').dueDate], ['Ship 2027-02-31', ''], 'a day that does not exist');
  eq(parse('Ask @nobody !now').title, 'Ask @nobody !now', 'unknown person or priority');
  eq(parse('Fix su').title, 'Fix su', 'two letters taken as a weekday');
  eq(parse('   ').title, '');
});

await test('UC-N3 quick add makes the task yours; it cannot assign people you may not assign', async () => {
  const { w, project } = await company();
  await as(w, 'can@t.io');
  const mine = w.run('QuickAdd').create('Check logs !low', project);
  ok(mine.ok, mine.msg);
  eq([mine.task.title, mine.task.priority, mine.task.assigneeIds, mine.task.status], ['Check logs', 'low', [id(w, 'can.employee')], 'todo']);
  const blocked = w.run('QuickAdd').create('Check logs @zeynep.employee', project);
  eq(blocked.task.assigneeIds, [id(w, 'can.employee')], 'an employee assigned a colleague');
  ok(!w.run('QuickAdd').create('!high', project).ok, 'a task without a title was created');
  await as(w, 'mert@t.io');
  const given = w.run('QuickAdd').create('Fix login @can.employee', project);
  eq([given.task.assigneeIds, given.task.requiresApproval], [[id(w, 'can.employee')], true], 'a manager assigns the team, with approval');
});

await test('UC-N4 quick add obeys board roles: a viewer cannot add', async () => {
  const w = newWorld();
  await signUp(w, 'Vera Viewer', 'vera@t.io');
  await signUp(w, 'Ada Owner', 'ada@t.io');
  const board = w.ProjectManager.create({ name: 'Trip', scope: 'shared' }).project;
  w.DataStore.update('projects', board.id, w.run('ProjectManager').getById(board.id) && {
    members: [{ userId: id(w, 'vera.viewer'), role: 'viewer' }], memberIds: [id(w, 'vera.viewer')], editorIds: [] });
  await as(w, 'vera@t.io');
  const r = w.run('QuickAdd').create('Sneak in', w.ProjectManager.getById(board.id));
  ok(!r.ok, 'a viewer added a task');
  eq(w.TaskManager.getByProject(board.id).length, 0);
});

await test('UC-N5 cards sort and filter by due date and priority; nothing in the store is reordered', async () => {
  const w = newWorld();
  const B = w.run('BoardRenderer');
  const today = w.Utils.dayStr();
  const t = (title, priority, due, status = 'todo') => ({ title, priority, status, dueDate: due === null ? '' : w.Utils.addDays(today, due), createdAt: '2026-01-0' + title[1], updatedAt: '2026-02-0' + (9 - title[1]), assigneeIds: [] });
  const list = [t('b1', 'low', 3), t('a2', 'critical', null), t('d3', 'high', -2), t('c4', 'medium', 0), t('e5', 'critical', -5, 'done')];
  const names = opts => B.arrange(list, opts).map(x => x.title);
  eq(names({}), ['b1', 'a2', 'd3', 'c4', 'e5'], 'date added');
  eq(names({ sort: 'due' }), ['e5', 'd3', 'c4', 'b1', 'a2'], 'due date, none last');
  eq(names({ sort: 'priority' }), ['e5', 'a2', 'd3', 'c4', 'b1'], 'priority, then due date');
  eq(names({ sort: 'title' }), ['a2', 'b1', 'c4', 'd3', 'e5'], 'title');
  eq(names({ sort: 'updated' }), ['b1', 'a2', 'd3', 'c4', 'e5'], 'last change first');
  eq(names({ due: 'overdue' }), ['d3'], 'overdue leaves finished work out');
  eq([names({ due: 'today' }), names({ due: 'week' }), names({ due: 'none' })], [['c4'], ['b1', 'c4'], ['a2']]);
  eq(names({ due: 'week', priority: 'low' }), ['b1'], 'filters add up');
  eq(list.map(x => x.title), ['b1', 'a2', 'd3', 'c4', 'e5'], 'the given list was reordered');
});

await test('UC-N6 a duplicate starts fresh in To Do, without reminder, approval or comments', async () => {
  const { w, project } = await company();
  const can = id(w, 'can.employee');
  const made = w.TaskManager.create({ projectId: project.id, title: 'Launch page', description: 'Hero and footer', priority: 'high', dueDate: '2027-03-01', assigneeIds: [can], requiresApproval: true, reminder: '2027-02-01T09:00' }).task;
  w.TaskManager.moveTask(made.id, 'done');
  const r = w.TaskManager.duplicate(made.id);
  ok(r.ok, r.msg);
  const c = w.TaskManager.getById(r.task.id);
  eq([c.title, c.description, c.priority, c.dueDate, c.assigneeIds, c.requiresApproval], ['Launch page (copy)', 'Hero and footer', 'high', '2027-03-01', [can], true]);
  eq([c.status, c.reminder || null, c.approvedBy || null, c.completedAt || null], ['todo', null, null, null], 'state was copied');
  ok(w.TaskManager.duplicate(w.TaskManager.create({ projectId: project.id, title: 'x'.repeat(140), assigneeIds: [can] }).task.id).task.title.length <= 140, 'title too long');
});

await test('UC-N7 an employee\'s duplicate is theirs, and a task they cannot see cannot be copied', async () => {
  const { w, project } = await company();
  const [can, zeynep] = [id(w, 'can.employee'), id(w, 'zeynep.employee')];
  const both = w.TaskManager.create({ projectId: project.id, title: 'Pair work', assigneeIds: [can, zeynep] }).task;
  const other = w.TaskManager.create({ projectId: project.id, title: 'Not for Can', assigneeIds: [id(w, 'ece.employee')] }).task;
  await as(w, 'can@t.io');
  eq(w.TaskManager.duplicate(both.id).task.assigneeIds, [can], 'a colleague was assigned through a copy');
  ok(!w.TaskManager.duplicate(other.id).ok, 'a hidden task was copied');
});

await test('UC-N8 Ctrl+K search finds by any word, ignores accents, and never shows hidden tasks or pages', async () => {
  const { w, project } = await company();
  w.TaskManager.create({ projectId: project.id, title: 'Görev planı', assigneeIds: [id(w, 'can.employee')] });
  w.TaskManager.create({ projectId: project.id, title: 'Salary review', assigneeIds: [id(w, 'ece.employee')] });
  const labels = q => w.run('Palette').search(q).map(i => i.label);
  eq([labels('gorev plan')[0], labels('salary')[0], labels('workload')[0]], ['Görev planı', 'Salary review', 'Workload']);
  await as(w, 'can@t.io');
  eq(labels('gorev'), ['Görev planı']);
  eq([labels('salary'), labels('workload'), labels('needs review')], [[], [], []], 'an employee found something hidden');
  await w.AuthManager.logout();
  eq(labels('gorev'), [], 'results while signed out');
});

await test('UC-N9 the workload charts count finished work per day and open work by due date', async () => {
  const w = newWorld();
  const V = w.run('WorkspaceViews');
  const at = (day, extra) => ({ status: 'done', completedAt: new Date(w.Utils.parseDay(day).getTime() + 12 * 3600000).toISOString(), ...extra });
  const done = V.finishedPerDay([at('2026-12-24'), at('2026-12-24'), at('2026-12-11'), at('2026-12-10'), at('2026-12-24', { status: 'todo' })], 14, THURSDAY);
  eq([done.length, done[0], done[13]], [14, { day: '2026-12-11', count: 1 }, { day: THURSDAY, count: 2 }]);
  const due = (dueDate, status = 'todo') => ({ dueDate, status });
  const next = V.comingUp([due('2026-12-20'), due('2026-12-24'), due('2026-12-30'), due('2026-12-31'), due('2026-12-24', 'done'), due('')], 7, THURSDAY);
  eq(next.map(d => d.count), [1, 1, 0, 0, 0, 0, 0, 1], 'late, then today and six days');
});

await test('UC-N11 quick add takes a fallback date, used only when the text names none', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const board = w.ProjectManager.create({ name: 'Mine', scope: 'personal' }).project;
  const due = (text, fallback) => w.run('QuickAdd').create(text, board, 'todo', fallback).task.dueDate;
  eq([due('One', '2027-05-01'), due('Two 2027-06-01', '2027-05-01'), due('Three') || ''], ['2027-05-01', '2027-06-01', '']);
});

await test('UC-N10 the theme follows the device until you choose; only known themes are kept', async () => {
  const w = newWorld();
  const T = w.run('Theme');
  eq([T.get(), T.resolved()], ['system', 'light']);
  eq([T.set('dark').ok, T.get(), T.resolved()], [true, 'dark', 'dark']);
  eq([T.set('neon').ok, T.get()], [false, 'dark'], 'an unknown theme was kept');
  T.toggle();
  eq(T.get(), 'light');
});

await test('UC-N12 a new personal account starts with a board about Vertex itself: nothing overdue, nothing private to someone\'s course', async () => {
  const w = newWorld();
  const { user } = await signUp(w, 'Nil Newcomer', 'nil@t.io');
  const board = w.DemoSeeder.seedStarterBoard(user.id);
  const tasks = w.TaskManager.getByProject(board.id);
  const text = JSON.stringify([board, tasks]);
  ok(!/CMPE|Software Engineering|Requirements|Use Case|Database Design/i.test(text), 'the course project is still in it');
  ok(tasks.length >= 4 && tasks.length <= 7, `${tasks.length} cards`);
  eq([...new Set(tasks.map(t => t.status))].sort(), ['done', 'inprogress', 'todo'], 'a column is empty');
  ok(!tasks.some(t => w.TaskManager.isOverdue(t)), 'something is overdue on the first day');
  ok(tasks.every(t => w.PermissionGuard.canEditTask(t) && t.description), 'a card cannot be edited or explains nothing');
});

await test('UC-N13 the tasks behind a workload number are exactly as many as the number says', async () => {
  const w = newWorld();
  const V = w.run('WorkspaceViews');
  const noon = day => new Date(w.Utils.parseDay(day).getTime() + 12 * 3600000).toISOString();
  const due = (id, dueDate, status = 'todo') => ({ id, dueDate, status });
  const done = (id, day) => ({ id, status: 'done', dueDate: '2026-12-20', completedAt: noon(day) });
  const tasks = [due('late', '2026-12-20'), due('later', '2026-12-22', 'inreview'), due('today', THURSDAY, 'inprogress'), due('none', ''),
    due('nye', '2026-12-31'), due('far', '2027-01-20'), done('d0', THURSDAY), done('d5', '2026-12-19'), done('d13', '2026-12-11'), done('old', '2026-12-10')];
  const ids = show => V.behind(tasks, show, THURSDAY).map(t => t.id).sort();
  eq(ids('open'), ['far', 'late', 'later', 'none', 'nye', 'today']);
  eq(ids('active'), ['far', 'late', 'none', 'nye', 'today']);
  eq(ids('todo'), ['far', 'late', 'none', 'nye']);
  eq(ids('inprogress'), ['today']);
  eq(ids('review'), ['later']);
  eq(ids('overdue'), ['late', 'later'], 'finished work is never overdue');
  eq(ids('due:2026-12-31'), ['nye']);
  eq(ids('finished:2026-12-19'), ['d5']);
  eq(ids('nonsense'), [], 'an unknown number shows nothing');
  for (const d of V.finishedPerDay(tasks, 14, THURSDAY)) eq(ids(`finished:${d.day}`).length, d.count, d.day);
  for (const d of V.comingUp(tasks, 7, THURSDAY)) eq(ids(d.day ? `due:${d.day}` : 'overdue').length, d.count, String(d.day));

  const recent = [{ id: 'now', status: 'done', completedAt: new Date().toISOString() }, { id: 'eight', status: 'done', completedAt: new Date(Date.now() - 8 * 86400000).toISOString() }];
  eq(V.behind(recent, 'done7').map(t => t.id), ['now']);
});

/* ═════════ P. Backup ═════════ */
group('P. Backup');

/** Reads tab-separated text with quoted cells, as Excel does. */
function readCells(text) {
  const rows = [[]];
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^\t\r\n]*))(\t|\r\n|$)/g)) {
    rows.at(-1).push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (end === '\r\n') rows.push([]);
    if (end === '') break;
  }
  return rows;
}

await test('UC-P1 the backup holds every board you are on with its tasks and comments, and your day plans', async () => {
  const { w, orgId, project } = await company();
  const mine = w.ProjectManager.create({ name: 'Mine', description: 'Only me', scope: 'personal' }).project;
  const a = w.TaskManager.create({ projectId: mine.id, title: 'Çiçekleri sula', description: 'Balkon', priority: 'high', dueDate: '2027-01-05' }).task;
  w.TaskManager.addComment(a.id, 'Yarın bak');
  w.TaskManager.create({ projectId: project.id, title: 'Home page', assigneeIds: [id(w, 'can.employee')] });
  w.PersonalPlanner.addTaskToDay(a.id, '2027-01-05', 9, { silent: true });
  w.AuthManager.setActiveOrg(null); // boards of a company that is not open now belong in it too
  const r = w.Backup.everything();
  ok(r.ok, r.msg);
  const data = JSON.parse(JSON.stringify(r.data));
  eq([data.format, data.version, data.exportedBy.handle], ['vertex-backup', 1, 'olga.owner']);
  ok(!Number.isNaN(Date.parse(data.exportedAt)), 'no export time');
  eq(data.boards.map(b => [b.name, b.scope, b.company, b.tasks.length]), [['Mine', 'personal', null, 1], ['Website', 'org', 'Acme', 1]]);
  const t = data.boards[0].tasks[0];
  eq([t.id, t.title, t.description, t.status, t.priority, t.dueDate], [a.id, 'Çiçekleri sula', 'Balkon', 'todo', 'high', '2027-01-05']);
  eq(t.comments.map(c => c.text), ['Yarın bak']);
  eq(data.plans.map(p => [p.date, p.blocks.map(b => [b.hour, b.taskId])]), [['2027-01-05', [[9, a.id]]]]);
  eq(data.people[id(w, 'can.employee')], { name: 'Can Employee', handle: 'can.employee' }, 'an assignee has no name in the file');
  eq(r.counts, { boards: 2, tasks: 2, plans: 1 });
  ok(orgId && r.filename.match(/^vertex-backup-\d{4}-\d{2}-\d{2}\.json$/), r.filename);
});

await test('UC-P2 a task you deleted and can still undo is left out', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const board = w.ProjectManager.create({ name: 'Mine', scope: 'personal' }).project;
  w.TaskManager.create({ projectId: board.id, title: 'Keep' });
  const gone = w.TaskManager.create({ projectId: board.id, title: 'Gone' }).task;
  w.TaskManager.deleteTask(gone.id);
  eq(w.Backup.everything().data.boards[0].tasks.map(t => t.title), ['Keep']);
});

await test('UC-P3 while a board is still loading nothing is saved, instead of a backup with holes', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const ready = w.ProjectManager.create({ name: 'Ready', scope: 'personal' }).project;
  const late = w.ProjectManager.create({ name: 'Late', scope: 'personal' }).project;
  w.DataStore.boardLoaded = boardId => boardId !== late.id;
  const all = w.Backup.everything();
  ok(!all.ok && all.msg.includes('"Late"'), all.msg);
  ok(!w.Backup.board(late.id).ok && w.Backup.board(ready.id).ok, 'only the board that is loading should be refused');
});

await test('UC-P4 one board as a table: columns in order, people by name, line breaks, quotes and Turkish letters intact', async () => {
  const { w, board } = await sharedBoard();
  const people = [id(w, 'emre.editor'), id(w, 'bora.owner')];
  const t = w.TaskManager.create({ projectId: board.id, title: 'Şu "iş"', description: 'bir\tiki\nüç; dört, beş', priority: 'critical', status: 'done', assigneeIds: people, dueDate: '2027-02-01' }).task;
  w.TaskManager.create({ projectId: board.id, title: 'Piece', assigneeIds: people, parentTaskId: w.TaskManager.getByProject(board.id).find(x => x.title === 'Seed').id });
  const r = w.Backup.board(board.id);
  ok(r.ok, r.msg);
  const [head, ...rows] = readCells(r.text);
  eq(head, ['Title', 'Description', 'Status', 'Priority', 'Assignees', 'Due date', 'Created', 'Completed', 'Part of']);
  eq(rows.map(x => [x[0], x[2], x[8]]), [['Seed', 'To Do', ''], ['Piece', 'To Do', 'Seed'], ['Şu "iş"', 'Done', '']], 'cards should follow the columns of the board');
  const today = w.Utils.dayStr();
  eq(rows[2], [t.title, t.description, 'Done', 'Critical', 'Emre Editor, Bora Owner', '2027-02-01', today, today, '']);
  eq(r.counts, { tasks: 3 });
  ok(/^vertex-side-project-\d{4}-\d{2}-\d{2}\.csv$/.test(r.filename), r.filename);
});

await test('UC-P5 the table is written as UTF-16 with its mark, which Excel reads the same in every region', async () => {
  const w = newWorld();
  const bytes = Buffer.from(w.Backup.utf16('İş\tgün'));
  eq([...bytes.subarray(0, 2)], [0xff, 0xfe]);
  eq(bytes.subarray(2).toString('utf16le'), 'İş\tgün');
});

/* ═════════ Links in text ═════════ */
group('Links in text');

/** What linkText made of a text: [address, shown text] of every link. */
const linksIn = (w, text) => [...w.Utils.linkText(text).matchAll(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map(m => [m[1], m[2]]);

await test('UC-Q1 addresses in a text become links that open in a new tab; the rest of the text stays as typed', async () => {
  const { Utils } = newWorld();
  eq(Utils.linkText('See https://example.com/a?b=1&c=2 and <b>'),
    'See <a class="text-link" href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">https://example.com/a?b=1&amp;c=2</a> and &lt;b&gt;');
  const w = { Utils };
  eq(linksIn(w, 'www.example.com/x'), [['https://www.example.com/x', 'www.example.com/x']]);
  eq(linksIn(w, 'HTTP://Example.com\nhttps://b.test/#top'), [['http://example.com/', 'HTTP://Example.com'], ['https://b.test/#top', 'https://b.test/#top']]);
  eq(linksIn(w, 'http://localhost:3000/x'), [['http://localhost:3000/x', 'http://localhost:3000/x']]);
  for (const empty of ['', null, undefined]) eq(Utils.linkText(empty), '');
});

await test('UC-Q2 a link ends where the address ends: sentence marks, brackets, quotes and Turkish suffixes stay outside', async () => {
  const w = newWorld();
  const only = text => linksIn(w, text).map(l => l[1]);
  eq(only('Bak: https://a.test/x. Sonra https://b.test, https://c.test! https://d.test?'), ['https://a.test/x', 'https://b.test', 'https://c.test', 'https://d.test']);
  eq(only('(https://a.test/x) [https://b.test/y], <https://c.test>'), ['https://a.test/x', 'https://b.test/y', 'https://c.test']);
  eq(only('https://tr.wikipedia.org/wiki/Mars_(gezegen) (https://a.test/w_(x))'), ['https://tr.wikipedia.org/wiki/Mars_(gezegen)', 'https://a.test/w_(x)']);
  eq(only("https://a.test'a bak, https://b.test’da, “https://c.test”"), ['https://a.test', 'https://b.test', 'https://c.test']);
  eq(only('https://a.test/çalışma?q=ş'), ['https://a.test/çalışma?q=ş']);
});

await test('UC-Q3 what only looks like an address stays text', async () => {
  const w = newWorld();
  for (const text of ['example.com', 'ada@www.example.com', 'http://', 'https://...', 'www.', 'www.x', 'www..com', 'xhttps://a.test', 'awww.a.test', 'v1.2.3', 'and/or', 'https:/a.test']) {
    eq(linksIn(w, text), [], text);
    eq(w.Utils.linkText(text), w.Utils.esc(text), text);
  }
});

/* ═════════ R. Repeating tasks ═════════ */
group('R. Repeating tasks');

const openOnes = (w, title) => w.TaskManager.getAll().filter(t => t.title === title && t.status !== 'done');
/** A person with a private board; add() makes a task there. */
async function alone() {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const project = w.ProjectManager.create({ name: 'Home' }).project;
  const today = w.Utils.dayStr();
  const add = data => w.TaskManager.create({ projectId: project.id, title: 'Report', dueDate: today, repeat: 'weekly', ...data });
  return { w, T: w.TaskManager, project, today, add };
}

await test('UC-R1 the next date: every day, weekday, week, two weeks and month; dates that have passed are skipped', async () => {
  const { nextDue } = newWorld().TaskManager;
  const next = (repeat, dueDate, today, more = {}) => nextDue({ repeat, dueDate, ...more }, today);
  eq([next('daily', '2026-12-31', '2026-12-31'), next('daily', '2026-12-28', '2026-12-31'), next('daily', '2027-01-05', '2026-12-31')], ['2027-01-01', '2026-12-31', '2027-01-06']);
  // 2027-01-01 is a Friday.
  eq([next('weekdays', '2027-01-01', '2027-01-01'), next('weekdays', '2026-12-28', '2027-01-02'), next('weekdays', '2027-01-04', '2027-01-04')], ['2027-01-04', '2027-01-04', '2027-01-05']);
  eq([next('weekly', '2026-12-28', '2026-12-24'), next('weekly', '2026-12-28', '2026-12-29'), next('weekly', '2026-12-07', '2026-12-28'), next('weekly', '2026-12-07', '2026-12-29')], ['2027-01-04', '2027-01-04', '2026-12-28', '2027-01-04']);
  eq([next('biweekly', '2026-12-28', '2026-12-28'), next('biweekly', '2026-12-01', '2026-12-28')], ['2027-01-11', '2026-12-29']);
  eq([next('monthly', '2026-12-15', '2026-12-15'), next('monthly', '2026-09-15', '2026-12-16'), next('monthly', '2026-09-15', '2026-12-15')], ['2027-01-15', '2027-01-15', '2026-12-15']);
  // Daylight saving changes (Mar 28 and Oct 31, 2027 in most of Europe) must not shift a day.
  eq([next('weekly', '2027-03-22', '2027-04-05'), next('weekly', '2027-10-25', '2027-11-08')], ['2027-04-05', '2027-11-08']);
  eq([next('weekly', '1990-01-01', '2026-12-28'), next('', '2026-12-28', '2026-12-28'), next('weekly', '', '2026-12-28')], ['2026-12-28', null, null]);
});

await test('UC-R2 a task on the 31st falls on the last day of short months and returns to the 31st', async () => {
  const { w, T, add } = await alone();
  let task = add({ repeat: 'monthly', dueDate: '2098-12-31' }).task;
  const dates = [];
  for (let i = 0; i < 4; i++) {
    T.moveTask(task.id, 'done', { silent: true });
    task = openOnes(w, 'Report')[0];
    T.update(task.id, { title: 'Report', dueDate: task.dueDate, repeat: 'monthly' }); // saving the form unchanged keeps the 31st
    dates.push(task.dueDate);
  }
  eq(dates, ['2099-01-31', '2099-02-28', '2099-03-31', '2099-04-30']);
  T.update(task.id, { dueDate: '2099-04-10' });
  eq(T.nextDue(T.getById(task.id), '2099-04-01'), '2099-05-10', 'a new date did not become the day of the month');
});

await test('UC-R3 finishing a repeating task opens the next one; the finished one stays as history and no longer repeats', async () => {
  const { w, T, today, add } = await alone();
  const first = add({ description: 'Numbers', priority: 'high', reminder: `${w.Utils.addDays(today, -1)}T09:30` }).task;
  T.addComment(first.id, 'About this week');
  T.moveTask(first.id, 'inprogress');
  eq(T.getAll().filter(t => t.title === 'Report').length, 1, 'the next one came too early');
  ok(T.moveTask(first.id, 'done').ok);
  const [next, ...others] = openOnes(w, 'Report');
  ok(next && !others.length, 'not exactly one next task');
  eq([next.status, next.dueDate, next.repeat, next.description, next.priority, next.reminder, next.completedAt || null],
    ['todo', w.Utils.addDays(today, 7), 'weekly', 'Numbers', 'high', `${w.Utils.addDays(today, 6)}T09:30`, null]);
  eq([T.getById(first.id).status, T.getById(first.id).repeat, T.getComments(next.id).length], ['done', '', 0]);
  T.moveTask(next.id, 'done');
  eq(openOnes(w, 'Report').map(t => t.dueDate), [w.Utils.addDays(today, 14)], 'the series stopped');
  eq(T.getAll().filter(t => t.title === 'Report').length, 3);
});

await test('UC-R4 Undo takes the next one back too, unless it was already used', async () => {
  const { w, T, add } = await alone();
  const first = add().task;
  ok(T.moveTask(first.id, 'done').undo().ok);
  eq(openOnes(w, 'Report').map(t => [t.id, t.repeat]), [[first.id, 'weekly']]);
  for (const use of [n => T.update(n.id, { title: 'Report', priority: 'low' }), n => T.addComment(n.id, 'Started'), n => T.moveTask(n.id, 'inprogress')]) {
    const task = add({ title: 'Report' }).task;
    const before = new Set(T.getAll().map(t => t.id));
    const moved = T.moveTask(task.id, 'done');
    const next = T.getAll().find(t => !before.has(t.id));
    await new Promise(r => setTimeout(r, 3)); // a later change has a later time
    use(next);
    ok(moved.undo().ok);
    ok(T.getById(next.id), 'a task in use was removed');
    eq([T.getById(task.id).status, T.getById(task.id).repeat], ['todo', ''], 'two tasks of one series repeat');
  }
});

await test('UC-R5 a finished task that is opened and finished again does not make a second one', async () => {
  const { w, T, today, add } = await alone();
  const first = add().task;
  T.moveTask(first.id, 'done');
  T.moveTask(first.id, 'todo');
  T.moveTask(first.id, 'done');
  eq(openOnes(w, 'Report').length, 1);
  // The date of the next one was moved back by hand: its own follower must still come.
  const next = openOnes(w, 'Report')[0];
  T.update(next.id, { dueDate: today });
  T.moveTask(next.id, 'done');
  eq(openOnes(w, 'Report').map(t => [t.dueDate, t.repeat]), [[w.Utils.addDays(today, 7), 'weekly']]);
  // A next one that was deleted, and can still be undone, does not end a series that goes on without it.
  const third = openOnes(w, 'Report')[0];
  const moved = T.moveTask(third.id, 'done');
  const fourth = openOnes(w, 'Report')[0];
  T.deleteTask(fourth.id);
  ok(moved.undo().ok);
  T.update(third.id, { repeat: 'weekly' });
  T.moveTask(third.id, 'done');
  eq(openOnes(w, 'Report').length, 1, 'the series is lost');
});

await test('UC-R6 repeating needs a due date; company tasks, sub-tasks and duplicates do not repeat', async () => {
  const { T, today, add } = await alone();
  ok(!add({ dueDate: '' }).ok, 'created without a date');
  const task = add().task;
  ok(!T.update(task.id, { dueDate: '' }).ok, 'the date was taken away');
  eq(T.getById(task.id).dueDate, today);
  ok(T.update(task.id, { dueDate: '', repeat: '' }).ok, 'cannot stop repeating');
  eq(add({ repeat: 'hourly' }).task.repeat, '');
  const parent = add().task;
  eq(add({ parentTaskId: parent.id }).task.repeat, '', 'a sub-task repeats');
  eq(T.duplicate(parent.id).task.repeat, '', 'a copy repeats');
  const c = await company();
  const work = c.w.TaskManager.create({ projectId: c.project.id, title: 'Payroll', dueDate: today, repeat: 'weekly', assigneeIds: [id(c.w, 'olga.owner')] }).task;
  c.w.TaskManager.update(work.id, { repeat: 'weekly' });
  c.w.TaskManager.moveTask(work.id, 'done');
  eq([c.w.TaskManager.getById(work.id).repeat, openOnes(c.w, 'Payroll').length], ['', 0]);
});

await test('UC-R7 it also goes on when the task is finished in the form, or was already done when it began to repeat', async () => {
  const { w, T, today, add } = await alone();
  const weekLater = [w.Utils.addDays(today, 7)];
  T.update(add({ title: 'A' }).task.id, { status: 'done' });
  add({ title: 'B', status: 'done' });
  const c = add({ title: 'C', status: 'done', repeat: '' }).task;
  T.update(c.id, { repeat: 'weekly' });
  for (const title of ['A', 'B', 'C']) eq(openOnes(w, title).map(t => t.dueDate), weekLater, title);
  eq(T.getAll().filter(t => t.status === 'done' && t.repeat).length, 0);
});

await test('UC-R8 shared board: the same people get the next one; after a viewer finishes, an editor opens it', async () => {
  const w = newWorld();
  await signUp(w, 'Olga Owner', 'olga@t.io');
  await signUp(w, 'Can Editor', 'can@t.io');
  await signUp(w, 'Vera Viewer', 'vera@t.io');
  const [olga, can, vera] = ['olga.owner', 'can.editor', 'vera.viewer'].map(h => id(w, h));
  await as(w, 'olga@t.io');
  const board = w.ProjectManager.create({ name: 'Flat' }).project.id;
  for (const [who, role] of [['can', 'editor'], ['vera', 'viewer']]) {
    await as(w, 'olga@t.io');
    const { code } = w.InviteManager.createProjectLink(board, role).invite;
    await as(w, `${who}@t.io`);
    ok((await w.InviteManager.acceptCode(code)).ok);
  }
  await as(w, 'olga@t.io');
  const T = w.TaskManager;
  const today = w.Utils.dayStr();
  const first = T.create({ projectId: board, title: 'Bins', dueDate: today, repeat: 'weekly', assigneeIds: [can, vera] }).task;
  await as(w, 'can@t.io');
  T.moveTask(first.id, 'done');
  const next = openOnes(w, 'Bins')[0];
  eq([[...next.assigneeIds].sort(), next.createdBy, next.assignedBy, next.scope], [[can, vera].sort(), can, olga, 'shared']);
  ok(!T.canRepeatNow(T.getById(first.id)));

  await as(w, 'vera@t.io');
  ok(T.moveTask(next.id, 'done').ok, 'an assigned viewer could not finish it');
  eq([openOnes(w, 'Bins').length, T.getById(next.id).repeat, T.canRepeatNow(T.getById(next.id)), T.repeatNow(next.id).ok], [0, 'weekly', false, false]);
  await as(w, 'can@t.io');
  ok(T.canRepeatNow(T.getById(next.id)));
  ok(T.repeatNow(next.id).ok);
  eq(openOnes(w, 'Bins').map(t => t.dueDate), [w.Utils.addDays(today, 14)]);
  ok(!T.repeatNow(next.id).ok, 'opened twice');

  // Someone who left the board is not on the next one.
  await as(w, 'olga@t.io');
  w.ProjectManager.removeMember(board, vera);
  T.moveTask(openOnes(w, 'Bins')[0].id, 'done');
  eq(openOnes(w, 'Bins')[0].assigneeIds, [can]);
});

await test('UC-R9 Undo leaves a next task alone that was there before', async () => {
  const { w, T, add } = await alone();
  const first = add().task;
  T.moveTask(first.id, 'done');
  const next = openOnes(w, 'Report')[0];
  T.update(next.id, { description: 'my own notes' });
  T.moveTask(first.id, 'todo');
  T.update(first.id, { repeat: 'weekly' });
  const again = T.moveTask(first.id, 'done');
  eq(openOnes(w, 'Report').map(t => t.id), [next.id], 'a second next one');
  ok(again.undo().ok);
  eq(T.getById(next.id)?.description, 'my own notes', 'Undo deleted a task it did not make');
  eq([T.getById(first.id).status, T.getById(first.id).repeat], ['todo', 'weekly'], 'not as it was before');
});

/* ═════════ T. How to Use tour ═════════ */
group('T. How to Use tour');

await test('UC-T1 quick add understands the line the tour asks you to type', async () => {
  const w = newWorld();
  eq(w.run(`QuickAdd.parse(TourSteps.EXAMPLE, { today: '2026-12-28' })`), { title: 'Send the offer', priority: 'high', dueDate: '2027-01-01', assigneeIds: [] });
});

await test('UC-T2 every step has its words; a step you can do yourself says how, for the mouse and for touch', async () => {
  const { CHAPTERS } = newWorld().run('TourSteps');
  const steps = CHAPTERS.flatMap(c => c.steps);
  ok(steps.length > 5);
  steps.flatMap(s => s.say).forEach(say => ok(/^[A-Z☀].*[.?]$/u.test(say), `not a sentence: ${say}`));
  // null for touch: what only a mouse can do is shown there, not asked.
  steps.filter(s => s.ask).forEach(s => ok(s.ask.length === 2 && s.ask[0] && s.ask.every(a => a === null || /^[A-Z]/.test(a)) && !/click|point at|drag/i.test(s.ask[1]), s.ask.join()));
  CHAPTERS.forEach(c => ok(c.title && c.line && c.minutes > 0, c.id));
  eq(new Set(CHAPTERS.map(c => c.id)).size, CHAPTERS.length, 'two with one id');
});

await test('UC-T3 outside the copy the lists are words only: nothing in them can act on your boards', async () => {
  const w = newWorld();
  const functions = [];
  const walk = (x, path) => { if (typeof x === 'function') functions.push(path); else if (x && typeof x === 'object') Object.entries(x).forEach(([k, v]) => walk(v, `${path}.${k}`)); };
  walk(w.run('TourSteps'), 'TourSteps');
  eq(functions, []);
  eq(w.run('Object.keys(Sandbox)').sort(), ['inside', 'open', 'strip']);
});

await test('UC-T4 the tour cannot reach your data: its code names no store, task or storage', async () => {
  const code = readFileSync(new URL('../../js/tour.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  eq(code.match(/\b(DataStore|LocalAdapter|CloudBackend|TaskManager|ProjectManager|PersonalPlanner|NotificationManager|BoardRenderer|OrgManager|localStorage|sessionStorage|indexedDB|fetch)\b/g) || [], []);
});

await test('UC-T5 whatever the README calls a key feature is told in the chapter named here', async () => {
  const { CHAPTERS } = newWorld().run('TourSteps');
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  // The titles: "- **📊 Title**: …", or several in one line. Each begins with a sign.
  const features = [...readme.split('## 🚀 Key Features')[1].split(/\r?\n---/)[0].matchAll(/(?:^- |\*\*, )\*\*[^\p{L}\p{N}*]+([^*]+)(?=\*\*)/gmu)].map(m => m[1]);
  const TOLD = {
    'Modern Kanban Board Interface': ['board', /To Do to In Progress to Done/],
    'Spotlight Hover Cards & Ink Threads': ['company', /Threads lead from the card/],
    'Cascade Delegation': ['company', /hands out a piece/],
    'Comfort / Stacked Density': ['find', /Stacked folds/],
    'Vertex ID': ['account', /Vertex ID is your name/],
    'Richer Sign-up': ['account', /Sign up just for yourself/],
    'Shared Boards & Invite Links': ['share', /send a link/],
    'My Account': ['account', /Under My account/],
    'Backup': ['account', /save all of it as a file/],
    'Clickable Links': ['board', /Web addresses become links/],
    'Companies, Roles & Hierarchy': ['company', /Owner, Managers and Employees/],
    'Hierarchical Assignment': ['company', /Owners can choose anyone/],
    'Approval Workflow': ['company', /approves it, or asks for a revision/],
    'Private Personal Planning': ['day', /Nobody else can see it/],
    'Team Workload Dashboard': ['company', /Workload shows/],
    'Targeted Notifications': ['share', /The bell keeps/],
    'Cloud Sync with Firebase': ['everywhere', /cloud account/],
    'Quick Add': ['board', /Type a task/],
    'Repeating Tasks': ['board', /work that repeats/],
    'Command Palette & Shortcuts': ['find', /One search finds every/],
    'Light & Dark Theme': ['find', /Light or dark/],
    'Filter, Sort & Board Summary': ['find', /filter and sort/],
    'Real-Time Search': ['find', /as you type/],
    'Reminders & Overdue Alerts': ['board', /reminder/]
  };
  const NOT_TOLD = ['How to Use tour', 'Live Multi-User on One Device', 'Salted PBKDF2-SHA256 passwords']; // the tour itself, and how it works inside
  eq(features.filter(f => !TOLD[f] && !NOT_TOLD.includes(f)), [], 'a feature the tour does not tell about');
  eq([...Object.keys(TOLD), ...NOT_TOLD].filter(f => !features.includes(f)), [], 'no longer in the README');
  eq(Object.entries(TOLD).filter(([, [id, words]]) => !CHAPTERS.find(c => c.id === id).steps.some(s => words.test(s.say))).map(([f]) => f), []);
});

await test('UC-T6 every drawing a step names is there', async () => {
  const w = newWorld();
  const named = w.run('TourSteps').CHAPTERS.flatMap(c => c.steps).map(s => s.drawing).filter(Boolean);
  eq(named.sort(), w.run('Object.keys(TourDrawings)').sort());
});

await test('UC-T7 every control in the app belongs to a function the tour shows, or one it says why it cannot show', async () => {
  const inApp = controls();
  const used = USES.flatMap(u => u.uses);
  ok(inApp.length > 200, `only ${inApp.length} controls were found: the list is not read any more`);
  eq(inApp.filter(c => !used.includes(c)), [], 'new in the app: give it a function in tour-inventory.mjs, and a step in the tour');
  eq(used.filter(c => !inApp.includes(c)), [], 'no longer in the app');
  eq(used.filter((c, i) => used.indexOf(c) !== i), [], 'in two functions');
});

await test('UC-T8 every function has its place in the tour: a step that is there and does something, a chapter still to be told anew, or a reason', async () => {
  const { CHAPTERS } = newWorld().run('TourSteps');
  for (const { name, step, later, told } of USES) {
    eq([step, later, told].filter(Boolean).length, 1, name);
    if (step) { const [id, n] = step.split('/'); ok(CHAPTERS.find(c => c.id === id)?.steps[n - 1]?.shown, `${name}: no such step, or nothing is done in it: ${step}`); }
    if (later) ok(CHAPTERS.some(c => c.id === later && !c.story), `${name}: ${later} is told anew already, so it must be in one of its steps`);
  }
});

process.exit(summary() ? 1 : 0);
