// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

// The problem log (src-tauri/src/problems.rs) in the window: the Problems page, the notices at a start, and errors in
// the page itself. Those are noted as a line and a column of Kura's own code, never with their text.
// Loaded before app.js, so errors there are noted too. What opens the page uses app.js's helpers.
'use strict';

/** The line and column where an error started, from its stack. The text in front is cut off first, and only places in
 *  Kura's own files count. */
function placeOf(error) {
  if (!(error instanceof Error) || typeof error.stack !== 'string' || !error.message) return [0, 0];
  const at = error.stack.indexOf(error.message);
  if (at < 0) return [0, 0]; // can't tell the text from the places
  const n = (x) => (Number(x) < 1e9 ? Number(x) : 0);
  for (const call of error.stack.slice(at + error.message.length).split('\n').slice(1)) {
    const m = /^\s+at (?:.* \()?(https?:\/\/[^\s()]+?):(\d+):(\d+)\)?$/.exec(call);
    if (m && m[1].startsWith(`${location.origin}/`)) return [n(m[2]), n(m[3])];
  }
  return [0, 0];
}

/** Whether this is about the pictures inside a game. Its line would tell that someone was looking at some. */
function aboutPictures(error) {
  let looking = false;
  try { looking = S.mode === 'images'; } catch { /* Kura is still starting */ }
  return looking || String(error.stack).includes('/pictures.js:');
}

function watchPage(call) {
  let left = 40; // plenty to see what's wrong. An error on every frame mustn't keep Kura busy.
  const note = (error) => {
    // Something Kura stopped itself, such as the change to a new theme, isn't a problem.
    if (!(error instanceof Error) || error.name === 'AbortError' || aboutPictures(error) || left-- <= 0) return;
    const [line, column] = placeOf(error);
    call('page_problem', { line, column }).catch(() => {});
  };
  // Files that don't load, and the browser's remarks about measuring late, come without an error.
  addEventListener('error', (e) => note(e.error));
  // Anything else thrown is an answer from Kura's other half, which notes what is worth it.
  addEventListener('unhandledrejection', (e) => note(e.reason));
}
if (window.__TAURI__) watchPage(window.__TAURI__.core.invoke);

/** "2026-12-12 16:40" as "12 Dec 16:40". */
function noted(when) {
  const [y, m, d, h, min] = when.split(/\D/).map(Number);
  return `${new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

async function problemsDialog() {
  $('crashed').hidden = true;
  let report = '';
  const none = el('p', { id: 'problems-none' }), list = el('ul', { id: 'problems-list' }), text = el('pre', { id: 'problems-report', tabindex: 0, 'aria-labelledby': 'report-title' });
  const whole = el('div', { id: 'problems-whole' }, el('b', { id: 'report-title' }, 'Report'), el('p', {}, 'This is all that gets copied. Kura never sends it: paste it wherever you ask for help.'), text);
  const on = el('input', { id: 'problems-on', class: 'switch', type: 'checkbox', role: 'switch', onchange: () => change(invoke('record_problems', { on: on.checked }), '') });
  const keep = el('label', { id: 'problems-keep' }, el('span', {}, 'Keep a list of problems', el('small', {}, 'Turning it off also deletes the list')), on);
  const stuck = el('p', { id: 'problems-stuck', role: 'alert' }, 'That didn’t work, so nothing has changed. Another program may be using the file with the list. Wait a moment and try again.');
  stuck.hidden = true;
  const said = el('span', { id: 'problems-said', role: 'status' });
  const title = el('h2', { id: 'problems-title', tabindex: -1 }, 'Problems');
  const clear = el('button', { id: 'problems-clear', class: 'kr-btn', onclick: async () => {
    await change(invoke('clear_problems'), 'Deleted.');
    if (clear.hidden) title.focus(); // the button is gone with the list
  } }, 'Delete all');
  const copy = el('button', { id: 'problems-copy', class: 'kr-btn', onclick: () => {
    // What is on the screen, not what may have been added since.
    navigator.clipboard.writeText(report).then(() => { said.textContent = 'Copied.'; }, () => { said.textContent = 'Couldn’t copy it. Select the report above instead.'; });
  } }, 'Copy report');

  function paint(log) {
    ({ report } = log);
    const some = log.list.length > 0;
    none.textContent = !log.kept ? 'Kura runs as administrator now, and keeps no list then.' : some ? '' : log.on ? 'The list is empty.' : 'Recording is off.';
    list.replaceChildren(...log.list.map((p) => el('li', {},
      el('div', {}, el('b', {}, p.place), el('small', {}, noted(p.when) + (p.times > 1 ? `, ${fmt(p.times)} times` : ''))),
      el('span', {}, p.what), el('p', {}, p.fix), el('small', {}, [`code ${p.code}`, p.detail, p.spot, `Kura ${p.version}`].filter(Boolean).join(' · ')))));
    text.textContent = report;
    for (const e of [list, whole, copy, clear]) e.hidden = !some;
    keep.hidden = !log.kept;
    on.checked = log.on;
  }
  const read = () => invoke('problem_log').then(paint);
  /** The file may be in use by another program. Then it would be wrong to act as if it was emptied. */
  async function change(asked, after) {
    const worked = await asked.catch(() => false);
    stuck.hidden = worked;
    said.textContent = worked ? after : '';
    await read().catch(() => {});
    if (!worked) stuck.scrollIntoView({ block: 'nearest' });
  }

  await read().catch(() => {});
  const d = dialog(title,
    el('div', { id: 'problems-scroll', tabindex: 0, role: 'group', 'aria-labelledby': 'problems-title' },
      el('p', {}, 'When something goes wrong, Kura writes down what, in which part of it, and when, so it’s easier to fix. It never writes down names of games, folders or pictures, or anything you type. The list stays on this PC, and Kura removes entries older than 30 days. The same problem is written down only once in a few days, even if it happens more often. Crashes are always written down.'),
      none, list, whole, el('div', { class: 'options' }, keep), stuck),
    el('div', { class: 'row' }, said, clear, copy, el('button', { id: 'problems-close', class: 'kr-btn kr-btn--play', onclick: closeLayer }, 'Done')));
  d.id = 'problems';
  d.setAttribute('aria-labelledby', 'problems-title');
  title.focus();
}

const SHELF_NEWS = {
  back: ['Your shelf comes from an older copy.', 'Its file was damaged, empty or missing, so Kura went back to how it was at an earlier start. Check your libraries, favorites and play counts. A damaged file is kept in Kura’s folder.'],
  empty: ['Your shelf starts empty.', 'Its file was damaged or missing, and there was no good copy. Your games aren’t touched: add your libraries again if they’re missing. Favorites and play counts start over. What was left of the old files is kept in Kura’s folder.'],
  locked: ['Kura can’t save your shelf now.', 'It couldn’t read its file or the spare copy, so what you see may be old or empty, and what you change is lost. Another program may be using them. Close Kura and open it again in a while. If that doesn’t help, look at kura.json and kura.json.bak in Kura’s folder.'],
};

/** Said once at a start: that something happened to the shelf, and that Kura ended without closing. */
async function startNotices() {
  const ask = (what) => invoke(what).catch(() => null);
  const [news, crashed] = await Promise.all([ask('shelf_news'), ask('ended_badly')]);
  const close = (id) => () => { $(id).hidden = true; $('canvas').focus(); };
  $('crashed-close').onclick = close('crashed');
  $('crashed-show').onclick = problemsDialog;
  $('shelf-news-close').onclick = close('shelf-news');
  if (!news) { $('crashed').hidden = !crashed; return; }
  const [what, folder] = news;
  $('shelf-news').dataset.what = what;
  $('shelf-news').querySelector('p').replaceChildren(el('b', {}, SHELF_NEWS[what][0]), ` ${SHELF_NEWS[what][1]}`,
    crashed ? ' Kura also didn’t close properly last time: see Settings, under Problems.' : '');
  $('shelf-news-folder').onclick = () => invoke('open_path', { path: folder, select: false });
  $('shelf-news').hidden = false;
}
