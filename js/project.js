/* ═══════════════════════════════════════════
   PROJECT MANAGER — Personal, Shared and Company boards
   Vertex KANBAN System

   scope 'personal': private board, visible only to its owner.
   scope 'shared':   a board the owner shared with people they
                     invited by Vertex ID or link, no company
                     needed. Members are editors or viewers.
   scope 'org':      company project, visible to company members
                     (each sees the tasks the hierarchy allows).
   ═══════════════════════════════════════════ */

const ProjectManager = (() => {
  const ACTIVE_KEY = 'vertex_active_project';
  const MEMBER_ROLES = { editor: 'Editor', viewer: 'Viewer' };
  const me = () => AuthManager.getCurrentUser()?.userId;
  const now = () => new Date().toISOString();
  const fail = msg => ({ ok: false, msg });

  /* A company board its manager deleted: hidden from everyone until the owner's app has really deleted it (settleDeletes). */
  const isClosing = p => !!p && p.scope === 'org' && !!p.deletedAt;
  function getClosingIds() { return DataStore.find('projects', isClosing).map(p => p.id); }

  function getAll() { return DataStore.find('projects', p => !isClosing(p)); }
  function getById(projectId) {
    const project = projectId ? DataStore.get('projects', projectId) : null;
    return isClosing(project) ? null : project;
  }

  function byDate(a, b) { return a.createdAt.localeCompare(b.createdAt); }

  /** members plus the id lists the cloud rules and queries use (memberIds, editorIds). */
  function memberFields(members) {
    return {
      members,
      memberIds: members.map(m => m.userId),
      editorIds: members.filter(m => m.role === 'editor').map(m => m.userId)
    };
  }

  /* ── Membership (personal / shared boards) ── */
  function membersOf(project) {
    if (!project || project.scope === 'org') return [];
    return [{ userId: project.ownerId, role: 'owner' }, ...(project.members || [])];
  }

  function roleOf(project, userId = me()) {
    if (!project || project.scope === 'org' || !userId) return null;
    if (project.ownerId === userId) return 'owner';
    if (project.scope !== 'shared') return null;
    return (project.members || []).find(m => m.userId === userId)?.role || null;
  }

  function getPersonal(userId = me()) {
    return getAll().filter(p => p.scope === 'personal' && p.ownerId === userId).sort(byDate);
  }

  function getShared(userId = me()) {
    return getAll().filter(p => p.scope === 'shared' && roleOf(p, userId)).sort(byDate);
  }

  function getOrgProjects(orgId) {
    if (!orgId) return [];
    return getAll().filter(p => p.scope === 'org' && p.orgId === orgId && PermissionGuard.canViewProject(p)).sort(byDate);
  }

  /** Boards shown in the current workspace: personal + shared + the active company's projects. */
  function getVisible() {
    return [...getPersonal(), ...getShared(), ...getOrgProjects(AuthManager.getActiveOrgId())];
  }

  function create({ name, description = '', color = '#1a8a7d', scope = 'personal', orgId = null }) {
    const user = AuthManager.getCurrentUser();
    if (!user || !name || !name.trim()) return fail('Project name is required');
    if (!['personal', 'shared', 'org'].includes(scope)) scope = 'personal';
    if (scope === 'org' && !orgId) return fail('Select a company first');
    if (!PermissionGuard.canCreateProject(scope, orgId)) return fail('Only owners and managers can create company projects');
    const project = DataStore.insert('projects', {
      scope,
      orgId: scope === 'org' ? orgId : null,
      ownerId: user.userId,
      ...memberFields([]),
      name: name.trim().slice(0, 80),
      description: description.trim(),
      color: Utils.safeColor(color, '#1a8a7d'),
      createdAt: now()
    });
    return { ok: true, project };
  }

  /** Turns a private board into a shared one (its tasks follow). */
  function makeShared(projectId) {
    const project = getById(projectId);
    if (!project || project.ownerId !== me()) return fail('Only the board owner can share it');
    if (project.scope === 'shared') return { ok: true, project };
    if (project.scope !== 'personal') return fail('Company projects are shared through the company');
    DataStore.find('tasks', t => t.projectId === projectId).forEach(t => DataStore.update('tasks', t.id, { scope: 'shared' }));
    return { ok: true, project: DataStore.update('projects', projectId, { scope: 'shared', ...memberFields(project.members || []) }) };
  }

  /** Back to private, once nobody else has access. */
  function makePrivate(projectId) {
    const project = getById(projectId);
    if (!project || project.ownerId !== me() || project.scope !== 'shared') return fail('Only the owner can do this');
    if ((project.members || []).length) return fail('Remove everyone from the board first');
    DataStore.find('invites', i => i.projectId === projectId && !i.revoked).forEach(i => DataStore.update('invites', i.id, { revoked: true }));
    DataStore.find('tasks', t => t.projectId === projectId).forEach(t => DataStore.update('tasks', t.id, { scope: 'personal', assigneeIds: [project.ownerId] }));
    return { ok: true, project: DataStore.update('projects', projectId, { scope: 'personal' }) };
  }

  /**
   * Adds someone to a shared board. `viaInvite` is set by InviteManager when the
   * person accepted an invitation (the invitation is the owner's permission).
   */
  function addMember(projectId, userId, role = 'editor', { viaInvite = false } = {}) {
    let project = getById(projectId);
    if (project && project.scope === 'org') return fail('This board cannot be shared this way');
    if (!project || project.scope === 'org') return fail('This board cannot be shared this way');
    if (!viaInvite && !PermissionGuard.canManageProjectMembers(project)) return fail('Only the board owner can add people');
    if (!MEMBER_ROLES[role]) role = 'editor';
    if (roleOf(project, userId)) return { ok: true, project, already: true };
    if (project.scope === 'personal') {
      if (!viaInvite && project.ownerId !== me()) return fail('Only the board owner can share it');
      DataStore.find('tasks', t => t.projectId === projectId).forEach(t => DataStore.update('tasks', t.id, { scope: 'shared' }));
    }
    project = DataStore.update('projects', projectId, {
      scope: 'shared',
      ...memberFields([...(project.members || []), { userId, role, addedAt: now() }])
    });
    NotificationManager.notify([project.ownerId], {
      type: 'member', projectId, link: Router.href('board', projectId),
      text: `joined your board "${project.name}" as ${MEMBER_ROLES[role]}`
    });
    return { ok: true, project };
  }

  function setMemberRole(projectId, userId, role) {
    const project = getById(projectId);
    if (!PermissionGuard.canManageProjectMembers(project)) return fail('Only the board owner can change roles');
    if (!MEMBER_ROLES[role]) return fail('Unknown role');
    DataStore.update('projects', projectId, memberFields((project.members || []).map(m => m.userId === userId ? { ...m, role } : m)));
    NotificationManager.notify([userId], { type: 'role', projectId, link: Router.href('board', projectId), text: `made you ${MEMBER_ROLES[role]} on "${project.name}"` });
    return { ok: true };
  }

  /**
   * Removes a member; open tasks only they were assigned to go back to the owner.
   * Done tasks keep their history. Tasks are updated first: once someone has left
   * they can no longer write to the board.
   */
  function detach(project, userId) {
    DataStore.find('tasks', t => t.projectId === project.id && t.status !== 'done' && (t.assigneeIds || []).includes(userId)).forEach(t => {
      const rest = t.assigneeIds.filter(id => id !== userId);
      DataStore.update('tasks', t.id, { assigneeIds: rest.length ? rest : [project.ownerId] });
    });
    DataStore.update('projects', project.id, memberFields((project.members || []).filter(m => m.userId !== userId)));
  }

  function removeMember(projectId, userId) {
    const project = getById(projectId);
    if (!PermissionGuard.canManageProjectMembers(project)) return fail('Only the board owner can remove people');
    if (userId === project.ownerId) return fail('The owner cannot be removed');
    detach(project, userId);
    NotificationManager.notify([userId], { type: 'member', projectId, text: `removed you from the board "${project.name}"` });
    return { ok: true };
  }

  function leave(projectId) {
    const project = getById(projectId);
    const role = roleOf(project);
    if (!role) return fail('You are not on this board');
    if (role === 'owner') return fail('The owner cannot leave their own board');
    detach(project, me());
    NotificationManager.notify([project.ownerId], { type: 'member', projectId, text: `left your board "${project.name}"` });
    return { ok: true };
  }

  function deleteProject(projectId) {
    const project = getById(projectId);
    if (!PermissionGuard.canDeleteProject(project)) return fail('You cannot delete this project');
    // A manager does not see every task on a company board, and tasks left behind could never be deleted again.
    if (project.scope === 'org' && DataStore.adapterName !== 'local' && !PermissionGuard.isOwner(project.orgId)) {
      DataStore.update('projects', projectId, { deletedAt: now(), deletedBy: me() });
      return { ok: true };
    }
    if (!DataStore.boardLoaded(projectId)) return fail(`"${project.name}" is still loading. Try again in a moment.`);
    if (project.scope === 'shared') {
      NotificationManager.notify((project.members || []).map(m => m.userId), { type: 'deleted', projectId, text: `deleted the board "${project.name}"` });
    }
    if (getActive() === projectId) sessionStorage.removeItem(ACTIVE_KEY);
    erase(projectId);
    return { ok: true };
  }

  function erase(projectId) {
    TaskManager.deleteByProject(projectId);
    DataStore.removeWhere('invites', i => i.projectId === projectId);
    DataStore.remove('projects', projectId);
  }

  /** The company owner sees every task, so their app finishes what managers deleted. Runs at sign-in and with every reminder check. */
  function settleDeletes() {
    DataStore.find('projects', p => isClosing(p) && PermissionGuard.isOwner(p.orgId) && DataStore.boardLoaded(p.id)).forEach(p => erase(p.id));
  }

  function getActive() {
    const id = sessionStorage.getItem(ACTIVE_KEY) || localStorage.getItem(ACTIVE_KEY);
    const project = getById(id);
    return project && PermissionGuard.canViewProject(project) ? id : null;
  }

  function setActive(projectId) {
    if (!projectId) { sessionStorage.removeItem(ACTIVE_KEY); return; }
    sessionStorage.setItem(ACTIVE_KEY, projectId);
    localStorage.setItem(ACTIVE_KEY, projectId);
  }

  return {
    MEMBER_ROLES, getAll, getById, getPersonal, getShared, getOrgProjects, getVisible, getClosingIds, create, deleteProject, settleDeletes,
    getActive, setActive, membersOf, roleOf, makeShared, makePrivate, addMember, setMemberRole, removeMember, leave, memberFields
  };
})();
