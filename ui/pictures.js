// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

// The pictures inside a game: the grid, one picture up close, and saving them. In a file of its own because an error
// in here isn't written into the list of problems: its line would tell what someone was looking at (see problems.js).
// Loaded before app.js, whose helpers it uses once something is opened.
'use strict';

// ---------------------------------------------------------------- images

async function pickImages() {
  const path = await T.dialog.open({ directory: true, title: tr('Open a game folder (the one with Game.exe and a www, img or Data folder)') });
  if (path) openImages(path);
}

let opening = 0;
async function openImages(path) {
  const turn = ++opening;
  status(tr('Reading images…'));
  let view;
  try { view = await invoke('open_images', { path, sizesFirst: S.set.isort === 'dims' }); } catch (e) { return turn === opening && status(String(e), 'bad'); }
  if (turn !== opening) return; // another game was opened meanwhile
  if (!S.set.pics) {
    status();
    return invoke('close_images');
  }
  closeLayer();
  if (!view.entries.length) {
    // The set that was open is gone from memory too.
    if (S.mode === 'images') closeImages(); else invoke('close_images');
    if (view.notes.length) return status(sentences(tr('No images could be opened.'), ...view.notes), 'bad');
    return status(tr('No images found in this folder. If the game is one big exe with no other files, it is packed and has to be unpacked first.'), 'bad');
  }
  if (S.mode === 'shelf') S.shelfScroll = $('canvas').scrollTop;
  view.entries.forEach((e, i) => { e.i = i; });
  had = new Set();
  S.img = { ...view, sizes: early?.set === view.id ? early.sizes : null, folder: null, q: '', sel: new Set(), cursor: -1, list: [] };
  S.mode = 'images';
  $('detail').hidden = true;
  $('band').hidden = true;
  peek();
  renderRail();
  renderBar();
  renderImages();
  focusShelf();
  if (view.notes.length) status(sentences(...view.notes), 'bad');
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

function renderImageBar() { keepFocus($('bar'), drawImageBar); }
function drawImageBar() {
  const im = S.img;
  const filter = el('input', { id: 'search', placeholder: tn('Filter {n} images', im.entries.length), title: tn('Filter {n} images', im.entries.length), 'aria-label': tn('Filter {n} images', im.entries.length), value: im.q, spellcheck: 'false',
    oninput: (e) => { im.q = e.target.value; im.sel.clear(); im.cursor = -1; renderImages(); } });
  $('bar').replaceChildren(
    el('button', { class: 'kr-btn kr-btn--ghost kr-btn--icon', 'aria-label': tr('Back to the shelf'), title: `${tr('Back to the shelf')} (Esc)`, onclick: closeImages }, icon('back')),
    el('div', { class: 'where' }, el('b', {}, im.title), el('span', {}, im.kind)),
    el('label', { class: 'kr-input' }, icon('search'), filter),
    sortSelect([['name', tr('Name')], ['size', tr('File size')], ['dims', tr('Dimensions')], ['folder', tr('Folder')], ['modified', tr('Date modified')]], S.set.isort, (v) => { S.set.isort = v; saveSettings(); renderImages(); focusShelf(); }),
    el('button', { class: 'kr-btn kr-btn--ghost kr-btn--icon', 'aria-label': tr('Reverse order'), title: tr('Reverse order'), onclick: () => { S.set.idir = -S.set.idir; saveSettings(); renderImageBar(); renderImages(); } }, icon(S.set.idir > 0 ? 'up' : 'down')),
    el('input', { class: 'kr-range', type: 'range', min: '96', max: '320', step: '4', value: S.set.thumb, 'aria-label': tr('Thumbnail size'), title: tr('Thumbnail size'),
      oninput: (e) => { S.set.thumb = +e.target.value; saveSettings(); if (S.grid) { S.grid.o.min = S.set.thumb; S.grid.layout(); } } }),
    el('button', { class: 'kr-btn kr-btn--export', title: keys('Ctrl+E'), onclick: exportDialog }, icon('download'), tr('Export CG set')));
}

/** The small pictures that were asked for: those come at once when they are scrolled back to. */
let had = new Set();

function thumbEl(e, pos) {
  const im = S.img;
  const px = S.set.thumb * devicePixelRatio <= 256 ? 256 : 512;
  const url = `${IMG}/thumb/${im.id}/${e.i}?s=${px}`, img = el('img', { alt: '', decoding: 'async', draggable: 'false' });
  const ask = () => { had.add(url); img.src = url; };
  // Pulling the scrollbar passes thousands. Only those that stay for a moment are made.
  if (S.grid?.scrolling && !had.has(url)) setTimeout(() => { if (img.isConnected) ask(); }, 80); else ask();
  let tries = 0;
  img.onerror = () => { if (tries++ < 2) setTimeout(() => { img.src = `${url}&r=${tries}`; }, 400); else img.style.visibility = 'hidden'; };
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
  const current = im.list[im.cursor];
  im.list = imageList();
  if (current) im.cursor = im.list.indexOf(current);
  if (S.grid) { S.grid.destroy(); S.grid = null; }
  if (!im.list.length) {
    $('page').replaceChildren(el('div', { class: 'empty' }, el('p', {}, im.q ? tr('No images match “{search}”', { search: im.q }) : tr('No images in this folder'))));
  } else {
    canvas.scrollTop = 0;
    S.grid = new VGrid(canvas, { label: im.title, at: () => im.cursor, many: true, min: S.set.thumb, gap: 8, pad: 16, stretch: true, height: (w) => w, render: thumbEl });
    S.grid.set(im.list);
    if (im.cursor >= 0) S.grid.reveal(im.cursor);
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
  S.grid?.point();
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
    { label: tr('View||verb, a picture'), key: 'Enter', fn: () => lightbox(pos) },
    { label: im.list[pos].o === '.png' ? tr('Save as PNG') : tr('Save a copy'), fn: () => saveImage(im.list[pos]) },
    { label: tr('Copy'), key: 'Ctrl+C', fn: () => copyImage(im.list[pos]) },
    { label: tr('Show the file in Explorer'), fn: () => invoke('reveal_image', { set: im.id, index: im.list[pos].i }) },
    '-',
    { label: n > 1 ? tn('Export {n} selected images to the CG set', n) : tr('Export CG set'), icon: 'download', key: 'Ctrl+E', fn: exportDialog },
  ]);
}

async function saveImage(e) {
  const set = S.img.id; // another game's pictures can open behind Windows' box
  const ext = e.o.slice(1);
  // Names in an archive can hold anything, and Windows looks up a path as soon as the box opens, also one on another PC.
  const name = e.n.replace(/[\\/:*?"<>|\x00-\x1f\x7f-\x9f]/g, '_');
  const dest = await T.dialog.save({ title: tr('Save decrypted image'), defaultPath: `${name}${e.o}`, filters: [{ name: tr('{type} image||kind of file, like PNG', { type: ext.toUpperCase() }), extensions: [ext] }] });
  if (!dest) return;
  try { status(tr('Saved {file}', { file: await invoke('save_image', { set, index: e.i, dest }) }), 'ok'); } catch (err) { status(String(err), 'bad'); }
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
    status(tr('Copied {file}', { file: e.n }), 'ok');
  } catch (err) { status(tr('Couldn’t copy this image. Save a copy instead.'), 'bad'); }
}

// ---------------------------------------------------------------- lightbox

function lightbox(pos) {
  const im = S.img;
  closeLayer();
  let img = el('img', { alt: '', draggable: 'false' });
  let shown = null, loading = false; // `pos` is the picture asked for, `shown` the one on the screen
  const name = el('b'), info = el('span');
  const bgs = ['matte', 'checker', 'black', 'white'];
  const box = el('div', { class: 'lightbox', 'data-bg': S.set.bg || 'matte', tabindex: '0' }, img,
    el('div', { class: 'top', onmousedown: (e) => e.stopPropagation(), ondblclick: (e) => e.stopPropagation() },
      name, info, el('span', { class: 'grow' }),
      el('button', { class: 'kr-btn kr-btn--sm', onclick: () => saveImage(shown) }, tr('Save a copy')),
      el('button', { class: 'kr-btn kr-btn--sm', onclick: () => copyImage(shown) }, tr('Copy')),
      el('button', { class: 'kr-btn kr-btn--sm', title: 'B', onclick: () => cycleBg() }, tr('Background')),
      el('button', { class: 'kr-btn kr-btn--sm kr-btn--ghost kr-btn--icon', 'aria-label': tr('Close'), title: 'Esc', onclick: close }, icon('x'))));
  let z = 1, x = 0, y = 0, fit = true;
  const place = () => { img.style.transform = `translate(${x}px, ${y}px) scale(${z})`; };
  const fitNow = () => {
    const w = img.naturalWidth || 1, h = img.naturalHeight || 1, W = box.clientWidth, H = box.clientHeight - 44;
    z = Math.min(1, W / w, H / h);
    x = (W - w * z) / 2; y = 44 + (H - h * z) / 2; fit = true; place();
  };
  /** The name on top, and what Save and Copy take. */
  const tell = (e, at) => {
    shown = e;
    name.textContent = e.n + extOf(e);
    info.textContent = [dimsOf(e) || (img.naturalWidth && `${img.naturalWidth}×${img.naturalHeight}`), bytes(e.b), `${fmt(at + 1)} / ${fmt(im.list.length)}`].filter(Boolean).join(' · ');
  };
  /** Unpacks the picture out of sight and then swaps it in. One at a time: with the arrow held, those passed meanwhile are left out. */
  const show = async () => {
    const at = pos, e = im.list[at];
    im.cursor = at;
    if (!im.sel.has(e.i)) im.sel = new Set([e.i]);
    if (!shown) tell(e, at); // nothing on the screen yet
    if (loading) return;
    loading = true;
    const next = el('img', { alt: '', draggable: 'false', src: `${IMG}/full/${im.id}/${e.i}` });
    await next.decode().catch(() => {});
    loading = false;
    if (closeBox !== closed) return; // closed meanwhile
    if (!next.naturalWidth) next.style.visibility = 'hidden'; // it can't be read
    img.replaceWith(next);
    img = next;
    tell(e, at);
    fitNow();
    if (pos !== at) return show();
    // warm the neighbours so stepping through a CG set is instant
    for (const k of [pos + 1, pos - 1]) if (im.list[k]) new Image().src = `${IMG}/full/${im.id}/${im.list[k].i}`;
  };
  const step = (d) => { const n = pos + d; if (n >= 0 && n < im.list.length) { pos = n; show(); } };
  const cycleBg = () => { S.set.bg = bgs[(bgs.indexOf(box.dataset.bg) + 1) % bgs.length]; box.dataset.bg = S.set.bg; saveSettings(); };
  function close() { closeLayer(); }
  const closed = () => {
    T.window.getCurrentWindow().setFullscreen(false);
    fitter.disconnect();
    if (S.img === im && S.grid) {
      if (im.sortLater) { im.sortLater = false; renderImages(); }
      else { S.grid.reveal(pos); markThumbs(); }
    }
    focusShelf();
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
    else if (e.key === 'c' && e.ctrlKey) copyImage(shown);
    else if (e.key === 's' && e.ctrlKey) saveImage(shown);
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
    if (!indices.length) return status(tr('Nothing chosen to export.'), 'bad');
    S.set.skipSmall = skip.checked; S.set.openAfter = open.checked; saveSettings();
    closeLayer();
    S.exporting = { total: indices.length, dir: dest };
    progress(tr('Exporting CG set'), 0, indices.length);
    try { await invoke('export_images', { set: im.id, indices, dir: dest, skipSmall: skip.checked, openAfter: open.checked }); }
    catch (e) { S.exporting = null; progress(null); status(String(e), 'bad'); }
  };
  dialog(
    el('h2', {}, tr('Export CG set')),
    el('p', {}, tr('Save decrypted pictures from “{game}” into a CG set folder. The game’s own files are not changed.', { game: im.title })),
    el('label', {}, rSel, tn('Only the {n} selected images', selected.length)),
    el('label', {}, rFolders, tr('Everything in these folders:')),
    el('div', { class: 'folders' }, im.folders.map((f, i) => el('label', {}, checks[i], f, el('span', {}, fmt(byFolder[i].length))))),
    el('div', { class: 'row left' }, el('button', { class: 'kr-btn kr-btn--sm', onclick: () => all(true) }, tr('All||folders to export')), el('button', { class: 'kr-btn kr-btn--sm', onclick: () => all(false) }, tr('None||folders to export'))),
    el('label', {}, skip, tr('Skip small images (icons and interface parts under about 300×300)')),
    el('label', {}, open, tr('Open the folder when done')),
    el('div', { class: 'dest' }, destEl, el('button', { class: 'kr-btn kr-btn--sm', onclick: async () => {
      const p = await T.dialog.open({ directory: true, title: tr('Where should this CG set be saved?') });
      if (p) { dest = p; destEl.textContent = p; }
    } }, tr('Change'))),
    el('div', { class: 'row' }, el('button', { class: 'kr-btn', onclick: closeLayer }, tr('Cancel')), el('button', { class: 'kr-btn kr-btn--export', onclick: go }, icon('download'), tr('Export'))));
}

// ---------------------------------------------------------------- news from the other half

let early; // a small game's sizes can be here before its pictures are
window.__TAURI__.event.listen('image-sizes', (ev) => {
  early = ev.payload;
  if (!S.img || S.img.id !== ev.payload.set) return;
  S.img.sizes = ev.payload.sizes;
  if (S.set.isort === 'dims') {
    // Keep Save and Copy on the picture in front of us until the viewer closes.
    if ($('layer').querySelector('.lightbox')) S.img.sortLater = true;
    else renderImages();
    return;
  }
  if (S.grid) S.grid.each((e, node) => { const d = node.querySelector('.dims'); if (d) d.textContent = dimsOf(e); });
});
window.__TAURI__.event.listen('export-progress', (ev) => { if (S.exporting) progress(tr('Exporting CG set'), ev.payload.done, ev.payload.total); });
window.__TAURI__.event.listen('export-done', (ev) => {
  S.exporting = null;
  progress(null);
  const p = ev.payload;
  if (p.error) return status(tr('Export failed: {why}', { why: p.error }), 'bad');
  const done = p.cancelled ? tn('Export cancelled. {n} images were saved to {folder}.', p.written, { folder: p.dir }) : tn('Exported {n} images to {folder}.', p.written, { folder: p.dir });
  status(sentences(done, p.failed && tn('{n} images couldn’t be read.', p.failed)), p.failed ? 'bad' : p.cancelled ? '' : 'ok',
    { label: tr('Open folder'), fn: () => invoke('open_path', { path: p.dir, select: false }) });
});
