/* ═══════════════════════════════════════════
   ACCOUNT VIEW — Profile, Vertex ID, Invitations, Workspaces, Backup, Password
   Vertex KANBAN System
   ═══════════════════════════════════════════ */

const AccountView = (() => {
  const $ = id => document.getElementById(id);
  const esc = Utils.esc;
  let bound = false;
  let pickedColor = undefined;
  // A photo chosen or removed but not saved yet: undefined = no change, a data: URL = new photo, null = remove.
  // It survives live re-renders, so a change from someone else does not throw the preview away.
  let pendingPhoto = undefined;
  let pendingFor = null;
  let backupBoard = ''; // the board picked under Backup, kept across live re-renders

  function render() {
    const el = $('viewAccount');
    bind(el);
    const user = AuthManager.getProfile();
    if (!user) return;
    pickedColor = user.avatarColor || null;
    if (pendingFor !== user.id) { pendingFor = user.id; pendingPhoto = undefined; }
    const invites = InviteManager.pendingFor(user.id);
    const companies = OrgManager.membershipsOf(user.id);
    const quiet = QuietHours.get();
    const focusing = !!quiet.focusUntil && Date.parse(quiet.focusUntil) > Date.now();
    const quietNow = QuietHours.isQuiet();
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

    const boards = Backup.boards();
    if (!boards.some(p => p.id === backupBoard)) backupBoard = boards[0]?.id || '';
    const boardOptions = boards.map(p => {
      const company = Backup.companyOf(p);
      return `<option value="${esc(p.id)}"${p.id === backupBoard ? ' selected' : ''}>${esc(p.name)}${company ? ` · ${esc(company)}` : ''}</option>`;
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
                <label for="accPhotoFile">Profile photo</label>
                <div class="photo-actions">
                  <button type="button" class="btn btn-ghost btn-sm" data-acc="photo-pick" id="accPhotoPick">Upload photo</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-acc="photo-remove" id="accPhotoRemove">Remove photo</button>
                  <input type="file" id="accPhotoFile" accept="image/jpeg,image/png,image/webp" hidden>
                </div>
                <div class="field-hint"><span id="accPhotoHint"></span> <button type="button" class="link-btn" data-acc="photo-cancel" id="accPhotoCancel" hidden>Cancel</button></div>
              </div>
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
              <div class="card-head"><h3>Quiet hours</h3><span class="muted small">${quietNow ? '🔕 Quiet now' : 'Notifications on'}</span></div>
              <p class="muted small pad">Outside your working hours, or while you focus, other people's notifications are kept in your panel but not shown as pop-ups or sent to Windows. Your own confirmations still show. When quiet ends you get one summary.</p>
              <form id="quietForm" class="account-form" autocomplete="off">
                <div class="form-group"><label for="accQuietStart">Working hours</label>
                  <div class="quiet-range"><input class="form-input" id="accQuietStart" type="time" value="${esc(quiet.workStart)}"><span class="muted small">to</span><input class="form-input" id="accQuietEnd" type="time" value="${esc(quiet.workEnd)}"></div>
                  <div class="field-hint">Time zone: ${esc(quiet.timeZone || 'this device')}. Only you can see these settings.</div></div>
                <label class="check-row"><input type="checkbox" id="accQuietOn" ${quiet.quietOutsideHours ? 'checked' : ''}> Stay quiet outside these hours</label>
                <div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">Save quiet hours</button></div>
              </form>
              <div class="form-actions">
                ${focusing ? '<button class="btn btn-ghost btn-sm" data-acc="focus-end">End focus</button>' : '<button class="btn btn-ghost btn-sm" data-acc="focus-hour">🔕 Focus for 1 hour</button>'}
              </div>
            </section>

            <section class="table-card account-card">
              <div class="card-head"><h3>Appearance</h3><span class="muted small">On this device</span></div>
              <div class="segmented" role="group" aria-label="Theme">
                ${Theme.MODES.map(m => `<button type="button" class="seg-btn${Theme.get() === m ? ' active' : ''}" aria-pressed="${Theme.get() === m}" data-acc="theme" data-id="${m}">${{ system: 'Same as system', light: 'Light', dark: 'Dark' }[m]}</button>`).join('')}
              </div>
            </section>

            <section class="table-card account-card">
              <div class="card-head"><h3>Backup</h3><span class="muted small">Saved to your downloads</span></div>
              <p class="muted small pad">Saves every board you are on, with the tasks and comments you can see, and your day plans. Passwords and photos are not included. The file is a copy to keep: Vertex cannot load it back yet.</p>
              <div class="form-actions"><button class="btn btn-primary btn-sm" data-acc="backup-all">Save everything (JSON)</button></div>
              <div class="account-form">
                <div class="form-group"><label for="accBackupBoard">One board, for Excel</label>
                  <div class="backup-board">
                    <select class="form-input" id="accBackupBoard" data-focus-key="acc-backup" ${boards.length ? '' : 'disabled'}>${boardOptions || '<option value="">No boards yet</option>'}</select>
                    <button class="btn btn-ghost btn-sm" data-acc="backup-board" ${boards.length ? '' : 'disabled'}>Save table (CSV)</button>
                  </div></div>
              </div>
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
    showPhoto();
  }

  /** The big avatar previews the photo waiting to be saved, else the saved one. */
  function showPhoto() {
    const user = AuthManager.getProfile();
    if (!user || !$('accAvatar')) return;
    const shown = pendingPhoto === undefined ? Utils.photoOf(user.id) : pendingPhoto;
    Utils.paintAvatar($('accAvatar'), shown);
    $('accPhotoPick').textContent = shown ? 'Change photo' : 'Upload photo';
    $('accPhotoRemove').hidden = !shown;
    $('accPhotoCancel').hidden = pendingPhoto === undefined;
    $('accPhotoHint').textContent = pendingPhoto === undefined
      ? 'JPEG, PNG or WebP, up to 10 MB. It is cropped to a square and resized to 256 × 256.'
      : pendingPhoto ? 'New photo, not saved yet.' : 'Your photo will be removed when you save.';
  }

  async function pickPhoto(input) {
    const file = input.files && input.files[0];
    input.value = ''; // choosing the same file again still counts as a change
    if (!file) return;
    const r = await ProfilePhoto.prepare(file);
    if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
    pendingPhoto = r.photo;
    showPhoto();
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
    // Opening the file picker must happen within the click itself.
    if (action === 'photo-pick') { $('accPhotoFile').click(); return; }
    if (action === 'photo-remove') { pendingPhoto = Utils.photoOf(AuthManager.getProfile().id) ? null : undefined; showPhoto(); return; }
    if (action === 'photo-cancel') { pendingPhoto = undefined; showPhoto(); return; }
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
    if (action === 'theme') { Theme.set(el.dataset.id); App.renderView(); return; }
    if (action === 'backup-all' || action === 'backup-board') {
      r = action === 'backup-all' ? Backup.saveEverything() : Backup.saveBoard(backupBoard);
      NotificationManager.showToast('info', r.msg);
      return;
    }
    if (action === 'focus-hour') r = QuietHours.startFocus(60);
    if (action === 'focus-end') r = QuietHours.endFocus();
    if (action === 'focus-hour' || action === 'focus-end') { if (r.ok) App.renderView(); }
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
    el.addEventListener('change', e => {
      if (e.target.id === 'accPhotoFile') pickPhoto(e.target);
      if (e.target.id === 'accBackupBoard') backupBoard = e.target.value;
    });
    el.addEventListener('keydown', e => {
      if (e.target.id === 'accCode' && e.key === 'Enter') { e.preventDefault(); act('join-code'); }
    });
    el.addEventListener('submit', async e => {
      e.preventDefault();
      if (e.target.id === 'profileForm') {
        const changes = { name: $('accName').value, handle: $('accHandle').value, email: $('accEmail').value, avatarColor: pickedColor || null };
        if (pendingPhoto !== undefined) changes.avatarPhoto = pendingPhoto;
        const r = await AuthManager.updateProfile(changes);
        if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
        pendingPhoto = undefined;
        document.activeElement?.blur();
        NotificationManager.showToast('info', `Profile saved · @${r.user.handle}`);
        App.renderView();
      }
      if (e.target.id === 'quietForm') {
        const r = QuietHours.save({ workStart: $('accQuietStart').value, workEnd: $('accQuietEnd').value, quietOutsideHours: $('accQuietOn').checked });
        if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
        NotificationManager.showToast('info', 'Quiet hours saved');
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
