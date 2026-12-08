// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

// Kura interface. No framework and no build step: the window paints the cached shelf
// as soon as this file runs, and every grid only builds the tiles that are on screen.
'use strict';

const T = window.__TAURI__;
const invoke = T.core.invoke;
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

const fmt = (n) => Number(n).toLocaleString('en-US');
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many || one + 's'}`;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const baseName = (p) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop();

function bytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

function when(ms) {
  if (!ms) return 'Never';
  const day = 86400000;
  const d = new Date(ms);
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / day);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days} days ago`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ---------------------------------------------------------------- virtual grid

class VGrid {
  // o: { min, gap, pad, stretch, cols, height(w), render(item, i), board(w): how far down a cell its shelf is }
  constructor(host, o) {
    this.host = host;
    this.o = o;
    this.items = [];
    this.live = new Map();
    this.cols = 1;
    this.spacer = el('div', { class: 'vg' });
    $('page').replaceChildren(this.spacer);
    this.onScroll = () => this.draw();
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
      e.style.position = 'absolute';
      e.style.width = `${this.w}px`;
      e.style.height = `${this.h}px`;
      e.style.transform = `translate(${this.left + c * (this.w + gap)}px, ${pad + r * rh}px)`;
      this.spacer.append(e);
      this.live.set(i, e);
    }
  }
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
  libs: [], games: [], coversDir: null, scanning: false,
  set: { view: 'grid', sort: 'name', sdir: 1, lib: 'home', size: 190, calm: false, thumb: 180, theme: 'night', isort: 'name', idir: 1, skipSmall: false, openAfter: true, rail: true },
  q: '', sel: null, pick: null, mode: 'shelf', grid: null, shelfScroll: 0,
  img: null, // { id, title, kind, root, cg_dir, folders, entries, sizes, folder, q, sel:Set, cursor, list }
  exporting: null,
};

let saveTimer = 0;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => invoke('save_settings', { settings: S.set }), 300);
}

function applySnapshot(snap) {
  S.libs = snap.libraries;
  S.games = snap.games;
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

let flashTimer = 0;
function baseStatus() {
  if (S.mode === 'images' && S.img) {
    const n = S.img.sel.size;
    return n > 1 ? `${fmt(n)} of ${plural(S.img.list.length, 'image')} selected` : '';
  }
  return '';
}
function status(text, kind, action) {
  clearTimeout(flashTimer);
  const left = $('status-left');
  left.className = kind || '';
  left.replaceChildren(text || baseStatus());
  if (action) left.append(el('button', { class: 'linkish', onclick: action.fn }, action.label));
  if (text) flashTimer = setTimeout(() => status(), 8000);
  statusBox();
}
/** The status bubble is only there while it has something to say. */
function statusBox() { $('status').hidden = !$('status-left').textContent && !$('status-right').childElementCount; }

function progress(label, done, total, beni) {
  const right = $('status-right');
  if (label == null) { right.replaceChildren(); return statusBox(); }
  right.replaceChildren(el('div', { class: 'kr-progress' + (beni ? ' kr-progress--scan' : '') },
    el('span', {}, label),
    el('div', { class: 'kr-progress__track' }, el('div', { class: 'kr-progress__fill', style: `width:${total ? (done / total) * 100 : 0}%` })),
    el('span', { class: 'kr-progress__count' }, `${fmt(done)} / ${fmt(total)}`),
    !beni && el('button', { class: 'kr-btn kr-btn--sm kr-btn--ghost', onclick: () => invoke('cancel_export') }, 'Cancel')));
  statusBox();
}

// ---------------------------------------------------------------- layer: menus and dialogs

let closeBox = null; // an open picture puts full screen back when it closes
function closeLayer() {
  const box = closeBox;
  closeBox = null;
  $('layer').replaceChildren();
  $('app').inert = false;
  if (box) box();
}
/** What's behind a menu, dialog or picture can't be clicked or reached with Tab. */
function showLayer(node) { $('layer').append(node); $('app').inert = true; }

function menu(x, y, items) {
  closeLayer();
  const m = el('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { m.append(el('hr')); continue; }
    m.append(el('button', { class: it.danger ? 'danger' : '', role: 'menuitem', onclick: () => { closeLayer(); it.fn(); } },
      it.icon ? icon(it.icon) : el('span', { class: 'kr-icon' }), it.label, it.key && el('kbd', {}, it.key)));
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
  const d = el('div', { class: 'dialog', role: 'dialog' }, ...kids);
  const scrim = el('div', { class: 'scrim', onmousedown: (e) => { if (e.target === scrim) closeLayer(); } }, d);
  showLayer(scrim);
  return d;
}

/** A destructive button asks once more in place instead of opening a dialog. */
function armButton(label, armed, fn, cls) {
  let t = 0, on = false;
  const b = el('button', { class: cls || 'kr-btn kr-btn--danger', onclick: () => {
    if (on) return fn();
    on = true; b.textContent = armed;
    t = setTimeout(() => { on = false; b.textContent = label; }, 3000);
  } }, label);
  return b;
}

// ---------------------------------------------------------------- shelf: data

/** The places in the rail that aren't libraries. */
const PLACES = {
  home: { name: 'Home', icon: 'home', has: () => true },
  all: { name: 'All games', icon: 'library', has: () => true },
  recent: { name: 'Recently played', icon: 'clock', has: (g) => g.last_played > 0 },
  fav: { name: 'Favorites', icon: 'star', has: (g) => g.favorite },
  fresh: { name: 'Not played yet', icon: 'box', has: (g) => !g.plays && !g.last_played && !g.finished },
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
  name: { asc: true, label: 'Name', cmp: (a, b) => collator.compare(a.name, b.name) },
  added: { label: 'Date added', cmp: (a, b) => b.added - a.added },
  modified: { label: 'Date modified', cmp: (a, b) => b.modified - a.modified },
  played: { label: 'Last played', cmp: (a, b) => b.last_played - a.last_played },
  plays: { label: 'Play count', cmp: (a, b) => b.plays - a.plays },
  engine: { asc: true, label: 'Engine', cmp: (a, b) => (!a.engine - !b.engine) || collator.compare(a.engine, b.engine) },
  library: { asc: true, label: 'Library', cmp: (a, b) => collator.compare(libName(a), libName(b)) },
  favorite: { label: 'Favorites first', cmp: (a, b) => b.favorite - a.favorite },
  finished: { label: 'Unfinished first', cmp: (a, b) => a.finished - b.finished },
};

function libTitle() {
  if (S.set.lib === 'home' && S.q.trim()) return 'All games';
  return PLACES[S.set.lib]?.name || (S.libs.find((x) => x.path === S.set.lib) || {}).name || 'Library';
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
  if (s === 'played') return g.last_played ? `Played ${when(g.last_played).toLowerCase()}` : 'Never played';
  if (s === 'added') return `Added ${when(g.added).toLowerCase()}`;
  if (s === 'modified') return g.modified ? `Modified ${when(g.modified).toLowerCase()}` : 'Not modified';
  if (s === 'engine') return g.engine || 'Unknown engine';
  if (s === 'library') return libName(g);
  return g.plays ? `Played ${plural(g.plays, 'time')}` : 'Never played';
}

function gameHandlers(g) {
  return {
    onclick: () => select(g.path),
    ondblclick: () => play(g.path),
    oncontextmenu: (e) => { e.preventDefault(); select(g.path); gameMenu(e.clientX, e.clientY, g); },
  };
}

const mark = (g) => [g.favorite && el('span', { class: 'kin', title: 'Favorite' }, icon('star', 'star')), g.finished && el('span', { class: 'kin', title: 'Finished' }, icon('check'))];

/** A box on a shelf: w wide, its board h further down. */
function cardEl(g, w, h) {
  const stand = standEl(g, w, h - 14);
  stand.append(el('button', { class: 'kr-btn kr-btn--sm kr-btn--play kr-card__play', tabindex: '-1', onclick: (e) => { e.stopPropagation(); play(g.path); }, ondblclick: (e) => e.stopPropagation() }, icon('play'), 'Play'));
  const card = el('div', { class: 'kr-card', 'data-path': g.path, 'aria-selected': S.sel === g.path ? 'true' : 'false', title: g.name, ...gameHandlers(g) },
    stand, el('div', { class: 'tag' }, el('div', { class: 'kr-card__title' }, g.name), el('div', { class: 'kr-card__meta' }, mark(g), el('span', {}, factFor(g)))));
  card.style.setProperty('--bh', h);
  return card;
}
const boardAt = (w) => Math.round(w * 0.75) + 14;

/** Stable, so a game's spine looks the same every time. */
const hash = (t) => { let h = 7; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return h; };

/** A box seen from its side. Its colors are the cover's own left edge, stretched soft. */
function spineEl(g) {
  const face = el('div', {}, el('canvas', { width: 3, height: 14 }), g.favorite && icon('star', 'star'), el('span', { class: 't' }, g.name), g.finished && icon('check'));
  if (g.cover) {
    const img = new Image();
    img.onload = () => { DIMS.set(img.src, [img.naturalWidth, img.naturalHeight]); const c = face.firstChild.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(img, 0, 0, img.naturalWidth * 0.3, img.naturalHeight, 0, 0, 3, 14); };
    img.src = coverUrl(g);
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
  if (s === 'added') return ['Date added', g.added];
  if (s === 'modified') return ['Date modified', g.modified];
  return ['Last played', g.last_played];
}

function rowEl(g) {
  return el('div', { class: 'kr-row', 'data-path': g.path, 'aria-selected': S.sel === g.path ? 'true' : 'false', title: g.name, ...gameHandlers(g) },
    standEl(g, 66, 48),
    el('div', { class: 'kr-row__title' }, g.name),
    el('div', { class: 'kr-row__cell', style: 'width:132px' }, engineBadge(g)),
    el('div', { class: 'kr-row__cell' }, g.favorite && el('span', { class: 'kr-badge kr-badge--kin' }, icon('star'), 'Favorite')),
    el('div', { class: 'kr-row__cell', title: rowDate(g)[0] }, when(rowDate(g)[1])),
    el('div', { class: 'kr-row__cell kr-row__cell--data' }, plural(g.plays, 'play')));
}

// ---------------------------------------------------------------- shelf: render

function renderRail() {
  const rail = $('rail');
  if (S.mode === 'images' && S.img) {
    rail.className = 'kr-rail kr-rail--viewer';
    const im = S.img;
    const counts = im.folders.map(() => 0);
    for (const e of im.entries) counts[e.f]++;
    const row = (f, ic, name, count) => el('button', { class: 'kr-rail__row', 'aria-current': im.folder === f ? 'true' : null, title: name,
      onclick: () => { im.folder = f; im.sel.clear(); im.cursor = -1; renderRail(); renderImages(); } },
      icon(ic), el('span', { class: 'kr-rail__name' }, name), el('span', { class: 'kr-rail__count' }, fmt(count)));
    rail.replaceChildren(
      el('button', { class: 'kr-rail__row', onclick: closeImages }, icon('back'), el('span', { class: 'kr-rail__name' }, 'Back to the shelf'), el('span', { class: 'kr-rail__count' }, 'Esc')),
      row(null, 'image', 'All images', im.entries.length),
      el('div', { class: 'kr-rail__head' }, 'Folders'),
      ...im.folders.map((f, i) => row(i, 'folder', f, counts[i])));
    return;
  }
  rail.className = 'kr-rail';
  const row = (key, ic, name, count, lib) => el('button', { class: 'kr-rail__row', 'aria-current': S.set.lib === key ? 'true' : null, title: lib ? lib.path : name,
    onclick: () => go(key),
    oncontextmenu: lib && ((e) => { e.preventDefault(); libMenu(e.clientX, e.clientY, lib); }) },
    icon(ic), el('span', { class: 'kr-rail__name' }, name),
    lib && lib.missing ? el('span', { class: 'kr-rail__alert', title: 'This folder is missing' }, icon('alert')) : count != null && el('span', { class: 'kr-rail__count' }, fmt(count)));
  const n = (f) => S.games.filter(f).length;
  rail.replaceChildren(
    ...Object.entries(PLACES).map(([k, p]) => row(k, p.icon, p.name, k === 'home' ? null : n(p.has))),
    el('div', { class: 'kr-rail__head' }, 'Libraries'),
    ...S.libs.map((l) => row(l.path, 'folder', l.name, n((g) => g.lib === l.path), l)),
    el('div', { class: 'rail-foot' },
      el('button', { class: 'kr-rail__row', onclick: addLibrary }, icon('plus'), el('span', { class: 'kr-rail__name' }, 'Add library')),
      S.set.pics && el('button', { class: 'kr-rail__row', onclick: pickImages }, icon('image'), el('span', { class: 'kr-rail__name' }, 'Open images'), el('span', { class: 'kr-rail__count' }, 'Ctrl+O')),
      el('button', { class: 'kr-rail__row', onclick: settingsDialog }, icon('palette'), el('span', { class: 'kr-rail__name' }, 'Settings'), el('span', { class: 'chip' }, themeOf(S.set.theme).kanji))));
}

/** Opens a place or a library. */
function go(lib) {
  S.set.lib = lib; S.sel = null; S.q = '';
  saveSettings();
  renderShelf();
  $('canvas').scrollTop = 0;
}

function sortSelect(options, value, onchange) {
  return el('select', { class: 'kr-select', 'aria-label': 'Sort', onchange: (e) => onchange(e.target.value) },
    options.map(([v, label]) => el('option', { value: v, selected: v === value }, label)));
}

const VIEWS = [['grid', 'grid', 'Boxes'], ['spines', 'spines', 'Spines'], ['list', 'list', 'List']];
function setView(v) {
  if (atHome()) S.set.lib = 'all';
  S.set.view = v;
  saveSettings();
  renderShelf();
}

let finder;
function renderBar() {
  const bar = $('bar');
  if (S.mode === 'images' && S.img) return renderImageBar();
  const home = atHome(), sorted = !home && S.set.lib !== 'recent';
  // The box stays where it is for good: taking it out of the page would break off Japanese typing.
  finder ||= el('label', { class: 'kr-input' }, icon('search'), el('input', { id: 'search', spellcheck: 'false',
    oninput: (e) => { const was = atHome(); S.q = e.target.value; if (was !== atHome()) renderBar(); drawShelf(); } }), el('span', { class: 'kr-kbd' }, 'Ctrl+F'));
  const search = finder.querySelector('input');
  search.placeholder = `Search ${plural(S.games.length, 'game')}`;
  if (search.value !== S.q) search.value = S.q;
  const seg = (v, ic, label) => el('button', { 'aria-pressed': S.set.view === v ? 'true' : 'false', title: label, 'aria-label': label, onclick: () => setView(v) }, icon(ic));
  if (finder.parentNode === bar) while (bar.lastChild !== finder) bar.lastChild.remove(); else bar.replaceChildren(finder);
  bar.append(...[
    el('span', { class: 'grow' }),
    sorted && sortSelect(Object.entries(SHELF_SORTS).map(([v, o]) => [v, o.label]), S.set.sort,
      (v) => { S.set.sort = v; S.set.sdir = 1; saveSettings(); renderBar(); drawShelf(); }),
    sorted && el('button', { class: 'kr-btn kr-btn--ghost kr-btn--icon', 'aria-label': 'Reverse order', title: 'Reverse order',
      onclick: () => { S.set.sdir = -(S.set.sdir || 1); saveSettings(); renderBar(); drawShelf(); } }, icon(!!(SHELF_SORTS[S.set.sort] || SHELF_SORTS.name).asc === (S.set.sdir || 1) > 0 ? 'up' : 'down')),
    !home && S.set.view === 'grid' && el('input', { class: 'kr-range', type: 'range', min: '140', max: '340', step: '10', value: S.set.size, 'aria-label': 'Box size', title: 'Box size',
      oninput: (e) => { S.set.size = +e.target.value; saveSettings(); if (S.grid) { S.grid.o.min = S.set.size; S.grid.layout(); } } }),
    !home && el('div', { class: 'kr-seg', role: 'group', 'aria-label': 'View' }, VIEWS.map(([v, ic, label], i) => seg(v, ic, `${label} (Ctrl+${i + 1})`))),
    el('button', { class: 'kr-btn kr-btn--ghost kr-btn--icon', 'aria-label': 'More', title: 'More', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); appMenu(r.right - 220, r.bottom + 4); } }, icon('more')),
  ].filter(Boolean));
}

/** No libraries yet: what Kura is, and a look to choose. */
function welcome() {
  $('head').replaceChildren(
    el('div', { class: 'hero__text hello' }, el('h1', {}, 'Welcome to Kura'),
      el('p', {}, 'Choose the folder your games are in, with each game in a folder of its own. Kura puts them on the shelf with their covers.'),
      el('div', { class: 'acts' },
        el('button', { class: 'kr-btn kr-btn--play', onclick: addLibrary }, icon('plus'), 'Add library'),
        S.set.pics && el('button', { class: 'kr-btn', onclick: pickImages }, icon('image'), 'Open a game’s images'))),
    el('div', { class: 'plank' }));
  $('page').replaceChildren(el('section', { class: 'strip' }, el('h2', {}, 'Choose a look'), themeGrid()));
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

function drawHero() {
  const g = heroGame(), head = $('head');
  const H = Math.round($('band').clientHeight * 0.64);
  const kicker = S.pick === g.path ? 'The shelf picked this one' : g.last_played ? `Last played ${when(g.last_played).toLowerCase()}` : 'New on the shelf';
  const about = [libName(g), g.engine, g.plays && `Played ${plural(g.plays, 'time')}`, g.finished && 'Finished'].filter(Boolean).join('  ·  ');
  const tile = el('div', { class: 'hero__box', ondblclick: () => play(g.path), onclick: () => select(g.path), oncontextmenu: gameHandlers(g).oncontextmenu }, standEl(g, Math.round(H * 1.28), H));
  head.replaceChildren(tile,
    el('div', { class: 'hero__text' }, el('div', { class: 'kicker' }, kicker), el('h1', { class: g.name.length > 46 ? 'long' : null, title: g.name, onclick: () => select(g.path) }, g.name), el('p', {}, about),
      el('div', { class: 'acts' },
        el('button', { class: 'kr-btn kr-btn--play', onclick: () => play(g.path) }, icon('play'), 'Play'),
        canDecrypt(g) && el('button', { class: 'kr-btn', onclick: () => openImages(g.path) }, icon('image'), 'Pictures'),
        S.games.length > 1 && el('button', { class: 'kr-btn', title: 'Let the shelf pick a game you haven’t finished', onclick: draw }, icon('dice'), 'Pick for me'))),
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
  const strip = (title, list, more) => {
    if (!list.length) return null;
    const row = el('div', { class: 'strip__row planks' }, list.slice(0, 16).map((g) => { const c = cardEl(g, W, H); c.style.width = `${W}px`; return c; }));
    row.style.setProperty('--bh', H);
    row.style.setProperty('--row', '100%');
    return el('section', { class: 'strip' }, el('h2', {}, title, more && el('button', { onclick: () => go(more) }, `All ${fmt(list.length)}`)), row);
  };
  const by = (key, has) => S.games.filter(has || (() => true)).sort((a, b) => b[key] - a[key]);
  const fan = (l) => {
    const list = S.games.filter((g) => g.lib === l.path), top = [...list].filter((g) => g.cover).sort((a, b) => b.favorite - a.favorite || b.last_played - a.last_played).slice(0, 3);
    const tile = el('button', { class: 'lib', title: l.path, onclick: () => go(l.path), oncontextmenu: (e) => { e.preventDefault(); libMenu(e.clientX, e.clientY, l); } },
      top.length > 0 && el('div', { class: 'lib__fan' }, top.map((g) => el('img', { src: coverUrl(g), alt: '', draggable: 'false' }))),
      el('div', {}, el('b', {}, l.name), el('span', {}, l.missing ? 'This folder is missing' : plural(list.length, 'game'))));
    tile.querySelectorAll('img').forEach((img, i) => img.style.setProperty('--i', top.length === 1 ? 1 : i));
    return tile;
  };
  const hero = heroGame(), keep = [...$('page').querySelectorAll('.strip__row')].map((x) => x.scrollLeft);
  $('page').replaceChildren(
    ...[strip('Keep playing', by('last_played', (g) => g.last_played > 0 && !g.finished && g !== hero).slice(0, 16)),
      strip('New on the shelf', by('added').slice(0, 16)),
      strip('Favorites', by('last_played', PLACES.fav.has), 'fav'),
      strip('Not played yet', by('added', PLACES.fresh.has), 'fresh'),
      el('section', { class: 'strip' }, el('h2', {}, 'Libraries'), el('div', { class: 'libs' }, S.libs.map(fan)))].filter(Boolean));
  $('page').querySelectorAll('.strip__row').forEach((x, i) => { x.scrollLeft = keep[i] || 0; });
}

function drawShelf() {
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
  const said = [libTitle(), `${plural(games.length, 'game')}${S.q.trim() ? ` matching “${S.q.trim()}”` : ''}`];
  $('head').replaceChildren(el('div', { class: 'page-title' }, el('h1', { title: said[0] }, said[0]), el('p', {}, said[1])));
  if (!games.length) {
    const msg = S.q ? `No games match “${S.q}”` : S.set.lib === 'fav' ? 'No favorites yet. Right-click a game to add one.' : S.set.lib === 'recent' ? 'Nothing played yet' : S.set.lib === 'fresh' ? 'You’ve played everything' : S.scanning ? 'Looking through this library' : 'No games in this library';
    return page.replaceChildren(el('div', { class: 'empty' }, el('p', {}, msg)));
  }
  S.grid = S.set.view === 'list' ? new VGrid(canvas, { cols: 1, gap: 2, pad: 16, height: () => 60, render: rowEl })
    : S.set.view === 'spines' ? new VGrid(canvas, { min: 42, gap: 3, pad: 28, height: () => 272, board: () => 250, render: (g) => { const e = spineEl(g); e.style.paddingBottom = '22px'; return e; } })
      : new VGrid(canvas, { min: S.set.size, gap: 24, pad: 24, stretch: true, board: boardAt, height: (w) => boardAt(w) + 76, render: (g) => cardEl(g, S.grid.w, boardAt(S.grid.w)) });
  S.grid.set(games);
}

function renderShelf() {
  document.body.classList.toggle('no-rail', !S.set.rail);
  renderRail();
  renderBar();
  drawShelf();
  renderDetail();
  status();
}

function markSelection() {
  for (const e of $('canvas').querySelectorAll('[data-path]')) e.setAttribute('aria-selected', e.dataset.path === S.sel ? 'true' : 'false');
}

function select(path) {
  S.sel = path;
  markSelection();
  renderDetail();
}

function renderDetail() {
  const d = $('detail');
  const g = S.mode === 'shelf' && S.sel ? game(S.sel) : null;
  d.hidden = !g;
  if (!g) return;
  const stepper = el('span', { class: 'stepper' },
    el('button', { class: 'kr-btn', 'aria-label': 'One fewer play', onclick: () => patch(g.path, { plays: Math.max(0, g.plays - 1) }) }, '−'),
    el('span', {}, fmt(g.plays)),
    el('button', { class: 'kr-btn', 'aria-label': 'One more play', onclick: () => patch(g.path, { plays: g.plays + 1 }) }, '+'));
  const top = d.scrollTop;
  d.replaceChildren(
    el('button', { class: 'kr-btn kr-btn--ghost kr-btn--icon close-x', 'aria-label': 'Close', onclick: () => select(null) }, icon('x')),
    el('div', { class: 'stage' }, g.cover && el('img', { class: 'aura', src: coverUrl(g), alt: '', draggable: 'false' }), el('div', { class: 'plank' }), standEl(g, 296, 232)),
    el('div', { class: 'facts' },
      el('h1', {}, g.name),
      el('button', { class: 'kr-btn kr-btn--play play', onclick: () => play(g.path) }, icon('play'), 'Play'),
      el('div', { class: 'pair' },
        S.set.pics && el('button', { class: 'kr-btn wide' + (canDecrypt(g) ? ' kr-btn--export' : ''), onclick: () => openImages(g.path) }, icon('image'), 'View images'),
        el('button', { class: 'kr-btn', 'aria-pressed': g.favorite ? 'true' : 'false', onclick: () => patch(g.path, { favorite: !g.favorite }) }, icon('star', 'star'), 'Favorite'),
        el('button', { class: 'kr-btn', 'aria-pressed': g.finished ? 'true' : 'false', onclick: () => patch(g.path, { finished: !g.finished }) }, icon('check'), 'Finished'),
        el('button', { class: 'kr-btn' + (S.set.pics ? '' : ' wide'), onclick: () => openFolder(g.path) }, icon('folder'), 'Game folder'),
        S.set.pics && el('button', { class: 'kr-btn', onclick: () => openCg(g.path) }, icon('image'), 'CG set')),
      el('dl', {},
        g.engine && [el('dt', {}, 'Engine'), el('dd', {}, g.engine)],
        el('dt', {}, 'Plays'), el('dd', {}, stepper),
        el('dt', {}, 'Last played'), el('dd', {}, when(g.last_played)),
        el('dt', {}, 'Added'), el('dd', {}, when(g.added)),
        el('dt', {}, 'Library'), el('dd', {}, libName(g)),
        el('dt', {}, 'Starts'), el('dd', { class: 'data' }, g.exe ? baseName(g.exe) : 'Found automatically'),
        el('dt', {}, 'Folder'), el('dd', { class: 'data' }, g.path)),
      el('div', { class: 'badges' },
        el('button', { class: 'kr-btn kr-btn--sm', onclick: () => setCover(g.path) }, 'Set cover'),
        g.cover_user && el('button', { class: 'kr-btn kr-btn--sm kr-btn--ghost', onclick: () => clearCover(g.path) }, 'Reset cover'),
        el('button', { class: 'kr-btn kr-btn--sm', onclick: () => chooseExe(g.path) }, 'Choose executable'),
        g.exe && el('button', { class: 'kr-btn kr-btn--sm kr-btn--ghost', onclick: () => patch(g.path, { exe: null }) }, 'Find automatically'),
        armButton('Remove from shelf', 'Press again to remove', () => removeGame(g.path), 'kr-btn kr-btn--sm kr-btn--danger'))));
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
  const top = $('canvas').scrollTop;
  renderRail();
  drawShelf();
  $('canvas').scrollTop = top;
  renderDetail();
}

async function patch(path, p) { replaceGame(await invoke('patch_game', { path, patch: p })); }

// A double-click on Play, or Enter held down, starts a game once.
let started = { path: '', at: 0 };
async function play(path) {
  if (started.path === path && Date.now() - started.at < 2000) return;
  started = { path, at: Date.now() };
  try {
    const r = await invoke('play', { path });
    replaceGame(r.game);
    if (r.launched) status(`Started ${r.game.name}`, 'ok');
    else status('No executable found, so the folder was opened instead.', 'bad', { label: 'Choose executable', fn: () => chooseExe(path) });
  } catch (e) { status(String(e), 'bad'); }
}

async function openFolder(path) {
  if (!(await invoke('open_path', { path, select: false }))) status('This folder has moved, or its drive isn’t connected.', 'bad');
}

async function openCg(path) {
  if (!(await invoke('open_cg', { path }))) status('This game has no CG set yet.', '', { label: 'View images to export one', fn: () => openImages(path) });
}

async function setCover(path) {
  const src = await T.dialog.open({ title: 'Choose a cover', multiple: false, filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }] });
  if (!src) return;
  try { replaceGame(await invoke('set_cover', { path, src })); status('Cover updated', 'ok'); } catch (e) { status(String(e), 'bad'); }
}

async function clearCover(path) {
  try { replaceGame(await invoke('set_cover', { path, src: null })); } catch (e) { status(String(e), 'bad'); }
}

async function chooseExe(path) {
  const exe = await T.dialog.open({ title: 'Choose the file that starts this game', defaultPath: path, multiple: false, filters: [{ name: 'Programs', extensions: ['exe', 'bat', 'lnk'] }, { name: 'All files', extensions: ['*'] }] });
  if (exe) patch(path, { exe });
}

async function removeGame(path) {
  const g = game(path);
  applySnapshot(await invoke('hide_game', { path, hidden: true }));
  renderShelf();
  status(`Removed ${g ? g.name : 'the game'} from the shelf. Its files are untouched.`, '', { label: 'Undo', fn: async () => { applySnapshot(await invoke('hide_game', { path, hidden: false })); renderShelf(); } });
}

function gameMenu(x, y, g) {
  menu(x, y, [
    { label: 'Play', icon: 'play', key: 'Enter', fn: () => play(g.path) },
    S.set.pics && { label: 'View images', icon: 'image', fn: () => openImages(g.path) },
    '-',
    { label: 'Open game folder', icon: 'folder', fn: () => openFolder(g.path) },
    S.set.pics && { label: 'Open CG set', fn: () => openCg(g.path) },
    '-',
    { label: g.favorite ? 'Unfavorite' : 'Favorite', icon: 'star', fn: () => patch(g.path, { favorite: !g.favorite }) },
    { label: g.finished ? 'Mark as not finished' : 'Mark as finished', icon: 'check', fn: () => patch(g.path, { finished: !g.finished }) },
    { label: 'Set cover', fn: () => setCover(g.path) },
    { label: 'Choose executable', fn: () => chooseExe(g.path) },
    '-',
    { label: 'Remove from shelf', danger: true, fn: () => removeGame(g.path) },
  ].filter(Boolean));
}

const bare = (p) => String(p).replace(/[\\/]+$/, '').toLowerCase();
async function addLibrary(dropped) {
  const path = typeof dropped === 'string' ? dropped : await T.dialog.open({ directory: true, title: 'Add a library: a folder whose subfolders are games' });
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
    if (!(await invoke('is_folder', { path }))) return status('Drop the folder your games are in.', 'bad');
    if (S.mode === 'images') closeImages();
    if (S.libs.some((l) => bare(l.path) === bare(path))) return go(S.libs.find((l) => bare(l.path) === bare(path)).path);
    await addLibrary(path);
    const lib = S.libs.find((l) => bare(l.path) === bare(path));
    if (lib) status(`Added ${lib.name} as a library`, 'ok', { label: 'Undo', fn: async () => { applySnapshot(await invoke('remove_library', { path: lib.path })); S.set.lib = 'home'; saveSettings(); renderShelf(); } });
  };
  if (!S.set.pics) return add();
  menu((position?.x || 0) / devicePixelRatio, (position?.y || 0) / devicePixelRatio, [
    { label: 'Look at this game’s images', icon: 'image', fn: () => openImages(path) },
    { label: 'Add as a library', icon: 'plus', fn: add },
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
    { label: 'Open in Explorer', icon: 'folder', fn: () => openFolder(lib.path) },
    { label: 'Rename', fn: () => renameLibrary(lib) },
    '-',
    { label: 'Remove library', danger: true, fn: async () => {
      applySnapshot(await invoke('remove_library', { path: lib.path }));
      renderShelf();
      status(`Removed ${lib.name}. Its files are untouched.`, '', { label: 'Undo', fn: async () => {
        applySnapshot(await invoke('add_library', { path: lib.path }));
        applySnapshot(await invoke('rename_library', { path: lib.path, name: lib.name }));
        renderShelf(); rescan();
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
  dialog(el('h2', {}, 'Rename library'), el('p', {}, lib.path), input,
    el('div', { class: 'row' }, el('button', { class: 'kr-btn', onclick: closeLayer }, 'Cancel'), el('button', { class: 'kr-btn kr-btn--play', onclick: go }, 'Rename')));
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
  const grid = el('div', { class: 'themes', role: 'radiogroup', 'aria-label': 'Theme' }, THEMES.map((t) => {
    const b = el('button', { class: 'swatch', role: 'radio', 'data-theme': t.id, 'aria-checked': t.id === S.set.theme ? 'true' : 'false', title: t.note, onclick: (e) => pick(t.id, e) });
    b.innerHTML = t.svg();
    b.append(el('i'), el('b', {}, t.name), el('em', {}, t.kanji));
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

function settingsDialog() {
  const grid = themeGrid();
  const covers = el('small', {}, S.coversDir || 'Pictures named after each game’s folder');
  const stop = el('button', { class: 'kr-btn kr-btn--sm kr-btn--ghost', onclick: async () => { await dropCovers(); covers.textContent = 'Pictures named after each game’s folder'; stop.hidden = true; } }, 'Stop using it');
  stop.hidden = !S.coversDir;
  const d = dialog(el('h2', {}, 'Themes and settings'), grid,
    el('div', { class: 'options' },
      el('label', {}, el('span', {}, 'Movement', el('small', {}, 'Petals, sparks and flames in the scene, and things that slide')),
        el('input', { class: 'switch', type: 'checkbox', role: 'switch', checked: !S.set.calm, onchange: (e) => { S.set.calm = !e.target.checked; saveSettings(); drawScene(); } })),
      el('label', {}, el('span', {}, 'Game pictures', el('small', {}, 'View and save the artwork inside RPG Maker and WOLF RPG games you own')),
        el('input', { class: 'switch', type: 'checkbox', role: 'switch', checked: !!S.set.pics, onchange: (e) => setPics(e.target.checked) })),
      el('div', {}, el('span', {}, 'Covers folder', covers), stop, el('button', { class: 'kr-btn kr-btn--sm', onclick: async () => { if (await pickCovers()) { covers.textContent = S.coversDir; stop.hidden = false; } } }, 'Choose')),
      el('div', {}, el('span', {}, 'Libraries', el('small', {}, 'Kura looks for new games each time it opens')), el('button', { class: 'kr-btn kr-btn--sm', onclick: rescan }, 'Look now'))),
    el('div', { class: 'row' }, el('button', { class: 'kr-btn kr-btn--play', onclick: closeLayer }, 'Done')));
  d.classList.add('dialog--wide');
  grid.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
}

async function pickCovers() {
  const path = await T.dialog.open({ directory: true, title: 'Covers folder: images named after each game’s folder' });
  if (!path) return false;
  await invoke('set_covers_dir', { path });
  S.coversDir = path;
  rescan();
  return true;
}
async function dropCovers() { await invoke('set_covers_dir', { path: null }); S.coversDir = null; rescan(); }

function appMenu(x, y) {
  menu(x, y, [
    { label: 'Add library', icon: 'plus', fn: addLibrary },
    { label: 'Rescan libraries', icon: 'refresh', key: 'F5', fn: rescan },
    S.set.pics && { label: 'Open a game’s images', icon: 'image', key: 'Ctrl+O', fn: pickImages },
    '-',
    { label: 'Themes and settings', icon: 'palette', key: 'Ctrl+,', fn: settingsDialog },
    { label: S.set.rail ? 'Hide the rail' : 'Show the rail', icon: 'list', key: 'Ctrl+B', fn: toggleRail },
  ].filter(Boolean));
}

function toggleRail() {
  S.set.rail = !S.set.rail;
  document.body.classList.toggle('no-rail', !S.set.rail);
  saveSettings();
}

// ---------------------------------------------------------------- images

async function pickImages() {
  const path = await T.dialog.open({ directory: true, title: 'Open a game folder (the one with Game.exe and a www, img or Data folder)' });
  if (path) openImages(path);
}

let opening = 0;
async function openImages(path) {
  const turn = ++opening;
  status('Reading images…');
  let view;
  try { view = await invoke('open_images', { path }); } catch (e) { return turn === opening && status(String(e), 'bad'); }
  if (turn !== opening) return; // another game was opened meanwhile
  closeLayer();
  if (!view.entries.length) {
    // The set that was open is gone from memory too.
    if (S.mode === 'images') closeImages(); else invoke('close_images');
    if (view.notes.length) return status(`No images could be opened. ${view.notes.join(' ')}`, 'bad');
    return status('No images found in this folder. If the game is one big exe with no other files, it is packed and has to be unpacked first.', 'bad');
  }
  if (S.mode === 'shelf') S.shelfScroll = $('canvas').scrollTop;
  view.entries.forEach((e, i) => { e.i = i; });
  S.img = { ...view, sizes: early?.set === view.id ? early.sizes : null, folder: null, q: '', sel: new Set(), cursor: -1, list: [] };
  S.mode = 'images';
  $('detail').hidden = true;
  $('band').hidden = true;
  peek();
  renderRail();
  renderBar();
  renderImages();
  $('canvas').focus();
  if (view.notes.length) status(view.notes.join(' '), 'bad');
}

function closeImages() {
  if (S.mode !== 'images') return;
  closeLayer();
  invoke('close_images');
  S.mode = 'shelf';
  S.img = null;
  renderShelf();
  $('canvas').scrollTop = S.shelfScroll;
}

const extOf = (e) => e.x;
const dimsOf = (e) => { const s = S.img.sizes && S.img.sizes[e.i]; return s && s[0] ? `${s[0]}×${s[1]}` : ''; };

function imageList() {
  const im = S.img, q = im.q.trim().toLowerCase();
  const list = im.entries.filter((e) => (im.folder == null || e.f === im.folder) && (!q || e.n.toLowerCase().includes(q)));
  const dir = S.set.idir, by = S.set.isort;
  const name = (a, b) => collator.compare(a.n, b.n);
  const area = (e) => { const s = im.sizes && im.sizes[e.i]; return s ? s[0] * s[1] : 0; };
  const cmp = by === 'size' ? (a, b) => a.b - b.b || name(a, b)
    : by === 'dims' ? (a, b) => area(a) - area(b) || name(a, b)
    : by === 'modified' ? (a, b) => a.m - b.m || name(a, b)
    : by === 'folder' ? (a, b) => a.f - b.f || name(a, b)
    : name;
  list.sort((a, b) => dir * cmp(a, b));
  return list;
}

function renderImageBar() {
  const im = S.img;
  const filter = el('input', { id: 'search', placeholder: `Filter ${plural(im.entries.length, 'image')}`, value: im.q, spellcheck: 'false',
    oninput: (e) => { im.q = e.target.value; im.sel.clear(); im.cursor = -1; renderImages(); } });
  $('bar').replaceChildren(
    el('button', { class: 'kr-btn kr-btn--ghost kr-btn--icon', 'aria-label': 'Back to the shelf', title: 'Back to the shelf (Esc)', onclick: closeImages }, icon('back')),
    el('div', { class: 'where' }, el('b', {}, im.title), el('span', {}, im.kind)),
    el('label', { class: 'kr-input' }, icon('search'), filter),
    sortSelect([['name', 'Name'], ['size', 'File size'], ['dims', 'Dimensions'], ['folder', 'Folder'], ['modified', 'Modified']], S.set.isort, (v) => { S.set.isort = v; saveSettings(); renderImages(); $('canvas').focus(); }),
    el('button', { class: 'kr-btn kr-btn--ghost kr-btn--icon', 'aria-label': 'Reverse order', title: 'Reverse order', onclick: () => { S.set.idir = -S.set.idir; saveSettings(); renderImageBar(); renderImages(); } }, icon(S.set.idir > 0 ? 'up' : 'down')),
    el('input', { class: 'kr-range', type: 'range', min: '96', max: '320', step: '4', value: S.set.thumb, 'aria-label': 'Thumbnail size', title: 'Thumbnail size',
      oninput: (e) => { S.set.thumb = +e.target.value; saveSettings(); if (S.grid) { S.grid.o.min = S.set.thumb; S.grid.layout(); } } }),
    el('button', { class: 'kr-btn kr-btn--export', title: 'Ctrl+E', onclick: exportDialog }, icon('download'), 'Export CG set'));
}

function thumbEl(e, pos) {
  const im = S.img;
  const px = S.set.thumb * devicePixelRatio <= 256 ? 256 : 512;
  const img = el('img', { src: `${IMG}/thumb/${im.id}/${e.i}?s=${px}`, alt: '', decoding: 'async', draggable: 'false' });
  let tries = 0;
  img.onerror = () => { if (tries++ < 2) setTimeout(() => { img.src = `${IMG}/thumb/${im.id}/${e.i}?s=${px}&r=${tries}`; }, 400); else img.style.visibility = 'hidden'; };
  const on = im.sel.has(e.i);
  return el('div', { class: 'kr-thumb', 'data-i': e.i, 'aria-selected': on ? 'true' : 'false', 'data-cursor': im.cursor === pos ? '' : null, title: `${e.n}${extOf(e)}\n${im.folders[e.f]}`,
    onclick: (ev) => clickThumb(ev, pos), ondblclick: () => lightbox(pos),
    oncontextmenu: (ev) => { ev.preventDefault(); if (!im.sel.has(e.i)) { im.sel = new Set([e.i]); im.cursor = pos; markThumbs(); } thumbMenu(ev.clientX, ev.clientY, pos); } },
    img,
    on && el('span', { class: 'kr-thumb__check' }, icon('check')),
    el('div', { class: 'kr-thumb__cap' }, el('span', {}, e.n + extOf(e)), el('span', { class: 'dims' }, dimsOf(e))));
}

function renderImages() {
  const im = S.img, canvas = $('canvas');
  im.list = imageList();
  if (S.grid) { S.grid.destroy(); S.grid = null; }
  if (!im.list.length) {
    $('page').replaceChildren(el('div', { class: 'empty' }, el('p', {}, im.q ? `No images match “${im.q}”` : 'No images in this folder')));
  } else {
    canvas.scrollTop = 0;
    S.grid = new VGrid(canvas, { min: S.set.thumb, gap: 8, pad: 16, stretch: true, height: (w) => w, render: thumbEl });
    S.grid.set(im.list);
  }
  status();
}

/** Updates the tiles in place, so the pictures don't load again at every click. */
function markThumbs() {
  const im = S.img;
  S.grid?.each((e, node, pos) => {
    const on = im.sel.has(e.i), check = node.querySelector('.kr-thumb__check');
    node.setAttribute('aria-selected', on ? 'true' : 'false');
    node.toggleAttribute('data-cursor', im.cursor === pos);
    if (on && !check) node.append(el('span', { class: 'kr-thumb__check' }, icon('check')));
    else if (!on && check) check.remove();
  });
  status();
}

function clickThumb(ev, pos) {
  const im = S.img, i = im.list[pos].i;
  if (ev.shiftKey && im.cursor >= 0) {
    const [a, b] = [Math.min(im.cursor, pos), Math.max(im.cursor, pos)];
    if (!ev.ctrlKey) im.sel.clear();
    for (let k = a; k <= b; k++) im.sel.add(im.list[k].i);
  } else if (ev.ctrlKey) {
    im.sel.has(i) ? im.sel.delete(i) : im.sel.add(i);
    im.cursor = pos;
  } else {
    im.sel = new Set([i]);
    im.cursor = pos;
  }
  markThumbs();
}

function thumbMenu(x, y, pos) {
  const im = S.img, n = im.sel.size;
  menu(x, y, [
    { label: 'View', key: 'Enter', fn: () => lightbox(pos) },
    { label: im.list[pos].o === '.png' ? 'Save as PNG' : 'Save a copy', fn: () => saveImage(im.list[pos]) },
    { label: 'Copy', key: 'Ctrl+C', fn: () => copyImage(im.list[pos]) },
    { label: 'Show the file in Explorer', fn: () => invoke('reveal_image', { set: im.id, index: im.list[pos].i }) },
    '-',
    { label: n > 1 ? `Export ${fmt(n)} selected to the CG set` : 'Export CG set', icon: 'download', key: 'Ctrl+E', fn: exportDialog },
  ]);
}

async function saveImage(e) {
  const ext = e.o.slice(1);
  const dest = await T.dialog.save({ title: 'Save decrypted image', defaultPath: `${e.n}${e.o}`, filters: [{ name: `${ext.toUpperCase()} image`, extensions: [ext] }] });
  if (!dest) return;
  try { status(`Saved ${await invoke('save_image', { set: S.img.id, index: e.i, dest })}`, 'ok'); } catch (err) { status(String(err), 'bad'); }
}

async function copyImage(e) {
  try {
    let blob = await (await fetch(`${IMG}/full/${S.img.id}/${e.i}`)).blob();
    // The clipboard takes PNG only; anything else is turned into one.
    if (blob.type !== 'image/png') {
      const bmp = await createImageBitmap(blob);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext('2d').drawImage(bmp, 0, 0);
      blob = await c.convertToBlob({ type: 'image/png' });
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    status(`Copied ${e.n}`, 'ok');
  } catch (err) { status('Couldn’t copy this image. Save a copy instead.', 'bad'); }
}

// ---------------------------------------------------------------- lightbox

function lightbox(pos) {
  const im = S.img;
  closeLayer();
  const img = el('img', { alt: '', draggable: 'false' });
  const name = el('b'), info = el('span');
  const bgs = ['matte', 'checker', 'black', 'white'];
  const box = el('div', { class: 'lightbox', 'data-bg': S.set.bg || 'matte', tabindex: '0' }, img,
    el('div', { class: 'top', onmousedown: (e) => e.stopPropagation(), ondblclick: (e) => e.stopPropagation() },
      name, info, el('span', { class: 'grow' }),
      el('button', { class: 'kr-btn kr-btn--sm', onclick: () => saveImage(im.list[pos]) }, 'Save a copy'),
      el('button', { class: 'kr-btn kr-btn--sm', onclick: () => copyImage(im.list[pos]) }, 'Copy'),
      el('button', { class: 'kr-btn kr-btn--sm', title: 'B', onclick: () => cycleBg() }, 'Background'),
      el('button', { class: 'kr-btn kr-btn--sm kr-btn--ghost kr-btn--icon', 'aria-label': 'Close', title: 'Esc', onclick: close }, icon('x'))));
  let z = 1, x = 0, y = 0, fit = true;
  const place = () => { img.style.transform = `translate(${x}px, ${y}px) scale(${z})`; };
  const fitNow = () => {
    const w = img.naturalWidth || 1, h = img.naturalHeight || 1, W = box.clientWidth, H = box.clientHeight - 44;
    z = Math.min(1, W / w, H / h);
    x = (W - w * z) / 2; y = 44 + (H - h * z) / 2; fit = true; place();
  };
  const show = () => {
    const e = im.list[pos];
    name.textContent = e.n + extOf(e);
    info.textContent = [dimsOf(e), bytes(e.b), `${fmt(pos + 1)} / ${fmt(im.list.length)}`].filter(Boolean).join(' · ');
    img.style.visibility = 'hidden';
    img.onload = () => { img.style.visibility = ''; fitNow(); };
    img.src = `${IMG}/full/${im.id}/${e.i}`;
    im.cursor = pos;
    if (!im.sel.has(e.i)) im.sel = new Set([e.i]);
    // warm the neighbours so stepping through a CG set is instant
    for (const k of [pos + 1, pos - 1]) if (im.list[k]) new Image().src = `${IMG}/full/${im.id}/${im.list[k].i}`;
  };
  const step = (d) => { const n = pos + d; if (n >= 0 && n < im.list.length) { pos = n; show(); } };
  const cycleBg = () => { S.set.bg = bgs[(bgs.indexOf(box.dataset.bg) + 1) % bgs.length]; box.dataset.bg = S.set.bg; saveSettings(); };
  function close() { closeLayer(); }
  const closed = () => {
    T.window.getCurrentWindow().setFullscreen(false);
    fitter.disconnect();
    if (S.img === im && S.grid) { S.grid.reveal(pos); markThumbs(); }
    $('canvas').focus();
  };
  const zoomAt = (nz, cx, cy) => { nz = Math.max(0.05, Math.min(16, nz)); x = cx - ((cx - x) / z) * nz; y = cy - ((cy - y) / z) * nz; z = nz; fit = false; place(); };
  box.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY); }, { passive: false });
  box.addEventListener('dblclick', (e) => { if (fit && z < 1) zoomAt(1, e.clientX, e.clientY); else fitNow(); });
  box.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const sx = e.clientX - x, sy = e.clientY - y;
    box.classList.add('dragging');
    const move = (m) => { x = m.clientX - sx; y = m.clientY - sy; fit = false; place(); };
    const up = () => { box.classList.remove('dragging'); removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  });
  box.addEventListener('keydown', async (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Backspace') close();
    else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') step(1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') step(-1);
    else if (e.key === 'Home') { pos = 0; show(); }
    else if (e.key === 'End') { pos = im.list.length - 1; show(); }
    else if (e.key === 'b' || e.key === 'B') cycleBg();
    else if (e.key === '1') zoomAt(1, box.clientWidth / 2, box.clientHeight / 2);
    else if (e.key === '0' || e.key === 'f') fitNow();
    else if (e.key === 'c' && e.ctrlKey) copyImage(im.list[pos]);
    else if (e.key === 's' && e.ctrlKey) saveImage(im.list[pos]);
    else if (e.key === 'F11') { const w = T.window.getCurrentWindow(); w.setFullscreen(!(await w.isFullscreen())); }
    else return;
    e.preventDefault();
  });
  const fitter = new ResizeObserver(() => { if (fit) fitNow(); });
  fitter.observe(box);
  showLayer(box);
  closeBox = closed;
  box.focus();
  show();
}

// ---------------------------------------------------------------- export

function exportDialog() {
  const im = S.img;
  if (!im || S.exporting) return;
  const selected = [...im.sel];
  const byFolder = im.folders.map(() => []);
  for (const e of im.entries) byFolder[e.f].push(e.i);
  // What a CG set usually is: RPG Maker's pictures folder, or WOLF's event CG and picture archives.
  const isPictures = (f) => /^pictures(\/|$)/i.test(f);
  const isWolfCg = (f) => /^(ev|cg|hcg|pic|stand|tachi|still)/i.test(f);
  const want = im.folders.some(isPictures) ? isPictures : im.folders.some(isWolfCg) ? isWolfCg : () => true;
  let dest = im.cg_dir;
  const rSel = el('input', { type: 'radio', name: 'what', disabled: !selected.length, checked: selected.length > 1 });
  const rFolders = el('input', { type: 'radio', name: 'what', checked: selected.length <= 1 });
  const checks = im.folders.map((f) => el('input', { type: 'checkbox', checked: want(f), onchange: () => { rFolders.checked = true; } }));
  const skip = el('input', { type: 'checkbox', checked: S.set.skipSmall });
  const open = el('input', { type: 'checkbox', checked: S.set.openAfter });
  const destEl = el('code', {}, dest);
  const all = (v) => { checks.forEach((c) => { c.checked = v; }); if (v) rFolders.checked = true; };
  const go = async () => {
    let indices = [];
    if (rSel.checked) indices = selected;
    else checks.forEach((c, i) => { if (c.checked) indices.push(...byFolder[i]); });
    if (!indices.length) return status('Nothing chosen to export.', 'bad');
    S.set.skipSmall = skip.checked; S.set.openAfter = open.checked; saveSettings();
    closeLayer();
    S.exporting = { total: indices.length, dir: dest };
    progress('Exporting CG set', 0, indices.length);
    try { await invoke('export_images', { set: im.id, indices, dir: dest, skipSmall: skip.checked, openAfter: open.checked }); }
    catch (e) { S.exporting = null; progress(null); status(String(e), 'bad'); }
  };
  dialog(
    el('h2', {}, 'Export CG set'),
    el('p', {}, `Save decrypted pictures from “${im.title}” into a CG set folder. The game’s own files are not changed.`),
    el('label', {}, rSel, `Only the ${plural(selected.length, 'selected image')}`),
    el('label', {}, rFolders, 'Everything in these folders:'),
    el('div', { class: 'folders' }, im.folders.map((f, i) => el('label', {}, checks[i], f, el('span', {}, fmt(byFolder[i].length))))),
    el('div', { class: 'row left' }, el('button', { class: 'kr-btn kr-btn--sm', onclick: () => all(true) }, 'All'), el('button', { class: 'kr-btn kr-btn--sm', onclick: () => all(false) }, 'None')),
    el('label', {}, skip, 'Skip small images (icons and interface parts under about 300×300)'),
    el('label', {}, open, 'Open the folder when done'),
    el('div', { class: 'dest' }, destEl, el('button', { class: 'kr-btn kr-btn--sm', onclick: async () => {
      const p = await T.dialog.open({ directory: true, title: 'Where should this CG set be saved?' });
      if (p) { dest = p; destEl.textContent = p; }
    } }, 'Change')),
    el('div', { class: 'row' }, el('button', { class: 'kr-btn', onclick: closeLayer }, 'Cancel'), el('button', { class: 'kr-btn kr-btn--export', onclick: go }, icon('download'), 'Export')));
}

// ---------------------------------------------------------------- keyboard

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
let early; // a small game's sizes can be here before its pictures are
listen('image-sizes', (ev) => {
  early = ev.payload;
  if (!S.img || S.img.id !== ev.payload.set) return;
  S.img.sizes = ev.payload.sizes;
  if (S.set.isort === 'dims') return renderImages();
  if (S.grid) S.grid.each((e, node) => { const d = node.querySelector('.dims'); if (d) d.textContent = dimsOf(e); });
});
listen('export-progress', (ev) => { if (S.exporting) progress('Exporting CG set', ev.payload.done, ev.payload.total); });
listen('export-done', (ev) => {
  S.exporting = null;
  progress(null);
  const p = ev.payload;
  if (p.error) return status(`Export failed: ${p.error}`, 'bad');
  const bad = p.failed ? `. ${plural(p.failed, 'image')} couldn’t be read` : '';
  status(`${p.cancelled ? 'Export cancelled after' : 'Exported'} ${plural(p.written, 'image')} to ${p.dir}${bad}`, p.failed ? 'bad' : p.cancelled ? '' : 'ok',
    { label: 'Open folder', fn: () => invoke('open_path', { path: p.dir, select: false }) });
});
listen('tauri://drag-drop', (ev) => dropFolder(ev.payload || {}));

listen('save-failed', (ev) => status(`Couldn’t save the shelf: ${ev.payload}`, 'bad'));

/** What Kura was started with: a game folder, or --settings from the suite's hub. */
function openArg(arg) {
  if (arg === '--settings') settingsDialog();
  else if (arg && S.set.pics) openImages(arg);
  else if (arg) status('Looking inside games is switched off.', '', { label: 'Switch it on', fn: () => { setPics(true); openImages(arg); } });
}
listen('open-arg', (ev) => openArg(ev.payload));

const win = T.window.getCurrentWindow();
$('w-min').onclick = () => win.minimize();
$('w-max').onclick = () => win.toggleMaximize();
$('w-close').onclick = () => win.close();

(async function start() {
  const snap = await invoke('load_state');
  Object.assign(S.set, snap.settings || {});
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
  win.show().catch(() => {});
  rescan();
  openArg(await invoke('initial_arg'));
})();
