/* ═══════════════════════════════════════════
   QUIET HOURS — your working window and focus
   Vertex KANBAN System

   Settings belong to one person and are never shared (prefs/{uid}).
   While you are outside your window, or focusing, notifications from
   other people, and the overdue reminder, are not shown as toasts (and so
   not sent to Windows either). They are still kept in your notifications
   panel. When quiet ends you get one summary of how many were held back, even
   if the tab was closed meanwhile (what was held is kept on this device).
   Your own confirmations (planned, undone, created, …) and your own
   reminders are never held back.
   ═══════════════════════════════════════════ */

const QuietHours = (() => {
  const DEFAULTS = { workStart: '09:00', workEnd: '18:00', timeZone: null, quietOutsideHours: false, focusUntil: null };
  const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const FOCUS_MAX_MINUTES = 8 * 60;

  /**
   * What is held back. Incoming notifications from other people use their own type; 'overdue' is the
   * reminder that a task's due date has passed. Your own confirmations, your own reminders and
   * their 'created' / 'moved' / 'deleted' / 'updated' / 'completed' notes are never in this list.
   */
  const HELD_TYPES = new Set(['assigned', 'submitted', 'approved', 'revision', 'comment', 'request', 'invite', 'member', 'role', 'overdue']);

  const KEEP_HELD = 24 * 3600000; // a summary about older things is no news
  const unstored = new Map();     // person → held, in case localStorage is blocked

  const me = () => AuthManager.getCurrentUser()?.userId || null;
  const toMinutes = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

  function localTimeZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
  }

  function validTimeZone(tz) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
  }

  /** Minutes since midnight at `now` in the time zone `tz`. */
  function minutesIn(now, tz) {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const pick = type => Number(parts.find(p => p.type === type).value);
    return pick('hour') * 60 + pick('minute');
  }

  /** True when t is inside [start, end). A window such as 22:00–07:00 runs over midnight. */
  function inWindow(t, start, end) {
    if (start === end) return true;
    return start < end ? t >= start && t < end : t >= start || t < end;
  }

  /** Whether these settings make notifications quiet at `now` (a Date). Pure: reads nothing else. */
  function isQuietFor(prefs, now = new Date()) {
    if (!prefs) return false;
    if (prefs.focusUntil && Date.parse(prefs.focusUntil) > now.getTime()) return true;
    if (!prefs.quietOutsideHours) return false;
    const tz = prefs.timeZone || localTimeZone();
    return !inWindow(minutesIn(now, tz), toMinutes(prefs.workStart), toMinutes(prefs.workEnd));
  }

  /** Your settings with defaults filled in. Another person's settings are never read. */
  function get() {
    const u = me();
    const stored = u ? DataStore.get('prefs', u) : null;
    return { ...DEFAULTS, ...(stored || {}), userId: u };
  }

  function isQuiet(now = new Date()) { return isQuietFor(get(), now); }

  /** Saves a change to your settings; invalid values are refused and nothing is written. */
  function save(patch) {
    const u = me();
    if (!u) return { ok: false, msg: 'Sign in first' };
    const next = { ...get(), ...patch };
    if (!HM.test(next.workStart) || !HM.test(next.workEnd)) return { ok: false, msg: 'Use times like 09:00' };
    if (next.timeZone && !validTimeZone(next.timeZone)) return { ok: false, msg: 'Unknown time zone' };
    if (next.focusUntil !== null && (typeof next.focusUntil !== 'string' || Number.isNaN(Date.parse(next.focusUntil)))) {
      return { ok: false, msg: 'Focus needs an end time' };
    }
    if (typeof next.quietOutsideHours !== 'boolean') return { ok: false, msg: 'quietOutsideHours must be on or off' };
    DataStore.put('prefs', {
      id: u, userId: u,
      workStart: next.workStart, workEnd: next.workEnd,
      timeZone: next.timeZone || localTimeZone(),
      quietOutsideHours: next.quietOutsideHours,
      focusUntil: next.focusUntil,
      updatedAt: new Date().toISOString()
    });
    return { ok: true };
  }

  /** Focus for `minutes`, then notifications come back by themselves. */
  function startFocus(minutes) {
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > FOCUS_MAX_MINUTES) return { ok: false, msg: 'Focus can last 5 minutes to 8 hours' };
    return save({ focusUntil: new Date(Date.now() + minutes * 60000).toISOString() });
  }

  function endFocus() { return save({ focusUntil: null }); }

  /* What was held back, per person and shared by the tabs of this browser: { key: when }. */
  const heldKey = u => `vertex_held:${u}`;
  function held(u) {
    let list = {};
    try { list = JSON.parse(localStorage.getItem(heldKey(u))) || {}; } catch { /* nothing readable */ }
    return { ...list, ...unstored.get(u) };
  }
  function storeHeld(u, list) {
    unstored.delete(u);
    try {
      if (Object.keys(list).length) localStorage.setItem(heldKey(u), JSON.stringify(list));
      else localStorage.removeItem(heldKey(u));
    } catch { unstored.set(u, list); }
  }

  /**
   * Called for each notification about to be shown. Returns true when it is held back
   * (it is then counted for the summary). Callers pass only incoming notifications and the overdue reminder.
   * key: the same thing seen again, or in another tab, is counted once.
   */
  function hold(type, now = new Date(), key = Utils.uid()) {
    const u = me();
    if (!u || !HELD_TYPES.has(type) || !isQuiet(now)) return false;
    const list = held(u);
    if (!Object.hasOwn(list, key)) storeHeld(u, { ...list, [key]: now.getTime() });
    return true;
  }

  /** Once quiet is over, shows one summary of what was held. Runs with every reminder check of a tab the person can see. */
  function checkSummary(now = new Date()) {
    const u = me();
    if (!u || isQuiet(now)) return;
    const list = held(u);
    if (!Object.keys(list).length) return;
    const n = Object.values(list).filter(at => now.getTime() - at < KEEP_HELD).length;
    if (n) NotificationManager.showToast('info', `${n} notification${n === 1 ? '' : 's'} arrived during your quiet time`);
    storeHeld(u, {});
  }

  return { DEFAULTS, get, save, isQuiet, isQuietFor, startFocus, endFocus, hold, checkSummary };
})();
