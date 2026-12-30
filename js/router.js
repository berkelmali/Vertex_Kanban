/* ═══════════════════════════════════════════
   ROUTER — Hash-based view switching
   Vertex KANBAN System

   #/board/<projectId>   Kanban board
   #/today/<YYYY-MM-DD>  Personal day planner
   #/week/<YYYY-MM-DD>   Personal week calendar
   #/assigned            Company tasks assigned to me
   #/review              Tasks waiting for my approval
   #/team                Team & hierarchy management
   #/dashboard           Team workload
   #/account             Profile, Vertex ID, invitations, password
   ═══════════════════════════════════════════ */

const Router = (() => {
  const VIEWS = ['board', 'today', 'week', 'assigned', 'review', 'team', 'dashboard', 'account'];

  function parse() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [view, param] = raw.split('/');
    if (!VIEWS.includes(view)) return { view: null, param: null };
    return { view, param: param ? decodeURIComponent(param) : null };
  }

  function href(view, param) {
    return '#/' + view + (param ? '/' + encodeURIComponent(param) : '');
  }

  /** Navigates; re-renders even when the hash does not change. */
  function go(view, param) {
    const target = href(view, param);
    if (location.hash === target) App.renderView();
    else location.hash = target;
  }

  /** Follows an address like "#/today" that came with a message. */
  function follow(hash) { location.hash = hash; }

  /** Rewrites the current entry without adding history (used for redirects). */
  function replace(view, param) {
    history.replaceState(null, '', href(view, param));
  }

  function init(onChange) {
    window.addEventListener('hashchange', onChange);
  }

  return { VIEWS, parse, href, go, follow, replace, init };
})();
