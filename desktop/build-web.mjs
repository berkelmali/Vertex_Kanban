/*
 * Builds desktop/dist: the same web app that is deployed (index.html, css/, js/,
 * the logo) plus the desktop-only files from desktop/web/, which land in
 * dist/desktop/. The app window additionally loads the widget feed builder and
 * the desktop bridge; the deployed website never contains them.
 *   node build-web.mjs
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..');
const dist = join(here, 'dist');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
for (const item of ['css', 'js', 'logokanban.png']) cpSync(join(root, item), join(dist, item), { recursive: true });
cpSync(join(here, 'web'), join(dist, 'desktop'), { recursive: true });

const DESKTOP_SCRIPTS = ['desktop/widget-feed.js', 'desktop/bridge.js'];
const html = readFileSync(join(root, 'index.html'), 'utf8');
const anchor = '<script src="js/app.js"></script>';
if (!html.includes(anchor)) throw new Error(`index.html no longer loads ${anchor}`);
const tags = DESKTOP_SCRIPTS.map(src => `\n  <script src="${src}"></script>`).join('');
const style = '  <link rel="stylesheet" href="desktop/desktop.css">\n</head>';
if (!html.includes('</head>')) throw new Error('index.html has no </head>');
writeFileSync(join(dist, 'index.html'), html.replace(anchor, anchor + tags).replace('</head>', style));

for (const src of DESKTOP_SCRIPTS) if (!existsSync(join(dist, src))) throw new Error(`missing ${src}`);
console.log(`desktop/dist ready (${DESKTOP_SCRIPTS.length} desktop scripts added)`);
