/**
 * Everything a person can do in Vertex, and where the tour shows it.
 *
 * USES      every function: what you use for it in the app, and
 *             step   where the tour really does it, with the pointer ("chapter/step")
 *             later  the chapter that will show it (still in the older form, which does not show all of it)
 *             told   why it can only be told or drawn
 * controls  the list of controls, read from the app's own code. A new button that is in no function
 *           fails UC-T7, so the tour cannot fall behind the app unnoticed.
 *
 * A control is named like a selector: "#id", or an attribute with its value. Besides: "key X" for the
 * shortcuts window, "find X" for a command of the search (Ctrl+K).
 */
import { readFileSync, readdirSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url);

/* Attributes that say which task, day or person a control belongs to, not what it does. */
const ABOUT = /^data-(focus-key|id|index|user|hour|code|param|from|task-id|project-id|card-action|detail-action|menu|share|acc|tab|count|load-member|color|assigned-filter)$/;
/* The tour itself, and fields nobody sees. */
const NOT_SHOWN = ['#taskId', '#tourBtn', '#authTourBtn', 'key H', 'find Watch the tour'];

export function controls() {
  const html = readFileSync(new URL('index.html', ROOT), 'utf8');
  const js = Object.fromEntries(readdirSync(new URL('js/', ROOT)).filter(f => f.endsWith('.js') && !/^(tour|sandbox)/.test(f)).map(f => [f, readFileSync(new URL(`js/${f}`, ROOT), 'utf8')]));
  const found = new Set();
  for (const text of [html, ...Object.values(js)]) {
    for (const [, , tag] of text.matchAll(/<(button|input|select|textarea|a)\b([^>]*)>/g)) {
      const id = tag.match(/\bid="([^"$]+)"/)?.[1];
      if (id) found.add(`#${id}`);
      for (const [, name, value] of tag.matchAll(/\b(data-[\w-]+)(?:="([^"]*)")?/g)) {
        const fixed = value && !value.includes('$');
        if (fixed && !/^data-(focus-key|color|id)$/.test(name)) found.add(`[${name}="${value}"]`);
        else if (!ABOUT.test(name)) found.add(`[${name}]`);
      }
      const choice = tag.match(/type="radio".*?value="([^"]+)"/)?.[1];
      if (choice) found.add(`[value="${choice}"]`);
    }
  }
  // Buttons whose names are made in code.
  for (const [, id] of js['modal.js'].matchAll(/\badd\('(\w+)', '/g)) found.add(`[data-detail-action="${id}"]`);
  for (const [, id] of js['board.js'].matchAll(/return \{ action: '(\w+)'/g)) found.add(`[data-card-action="${id}"]`);
  for (const [, key] of js['workspace.js'].matchAll(/\btab\('(\w+)'/g)) found.add(`[data-assigned-filter="${key}"]`);
  // What is done with no button of its own.
  found.add('drag').add('right-click').add('.quick-add-input').add('.task-card-title');
  found.add('[data-load]').add('[data-member-role]').add('.toast-action').add('[data-color]').add('.assignee-chip button');
  const keys = html.split('class="key-list"')[1].split('</dl>')[0];
  for (const [, dt] of keys.matchAll(/<dt>(.*?)<\/dt>/g)) found.add(`key ${[...dt.matchAll(/<kbd>(.*?)<\/kbd>/g)].map(m => m[1]).join(' ')}`);
  for (const [, label] of js['palette.js'].matchAll(/\badd\('[^']+', (?:[^,?]*\? )?['`]([^'`$]+)/g)) found.add(`find ${label.trim()}`);
  return [...found].filter(c => !NOT_SHOWN.includes(c)).sort();
}

const f = (name, where, ...uses) => ({ name, uses, ...where });
const step = s => ({ step: s });
const later = s => ({ later: s });
const told = s => ({ told: s });

export const USES = [
  /* ── Your board ── */
  f('Open a board', step('board/1'), '[data-nav="board"]'),
  f('Quick add, with a day and a priority understood', step('board/3'), '.quick-add-input'),
  f('Add a task with the form: title and description', step('board/4'), '[data-add-status]', '#taskTitle', '#taskDesc'),
  f('Priority and status', step('board/5'), '#taskPriority', '#taskStatus'),
  f('Due date and reminder', step('board/6'), '#taskDue', '#taskReminder'),
  f('A task that repeats', step('board/7'), '#taskRepeat', '#taskModalSave'),
  f('Start from the card', step('board/8'), '[data-card-action="start"]', '[data-detail-action="start"]'),
  f('Drag a card to another column', step('board/9'), 'drag'),
  f('Open a card', step('board/10'), '.task-card-title', '[data-card-action="open"]', '[data-menu="view"]'),
  f('Comment, with links', step('board/11'), '#commentInput', '#commentPost'),
  f('Edit a task', step('board/12'), '[data-detail-action="edit"]'),
  f('Complete a task, and the next one opens', step('board/13'), '[data-card-action="complete"]', '[data-detail-action="complete"]'),
  f('Delete a task, and undo', step('board/14'), '[data-card-action="menu"]', '[data-menu="delete"]', '[data-detail-action="delete"]', '#confirmOk', '.toast-action'),

  /* ── Bigger jobs and more boards ── */
  f('Split a task from its card', step('cards/1'), '[data-card-action="delegate"]', '[data-menu="delegate"]'),
  f('Add a piece from the details', step('cards/2'), '#detailDelegateBtn'),
  f('Go to a piece and back to the whole', step('cards/4'), '[data-open-chain-task]', '#detailClose', '[data-detail-action="close"]'),
  f('Asked before the whole is finished with pieces open', step('cards/5'), '#confirmCancel'),
  f('Duplicate a card', step('cards/6'), '[data-menu="duplicate"]'),
  f('Plan a card for today, and take it out', step('cards/7'), '[data-card-action="plan"]', '[data-card-action="unplan"]', '[data-menu="plan"]', '[data-menu="unplan"]', '[data-detail-action="plan"]', '[data-detail-action="unplan"]'),
  f('Close a form without losing what you typed', step('cards/8'), '[data-card-action="edit"]', '[data-menu="edit"]', '#taskModalClose', '#taskModalCancel', 'key Esc'),
  f('Make a board of your own', step('cards/9'), '[data-new-project="personal"]', '#projectName', '#projectDesc', '[data-color]', '#projectModalSave', '#projectModalCancel', '#projectModalClose', 'find New personal board'),
  f('Delete a board', step('cards/10'), 'right-click'),

  /* ── Your day ── */
  f('Pages of your own space', later('day'), '[data-nav]'),
  f('The three that matter most', later('day'), '[data-focus-input]', '[data-plan-action="clear-focus"]', '[data-plan-action="toggle-focus"]'),
  f('Time blocks', later('day'), '[data-plan-action="add-block"]', '[data-plan-action="toggle-block"]', '[data-plan-action="remove-block"]', '[data-plan-action="quick-plan"]', '[data-plan-action="unplan"]', '[data-plan-action="open-task"]'),
  f('Checklist and notes of the day', later('day'), '[data-plan-todo-input]', '[data-plan-action="toggle-todo"]', '[data-plan-action="remove-todo"]', '[data-plan-notes]'),
  f('Another day', later('day'), '[data-plan-nav]', 'key , .'),
  f('The week', later('day'), '[data-week-nav]', '[data-week-open]'),
  f('Close the day, with a handover note', later('day'), '[data-plan-action="close-day"]', '#handoverOk', '#handoverCancel'),

  /* ── Share and join ── */
  f('A board to share', later('share'), '[data-new-project="shared"]', 'find New shared board', '#shareBtn', '#shareClose', '[data-share="done"]', '[data-share="private"]'),
  f('Invite by @name, and take an invitation back', later('share'), '#shareHandle', '#shareRole', '#shareManager', '[data-share="invite"]', '[data-share="cancel"]'),
  f('Board links', later('share'), '#shareLinkRole', '#shareLinkManager', '[data-share="link"]', '[data-share="copy"]', '[data-share="copy-url"]', '[data-share="revoke"]'),
  f('Change a role, remove somebody, leave', later('share'), '[data-member-role]', '[data-share="remove"]', '[data-share="leave"]', '[data-acc="leave-board"]'),
  f('Open the next one, after a viewer has finished a task that repeats', later('share'), '[data-detail-action="repeat"]'),
  f('Accept or decline an invitation', later('share'), '[data-acc="accept"]', '[data-acc="decline"]', '[data-acc="open-board"]'),
  f('Join with a code', later('share'), '#accCode', '[data-acc="join-code"]'),

  /* ── Your company ── */
  f('Companies: make one, join, switch, leave', later('company'), '#orgSwitcher', '[data-org-action="create"]', '[data-org-action="join"]', '[data-org-action="leave"]', '[data-switch-org]', '[data-acc="open-org"]', '[data-acc="leave-org"]'),
  f('A company project', later('company'), '[data-new-project="org"]', 'find New company project'),
  f('Who works for whom: invite, roles, departments', later('company'), '#inviteHandle', '#inviteManager', '#inviteRole', '[data-team-action="invite-handle"]', '[data-team-action="create-invite"]', '[data-team-action="copy-invite"]', '[data-team-action="revoke-invite"]', '[data-team-action="rename"]', '[data-team-action="remove"]', '[data-team-field="department"]', '[data-team-field="jobTitle"]', '[data-team-field="manager"]', '[data-team-field="role"]'),
  f('Delegate to people, with or without approval', later('company'), '#assigneeInput', '.assignee-chip button', '#taskRequiresApproval'),
  f('Ask for a change', later('company'), '[data-detail-action="request"]', '#promptInput', '#promptOk', '#promptCancel'),
  f('Send for review, approve, ask for a revision', later('company'), '[data-card-action="submit"]', '[data-card-action="approve"]', '[data-detail-action="submit"]', '[data-detail-action="approve"]', '[data-detail-action="revise"]', '[data-ws-action="submit"]', '[data-ws-action="approve"]', '[data-ws-action="revise"]'),
  f('What is assigned to you', later('company'), '[data-assigned-filter="active"]', '[data-assigned-filter="review"]', '[data-assigned-filter="done"]', '[data-ws-action="open"]', '[data-ws-action="start"]', '[data-ws-action="complete"]', '[data-ws-action="plan"]', '[data-ws-action="unplan"]'),
  f('Who has too much, and giving a task to somebody else', later('company'), '#dashboardMember', '[data-load]', '[data-load-clear]', '[data-reassign]'),

  /* ── Find and adjust ── */
  f('Find anything', later('find'), '#paletteBtn', '#paletteInput', 'key Ctrl K', 'find New task on'),
  f('Search, filter and sort a board', later('find'), '#searchInput', '#filterBtn', '#filterPriority', '#filterDue', '#filterAssignee', '#filterSort', '#filterClear', '[data-clear-filters]', '[data-due-chip]', 'key /'),
  f('Full cards or stacked', later('find'), '[data-density="comfort"]', '[data-density="compact"]', 'find Show full cards (Comfort)', 'key Q F V'),
  f('Light, dark or as the system', later('find'), '#themeBtn', '[data-acc="theme"]', 'find Switch to light theme', 'find Use the system theme'),
  f('The sidebar', later('find'), '#menuToggle', '#guideToggle', 'find Show or hide the sidebar', 'key B'),
  f('Keys for pages and cards', later('find'), 'key N', 'key G T W A', 'key G R L E', 'key ← ↑ ↓ →', 'key Shift ← →', 'key E C T', 'key Ctrl Z', 'find Keyboard shortcuts', '#helpClose'),
  f('News', later('find'), '#notifBtn', '#notifCloseBtn', '#clearNotifs'),

  /* ── Your account ── */
  f('Your name, @name and photo', later('account'), '#accountLink', '[data-nav="account"]', '#accName', '#accHandle', '[data-use-handle]', '[data-acc="copy-id"]', '#accPhotoPick', '#accPhotoFile', '#accPhotoCancel', '#accPhotoRemove', '[data-acc="photo-pick"]', '[data-acc="photo-cancel"]', '[data-acc="photo-remove"]'),
  f('Quiet hours and focus', later('account'), '#accQuietOn', '#accQuietStart', '#accQuietEnd', '[data-acc="focus-hour"]', '[data-acc="focus-end"]', 'find End focus', 'find Focus for 1 hour'),

  /* ── What can only be told or drawn ── */
  f('Sign up and sign in', told('the form is shown filled in, but not sent: in the copy nobody should type a real password'), '#loginTab', '#registerTab', '[data-tab="login"]', '[data-tab="register"]', '#loginEmail', '#loginPassword', '#loginKeep', '#forgotPassword', '[data-toggle-pw="loginPassword"]', '[data-toggle-pw="regPassword"]', '#regName', '#regEmail', '#regHandle', '#regPassword', '#regPassword2', '#regKeep', '#regInviteCode', '#regOrgName', '[value="personal"]', '[value="create"]', '[value="join"]', '#demoBtn', '[data-pick-account]', '#logoutBtn', '#backToCloud'),
  f('Change your e-mail or password', told('the fields can be shown, but not used: the same reason'), '#accEmail', '#accPwCurrent', '#accPwNew', '#accPwConfirm'),
  f('Save a backup file', told('the button can be pressed, but the copy must not put a file in your downloads'), '#accBackupBoard', '[data-acc="backup-all"]', '[data-acc="backup-board"]'),
  f('Be somebody else in the demo company', told('only the demo has this: the tour uses it to show both sides of a job'), '#demoSwitch')
];
