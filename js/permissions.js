/* ═══════════════════════════════════════════
   PERMISSION GUARD — Central RBAC + hierarchy rules
   Vertex KANBAN System

   Every rule of the permission matrix lives here. Managers
   (TaskManager, OrgManager, …) check these before writing and the
   UI uses the same checks to hide what you cannot do. A cloud
   backend must enforce the same rules server-side (e.g. Firestore
   security rules); the client check alone is not a security
   boundary.
   ═══════════════════════════════════════════ */

const PermissionGuard = (() => {
  const me = () => AuthManager.getCurrentUser()?.userId || null;

  function roleIn(orgId, userId = me()) { return orgId ? OrgManager.getRole(orgId, userId) : null; }
  function isOwner(orgId, userId = me()) { return roleIn(orgId, userId) === 'owner'; }
  function isLead(orgId, userId = me()) { const r = roleIn(orgId, userId); return r === 'owner' || r === 'manager'; }
  function isAssignee(task, userId = me()) { return (task.assigneeIds || []).includes(userId); }

  /* ── Organization ── */
  function canManageOrg(orgId) { return isOwner(orgId); }
  function canSeeManagement(orgId) { return isLead(orgId); }

  /** Owner: everyone. Manager: themselves + their team. Employee: only themselves. */
  function canViewWorkloadOf(orgId, targetId) {
    const r = roleIn(orgId);
    if (r === 'owner') return true;
    if (r === 'manager') return targetId === me() || OrgManager.isAncestor(orgId, me(), targetId);
    return targetId === me();
  }

  function visibleMemberIds(orgId) {
    return OrgManager.getMembers(orgId).map(m => m.userId).filter(id => canViewWorkloadOf(orgId, id));
  }

  /* ── Projects ── */
  /** owner/manager/employee on company projects; owner/editor/viewer on personal and shared boards. */
  function projectRole(project, userId = me()) {
    if (!project) return null;
    return project.scope === 'org' ? roleIn(project.orgId, userId) : ProjectManager.roleOf(project, userId);
  }

  function projectOfTask(task) { return task ? ProjectManager.getById(task.projectId) : null; }

  function canViewProject(project) {
    if (!project) return false;
    if (project.scope !== 'org') return !!ProjectManager.roleOf(project);
    return !!roleIn(project.orgId);
  }

  function canCreateProject(scope, orgId) {
    return scope === 'org' ? isLead(orgId) : !!me();
  }

  function canDeleteProject(project) {
    if (!project) return false;
    if (project.scope !== 'org') return project.ownerId === me();
    return isOwner(project.orgId) || (project.ownerId === me() && roleIn(project.orgId) === 'manager');
  }

  /** Invite people to / remove people from a personal or shared board. */
  function canManageProjectMembers(project) {
    return !!project && project.scope !== 'org' && project.ownerId === me();
  }

  function canCreateTaskIn(project) {
    if (!project) return false;
    if (project.scope === 'org') return !!roleIn(project.orgId);
    const r = ProjectManager.roleOf(project);
    return r === 'owner' || r === 'editor';
  }

  /* ── Assignment ── */
  function assignableUserIds(orgId) {
    const u = me();
    const r = roleIn(orgId);
    if (r === 'owner') return OrgManager.getMembers(orgId).map(m => m.userId);
    if (r === 'manager') return [u, ...OrgManager.subtree(orgId, u)];
    return u ? [u] : [];
  }

  function canAssignTo(orgId, targetId) { return assignableUserIds(orgId).includes(targetId); }

  /** Who the current user may assign on a given board. */
  function assignableForProject(project) {
    if (!project) return [];
    if (project.scope === 'org') return assignableUserIds(project.orgId);
    if (project.scope === 'shared' && canCreateTaskIn(project)) return ProjectManager.membersOf(project).map(m => m.userId);
    return me() ? [me()] : [];
  }

  /* ── Tasks ── */
  /**
   * A task on a personal board belongs to the board's owner, whoever added it: a board that was
   * shared and made private again keeps the tasks its editors added.
   */
  function ownsPersonalTask(task, userId = me()) {
    if (!task || task.scope === 'org' || task.scope === 'shared' || !userId) return false;
    const project = projectOfTask(task);
    return (project ? project.ownerId : task.createdBy) === userId;
  }

  function canViewTask(task) {
    if (!task) return false;
    const u = me();
    if (task.scope === 'shared') return !!ProjectManager.roleOf(projectOfTask(task));
    if (task.scope !== 'org') return ownsPersonalTask(task);
    if (!roleIn(task.orgId)) return false;
    if (isOwner(task.orgId)) return true;
    if (task.createdBy === u || task.assignedBy === u || isAssignee(task)) return true;
    return (task.assigneeIds || []).some(a => OrgManager.isAncestor(task.orgId, u, a));
  }

  /** Change title / due date / priority / assignees. Owner, or whoever assigned it. */
  function canEditTask(task) {
    if (!task) return false;
    if (task.scope === 'shared') { const r = ProjectManager.roleOf(projectOfTask(task)); return r === 'owner' || r === 'editor'; }
    if (task.scope !== 'org') return ownsPersonalTask(task);
    return isOwner(task.orgId) || task.createdBy === me();
  }

  /** On a shared board: only who added the task, or the board's owner (firestore.rules says the same). Elsewhere: whoever may edit it. */
  function canDeleteTask(task) {
    if (!canEditTask(task)) return false;
    return task.scope !== 'shared' || task.createdBy === me() || ProjectManager.roleOf(projectOfTask(task)) === 'owner';
  }

  /** Approve a task or ask for a revision: owner, the assigner, or a manager above an assignee. */
  function canReview(task) {
    if (!task || task.scope !== 'org') return false;
    const u = me();
    if (isOwner(task.orgId)) return true;
    if (task.assignedBy === u && !isAssignee(task)) return true;
    return (task.assigneeIds || []).some(a => a !== u && OrgManager.isAncestor(task.orgId, u, a));
  }

  /** Switch off the approval a company task needs: the owner, or a reviewer who does not work on it (firestore.rules says the same). */
  function canLiftApproval(task) {
    return !!task && (!task.requiresApproval || isOwner(task.orgId) || (!isAssignee(task) && canReview(task)));
  }

  function canMoveTask(task, toStatus) {
    if (!task) return false;
    if (task.scope === 'shared') return canEditTask(task) || isAssignee(task);
    if (task.scope !== 'org') return ownsPersonalTask(task);
    if (!roleIn(task.orgId)) return false;
    if (canReview(task)) return true;
    if (!isAssignee(task) && task.createdBy !== me()) return false;
    if (task.status === 'done' && task.approvedBy) return false;       // approved work stays locked
    if (toStatus === 'done' && task.requiresApproval) return false;    // must go through review
    return true;
  }

  /** Assignee dropping an approval-required task on Done is turned into "send for review". */
  function movesIntoReviewInstead(task, toStatus) {
    return !!task && task.scope === 'org' && toStatus === 'done' && task.requiresApproval &&
      isAssignee(task) && !canReview(task) && task.status !== 'inreview';
  }

  function canSubmitForReview(task) {
    return !!task && task.scope === 'org' && isAssignee(task) && !['inreview', 'done'].includes(task.status);
  }

  function canRequestChange(task) {
    return !!task && task.scope === 'org' && isAssignee(task) && !canEditTask(task);
  }

  function canComment(task) { return canViewTask(task); }

  function canDelegate(task) {
    if (!task || !canViewTask(task) || task.parentTaskId || task.status === 'done') return false;
    if (task.scope === 'org') {
      return isLead(task.orgId) && (canEditTask(task) || isAssignee(task) || canReview(task)) && assignableUserIds(task.orgId).length > 0;
    }
    if (task.scope === 'shared') return canEditTask(task);
    return ownsPersonalTask(task);
  }

  /** Personal plans are private to their owner — no role can open someone else's. */
  function canViewPlan(plan) { return !!plan && plan.userId === me(); }

  return {
    roleIn, isOwner, isLead, isAssignee, canManageOrg, canSeeManagement, canViewWorkloadOf, visibleMemberIds,
    projectRole, canViewProject, canCreateProject, canDeleteProject, canManageProjectMembers, canCreateTaskIn,
    assignableUserIds, canAssignTo, assignableForProject, ownsPersonalTask, canViewTask, canEditTask, canDeleteTask, canReview, canLiftApproval, canMoveTask,
    movesIntoReviewInstead, canSubmitForReview, canRequestChange, canComment, canDelegate, canViewPlan
  };
})();
