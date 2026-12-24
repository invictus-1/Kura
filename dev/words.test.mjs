// node --test dev/words.test.mjs
// The window in other languages: every word on it goes through the table, and Settings changes them all at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, tick, wordsOf } from './page.mjs';

const day = 86400000;
const games = ['雨の日の約束', 'Paper Golem', 'Niwa', 'The Lighthouse Below'];
/** Some of everything a game can be. */
const mixed = (page) => page.shelf.forEach((g, i) => Object.assign(g, [
  { engine: 'RPG Maker MV', plays: 1, last_played: Date.now(), added: Date.now() - day, modified: Date.now() - 5 * day, favorite: true },
  { plays: 3, last_played: Date.now() - day, added: Date.now() - 200 * day, finished: true, exe: 'D:\\Games\\Paper Golem\\Game.exe', cover_user: true },
  { last_played: 0, added: Date.now(), modified: 0 },
  { plays: 7, last_played: Date.now() - 9 * day, added: Date.now() - 2 * day },
][i]));

/** Made up: every text in brackets. Whatever stands outside of them didn't go through the table. */
const marked = () => ({ ...wordsOf('en'), table: new Proxy({}, { get: (_, key) => `⟦${key.split('||')[0]}⟧` }) });
const known = new RegExp([...games, 'Games', 'Kura', 'RPG Maker M[VZ]', '[\\w-]+\\.(png|exe|jpg)', 'D:[^⟦]*', 'Esc', 'F5', 'pictures', 'ev\\d+', '\\d+ [A-Z][a-z]{2,3} \\d{4}', 'English', 'Deutsch', 'Español', 'Report 1', 'main\\.rs \\d+', 'MB', 'KB'].join('|'), 'g');

function unmarked(page) {
  const left = [], look = (text, where) => {
    let bare = text, before;
    do { before = bare; bare = bare.replace(/⟦[^⟦⟧]*⟧/g, ' '); } while (bare !== before);
    bare = bare.replace(known, ' ');
    if (/[a-z]{2,}/i.test(bare)) left.push(`${where}: ${text}`);
  };
  const go = (e) => {
    if (e.hidden) return;
    for (const a of ['title', 'aria-label', 'placeholder']) if (e.getAttribute(a)) look(e.getAttribute(a), a);
    if (e.placeholder) look(e.placeholder, 'placeholder');
    for (const k of e.kids) if (typeof k === 'string') look(k, e.tagName); else go(k);
  };
  go(page.all('body')[0]);
  return left;
}

test('nothing on the window is said past the table', async () => {
  const log = { on: true, kept: true, report: 'Report 1', list: [{ when: '2026-12-13 12:15', version: '0.5.0', place: '⟦a⟧', what: '⟦b⟧', fix: '⟦c⟧', code: 10, detail: '⟦d⟧', spot: 'main.rs 201', times: 2 }] };
  const picture = { n: 'ev001', x: '.png_', o: '.png', f: 0, b: 1800000, m: 1 };
  for (const lib of ['home', 'all', 'recent', 'fav', 'fresh']) {
    const page = await openPage({ words: marked(), games, settings: { lib, pics: true }, answers: {
      ended_badly: () => true, shelf_news: () => (lib === 'all' ? ['back', 'D:\\'] : null), problem_log: () => log, last_good_copy: () => 1.7e12,
      open_images: () => ({ id: 1, title: 'Niwa', kind: '⟦k⟧', root: 'D:\\', cg_dir: 'D:\\CG', folders: ['pictures'], notes: [], entries: [picture, { ...picture, n: 'ev002', b: 2000 }] }),
    } });
    mixed(page);
    page.js('S.hidden = 2;');
    const checked = (what) => assert.deepEqual(unmarked(page), [], `${lib}: ${what}`);
    for (const sort of ['name', 'added', 'modified', 'played', 'engine', 'library']) for (const view of ['grid', 'list', 'spines']) {
      page.js(`S.games = ${JSON.stringify(page.shelf)}; S.set.sort = '${sort}'; S.set.view = '${view}'; renderShelf();`);
      checked(`${sort}, ${view}`);
    }
    for (const g of page.shelf) { page.js(`select(${JSON.stringify(g.path)})`); checked(`panel of ${g.name}`); }
    page.js('gameMenu(1, 1, S.games[0])'); checked('menu of a game');
    page.js('libMenu(1, 1, S.libs[0])'); checked('menu of a library');
    page.js('appMenu(1, 1)'); checked('menu');
    page.js('renameLibrary(S.libs[0])'); checked('new name');
    page.js('settingsDialog()'); await tick(5);
    // The languages by their own names are the only words in Settings that stay.
    checked('Settings');
    page.js('problemsDialog()'); await tick(5); checked('Problems');
    page.js('closeLayer(); S.q = "nothing"; renderShelf()'); checked('a search without results');
    page.js('S.q = ""; openImages(S.games[0].path)'); await tick(5); checked('pictures');
    assert.equal(page.js('S.mode'), 'images');
    page.js('S.img.sel = new Set([0, 1]); markThumbs(); thumbMenu(1, 1, 0)'); checked('menu of a picture');
    page.js('exportDialog()'); checked('export');
    page.js('closeLayer(); lightbox(0)'); checked('one picture');
    page.js('closeImages()');
    for (const done of [{ written: 3, failed: 1, dir: 'D:\\CG' }, { written: 1, failed: 0, cancelled: true, dir: 'D:\\CG' }, { error: '⟦e⟧', dir: 'D:\\CG' }]) { page.tell('export-done', done); checked('export done'); }
    page.tell('save-failed', '⟦full⟧'); checked('not saved');
  }
  const empty = await openPage({ words: marked(), answers: { load_state: () => ({ libraries: [], games: [], hidden: 0, covers_dir: null, scanning: false, settings: { home: true, lib: 'home' } }) } });
  assert.deepEqual(unmarked(empty), [], 'the first start');
  const choice = await openPage({ words: marked(), answers: { shelf_options: () => [{ missing: 3, games: [['Niwa', true, 2]] }, { missing: 0, games: [['Niwa', false, 1]] }] } });
  assert.deepEqual(unmarked(choice), [], 'two shelves');
});

test('Settings changes the language of everything at once, keeps it, and stays open', async () => {
  const page = await openPage({ games });
  page.js('settingsDialog()');
  const pick = (tag) => { const s = page.$('language'); s.value = tag; page.fire(s, 'change', { target: s }); return tick(5); };
  for (const [tag, settings, every] of [['de', 'Einstellungen', 'Alle Spiele'], ['ru', 'Настройки', 'Все игры'], ['ja', '設定', 'すべてのゲーム'], ['zh', '设置', '所有游戏'], ['ko', '설정', '모든 게임'], ['es', 'Configuración', 'Todos los juegos']]) {
    await pick(tag);
    assert.equal(page.js('document.documentElement.lang'), tag === 'zh' ? 'zh-Hans' : tag);
    assert.ok(page.$('rail').textContent.includes(settings) && page.$('rail').textContent.includes(every), tag);
    assert.equal(page.all('.page-title')[0].children[0].textContent, every);
    assert.equal(page.all('.dialog').length, 1);
    assert.equal(page.$('crashed-show').textContent, wordsOf(tag).table['Show me']);
  }
  assert.deepEqual(page.asks('words').map((a) => a.chosen), ['de', 'ru', 'ja', 'zh', 'ko', 'es']);
  await page.js('flushSettings()');
  assert.equal(page.asks('save_settings').at(-1).settings.language, 'es');
  await pick('');
  assert.equal(page.js('document.documentElement.lang'), 'en');
  await page.js('flushSettings()');
  assert.equal(page.asks('save_settings').at(-1).settings.language, '');
});

test('of two quick choices the last one stays', async () => {
  const answers = [];
  const page = await openPage({ games, answers: { words: ({ chosen }) => new Promise((done) => answers.push(() => done(wordsOf(chosen)))) } });
  page.js("setLanguage('de'); setLanguage('ru')");
  await tick();
  answers[1](); await tick(2);
  answers[0](); await tick(2);
  assert.equal(page.js('document.documentElement.lang'), 'ru');
});

test('a language Kura does not know shows as "Same as Windows"', async () => {
  for (const language of ['klingon', 7, null]) {
    const page = await openPage({ games, settings: { language } });
    page.js('settingsDialog()');
    assert.deepEqual(page.$('language').children.filter((o) => o.selected).map((o) => o.value), ['']);
  }
});

test('the pictures of a game change their language too, and stay open', async () => {
  const page = await openPage({ games, settings: { pics: true }, answers: { open_images: () => ({ id: 1, title: 'Niwa', kind: '', root: 'D:\\', cg_dir: 'D:\\CG', folders: ['pictures'], notes: [], entries: [{ n: 'ev001', x: '.png', o: '.png', f: 0, b: 9, m: 1 }] }) } });
  page.js('openImages(S.games[0].path)');
  await tick(5);
  await page.js("setLanguage('de')");
  assert.equal(page.js('S.mode'), 'images');
  assert.ok(page.$('rail').textContent.includes('Alle Bilder'));
  assert.equal(page.all('.kr-thumb').length, 1);
});

test('numbers, counts and dates go by the language', async () => {
  const said = async (lang, code) => (await openPage({ lang, games })).js(code);
  assert.equal(await said('en', "tn('{n} games', 1) + tn('{n} games', 1234)"), '1 game1,234 games');
  assert.equal(await said('de', "tn('{n} games', 1) + tn('{n} games', 1234)"), '1 Spiel1.234 Spiele');
  assert.equal(await said('ru', "[1, 3, 5, 11, 21, 112].map((n) => tn('{n} games', n)).join()"), '1 игра,3 игры,5 игр,11 игр,21 игра,112 игр');
  assert.equal(await said('ja', "when(new Date(2025, 2, 5).valueOf(), 'last')"), '最後のプレイ：2025年3月5日');
  assert.equal(await said('en', "when(new Date(2025, 2, 5).valueOf(), 'last')"), 'Last played 5 Mar 2025');
  assert.equal(await said('de', 'bytes(1572864)'), '1,5 MB');
  assert.equal(await said('de', "keys('Ctrl+O')"), 'Strg+O');
  // A game may be called like a place in a text.
  assert.equal(await said('en', "tr('Added {library} as a library', { library: '{n} {library}' })"), 'Added {n} {library} as a library');
});

test('the window opens in every language, and in no two of them alike', async () => {
  const seen = new Set();
  for (const lang of ['en', 'de', 'es', 'ru', 'zh', 'ja', 'ko']) {
    const page = await openPage({ lang, games });
    assert.ok(page.$('rail').textContent.includes(wordsOf(lang).table['All games'] || 'All games'), lang);
    seen.add(page.$('rail').textContent);
    page.js('settingsDialog()');
    // A theme whose name is its drawn Japanese title says it once.
    const cards = page.all('.swatch').map((b) => b.textContent);
    assert.equal(cards.length, 15);
    assert.ok(cards.every((text) => !/false|undefined|null|^(.+)\1$/.test(text)), `${lang}: ${cards}`);
  }
  assert.equal(seen.size, 7);
});
