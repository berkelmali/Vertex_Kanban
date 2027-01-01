/**
 * Everything a person can do in Vertex, and where the tour shows it.
 *
 * USES      every function: what you use for it in the app, and
 *             step   where the tour really does it, with the pointer ("chapter/step")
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
  found.add('[data-load]').add('[data-member-role]').add('.toast-action').add('[data-color]').add('.assignee-tag button').add('drag to an hour');
  const keys = html.split('class="key-list"')[1].split('</dl>')[0];
  for (const [, dt] of keys.matchAll(/<dt>(.*?)<\/dt>/g)) found.add(`key ${[...dt.matchAll(/<kbd>(.*?)<\/kbd>/g)].map(m => m[1]).join(' ')}`);
  for (const [, label] of js['palette.js'].matchAll(/\badd\('[^']+', (?:[^,?]*\? )?['`]([^'`$]+)/g)) found.add(`find ${label.trim()}`);
  return [...found].filter(c => !NOT_SHOWN.includes(c)).sort();
}

const f = (name, where, ...uses) => ({ name, uses, ...where });
const step = s => ({ step: s });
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
  f('Pages of your own space', step('day/1'), '[data-nav]'),
  f('The three that matter most', step('day/2'), '[data-focus-input]', '[data-plan-action="clear-focus"]', '[data-plan-action="toggle-focus"]'),
  f('Say what you do at an hour', step('day/3'), '[data-plan-action="add-block"]'),
  f('A task into the day, and out again', step('day/4'), '[data-plan-action="quick-plan"]', '[data-plan-action="unplan"]'),
  f('Drag a task onto an hour', step('day/5'), 'drag to an hour'),
  f('Tick, open and remove what is planned', step('day/6'), '[data-plan-action="toggle-block"]', '[data-plan-action="open-task"]', '[data-plan-action="remove-block"]'),
  f('To-dos', step('day/7'), '[data-plan-todo-input]', '[data-plan-action="toggle-todo"]', '[data-plan-action="remove-todo"]'),
  f('Notes', step('day/8'), '[data-plan-notes]'),
  f('Another day', step('day/9'), '[data-plan-nav]', 'key , .'),
  f('The week, and from it to a day', step('day/11'), '[data-week-nav]', '[data-week-open]'),
  f('Close the day', step('day/12'), '[data-plan-action="close-day"]'),
  f('Leave a handover note', step('day/13'), '#handoverOk', '#handoverCancel'),

  /* ── Share and join ── */
  f('A board to share', step('share/1'), '[data-new-project="shared"]', 'find New shared board'),
  f('Invite by @name', step('share/2'), '#shareHandle', '#shareRole', '[data-share="invite"]'),
  f('Take an invitation back', step('share/3'), '[data-share="cancel"]'),
  f('A link to a board', step('share/4'), '#shareLinkRole', '[data-share="link"]', '[data-share="copy"]'),
  f('Take a link back', step('share/5'), '[data-share="revoke"]', '[data-share="done"]', '#shareClose'),
  f('See it as somebody else (in the demo company)', step('share/6'), '#demoSwitch'),
  f('Accept or decline an invitation', step('share/7'), '[data-acc="accept"]', '[data-acc="decline"]'),
  f('Join with a code', step('share/8'), '#accCode', '[data-acc="join-code"]'),
  f('News', step('share/10'), '#notifBtn', '#notifCloseBtn', '#clearNotifs'),
  f('Open a board from your account', step('share/14'), '[data-acc="open-board"]'),
  f('Leave a board', step('share/15'), '[data-acc="leave-board"]', '[data-share="leave"]'),
  f('Open the next one, after a viewer has finished a task that repeats', step('share/17'), '[data-detail-action="repeat"]'),
  f('Change a role, remove somebody', step('share/18'), '#shareBtn', '[data-member-role]', '[data-share="remove"]'),
  f('Make a board private again', step('share/19'), '[data-share="private"]'),

  /* ── Your company ── */
  f('Start a company', step('company/1'), '#orgSwitcher', '[data-org-action="create"]'),
  f('Rename it', step('company/2'), '[data-team-action="rename"]'),
  f('Invite people to it', step('company/3'), '#inviteHandle', '#inviteRole', '#inviteManager', '[data-team-action="invite-handle"]'),
  f('A link to a company, and taking it back', step('company/4'), '[data-team-action="create-invite"]', '[data-team-action="copy-invite"]', '[data-team-action="revoke-invite"]'),
  f('From one company to the other', step('company/7'), '[data-switch-org]'),
  f('Leave a company', step('company/8'), '[data-acc="leave-org"]', '[data-acc="open-org"]', '[data-org-action="leave"]'),
  f('Join a company with a code', step('company/10'), '[data-org-action="join"]'),
  f('Who works for whom: role, department, job title', step('company/13'), '[data-team-field="role"]', '[data-team-field="manager"]', '[data-team-field="department"]', '[data-team-field="jobTitle"]'),
  f('Remove somebody from the company', step('company/14'), '[data-team-action="remove"]'),
  f('A company project', step('company/15'), '[data-new-project="org"]', 'find New company project'),
  f('Share a project', step('company/16'), '[data-share="copy-url"]', '#shareManager', '#shareLinkManager'),

  /* ── Work in a company ── */
  f('Give work to people', step('work/4'), '#assigneeInput', '.assignee-tag button'),
  f('With or without approval', step('work/5'), '#taskRequiresApproval'),
  f('What is assigned to you', step('work/8'), '[data-assigned-filter="active"]', '[data-assigned-filter="review"]', '[data-assigned-filter="done"]'),
  f('Start and plan it from there', step('work/9'), '[data-ws-action="start"]', '[data-ws-action="plan"]', '[data-ws-action="unplan"]', '[data-ws-action="complete"]'),
  f('Ask for a change', step('work/10'), '[data-detail-action="request"]', '#promptInput', '#promptOk', '#promptCancel'),
  f('Send for review', step('work/11'), '[data-ws-action="submit"]', '[data-card-action="submit"]', '[data-detail-action="submit"]'),
  f('Approve, or ask for a revision', step('work/13'), '[data-ws-action="open"]', '[data-ws-action="approve"]', '[data-ws-action="revise"]', '[data-card-action="approve"]', '[data-detail-action="approve"]', '[data-detail-action="revise"]'),
  f('From a number to its tasks', step('work/15'), '[data-load]', '[data-load-clear]'),
  f('Look at one person, and give a task to somebody else', step('work/16'), '#dashboardMember', '[data-reassign]'),

  /* ── Find and adjust ── */
  f('Find anything', step('find/1'), '#paletteInput', '#paletteBtn', 'key Ctrl K', 'find New task on'),
  f('Search a board', step('find/2'), '#searchInput', 'key /'),
  f('Filter and sort a board', step('find/3'), '#filterBtn', '#filterPriority', '#filterAssignee', '#filterSort', '#filterClear'),
  f('Filter by date', step('find/3'), '#filterDue'),
  f('Only what is late, or due soon', step('find/4'), '[data-due-chip]', '[data-clear-filters]'),
  f('Full cards or stacked', step('find/5'), '[data-density="comfort"]', '[data-density="compact"]', 'find Show full cards (Comfort)', 'key Q F V'),
  f('Light or dark', step('find/6'), '#themeBtn', 'find Switch to light theme', 'find Use the system theme'),
  f('The sidebar, and the guide in it', step('find/7'), '#menuToggle', '#guideToggle', 'find Show or hide the sidebar', 'key B'),
  f('All the keys', step('find/8'), '#helpClose', 'find Keyboard shortcuts'),
  f('A new task and the pages by key', step('find/9'), 'key G T W A', 'key G R L E', 'key N'),
  f('Walk from card to card, move them, and undo', step('find/10'), 'key Shift ← →', 'key ← ↑ ↓ →', 'key Ctrl Z'),
  f('Edit, complete and plan by key', step('find/11'), 'key E C T'),

  /* ── Your account ── */
  f('Ways to sign up', step('account/1'), '#registerTab', '[data-tab="register"]', '[value="personal"]', '[value="create"]', '[value="join"]', '#regInviteCode', '#regOrgName'),
  f('Sign up', step('account/2'), '#regName', '#regHandle', '#regEmail', '#regPassword', '#regPassword2', '#regKeep'),
  f('See the password you type', step('account/2'), '[data-toggle-pw="regPassword"]'),
  f('Your account', step('account/4'), '#accountLink', '[data-nav="account"]'),
  f('Your name', step('account/5'), '#accName'),
  f('Your @name', step('account/5'), '#accHandle', '[data-use-handle]', '[data-acc="copy-id"]'),
  f('Your photo and colour', step('account/6'), '#accPhotoPick', '#accPhotoFile', '[data-acc="photo-pick"]'),
  f('Remove the photo, or leave it', step('account/6'), '#accPhotoRemove', '#accPhotoCancel', '[data-acc="photo-remove"]', '[data-acc="photo-cancel"]'),
  f('Quiet hours', step('account/7'), '#accQuietOn', '#accQuietStart', '#accQuietEnd'),
  f('Focus for an hour', step('account/8'), '[data-acc="focus-hour"]', '[data-acc="focus-end"]', 'find End focus', 'find Focus for 1 hour'),
  f('Light, dark or as the device', step('account/9'), '[data-acc="theme"]'),

  /* ── What can only be told or drawn ── */
  f('Sign in, and out', told('nobody should type a real password into a copy; signing up is shown with an example'), '#loginTab', '[data-tab="login"]', '#loginEmail', '#loginPassword', '#loginKeep', '#forgotPassword', '[data-toggle-pw="loginPassword"]', '#demoBtn', '[data-pick-account]', '#logoutBtn', '#backToCloud'),
  f('Change your e-mail or password', told('the fields can be shown, but not used: the same reason'), '#accEmail', '#accPwCurrent', '#accPwNew', '#accPwConfirm'),
  f('Save a backup file', told('the button can be pressed, but the copy must not put a file in your downloads'), '#accBackupBoard', '[data-acc="backup-all"]', '[data-acc="backup-board"]')
];
