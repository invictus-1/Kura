// Kura's pages in every language, in a browser nobody sees: node dev/languages.mjs [folder for pictures] [languages]
// Says what is cut off, wraps in a button or lies over something else. Needs dev/serve.py. "long" is made up, 40 % longer.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
const [folder, which] = process.argv.slice(2), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LANGS = which ? which.split(',') : ['en', 'de', 'es', 'ru', 'zh', 'ja', 'ko', 'long'];
const PICTURES = ['de', 'ru', 'ja', 'zh', 'ko', 'es'];
setTimeout(() => { console.log('took too long'); edge.kill(); process.exit(1); }, 280000).unref();
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--mute-audio', `--user-data-dir=${mkdtempSync(`${tmpdir()}/kura-languages-`)}`, '--remote-debugging-port=9392', 'about:blank']);
let t;
for (let i = 0; i < 300 && !t; i++) { await sleep(100); t = await fetch('http://127.0.0.1:9392/json').then((r) => r.json()).then((l) => l.find((x) => x.type === 'page')).catch(() => null); }
const ws = new WebSocket(t.webSocketDebuggerUrl), open = new Map();
await new Promise((r) => { ws.onopen = r; });
let n = 0;
ws.onmessage = (m) => { const d = JSON.parse(m.data); open.get(d.id)?.(d.result ?? d); };
const cdp = (method, params = {}) => new Promise((r) => { open.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (expression) => { const r = await cdp('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression }); if (r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.exception?.description}`); return r.result?.value; };

/** Runs in the page. */
const look = () => {
  const wrong = [], seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const lines = (e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((x) => x.width > 1 && x.height > 6).map((x) => Math.round((x.top + x.bottom) / 14))).size; };
  const name = (e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}.${String(e.className?.baseVal ?? e.className).replaceAll(' ', '.')} "${(e.textContent || e.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 60)}"`;
  const mine = '.kr-card__title, .kr-row__title, .spine, .blank, .lib b, .kr-card, .tag, .data, .hero__text h1, .where b, .box, .stand'; // names of games end in …
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('svg, #scene, .themes svg') || !seen(e) || e.closest(mine)) continue;
    const s = getComputedStyle(e);
    if (e.children.length === 0 && /hidden|clip/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1) wrong.push(`cut off: ${name(e)}`);
    if (e.matches('button:not(.swatch):not(.lib), .kr-badge, .kr-row__cell, .lib span') && (e.scrollWidth > e.clientWidth + 1 || (lines(e) > 1 && !e.querySelector('svg')) )) wrong.push(`too long for its button: ${name(e)}`);
    if (e.matches('input[placeholder]') && !e.value) { const c = new OffscreenCanvas(1, 1).getContext('2d'); c.font = s.font; const w = c.measureText(e.placeholder).width; if (w > e.clientWidth && !(innerWidth < 1000 && e.title)) wrong.push(`cut off by ${Math.round(w - e.clientWidth)}: ${name(e)}`); }
  }
  for (const row of document.querySelectorAll('#bar, .row, .acts, .pair, .badges, .menu button, .kr-rail__row, .top, .options > *, #problems-list li > div')) {
    const kids = [...row.children].filter((k) => seen(k) && !k.matches('svg, i') );
    for (const [i, a] of kids.entries()) for (const b of kids.slice(i + 1)) {
      const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
      if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) wrong.push(`one over the other: ${name(a)} and ${name(b)}`);
    }
    if (seen(row) && row.scrollWidth > row.clientWidth + 1) wrong.push(`too wide: ${name(row)}`);
  }
  for (const e of document.querySelectorAll('.dialog, .menu, .notice, #detail, #rail, section, #page')) if (seen(e) && e.scrollWidth > e.clientWidth + 1) wrong.push(`too wide: ${name(e)}`);
  const w = innerWidth, out = document.querySelector('.menu')?.getBoundingClientRect();
  if (out && (out.right > w || out.left < 0)) wrong.push('a menu outside the window');
  return [...new Set(wrong)];
};

const PAGES = {
  home: ['index.html?calm&pics', ''],
  shelf: ['index.html?calm&pics&lib=all', 'S.set.sort = "played"; renderShelf(); select(S.games[1].path)'],
  list: ['index.html?calm&lib=all&view=list', ''],
  spines: ['index.html?calm&lib=all&view=spines', 'S.set.lib = "fresh"; renderShelf(); appMenu(900, 60)'],
  sure: ['index.html?calm&pics&lib=all', 'select(S.games[1].path); const b = document.querySelector("#detail .kr-btn--danger"); b.click(); b.scrollIntoView()'],
  menu: ['index.html?calm&pics&lib=all', 'gameMenu(500, 200, S.games[1])'],
  settings: ['index.html?calm&pics&removed', 'settingsDialog()'],
  'settings below': ['index.html?calm&pics&removed', 'settingsDialog(); document.querySelector(".dialog").scrollTop = 9999'],
  problems: ['index.html?calm&problems', 'problemsDialog()'],
  pictures: ['index.html?calm&pics', 'openImages(S.games[1].path).then(() => { S.img.sel = new Set([0, 1, 2]); markThumbs(); })'],
  export: ['index.html?calm&pics', 'openImages(S.games[1].path).then(() => { S.img.sel = new Set([0, 1, 2]); exportDialog(); })'],
  picture: ['index.html?calm&pics', 'openImages(S.games[1].path).then(() => lightbox(0))'],
  crashed: ['index.html?calm&crashed', ''],
  back: ['index.html?calm&crashed&shelf=locked', ''],
  'two shelves': ['index.html?calm&mixed', ''],
  first: ['index.html?calm&empty&pics', ''],
  removed: ['index.html?calm&lib=all', 'removeGame(S.games[0].path)'],
  setup: ['setup.html?', ''],
  'setup update': ['setup.html?existing', ''],
  'setup ready': ['setup.html?', 'document.getElementById("go").click(); new Promise((r) => setTimeout(r, 1900))'],
  uninstall: ['setup.html?mode=uninstall', ''],
};
let bad = 0;
await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
async function show(lang, page, theme, width = 1280, height = 820) {
  const [url, then] = PAGES[page], setup = url.startsWith('setup');
  await cdp('Emulation.setDeviceMetricsOverride', { width: setup ? 860 : width, height: setup ? 540 : height, deviceScaleFactor: 1, mobile: false });
  await js('window.old = true');
  await cdp('Page.navigate', { url: `http://localhost:4180/ui/${url}&lang=${lang}&theme=${theme}` });
  for (let i = 0; i < 100 && !(await js('!window.old && document.readyState === "complete" && !!(document.querySelector("#rail button, #two, .dialog, .hello") || document.querySelector("#title")?.textContent)').catch(() => false)); i++) await sleep(50);
  await js('document.fonts.ready.then(() => 1)');
  if (then) await js(`Promise.resolve((() => { ${then.includes(';') && !then.startsWith('openImages') ? then.replace(/;([^;]*)$/, '; return $1') : `return ${then}`} })()).then(() => 1)`);
  await sleep(120); await js('document.fonts.ready.then(() => 1)');
  for (const w of await js(`(${look})()`)) { bad++; console.log(`${lang} ${page} ${theme} ${width}: ${w}`); }
}
for (const lang of LANGS) for (const page of Object.keys(PAGES)) {
  await show(lang, page, 'night');
  if (folder && PICTURES.includes(lang)) writeFileSync(`${folder}/kura ${lang} ${page}.png`, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
}
// The smallest window, and every theme with its own titles.
for (const lang of LANGS.filter((l) => /en|de|ru|long/.test(l))) for (const page of ['home', 'shelf', 'settings', 'pictures', 'export', 'problems', 'first', 'two shelves']) await show(lang, page, 'night', 760, 480);
if (LANGS.some((l) => /ru|long/.test(l))) for (const theme of ['matsuri', 'showa', 'arcade', 'quest', 'matcha', 'sora', 'pocket', 'sumi', 'washi']) for (const page of ['home', 'setup', 'settings']) await show(LANGS.includes('long') ? 'long' : 'ru', page, theme);
console.log(bad ? `${bad} places` : 'nothing cut off');
cdp('Browser.close'); await sleep(400); process.exit(bad ? 1 : 0);
