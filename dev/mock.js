// Stands in for Tauri while the page is open in a browser. Every game here is made up.
// ?theme=<id> &lib=<home|all|...> &view=<grid|spines|list> &empty &sel=<cover id>
(() => {
  const ask = new URLSearchParams(location.search), day = 86400000, now = Date.now();
  const list = new XMLHttpRequest();
  list.open('GET', '/dev/covers/games.js', false);
  list.send();
  (0, eval)(list.responseText);
  window.KURA_DEV = '/img';
  if (ask.has('theme')) localStorage.setItem('theme', ask.get('theme'));
  const blank = [['雨の日の約束', 'Visual novels', 'Ren\'Py'], ['Paper Golem', 'RPG', 'RPG Maker MV']].map(([name, lib, engine], i) => ({ id: '', name, lib, engine, n: i }));
  const games = ask.has('empty') ? [] : [...window.GAMES, ...blank].map((g, i) => ({
    path: `D:\\Games\\${g.lib}\\${g.name}`, name: g.name, lib: `D:\\Games\\${g.lib}`, engine: g.engine, exe: null, cover: g.id || null, cover_v: 1, cover_user: false,
    plays: [9, 4, 12, 0, 0, 3, 0, 21, 1, 0][(i * 7) % 10], last_played: [1, 1, 1, 0, 0, 1, 0, 1, 1, 0][(i * 7) % 10] ? now - ((i * 5) % 23) * day - 3600000 : 0,
    added: now - ((i * 11) % 40) * day, modified: now - i * day, favorite: [1, 2, 7, 10, 18].includes(i), finished: [2, 7, 12].includes(i), present: true,
  }));
  const libs = [...new Set(games.map((g) => g.lib))].map((path) => ({ path, name: path.split('\\').pop(), missing: false }));
  const snap = () => ({ libraries: libs, games, covers_dir: null, scanning: false, settings: { home: true, theme: localStorage.getItem('theme') || 'night', lib: ask.get('lib') || 'home', view: ask.get('view') || 'grid', calm: ask.has('calm'), pics: ask.has('pics') } });
  const folders = ['pictures', 'titles1', 'characters'];
  const answers = {
    setup_info: () => ({ mode: ask.get('mode') || 'install', version: '0.3.0', existing: ask.has('existing'), desktop: true, theme: ask.get('theme'), dir: 'C:/Users/you/AppData/Local/Programs/Kura'.replaceAll('/', '\\') }), setup_run: () => null, setup_launch: () => null,
    load_state: snap, initial_arg: () => ask.get('arg'), save_settings: () => null, rescan: () => null, close_images: () => null,
    patch_game: ({ path, patch }) => Object.assign(games.find((g) => g.path === path), patch),
    play: ({ path }) => { const g = games.find((x) => x.path === path); g.plays++; g.last_played = Date.now(); return { game: { ...g }, launched: true }; },
    hide_game: snap, add_library: snap, remove_library: snap, rename_library: snap, open_path: () => true, open_cg: () => false, is_folder: () => true,
    open_images: ({ path }) => ({ id: 1, title: path.split('\\').pop(), kind: 'RPG Maker MZ', root: path, cg_dir: `${path}\\CG Set`, folders, notes: [], entries: Array.from({ length: 64 }, (_, i) => ({ n: `ev_${String(i + 1).padStart(3, '0')}`, x: '.png_', o: '.png', f: i < 44 ? 0 : i < 52 ? 1 : 2, b: 180000 + i * 7919, m: now - i * day })) }),
  };
  window.__TAURI__ = {
    core: { invoke: async (name, args) => { if (!answers[name]) console.log('mock', name, args); return answers[name]?.(args || {}); } },
    event: { listen: () => {} }, dialog: { open: async () => null, save: async () => null },
    window: { getCurrentWindow: () => ({ setTheme: async () => {}, setFullscreen: async () => {}, isFullscreen: async () => false, minimize() {}, toggleMaximize() {}, close() {}, show: async () => {} }) },
  };
})();
