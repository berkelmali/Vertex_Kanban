/* ═══════════════════════════════════════════
   TEAM VIEW — Members, Roles, Reporting lines, Invites, Org chart
   Vertex KANBAN System
   ═══════════════════════════════════════════ */

const TeamView = (() => {
  const esc = Utils.esc;
  const $ = id => document.getElementById(id);
  const me = () => AuthManager.getCurrentUser()?.userId;
  let bound = false;

  function openCount(orgId, userId) {
    return TaskManager.getAll().filter(t => t.orgId === orgId && t.status !== 'done' && (t.assigneeIds || []).includes(userId)).length;
  }

  function memberMetrics(orgId, userId) {
    const org = OrgManager.getOrg(orgId);
    const isOwner = org && org.ownerId === userId;
    const orgTasks = TaskManager.getAll().filter(t => t.orgId === orgId && t.scope === 'org');
    const mine = orgTasks.filter(t => (t.assigneeIds || []).includes(userId));
    const open = mine.filter(t => t.status !== 'done').length;
    const overdue = mine.filter(TaskManager.isOverdue).length;
    const awaitingReview = orgTasks.filter(t => {
      if (t.status !== 'inreview') return false;
      if (isOwner) return true;
      const ids = t.assigneeIds || [];
      if (t.assignedBy === userId && !ids.includes(userId)) return true;
      return ids.some(a => a !== userId && OrgManager.isAncestor(orgId, userId, a));
    }).length;
    return { open, awaitingReview, overdue };
  }

  function render() {
    const el = $('viewTeam');
    bind(el);
    const orgId = AuthManager.getActiveOrgId();
    const org = OrgManager.getOrg(orgId);
    if (!org) {
      el.innerHTML = `<div class="view-empty"><div class="view-empty-icon">🏢</div><h3>No company selected</h3><p>Create a company to invite people and build your hierarchy.</p>
        <div class="view-empty-actions"><button class="btn btn-primary" data-org-action="create">Create a company</button><button class="btn btn-ghost" data-org-action="join">Join with code</button></div></div>`;
      return;
    }
    if (!PermissionGuard.canSeeManagement(orgId)) {
      el.innerHTML = '<div class="ws-empty">Only owners and managers can open team management.</div>';
      return;
    }
    const isOwner = PermissionGuard.canManageOrg(orgId);
    const members = OrgManager.getMembers(orgId);
    const visible = isOwner ? members : members.filter(m => m.userId === me() || OrgManager.isAncestor(orgId, me(), m.userId));
    const leads = members.filter(m => m.role === 'owner' || m.role === 'manager');

    const inviteHtml = isOwner ? `
      <section class="table-card invite-card">
        <div class="card-head"><h3>Invite people</h3><span class="muted small">By Vertex ID (they accept in the app) or with a link that works for 7 days.</span></div>
        <div class="invite-form">
          <label class="grow"><span>Vertex ID</span>
            <div class="input-prefix"><span>@</span><input class="form-input" id="inviteHandle" placeholder="their.vertex.id" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="21"></div></label>
          <label><span>Role</span>
            <select class="filter-select" id="inviteRole"><option value="employee">Employee</option><option value="manager">Manager / Team lead</option></select></label>
          <label><span>Reports to</span>
            <select class="filter-select" id="inviteManager">${leads.map(m => `<option value="${esc(m.userId)}">${esc(OrgManager.userName(m.userId))} · ${esc(OrgManager.ROLE_LABELS[m.role])}</option>`).join('')}</select></label>
          <button class="btn btn-primary btn-sm" data-team-action="invite-handle">Send invitation</button>
          <button class="btn btn-ghost btn-sm" data-team-action="create-invite">🔗 Create link</button>
        </div>
        ${InviteManager.pendingForTarget({ orgId }).map(inv => `
          <div class="invite-item pending">
            ${Utils.avatar(inv.targetUserId, OrgManager.userName(inv.targetUserId))}
            <div class="invite-meta"><strong>${esc(OrgManager.userName(inv.targetUserId))}</strong> <span class="muted">@${esc(OrgManager.getUser(inv.targetUserId)?.handle || '')}</span><br><span class="muted small">Invited as ${esc(OrgManager.ROLE_LABELS[inv.role])} · waiting for reply</span></div>
            <button class="btn btn-ghost btn-sm" data-team-action="revoke-invite" data-id="${esc(inv.id)}">Cancel</button>
          </div>`).join('')}
        <div class="invite-list">${OrgManager.listInvites(orgId).map(inv => {
          const days = Math.max(0, Math.ceil((new Date(inv.expiresAt) - new Date()) / 86400000));
          return `
            <div class="invite-item">
              <code class="invite-code">${esc(inv.code)}</code>
              <div class="invite-meta"><strong>${esc(OrgManager.ROLE_LABELS[inv.role])}</strong> · reports to ${esc(OrgManager.userName(inv.managerId))}${inv.projectId && ProjectManager.getById(inv.projectId) ? ` · opens “${esc(ProjectManager.getById(inv.projectId).name)}”` : ''}<br><span class="muted small">Expires in ${days} day${days === 1 ? '' : 's'} · used ${inv.uses || 0}×</span></div>
              <button class="btn btn-ghost btn-sm" data-team-action="copy-invite" data-code="${esc(inv.code)}">Copy</button>
              <button class="btn btn-danger btn-sm" data-team-action="revoke-invite" data-id="${esc(inv.id)}">Revoke</button>
            </div>`;
        }).join('') || '<div class="muted small">No active links. Create one and send it to a teammate; opening it lets them sign up or sign in and join.</div>'}</div>
      </section>` : '';

    const rows = visible.map(m => {
      const name = OrgManager.userName(m.userId);
      const user = OrgManager.getUser(m.userId);
      const editable = isOwner && m.role !== 'owner';
      const managers = OrgManager.possibleManagers(orgId, m.userId);
      return `
        <tr data-member="${esc(m.userId)}">
          <td><div class="member-cell">${Utils.avatar(m.userId, name)}<div><div>${esc(name)}${m.userId === me() ? ' <span class="muted">(me)</span>' : ''}</div><small class="muted">@${esc(user?.handle || '')}${user?.email ? ' · ' + esc(user.email) : ''}</small></div></div></td>
          <td>${editable ? `<select class="filter-select" data-team-field="role">
              <option value="employee" ${m.role === 'employee' ? 'selected' : ''}>Employee</option>
              <option value="manager" ${m.role === 'manager' ? 'selected' : ''}>Manager</option></select>`
            : `<span class="role-badge role-${esc(m.role)}">${esc(OrgManager.ROLE_LABELS[m.role])}</span>`}</td>
          <td>${editable ? `<select class="filter-select" data-team-field="manager">${managers.map(x => `<option value="${esc(x.userId)}" ${x.userId === m.managerId ? 'selected' : ''}>${esc(OrgManager.userName(x.userId))}</option>`).join('')}</select>`
            : esc(m.managerId ? OrgManager.userName(m.managerId) : '—')}</td>
          <td>${isOwner ? `<input class="inline-input" data-team-field="department" value="${esc(m.department || '')}" placeholder="Department" maxlength="60">` : esc(m.department || '—')}</td>
          <td>${isOwner ? `<input class="inline-input" data-team-field="jobTitle" value="${esc(m.jobTitle || '')}" placeholder="Job title" maxlength="60">` : esc(m.jobTitle || '—')}</td>
          <td class="num">${openCount(orgId, m.userId)}</td>
          <td class="num">${editable ? `<button class="btn btn-danger btn-sm" data-team-action="remove" data-user="${esc(m.userId)}">Remove</button>` : ''}</td>
        </tr>`;
    }).join('');

    el.innerHTML = `
      <div class="ws">
        <div class="ws-head">
          <div>
            <h2>${esc(org.name)} ${isOwner ? '<button class="btn btn-ghost btn-sm" data-team-action="rename">Rename</button>' : ''}</h2>
            <p class="muted">${isOwner ? 'Set roles and reporting lines. Managers can assign and approve work for everyone below them.' : 'Your team. Only the owner can change roles and reporting lines.'}</p>
          </div>
          <div class="team-stats"><span><strong>${members.length}</strong> members</span><span><strong>${members.filter(m => m.role === 'manager').length}</strong> managers</span></div>
        </div>
        ${inviteHtml}
        <section class="table-card">
          <div class="card-head"><h3>${isOwner ? 'Members' : 'My team'}</h3></div>
          <div class="table-scroll"><table class="data-table">
            <thead><tr><th>Member</th><th>Role</th><th>Reports to</th><th>Department</th><th>Job title</th><th class="num">Open tasks</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>
        </section>
        <section class="table-card">
          <div class="card-head"><h3>Organization chart</h3></div>
          <div class="org-chart">${renderChart(orgId, members)}</div>
        </section>
      </div>`;
  }

  function renderChart(orgId, members) {
    const org = OrgManager.getOrg(orgId);
    const ids = new Set(members.map(m => m.userId));
    const childrenOf = id => members.filter(m => m.userId !== org.ownerId &&
      ((m.managerId && ids.has(m.managerId) ? m.managerId : org.ownerId) === id));
    const node = (m, depth) => {
      const kids = depth < 8 ? childrenOf(m.userId) : [];
      const canSee = PermissionGuard.canViewWorkloadOf(orgId, m.userId);
      const metrics = canSee ? memberMetrics(orgId, m.userId) : null;
      const nodeCls = [
        'org-node',
        `role-${esc(m.role)}`,
        m.userId === me() ? 'is-me' : '',
        canSee ? 'clickable' : '',
        metrics && metrics.awaitingReview > 0 ? 'has-review' : '',
        metrics && metrics.overdue > 0 ? 'has-overdue' : ''
      ].filter(Boolean).join(' ');
      return `<li>
        <div class="${nodeCls}"${canSee ? ` data-org-node-user="${esc(m.userId)}" title="View ${esc(OrgManager.userName(m.userId))}'s workload"` : ''}>
          ${Utils.avatar(m.userId, OrgManager.userName(m.userId))}
          <div><div class="org-node-name">${esc(OrgManager.userName(m.userId))}</div>
          <div class="org-node-sub">${esc(m.jobTitle || OrgManager.ROLE_LABELS[m.role])}${m.department ? ' · ' + esc(m.department) : ''}</div>
          ${metrics ? `<div class="org-node-metrics">
            <span class="org-node-load">${metrics.open} open</span>
            ${metrics.awaitingReview ? `<span class="org-node-review">· ${metrics.awaitingReview} to review</span>` : ''}
            ${metrics.overdue ? `<span class="org-node-overdue">· ${metrics.overdue} overdue</span>` : ''}
          </div>` : ''}</div>
        </div>
        ${kids.length ? `<ul>${kids.map(k => node(k, depth + 1)).join('')}</ul>` : ''}
      </li>`;
    };
    const root = members.find(m => m.userId === org.ownerId);
    return root ? `<ul class="org-tree">${node(root, 0)}</ul>` : '';
  }

  function bind(el) {
    if (bound) return;
    bound = true;
    el.addEventListener('click', async e => {
      const orgNode = e.target.closest('[data-org-node-user]');
      if (orgNode) { Router.go('dashboard', orgNode.dataset.orgNodeUser); return; }
      const orgBtn = e.target.closest('[data-org-action]');
      if (orgBtn) { App.orgAction(orgBtn.dataset.orgAction); return; }
      const btn = e.target.closest('[data-team-action]');
      if (!btn) return;
      const orgId = AuthManager.getActiveOrgId();
      const action = btn.dataset.teamAction;
      let r = { ok: true };
      if (action === 'invite-handle') {
        r = await InviteManager.inviteByHandle($('inviteHandle').value, { type: 'org', orgId, role: $('inviteRole').value, managerId: $('inviteManager').value });
        if (r.ok) {
          // Leave the field so the pending list below updates right away.
          $('inviteHandle').value = '';
          $('inviteHandle').blur();
          NotificationManager.showToast('invite', `Invitation sent to ${r.user.name} (@${r.user.handle})`);
        }
      }
      if (action === 'create-invite') {
        r = OrgManager.createInvite(orgId, { role: $('inviteRole').value, managerId: $('inviteManager').value });
        if (r.ok) copy(r.invite.code, 'Invite link created and copied');
      }
      if (action === 'copy-invite') copy(btn.dataset.code);
      if (action === 'revoke-invite') r = InviteManager.revoke(btn.dataset.id);
      if (action === 'rename') {
        const name = await ModalController.prompt({ title: 'Rename company', value: OrgManager.getOrg(orgId)?.name || '', okLabel: 'Save', required: true, multiline: false });
        if (name !== null) r = OrgManager.renameOrg(orgId, name);
      }
      if (action === 'remove') {
        const uid = btn.dataset.user;
        ModalController.showConfirm('Remove member', `Remove ${OrgManager.userName(uid)} from the company? Their open tasks move to their manager. Their private plans are not affected.`, () => {
          const res = OrgManager.removeMember(orgId, uid);
          if (!res.ok) NotificationManager.showToast('info', res.msg);
        }, 'Remove');
        return;
      }
      if (r && !r.ok) NotificationManager.showToast('info', r.msg);
    });
    el.addEventListener('keydown', e => {
      if (e.target.id === 'inviteHandle' && e.key === 'Enter') { e.preventDefault(); el.querySelector('[data-team-action="invite-handle"]').click(); }
      // Enter in a department / job title cell saves it (change fires on blur).
      if (e.target.matches('.inline-input') && e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
    });
    el.addEventListener('change', e => {
      const field = e.target.dataset.teamField;
      const row = e.target.closest('[data-member]');
      if (!field || !row) return;
      const orgId = AuthManager.getActiveOrgId();
      const uid = row.dataset.member;
      let r = { ok: true };
      if (field === 'role') r = OrgManager.setRole(orgId, uid, e.target.value);
      if (field === 'manager') r = OrgManager.setManager(orgId, uid, e.target.value);
      if (field === 'department' || field === 'jobTitle') r = OrgManager.updateProfile(orgId, uid, { [field]: e.target.value });
      if (!r.ok) { NotificationManager.showToast('info', r.msg); render(); }
    });
  }

  async function copy(code, message) {
    const link = Utils.inviteLink(code);
    const ok = await Utils.copyText(link);
    NotificationManager.showToast('info', ok ? (message || 'Invite link copied') : `Invite link: ${link}`);
  }

  return { render };
})();
