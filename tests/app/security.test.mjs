/*
 * Security tests for the client (local mode, real app code) and the deploy config.
 *   node tests/app/security.test.mjs
 * The server-side half lives in tests/rules (Firestore emulator).
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  newWorld, group, test, ok, eq, summary, signUp, as, id, PASSWORD, FakeElement, fakeDom, fakeImaging, imageFile, MAGIC
} from './harness.mjs';

const root = file => readFileSync(fileURLToPath(new URL(`../../${file}`, import.meta.url)), 'utf8');
const CODE_RE = /^(VX|PJ)-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const HEX = n => new RegExp(`^[0-9a-f]{${n}}$`);

async function company() {
  const w = newWorld();
  const { orgId } = await signUp(w, 'Olga Owner', 'olga@t.io', { mode: 'create', orgName: 'Acme' });
  const mgrLink = w.OrgManager.createInvite(orgId, { role: 'manager' }).invite.code;
  await signUp(w, 'Mert Manager', 'mert@t.io', { mode: 'join', inviteCode: mgrLink });
  await as(w, 'olga@t.io');
  const empLink = w.OrgManager.createInvite(orgId, { role: 'employee', managerId: id(w, 'mert.manager') }).invite.code;
  await signUp(w, 'Can Employee', 'can@t.io', { mode: 'join', inviteCode: empLink });
  await as(w, 'olga@t.io');
  const project = w.ProjectManager.create({ name: 'Website', scope: 'org', orgId }).project;
  return { w, orgId, project };
}

/* ═════════ S1. Invite codes ═════════ */
group('S1. Invite codes');

await test('SEC-1 codes come from the secure random source, not Math.random', async () => {
  const w = newWorld();
  await signUp(w, 'Olga Owner', 'olga@t.io', { mode: 'create', orgName: 'Acme' });
  const real = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
  let calls = 0;
  globalThis.crypto.getRandomValues = arr => { calls++; return real(arr); };
  try {
    const code = w.InviteManager.genCode('PJ');
    ok(CODE_RE.test(code), `bad code ${code}`);
    ok(calls >= 2, 'getRandomValues was not used');
  } finally {
    globalThis.crypto.getRandomValues = real;
  }
  ok(!/Math\.random/.test(root('js/invites.js')), 'invites.js still uses Math.random');
});

await test('SEC-2 5000 codes: valid alphabet, no repeats, every letter used', async () => {
  const w = newWorld();
  const codes = Array.from({ length: 5000 }, () => w.InviteManager.genCode('VX'));
  ok(codes.every(c => CODE_RE.test(c)), 'a code is malformed');
  eq(new Set(codes).size, codes.length, 'codes repeated');
  const letters = new Set(codes.join('').replace(/VX|-/g, ''));
  eq(letters.size, 32, 'alphabet not fully used');
});

await test('SEC-3 invite links carry the code after # (never sent to servers)', async () => {
  const w = newWorld();
  const link = w.Utils.inviteLink('PJ-ABCD-EFGH');
  eq(link, 'http://localhost:8765/#invite=PJ-ABCD-EFGH');
  eq(w.InviteManager.normalizeCode(link), 'PJ-ABCD-EFGH', 'code not found in #invite link');
  eq(w.InviteManager.normalizeCode('http://x/?invite=pj-abcd-efgh'), 'PJ-ABCD-EFGH', 'old ?invite links broke');
});

/* ═════════ S2. Local passwords ═════════ */
group('S2. Local passwords');

await test('SEC-4 new accounts store a salted PBKDF2 hash (≥100k rounds)', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const u = w.AuthManager.getProfile();
  eq(u.hashAlgo, 'pbkdf2');
  ok(u.hashIter >= 100000, `only ${u.hashIter} rounds`);
  ok(HEX(32).test(u.salt), 'salt is not 16 random bytes');
  ok(HEX(64).test(u.passwordHash), 'hash is not 256 bits');
  ok(!JSON.stringify(u).includes(PASSWORD), 'password stored in clear');
  await w.AuthManager.logout();
  ok((await w.AuthManager.login('ada@t.io', PASSWORD)).ok, 'correct password refused');
  ok(!(await w.AuthManager.login('ada@t.io', PASSWORD + 'x')).ok, 'wrong password accepted');
});

await test('SEC-5 two accounts with the same password get different hashes', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const a = w.AuthManager.getProfile();
  await signUp(w, 'Alan Turing', 'alan@t.io');
  const b = w.AuthManager.getProfile();
  ok(a.salt !== b.salt && a.passwordHash !== b.passwordHash, 'same password, same hash');
});

await test('SEC-6 older SHA-256 and v1 hashes still sign in, then upgrade to PBKDF2', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const uid = w.AuthManager.getProfile().id;
  await w.AuthManager.logout();

  const salt = 'abcdef0123456789';
  const sha = createHash('sha256').update(`${salt}:${PASSWORD}`).digest('hex');
  w.DataStore.update('users', uid, { hashAlgo: 'sha256', hashIter: null, salt, passwordHash: sha });
  ok((await w.AuthManager.login('ada@t.io', PASSWORD)).ok, 'sha256 account locked out');
  eq(w.DataStore.get('users', uid).hashAlgo, 'pbkdf2', 'sha256 hash not upgraded');
  await w.AuthManager.logout();

  let h = 0;
  for (const ch of salt + PASSWORD) { h = ((h << 5) - h) + ch.charCodeAt(0); h |= 0; }
  w.DataStore.update('users', uid, { hashAlgo: undefined, hashIter: null, salt, passwordHash: h.toString(36) });
  ok(!(await w.AuthManager.login('ada@t.io', 'nope-nope')).ok, 'v1 wrong password accepted');
  eq(w.DataStore.get('users', uid).hashAlgo, undefined, 'failed login changed the hash');
  ok((await w.AuthManager.login('ada@t.io', PASSWORD)).ok, 'v1 account locked out');
  const up = w.DataStore.get('users', uid);
  ok(up.hashAlgo === 'pbkdf2' && up.salt !== salt, 'v1 hash not upgraded with a new salt');
});

await test('SEC-7 passwords need at least 8 characters (sign-up and change)', async () => {
  const w = newWorld();
  eq(w.AuthManager.MIN_PASSWORD, 8);
  const r = await w.AuthManager.register({ name: 'Short Pw', email: 'short@t.io', password: 'abc1234', mode: 'personal', handle: 'short.pw' });
  ok(!r.ok && /8 characters/.test(r.msg), 'a 7-character password was accepted');
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const c = await w.AuthManager.changePassword(PASSWORD, 'abc1234');
  ok(!c.ok && /8 characters/.test(c.msg), 'changed to a 7-character password');
  ok((await w.AuthManager.changePassword(PASSWORD, 'longer-pass-1')).ok, 'valid change refused');
});

await test('SEC-8 password reset by email is cloud-only and explains why locally', async () => {
  const w = newWorld();
  const r = await w.AuthManager.requestPasswordReset('ada@t.io');
  ok(!r.ok && /only in this browser/.test(r.msg), 'local reset did not explain itself');
});

/* ═════════ S3. Writes match the cloud rules ═════════ */
group('S3. Writes match the cloud rules');

await test('SEC-9 notifications are bounded and links stay inside the app', async () => {
  const { w, orgId } = await company();
  const can = id(w, 'can.employee');
  w.NotificationManager.notify([can], {
    type: 'info', orgId, text: 'x'.repeat(1000), taskTitle: 'y'.repeat(500), detail: 'z'.repeat(900), link: 'javascript:alert(1)'
  });
  w.NotificationManager.notify([can], { type: 'info', orgId, text: 'ok', link: '#/board/abc_1' });
  await as(w, 'can@t.io');
  const [bad] = w.NotificationManager.mine().filter(n => n.text.startsWith('x'));
  eq([bad.text.length, bad.taskTitle.length, bad.detail.length], [300, 200, 500], 'fields not clipped');
  eq(bad.link, '', 'unsafe link kept');
  eq(bad.actorName, 'Olga Owner', 'actor name is not the profile name');
  eq(w.NotificationManager.mine().find(n => n.text === 'ok').link, '#/board/abc_1', 'app link dropped');
});

await test('SEC-10 leaving hands tasks over in ONE write that includes visibleTo', async () => {
  const { w, orgId, project } = await company();
  const can = id(w, 'can.employee');
  const t = w.TaskManager.create({ projectId: project.id, title: 'Hand me over', dueDate: '2026-12-20', assigneeIds: [can] }).task;
  await as(w, 'can@t.io');
  const writes = [];
  const update = w.DataStore.update;
  w.DataStore.update = (col, docId, patch) => { if (col === 'tasks' && docId === t.id) writes.push(patch); return update(col, docId, patch); };
  try {
    ok(w.OrgManager.leaveOrg(orgId).ok, 'could not leave');
  } finally {
    w.DataStore.update = update;
  }
  const handover = writes.filter(p => p.assigneeIds);
  eq(handover.length, 1, 'handover split over several writes');
  eq(handover[0].assigneeIds, [id(w, 'mert.manager')]);
  ok(Array.isArray(handover[0].visibleTo) && handover[0].visibleTo.includes(id(w, 'olga.owner')), 'visibleTo not in the handover write');
  eq(writes.length, 1, 'extra task writes after the handover');
});

await test('SEC-11 cloud mode keeps the last company on the device, not in the public profile', async () => {
  const { w, orgId } = await company();
  const me = w.AuthManager.getProfile();
  const profileWrites = [];
  const update = w.DataStore.update;
  const isCloud = w.Backend.isCloud;
  w.DataStore.update = (col, docId, patch) => { if (col === 'users') profileWrites.push(patch); return update(col, docId, patch); };
  w.Backend.isCloud = () => true;
  try {
    w.AuthManager.setActiveOrg(null);
    w.AuthManager.setActiveOrg(orgId);
  } finally {
    w.Backend.isCloud = isCloud;
    w.DataStore.update = update;
  }
  eq(profileWrites, [], 'profile written in cloud mode');
  eq(w.AuthManager.getActiveOrgId(), orgId, 'company switch lost');
});

/* ═════════ S4. Colours cannot carry markup ═════════ */
group('S4. Colours cannot carry markup');

await test('SEC-12 only #rrggbb colours reach style attributes', async () => {
  const { w, orgId } = await company();
  const evil = '#fff;background:url(//evil)" onmouseover="alert(1)';
  eq(w.Utils.safeColor(evil), '#9a8b7a');
  eq(w.Utils.safeColor('#1A8a7D'), '#1A8a7D');
  const p = w.ProjectManager.create({ name: 'Paint', scope: 'org', orgId, color: evil }).project;
  eq(p.color, '#1a8a7d', 'unsafe project colour stored');
  const me = w.AuthManager.getProfile();
  w.DataStore.update('users', me.id, { avatarColor: evil });
  const html = w.Utils.avatar(me.id, me.name);
  ok(!html.includes('onmouseover') && !html.includes('evil'), 'avatar leaked the colour payload');
});

/* ═════════ S5. Deploy config ═════════ */
group('S5. Deploy config');

const vercel = JSON.parse(root('vercel.json'));
const firebase = JSON.parse(root('firebase.json'));
const headerMap = list => Object.fromEntries(list.map(h => [h.key.toLowerCase(), h.value]));

await test('SEC-13 Vercel and Firebase hosting send the same security headers', async () => {
  const v = headerMap(vercel.headers[0].headers);
  const f = headerMap(firebase.hosting.headers[0].headers);
  eq(v, f, 'header sets differ');
  eq(v['x-frame-options'], 'DENY');
  eq(v['x-content-type-options'], 'nosniff');
  eq(v['referrer-policy'], 'strict-origin-when-cross-origin', 'referrer policy would break API key restrictions or leak paths');
  ok(v['permissions-policy'].includes('camera=()'), 'permissions policy missing');
});

await test('SEC-14 CSP: no inline or eval scripts, no framing, and every host the app uses', async () => {
  const csp = headerMap(vercel.headers[0].headers)['content-security-policy'];
  const dir = Object.fromEntries(csp.split(';').map(s => s.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  ok(!dir['script-src'].includes("'unsafe-inline'") && !dir['script-src'].includes("'unsafe-eval'"), 'scripts may run inline');
  eq(dir['frame-ancestors'], ["'none'"]);
  eq(dir['object-src'], ["'none'"]);
  ok(dir['script-src'].includes('https://www.gstatic.com'), 'Firebase SDK blocked');
  ok(dir['style-src'].includes('https://fonts.googleapis.com') && dir['font-src'].includes('https://fonts.gstatic.com'), 'fonts blocked');
  ['firestore.googleapis.com', 'identitytoolkit.googleapis.com', 'securetoken.googleapis.com']
    .forEach(h => ok(dir['connect-src'].includes(`https://${h}`), `${h} blocked`));
});

await test('SEC-15 index.html has no inline scripts or on* handlers (CSP would block them)', async () => {
  const html = root('index.html');
  ok(!/\son[a-z]+\s*=/i.test(html), 'inline event handler found');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  ok(scripts.length > 0, 'no scripts found');
  ok(scripts.every(([, attrs, body]) => /\bsrc=/.test(attrs) && !body.trim()), 'inline script found');
});

/* ═════════ S6. Profile photos ═════════ */
group('S6. Profile photos');

const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const WEBP_HEAD = 'data:image/webp;base64,';
/** Values that must never count as a photo (each could reach <img src> or carry markup). */
const NOT_PHOTOS = [
  WEBP_HEAD + 'A'.repeat(65536 - WEBP_HEAD.length + 1),        // one character over the limit
  'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+',   // SVG can carry script
  'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
  'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
  'data:image/png,<svg onload=alert(1)>',
  'data:image/png;base64,QUJD" onerror="alert(1)',
  "data:image/png;base64,QUJD');background:url(//evil.example",
  'data:image/png;base64,QUJD\nPHNjcmlwdD4=',
  'javascript:alert(1)',
  'https://evil.example/me.png',
  '//evil.example/me.png',
  'blob:https://vertex-kanban.vercel.app/0b1e',
  ' data:image/png;base64,QUJD',
  'DATA:IMAGE/PNG;BASE64,QUJD',
  'data:image/png;base64,'
];

await test('SEC-16 only base64 JPEG / PNG / WebP data URLs up to 64 KiB count as photos', async () => {
  const w = newWorld();
  eq(w.Utils.AVATAR_PHOTO_MAX, 65536);
  ok(['jpeg', 'png', 'webp'].every(t => w.Utils.isAvatarPhoto(`data:image/${t};base64,QUJD`)), 'a valid photo was refused');
  ok(w.Utils.isAvatarPhoto(PHOTO), 'a real PNG data URL was refused');
  ok(w.Utils.isAvatarPhoto(WEBP_HEAD + 'A'.repeat(65536 - WEBP_HEAD.length)), 'a photo exactly at the limit was refused');
  NOT_PHOTOS.forEach(v => ok(!w.Utils.isAvatarPhoto(v), `accepted ${JSON.stringify(v.slice(0, 45))}`));
  [null, undefined, 42, { src: PHOTO }, [PHOTO]].forEach(v => ok(!w.Utils.isAvatarPhoto(v), `accepted ${typeof v}`));
});

await test('SEC-17 a photo is saved only on your own profile, and only when it is a valid photo', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const ada = w.AuthManager.getProfile().id;
  await signUp(w, 'Alan Turing', 'alan@t.io');
  const alan = w.AuthManager.getProfile().id;
  for (const bad of [...NOT_PHOTOS, 42, { src: PHOTO }]) {
    const r = await w.AuthManager.updateProfile({ name: 'Alan T.', avatarPhoto: bad });
    ok(!r.ok && /JPEG, PNG or WebP/.test(r.msg), `accepted ${JSON.stringify(String(bad).slice(0, 45))}`);
  }
  const me = w.DataStore.get('users', alan);
  eq([me.name, me.avatarPhoto], ['Alan Turing', undefined], 'a refused photo still changed the profile');
  ok((await w.AuthManager.updateProfile({ id: ada, userId: ada, avatarPhoto: PHOTO })).ok, 'a valid photo was refused');
  eq(w.DataStore.get('users', alan).avatarPhoto, PHOTO, 'photo not saved on the signed-in profile');
  eq(w.DataStore.get('users', ada).avatarPhoto, undefined, 'someone else’s profile changed');
  await w.AuthManager.logout();
  ok(!(await w.AuthManager.updateProfile({ avatarPhoto: PHOTO })).ok, 'saved a photo while signed out');
});

await test('SEC-18 cloud profile fields, photo size and format match firestore.rules', async () => {
  const w = newWorld();
  const rules = root('firestore.rules');
  const list = s => s.match(/'([^']+)'/g).map(q => q.slice(1, -1));
  const allowed = list(rules.match(/match \/users\/\{userId\}[\s\S]*?keys\(\)\.hasOnly\(\[([^\]]*)\]\)/)[1]);
  const written = list(root('js/cloud.js').match(/PROFILE_FIELDS = \[([^\]]*)\]/)[1]);
  eq(written, allowed, 'cloud.js writes other profile fields than the rules allow');
  ok(allowed.includes('avatarPhoto'), 'the photo is not a profile field');
  ok(/match \/users\/\{userId\}[\s\S]*?isPhotoOrNull\(request\.resource\.data\.get\('avatarPhoto', null\)\)[\s\S]*?match \/handles/.test(rules),
    'the users rule does not check the photo');
  const fn = rules.match(/function isPhotoOrNull\(v\) \{([\s\S]*?)\n {4}\}/)[1];
  ok(fn.includes(`v.size() <= ${w.Utils.AVATAR_PHOTO_MAX}`), 'the rules allow a different photo size than the client');
  const ruleRe = new RegExp(fn.match(/matches\('([^']+)'\)/)[1].replace(/\\\\/g, '\\')); // rules strings escape backslashes
  const samples = [PHOTO, 'data:image/jpeg;base64,QUJD', 'data:image/webp;base64,QUJD==', ...NOT_PHOTOS.slice(1)];
  samples.forEach(v => eq(ruleRe.test(v), w.Utils.isAvatarPhoto(v), `client and rules disagree on ${JSON.stringify(v.slice(0, 40))}`));
});

await test('SEC-19 a photo never becomes markup; forged ones are never shown', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const me = w.AuthManager.getProfile();
  const created = fakeDom(w);
  // Values that reached a profile some other way: old data, a modified client, edited local storage.
  for (const forged of [...NOT_PHOTOS, 'data:image/png;base64,QUJD"><img src=x onerror=alert(1)>', 42]) {
    w.DataStore.update('users', me.id, { avatarPhoto: forged });
    const html = w.Utils.avatar(me.id, me.name);
    ok(!/data-avatar-of|data:|<img|onerror|javascript|evil/i.test(html), `forged photo reached the markup: ${html.slice(0, 90)}`);
    eq(w.Utils.photoOf(me.id), null, 'a forged photo counts as a photo');
    const el = new FakeElement('div', { dataset: { avatarOf: me.id } });
    w.Utils.paintAvatars(el);
    w.Utils.paintAvatar(el, forged);
    eq([el.children.length, el.classList.contains('has-photo')], [0, false], `forged photo painted: ${String(forged).slice(0, 40)}`);
  }
  eq(created.length, 0, 'an image element was created for a forged photo');

  w.DataStore.update('users', me.id, { avatarPhoto: PHOTO });
  const html = w.Utils.avatar(me.id, me.name);
  ok(html.includes(` data-avatar-of="${me.id}"`), 'the avatar is not marked for its photo');
  ok(!/data:|base64|<img|src=/.test(html), 'the photo was written into the HTML');
  const el = new FakeElement('div', { dataset: { avatarOf: me.id } }); // its innerHTML throws
  w.Utils.paintAvatars(el);
  const [img] = el.children;
  eq([el.children.length, img.tagName, img.src, img.alt, el.classList.contains('has-photo')], [1, 'IMG', PHOTO, '', true]);
  w.Utils.paintAvatars(el);
  eq(el.children.length, 1, 'painting again stacked a second image');
  img.dispatch('error');
  eq([el.children.length, el.classList.contains('has-photo')], [0, false], 'a broken image hides the initials');
});

await test('SEC-20 only real JPEG / PNG / WebP files are read: checked by type, size and first bytes before decoding', async () => {
  const w = newWorld();
  const P = w.ProfilePhoto;
  eq(['jpeg', 'png', 'webp'].map(k => P.sniff(MAGIC[k])), ['image/jpeg', 'image/png', 'image/webp']);
  ['gif', 'svg', 'html', 'riffWave'].forEach(k => eq(P.sniff(MAGIC[k]), null, `${k} looked like an image`));
  eq(P.sniff([]), null);

  const log = fakeImaging(w);
  const refused = [
    [imageFile(MAGIC.svg, 'image/svg+xml'), /^Choose a JPEG, PNG or WebP/],
    [imageFile(MAGIC.gif, 'image/gif'), /^Choose a JPEG, PNG or WebP/],
    [imageFile(MAGIC.html, 'text/html'), /^Choose a JPEG, PNG or WebP/],
    [imageFile(MAGIC.png, ''), /^Choose a JPEG, PNG or WebP/],
    [imageFile(MAGIC.svg, 'image/png'), /not a JPEG, PNG or WebP/],      // an SVG renamed to .png
    [imageFile(MAGIC.html, 'image/jpeg'), /not a JPEG, PNG or WebP/],
    [imageFile(MAGIC.riffWave, 'image/webp'), /not a JPEG, PNG or WebP/], // RIFF, but audio
    [imageFile(MAGIC.jpeg, 'image/jpeg', P.MAX_FILE_BYTES + 1), /10 MB/],
    [null, /^Choose an image/],
    ['data:image/png;base64,QUJD', /^Choose an image/]
  ];
  for (const [file, msg] of refused) {
    const r = await P.prepare(file);
    ok(!r.ok && msg.test(r.msg), `wrongly accepted, or unclear message: ${r.msg}`);
  }
  eq([log.decoded.length, log.encodes.length], [0, 0], 'a refused file was decoded');
  ok((await P.prepare(imageFile(MAGIC.jpeg, 'image/jpeg', P.MAX_FILE_BYTES))).ok, 'a 10 MB JPEG was refused');

  fakeImaging(w, { bitmap: new Error('not an image after all') });
  const broken = await P.prepare(imageFile(MAGIC.png, 'image/png'));
  ok(!broken.ok && /could not be read/.test(broken.msg), 'an undecodable file was accepted');
  const huge = fakeImaging(w, { bitmap: { width: 10000, height: 5000 } });
  const bomb = await P.prepare(imageFile(MAGIC.png, 'image/png'));
  ok(!bomb.ok && /too large/.test(bomb.msg) && huge.closed === 1, 'a 50-megapixel image was drawn');
});

/* ═════════ S8. Comments in the cloud ═════════ */
group('S8. Comments in the cloud');

await test('SEC-26 comment limits match firestore.rules; the server\'s answer decides whether a comment is saved', async () => {
  const rule = root('firestore.rules').slice(root('firestore.rules').indexOf('match /comments/')).match(/'text', ''\), (\d+)\)/)[1];
  const w = newWorld();
  eq([String(w.TaskManager.COMMENT_MAX), root('index.html').match(/id="promptInput"[^>]*maxlength="(\d+)"/)[1]], [rule, rule]);

  const answers = [];
  const sdk = {
    'firebase-app': { initializeApp: () => ({}) },
    'firebase-auth': { initializeAuth: () => ({}) },
    'firebase-firestore': {
      initializeFirestore: () => ({}), doc: (_db, ...path) => path.join('/'),
      setDoc: path => new Promise((done, fail) => answers.push({ path, done, fail }))
    }
  };
  await w.run('CloudBackend').start({ config: { apiKey: 'not-a-real-key', projectId: 'demo-vertex', appId: '1:1:web:1' }, emulator: false }, async name => sdk[name]);
  w.DataStore.init(w.run('CloudBackend').adapter);
  const reported = [];
  w.run('CloudBackend').adapter.onError(m => reported.push(m));
  const add = commentId => { w.DataStore.insert('comments', { id: commentId, projectId: 'p1', taskId: 't1', text: 'Hi' }); return w.DataStore.saved('comments', commentId); };

  const first = add('c1');
  let state = 'waiting';
  first.then(v => { state = v; });
  await new Promise(r => setTimeout(r, 20));
  eq(state, 'waiting', 'called saved before the server answered');
  answers[0].done();
  eq([await first, w.DataStore.saved('comments', 'c1')], [true, true]);

  const warn = w.run('console').warn;
  w.run('console').warn = () => {};
  try {
    const second = add('c2');
    answers[1].fail(Object.assign(new Error('refused'), { code: 'permission-denied' }));
    eq(await second, false);
    eq([reported.length, w.run('CloudBackend').adapter.load('comments').map(c => c.id)], [1, ['c1']], 'a refused comment is still shown');
  } finally { w.run('console').warn = warn; }
});

/* ═════════ S9. Deleting in the cloud ═════════ */
group('S9. Deleting in the cloud');

const cloudTick = () => new Promise(r => setTimeout(r, 15));
/**
 * Pia in cloud mode with a stand-in Firestore: the test decides when each live query answers
 * (emit) and what the server says to each delete. Her board b1 is loaded, its tasks are not.
 */
async function cloudPia(storage) {
  const w = newWorld({ extra: ['desktop/web/widget-feed.js'], ...(storage ? { storage } : {}) });
  const queries = new Map();
  const deletes = [];
  const sdk = {
    'firebase-app': { initializeApp: () => ({}) },
    'firebase-auth': { initializeAuth: () => ({}) },
    'firebase-firestore': {
      initializeFirestore: () => ({}), doc: (_db, ...path) => path.join('/'), collection: (_db, ...path) => path.join('/'),
      where: (...w) => w.join(' '), query: (path, ...by) => `${path}?${by.join('&')}`,
      onSnapshot: (target, _options, next, error) => { queries.set(target, { next, error }); return () => queries.delete(target); },
      setDoc: async () => {}, deleteDoc: path => new Promise((done, fail) => deletes.push({ path, done, fail }))
    }
  };
  const emit = (target, docs, { fromCache = false } = {}) => queries.get(target).next({
    metadata: { fromCache }, docs: docs.map(d => ({ id: d.id, data: () => d, metadata: { hasPendingWrites: false } }))
  });
  const cloud = w.run('CloudBackend');
  await cloud.start({ config: {}, emulator: false }, async name => sdk[name]);
  w.Backend.setActive('cloud');
  w.DataStore.init(cloud.adapter);
  const connected = cloud.adapter.connect('pia');
  await cloudTick();
  emit('projects?ownerId == pia', [{ id: 'b1', scope: 'personal', orgId: null, ownerId: 'pia', name: 'Mine', createdAt: '2026-12-01' }]);
  await cloudTick(); // the board's own queries start here, before sign-in is finished
  ['members?userId == pia', 'projects?memberIds array-contains pia', 'plans?userId == pia', 'notifications?recipientId == pia', 'invites?targetUserId == pia', 'invites?createdBy == pia']
    .forEach(q => emit(q, []));
  queries.get('prefs/pia').next({ metadata: { fromCache: false }, exists: () => false });
  const profile = user => queries.get(`users/${user.id}`).next({ metadata: { fromCache: false, hasPendingWrites: false }, id: user.id, exists: () => true, data: () => user });
  profile({ id: 'pia', name: 'Pia', handle: 'pia.p', createdAt: '2026-12-01' });
  await Promise.race([connected, cloudTick()]);
  w.AuthManager.setCloudUser({ uid: 'pia', email: 'pia@t.io' });
  const checkNow = async () => { w.NotificationManager.startReminderChecker(); w.NotificationManager.stopReminderChecker(); await cloudTick(); };
  const waiting = () => w.storage.getItem('vertex_trash:pia') !== null;
  return { w, emit, profile, queries, deletes, checkNow, waiting };
}
const TRIP = { id: 't1', projectId: 'b1', orgId: null, scope: 'personal', title: 'Plan trip', status: 'todo', priority: 'medium', assigneeIds: ['pia'], createdBy: 'pia', dueDate: '', reminder: '', createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z' };
const load = (p, tasks, how) => { p.emit('projects/b1/tasks', tasks, how); p.emit('projects/b1/comments', [], how); return cloudTick(); };
/** She deletes the task and closes the tab; the server never hears about it. */
async function closedTooEarly() {
  const p = await cloudPia();
  await load(p, [TRIP]);
  p.w.TaskManager.deleteTask('t1');
  p.w.fire('pagehide');
  await cloudTick();
  ok(p.deletes.length === 1 && p.waiting(), 'the delete was forgotten before the server answered');
  return p.w.storage;
}

await test('SEC-27 a delete the server never heard of is remembered until the tasks are loaded, then finished', async () => {
  const p = await cloudPia(await closedTooEarly());
  await p.checkNow();
  ok(p.waiting(), 'forgotten before the tasks were loaded');
  await load(p, [], { fromCache: true }); // offline start: "no tasks" from an empty cache proves nothing
  await p.checkNow();
  ok(p.waiting(), 'forgotten because of an empty cache');
  await load(p, [TRIP]);
  eq(p.w.TaskManager.getById('t1'), null, 'the deleted task is back');
  await p.checkNow();
  eq(p.deletes.map(d => d.path), ['projects/b1/tasks/t1']);
  await p.checkNow();
  ok(p.waiting() && p.deletes.length === 1, 'forgotten, or sent twice, while the server has not answered');
  p.deletes[0].done();
  await load(p, []);
  await p.checkNow();
  eq([p.waiting(), p.w.TaskManager.getById('t1')], [false, null]);
});

await test('SEC-28 the same delete is dropped when the task was edited on another device meanwhile', async () => {
  const p = await cloudPia(await closedTooEarly());
  await load(p, [{ ...TRIP, title: 'Plan trip to Rome', updatedAt: '2026-12-24T10:00:00.000Z' }]);
  await p.checkNow();
  eq([p.deletes.length, p.waiting(), p.w.TaskManager.getById('t1')?.title], [0, false, 'Plan trip to Rome']);
});

await test('SEC-29 it is also dropped when another device already deleted the task or its board, and a refused delete shows the task again', async () => {
  const gone = await cloudPia(await closedTooEarly());
  await load(gone, []);
  await gone.checkNow();
  eq([gone.waiting(), gone.deletes.length], [false, 0], 'already deleted elsewhere');
  const noBoard = await cloudPia(await closedTooEarly());
  noBoard.emit('projects?ownerId == pia', []);
  await cloudTick();
  await noBoard.checkNow();
  eq([noBoard.waiting(), noBoard.deletes.length], [false, 0], 'its board is gone');

  const p = await cloudPia(await closedTooEarly());
  const warn = p.w.run('console').warn;
  p.w.run('console').warn = () => {};
  await load(p, [TRIP]);
  await p.checkNow();
  await load(p, []); // Firestore takes it out at once, and puts it back when the server refuses
  p.deletes[0].fail(Object.assign(new Error('refused'), { code: 'permission-denied' }));
  await load(p, [TRIP]);
  p.w.run('console').warn = warn;
  eq([p.waiting(), !!p.w.TaskManager.getById('t1')], [false, true]);
});

await test('SEC-38 in the cloud only your newest 100 notifications are kept; one your other device deleted first is no error', async () => {
  const p = await cloudPia();
  const notes = Array.from({ length: 130 }, (_, i) => ({
    id: `n${i}`, recipientId: 'pia', actorId: 'zed', actorName: 'Zed', type: 'info', text: 'hi', taskTitle: '', detail: '', read: false,
    createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString()
  }));
  p.emit('notifications?recipientId == pia', notes);
  await cloudTick();
  await p.checkNow();
  eq(p.deletes.map(d => d.path).sort(), notes.slice(0, 30).map(n => `notifications/${n.id}`).sort(), 'not the 30 oldest');
  eq(p.w.NotificationManager.mine().length, 100);

  const reported = [];
  p.w.run('CloudBackend').adapter.onError(m => reported.push(m));
  const warn = p.w.run('console').warn;
  p.w.run('console').warn = () => {};
  p.deletes[0].fail(Object.assign(new Error('refused'), { code: 'permission-denied' }));
  await cloudTick();
  p.w.run('console').warn = warn;
  eq(reported, [], 'the person was told about it');
});

await test('SEC-39 a board is not deleted before its tasks have arrived, so none stays behind', async () => {
  const p = await cloudPia();
  const early = p.w.ProjectManager.deleteProject('b1');
  eq([early.ok, p.deletes.length, !!p.w.ProjectManager.getById('b1')], [false, 0, true]);
  ok(/still loading/.test(early.msg), early.msg);
  await load(p, [TRIP]);
  ok(p.w.ProjectManager.deleteProject('b1').ok, 'refused after loading');
  eq(p.deletes.map(d => d.path), ['projects/b1/tasks/t1', 'projects/b1']);
});

await test('SEC-40 only the profiles of people you share something with are asked for, one by one; odd ids are left out', async () => {
  const p = await cloudPia();
  const asked = () => [...p.queries.keys()].filter(q => String(q).startsWith('users')).sort();
  eq(asked(), ['users/pia'], 'more than her own profile at sign-in');
  p.emit('projects?memberIds array-contains pia', [{ id: 's1', scope: 'shared', orgId: null, ownerId: 'zed', name: 'Theirs', createdAt: '2026-12-01',
    members: [{ userId: 'pia', role: 'viewer' }, { userId: 'ann', role: 'editor' }], memberIds: ['pia', 'ann'], editorIds: ['ann'] }]);
  await cloudTick();
  eq(asked(), ['users/ann', 'users/pia', 'users/zed']);
  p.emit('projects/s1/tasks', [{ ...TRIP, id: 't2', projectId: 's1', scope: 'shared', createdBy: 'left', assigneeIds: ['ann', '../plans/x', 'a/b', '', 'x'.repeat(200)] }]);
  p.emit('projects/s1/comments', [{ id: 'c1', projectId: 's1', taskId: 't2', userId: 'gone', kind: 'comment', text: 'a', createdAt: 'x' }]);
  await cloudTick();
  eq(asked(), ['users/ann', 'users/gone', 'users/left', 'users/pia', 'users/zed']);
});

/* ═════════ S10. Broken documents from other people ═════════ */
group('S10. Broken documents from other people');

const JUNK = [5, null, true, { a: 1 }, [null, 7, { b: 2 }], '<img src=x onerror=alert(1)>', undefined];
/** Pia's own board with one task, beside a shared board of a stranger: send() is what the server says about the stranger's documents. */
async function besideStranger() {
  const p = await cloudPia();
  await load(p, [{ ...TRIP, dueDate: p.w.Utils.dayStr() }]);
  const send = ({ board = {}, task = {}, comment = {}, note = {}, invite = {}, user = {} } = {}) => {
    const aNote = { recipientId: 'pia', actorId: 'zed', actorName: 'Zed', type: 'info', text: 'hi', taskTitle: '', detail: '', read: false, createdAt: '2026-12-02' };
    const anInvite = { type: 'project', projectId: 's9', targetUserId: 'pia', status: 'pending', revoked: false, expiresAtMs: Date.now() + 86400000, createdBy: 'zed', role: 'viewer', targetName: 'X', inviterName: 'Zed', createdAt: '2026-12-02' };
    p.emit('projects?memberIds array-contains pia', [{ id: 's1', scope: 'shared', orgId: null, ownerId: 'zed', name: 'Theirs', color: '#0984e3', createdAt: '2026-12-01',
      members: [{ userId: 'pia', role: 'editor', addedAt: 'x' }], memberIds: ['pia'], editorIds: ['pia'], ...board }]);
    p.emit('notifications?recipientId == pia', [{ id: 'n1', ...aNote, ...note }, { id: 'n2', ...aNote }]);
    p.emit('invites?targetUserId == pia', [{ id: 'i1', ...anInvite, ...invite }, { id: 'i2', ...anInvite }]);
    return () => {
      p.profile({ id: 'zed', name: 'Zed', handle: 'zed.z', createdAt: '2026-12-01', ...user });
      p.emit('projects/s1/tasks', [{ ...TRIP, id: 't2', projectId: 's1', scope: 'shared', title: 'Bent', createdBy: 'zed', ...task }, { ...TRIP, id: 't3', projectId: 's1', scope: 'shared', title: 'Sound', createdBy: 'zed' }]);
      p.emit('projects/s1/comments', [{ id: 'c1', projectId: 's1', taskId: 't2', userId: 'zed', kind: 'comment', text: 'a', createdAt: 'x', ...comment }, { id: 'c2', projectId: 's1', taskId: 't2', userId: 'zed', kind: 'comment', text: 'b', createdAt: 'y' }]);
    };
  };
  const tasks = send();
  await cloudTick(); // the board's own queries start here
  tasks();
  return { w: p.w, send: parts => send(parts)() };
}
/** Everything that reads those documents on an ordinary day; returns what broke. */
function daily(w) {
  const broken = [];
  const step = (name, code) => { try { w.run(code); } catch (e) { broken.push(`${name}: ${e.message}`); } };
  step('sidebar', `ProjectManager.getVisible().map(p => [p.name.length, ProjectManager.membersOf(p).map(m => OrgManager.userName(m.userId)), ProjectManager.roleOf(p)]).length`);
  step('tasks', `TaskManager.getVisible().filter(t => TaskManager.isOverdue(t)).length`);
  step('board', `['created', 'updated', 'title', 'due', 'priority'].map(s => BoardRenderer.arrange(TaskManager.getByProject('s1'), { search: 'e', sort: s })).length`);
  step('comments', `TaskManager.getComments('t2').map(c => Utils.esc(c.text)).join('')`);
  step('plan', `PersonalPlanner.plannableTasks().length`);
  step('search', `Palette.search('trip').length`);
  step('bell', `NotificationManager.mine().length`);
  step('invitations', `InviteManager.pendingFor().map(i => InviteManager.describe(i).text).length`);
  step('backup', `JSON.stringify(Backup.everything()).length`);
  step('widget', `JSON.stringify(WidgetFeed.build()).length`);
  return broken;
}

await test('SEC-36 a broken field in someone else\'s document never stops your own page from working', async () => {
  const fields = {
    board: ['name', 'description', 'color', 'createdAt', 'members', 'memberIds', 'editorIds'],
    task: ['title', 'description', 'status', 'priority', 'assigneeIds', 'labels', 'dueDate', 'reminder', 'repeat', 'createdAt', 'updatedAt', 'completedAt', 'parentTaskId', 'parentTitle', 'assignedBy', 'revisionCount'],
    comment: ['text', 'kind', 'userId', 'createdAt'], user: ['name', 'handle', 'createdAt'],
    note: ['text', 'type', 'actorName', 'taskTitle', 'detail', 'taskId', 'link', 'createdAt'], invite: ['createdAt', 'targetName', 'inviterName', 'role', 'type']
  };
  const { w, send } = await besideStranger();
  eq(daily(w), [], 'broken before anything was');
  const broken = [];
  for (const [what, names] of Object.entries(fields)) for (const field of names) for (const value of JUNK) {
    send({ [what]: { [field]: value } });
    daily(w).forEach(b => broken.push(`${what}.${field} = ${JSON.stringify(value)} → ${b}`));
  }
  ok(!broken.length, `${broken.length} broken, for example: ${broken.slice(0, 4).join(' | ')}`);
});

await test('SEC-37 only the broken field is set aside: the rest of the document, and sound documents, stay as they are', async () => {
  const { w, send } = await besideStranger();
  send({ board: { members: [null, { userId: 'pia', role: 'editor', addedAt: 'x' }, { userId: 5 }, 'pia'] }, task: { dueDate: 5, assigneeIds: ['pia', 7, null], revisionCount: '<b>9</b>', description: 'Kept' } });
  eq(w.ProjectManager.getById('s1').members, [{ userId: 'pia', role: 'editor', addedAt: 'x' }]);
  const bent = w.TaskManager.getById('t2');
  eq([bent.title, bent.description, bent.dueDate, bent.assigneeIds, bent.revisionCount], ['Bent', 'Kept', '', ['pia'], 0]);
  const { projectId: _p, ...sound } = w.TaskManager.getById('t3');
  const { projectId: _q, ...sent } = { ...TRIP, id: 't3', scope: 'shared', title: 'Sound', createdBy: 'zed' };
  eq(sound, sent, 'a sound task was changed');
  ok(w.TaskManager.update('t2', { title: 'Mended' }).ok && w.TaskManager.getById('t2').title === 'Mended', 'it cannot be repaired');
});

/* ═════════ S7. App Check ═════════ */
group('S7. App Check');

/** Stand-in Firebase SDK that records what cloud mode starts, and in which order. */
function fakeSdk({ appCheck = true } = {}) {
  const calls = [];
  const modules = {
    'firebase-app': { initializeApp: config => { calls.push('app'); return { config }; } },
    'firebase-auth': {
      initializeAuth: () => { calls.push('auth'); return {}; },
      browserLocalPersistence: 'local', browserSessionPersistence: 'session',
      connectAuthEmulator: () => calls.push('auth emulator')
    },
    'firebase-firestore': {
      initializeFirestore: () => { calls.push('firestore'); return {}; },
      connectFirestoreEmulator: () => calls.push('firestore emulator')
    }
  };
  if (appCheck) modules['firebase-app-check'] = {
    ReCaptchaV3Provider: class { constructor(key) { this.kind = 'v3'; this.key = key; } },
    ReCaptchaEnterpriseProvider: class { constructor(key) { this.kind = 'enterprise'; this.key = key; } },
    initializeAppCheck: (app, options) => {
      calls.push(`app check ${options.provider.kind} ${options.provider.key} refresh=${options.isTokenAutoRefreshEnabled}`);
    }
  };
  const loaded = [];
  const load = async name => {
    loaded.push(name);
    if (!modules[name]) throw new Error(`could not load ${name}`);
    return modules[name];
  };
  return { calls, loaded, load };
}
const CONFIG = { apiKey: 'not-a-real-key', projectId: 'demo-vertex', appId: '1:1:web:1' };

await test('SEC-21 App Check starts before Auth and Firestore, with the configured reCAPTCHA key, and keeps its token fresh', async () => {
  for (const [provider, kind] of [['recaptcha-v3', 'v3'], ['recaptcha-enterprise', 'enterprise']]) {
    const w = newWorld();
    const sdk = fakeSdk();
    await w.run('CloudBackend').start({ config: CONFIG, emulator: false, appCheck: { provider, siteKey: 'site-key-1' } }, sdk.load);
    eq(sdk.calls, ['app', `app check ${kind} site-key-1 refresh=true`, 'auth', 'firestore'], `${provider}: wrong start-up order`);
  }
});

await test('SEC-22 without a site key, with an unknown provider or on the emulator, App Check stays off and cloud mode starts as before', async () => {
  const cases = [
    [{ config: CONFIG, emulator: false }, ['app', 'auth', 'firestore']],
    [{ config: CONFIG, emulator: false, appCheck: { provider: 'recaptcha-v3', siteKey: '' } }, ['app', 'auth', 'firestore']],
    [{ config: CONFIG, emulator: false, appCheck: { provider: 'captcha-of-my-own', siteKey: 'k' } }, ['app', 'auth', 'firestore']],
    [{ config: CONFIG, emulator: true, appCheck: { provider: 'recaptcha-v3', siteKey: 'k' } }, ['app', 'auth', 'firestore', 'auth emulator', 'firestore emulator']]
  ];
  for (const [settings, expected] of cases) {
    const w = newWorld();
    const sdk = fakeSdk();
    await w.run('CloudBackend').start(settings, sdk.load);
    eq(sdk.calls, expected, `${JSON.stringify(settings.appCheck)} emulator=${settings.emulator}`);
    ok(!sdk.loaded.includes('firebase-app-check'), 'the App Check SDK was loaded although App Check is off');
  }
});

await test('SEC-23 if App Check cannot load, cloud mode still starts (requests go without its token) and the console says why', async () => {
  const w = newWorld();
  const sdk = fakeSdk({ appCheck: false });
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    await w.run('CloudBackend').start({ config: CONFIG, emulator: false, appCheck: { provider: 'recaptcha-v3', siteKey: 'k' } }, sdk.load);
  } finally {
    console.warn = warn;
  }
  eq(sdk.calls, ['app', 'auth', 'firestore']);
  ok(warnings.some(m => /App Check/.test(m)), 'no console warning about App Check');
});

await test('SEC-24 settings: cloud mode gets the config\'s App Check entry, the emulator gets none; firebase-config.js has the entry', async () => {
  const w = newWorld();
  const shipped = w.run('window.VERTEX_FIREBASE.appCheck');
  ok(shipped && typeof shipped.siteKey === 'string' && ['recaptcha-v3', 'recaptcha-enterprise'].includes(shipped.provider),
    'js/firebase-config.js has no appCheck { provider, siteKey } entry');
  w.run(`window.VERTEX_FIREBASE = { config: ${JSON.stringify(CONFIG)}, appCheck: { provider: 'recaptcha-enterprise', siteKey: 'k1' } }`);
  eq(w.Backend.firebaseSettings().appCheck, { provider: 'recaptcha-enterprise', siteKey: 'k1' });
  w.run(`sessionStorage.setItem('vertex_emulator', '1')`);
  eq(w.Backend.firebaseSettings().appCheck, null, 'the emulator must not run App Check');
});

await test('SEC-25 CSP: reCAPTCHA only under /recaptcha/ (script, frames and its reports), and App Check\'s token endpoint; no broader Google hosts', async () => {
  for (const [name, csp] of [['vercel.json', headerMap(vercel.headers[0].headers)['content-security-policy']],
    ['firebase.json', headerMap(firebase.hosting.headers[0].headers)['content-security-policy']]]) {
    const dir = Object.fromEntries(csp.split(';').map(s => s.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
    ok(dir['script-src'].includes('https://www.google.com/recaptcha/'), `${name}: reCAPTCHA script blocked`);
    ok(dir['frame-src'].includes('https://www.google.com/recaptcha/') && dir['frame-src'].includes('https://recaptcha.google.com/recaptcha/'), `${name}: reCAPTCHA frames blocked`);
    ok(dir['connect-src'].includes('https://content-firebaseappcheck.googleapis.com'), `${name}: App Check token exchange blocked`);
    ok(dir['connect-src'].includes('https://www.google.com/recaptcha/'), `${name}: reCAPTCHA cannot report back from the page`);
    const all = Object.values(dir).flat();
    ok(!all.includes('https://www.google.com') && !all.includes('https://recaptcha.google.com'), `${name}: all of www.google.com is allowed, not just /recaptcha/`);
    ok(!all.some(s => s.includes('*')), `${name}: wildcard source`);
  }
});

/* ═════════ S10. Backup ═════════ */
group('S10. Backup');

await test('SEC-30 a backup holds only what you may see: no one else\'s tasks, boards, plans, emails, passwords or invite codes', async () => {
  const w = newWorld();
  const { orgId } = await signUp(w, 'Olga Owner', 'olga@t.io', { mode: 'create', orgName: 'Acme' });
  const code = w.OrgManager.createInvite(orgId, { role: 'employee' }).invite.code;
  const site = w.ProjectManager.create({ name: 'Website', scope: 'org', orgId }).project;
  const secret = w.ProjectManager.create({ name: 'Olga private', scope: 'personal' }).project;
  const own = w.TaskManager.create({ projectId: secret.id, title: 'Olga secret task' }).task;
  w.PersonalPlanner.addTaskToDay(own.id, '2027-01-05', 9, { silent: true });
  await signUp(w, 'Can Employee', 'can@t.io', { mode: 'join', inviteCode: code });
  await as(w, 'olga@t.io');
  const hidden = w.TaskManager.create({ projectId: site.id, title: 'Salary review', assigneeIds: [id(w, 'olga.owner')] }).task;
  w.TaskManager.addComment(hidden.id, 'Not for Can');
  w.TaskManager.create({ projectId: site.id, title: 'For Can', assigneeIds: [id(w, 'can.employee')] });
  await as(w, 'can@t.io');
  const mine = w.ProjectManager.create({ name: 'Can board', scope: 'personal' }).project;
  w.DataStore.update('projects', mine.id, { joinInviteId: 'PJ-SECR-CODE' });
  const r = w.Backup.everything();
  const text = JSON.stringify(r.data);
  eq(r.data.boards.map(b => [b.name, b.tasks.map(t => t.title)]), [['Can board', []], ['Website', ['For Can']]]);
  eq(r.data.plans, []);
  for (const word of ['Salary review', 'Not for Can', 'Olga private', 'Olga secret', '@t.io', 'passwordHash', 'salt', code, 'PJ-SECR-CODE', 'visibleTo', 'avatarPhoto']) {
    ok(!text.includes(word), `the backup contains "${word}"`);
  }
  ok(!w.Backup.board(site.id).text.includes('Salary review'), 'the table shows a hidden task');
  eq([w.Backup.board(secret.id).ok, w.Backup.board('nope').ok], [false, false], 'someone else\'s board was saved');
  await w.AuthManager.logout();
  eq([w.Backup.everything().ok, w.Backup.board(mine.id).ok], [false, false], 'signed out');
});

await test('SEC-31 text from other people cannot become a formula when the table is opened in Excel', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const board = w.ProjectManager.create({ name: 'Mine', scope: 'personal' }).project;
  const evil = ['=HYPERLINK("http://x.test","Open")', '+1+1', '-2+3', '@SUM(A1)', '=1+1\t=2+2'];
  evil.forEach(title => w.TaskManager.create({ projectId: board.id, title, description: title }));
  const cells = w.Backup.rows(board.id).flat();
  ok(cells.every(c => !/^[=+\-@\t\r]/.test(c)), 'a cell starts like a formula');
  evil.forEach(title => eq(cells.filter(c => c === "'" + title).length, 2, title));
  eq(w.Backup.table([["a'b", 'x"\ty\nz']]), 'a\'b\t"x""\ty\nz"', 'cells are not quoted');
});

/* ═════════ S11. Links in text ═════════ */
group('S11. Links in text');

await test('SEC-32 a text from someone else can only make plain http(s) links: no script, no markup, no disguised address', async () => {
  const w = newWorld();
  const hostile = [
    'javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x', 'file:///C:/Windows', 'ms-settings:privacy', '//evil.test',
    'https://google.com@evil.test/login', 'https://user:pass@evil.test', // the part before @ is not the site
    'https://a.test/"onmouseover="alert(1)', "https://a.test/'onclick='x", 'https://a.test/<img src=x onerror=alert(1)>',
    'https://a.test/\u202Emoc.elgoog', 'https://a.test\u200B.evil.test', 'www.a.test/"><script>x</script>', 'https://a.test/&quot;onx=1',
    '<img src=x onerror=alert(1)> https://a.test', '<b>https://a.test</b><i>https://b.test</i>' // markup before and between links
  ];
  for (const text of hostile) {
    const html = w.Utils.linkText(text);
    const tags = html.match(/<[^>]*>/g) || [];
    ok(tags.every(t => t === '</a>' || /^<a class="text-link" href="https?:\/\/[^"<>\s]+" target="_blank" rel="noopener noreferrer">$/.test(t)), `${text} → ${html}`);
    eq(html.replace(/<a [^>]*>|<\/a>/g, ''), w.Utils.esc(text), 'the text itself changed');
  }
  for (const text of hostile.slice(0, 8)) ok(!w.Utils.linkText(text).includes('<a '), `${text} became a link`);
  // The link goes where its text says: nothing invisible or direction-changing inside.
  ok(!/<a [^>]*>[^<]*[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/.test(hostile.map(t => w.Utils.linkText(t)).join('')), 'an invisible character is inside a link');
});

await test('SEC-33 a text made to be slow to read is still handled at once', async () => {
  const w = newWorld();
  const start = Date.now();
  for (const text of ['https://a.test/' + ')'.repeat(200000), 'www.'.repeat(50000), 'https://'.repeat(25000), 'https://a.test/' + '('.repeat(100000) + ')'.repeat(100000), 'h'.repeat(200000)]) w.Utils.linkText(text);
  ok(Date.now() - start < 2000, `took ${Date.now() - start} ms`);
});

/* ═════════ S12. Handover notes ═════════ */
group('S12. Handover notes');

await test('SEC-34 a handover note tells nothing about your plan, and no one without the task can read it', async () => {
  const { w, project } = await company();
  const task = w.TaskManager.create({ projectId: project.id, title: 'Payroll', assigneeIds: [id(w, 'mert.manager')] }).task;
  await as(w, 'mert@t.io');
  w.PersonalPlanner.addTaskToDay(task.id, w.Utils.dayStr(), 17, { silent: true });
  await w.PersonalPlanner.leaveNotes([{ taskId: task.id, text: '<img src=x onerror=alert(1)> done' }]);
  const note = w.DataStore.find('comments', c => c.kind === 'handover')[0];
  eq(Object.keys(note).sort(), ['createdAt', 'id', 'kind', 'projectId', 'taskId', 'text', 'userId', 'visibleTo']);
  ok(!note.visibleTo.includes(id(w, 'can.employee')), 'Can may read a note on a task Can cannot see');
  ok(!w.DataStore.find('notifications', n => n.recipientId === id(w, 'can.employee') && n.taskId === task.id).length, 'Can was told');
  const sent = JSON.stringify(w.DataStore.find('notifications', n => n.taskId === task.id));
  ok(!/17:00|"hour"|blocks/.test(sent), 'the plan is in the notification');
  await as(w, 'can@t.io');
  ok(!w.TaskManager.addHandover(task.id, 'x').ok, 'Can wrote on a task Can cannot see');
});

await test('SEC-35 a repetition written by someone else\'s client cannot freeze the page, choose a path, or overwrite a task', async () => {
  const w = newWorld();
  await signUp(w, 'Ada Lovelace', 'ada@t.io');
  const T = w.TaskManager;
  const project = w.ProjectManager.create({ name: 'Home' }).project;
  const today = w.Utils.dayStr();
  const other = T.create({ projectId: project.id, title: 'Mine', dueDate: today }).task;
  const forged = fields => {
    const task = T.create({ projectId: project.id, title: 'Forged', dueDate: today, repeat: 'weekly' }).task;
    w.DataStore.update('tasks', task.id, fields);
    const before = new Set(T.getAll().map(t => t.id));
    ok(T.moveTask(task.id, 'done').ok, JSON.stringify(fields));
    return T.getAll().filter(t => !before.has(t.id));
  };
  for (const repeat of ['constructor', '__proto__', 'toString', 7, { a: 1 }, null]) eq(forged({ repeat }).length, 0, String(repeat));
  for (const dueDate of ['soon', 20270101, { a: 1 }, '275760-12-31']) eq(forged({ dueDate }).length, 0, String(dueDate));
  const start = Date.now();
  for (const repeat of ['daily', 'weekdays', 'weekly', 'monthly']) ok(forged({ repeat, dueDate: '0100-01-01' })[0].dueDate >= today, repeat);
  ok(Date.now() - start < 1000, 'a very old date froze the page');
  for (const repeatDay of ['x', -5, 99, 1.5, {}]) ok(/^\d{4}-\d{2}-\d{2}$/.test(forged({ repeat: 'monthly', repeatDay })[0].dueDate), String(repeatDay));
  for (const repeatOf of ['../../users/x', 'a/b/c', 'x'.repeat(5000), {}, '']) {
    const [next] = forged({ repeatOf });
    ok(/^[\w-]{1,120}$/.test(next.id), next.id.slice(0, 40));
  }
  // An id that is already taken by another task never replaces that task.
  const taken = `victim_${w.Utils.addDays(today, 7)}`;
  w.DataStore.insert('tasks', { ...other, id: taken, title: 'Victim' });
  eq(forged({ repeatOf: 'victim' }).length, 1);
  eq(T.getById(taken).title, 'Victim');
});

process.exit(summary() ? 1 : 0);
