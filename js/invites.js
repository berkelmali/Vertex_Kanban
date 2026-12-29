/* ═══════════════════════════════════════════
   INVITE MANAGER — Invite links and invitations by Vertex ID
   Vertex KANBAN System

   Two kinds of invite, for companies (type 'org') and boards
   (type 'project'):
   • Link invites carry a code (VX-… company, PJ-… board) that is
     also the document id. Anyone with the link can join until it
     expires or is revoked: index.html?invite=PJ-ABCD-EFGH
   • Direct invitations are addressed to one person by Vertex ID
     (@username). They show up in that person's notifications and
     account page, where they accept or decline.

   Invites carry the target's name, owner and inviter so people who
   are not members yet (and cannot read the board or company in
   cloud mode) still see what they are joining.
   ═══════════════════════════════════════════ */

const InviteManager = (() => {
  const LINK_DAYS = 7;
  const DIRECT_DAYS = 30;
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const me = () => AuthManager.getCurrentUser()?.userId;
  const now = () => new Date().toISOString();
  const fail = msg => ({ ok: false, msg });

  function genCode(prefix) {
    // Secure random bytes; 256 is a multiple of the 32-letter alphabet, so every letter is equally likely.
    const pick = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => ALPHABET[b % ALPHABET.length]).join('');
    let code;
    do {
      code = `${prefix}-${pick(4)}-${pick(4)}`;
    } while (DataStore.find('invites', i => i.code === code).length);
    return code;
  }

  function normalizeCode(code) {
    const m = String(code || '').toUpperCase().match(/(VX|PJ)-[A-Z0-9]{4}-[A-Z0-9]{4}/);
    return m ? m[0] : String(code || '').trim().toUpperCase();
  }

  function typeOf(inv) { return inv.type || 'org'; }

  function targetOf(inv) {
    return typeOf(inv) === 'project' ? ProjectManager.getById(inv.projectId) : OrgManager.getOrg(inv.orgId);
  }

  function expiresAt(inv) { return inv.expiresAtMs || (inv.expiresAt ? new Date(inv.expiresAt).getTime() : Infinity); }

  /** Not revoked or expired. In local mode the target must still exist; in cloud mode the server decides. */
  function isLive(inv) {
    if (!inv || inv.revoked || expiresAt(inv) <= Date.now()) return false;
    return !!targetOf(inv) || (DataStore.adapterName !== 'local' && !!inv.targetName);
  }

  function roleLabel(inv) {
    return typeOf(inv) === 'project' ? (ProjectManager.MEMBER_ROLES[inv.role] || 'Editor') : (OrgManager.ROLE_LABELS[inv.role] || 'Employee');
  }

  /** Human description of an invite, for banners and dialogs. */
  function describe(inv) {
    const target = targetOf(inv);
    const kind = typeOf(inv) === 'project' ? 'board' : 'company';
    const name = target ? target.name : inv.targetName || `a ${kind}`;
    const inviter = OrgManager.getUser(inv.createdBy)?.name || inv.inviterName || 'Someone';
    return { kind, name, role: roleLabel(inv), inviter, text: `${inviter} invited you to the ${kind} "${name}" as ${roleLabel(inv)}` };
  }

  /** A live link invite by its code (company or board), from what is loaded. */
  function findByCode(code) {
    const normalized = normalizeCode(code);
    if (!normalized) return null;
    const inv = DataStore.get('invites', normalized) || DataStore.find('invites', i => i.code === normalized && !i.targetUserId)[0];
    return inv && !inv.targetUserId && isLive(inv) ? inv : null;
  }

  /** Loads a link invite by code if needed (cloud mode reads it from the server). */
  async function lookupCode(code) {
    const normalized = normalizeCode(code);
    if (!normalized) return null;
    if (!findByCode(normalized)) await DataStore.fetch('invites', normalized);
    return findByCode(normalized);
  }

  /** Whether a user already has what the invite would give them. */
  function alreadyIn(inv, userId) {
    return typeOf(inv) === 'project'
      ? !!ProjectManager.roleOf(ProjectManager.getById(inv.projectId), userId)
      : !!OrgManager.getMember(inv.orgId, userId);
  }

  /**
   * Gives `userId` what the invite promises. In cloud mode this waits until the
   * server has confirmed the membership (the joiner cannot read the target before).
   */
  async function apply(inv, userId) {
    if (typeOf(inv) === 'project') {
      if (DataStore.supports('joinProject') && !ProjectManager.getById(inv.projectId)) {
        const member = { userId, role: ProjectManager.MEMBER_ROLES[inv.role] ? inv.role : 'editor', addedAt: now() };
        try {
          await DataStore.remote('joinProject', { projectId: inv.projectId, member, inviteId: inv.id });
        } catch (e) {
          return fail(CloudBackend.messageFor(e));
        }
        const arrived = await DataStore.waitFor('projects', inv.projectId);
        NotificationManager.notify([inv.ownerId || inv.createdBy], {
          type: 'member', projectId: inv.projectId, link: Router.href('board', inv.projectId),
          text: `joined your board "${inv.targetName || ''}" as ${roleLabel(inv)}`
        });
        const project = ProjectManager.getById(inv.projectId) || { id: inv.projectId, name: inv.targetName, scope: 'shared' };
        return arrived ? { ok: true, kind: 'project', project } : fail('Joined, but the board is taking a while to load. Refresh in a moment.');
      }
      const r = ProjectManager.addMember(inv.projectId, userId, inv.role, { viaInvite: true });
      return r.ok ? { ok: true, kind: 'project', project: r.project, already: !!r.already } : r;
    }
    const r = OrgManager.addMemberFromInvite(inv, userId);
    if (!r.ok) return r;
    if (DataStore.adapterName !== 'local' && !r.already) {
      const arrived = await DataStore.waitFor('orgs', inv.orgId);
      if (!arrived) return fail('The server did not confirm the membership. The invite may have expired.');
    }
    return { ok: true, kind: 'org', org: OrgManager.getOrg(inv.orgId) || r.org, projectId: inv.projectId || null, already: !!r.already };
  }

  /** Accepts a link invite for `userId` (the signed-in user by default). */
  async function acceptCode(code, userId = me()) {
    const inv = await lookupCode(code);
    if (!inv) return fail('This invite link is invalid, revoked or expired');
    const already = alreadyIn(inv, userId);
    const result = await apply(inv, userId);
    if (result.ok && !already && !result.already) DataStore.update('invites', inv.id, { uses: (inv.uses || 0) + 1 });
    return result;
  }

  /* ── Board links ── */
  function createProjectLink(projectId, role = 'editor') {
    const project = ProjectManager.getById(projectId);
    if (!PermissionGuard.canManageProjectMembers(project)) return fail('Only the board owner can create invite links');
    const shared = ProjectManager.makeShared(projectId);
    if (!shared.ok) return shared;
    const code = genCode('PJ');
    const expires = Date.now() + LINK_DAYS * 86400000;
    const invite = DataStore.insert('invites', {
      id: code, type: 'project', projectId, orgId: null, code, targetUserId: null,
      role: ProjectManager.MEMBER_ROLES[role] ? role : 'editor',
      targetName: project.name, inviterName: OrgManager.userName(me()), ownerId: project.ownerId,
      createdBy: me(), createdAt: now(),
      expiresAt: new Date(expires).toISOString(), expiresAtMs: expires,
      revoked: false, uses: 0
    });
    return { ok: true, invite };
  }

  function listLinks({ projectId = null, orgId = null }) {
    return DataStore.find('invites', i => i.code && !i.targetUserId && isLive(i) &&
      (projectId ? typeOf(i) === 'project' && i.projectId === projectId : typeOf(i) === 'org' && i.orgId === orgId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  function canManage(inv) {
    if (!inv) return false;
    if (typeOf(inv) === 'project') return PermissionGuard.canManageProjectMembers(ProjectManager.getById(inv.projectId));
    return PermissionGuard.canManageOrg(inv.orgId);
  }

  function revoke(inviteId) {
    const inv = DataStore.get('invites', inviteId);
    if (!canManage(inv) && inv?.createdBy !== me()) return fail('You cannot revoke this invite');
    DataStore.update('invites', inviteId, inv.targetUserId ? { revoked: true, status: 'cancelled' } : { revoked: true });
    return { ok: true };
  }

  /* ── Invitations by Vertex ID ── */
  /**
   * target: { type: 'project', projectId, role } or { type: 'org', orgId, role, managerId, projectId? }
   */
  async function inviteByHandle(handle, target) {
    let user;
    try { user = await AuthManager.lookupHandle(handle); } catch { return fail('Cannot check this Vertex ID. Check your connection and try again'); }
    const shown = '@' + AuthManager.normalizeHandle(handle);
    if (!user) return fail(`No one has the Vertex ID ${shown}`);
    if (user.id === me()) return fail('That is your own Vertex ID');

    let invite;
    if (target.type === 'project') {
      const project = ProjectManager.getById(target.projectId);
      if (!PermissionGuard.canManageProjectMembers(project)) return fail('Only the board owner can invite people');
      if (ProjectManager.roleOf(project, user.id)) return fail(`${user.name} is already on this board`);
      if (pendingForTarget({ projectId: project.id }).some(i => i.targetUserId === user.id)) return fail(`${user.name} already has a pending invitation`);
      const shared = ProjectManager.makeShared(project.id);
      if (!shared.ok) return shared;
      invite = {
        type: 'project', projectId: project.id, orgId: null,
        role: ProjectManager.MEMBER_ROLES[target.role] ? target.role : 'editor',
        targetName: project.name, ownerId: project.ownerId
      };
    } else {
      const org = OrgManager.getOrg(target.orgId);
      if (!PermissionGuard.canManageOrg(target.orgId)) return fail('Only the company owner can invite people');
      if (OrgManager.getMember(org.id, user.id)) return fail(`${user.name} is already in ${org.name}`);
      if (pendingForTarget({ orgId: org.id }).some(i => i.targetUserId === user.id)) return fail(`${user.name} already has a pending invitation`);
      invite = {
        type: 'org', orgId: org.id, projectId: target.projectId || null,
        role: ['manager', 'employee'].includes(target.role) ? target.role : 'employee',
        managerId: OrgManager.getMember(org.id, target.managerId) ? target.managerId : org.ownerId,
        targetName: org.name, ownerId: org.ownerId
      };
    }
    const expires = Date.now() + DIRECT_DAYS * 86400000;
    const saved = DataStore.insert('invites', {
      ...invite, code: null, targetUserId: user.id, status: 'pending',
      inviterName: OrgManager.userName(me()),
      createdBy: me(), createdAt: now(),
      expiresAt: new Date(expires).toISOString(), expiresAtMs: expires,
      revoked: false, uses: 0
    });
    const d = describe(saved);
    NotificationManager.notify([user.id], {
      type: 'invite', link: Router.href('account'), orgId: saved.orgId, projectId: saved.projectId,
      text: `invited you to the ${d.kind} "${d.name}" as ${d.role}`
    });
    return { ok: true, invite: saved, user };
  }

  function pendingFor(userId = me()) {
    return DataStore.find('invites', i => i.targetUserId === userId && i.status === 'pending' && isLive(i))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  function pendingForTarget({ projectId = null, orgId = null }) {
    return DataStore.find('invites', i => i.targetUserId && i.status === 'pending' && isLive(i) &&
      (projectId ? i.projectId === projectId && typeOf(i) === 'project' : typeOf(i) === 'org' && i.orgId === orgId));
  }

  async function respond(inviteId, accept) {
    const inv = DataStore.get('invites', inviteId);
    if (!inv || inv.targetUserId !== me() || inv.status !== 'pending') return fail('This invitation is no longer available');
    if (!isLive(inv)) return fail('This invitation has expired');
    const d = describe(inv);
    if (!accept) {
      DataStore.update('invites', inviteId, { status: 'declined', respondedAt: now() });
      NotificationManager.notify([inv.createdBy], { type: 'info', text: `declined your invitation to "${d.name}"` });
      return { ok: true, declined: true };
    }
    const result = await apply(inv, me());
    if (!result.ok) return result;
    DataStore.update('invites', inviteId, { status: 'accepted', respondedAt: now() });
    return result;
  }

  return {
    genCode, normalizeCode, findByCode, lookupCode, describe, alreadyIn, acceptCode, createProjectLink, listLinks, revoke,
    inviteByHandle, pendingFor, pendingForTarget, respond
  };
})();
