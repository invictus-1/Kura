// Turns every cover in covers.html into dev/covers/<id>.jpg. Run dev/serve.py first.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
const out = new URL('./covers/', import.meta.url), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });
spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', `--user-data-dir=${mkdtempSync(`${tmpdir()}/kura-covers-`)}`, '--remote-debugging-port=9391', 'about:blank']);
let t;
for (let i = 0; i < 300 && !t; i++) { await sleep(100); t = await fetch('http://127.0.0.1:9391/json').then((r) => r.json()).then((l) => l.find((x) => x.type === 'page')).catch(() => null); }
const ws = new WebSocket(t.webSocketDebuggerUrl), open = new Map();
await new Promise((r) => { ws.onopen = r; });
let n = 0;
ws.onmessage = (m) => { const d = JSON.parse(m.data); open.get(d.id)?.(d.result); };
const cdp = (method, params = {}) => new Promise((r) => { open.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
await cdp('Emulation.setDeviceMetricsOverride', { width: 2640, height: 3400, deviceScaleFactor: 1, mobile: false });
await cdp('Page.navigate', { url: 'http://localhost:4180/dev/covers.html' });
await sleep(3500);
const { result } = await cdp('Runtime.evaluate', { returnByValue: true, expression: '({ boxes: [...document.querySelectorAll(".c")].map((c) => { const r = c.getBoundingClientRect(); return [c.id, r.x, r.y, r.width, r.height]; }), games: GAMES.map(([id, name, lib, engine]) => ({ id, name, lib, engine })) })' });
for (const [id, x, y, width, height] of result.value.boxes) writeFileSync(new URL(`${id}.jpg`, out), Buffer.from((await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 88, clip: { x, y, width, height, scale: 1 } })).data, 'base64'));
writeFileSync(new URL('games.js', out), `window.GAMES = ${JSON.stringify(result.value.games, null, 1)};\n`);
console.log(result.value.boxes.length, 'covers');
cdp('Browser.close'); await sleep(300); process.exit(0);
