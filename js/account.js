/* ═══════════════════════════════════════════
   ACCOUNT VIEW — Profile, Vertex ID, Invitations, Workspaces, Password
   Vertex KANBAN System
   ═══════════════════════════════════════════ */

const AccountView = (() => {
  const $ = id => document.getElementById(id);
  const esc = Utils.esc;
  let bound = false;
  let pickedColor = undefined;

  function render() {
    const el = $('viewAccount');
    bind(el);
    const user = AuthManager.getProfile();
    if (!user) return;
    pickedColor = user.avatarColor || null;
    const invites = InviteManager.pendingFor(user.id);
    const companies = OrgManager.membershipsOf(user.id);
    const shared = ProjectManager.getShared(user.id);
    const color = Utils.colorFor(user.id);
    const cloud = Backend.isCloud();
    const email = cloud ? AuthManager.getCurrentUser().email : user.email;

    const inviteRows = invites.map(inv => {
      const d = InviteManager.describe(inv);
      return `
        <div class="invite-card-row">
          <div class="invite-card-icon">${d.kind === 'board' ? '🗂' : '🏢'}</div>
          <div class="invite-card-main">
            <div><strong>${esc(d.inviter)}</strong> invited you to the ${d.kind} <strong>${esc(d.name)}</strong></div>
            <small class="muted">as ${esc(d.role)} · ${Utils.timeAgo(inv.createdAt)}</small>
          </div>
          <button class="btn btn-ghost btn-sm" data-acc="decline" data-id="${esc(inv.id)}">Decline</button>
          <button class="btn btn-primary btn-sm" data-acc="accept" data-id="${esc(inv.id)}">Accept</button>
        </div>`;
    }).join('');

    const companyRows = companies.map(({ org, member }) => `
      <div class="ws-mini-row">
        <span class="org-mini" style="background:${Utils.colorFor(org.id)}">${esc(Utils.initials(org.name))}</span>
        <div class="ws-mini-main"><div>${esc(org.name)}</div><small class="muted">${esc(OrgManager.ROLE_LABELS[member.role])}${member.managerId ? ' · reports to ' + esc(OrgManager.userName(member.managerId)) : ''}</small></div>
        <button class="btn btn-ghost btn-sm" data-acc="open-org" data-id="${esc(org.id)}">Open</button>
        ${member.role !== 'owner' ? `<button class="btn btn-danger btn-sm" data-acc="leave-org" data-id="${esc(org.id)}">Leave</button>` : ''}
      </div>`).join('');

    const boardRows = shared.map(p => {
      const role = ProjectManager.roleOf(p, user.id);
      return `
        <div class="ws-mini-row">
          <span class="project-dot" style="background:${Utils.safeColor(p.color)}"></span>
          <div class="ws-mini-main"><div>${esc(p.name)}</div><small class="muted">${role === 'owner' ? 'Owner' : esc(ProjectManager.MEMBER_ROLES[role])} · ${ProjectManager.membersOf(p).length} people</small></div>
          <button class="btn btn-ghost btn-sm" data-acc="open-board" data-id="${esc(p.id)}">Open</button>
          ${role !== 'owner' ? `<button class="btn btn-danger btn-sm" data-acc="leave-board" data-id="${esc(p.id)}">Leave</button>` : ''}
        </div>`;
    }).join('');

    el.innerHTML = `
      <div class="ws account">
        <div class="ws-head">
          <div>
            <h2>My account</h2>
            <p class="muted">Your Vertex ID is your unique name in Vertex. Share it so people can invite you to their boards and companies.</p>
          </div>
        </div>
        <div class="account-grid">
          <section class="table-card account-card">
            <div class="profile-hero">
              <div class="avatar avatar-xl" id="accAvatar" style="background:${Utils.safeColor(color)}">${esc(Utils.initials(user.name))}</div>
              <div class="profile-hero-text">
                <div class="profile-name">${esc(user.name)}</div>
                <button class="vx-id" data-acc="copy-id" title="Copy your Vertex ID">@${esc(user.handle)} <span>⧉</span></button>
                <div class="muted small">Member since ${Utils.fmtDate(user.createdAt)}${user.isDemo ? ' · demo account' : ''}</div>
              </div>
            </div>
            <form id="profileForm" class="account-form" autocomplete="off">
              <div class="form-group"><label for="accName">Full name</label><input class="form-input" id="accName" data-focus-key="acc-name" value="${esc(user.name)}" maxlength="60"></div>
              <div class="form-group">
                <label for="accHandle">Vertex ID</label>
                <div class="input-prefix"><span>@</span><input class="form-input" id="accHandle" data-focus-key="acc-handle" value="${esc(user.handle)}" maxlength="21" autocapitalize="off" spellcheck="false"></div>
                <div class="field-status" id="accHandleStatus"></div>
              </div>
              <div class="form-group"><label for="accEmail">Email</label><input class="form-input" id="accEmail" data-focus-key="acc-email" type="email" value="${esc(email)}" ${cloud ? 'readonly' : ''}>${cloud ? '<div class="field-hint">Your sign-in email. Only you can see it.</div>' : ''}</div>
              <div class="form-group">
                <label>Avatar colour</label>
                <div class="color-picker" id="accColors">
                  <button type="button" class="color-dot auto${!user.avatarColor ? ' active' : ''}" data-color="" title="Automatic">A</button>
                  ${Utils.AVATAR_COLORS.map(c => `<button type="button" class="color-dot${user.avatarColor === c ? ' active' : ''}" data-color="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}
                </div>
              </div>
              <div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">Save profile</button></div>
            </form>
          </section>

          <div class="account-col">
            <section class="table-card account-card">
              <div class="card-head"><h3>Invitations</h3>${invites.length ? `<span class="nav-count alert">${invites.length}</span>` : ''}</div>
              <div class="invite-cards">${inviteRows || '<div class="muted small pad">No pending invitations. When someone invites your Vertex ID, it shows up here.</div>'}</div>
              <div class="code-join">
                <input class="form-input code-input" id="accCode" data-focus-key="acc-code" placeholder="Have a code? VX-… or PJ-…" maxlength="20" autocomplete="off">
                <button class="btn btn-ghost btn-sm" data-acc="join-code">Join</button>
              </div>
            </section>

            <section class="table-card account-card">
              <div class="card-head"><h3>Workspaces</h3></div>
              <div class="ws-mini-title">Companies</div>
              ${companyRows || '<div class="muted small pad">Not in a company yet.</div>'}
              <div class="ws-mini-title">Shared boards</div>
              ${boardRows || '<div class="muted small pad">No shared boards yet. Open a board and use Share.</div>'}
            </section>

            <section class="table-card account-card">
              <div class="card-head"><h3>Password</h3></div>
              <form id="passwordForm" class="account-form" autocomplete="off">
                <div class="form-group"><label for="accPwCurrent">Current password</label><input class="form-input" id="accPwCurrent" data-focus-key="acc-pw1" type="password" autocomplete="current-password"></div>
                <div class="form-group"><label for="accPwNew">New password</label><input class="form-input" id="accPwNew" data-focus-key="acc-pw2" type="password" autocomplete="new-password">
                  <div class="pw-meter" id="accPwMeter"><span></span></div><div class="field-hint" id="accPwHint">At least ${AuthManager.MIN_PASSWORD} characters.</div></div>
                <div class="form-group"><label for="accPwConfirm">Confirm new password</label><input class="form-input" id="accPwConfirm" data-focus-key="acc-pw3" type="password" autocomplete="new-password"></div>
                <div class="form-actions"><button class="btn btn-ghost btn-sm" type="submit">Change password</button></div>
              </form>
            </section>
          </div>
        </div>
      </div>`;
    Utils.paintAvatar($('accAvatar'), Utils.photoOf(user.id));
  }

  function showHandleStatus() {
    const input = $('accHandle');
    const status = $('accHandleStatus');
    const user = AuthManager.getProfile();
    if (!input || !status || !user) return;
    const v = AuthManager.normalizeHandle(input.value);
    if (v === user.handle) { status.textContent = 'This is your current Vertex ID'; status.className = 'field-status'; return; }
    const check = AuthManager.validateHandle(v, user.id);
    status.innerHTML = check.ok ? `✓ @${esc(check.handle)} is available`
      : `${esc(check.msg)}${check.suggestion ? ` — <button type="button" class="link-btn" data-use-handle="${esc(check.suggestion)}">use @${esc(check.suggestion)}</button>` : ''}`;
    status.className = `field-status ${check.ok ? 'ok' : 'bad'}`;
  }

  async function act(action, el) {
    let r = { ok: true };
    if (action === 'copy-id') {
      const handle = '@' + AuthManager.getProfile().handle;
      const ok = await Utils.copyText(handle);
      NotificationManager.showToast('info', ok ? `Copied ${handle}` : `Your Vertex ID: ${handle}`);
      return;
    }
    if (action === 'accept' || action === 'decline') {
      el.disabled = true;
      r = await InviteManager.respond(el.dataset.id, action === 'accept');
      el.disabled = false;
      if (r.ok && !r.declined) { App.goToInviteTarget(r); return; }
      if (r.ok) NotificationManager.showToast('info', 'Invitation declined');
    }
    if (action === 'join-code') {
      const code = $('accCode').value;
      r = await InviteManager.acceptCode(code);
      if (r.ok) { App.goToInviteTarget(r); return; }
    }
    if (action === 'open-org') { AuthManager.setActiveOrg(el.dataset.id); Router.go('assigned'); return; }
    if (action === 'open-board') { Router.go('board', el.dataset.id); return; }
    if (action === 'leave-org') { App.orgAction('leave', el.dataset.id); return; }
    if (action === 'leave-board') {
      const project = ProjectManager.getById(el.dataset.id);
      ModalController.showConfirm('Leave board', `Leave "${project?.name}"?`, () => {
        const res = ProjectManager.leave(el.dataset.id);
        if (!res.ok) NotificationManager.showToast('info', res.msg);
      }, 'Leave');
      return;
    }
    if (r && !r.ok) NotificationManager.showToast('info', r.msg);
  }

  function bind(el) {
    if (bound) return;
    bound = true;
    el.addEventListener('click', e => {
      const use = e.target.closest('[data-use-handle]');
      if (use) { $('accHandle').value = use.dataset.useHandle; showHandleStatus(); return; }
      const dot = e.target.closest('#accColors .color-dot');
      if (dot) {
        el.querySelectorAll('#accColors .color-dot').forEach(d => d.classList.toggle('active', d === dot));
        pickedColor = dot.dataset.color || null;
        const user = AuthManager.getProfile();
        $('accAvatar').style.background = pickedColor || Utils.colorFor(user.id);
        return;
      }
      const btn = e.target.closest('[data-acc]');
      if (btn) { e.preventDefault(); act(btn.dataset.acc, btn); }
    });
    el.addEventListener('input', e => {
      if (e.target.id === 'accHandle') showHandleStatus();
      if (e.target.id === 'accPwNew') App.renderStrength(e.target.value, $('accPwMeter'), $('accPwHint'));
      if (e.target.id === 'accCode') e.target.value = e.target.value.toUpperCase();
    });
    el.addEventListener('keydown', e => {
      if (e.target.id === 'accCode' && e.key === 'Enter') { e.preventDefault(); act('join-code'); }
    });
    el.addEventListener('submit', async e => {
      e.preventDefault();
      if (e.target.id === 'profileForm') {
        const r = await AuthManager.updateProfile({ name: $('accName').value, handle: $('accHandle').value, email: $('accEmail').value, avatarColor: pickedColor || null });
        if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
        document.activeElement?.blur();
        NotificationManager.showToast('info', `Profile saved · @${r.user.handle}`);
        App.renderView();
      }
      if (e.target.id === 'passwordForm') {
        const next = $('accPwNew').value;
        if (next !== $('accPwConfirm').value) { NotificationManager.showToast('info', 'The new passwords do not match'); return; }
        const r = await AuthManager.changePassword($('accPwCurrent').value, next);
        if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
        e.target.reset();
        App.renderStrength('', $('accPwMeter'), $('accPwHint'));
        NotificationManager.showToast('info', 'Password changed');
      }
    });
  }

  return { render };
})();
