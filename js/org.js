/* ═══════════════════════════════════════════
   ORG MANAGER — Companies, Members, Hierarchy, Invites
   Vertex KANBAN System

   Hierarchy: every member has a managerId (the userId they report
   to). The owner is the root. A manager's team is everyone whose
   manager chain contains them, so the tree can start flat
   (Owner → Employees) and grow a middle layer later.
   ═══════════════════════════════════════════ */

const OrgManager = (() => {
  const ROLE_LABELS = { owner: 'Owner', manager: 'Manager', employee: 'Employee' };
  const ROLE_ORDER = { owner: 0, manager: 1, employee: 2 };
  const INVITE_DAYS = 7;

  const me = () => AuthManager.getCurrentUser()?.userId;
  const now = () => new Date().toISOString();

  /* ── Lookups ── */
  function getOrg(orgId) { return orgId ? DataStore.get('orgs', orgId) : null; }
  function getUser(userId) { return userId ? DataStore.get('users', userId) : null; }
  function userName(userId) { return getUser(userId)?.name || 'Former member'; }

  function getMembers(orgId) {
    return DataStore.find('members', m => m.orgId === orgId)
      .sort((a, b) => (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || userName(a.userId).localeCompare(userName(b.userId)));
  }

  function getMember(orgId, userId) {
    if (!orgId || !userId) return null;
    return DataStore.find('members', m => m.orgId === orgId && m.userId === userId)[0] || null;
  }

  function getRole(orgId, userId) { return getMember(orgId, userId)?.role || null; }

  function membershipsOf(userId) {
    return DataStore.find('members', m => m.userId === userId)
      .map(m => ({ member: m, org: getOrg(m.orgId) }))
      .filter(x => x.org);
  }

  /** Manager chain of a member, nearest first (cycle-safe). */
  function managerChain(orgId, userId) {
    const chain = [];
    let m = getMember(orgId, userId);
    while (m && m.managerId && !chain.includes(m.managerId) && m.managerId !== userId) {
      chain.push(m.managerId);
      m = getMember(orgId, m.managerId);
    }
    return chain;
  }

  function isAncestor(orgId, ancestorId, userId) {
    return managerChain(orgId, userId).includes(ancestorId);
  }

  /** Everyone below a member in the hierarchy (direct and indirect reports). */
  function subtree(orgId, userId) {
    return getMembers(orgId).filter(m => isAncestor(orgId, userId, m.userId)).map(m => m.userId);
  }

  function directReports(orgId, userId) {
    return getMembers(orgId).filter(m => m.managerId === userId);
  }

  /* ── Organization lifecycle ── */
  /** Membership documents use a fixed id so access checks can look them up directly. */
  function memberId(orgId, userId) { return `${orgId}_${userId}`; }

  function createOrg(name, ownerId, extra = {}) {
    const org = DataStore.insert('orgs', { name: name.trim(), ownerId, createdAt: now(), ...extra });
    DataStore.insert('members', {
      id: memberId(org.id, ownerId),
      orgId: org.id,
      userId: ownerId,
      role: 'owner',
      managerId: null,
      department: 'Leadership',
      jobTitle: 'Founder',
      joinedAt: now()
    });
    return org;
  }

  function renameOrg(orgId, name) {
    if (!PermissionGuard.canManageOrg(orgId)) return { ok: false, msg: 'Only the owner can rename the company' };
    if (!name || !name.trim()) return { ok: false, msg: 'Name cannot be empty' };
    DataStore.update('orgs', orgId, { name: name.trim() });
    return { ok: true };
  }

  /* ── Company invites (links); InviteManager handles invitations by Vertex ID ── */
  function isInviteValid(inv) {
    return inv && !inv.revoked && new Date(inv.expiresAt) > new Date() && getOrg(inv.orgId);
  }

  function createInvite(orgId, { role = 'employee', managerId = null, projectId = null } = {}) {
    if (!PermissionGuard.canManageOrg(orgId)) return { ok: false, msg: 'Only the owner can create invite codes' };
    if (!['manager', 'employee'].includes(role)) role = 'employee';
    const org = getOrg(orgId);
    const reportsTo = managerId && getMember(orgId, managerId) ? managerId : org.ownerId;
    const code = InviteManager.genCode('VX');
    const expires = Date.now() + INVITE_DAYS * 86400000;
    const invite = DataStore.insert('invites', {
      id: code, // links are looked up by their code
      type: 'org',
      orgId,
      projectId: projectId || null,
      code,
      targetUserId: null,
      role,
      managerId: reportsTo,
      // Shown to people who are not members yet (they cannot read the company itself).
      targetName: org.name,
      inviterName: userName(me()),
      ownerId: org.ownerId,
      createdBy: me(),
      createdAt: now(),
      expiresAt: new Date(expires).toISOString(),
      expiresAtMs: expires,
      revoked: false,
      uses: 0
    });
    return { ok: true, invite };
  }

  function listInvites(orgId) {
    return DataStore.find('invites', i => (i.type || 'org') === 'org' && i.orgId === orgId && i.code && !i.targetUserId && isInviteValid(i))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  function revokeInvite(inviteId) {
    const inv = DataStore.get('invites', inviteId);
    if (!inv || !PermissionGuard.canManageOrg(inv.orgId)) return { ok: false, msg: 'Not allowed' };
    DataStore.update('invites', inviteId, { revoked: true });
    return { ok: true };
  }

  /** Adds a person to a company from an accepted invite (link or by Vertex ID). */
  function addMemberFromInvite(inv, userId) {
    // In cloud mode a future member cannot read the company yet; the invite carries what we need.
    const org = getOrg(inv.orgId) || (inv.targetName && inv.ownerId ? { id: inv.orgId, name: inv.targetName, ownerId: inv.ownerId } : null);
    if (!org) return { ok: false, msg: 'This company no longer exists' };
    if (getMember(org.id, userId)) return { ok: true, org, member: getMember(org.id, userId), already: true };
    // The invite's manager may have left or been demoted since the invite was made.
    const invited = getMember(org.id, inv.managerId);
    const known = getOrg(inv.orgId);
    const managerId = !known || (invited && (invited.role === 'owner' || invited.role === 'manager')) ? inv.managerId || org.ownerId : org.ownerId;
    const manager = getMember(org.id, managerId);
    const role = ['manager', 'employee'].includes(inv.role) ? inv.role : 'employee';
    const member = DataStore.insert('members', {
      id: memberId(org.id, userId),
      orgId: org.id,
      userId,
      role,
      managerId,
      inviteId: inv.id,
      // New people inherit their manager's department (the owner's "Leadership" is not inherited).
      department: managerId !== org.ownerId && manager ? manager.department || '' : '',
      jobTitle: '',
      joinedAt: now()
    });
    NotificationManager.notify([org.ownerId, managerId], {
      type: 'member', orgId: org.id, link: Router.href('team'),
      text: `joined ${org.name} as ${ROLE_LABELS[role]}`
    });
    return { ok: true, org, member };
  }

  function findInvite(code) {
    const inv = InviteManager.findByCode(code);
    return inv && (inv.type || 'org') === 'org' ? inv : null;
  }

  function joinWithCode(code, userId) {
    const inv = findInvite(code);
    if (!inv) return { ok: false, msg: 'This invite code is invalid or has expired' };
    if (getMember(inv.orgId, userId)) return { ok: false, msg: `You are already a member of ${getOrg(inv.orgId).name}` };
    const r = addMemberFromInvite(inv, userId);
    if (r.ok) DataStore.update('invites', inv.id, { uses: (inv.uses || 0) + 1 });
    return r;
  }

  /* ── Hierarchy editing (owner only) ── */
  function setRole(orgId, userId, role) {
    if (!PermissionGuard.canManageOrg(orgId)) return { ok: false, msg: 'Only the owner can change roles' };
    const member = getMember(orgId, userId);
    if (!member) return { ok: false, msg: 'Member not found' };
    if (member.role === 'owner') return { ok: false, msg: "The owner's role cannot be changed" };
    if (!['manager', 'employee'].includes(role)) return { ok: false, msg: 'Unknown role' };
    if (member.role === role) return { ok: true };
    if (role === 'employee') {
      // Their direct reports move up to the demoted member's own manager.
      directReports(orgId, userId).forEach(r => DataStore.update('members', r.id, { managerId: member.managerId }));
    }
    DataStore.update('members', member.id, { role });
    TaskManager.refreshOrgVisibility(orgId);
    NotificationManager.notify([userId], { type: 'role', orgId, text: `changed your role to ${ROLE_LABELS[role]}` });
    return { ok: true };
  }

  /** Members a person may report to: owner/managers outside their own subtree. */
  function possibleManagers(orgId, userId) {
    const below = subtree(orgId, userId);
    return getMembers(orgId).filter(m =>
      m.userId !== userId && !below.includes(m.userId) && (m.role === 'owner' || m.role === 'manager'));
  }

  function setManager(orgId, userId, managerId) {
    if (!PermissionGuard.canManageOrg(orgId)) return { ok: false, msg: 'Only the owner can change reporting lines' };
    const member = getMember(orgId, userId);
    if (!member || member.role === 'owner') return { ok: false, msg: 'The owner does not report to anyone' };
    if (!possibleManagers(orgId, userId).some(m => m.userId === managerId)) {
      return { ok: false, msg: 'Pick the owner or a manager outside this person\'s own team' };
    }
    DataStore.update('members', member.id, { managerId });
    TaskManager.refreshOrgVisibility(orgId);
    NotificationManager.notify([userId], { type: 'role', orgId, text: `set your manager to ${userName(managerId)}` });
    return { ok: true };
  }

  function updateProfile(orgId, userId, patch) {
    if (!PermissionGuard.canManageOrg(orgId)) return { ok: false, msg: 'Only the owner can edit member details' };
    const member = getMember(orgId, userId);
    if (!member) return { ok: false, msg: 'Member not found' };
    const clean = {};
    if (patch.department !== undefined) clean.department = String(patch.department).trim().slice(0, 60);
    if (patch.jobTitle !== undefined) clean.jobTitle = String(patch.jobTitle).trim().slice(0, 60);
    DataStore.update('members', member.id, clean);
    return { ok: true };
  }

  /** Removes a member; their reports and open tasks move to their manager. */
  function detachMember(orgId, userId) {
    const member = getMember(orgId, userId);
    const org = getOrg(orgId);
    if (!member || !org) return;
    const successor = member.managerId || org.ownerId;
    directReports(orgId, userId).forEach(r => DataStore.update('members', r.id, { managerId: successor }));
    // Finished work keeps its original assignee, so history and "done" stats stay true.
    // Tasks are updated before the membership goes away (afterwards the person may no longer write them).
    DataStore.find('tasks', t => t.orgId === orgId && t.status !== 'done' && (t.assigneeIds || []).includes(userId)).forEach(t => {
      const rest = t.assigneeIds.filter(id => id !== userId);
      TaskManager.setAssignees(t.id, rest.length ? rest : [successor]);
    });
    DataStore.remove('members', member.id);
    if (PermissionGuard.canManageOrg(orgId)) TaskManager.refreshOrgVisibility(orgId);
  }

  function removeMember(orgId, userId) {
    if (!PermissionGuard.canManageOrg(orgId)) return { ok: false, msg: 'Only the owner can remove members' };
    if (getRole(orgId, userId) === 'owner') return { ok: false, msg: 'The owner cannot be removed' };
    detachMember(orgId, userId);
    NotificationManager.notify([userId], { type: 'member', orgId, text: `removed you from ${getOrg(orgId)?.name || 'the company'}` });
    return { ok: true };
  }

  function leaveOrg(orgId) {
    const uid = me();
    if (getRole(orgId, uid) === 'owner') return { ok: false, msg: 'The owner cannot leave the company' };
    if (directReports(orgId, uid).length) return { ok: false, msg: 'Ask the owner to move your team to another manager before you leave' };
    const org = getOrg(orgId);
    const managerId = getMember(orgId, uid)?.managerId;
    detachMember(orgId, uid);
    NotificationManager.notify([org?.ownerId, managerId], { type: 'member', orgId, text: `left ${org?.name || 'the company'}` });
    return { ok: true };
  }

  return {
    ROLE_LABELS, getOrg, getUser, userName, getMembers, getMember, getRole, membershipsOf,
    managerChain, isAncestor, subtree, directReports, possibleManagers,
    memberId, createOrg, renameOrg, createInvite, listInvites, revokeInvite, findInvite, joinWithCode, addMemberFromInvite,
    setRole, setManager, updateProfile, removeMember, leaveOrg
  };
})();
