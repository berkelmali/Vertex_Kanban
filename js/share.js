/* ═══════════════════════════════════════════
   SHARE DIALOG — Invite people to a board by Vertex ID or link
   Vertex KANBAN System

   Personal / shared boards: the owner invites people as Editor or
   Viewer, by Vertex ID (they accept in the app) or with a link.
   Company projects: anyone can copy the project link for
   colleagues; the company owner can invite new people into the
   company straight onto this project.
   ═══════════════════════════════════════════ */

const ShareDialog = (() => {
  const $ = id => document.getElementById(id);
  const esc = Utils.esc;
  const me = () => AuthManager.getCurrentUser()?.userId;
  let projectId = null;
  let bound = false;

  function open(pid) {
    const project = ProjectManager.getById(pid);
    if (!project || !PermissionGuard.canViewProject(project)) return;
    projectId = pid;
    bind();
    render();
    $('shareModal').classList.add('active');
    setTimeout(() => $('shareHandle')?.focus(), 200);
  }

  function close() {
    $('shareModal').classList.remove('active');
    projectId = null;
  }

  function isOpen() { return $('shareModal').classList.contains('active'); }

  /** Re-render after store changes, unless the user is typing in the dialog. */
  function refresh() {
    if (!isOpen()) return;
    const project = ProjectManager.getById(projectId);
    if (!project || !PermissionGuard.canViewProject(project)) { close(); return; }
    const a = document.activeElement;
    if (a && $('shareModal').contains(a) && a.matches('input, select')) return;
    render();
  }

  function daysLeft(inv) { return Math.max(0, Math.ceil((new Date(inv.expiresAt) - new Date()) / 86400000)); }

  function personRow(userId, right, note = '') {
    const user = OrgManager.getUser(userId);
    return `
      <div class="person-row">
        ${Utils.avatar(userId, user?.name || '?')}
        <div class="person-row-main">
          <div>${esc(user?.name || 'Former member')}${userId === me() ? ' <span class="muted">(you)</span>' : ''}</div>
          <small class="muted">${user?.handle ? '@' + esc(user.handle) : ''}${note ? ' · ' + esc(note) : ''}</small>
        </div>
        <div class="person-row-actions">${right}</div>
      </div>`;
  }

  function linkRow(inv, roleText) {
    const url = Utils.inviteLink(inv.code);
    return `
      <div class="link-item">
        <div class="link-item-main">
          <code class="link-url" title="${esc(url)}">${esc(url)}</code>
          <small class="muted">${esc(roleText)} · used ${inv.uses || 0}× · ${daysLeft(inv)} days left · code ${esc(inv.code)}</small>
        </div>
        <button class="btn btn-ghost btn-sm" data-share="copy" data-code="${esc(inv.code)}">Copy</button>
        <button class="btn btn-danger btn-sm" data-share="revoke" data-id="${esc(inv.id)}">Revoke</button>
      </div>`;
  }

  function handleInput(placeholder = 'their.vertex.id') {
    return `<div class="input-prefix"><span>@</span><input class="form-input" id="shareHandle" placeholder="${placeholder}" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="21"></div>`;
  }

  function render() {
    const project = ProjectManager.getById(projectId);
    if (!project) return;
    if (project.scope === 'org') renderOrg(project);
    else renderBoard(project);
  }

  /* ── Personal / shared board ── */
  function renderBoard(project) {
    const owner = ProjectManager.roleOf(project) === 'owner';
    const members = ProjectManager.membersOf(project);
    const pending = InviteManager.pendingForTarget({ projectId: project.id });
    const links = owner ? InviteManager.listLinks({ projectId: project.id }) : [];
    const roleSelect = (id, value) => `<select class="filter-select" ${id}>${Object.entries(ProjectManager.MEMBER_ROLES)
      .map(([k, v]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${v}</option>`).join('')}</select>`;

    $('shareTitle').textContent = `Share “${project.name}”`;
    $('shareSub').innerHTML = project.scope === 'personal'
      ? '<span class="scope-badge personal">🔒 Private board</span> Invite someone to start sharing it'
      : `<span class="scope-badge shared">Shared</span> ${members.length} ${members.length === 1 ? 'person has' : 'people have'} access`;

    const people = [
      ...members.map(m => personRow(m.userId,
        m.role === 'owner' ? '<span class="role-badge role-owner">Owner</span>'
          : owner ? `${roleSelect(`data-member-role="${esc(m.userId)}"`, m.role)}<button class="icon-btn" data-share="remove" data-user="${esc(m.userId)}" title="Remove">×</button>`
            : `<span class="role-badge role-${esc(m.role)}">${esc(ProjectManager.MEMBER_ROLES[m.role])}</span>`)),
      ...pending.map(inv => personRow(inv.targetUserId,
        owner ? `<button class="btn btn-ghost btn-sm" data-share="cancel" data-id="${esc(inv.id)}">Cancel</button>` : '',
        `invited as ${ProjectManager.MEMBER_ROLES[inv.role]} · waiting for reply`))
    ].join('');

    $('shareBody').innerHTML = `
      ${project.scope === 'personal' && owner ? `<div class="share-note">Inviting people turns this into a <strong>shared board</strong>. Editors can add, edit and move tasks; viewers can read, comment and move tasks assigned to them. Your Today and Week plans always stay private.</div>` : ''}
      ${owner ? `
      <section class="share-section">
        <div class="share-label">Invite by Vertex ID</div>
        <div class="share-row">
          ${handleInput()}
          ${roleSelect('id="shareRole"', 'editor')}
          <button class="btn btn-primary btn-sm" data-share="invite">Invite</button>
        </div>
        <div class="field-status" id="shareHandleStatus"></div>
      </section>
      <section class="share-section">
        <div class="share-label">Invite link <span class="muted small">anyone with the link can join for 7 days</span></div>
        <div class="share-row">
          ${roleSelect('id="shareLinkRole"', 'editor')}
          <button class="btn btn-ghost btn-sm" data-share="link">🔗 Create & copy link</button>
        </div>
        <div class="link-list">${links.map(l => linkRow(l, `Joins as ${ProjectManager.MEMBER_ROLES[l.role]}`)).join('')}</div>
      </section>` : ''}
      <section class="share-section">
        <div class="share-label">People with access</div>
        <div class="people-list">${people}</div>
      </section>
      <div class="share-footer">
        ${owner && project.scope === 'shared' && members.length === 1 && !pending.length ? '<button class="btn btn-ghost btn-sm push-left" data-share="private">🔒 Make private again</button>' : ''}
        ${!owner ? '<button class="btn btn-danger btn-sm push-left" data-share="leave">Leave board</button>' : ''}
        <button class="btn btn-primary btn-sm" data-share="done">Done</button>
      </div>`;
  }

  /* ── Company project ── */
  function renderOrg(project) {
    const org = OrgManager.getOrg(project.orgId);
    const owner = PermissionGuard.canManageOrg(project.orgId);
    const url = `${location.href.split(/[?#]/)[0]}${Router.href('board', project.id)}`;
    const leads = OrgManager.getMembers(org.id).filter(m => m.role === 'owner' || m.role === 'manager');
    const leadOptions = leads.map(m => `<option value="${esc(m.userId)}">${esc(OrgManager.userName(m.userId))}</option>`).join('');
    const roleOptions = '<option value="employee">Employee</option><option value="manager">Manager</option>';
    const links = owner ? InviteManager.listLinks({ orgId: org.id }).filter(l => l.projectId === project.id) : [];
    const pending = owner ? InviteManager.pendingForTarget({ orgId: org.id }) : [];

    $('shareTitle').textContent = `Invite to “${project.name}”`;
    $('shareSub').innerHTML = `<span class="scope-badge org">Company · ${esc(org.name)}</span>`;
    $('shareBody').innerHTML = `
      <section class="share-section">
        <div class="share-label">Link for colleagues</div>
        <div class="share-row"><code class="link-url grow" title="${esc(url)}">${esc(url)}</code><button class="btn btn-ghost btn-sm" data-share="copy-url">Copy</button></div>
        <div class="muted small">Everyone in ${esc(org.name)} can open it; each person sees the tasks their role allows.</div>
      </section>
      ${owner ? `
      <section class="share-section">
        <div class="share-label">Invite someone new by Vertex ID <span class="muted small">they join ${esc(org.name)} and land on this project</span></div>
        <div class="share-row">
          ${handleInput()}
          <select class="filter-select" id="shareRole">${roleOptions}</select>
          <select class="filter-select" id="shareManager" title="Reports to">${leadOptions}</select>
          <button class="btn btn-primary btn-sm" data-share="invite">Invite</button>
        </div>
        <div class="field-status" id="shareHandleStatus"></div>
      </section>
      <section class="share-section">
        <div class="share-label">Company invite link for this project</div>
        <div class="share-row">
          <select class="filter-select" id="shareLinkRole">${roleOptions}</select>
          <select class="filter-select" id="shareLinkManager" title="Reports to">${leadOptions}</select>
          <button class="btn btn-ghost btn-sm" data-share="link">🔗 Create & copy link</button>
        </div>
        <div class="link-list">${links.map(l => linkRow(l, `Joins as ${OrgManager.ROLE_LABELS[l.role]} · reports to ${OrgManager.userName(l.managerId)}`)).join('')}</div>
      </section>
      ${pending.length ? `<section class="share-section"><div class="share-label">Waiting for a reply</div><div class="people-list">${pending.map(inv => personRow(inv.targetUserId,
        `<button class="btn btn-ghost btn-sm" data-share="cancel" data-id="${esc(inv.id)}">Cancel</button>`,
        `invited as ${OrgManager.ROLE_LABELS[inv.role]}`)).join('')}</div></section>` : ''}`
      : `<div class="share-note">Only the owner of ${esc(org.name)} can invite new people into the company.</div>`}
      <div class="share-footer"><button class="btn btn-primary btn-sm" data-share="done">Done</button></div>`;
  }

  /* ── Events ── */
  let lookupSeq = 0; // only the answer for what is typed now counts
  async function lookup() {
    const seq = ++lookupSeq;
    const v = AuthManager.normalizeHandle($('shareHandle')?.value);
    const clear = $('shareHandleStatus');
    if (clear) { clear.textContent = ''; clear.className = 'field-status'; }
    if (!v) return;
    let user;
    try {
      if (Backend.isCloud()) await new Promise(r => setTimeout(r, 300)); // one question to the server, not one per letter
      if (seq !== lookupSeq) return;
      user = await AuthManager.lookupHandle(v);
    } catch { return; } // inviting says what is wrong
    const status = $('shareHandleStatus');
    if (seq !== lookupSeq || !status || !ProjectManager.getById(projectId)) return;
    const project = ProjectManager.getById(projectId);
    let msg = '';
    let ok = false;
    if (!user) msg = `No one has the Vertex ID @${v}`;
    else if (user.id === me()) msg = 'That is your own Vertex ID';
    else if (project.scope === 'org' ? OrgManager.getMember(project.orgId, user.id) : ProjectManager.roleOf(project, user.id)) msg = `${user.name} already has access`;
    else { msg = `✓ ${user.name}`; ok = true; }
    status.textContent = msg;
    status.className = `field-status ${ok ? 'ok' : 'bad'}`;
  }

  async function copyLink(text, message) {
    const ok = await Utils.copyText(text);
    NotificationManager.showToast('info', ok ? message : `Copy this link: ${text}`);
  }

  async function run(action, el) {
    const project = ProjectManager.getById(projectId);
    if (!project) return;
    const isOrg = project.scope === 'org';
    let r = { ok: true };

    if (action === 'done') { close(); return; }
    if (action === 'invite') {
      const handle = $('shareHandle').value;
      r = isOrg
        ? await InviteManager.inviteByHandle(handle, { type: 'org', orgId: project.orgId, role: $('shareRole').value, managerId: $('shareManager').value, projectId: project.id })
        : await InviteManager.inviteByHandle(handle, { type: 'project', projectId: project.id, role: $('shareRole').value });
      if (r.ok) NotificationManager.showToast('invite', `Invitation sent to ${r.user.name} (@${r.user.handle})`);
    }
    if (action === 'link') {
      r = isOrg
        ? OrgManager.createInvite(project.orgId, { role: $('shareLinkRole').value, managerId: $('shareLinkManager').value, projectId: project.id })
        : InviteManager.createProjectLink(project.id, $('shareLinkRole').value);
      if (r.ok) await copyLink(Utils.inviteLink(r.invite.code), 'Invite link created and copied');
    }
    if (action === 'copy') await copyLink(Utils.inviteLink(el.dataset.code), 'Invite link copied');
    if (action === 'copy-url') await copyLink(`${location.href.split(/[?#]/)[0]}${Router.href('board', project.id)}`, 'Project link copied');
    if (action === 'revoke' || action === 'cancel') r = InviteManager.revoke(el.dataset.id);
    if (action === 'private') r = ProjectManager.makePrivate(project.id);
    if (action === 'remove') {
      const uid = el.dataset.user;
      ModalController.showConfirm('Remove from board', `Remove ${OrgManager.userName(uid)} from "${project.name}"? Open tasks only they were assigned to go back to you.`, () => {
        const res = ProjectManager.removeMember(project.id, uid);
        if (!res.ok) NotificationManager.showToast('info', res.msg);
        render();
      }, 'Remove');
      return;
    }
    if (action === 'leave') {
      ModalController.showConfirm('Leave board', `Leave "${project.name}"? You will lose access until someone invites you again.`, () => {
        const res = ProjectManager.leave(project.id);
        if (!res.ok) { NotificationManager.showToast('info', res.msg); return; }
        close();
        Router.go('today');
      }, 'Leave');
      return;
    }
    if (r && !r.ok) { NotificationManager.showToast('info', r.msg); return; }
    render();
  }

  function bind() {
    if (bound) return;
    bound = true;
    $('shareClose').addEventListener('click', close);
    $('shareModal').addEventListener('click', e => { if (e.target.id === 'shareModal') close(); });
    $('shareBody').addEventListener('click', e => {
      const btn = e.target.closest('[data-share]');
      if (btn) run(btn.dataset.share, btn);
    });
    $('shareBody').addEventListener('input', e => { if (e.target.id === 'shareHandle') lookup(); });
    $('shareBody').addEventListener('keydown', e => {
      if (e.target.id === 'shareHandle' && e.key === 'Enter') { e.preventDefault(); run('invite'); }
    });
    $('shareBody').addEventListener('change', e => {
      const uid = e.target.dataset.memberRole;
      if (!uid) return;
      const r = ProjectManager.setMemberRole(projectId, uid, e.target.value);
      if (!r.ok) NotificationManager.showToast('info', r.msg);
      e.target.blur();
      render();
    });
  }

  return { open, close, isOpen, refresh };
})();
