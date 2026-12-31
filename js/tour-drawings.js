/* ═══════════════════════════════════════════
   TOUR DRAWINGS — What the copy of the app in the tour cannot show
   Vertex KANBAN System

   The cloud, the Windows app and its widgets are not in the copy (js/sandbox.js), so the tour
   draws them, and says on each drawing that it is one. Plain markup, styled in css/style.css;
   what moves, moves once.
   ═══════════════════════════════════════════ */

const TourDrawings = (() => {
  const figure = (name, label, inner) => `
    <figure class="draw draw-${name}">
      <div class="draw-picture" role="img" aria-label="${label}">${inner}</div>
      <figcaption>Illustration</figcaption>
    </figure>`;

  const card = (title, cls = '') => `<div class="draw-card ${cls}">${title}</div>`;
  const column = (status, name, cards) => `<div class="draw-col ${status}"><strong>${name}</strong>${cards.join('')}</div>`;
  const board = () => `<div class="draw-board">
      ${column('todo', 'To Do', [card('Order the badges')])}
      ${column('progress', 'In Progress', [card('Book the hall'), card('Send the offer', 'moves')])}
      ${column('done', 'Done', [card('Pick a date')])}
    </div>`;

  const tick = (text, done) => `<li class="${done ? 'done' : ''}"><i class="draw-tick">${done ? '✓' : ''}</i><span>${text}</span></li>`;
  const at = (time, text, done) => tick(`<b>${time}</b> ${text}`, done);
  const widget = (name, title, inner) => `<div class="draw-widget ${name}"><strong>${title}</strong>${inner}</div>`;

  return {
    cloud: () => figure('cloud', 'A laptop and a phone show the same board. A card moves to In Progress on both.', `
      <div class="draw-device laptop"><small>Mert, at work</small>${board()}</div>
      <div class="draw-link"><span>☁</span></div>
      <div class="draw-device phone"><small>Zeynep, on the way</small>${board()}</div>`),

    /* Words, not a picture: a table that can be read out. */
    who: () => `
      <div class="draw draw-who">
        <table>
          <thead><tr><th scope="col">What</th><th scope="col">Who can see it</th></tr></thead>
          <tbody>
            <tr><th scope="row">Your day and your week</th><td>Only you</td></tr>
            <tr><th scope="row">Private boards</th><td>Only you, until you share them</td></tr>
            <tr><th scope="row">Shared boards</th><td>The people you invite, as Editor or Viewer</td></tr>
            <tr><th scope="row">Company work</th><td><b>Owner</b> all of it<br><b>Manager</b> their own and their team’s<br><b>Employee</b> what they were given or added themselves</td></tr>
          </tbody>
        </table>
      </div>`,

    windows: () => figure('windows', 'A Windows desktop with the Vertex window, a notification and the menu of the tray icon.', `
      <div class="draw-desk">
        <div class="draw-window"><div class="draw-bar"><span>Vertex</span><i>— ▢ ✕</i></div>${board()}</div>
        <div class="draw-corner">
          <div class="draw-note"><b>Ece sent for review</b><br>Landing page hero redesign</div>
          <ul class="draw-menu"><li>Open Vertex</li><li>Show / hide desktop widgets</li><li>✓ Start with Windows</li><li>Quit</li></ul>
        </div>
      </div>
      <div class="draw-taskbar"><span class="draw-logo">V</span><span>10:42</span></div>`),

    widgets: () => figure('widgets', 'Four widgets on a Windows desktop: Day, Up next, Top 3 and Due.', `
      <div class="draw-desk">
        ${widget('day', 'Today', `<ul>${at('09:00', 'Standup', true)}${at('10:00', 'Implement pricing page')}${at('14:00', 'SEO audit')}${at('17:00', 'Gym')}</ul><div class="draw-add">Call the bank !high<b>+</b></div>`)}
        ${widget('next', 'Up next', '<p>Implement pricing page</p><small>10:00, in 18 minutes</small>')}
        ${widget('top', 'Top 3', `<ul>${tick('Pricing page')}${tick('Review the PR', true)}${tick('Investor update')}</ul>`)}
        ${widget('due', 'Due', '<p class="late">SEO audit, yesterday</p><p>Landing page, today</p>')}
      </div>`)
  };
})();
