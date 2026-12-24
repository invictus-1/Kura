// Stands in for Tauri while the page is open in a browser. Every game here is made up.
// ?lang=<de|es|ru|zh|ja|ko|long>: long is made up, every text 40 % longer.
// ?theme=<id> &lib=<home|all|...> &view=<grid|spines|list> &empty &sel=<cover id> &problems &crashed &removed &shelf=<back|empty|locked>
(() => {
  const ask = new URLSearchParams(location.search), day = 86400000, now = Date.now();
  const list = new XMLHttpRequest();
  list.open('GET', '/dev/covers/games.js', false);
  list.send();
  (0, eval)(list.responseText);
  window.KURA_DEV = '/img';
  const get = (name) => { const r = new XMLHttpRequest(); r.open('GET', `/lang/${name}.json`, false); r.send(); return JSON.parse(r.responseText); };
  const long = (text) => { const more = 'xxxxxx '.repeat(99).slice(0, Math.ceil(text.length * 0.4)).trim(), cut = text.replace(/[.?:!]+$/, '').length; return text.slice(0, cut) + more + text.slice(cut); };
  const longer = () => { const en = get('en'); return Object.fromEntries(Object.keys(get('de')).map((k) => [k, en[k] ? en[k].map(long) : long(k.split('||')[0])])); };
  const wordsOf = (lang) => (lang === 'long' ? { lang: 'de', en: get('en'), table: longer() } : { lang, en: get('en'), table: get(lang) });
  window.KURA_WORDS = wordsOf(ask.get('lang') || 'en');
  if (ask.has('theme')) localStorage.setItem('theme', ask.get('theme'));
  const blank = [['雨の日の約束', 'Visual novels', 'Ren\'Py'], ['Paper Golem', 'RPG', 'RPG Maker MV']].map(([name, lib, engine], i) => ({ id: '', name, lib, engine, n: i }));
  const games = ask.has('empty') ? [] : [...window.GAMES, ...blank].map((g, i) => ({
    path: `D:\\Games\\${g.lib}\\${g.name}`, name: g.name, lib: `D:\\Games\\${g.lib}`, engine: g.engine, exe: null, cover: g.id || null, cover_v: 1, cover_user: false,
    plays: [9, 4, 12, 0, 0, 3, 0, 21, 1, 0][(i * 7) % 10], last_played: [1, 1, 1, 0, 0, 1, 0, 1, 1, 0][(i * 7) % 10] ? now - ((i * 5) % 23) * day - 3600000 : 0,
    added: now - ((i * 11) % 40) * day, modified: now - i * day, favorite: [1, 2, 7, 10, 18].includes(i), finished: [2, 7, 12].includes(i), present: true,
  }));
  const libs = [...new Set(games.map((g) => g.lib))].map((path) => ({ path, name: path.split('\\').pop(), missing: false }));
  const snap = () => ({ libraries: libs, games, hidden: ask.has('removed') ? 3 : 0, covers_dir: null, scanning: false, settings: { home: true, theme: localStorage.getItem('theme') || 'night', lib: ask.get('lib') || 'home', view: ask.get('view') || 'grid', language: ask.get('lang') || '', calm: ask.has('calm'), pics: ask.has('pics') } });
  const folders = ['pictures', 'titles1', 'characters'];
  // ?problems: a list to look at. &admin: what it says as administrator.
  const entry = (code, place, what, fix, detail = '', times = 1) => ({ when: '2026-12-13 12:15', version: '0.5.0', place, what, fix, code, detail, spot: 'main.rs 201', times });
  const log = { on: true, kept: !ask.has('admin'), report: '', list: [] };
  if (ask.has('problems')) {
    log.list = [entry(10, 'Saving', 'Changes to your shelf couldn\'t be saved.', 'Check that the disk isn\'t full, and close other programs that may be using Kura\'s files, such as a backup.', 'Windows error 112', 2), entry(30, 'One of your games', 'It couldn\'t be started, or Kura couldn\'t read something in its folder.', 'Try it without Kura. If that fails too, its files may be damaged.')];
    log.report = `Kura 0.5.0, Windows 10.0.26300\n${log.list.map((p) => `\n${p.when}  Kura 0.5.0\n${p.place}: ${p.what}\ncode ${p.code}, ${p.detail ? `${p.detail}, ` : ''}${p.spot}${p.times > 1 ? `, ${p.times} times` : ''}\n`).join('')}`;
    // As the app does it: the list in the language of the window, the report in English.
    const said = (key) => window.KURA_WORDS.table[key] || key;
    for (const p of log.list) Object.assign(p, { place: said(p.place), what: said(p.what), fix: said(p.fix), detail: p.detail && said('Windows error {n}').replace('{n}', '112') });
  }
  const answers = {
    setup_info: () => ({ mode: ask.get('mode') || 'install', version: '0.5.0', existing: ask.has('existing'), desktop: true, theme: ask.get('theme'), dir: 'C:/Users/you/AppData/Local/Programs/Kura'.replaceAll('/', '\\') }), setup_run: () => ask.get('left') || '', setup_launch: () => null,
    words: ({ chosen }) => wordsOf(chosen || 'en'), problem_log: () => log, clear_problems: () => { Object.assign(log, { list: [], report: '' }); return true; }, record_problems: ({ on }) => { Object.assign(log, { on, list: [], report: '' }); return true; },
    ended_badly: () => ask.has('crashed'), shelf_news: () => (ask.has('shelf') ? [ask.get('shelf'), 'C:\\Users\\you\\AppData\\Roaming\\Kura'] : null), page_problem: () => null,
    last_good_copy: () => ask.has('empty') ? null : new Date(2026, 11, 15, 8, 20).valueOf(),
    shelf_options: () => ask.has('mixed') ? [
      { missing: 18, games: [['The Lighthouse Below', true, 27]] },
      { missing: 0, games: games.slice(0, 16).map(g => [g.name, g.favorite, g.plays]) },
    ] : null,
    choose_shelf: ({ older }) => {
      if (ask.has('changed')) throw new Error('A shelf changed. Close Kura and open it again.');
      if (!older) games.splice(0, games.length, { ...games[0], name: 'The Lighthouse Below', favorite: true, plays: 27 });
      else games.splice(16);
    },
    load_state: snap, initial_arg: () => ask.get('arg'), save_settings: () => null, rescan: () => null, close_images: () => null,
    patch_game: ({ path, patch }) => Object.assign(games.find((g) => g.path === path), patch),
    play: ({ path }) => { const g = games.find((x) => x.path === path); g.plays++; g.last_played = Date.now(); return { game: { ...g }, launched: true }; },
    hide_game: snap, unhide_games: snap, add_library: snap, remove_library: snap, rename_library: snap, open_path: () => true, open_cg: () => false, is_folder: () => true,
    open_images: ({ path }) => ({ id: 1, title: path.split('\\').pop(), kind: 'RPG Maker MZ', root: path, cg_dir: `${path}\\CG Set`, folders, notes: [], entries: Array.from({ length: 64 }, (_, i) => ({ n: `ev_${String(i + 1).padStart(3, '0')}`, x: '.png_', o: '.png', f: i < 44 ? 0 : i < 52 ? 1 : 2, b: 180000 + i * 7919, m: now - i * day })) }),
  };
  window.__TAURI__ = {
    core: { invoke: async (name, args) => { if (!answers[name]) console.log('mock', name, args); return answers[name]?.(args || {}); } },
    event: { listen: () => {} }, dialog: { open: async () => null, save: async () => null },
    window: { getCurrentWindow: () => ({ setTheme: async () => {}, setFullscreen: async () => {}, isFullscreen: async () => false, minimize() {}, toggleMaximize() {}, close() {}, show: async () => {} }) },
  };
})();
