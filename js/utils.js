/* ═══════════════════════════════════════════
   UTILS — Shared helpers (escaping, dates, ids)
   Vertex KANBAN System
   ═══════════════════════════════════════════ */

const Utils = (() => {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const AVATAR_COLORS = ['#1a8a7d', '#e17055', '#0984e3', '#6c5ce7', '#d63384', '#b7791f', '#2f855a', '#c0392b'];

  function uid() {
    return crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  /** Escapes a value for safe insertion into HTML text or attribute context. */
  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ── Links in text ──
     An address ends at a space, a quote (so "https://a.com'a" works), < >, a backslash, or
     an invisible or direction-changing character that could make it look like another one. */
  const LINK_RE = /(?:https?:\/\/|www\.)[^\s<>"'`\\\u2018-\u201f\u00ab\u00bb\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/gi;
  const BRACKETS = { ')': '(', ']': '[', '}': '{' };

  /** The match without the sentence marks and unopened closing brackets at its end. */
  function trimLink(match) {
    const count = {};
    for (const c of match) count[c] = (count[c] || 0) + 1;
    let end = match.length;
    for (; end > 0; end--) {
      const c = match[end - 1];
      const unopened = BRACKETS[c] && count[c] > (count[BRACKETS[c]] || 0);
      if (!unopened && !'.,;:!?…*'.includes(c)) break;
      count[c]--;
    }
    return match.slice(0, end);
  }

  /** The full http(s) address of what was typed, or null when it is not one we link. */
  function linkAddress(typed, before) {
    const www = /^www\./i.test(typed);
    if (/[\p{L}\p{N}_]/u.test(before) || (www && /[@./:-]/.test(before))) return null;
    try {
      const url = new URL(www ? `https://${typed}` : typed);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null; // https://bank.com@evil.com
      if (www && !/^www\.[^.]+\.[^.]/.test(url.hostname)) return null;
      return url.href;
    } catch { return null; }
  }

  /** Text as safe HTML (like esc), with its web addresses as links that open in a new tab. */
  function linkText(value) {
    const text = String(value ?? '');
    let html = '', done = 0;
    for (const m of text.matchAll(LINK_RE)) {
      const typed = trimLink(m[0]);
      const address = linkAddress(typed, text[m.index - 1] || '');
      if (!address) continue;
      html += `${esc(text.slice(done, m.index))}<a class="text-link" href="${esc(address)}" target="_blank" rel="noopener noreferrer">${esc(typed)}</a>`;
      done = m.index + typed.length;
    }
    return html + esc(text.slice(done));
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  /** Local calendar day as YYYY-MM-DD (never UTC-shifted). */
  function dayStr(date = new Date()) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  /** Parses YYYY-MM-DD as a local date (new Date('YYYY-MM-DD') would be UTC midnight). */
  function parseDay(str) {
    if (!str) return null;
    const [y, m, d] = String(str).slice(0, 10).split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  function addDays(str, n) {
    const d = parseDay(str);
    d.setDate(d.getDate() + n);
    return dayStr(d);
  }

  /** Monday of the week containing the given day. */
  function startOfWeek(str) {
    const d = parseDay(str);
    const offset = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - offset);
    return dayStr(d);
  }

  function toDate(value) {
    if (!value) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return parseDay(value);
    const d = new Date(value);
    return isNaN(d) ? null : d;
  }

  function fmtShort(value) {
    const d = toDate(value);
    return d ? `${MONTHS[d.getMonth()]} ${d.getDate()}` : '';
  }

  function fmtDate(value) {
    const d = toDate(value);
    return d ? `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` : '';
  }

  function fmtDateTime(value) {
    const d = toDate(value);
    return d ? `${fmtDate(value)} at ${pad(d.getHours())}:${pad(d.getMinutes())}` : '';
  }

  function fmtDayLong(str) {
    const d = parseDay(str);
    return d ? `${DAYS_LONG[d.getDay()]}, ${MONTHS_LONG[d.getMonth()]} ${d.getDate()}` : '';
  }

  function dayName(str) {
    const d = parseDay(str);
    return d ? DAYS[d.getDay()] : '';
  }

  function hourLabel(h) { return `${pad(h)}:00`; }

  function timeAgo(iso) {
    const diff = (Date.now() - new Date(iso)) / 1000;
    if (diff < 60) return 'Just now';
    if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
    if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
    return Math.floor(diff / 86400) + 'd ago';
  }

  function initials(name) {
    return String(name || '?').trim().split(/\s+/).map(w => w[0] || '').join('').toUpperCase().slice(0, 2) || '?';
  }

  /** A user's chosen avatar colour, else a stable colour derived from the id. */
  /**
   * Colours go into style attributes, and in cloud mode they come from other
   * people's documents: only #rrggbb passes, anything else falls back.
   */
  function safeColor(value, fallback = '#9a8b7a') {
    return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
  }

  function colorFor(id) {
    try {
      const user = typeof DataStore !== 'undefined' ? DataStore.get('users', id) : null;
      if (user && user.avatarColor && safeColor(user.avatarColor, null)) return user.avatarColor;
    } catch { /* store not ready yet */ }
    let h = 0;
    const s = String(id || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
  }

  /* ── Profile photos ──
     A photo is a small image re-encoded in the browser before it is saved, kept in the
     profile as a data: URL. Only base64 JPEG / PNG / WebP data URLs up to
     AVATAR_PHOTO_MAX characters count; firestore.rules checks the same. In cloud mode
     photos come from other people's documents, so anything else is ignored. */
  const AVATAR_PHOTO_MAX = 65536;
  const AVATAR_PHOTO_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  const photoMemo = new WeakMap(); // profile document → its valid photo or null

  function isAvatarPhoto(value) {
    return typeof value === 'string' && value.length <= AVATAR_PHOTO_MAX && AVATAR_PHOTO_RE.test(value);
  }

  /** The person's photo when they have a valid one, else null. */
  function photoOf(userId) {
    let user = null;
    try { user = typeof DataStore !== 'undefined' ? DataStore.get('users', userId) : null; } catch { user = null; }
    if (!user || typeof user !== 'object') return null;
    if (!photoMemo.has(user)) photoMemo.set(user, isAvatarPhoto(user.avatarPhoto) ? user.avatarPhoto : null);
    return photoMemo.get(user);
  }

  /**
   * Initials on the person's colour. When they have a photo the element is marked with
   * data-avatar-of, and paintAvatars() adds the picture through the DOM once it is on
   * the page: the photo itself never becomes part of an HTML string.
   */
  function avatar(userId, name, cls = 'task-avatar') {
    const mark = photoOf(userId) ? ` data-avatar-of="${esc(userId)}"` : '';
    return `<div class="${esc(cls)}" title="${esc(name)}" style="background:${safeColor(colorFor(userId))}"${mark}>${esc(initials(name))}</div>`;
  }

  /**
   * Shows `photo` over an avatar's initials (they stay underneath as the fallback), or
   * takes a shown photo away when `photo` is not a valid one. The value is checked again
   * here and given to the image as its src property, never written as markup.
   */
  function paintAvatar(el, photo) {
    if (!el || !el.classList) return;
    const url = isAvatarPhoto(photo) ? photo : null;
    const shown = el.querySelector('img.avatar-photo');
    if (shown && url && shown.getAttribute('src') === url) return;
    if (shown) shown.remove();
    el.classList.toggle('has-photo', !!url);
    if (!url) return;
    const img = document.createElement('img');
    img.className = 'avatar-photo';
    img.alt = '';
    img.draggable = false;
    img.addEventListener('error', () => { img.remove(); el.classList.remove('has-photo'); });
    img.src = url;
    el.appendChild(img);
  }

  /** Paints every avatar marked with data-avatar-of in root (root included). */
  function paintAvatars(root) {
    if (!root || root.nodeType !== 1) return;
    const marked = root.matches('[data-avatar-of]') ? [root] : [];
    marked.push(...root.querySelectorAll('[data-avatar-of]'));
    marked.forEach(el => paintAvatar(el, photoOf(el.dataset.avatarOf)));
  }

  /** Paints avatars as soon as any view adds them (views build their markup with avatar()). */
  function watchAvatars(root) {
    if (!root || typeof MutationObserver === 'undefined') return null;
    paintAvatars(root);
    const observer = new MutationObserver(records => records.forEach(r => r.addedNodes.forEach(paintAvatars)));
    observer.observe(root, { childList: true, subtree: true });
    return observer;
  }

  function debounce(fn, ms) {
    let t = null;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  /** "Berk Elmalı" → "berk.elmali" (Turkish letters transliterated). */
  function slugify(str) {
    const map = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u' };
    return String(str || '').toLocaleLowerCase('tr').replace(/[çğıöşü]/g, c => map[c])
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').replace(/\.{2,}/g, '.');
  }

  /** Copies text; falls back to a hidden textarea where the Clipboard API is unavailable. */
  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch { /* fall through */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }

  /** Link that opens this app with an invite code, e.g. https://host/#invite=PJ-ABCD-EFGH.
      The code sits after #, so browsers never send it to the server or in Referer headers. */
  function inviteLink(code) {
    return `${location.href.split(/[?#]/)[0]}#invite=${encodeURIComponent(code)}`;
  }

  return {
    uid, esc, linkText, pad, dayStr, parseDay, addDays, startOfWeek, fmtShort, fmtDate, fmtDateTime,
    fmtDayLong, dayName, hourLabel, timeAgo, initials, safeColor, colorFor, avatar, debounce, slugify, copyText, inviteLink,
    isAvatarPhoto, photoOf, paintAvatar, paintAvatars, watchAvatars, AVATAR_COLORS, AVATAR_PHOTO_MAX
  };
})();
