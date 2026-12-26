// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

// Kura interface. No framework and no build step: the window paints the cached shelf
// as soon as this file runs, and every grid only builds the tiles that are on screen.
'use strict';

const T = window.__TAURI__;
const writing = new Set();
const changes = new Set(['patch_game', 'save_settings', 'hide_game', 'unhide_games', 'play', 'add_library', 'remove_library',
  'rename_library', 'set_cover', 'set_covers_dir', 'choose_shelf']);
function invoke(name, args) {
  const answer = T.core.invoke(name, args);
  if (changes.has(name)) {
    writing.add(answer);
    const done = () => writing.delete(answer);
    answer.then(done, done);
  }
  return answer;
}
const listen = T.event.listen;
const IMG = window.KURA_DEV || 'http://kura.localhost';
const $ = (id) => document.getElementById(id);
// The theme from last time, before anything is drawn.
try { document.documentElement.dataset.theme = localStorage.getItem('theme') || 'night'; } catch { /* night */ }

// ---------------------------------------------------------------- small helpers

const ICONS = {
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
  download: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/>',
  folder: '<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4.5 3.5"/>',
  star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
  list: '<path d="M4 6.5h16M4 12h16M4 17.500h16"/>',
  shelf: '<rect x="4" y="4" width="16" height="6.5" rx="1"/><rect x="4" y="13.5" width="16" height="6.5" rx="1"/>',
  library: '<path d="M5 4.5v15M9.5 4.5v15M14 6l4.5 13.5"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  alert: '<circle cx="12" cy="12" r="8"/><path d="M12 8v5m0 3v.01"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M19 12H5m0 0 6-6m-6 6 6 6"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4.500v4.500h-4.500"/>',
  up: '<path d="M12 19V5m0 0-6 6m6-6 6 6"/>',
  down: '<path d="M12 5v14m0 0-6-6m6 6 6-6"/>',
  home: '<path d="M4 11.500 12 5l8 6.500M6 10v9h12v-9M10 19v-5h4v5"/>',
  dice: '<rect x="4.500" y="4.500" width="15" height="15" rx="3"/><path d="M9 9v.01M15 9v.01M12 12v.01M9 15v.01M15 15v.01" stroke-width="2.200"/>',
  box: '<path d="m4 8 8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>',
  spines: '<path d="M4.500 5h3.500v14H4.500zM10 7.500h3.500V19H10zM16 5h3.500v14H16z"/>',
  palette: '<path d="M12 4a8 8 0 1 0 0 16c1.800 0 2-1.300 1.300-2.300-.8-1.200 0-2.700 1.500-2.700H17a3 3 0 0 0 3-3c0-4.400-3.600-8-8-8z"/><path d="M8 11v.01M11 8v.01M15 8.500v.01" stroke-width="2"/>',
};

function icon(name, cls) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', cls ? `kr-icon ${cls}` : 'kr-icon');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name];
  return s;
}

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') e[k] = !!v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const baseName = (p) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop();

function bytes(n) {
  if (n < 1024) return tr('{n} B||bytes', { n });
  if (n < 1048576) return tr('{n} KB', { n: Math.round(n / 1024) });
  return tr('{n} MB', { n: fmt(n / 1048576, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
}

/** A day by itself, or in a whole sentence: today, yesterday, some days ago, a date. */
const DAYS = {
  day: [() => tr('Today'), () => tr('Yesterday'), (n) => tn('{n} days ago', n), (date) => date],
  last: [() => tr('Last played today'), () => tr('Last played yesterday'), (n) => tn('Last played {n} days ago', n), (date) => tr('Last played {date}', { date })],
  played: [() => tr('Played today'), () => tr('Played yesterday'), (n) => tn('Played {n} days ago', n), (date) => tr('Played {date}', { date })],
  added: [() => tr('Added today'), () => tr('Added yesterday'), (n) => tn('Added {n} days ago', n), (date) => tr('Added {date}', { date })],
  modified: [() => tr('Modified today'), () => tr('Modified yesterday'), (n) => tn('Modified {n} days ago', n), (date) => tr('Modified {date}', { date })],
};
function when(ms, how = 'day') {
  if (!ms) return tr('Never');
  const [today, yesterday, ago, on] = DAYS[how];
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return today();
  if (days === 1) return yesterday();
  if (days < 30) return ago(days);
  return on(new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }));
}

// ---------------------------------------------------------------- lists for the keyboard and for screen readers

/** One of a list: which one of how many, and with a name for `pointAt`. */
function inList(e, list, i, n) {
  for (const [k, v] of [['id', `${list}-${i}`], ['role', 'option'], ['aria-posinset', i + 1], ['aria-setsize', n]]) e.setAttribute(k, v);
}
/** The keyboard stays on the list, and this says at which of its things it is. */
function pointAt(list, e) { if (e) list.setAttribute('aria-activedescendant', e.id); else list.removeAttribute('aria-activedescendant'); }

/** `draw` builds part of the window anew. What had the keyboard there gets it back, by its words or else by its place. Not after a click: then Enter still plays. */
function keepFocus(part, draw) {
  const had = document.activeElement, all = () => [...part.querySelectorAll('button'), ...part.querySelectorAll('select')];
  const words = (e) => e.getAttribute('data-key') || e.getAttribute('aria-label') || e.textContent;
  const at = had && part.contains(had) && had.matches(':focus-visible') ? all().indexOf(had) : -1, name = at < 0 ? '' : words(had);
  draw();
  if (at < 0 || part.contains(document.activeElement)) return;
  const now = all();
  (now.find((e) => words(e) === name) || now[Math.min(at, now.length - 1)])?.focus({ preventScroll: true });
}

/** The keyboard to the shelf's list, or where one would be. */
function focusShelf() { ($('page').querySelector('.vg') || $('canvas')).focus({ preventScroll: true }); }

/** Said by a screen reader, and shown to nobody: for what changes without the keyboard going there. */
function aloud(text) { $('aloud').textContent = text; }

// ---------------------------------------------------------------- virtual grid

class VGrid {
  // o: { min, gap, pad, stretch, cols, height(w), render(item, i), board(w): how far down a cell its shelf is,
  //      label: what a screen reader calls it, at(): the number the keyboard is at, many: more than one can be chosen }
  constructor(host, o) {
    this.host = host;
    this.o = o;
    this.items = [];
    this.live = new Map();
    this.cols = 1;
    this.spacer = el('div', { class: 'vg', role: 'listbox', tabindex: '0', 'data-list': 'shelf', 'aria-label': o.label, 'aria-multiselectable': o.many ? 'true' : null });
    $('page').replaceChildren(this.spacer);
    this.onScroll = () => { this.scrolling = true; this.draw(); this.scrolling = false; };
    host.addEventListener('scroll', this.onScroll, { passive: true });
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(host);
    this.ro.observe($('band'));
  }
  set(items) { this.items = items; this.layout(); }
  clear() { for (const e of this.live.values()) e.remove(); this.live.clear(); }
  layout() {
    const W = this.host.clientWidth;
    if (!W) return;
    const { min, gap, pad, stretch } = this.o;
    const inner = W - pad * 2;
    this.cols = this.o.cols || Math.max(1, Math.floor((inner + gap) / (min + gap)));
    this.w = stretch || this.o.cols ? (inner - (this.cols - 1) * gap) / this.cols : min;
    this.left = this.o.stretch || this.o.cols ? pad : pad + (inner - this.cols * this.w - (this.cols - 1) * gap) / 2;
    this.h = this.o.height(this.w);
    this.head = this.spacer.offsetTop;
    if (this.o.board) {
      this.spacer.classList.add('planks');
      this.spacer.style.setProperty('--bh', this.o.board(this.w));
      this.spacer.style.setProperty('--row', `${this.h + gap}px`);
      this.spacer.style.setProperty('--py', `${pad}px`);
      this.spacer.style.minHeight = `${this.host.clientHeight - this.head}px`; // empty shelves down to the floor
    }
    this.rows = Math.ceil(this.items.length / this.cols);
    this.spacer.style.height = `${pad * 2 + this.rows * this.h + Math.max(0, this.rows - 1) * gap}px`;
    this.clear();
    this.draw();
  }
  draw() {
    const { gap, pad } = this.o;
    const top = this.host.scrollTop - this.head, vh = this.host.clientHeight, rh = this.h + gap;
    const r0 = Math.max(0, Math.floor((top - pad) / rh) - 2);
    const r1 = Math.min(this.rows - 1, Math.floor((top + vh - pad) / rh) + 2);
    const a = r0 * this.cols, b = Math.min(this.items.length, (r1 + 1) * this.cols);
    for (const [i, e] of this.live) if (i < a || i >= b) { e.remove(); this.live.delete(i); }
    for (let i = a; i < b; i++) {
      if (this.live.has(i)) continue;
      const e = this.o.render(this.items[i], i);
      const r = Math.floor(i / this.cols), c = i % this.cols;
      inList(e, 'shelf', i, this.items.length);
      e.style.position = 'absolute';
      e.style.width = `${this.w}px`;
      e.style.height = `${this.h}px`;
      e.style.transform = `translate(${this.left + c * (this.w + gap)}px, ${pad + r * rh}px)`;
      this.spacer.append(e);
      this.live.set(i, e);
    }
    this.point();
  }
  /** Tells a screen reader which one the arrow keys are at. One that is scrolled away isn't there to be named. */
  point() { pointAt(this.spacer, this.live.get(this.o.at())); }
  /** The same items in the same order, and only number i has changed. */
  renew(items, i) { this.items = items; this.live.get(i)?.remove(); this.live.delete(i); this.draw(); }
  each(fn) { for (const [i, e] of this.live) fn(this.items[i], e, i); }
  reveal(i) {
    const { gap, pad } = this.o;
    const y = this.head + pad + Math.floor(i / this.cols) * (this.h + gap);
    const top = this.host.scrollTop, vh = this.host.clientHeight;
    if (y < top) this.host.scrollTop = y - pad;
    else if (y + this.h > top + vh) this.host.scrollTop = y + this.h + pad - vh;
  }
  destroy() { this.host.removeEventListener('scroll', this.onScroll); this.ro.disconnect(); }
}

// ---------------------------------------------------------------- state

const S = {
  libs: [], games: [], hidden: 0, coversDir: null, scanning: false,
  set: { view: 'grid', sort: 'name', sdir: 1, lib: 'home', size: 190, calm: false, thumb: 180, theme: 'night', isort: 'name', idir: 1, skipSmall: false, openAfter: true, rail: true },
  q: '', sel: null, pick: null, mode: 'shelf', grid: null, shelfScroll: 0,
  img: null, // { id, title, kind, root, cg_dir, folders, entries, sizes, folder, q, sel:Set, cursor, list }
  exporting: null,
  unsaved: null, // why the shelf couldn't be saved, until it is
};

let saveTimer = 0, lastWrite = Promise.resolve(), patches = Promise.resolve(), closing = false;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSettings, 300);
}

function flushSettings() {
  if (!saveTimer) return lastWrite;
  clearTimeout(saveTimer);
  saveTimer = 0;
  const settings = { ...S.set };
  lastWrite = lastWrite.catch(() => {}).then(() => invoke('save_settings', { settings }));
  return lastWrite;
}

async function finishChanges() {
  do {
    await flushSettings();
    await patches.catch(() => {});
    await Promise.allSettled([...writing]);
  } while (writing.size || saveTimer);
  await invoke('finish_saves');
}

async function beforeClose(event) {
  event.preventDefault();
  if (closing) return;
  closing = true;
  const app = $('app'), layer = $('layer');
  const wasInert = app.inert;
  app.inert = layer.inert = true;
  let answered = 0;
  try {
    if (S.exporting) {
      if (!await T.dialog.confirm(tr('Kura is still exporting pictures. Close and stop?'), { title: 'Kura', kind: 'warning' })) return;
      answered = Date.now();
      if (S.exporting) await invoke('cancel_export');
      // The picture being written is finished first.
      for (let i = 0; S.exporting && i < 50; i++) await new Promise((done) => setTimeout(done, 100));
    }
    try {
      await finishChanges();
    } catch {
      // The second click of a double click on the first question must not answer this one.
      await new Promise((done) => setTimeout(done, answered + 700 - Date.now()));
      if (!await T.dialog.confirm(tr('Some changes could not be saved. Close Kura and lose those changes?'), { title: 'Kura', kind: 'warning' })) return;
    }
    await win.destroy();
  } finally {
    layer.inert = false;
    app.inert = wasInert;
    closing = false;
  }
}

function applySnapshot(snap) {
  S.libs = snap.libraries;
  S.games = snap.games;
  S.hidden = snap.hidden;
  S.coversDir = snap.covers_dir;
  S.scanning = snap.scanning;
  if (!PLACES[S.set.lib] && !S.libs.some((l) => l.path === S.set.lib)) S.set.lib = 'home';
  if (S.sel && !S.games.some((g) => g.path === S.sel)) S.sel = null;
}

const game = (path) => S.games.find((g) => g.path === path);
const coverUrl = (g) => `${IMG}/cover?p=${encodeURIComponent(g.cover)}&v=${g.cover_v}`;
// With game pictures switched on, the engines Kura can decrypt: their badge and "View images" take the image color.
const canDecrypt = (g) => S.set.pics && (g.engine === 'RPG Maker MV' || g.engine === 'RPG Maker MZ' || g.engine === 'Wolf RPG');

// ---------------------------------------------------------------- status bar

let flashTimer = 0, said = []; // the message showing now, for 8 seconds
function baseStatus() {
  if (S.mode === 'images' && S.img) {
    const n = S.img.sel.size;
    return n > 1 ? tn('{chosen} of {n} images selected', S.img.list.length, { chosen: n }) : '';
  }
  return '';
}
function status(text, kind, action) {
  clearTimeout(flashTimer);
  said = text ? [text, kind, action] : [];
  if (text) {
    flashTimer = setTimeout(() => status(), 8000);
    aloud(action ? `${text} ${action.label}` : text);
  }
  drawStatus();
}
/** A shelf that isn't saved is said in front of everything else: no good news may cover it up. */
function drawStatus() {
  const [text, kind, action] = said, left = $('status-left');
  left.className = S.unsaved ? 'bad' : kind || '';
  left.replaceChildren([S.unsaved && tr('Couldn’t save the shelf: {why}', { why: S.unsaved }), text || baseStatus()].filter(Boolean).join(' · '));
  if (action) left.append(el('button', { class: 'linkish', onclick: action.fn }, action.label));
  statusBox();
}
/** The status bubble is only there while it has something to say. A screen reader misses what comes in together with its bubble, so `aloud` says it. */
function statusBox() { $('status').hidden = !$('status-left').textContent && !$('status-right').childElementCount; }

let progressing;
function progress(label, done, total, beni) {
  const right = $('status-right');
  if (label && label !== progressing) aloud(label); // once, not with every number
  progressing = label;
  if (label == null) { right.replaceChildren(); return statusBox(); }
  right.replaceChildren(el('div', { class: 'kr-progress' + (beni ? ' kr-progress--scan' : '') },
    el('span', {}, label),
    el('div', { class: 'kr-progress__track' }, el('div', { class: 'kr-progress__fill', style: `width:${total ? (done / total) * 100 : 0}%` })),
    el('span', { class: 'kr-progress__count' }, `${fmt(done)} / ${fmt(total)}`),
    !beni && el('button', { class: 'kr-btn kr-btn--sm kr-btn--ghost', onclick: () => invoke('cancel_export') }, tr('Cancel'))));
  statusBox();
}

// ---------------------------------------------------------------- layer: menus and dialogs

let closeBox = null; // an open picture puts full screen back when it closes
let before = null; // what had the keyboard when it opened, if the keyboard was used
function closeLayer() {
  const box = closeBox, back = before;
  closeBox = before = null;
  $('layer').replaceChildren();
  $('app').inert = false;
  if (back?.isConnected) back.focus({ preventScroll: true });
  if (box) box();
}
/** What's behind a menu, dialog or picture can't be clicked or reached with Tab. */
function showLayer(node) {
  const had = document.activeElement;
  if (had && $('app').contains(had) && had.matches(':focus-visible')) before = had;
  $('layer').append(node);
  $('app').inert = true;
}

function menu(x, y, items) {
  closeLayer();
  const m = el('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { m.append(el('hr')); continue; }
    m.append(el('button', { class: it.danger ? 'danger' : '', role: 'menuitem', onclick: () => { closeLayer(); it.fn(); } },
      it.icon ? icon(it.icon) : el('span', { class: 'kr-icon' }), it.label, it.key && el('kbd', {}, keys(it.key))));
  }
  const back = el('div', { style: 'position:absolute;inset:0', onmousedown: (e) => { if (e.target === back) closeLayer(); }, oncontextmenu: (e) => { e.preventDefault(); closeLayer(); } }, m);
  showLayer(back);
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  m.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
  m.addEventListener('keydown', (e) => {
    const all = [...m.querySelectorAll('button')], d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d) { e.preventDefault(); all[(all.indexOf(document.activeElement) + d + all.length) % all.length].focus(); }
  });
  m.querySelector('button')?.focus();
}

function dialog(...kids) {
  closeLayer();
  const d = el('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dialog-title', tabindex: '-1' }, ...kids);
  const title = d.querySelector('h2');
  if (title && !title.id) title.id = 'dialog-title';
  const scrim = el('div', { class: 'scrim', onmousedown: (e) => { if (e.target === scrim) closeLayer(); } }, d);
  showLayer(scrim);
  d.focus({ preventScroll: true }); // until whoever opened it knows a better place
  return d;
}

/** A destructive button asks once more in place instead of opening a dialog. */
function armButton(label, armed, fn, cls) {
  let t = 0, on = false;
  const b = el('button', { class: cls || 'kr-btn kr-btn--danger', onclick: () => {
    if (on) return fn();
    on = true; b.textContent = armed;
    aloud(armed);
    t = setTimeout(() => { on = false; b.textContent = label; aloud(''); }, 12000); // long enough to hear it and find the key
  } }, label);
  return b;
}

// ---------------------------------------------------------------- shelf: data

/** The places in the rail that aren't libraries. */
const PLACES = {
  home: { get name() { return tr('Home'); }, icon: 'home', has: () => true },
  all: { get name() { return tr('All games'); }, icon: 'library', has: () => true },
  recent: { get name() { return tr('Recently played'); }, icon: 'clock', has: (g) => g.last_played > 0 },
  fav: { get name() { return tr('Favorites'); }, icon: 'star', has: (g) => g.favorite },
  fresh: { get name() { return tr('Not played yet'); }, icon: 'box', has: (g) => !g.plays && !g.last_played && !g.finished },
};
const atHome = () => S.set.lib === 'home' && !S.q.trim();

function shelfGames() {
  const lib = S.set.lib, q = S.q.trim().toLowerCase();
  let list = S.games.filter((g) =>
    (PLACES[lib] ? PLACES[lib].has(g) : g.lib === lib) &&
    (!q || g.name.toLowerCase().includes(q)));
  const by = lib === 'recent' ? 'played' : S.set.sort;
  const dir = lib === 'recent' ? 1 : S.set.sdir || 1;
  const sort = SHELF_SORTS[by] || SHELF_SORTS.name;
  const name = (a, b) => collator.compare(a.name, b.name);
  // Each order has its natural direction (names A to Z, dates newest first); the arrow flips it.
  // Ties always fall back to the name, A to Z, the way Explorer does.
  list.sort((a, b) => dir * sort.cmp(a, b) || name(a, b));
  return list;
}

const libName = (g) => (S.libs.find((l) => l.path === g.lib) || {}).name || baseName(g.lib || '');

/** The shelf's orders, like Explorer's columns. */
const SHELF_SORTS = {
  name: { asc: true, get label() { return tr('Name'); }, cmp: (a, b) => collator.compare(a.name, b.name) },
  added: { get label() { return tr('Date added'); }, cmp: (a, b) => b.added - a.added },
  modified: { get label() { return tr('Date modified'); }, cmp: (a, b) => b.modified - a.modified },
  played: { get label() { return tr('Last played'); }, cmp: (a, b) => b.last_played - a.last_played },
  plays: { get label() { return tr('Play count'); }, cmp: (a, b) => b.plays - a.plays },
  engine: { asc: true, get label() { return tr('Engine||what a game is made with'); }, cmp: (a, b) => (!a.engine - !b.engine) || collator.compare(a.engine, b.engine) },
  library: { asc: true, get label() { return tr('Library'); }, cmp: (a, b) => collator.compare(libName(a), libName(b)) },
  favorite: { get label() { return tr('Favorites first'); }, cmp: (a, b) => b.favorite - a.favorite },
  finished: { get label() { return tr('Unfinished first'); }, cmp: (a, b) => a.finished - b.finished },
};

function libTitle() {
  if (S.set.lib === 'home' && S.q.trim()) return tr('All games');
  return PLACES[S.set.lib]?.name || (S.libs.find((x) => x.path === S.set.lib) || {}).name || tr('Library');
}

// ---------------------------------------------------------------- shelf: pieces

/** How big each cover really is, so a box stands right at once the second time. */
const DIMS = new Map();

/** The first real character of the title: skip leading tags like [RPG] or 【製品版】 and any punctuation. */
function glyph(g) {
  const bare = g.name.replace(/^(\s*[\[【「『(（][^\]】」』)）]*[\]】」』)）])+/u, '');
  const m = bare.match(/[\p{L}\p{N}]/u) || g.name.match(/[\p{L}\p{N}]/u);
  return m ? m[0].toUpperCase() : '?';
}

/** A game's box, in its cover's own shape, as big as fits in W by H. Covers are never cropped. */
function boxEl(g, W, H) {
  const box = el('div', { class: 'box' });
  const fit = ([w, h]) => { const k = Math.min(W / w, H / h); box.style.width = `${Math.round(w * k)}px`; box.style.height = `${Math.round(h * k)}px`; };
  const blank = () => {
    fit([3, 4]);
    box.className = 'box blank';
    box.style.setProperty('--bh', Math.min(H, (W * 4) / 3));
    box.replaceChildren(el('b', {}, glyph(g)), H > 80 ? el('span', {}, g.name) : '');
  };
  if (!g.cover) { blank(); return box; }
  const u = coverUrl(g), known = DIMS.get(u);
  const img = el('img', { src: u, alt: '', decoding: 'async', draggable: 'false' });
  if (known) fit(known); else { fit([4, 3]); box.classList.add('loading'); }
  img.onload = () => { const d = [img.naturalWidth || 4, img.naturalHeight || 3]; DIMS.set(u, d); fit(d); box.classList.remove('loading'); };
  img.onerror = blank;
  box.append(img);
  return box;
}
const standEl = (g, W, H) => el('div', { class: 'stand' }, boxEl(g, W, H));

function engineBadge(g) {
  return g.engine ? el('span', { class: 'kr-badge' + (canDecrypt(g) ? ' kr-badge--ruri' : '') }, g.engine) : null;
}

function factFor(g) {
  const s = S.set.lib === 'recent' ? 'played' : S.set.sort;
  if (s === 'played') return g.last_played ? when(g.last_played, 'played') : tr('Never played');
  if (s === 'added') return when(g.added, 'added');
  if (s === 'modified') return g.modified ? when(g.modified, 'modified') : tr('Not modified');
  if (s === 'engine') return g.engine || tr('Unknown engine');
  if (s === 'library') return libName(g);
  return g.plays ? tn('Played {n} times', g.plays) : tr('Never played');
}

function gameHandlers(g) {
  return {
    onclick: () => select(g.path),
    oncontextmenu: (e) => { e.preventDefault(); select(g.path); gameMenu(e.clientX, e.clientY, g); },
  };
}

// A double-click plays the game its first click was on. That click opens the panel and the boxes move, so the second
// can fall on another game or on a button of the panel. It belongs to the first, and does nothing there.
let clicked = null;
$('main').addEventListener('click', (e) => {
  if (e.detail === 1) clicked = e.target.closest('.kr-card__play') ? null : e.target.closest('[data-path]')?.dataset.path;
  else if (e.detail === 2 && clicked) { e.stopPropagation(); play(clicked); }
}, true);

const mark = (g) => [g.favorite && el('span', { class: 'kin', title: tr('Favorite') }, icon('star', 'star')), g.finished && el('span', { class: 'kin', title: tr('Finished') }, icon('check'))];

/** A box on a shelf: w wide, its board h further down. */
function cardEl(g, w, h) {
  const stand = standEl(g, w, h - 14);
  stand.setAttribute('aria-hidden', 'true'); // its name stands below, and Enter plays it
  // The button too: the browser puts one inside a hidden part into the game's name all the same, and before it.
  stand.append(el('button', { class: 'kr-btn kr-btn--sm kr-btn--play kr-card__play', tabindex: '-1', 'aria-hidden': 'true', onclick: (e) => { e.stopPropagation(); play(g.path); }, ondblclick: (e) => e.stopPropagation() }, icon('play'), tr('Play')));
  const card = el('div', { class: 'kr-card', 'data-path': g.path, 'aria-selected': S.sel === g.path ? 'true' : 'false', title: g.name, 'aria-description': '', ...gameHandlers(g) },
    stand, el('div', { class: 'tag' }, el('div', { class: 'kr-card__title' }, g.name), el('div', { class: 'kr-card__meta' }, mark(g), el('span', {}, factFor(g)))));
  card.style.setProperty('--bh', h);
  return card;
}
const boardAt = (w) => Math.round(w * 0.75) + 14;

/** Stable, so a game's spine looks the same every time. */
const hash = (t) => { let h = 7; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return h; };

/** The left edge of each cover, 3 by 14 dots, made once. A changed cover has a new address. */
const EDGES = new Map();
async function edge(url) {
  const whole = await createImageBitmap(await (await fetch(url)).blob()); // unpacked beside the page, not in its way
  DIMS.set(url, [whole.width, whole.height]);
  const c = new OffscreenCanvas(3, 14).getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.drawImage(whole, 0, 0, whole.width * 0.3, whole.height, 0, 0, 3, 14);
  whole.close();
  EDGES.set(url, c.canvas);
  return c.canvas;
}

/** A box seen from its side. Its colors are the cover's own left edge, stretched soft. */
function spineEl(g) {
  const face = el('div', {}, el('canvas', { width: 3, height: 14 }), g.favorite && icon('star', 'star'), el('span', { class: 't' }, g.name), g.finished && icon('check'));
  if (g.cover) {
    const url = coverUrl(g), paint = (strip) => face.firstChild.getContext('2d').drawImage(strip, 0, 0);
    if (EDGES.has(url)) paint(EDGES.get(url)); else edge(url).then(paint, () => {});
  } else face.style.background = `hsl(${hash(g.name) % 360} 26% 34%)`;
  const e = el('div', { class: 'spine', 'data-path': g.path, 'aria-selected': S.sel === g.path ? 'true' : 'false', ...gameHandlers(g), onmouseenter: () => peek(g, e), onmouseleave: () => peek() }, face);
  e.style.setProperty('--h', 208 + (hash(g.path) % 5) * 9);
  return e;
}

/** The cover behind a spine, shown while the mouse is on it. */
function peek(g, at) {
  const p = $('peek');
  p.hidden = !g;
  if (!g) return;
  p.replaceChildren(boxEl(g, 236, 190));
  const a = at.getBoundingClientRect(), r = p.getBoundingClientRect();
  p.style.left = `${Math.max(8, Math.min(a.left + a.width / 2 - r.width / 2, innerWidth - r.width - 8))}px`;
  p.style.top = `${a.top - 12 - r.height > 60 ? a.top - 12 - r.height : a.bottom + 10}px`;
}

/** The date the list shows: the one the shelf is sorted by, else when it was last played. */
function rowDate(g) {
  const s = S.set.lib === 'recent' ? 'played' : S.set.sort;
  if (s === 'added') return [tr('Date added'), g.added];
  if (s === 'modified') return [tr('Date modified'), g.modified];
  return [tr('Last played'), g.last_played];
}

function rowEl(g) {
  const stand = standEl(g, 66, 48);
  stand.setAttribute('aria-hidden', 'true');
  return el('div', { class: 'kr-row', 'data-path': g.path, 'aria-selected': S.sel === g.path ? 'true' : 'false', title: g.name, 'aria-description': '', ...gameHandlers(g) },
    stand,
    el('div', { class: 'kr-row__title' }, g.name),
    el('div', { class: 'kr-row__cell', style: 'width:132px' }, engineBadge(g)),
    el('div', { class: 'kr-row__cell' }, g.favorite && el('span', { class: 'kr-badge kr-badge--kin' }, icon('star'), tr('Favorite'))),
    el('div', { class: 'kr-row__cell', title: rowDate(g)[0] }, when(rowDate(g)[1])),
    el('div', { class: 'kr-row__cell kr-row__cell--data' }, tn('{n} plays', g.plays)));
}

// ---------------------------------------------------------------- shelf: render

function renderRail() { keepFocus($('rail'), drawRail); }
function drawRail() {
  const rail = $('rail');
  if (S.mode === 'images' && S.img) {
    rail.className = 'kr-rail kr-rail--viewer';
    const im = S.img;
    const counts = im.folders.map(() => 0);
    for (const e of im.entries) counts[e.f]++;
    const row = (f, ic, name, count) => el('button', { class: 'kr-rail__row', 'aria-current': im.folder === f ? 'true' : null, 'aria-label': `${name}, ${fmt(count)}`,
      onclick: () => { im.folder = f; im.sel.clear(); im.cursor = -1; renderRail(); renderImages(); } },
      icon(ic), el('span', { class: 'kr-rail__name', title: name }, name), el('span', { class: 'kr-rail__count' }, fmt(count)));
    rail.replaceChildren(
      el('button', { class: 'kr-rail__row', 'aria-label': `${tr('Back to the shelf')}, Esc`, onclick: closeImages }, icon('back'), el('span', { class: 'kr-rail__name' }, tr('Back to the shelf')), el('span', { class: 'kr-rail__count kr-rail__key' }, 'Esc')),
      row(null, 'image', tr('All images'), im.entries.length),
      el('div', { class: 'kr-rail__head' }, tr('Folders')),
      ...im.folders.map((f, i) => row(i, 'folder', f, counts[i])));
    return;
  }
  rail.className = 'kr-rail';
  const row = (key, ic, name, count, lib) => el('button', { class: 'kr-rail__row', 'aria-current': S.set.lib === key ? 'true' : null, title: lib && lib.path, 'data-key': key,
    // Else a screen reader says "All games3".
    'aria-label': [name, lib && lib.missing ? tr('This folder is missing') : count != null && fmt(count)].filter(Boolean).join(', '),
    onclick: () => go(key),
    oncontextmenu: lib && ((e) => { e.preventDefault(); libMenu(e.clientX, e.clientY, lib); }) },
    icon(ic), el('span', { class: 'kr-rail__name', title: lib ? null : name }, name), // on the button it would be read out a second time
    lib && lib.missing ? el('span', { class: 'kr-rail__alert', title: tr('This folder is missing') }, icon('alert')) : count != null && el('span', { class: 'kr-rail__count' }, fmt(count)));
  const n = (f) => S.games.filter(f).length;
  rail.replaceChildren(
    ...Object.entries(PLACES).map(([k, p]) => row(k, p.icon, p.name, k === 'home' ? null : n(p.has))),
    el('div', { class: 'kr-rail__head' }, tr('Libraries')),
    ...S.libs.map((l) => row(l.path, 'folder', l.name, n((g) => g.lib === l.path), l)),
    el('div', { class: 'rail-foot' },
      el('button', { class: 'kr-rail__row', onclick: addLibrary }, icon('plus'), el('span', { class: 'kr-rail__name' }, tr('Add library'))),
      S.set.pics && el('button', { class: 'kr-rail__row', 'aria-label': `${tr('Open images')}, ${keys('Ctrl+O')}`, onclick: pickImages }, icon('image'), el('span', { class: 'kr-rail__name' }, tr('Open images')), el('span', { class: 'kr-rail__count kr-rail__key' }, keys('Ctrl+O'))),
      el('button', { class: 'kr-rail__row', onclick: settingsDialog }, icon('palette'), el('span', { class: 'kr-rail__name' }, tr('Settings')), el('span', { class: 'chip', lang: 'ja', 'aria-hidden': 'true' }, themeOf(S.set.theme).kanji))));
}

/** Opens a place or a library. */
function go(lib) {
  S.set.lib = lib; S.sel = null; S.q = '';
  saveSettings();
  renderShelf();
  $('canvas').scrollTop = 0;
}

function sortSelect(options, value, onchange) {
  return el('select', { class: 'kr-select', 'aria-label': tr('Sort'), onchange: (e) => onchange(e.target.value) },
    options.map(([v, label]) => el('option', { value: v, selected: v === value }, label)));
}

const VIEWS = [['grid', 'grid', () => tr('Boxes||games shown as boxes')], ['spines', 'spines', () => tr('Spines||games shown by their spines')], ['list', 'list', () => tr('List||games shown as a list')]];
function setView(v) {
  if (atHome()) S.set.lib = 'all';
  S.set.view = v;
  saveSettings();
  renderShelf();
}

let finder;
function renderBar() { keepFocus($('bar'), drawBar); }
function drawBar() {
  const bar = $('bar');
  if (S.mode === 'images' && S.img) return renderImageBar();
  const home = atHome(), sorted = !home && S.set.lib !== 'recent';
  // The box stays where it is for good: taking it out of the page would break off Japanese typing.
  finder ||= el('label', { class: 'kr-input' }, icon('search'), el('input', { id: 'search', spellcheck: 'false',
    oninput: (e) => { const was = atHome(); S.q = e.target.value; if (was !== atHome()) renderBar(); drawShelf(); } }), el('span', { class: 'kr-kbd' }));
  finder.querySelector('.kr-kbd').textContent = keys('Ctrl+F');
  const search = finder.querySelector('input');
  search.placeholder = search.title = tn('Search {n} games', S.games.length);
  search.setAttribute('aria-label', search.title); // the box is a label too, and only the shortcut stands in it
  if (search.value !== S.q) search.value = S.q;
  const seg = (v, ic, label) => el('button', { 'aria-pressed': S.set.view === v ? 'true' : 'false', title: label, 'aria-label': label, onclick: () => setView(v) }, icon(ic));
  if (finder.parentNode === bar) while (bar.lastChild !== finder) bar.lastChild.remove(); else bar.replaceChildren(finder);
  bar.append(...[
    el('span', { class: 'grow' }),
    sorted && sortSelect(Object.entries(SHELF_SORTS).map(([v, o]) => [v, o.label]), S.set.sort,
      (v) => { S.set.sort = v; S.set.sdir = 1; saveSettings(); renderBar(); drawShelf(); }),
    sorted && el('button', { class: 'kr-btn kr-btn--ghost kr-btn--icon', 'aria-label': tr('Reverse order'), title: tr('Reverse order'),
      onclick: () => { S.set.sdir = -(S.set.sdir || 1); saveSettings(); renderBar(); drawShelf(); } }, icon(!!(SHELF_SORTS[S.set.sort] || SHELF_SORTS.name).asc === (S.set.sdir || 1) > 0 ? 'up' : 'down')),
    !home && S.set.view === 'grid' && el('input', { class: 'kr-range', type: 'range', min: '140', max: '340', step: '10', value: S.set.size, 'aria-label': tr('Box size'), title: tr('Box size'),
      oninput: (e) => { S.set.size = +e.target.value; saveSettings(); if (S.grid) { S.grid.o.min = S.set.size; S.grid.layout(); } } }),
    !home && el('div', { class: 'kr-seg', role: 'group', 'aria-label': tr('View||how the shelf is shown') }, VIEWS.map(([v, ic, label], i) => seg(v, ic, `${label()} (${keys(`Ctrl+${i + 1}`)})`))),
    el('button', { class: 'kr-btn kr-btn--ghost kr-btn--icon', 'aria-label': tr('More'), title: tr('More'), onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); appMenu(r.right - 220, r.bottom + 4); } }, icon('more')),
  ].filter(Boolean));
}

/** No libraries yet: what Kura is, and a look to choose. */
function welcome() {
  $('head').replaceChildren(
    el('div', { class: 'hero__text hello' }, el('h1', {}, tr('Welcome to Kura')),
      el('p', {}, tr('Choose the folder your games are in, with each game in a folder of its own. Kura puts them on the shelf with their covers.')),
      el('div', { class: 'acts' },
        el('button', { class: 'kr-btn kr-btn--play', onclick: addLibrary }, icon('plus'), tr('Add library')),
        S.set.pics && el('button', { class: 'kr-btn', onclick: pickImages }, icon('image'), tr('Open a game’s images')))),
    el('div', { class: 'plank' }));
  $('page').replaceChildren(el('section', { class: 'strip' }, el('h2', {}, tr('Choose a look')), themeGrid()));
}

let wind = () => {};
/** The theme's scene, drawn again only when the theme changes. */
function drawScene() {
  const scene = $('scene'), t = themeOf(S.set.theme);
  if (scene.dataset.of === t.id + S.set.calm) return;
  wind();
  scene.dataset.of = t.id + S.set.calm;
  scene.innerHTML = t.svg();
  document.body.classList.toggle('calm', !!S.set.calm);
  wind = S.set.calm ? () => {} : drift(scene, t.air);
}

/** The game on the stage at home: the one the shelf picked, else the last one played. */
function heroGame() {
  const last = (key) => S.games.reduce((a, g) => (!a || g[key] > a[key] ? g : a), null);
  const played = last('last_played');
  return game(S.pick) || (played?.last_played ? played : last('added'));
}

function drawHero() { keepFocus($('head'), layHero); }
function layHero() {
  const g = heroGame(), head = $('head');
  const H = Math.round($('band').clientHeight * 0.64);
  const kicker = S.pick === g.path ? tr('The shelf picked this one') : g.last_played ? when(g.last_played, 'last') : tr('New on the shelf');
  const about = [libName(g), g.engine, g.plays && tn('Played {n} times', g.plays), g.finished && tr('Finished')].filter(Boolean).join('  ·  ');
  // The picture opens the game's page for the mouse, and its name for everybody.
  const tile = el('div', { class: 'hero__box', 'aria-hidden': 'true', ondblclick: () => play(g.path), onclick: () => select(g.path), oncontextmenu: gameHandlers(g).oncontextmenu }, standEl(g, Math.round(H * 1.28), H));
  head.replaceChildren(tile,
    el('div', { class: 'hero__text' }, el('div', { class: 'kicker' }, kicker), el('h1', { class: g.name.length > 46 ? 'long' : null, title: g.name },
      el('span', { role: 'button', tabindex: '0', 'data-list': 'hero', onclick: () => select(g.path), onkeydown: (e) => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); e.stopPropagation(); if (!e.repeat) select(g.path); } }, g.name)), el('p', {}, about),
      el('div', { class: 'acts' },
        el('button', { class: 'kr-btn kr-btn--play', onclick: () => play(g.path) }, icon('play'), tr('Play')),
        canDecrypt(g) && el('button', { class: 'kr-btn', onclick: () => openImages(g.path) }, icon('image'), tr('Pictures')),
        S.games.length > 1 && el('button', { class: 'kr-btn', title: tr('Let the shelf pick a game you haven’t finished'), onclick: draw }, icon('dice'), tr('Pick for me')))),
    el('div', { class: 'plank' }));
}

let drawing = 0;
/** Riffles through the shelf and stops at a game that isn't finished. */
async function draw() {
  const turn = ++drawing, now = heroGame();
  const open = S.games.filter((g) => !g.finished && g !== now);
  const from = open.length ? open : S.games.filter((g) => g !== now);
  const any = () => from[(Math.random() * from.length) | 0];
  for (const ms of S.set.calm ? [0] : [70, 80, 95, 120, 160, 0]) {
    S.pick = any().path;
    if (turn !== drawing || !atHome() || S.mode !== 'shelf') return;
    drawHero();
    if (ms) await new Promise((done) => setTimeout(done, ms));
  }
}

function drawHome() {
  const W = 184, H = boardAt(W);
  const strip = (key, title, list, more) => {
    if (!list.length) return null;
    const all = list.slice(0, 16);
    const row = el('div', { class: 'strip__row planks', role: 'listbox', tabindex: '0', 'data-list': key, 'aria-label': title, 'aria-orientation': 'horizontal', onkeydown: moveInRow },
      all.map((g, i) => { const c = cardEl(g, W, H); c.style.width = `${W}px`; inList(c, key, i, all.length); return c; }));
    pointAt(row, chosenIn(row));
    row.style.setProperty('--bh', H);
    row.style.setProperty('--row', '100%');
    return el('section', { class: 'strip' }, el('h2', {}, title, more && el('button', { onclick: () => go(more) }, tr('All {n}||shows all games of this kind', { n: list.length }))), row);
  };
  const by = (key, has) => S.games.filter(has || (() => true)).sort((a, b) => b[key] - a[key]);
  const fan = (l) => {
    const list = S.games.filter((g) => g.lib === l.path), top = [...list].filter((g) => g.cover).sort((a, b) => b.favorite - a.favorite || b.last_played - a.last_played).slice(0, 3);
    const tile = el('button', { class: 'lib', title: l.path, onclick: () => go(l.path), oncontextmenu: (e) => { e.preventDefault(); libMenu(e.clientX, e.clientY, l); } },
      top.length > 0 && el('div', { class: 'lib__fan' }, top.map((g) => el('img', { src: coverUrl(g), alt: '', draggable: 'false' }))),
      el('div', {}, el('b', {}, l.name), el('span', {}, l.missing ? tr('This folder is missing') : tn('{n} games', list.length))));
    tile.querySelectorAll('img').forEach((img, i) => img.style.setProperty('--i', top.length === 1 ? 1 : i));
    return tile;
  };
  const hero = heroGame(), keep = [...$('page').querySelectorAll('.strip__row')].map((x) => x.scrollLeft);
  $('page').replaceChildren(
    ...[strip('keep', tr('Keep playing'), by('last_played', (g) => g.last_played > 0 && !g.finished && g !== hero).slice(0, 16)),
      strip('new', tr('New on the shelf'), by('added').slice(0, 16)),
      strip('fav', tr('Favorites'), by('last_played', PLACES.fav.has), 'fav'),
      strip('fresh', tr('Not played yet'), by('added', PLACES.fresh.has), 'fresh'),
      el('section', { class: 'strip' }, el('h2', {}, tr('Libraries')), el('div', { class: 'libs' }, S.libs.map(fan)))].filter(Boolean));
  $('page').querySelectorAll('.strip__row').forEach((x, i) => { x.scrollLeft = keep[i] || 0; });
}

/** Draws the shelf anew, and gives the keyboard back to the list that had it. */
function drawShelf() {
  const list = document.activeElement?.closest?.('[data-list]')?.getAttribute('data-list');
  layShelf();
  if (list && !$('canvas').contains(document.activeElement)) $('canvas').querySelector(`[data-list="${list}"]`)?.focus({ preventScroll: true });
}
function layShelf() {
  const canvas = $('canvas'), page = $('page'), band = $('band');
  const games = shelfGames();
  if (S.grid) { S.grid.destroy(); S.grid = null; }
  peek();
  band.hidden = false;
  drawScene();
  const home = atHome() && S.games.length > 0 && S.libs.length > 0;
  band.classList.toggle('hero', home || !S.libs.length);
  if (!S.libs.length) return welcome();
  if (home) { drawHero(); return drawHome(); }
  const said = [libTitle(), S.q.trim() ? tn('{n} games matching “{search}”', games.length, { search: S.q.trim() }) : tn('{n} games', games.length)];
  $('head').replaceChildren(el('div', { class: 'page-title' }, el('h1', { title: said[0] }, said[0]), el('p', {}, said[1])));
  if (!games.length) {
    const msg = S.q ? tr('No games match “{search}”', { search: S.q }) : S.set.lib === 'fav' ? tr('No favorites yet. Right-click a game to add one.') : S.set.lib === 'recent' ? tr('Nothing played yet') : S.set.lib === 'fresh' ? tr('You’ve played everything') : S.scanning ? tr('Looking through this library') : tr('No games in this library');
    return page.replaceChildren(el('div', { class: 'empty' }, el('p', {}, msg)));
  }
  const told = { label: said[0], at: () => S.grid.items.findIndex((g) => g.path === S.sel) };
  S.grid = S.set.view === 'list' ? new VGrid(canvas, { ...told, cols: 1, gap: 2, pad: 16, height: () => 60, render: rowEl })
    : S.set.view === 'spines' ? new VGrid(canvas, { ...told, min: 42, gap: 3, pad: 28, height: () => 272, board: () => 250, render: (g) => { const e = spineEl(g); e.style.paddingBottom = '22px'; return e; } })
      : new VGrid(canvas, { ...told, min: S.set.size, gap: 24, pad: 24, stretch: true, board: boardAt, height: (w) => boardAt(w) + 76, render: (g) => cardEl(g, S.grid.w, boardAt(S.grid.w)) });
  S.grid.set(games);
}

function renderShelf() {
  document.body.classList.toggle('no-rail', !S.set.rail);
  renderRail();
  renderBar();
  drawShelf();
  renderDetail();
  drawStatus();
}

/** The chosen game's box in one of Home's rows. */
const chosenIn = (row) => [...row.children].find((e) => e.dataset.path === S.sel);

function markSelection() {
  for (const e of $('canvas').querySelectorAll('[data-path]')) e.setAttribute('aria-selected', e.dataset.path === S.sel ? 'true' : 'false');
  S.grid?.point();
  for (const row of $('page').querySelectorAll('.strip__row')) pointAt(row, chosenIn(row));
}

function select(path) {
  S.sel = path;
  markSelection();
  renderDetail();
}

function renderDetail() {
  const d = $('detail'), had = document.activeElement, here = d.contains(had) && had.matches(':focus-visible');
  keepFocus(d, drawDetail);
  if (here && d.hidden) focusShelf();
}
function drawDetail() {
  const d = $('detail');
  const g = S.mode === 'shelf' && S.sel ? game(S.sel) : null;
  d.hidden = !g;
  if (!g) return;
  const stepper = el('span', { class: 'stepper' },
    el('button', { class: 'kr-btn', 'aria-label': tr('One fewer play'), onclick: () => patch(g.path, { plays: Math.max(0, g.plays - 1) }) }, '−'),
    el('span', {}, fmt(g.plays)),
    el('button', { class: 'kr-btn', 'aria-label': tr('One more play'), onclick: () => patch(g.path, { plays: g.plays + 1 }) }, '+'));
  const top = d.scrollTop;
  d.replaceChildren(
    el('button', { class: 'kr-btn kr-btn--ghost kr-btn--icon close-x', 'aria-label': tr('Close'), onclick: () => select(null) }, icon('x')),
    el('div', { class: 'stage' }, g.cover && el('img', { class: 'aura', src: coverUrl(g), alt: '', draggable: 'false' }), el('div', { class: 'plank' }), standEl(g, 296, 232)),
    el('div', { class: 'facts' },
      el('h1', {}, g.name),
      el('button', { class: 'kr-btn kr-btn--play play', onclick: () => play(g.path) }, icon('play'), tr('Play')),
      el('div', { class: 'pair' },
        S.set.pics && el('button', { class: 'kr-btn wide' + (canDecrypt(g) ? ' kr-btn--export' : ''), onclick: () => openImages(g.path) }, icon('image'), tr('View images')),
        el('button', { class: 'kr-btn', 'aria-pressed': g.favorite ? 'true' : 'false', onclick: () => patch(g.path, { favorite: !g.favorite }) }, icon('star', 'star'), tr('Favorite')),
        el('button', { class: 'kr-btn', 'aria-pressed': g.finished ? 'true' : 'false', onclick: () => patch(g.path, { finished: !g.finished }) }, icon('check'), tr('Finished')),
        el('button', { class: 'kr-btn' + (S.set.pics ? '' : ' wide'), onclick: () => openFolder(g.path) }, icon('folder'), tr('Game folder')),
        S.set.pics && el('button', { class: 'kr-btn', onclick: () => openCg(g.path) }, icon('image'), tr('CG set'))),
      el('dl', {},
        g.engine && [el('dt', {}, tr('Engine||what a game is made with')), el('dd', {}, g.engine)],
        el('dt', {}, tr('Plays||how often a game was played')), el('dd', {}, stepper),
        el('dt', {}, tr('Last played')), el('dd', {}, when(g.last_played)),
        el('dt', {}, tr('Added||when a game came on the shelf')), el('dd', {}, when(g.added)),
        el('dt', {}, tr('Library')), el('dd', {}, libName(g)),
        el('dt', {}, tr('Starts||the file that starts a game')), el('dd', { class: 'data' }, g.exe ? baseName(g.exe) : tr('Found automatically')),
        el('dt', {}, tr('Folder')), el('dd', { class: 'data' }, g.path)),
      el('div', { class: 'badges' },
        el('button', { class: 'kr-btn kr-btn--sm', onclick: () => setCover(g.path) }, tr('Set cover')),
        g.cover_user && el('button', { class: 'kr-btn kr-btn--sm kr-btn--ghost', onclick: () => clearCover(g.path) }, tr('Reset cover')),
        el('button', { class: 'kr-btn kr-btn--sm', onclick: () => chooseExe(g.path) }, tr('Choose executable')),
        g.exe && el('button', { class: 'kr-btn kr-btn--sm kr-btn--ghost', onclick: () => patch(g.path, { exe: null }) }, tr('Find automatically')),
        armButton(tr('Remove from shelf'), tr('Press again to remove'), () => removeGame(g.path), 'kr-btn kr-btn--sm kr-btn--danger'))));
  if (shown === g.path) d.scrollTop = top;
  shown = g.path;
}
let shown = null; // the game in the detail panel

// ---------------------------------------------------------------- shelf: actions

function replaceGame(g) {
  if (!g) return;
  const i = S.games.findIndex((x) => x.path === g.path);
  if (i >= 0) S.games[i] = g;
  if (S.mode !== 'shelf') return;
  renderRail();
  const list = S.grid && shelfGames();
  if (list && list.length === S.grid.items.length && list.every((x, k) => x.path === S.grid.items[k].path)) {
    peek();
    S.grid.renew(list, list.indexOf(g));
  } else {
    const top = $('canvas').scrollTop;
    drawShelf();
    $('canvas').scrollTop = top;
  }
  renderDetail();
}

let turns = 0;
/** Shown at once, so the next click goes on from it, and saved in the order of the clicks. */
async function patch(path, p) {
  const g = game(path), turn = ++turns;
  if (g) replaceGame({ ...g, ...p });
  patches = patches.catch(() => {}).then(() => invoke('patch_game', { path, patch: p }));
  const saved = await patches;
  if (turn === turns) replaceGame(saved);
}

// A double-click on Play, or Enter held down, starts a game once.
let started = { path: '', at: 0 };
async function play(path) {
  if (started.path === path && Date.now() - started.at < 2000) return;
  started = { path, at: Date.now() };
  try {
    const r = await invoke('play', { path });
    replaceGame(r.game);
    if (r.launched) status(tr('Started {game}', { game: r.game.name }), 'ok');
    else status(tr('No executable found, so the folder was opened instead.'), 'bad', { label: tr('Choose executable'), fn: () => chooseExe(path) });
  } catch (e) { status(String(e), 'bad'); }
}

async function openFolder(path) {
  if (!(await invoke('open_path', { path, select: false }))) status(tr('This folder has moved, or its drive isn\'t connected.'), 'bad');
}

async function openCg(path) {
  if (!(await invoke('open_cg', { path }))) status(tr('This game has no CG set yet.'), '', { label: tr('View images to export one'), fn: () => openImages(path) });
}

async function setCover(path) {
  const src = await T.dialog.open({ title: tr('Choose a cover'), multiple: false, filters: [{ name: tr('Images'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }] });
  if (!src) return;
  try { replaceGame(await invoke('set_cover', { path, src })); status(tr('Cover updated'), 'ok'); } catch (e) { status(String(e), 'bad'); }
}

async function clearCover(path) {
  try { replaceGame(await invoke('set_cover', { path, src: null })); } catch (e) { status(String(e), 'bad'); }
}

async function chooseExe(path) {
  const exe = await T.dialog.open({ title: tr('Choose the file that starts this game'), defaultPath: path, multiple: false, filters: [{ name: tr('Programs'), extensions: ['exe', 'bat', 'lnk'] }, { name: tr('All files'), extensions: ['*'] }] });
  if (exe) patch(path, { exe });
}

async function removeGame(path) {
  const g = game(path);
  applySnapshot(await invoke('hide_game', { path, hidden: true }));
  renderShelf();
  status(g ? tr('Removed {game} from the shelf. Its files are untouched.', { game: g.name }) : tr('Removed the game from the shelf. Its files are untouched.'), '', { label: tr('Undo'), fn: async () => { applySnapshot(await invoke('hide_game', { path, hidden: false })); status(); renderShelf(); } });
}

function gameMenu(x, y, g) {
  menu(x, y, [
    { label: tr('Play'), icon: 'play', key: 'Enter', fn: () => play(g.path) },
    S.set.pics && { label: tr('View images'), icon: 'image', fn: () => openImages(g.path) },
    '-',
    { label: tr('Open game folder'), icon: 'folder', fn: () => openFolder(g.path) },
    S.set.pics && { label: tr('Open CG set'), fn: () => openCg(g.path) },
    '-',
    { label: g.favorite ? tr('Unfavorite||verb') : tr('Favorite||verb'), icon: 'star', fn: () => patch(g.path, { favorite: !g.favorite }) },
    { label: g.finished ? tr('Mark as not finished') : tr('Mark as finished'), icon: 'check', fn: () => patch(g.path, { finished: !g.finished }) },
    { label: tr('Set cover'), fn: () => setCover(g.path) },
    { label: tr('Choose executable'), fn: () => chooseExe(g.path) },
    '-',
    { label: tr('Remove from shelf'), danger: true, fn: () => removeGame(g.path) },
  ].filter(Boolean));
}

const bare = (p) => String(p).replace(/[\\/]+$/, '').toLowerCase();
async function addLibrary(dropped) {
  const path = typeof dropped === 'string' ? dropped : await T.dialog.open({ directory: true, title: tr('Add a library: a folder whose subfolders are games') });
  if (!path) return;
  applySnapshot(await invoke('add_library', { path }));
  S.set.lib = S.libs.find((l) => bare(l.path) === bare(path))?.path || 'all';
  renderShelf();
  rescan();
}

/** A folder dropped on the window is a new library, or with game pictures on, maybe a game to look into. */
function dropFolder({ paths: [path] = [], position }) {
  if (!path) return;
  const add = async () => {
    if (!(await invoke('is_folder', { path }))) return status(tr('Drop the folder your games are in.'), 'bad');
    if (S.mode === 'images') closeImages();
    if (S.libs.some((l) => bare(l.path) === bare(path))) return go(S.libs.find((l) => bare(l.path) === bare(path)).path);
    await addLibrary(path);
    const lib = S.libs.find((l) => bare(l.path) === bare(path));
    if (lib) status(tr('Added {library} as a library', { library: lib.name }), 'ok', { label: tr('Undo'), fn: async () => { applySnapshot(await invoke('remove_library', { path: lib.path })); S.set.lib = 'home'; saveSettings(); status(); renderShelf(); } });
  };
  if (!S.set.pics) return add();
  menu((position?.x || 0) / devicePixelRatio, (position?.y || 0) / devicePixelRatio, [
    { label: tr('Look at this game’s images'), icon: 'image', fn: () => openImages(path) },
    { label: tr('Add as a library'), icon: 'plus', fn: add },
  ]);
}

/** The pictures inside games: off unless someone wants it. */
function setPics(on) {
  S.set.pics = on;
  saveSettings();
  if (!on && S.mode === 'images') closeImages(); else if (S.mode === 'shelf') { const top = $('canvas').scrollTop; renderShelf(); $('canvas').scrollTop = top; }
}

function libMenu(x, y, lib) {
  menu(x, y, [
    { label: tr('Open in Explorer'), icon: 'folder', fn: () => openFolder(lib.path) },
    { label: tr('Rename'), fn: () => renameLibrary(lib) },
    '-',
    { label: tr('Remove library'), danger: true, fn: async () => {
      applySnapshot(await invoke('remove_library', { path: lib.path }));
      renderShelf();
      status(tr('Removed the library {library}. Its files are untouched.', { library: lib.name }), '', { label: tr('Undo'), fn: async () => {
        applySnapshot(await invoke('add_library', { path: lib.path }));
        applySnapshot(await invoke('rename_library', { path: lib.path, name: lib.name }));
        status(); renderShelf(); rescan();
      } });
    } },
  ]);
}

function renameLibrary(lib) {
  const input = el('input', { type: 'text', value: lib.name, spellcheck: 'false' });
  const go = async () => {
    const name = input.value.trim();
    closeLayer();
    if (!name) return;
    applySnapshot(await invoke('rename_library', { path: lib.path, name }));
    renderShelf();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  dialog(el('h2', {}, tr('Rename library')), el('p', {}, lib.path), input,
    el('div', { class: 'row' }, el('button', { class: 'kr-btn', onclick: closeLayer }, tr('Cancel')), el('button', { class: 'kr-btn kr-btn--play', onclick: go }, tr('Rename'))));
  input.focus(); input.select();
}

async function rescan() {
  S.scanning = true;
  await invoke('rescan');
}

const themeOf = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

/** A new theme spreads from where it was picked. */
function setTheme(id, e) {
  const put = () => {
    S.set.theme = themeOf(id).id;
    document.documentElement.dataset.theme = S.set.theme;
    drawScene();
    renderRail();
  };
  if (e && e.clientX && !S.set.calm && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const x = e.clientX, y = e.clientY, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(put).ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.3,.7,.3,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {}).finally(kept);
  } else { put(); kept(); }
  function kept() { syncTitleBar(); rememberTheme(); saveSettings(); }
}

/** Kept for the next start, so a light theme doesn't flash dark first. */
function rememberTheme() {
  S.set.ground = getComputedStyle(document.documentElement).getPropertyValue('--kura').trim();
  try { localStorage.setItem('theme', S.set.theme); } catch { /* starts dark */ }
}

/** Windows' own file windows go light or dark with the theme. */
function syncTitleBar() {
  const light = getComputedStyle(document.documentElement).colorScheme.trim() === 'light';
  T.window.getCurrentWindow().setTheme(light ? 'light' : 'dark').catch(() => {});
}

/** Each swatch carries its own data-theme, so it is drawn in that theme's real colors. */
function themeGrid() {
  const pick = (id, e) => {
    setTheme(id, e);
    for (const b of grid.children) b.setAttribute('aria-checked', b.dataset.theme === id ? 'true' : 'false');
  };
  const grid = el('div', { class: 'themes', role: 'radiogroup', 'aria-label': tr('Theme') }, THEMES.map((t) => {
    const b = el('button', { class: 'swatch', role: 'radio', 'data-theme': t.id, 'aria-checked': t.id === S.set.theme ? 'true' : 'false', title: t.note, onclick: (e) => pick(t.id, e) });
    b.innerHTML = t.svg();
    b.append(el('i'), el('b', {}, t.name), ...(t.name === t.kanji ? [] : [el('em', { lang: 'ja' }, t.kanji)]));
    return b;
  }));
  grid.addEventListener('keydown', (e) => {
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const d = { ArrowRight: 1, ArrowDown: cols, ArrowLeft: -1, ArrowUp: -cols }[e.key];
    if (d == null) return;
    e.preventDefault();
    const n = (THEMES.findIndex((t) => t.id === S.set.theme) + d + THEMES.length) % THEMES.length;
    pick(THEMES[n].id);
    grid.children[n].focus();
  });
  return grid;
}

/** Each by its own name, the same in every language. */
const LANGUAGES = [['en', 'English'], ['de', 'Deutsch'], ['es', 'Español'], ['ru', 'Русский'], ['zh', '中文'], ['ja', '日本語'], ['ko', '한국어']];
function languageSelect() {
  const now = LANGUAGES.find(([tag]) => tag === S.set.language)?.[0] || '';
  return el('select', { id: 'language', class: 'kr-select', onchange: (e) => setLanguage(e.target.value) },
    [['', tr('Same as Windows')], ...LANGUAGES].map(([tag, name]) => el('option', { value: tag, selected: tag === now, lang: tag || null }, name)));
}

/** Everything is said anew, and Settings stays open where it was. */
let speaking = 0;
async function setLanguage(tag) {
  const turn = ++speaking;
  S.set.language = tag;
  saveSettings();
  const words = await invoke('words', { chosen: tag });
  if (turn !== speaking) return;
  setWords(words);
  pageWords();
  status();
  const top = $('canvas').scrollTop, at = $('layer').querySelector('.dialog')?.scrollTop;
  if (S.mode === 'images') { renderRail(); renderBar(); renderImages(); } else renderShelf();
  $('canvas').scrollTop = top;
  if (!$('language')) return; // Settings was closed meanwhile
  settingsDialog();
  $('layer').querySelector('.dialog').scrollTop = at;
  $('language').focus({ preventScroll: true });
}

/** What stands in index.html itself. */
function pageWords() {
  for (const [id, label] of [['w-min', tr('Minimize')], ['w-max', tr('Maximize')], ['w-close', tr('Close')], ['rail', tr('Libraries')]]) $(id).setAttribute('aria-label', label);
  noticeWords();
}

function settingsDialog() {
  const grid = themeGrid();
  const copy = el('small', {}, tr('Checking the spare shelf…'));
  invoke('last_good_copy').then((when) => {
    copy.textContent = when ? tr('Last good shelf copy: {when}', { when: new Date(when).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) }) : tr('No readable shelf copy yet');
  }).catch(() => { copy.textContent = tr('Couldn’t check the spare shelf'); });
  const covers = el('small', {}, S.coversDir || tr('Pictures named after each game’s folder'));
  const stop = el('button', { class: 'kr-btn kr-btn--sm kr-btn--ghost', onclick: async () => { await dropCovers(); covers.textContent = tr('Pictures named after each game’s folder'); stop.hidden = true; } }, tr('Stop using it'));
  stop.hidden = !S.coversDir;
  const removed = S.hidden > 0 && el('div', {}, el('span', {}, tr('Removed games: {n}', { n: S.hidden }), el('small', {}, tr('Games you took off the shelf. Their files are untouched'))),
    el('button', { class: 'kr-btn kr-btn--sm', onclick: async () => {
      applySnapshot(await invoke('unhide_games'));
      removed.remove();
      status(tr('The removed games are back on the shelf'), 'ok');
      if (S.mode === 'shelf') { const top = $('canvas').scrollTop; renderShelf(); $('canvas').scrollTop = top; }
    } }, tr('Put them back')));
  const d = dialog(el('h2', {}, tr('Themes and settings')), grid,
    el('div', { class: 'options' },
      el('label', {}, el('span', {}, tr('Language')), languageSelect()),
      el('label', {}, el('span', {}, tr('Movement'), el('small', {}, tr('Petals, sparks and flames in the scene, and things that slide'))),
        el('input', { class: 'switch', type: 'checkbox', role: 'switch', checked: !S.set.calm, onchange: (e) => { S.set.calm = !e.target.checked; saveSettings(); drawScene(); } })),
      el('label', {}, el('span', {}, tr('Game pictures'), el('small', {}, tr('View and save the artwork inside RPG Maker and WOLF RPG games you own'))),
        el('input', { class: 'switch', type: 'checkbox', role: 'switch', checked: !!S.set.pics, onchange: (e) => setPics(e.target.checked) })),
      el('div', {}, el('span', {}, tr('Covers folder'), covers), stop, el('button', { class: 'kr-btn kr-btn--sm', onclick: async () => { if (await pickCovers()) { covers.textContent = S.coversDir; stop.hidden = false; } } }, tr('Choose'))),
      el('div', {}, el('span', {}, tr('Libraries'), el('small', {}, tr('Kura looks for new games each time it opens')), copy), el('button', { class: 'kr-btn kr-btn--sm', onclick: rescan }, tr('Look now'))),
      removed,
      el('div', {}, el('span', {}, tr('Problems'), el('small', {}, tr('What went wrong in Kura, without the names of your games'))), el('button', { id: 'problems-open', class: 'kr-btn kr-btn--sm', 'aria-haspopup': 'dialog', onclick: problemsDialog }, tr('Show')))),
    el('div', { class: 'row' }, el('button', { class: 'kr-btn kr-btn--play', onclick: closeLayer }, tr('Done'))));
  d.classList.add('dialog--wide');
  grid.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
}

async function pickCovers() {
  const path = await T.dialog.open({ directory: true, title: tr('Covers folder: images named after each game’s folder') });
  if (!path) return false;
  await invoke('set_covers_dir', { path });
  S.coversDir = path;
  rescan();
  return true;
}
async function dropCovers() { await invoke('set_covers_dir', { path: null }); S.coversDir = null; rescan(); }

function appMenu(x, y) {
  menu(x, y, [
    { label: tr('Add library'), icon: 'plus', fn: addLibrary },
    { label: tr('Rescan libraries'), icon: 'refresh', key: 'F5', fn: rescan },
    S.set.pics && { label: tr('Open a game’s images'), icon: 'image', key: 'Ctrl+O', fn: pickImages },
    '-',
    { label: tr('Themes and settings'), icon: 'palette', key: 'Ctrl+,', fn: settingsDialog },
    { label: S.set.rail ? tr('Hide the rail||the list at the left side') : tr('Show the rail||the list at the left side'), icon: 'list', key: 'Ctrl+B', fn: toggleRail },
  ].filter(Boolean));
}

function toggleRail() {
  S.set.rail = !S.set.rail;
  document.body.classList.toggle('no-rail', !S.set.rail);
  saveSettings();
}

// ---------------------------------------------------------------- keyboard

/** Left and right in one of Home's rows. */
function moveInRow(e) {
  const row = e.target.closest('.strip__row'), all = row.children, n = all.length, cur = [...all].indexOf(chosenIn(row));
  const d = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n }[e.key];
  if (d == null || e.ctrlKey || e.altKey) return;
  e.preventDefault();
  const next = all[Math.max(0, Math.min(n - 1, cur < 0 ? 0 : cur + d))];
  select(next.dataset.path);
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function moveInGrid(e) {
  if (!S.grid) return false;
  const cols = S.grid.cols, n = S.grid.items.length;
  const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols, Home: -n, End: n, PageUp: -cols * 4, PageDown: cols * 4 }[e.key];
  if (d == null) return false;
  if (S.mode === 'images') {
    const im = S.img;
    const next = Math.max(0, Math.min(n - 1, (im.cursor < 0 ? 0 : im.cursor + d)));
    if (e.shiftKey && im.cursor >= 0) im.sel.add(im.list[next].i); else im.sel = new Set([im.list[next].i]);
    im.cursor = next;
    S.grid.reveal(next);
    markThumbs();
  } else {
    const cur = S.grid.items.findIndex((g) => g.path === S.sel);
    const next = Math.max(0, Math.min(n - 1, cur < 0 ? 0 : cur + d));
    S.grid.reveal(next);
    select(S.grid.items[next].path);
  }
  return true;
}

// Keys that belong to a web browser, not to Kura: reload, print, find, caret browsing, save page.
addEventListener('keydown', (e) => {
  if (/^F[357]$/.test(e.key) || (e.ctrlKey && !e.altKey && /^[rpgjus]$/i.test(e.key))) e.preventDefault();
}, true);

addEventListener('keydown', (e) => {
  if (choosingShelf) return;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
  const layer = $('layer').childElementCount > 0;
  if (e.key === 'Escape') {
    if (layer) closeLayer();
    else if (typing) { document.activeElement.blur(); if (S.mode === 'shelf' && S.q) { S.q = ''; renderShelf(); } }
    else if (S.mode === 'images') closeImages();
    else if (S.sel) select(null);
    return;
  }
  // An open picture keeps its keys even when a click took the focus elsewhere.
  const box = $('layer').querySelector('.lightbox');
  if (box && !box.contains(document.activeElement)) {
    e.preventDefault();
    box.focus();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }));
  }
  if (layer) return;
  // Enter on a button presses that button, nothing else.
  if (e.key === 'Enter' && (e.repeat || document.activeElement?.tagName === 'BUTTON')) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('search')?.focus(); $('search')?.select(); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleRail(); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 'o') { e.preventDefault(); if (S.set.pics) pickImages(); return; }
  if (e.ctrlKey && e.key === ',') { e.preventDefault(); settingsDialog(); return; }
  if (e.key === 'F5') { e.preventDefault(); rescan(); return; }
  if (typing) return;
  if (S.mode === 'images') {
    const im = S.img;
    if (e.ctrlKey && e.key.toLowerCase() === 'e') { e.preventDefault(); exportDialog(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); im.sel = new Set(im.list.map((x) => x.i)); markThumbs(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'c' && im.cursor >= 0) copyImage(im.list[im.cursor]);
    else if (e.key === 'Enter' && im.cursor >= 0) lightbox(im.cursor);
    else if (e.key === 'Backspace') closeImages();
    else if (moveInGrid(e)) e.preventDefault();
    return;
  }
  if (e.ctrlKey && ['1', '2', '3'].includes(e.key)) { setView(VIEWS[+e.key - 1][0]); return; }
  if (e.key === 'Enter' && S.sel) play(S.sel);
  else if (moveInGrid(e)) e.preventDefault();
});
addEventListener('contextmenu', (e) => { if (!/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) e.preventDefault(); });

// ---------------------------------------------------------------- start

listen('library', (ev) => {
  const top = $('canvas').scrollTop;
  const before = JSON.stringify([S.libs, S.games]);
  applySnapshot(ev.payload);
  S.scanning = false;
  // Nothing changed on disk: leave the shelf exactly as it is.
  if (S.mode !== 'shelf' || ((S.grid || atHome()) && before === JSON.stringify([S.libs, S.games]))) return;
  renderShelf();
  $('canvas').scrollTop = top;
});
listen('tauri://drag-drop', (ev) => { if (!choosingShelf) dropFolder(ev.payload || {}); });

listen('save-failed', (ev) => {
  const news = $('shelf-news');
  // It says the same already.
  if (news.hidden || news.dataset.what !== 'locked') { S.unsaved = ev.payload; drawStatus(); aloud($('status-left').textContent); }
});
listen('saved', () => { S.unsaved = null; drawStatus(); });

/** What Kura was started with: a game folder, or --settings from the suite's hub. */
function openArg(arg) {
  if (arg === '--settings') settingsDialog();
  else if (arg && S.set.pics) openImages(arg);
  else if (arg) status(tr('Looking inside games is switched off.'), '', { label: tr('Switch it on'), fn: () => { setPics(true); openImages(arg); } });
}
listen('open-arg', (ev) => { if (!choosingShelf) openArg(ev.payload); });

const win = T.window.getCurrentWindow();
$('w-min').onclick = () => win.minimize();
$('w-max').onclick = () => win.toggleMaximize();
if (win.onCloseRequested) win.onCloseRequested(beforeClose);
$('w-close').onclick = () => win.close();

// No scan, default settings write or launch request until the person decides.
let choosingShelf = false;
function compareShelves(options) {
  choosingShelf = true;
  return new Promise((resolve) => {
    const note = el('p', { role: 'alert' });
    const search = el('input', { type: 'search', class: 'kr-input', placeholder: tr('Find a game in both shelves'), 'aria-label': tr('Find a game in both shelves') });
    let busy = false;
    const cancel = el('button', { class: 'kr-btn', onclick: () => { if (!busy) win.close(); } }, tr('Close without choosing'));
    async function choose(older) {
      if (busy) return;
      busy = true;
      for (const button of box.querySelectorAll('button')) button.disabled = true;
      try {
        await invoke('choose_shelf', { older });
        choosingShelf = false;
        closeLayer();
        resolve();
      } catch (e) {
        note.textContent = String(e);
        for (const button of box.querySelectorAll('button')) button.disabled = false;
        busy = false;
      }
    }
    const refresh = [];
    function card({ games, missing }, index) {
      const heading = index ? tr('Spare copy') : tr('Current shelf');
      const list = el('ul', { tabindex: 0, 'aria-label': heading });
      const count = el('small');
      refresh.push(() => {
        const q = search.value.trim().toLowerCase();
        const found = q ? games.filter(([name]) => name.toLowerCase().includes(q)) : games;
        count.textContent = found.length > 100 ? tn('First 100 of {n} matches', found.length) : tn('{n} matches', found.length);
        list.replaceChildren(...found.slice(0, 100).map(([name, favorite, plays]) =>
          el('li', {}, (favorite ? '★ ' : '') + name, el('small', {}, tn('{n} plays', plays)))));
        list.scrollTop = 0;
      });
      return el('section', {}, el('h3', {}, heading),
        el('p', {}, tn('{n} games', games.length), ' · ', tn('{n} favorites', games.filter(g => g[1]).length)),
        el('small', {}, missing ? tn('{n} entries without a folder', missing) : tr('All entries have folders')),
        list, count, el('button', { class: 'kr-btn', onclick: () => choose(!!index) }, index ? tr('Use spare copy') : tr('Use current shelf')));
    }
    const box = el('div', { class: 'dialog shelf-choice', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'choice-heading' },
      el('h2', { id: 'choice-heading' }, tr('Which shelf should Kura open?')),
      el('p', {}, tr('Some game entries have no folder. Kura keeps both original files and opens the games with folders from the shelf you choose.')),
      search, el('div', { class: 'shelf-versions' }, options.map(card)), note, cancel);
    search.oninput = () => refresh.forEach(update => update());
    search.oninput();
    showLayer(el('div', { class: 'scrim' }, box));
    search.focus();
  });
}

(async function start() {
  setWords(WORDS);
  pageWords();
  const options = await invoke('shelf_options');
  if (options) {
    invoke('reveal').catch(() => win.show());
    await compareShelves(options);
  }
  const snap = await invoke('load_state');
  Object.assign(S.set, snap.settings || {});
  // The language stands in the shelf that was just chosen.
  if (options) { setWords(await invoke('words', { chosen: String(S.set.language || '') })); pageWords(); }
  // Kura 0.2 had no home page, and its shelves are now part of it.
  if (!snap.settings?.home) {
    S.set.home = true; S.set.lib = 'home';
    // Looking inside games was always on back then: it stays on for a shelf from that time.
    S.set.pics = snap.libraries.length > 0;
    saveSettings();
  }
  if (!VIEWS.some(([v]) => v === S.set.view)) S.set.view = 'grid';
  S.set.theme = themeOf(S.set.theme).id;
  document.documentElement.dataset.theme = S.set.theme;
  syncTitleBar();
  rememberTheme();
  applySnapshot(snap);
  renderShelf();
  await Promise.race([document.fonts.ready, new Promise((go) => setTimeout(go, 300))]);
  invoke('reveal').catch(() => win.show());
  startNotices();
  rescan();
  openArg(await invoke('initial_arg'));
})();
