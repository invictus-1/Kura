// Kura's own page without a browser, for the tests: index.html and its scripts run as they are, on just enough of a
// document for them. Nothing is drawn. Every game here is made up.
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../ui/${name}`, import.meta.url), 'utf8');
const table = (lang) => JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8'));
/** What Kura's other half puts into the page before its scripts run (src-tauri/src/words.rs). */
export const wordsOf = (lang) => ({ lang, table: table(lang), en: table('en') });
export const tick = (ms = 0) => new Promise((done) => setTimeout(done, ms));

class Node {
  constructor(tag) {
    Object.assign(this, { tagName: tag.toUpperCase(), kids: [], attrs: {}, heard: [], parentNode: null, dataset: {}, hidden: false, value: '', className: '', scrollTop: 0, scrollLeft: 0, offsetTop: 0, clientWidth: 0, clientHeight: 0 });
    this.style = { setProperty(k, v) { this[k] = v; } };
  }
  get classList() {
    const all = () => this.className.split(' ').filter(Boolean);
    const put = (c, on) => { this.className = [...all().filter((x) => x !== c), ...(on ? [c] : [])].join(' '); };
    return { add: (c) => put(c, true), remove: (c) => put(c, false), contains: (c) => all().includes(c), toggle: (c, on = !all().includes(c)) => put(c, on) };
  }
  get children() { return this.kids.filter((k) => k instanceof Node); }
  get childElementCount() { return this.children.length; }
  get firstChild() { return this.kids[0] ?? null; }
  get lastChild() { return this.kids.at(-1) ?? null; }
  get id() { return this.attrs.id ?? ''; }
  set id(v) { this.attrs.id = v; }
  get isConnected() { let e = this; while (e.parentNode) e = e.parentNode; return e.tagName === 'HTML'; }
  get textContent() { return this.kids.map((k) => (k instanceof Node ? k.textContent : k)).join(''); }
  set textContent(v) { this.replaceChildren(String(v)); }
  set innerHTML(v) { this.replaceChildren(); }
  append(...all) { for (const k of all) { if (k instanceof Node) { k.remove(); k.parentNode = this; } this.kids.push(k instanceof Node ? k : String(k)); } }
  remove() { if (this.parentNode) this.parentNode.kids = this.parentNode.kids.filter((k) => k !== this); this.parentNode = null; }
  replaceChildren(...all) { for (const k of this.children) k.parentNode = null; this.kids = []; this.append(...all); }
  replaceWith(other) { const p = this.parentNode; other.remove(); p.kids[p.kids.indexOf(this)] = other; other.parentNode = p; this.parentNode = null; }
  contains(e) { for (; e; e = e.parentNode) if (e === this) return true; return false; }
  setAttribute(k, v) { if (k === 'class') this.className = v; else if (k === 'src') this.src = v; else if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); else this.attrs[k] = String(v); }
  getAttribute(k) { return (k.startsWith('data-') ? this.dataset[k.slice(5)] : this.attrs[k]) ?? null; }
  removeAttribute(k) { this.toggleAttribute(k, false); }
  toggleAttribute(k, on) { if (on) this.setAttribute(k, ''); else if (k.startsWith('data-')) delete this.dataset[k.slice(5)]; else delete this.attrs[k]; }
  matches(s) {
    return [...s.matchAll(/^[a-z]\w*|#[\w-]+|\.[\w-]+|\[([\w-]+)(?:="([^"]*)")?\]/gi)].every(([m, attr, v]) =>
      m[0] === '#' ? this.id === m.slice(1) : m[0] === '.' ? this.classList.contains(m.slice(1)) : attr ? this.getAttribute(attr) !== null && (v === undefined || this.getAttribute(attr) === v) : this.tagName === m.toUpperCase());
  }
  closest(s) { for (let e = this; e; e = e.parentNode) if (e.matches(s)) return e; return null; }
  querySelectorAll(s) { return this.children.flatMap((k) => [...(k.matches(s) ? [k] : []), ...k.querySelectorAll(s)]); }
  querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }
  addEventListener(type, fn, how) { this.heard.push({ type, fn, capture: how === true || !!how?.capture }); }
  removeEventListener(type, fn) { this.heard = this.heard.filter((h) => h.type !== type || h.fn !== fn); }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  getContext() { const drawn = this.drawn ??= []; return { canvas: this, drawImage: (...what) => drawn.push(what) }; }
  focus() { this.ownerDocument.activeElement = this; }
  animate() {} blur() {} select() {} scrollIntoView() {}
}

/** `lang`: always English unless a test says otherwise. `games`: names. `answers`: what Kura's other half says, by command. `picture(url)`: [width, height], or a promise of it. */
export async function openPage({ lang = 'en', words = wordsOf(lang), games = ['Paper Golem'], settings = {}, answers = {}, picture = () => [40, 30], width = 1000, height = 700 } = {}) {
  const calls = [], asked = [], listeners = {}, watchers = new Set(), root = new Node('html'), page = new Node('window');
  class Picture extends Node {
    constructor() { super('img'); this.naturalWidth = this.naturalHeight = 0; this.ownerDocument = document; }
    get src() { return this.url; }
    set src(url) {
      this.url = url;
      asked.push(url);
      this.ready = Promise.resolve(url).then(picture).then(([w, h]) => { this.naturalWidth = w; this.naturalHeight = h; this.onload?.(); }, (e) => { this.onerror?.(); throw e; });
      this.ready.catch(() => {});
    }
    decode() { return this.ready; }
  }
  const make = (tag) => (tag === 'img' ? new Picture() : Object.assign(new Node(tag), { ownerDocument: document }));
  const document = { documentElement: root, activeElement: null, fonts: { ready: Promise.resolve() }, createElement: make, createElementNS: (_, tag) => make(tag), getElementById: (id) => root.querySelector(`#${id}`) };
  let at = root;
  for (const [, end, tag, attrs, self] of read('index.html').matchAll(/<(\/?)([a-z]\w*)((?:\s[^<>]*?)?)(\/?)>/gi)) {
    if (/^(html|script)$/i.test(tag)) continue;
    if (end) { at = at.parentNode; continue; }
    const e = make(tag);
    for (const [, k, v] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) if (k === 'hidden') e.hidden = true; else e.setAttribute(k, v ?? '');
    at.append(e);
    if (!self && !/^(meta|link)$/i.test(tag)) at = e;
  }
  document.querySelector = (s) => root.querySelector(s);
  document.body = root.querySelector('body');
  Object.assign(document.getElementById('canvas'), { clientWidth: width, clientHeight: height });
  document.getElementById('band').clientHeight = 200;

  const lib = 'D:\\Games';
  const shelf = games.map((name, i) => ({ path: `${lib}\\${name}`, name, lib, engine: '', exe: null, cover: `${i}.jpg`, cover_v: 1, cover_user: false, plays: 0, last_played: 0, added: 1000 - i, modified: 0, favorite: false, finished: false }));
  const snap = (more) => ({ libraries: [{ path: lib, name: 'Games', missing: false }], games: shelf.map((g) => ({ ...g })), hidden: 0, covers_dir: null, scanning: false, settings: { home: true, lib: 'all', calm: true, ...settings }, ...more });
  const known = {
    shelf_options: () => null, load_state: () => snap(), initial_arg: () => null, shelf_news: () => null, ended_badly: () => false, last_good_copy: () => null,
    words: ({ chosen }) => wordsOf(chosen || lang),
    patch_game: ({ path, patch }) => ({ ...Object.assign(shelf.find((g) => g.path === path), patch) }),
    play: ({ path }) => { const g = shelf.find((x) => x.path === path); g.plays++; g.last_played = Date.now(); return { game: { ...g }, launched: true }; },
    hide_game: ({ path, hidden }) => (hidden ? snap({ games: shelf.filter((g) => g.path !== path), hidden: 1 }) : snap()),
    ...answers,
  };
  const win = { setTheme: async () => {}, setFullscreen: async () => {}, isFullscreen: async () => false, show: async () => {}, close() {}, destroy: async () => { calls.push(['closed']); } };
  const context = vm.createContext({
    KURA_WORDS: words, document, location: { origin: 'http://tauri.localhost' }, localStorage: { getItem: () => null, setItem() {} }, innerWidth: 1280, innerHeight: 820, devicePixelRatio: 1, performance, navigator: {}, console,
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; }, clearTimeout, Image: Picture, Path2D: class {}, KeyboardEvent: class {}, matchMedia: () => ({ matches: true }), getComputedStyle: () => ({ colorScheme: 'dark', gridTemplateColumns: 'a b', getPropertyValue: () => '' }),
    ResizeObserver: class { constructor(fn) { this.fn = fn; } observe() { watchers.add(this); } disconnect() { watchers.delete(this); } },
    OffscreenCanvas: class { constructor() { return make('canvas'); } }, fetch: async (url) => { asked.push(url); return { blob: async () => url }; }, createImageBitmap: async (url) => { const [w, h] = await picture(url); return { width: w, height: h, close() {} }; },
    addEventListener: (...a) => page.addEventListener(...a), removeEventListener: (...a) => page.removeEventListener(...a), requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    __TAURI__: {
      core: { invoke: async (name, args) => { calls.push([name, args]); return known[name]?.(args ?? {}); } },
      event: { listen: (name, fn) => { listeners[name] = fn; } }, dialog: { open: async () => null, save: async () => null, confirm: async () => false }, window: { getCurrentWindow: () => win },
    },
  });
  vm.runInContext('globalThis.window = globalThis', context);
  for (const file of ['words.js', 'problems.js', 'themes.js', 'pictures.js', 'app.js']) vm.runInContext(read(file), context, { filename: file });
  await tick(5);
  return {
    calls, asked, shelf, snap, dialog: context.__TAURI__.dialog,
    $: document.getElementById, all: (s) => root.querySelectorAll(s), js: (code) => vm.runInContext(code, context),
    asks: (name) => calls.filter(([n]) => n === name).map(([, args]) => args),
    /** News from Kura's other half. */
    tell: (name, payload) => listeners[name]?.({ payload }),
    resize: () => { for (const w of [...watchers]) w.fn([]); },
    /** Sends an event the way a browser does: down to the element, then back up. */
    fire(target, type, more = {}) {
      const way = [];
      for (let e = target; e; e = e.parentNode) way.push(e);
      way.push(page);
      let on = true;
      const event = { type, target, detail: 0, button: 0, preventDefault() {}, stopPropagation() { on = false; }, ...more };
      const hear = (e, capture) => { if (!on) return; for (const h of [...e.heard]) if (h.type === type && h.capture === capture) h.fn(event); if (!capture) e[`on${type}`]?.(event); };
      for (const e of [...way].reverse()) hear(e, true);
      for (const e of way) hear(e, false);
    },
    click(target) { this.fire(target, 'click', { detail: 1 }); },
    button: (label, inside = root) => inside.querySelectorAll('button').find((b) => b.textContent.trim() === label),
  };
}
