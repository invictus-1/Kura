// node --test dev/reader.test.mjs
// What a screen reader is told, and that the keyboard is never lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, tick } from './page.mjs';

const names = Array.from({ length: 60 }, (_, i) => `Game ${String(i + 1).padStart(2, '0')}`);
const focused = (page) => page.js('document.activeElement');
const key = (page, k, on = focused(page)) => page.fire(on, 'keydown', { key: k });
/** The element a list says the keyboard is at. */
const at = (page, list) => page.$(list.getAttribute('aria-activedescendant'));
/** Yes or no only: for two different elements Node would write out the whole page. */
const same = (a, b, why) => assert.ok(a === b, why);

for (const view of ['grid', 'list', 'spines']) test(`the shelf is a list, and says which game the arrow keys are at: ${view}`, async () => {
  const page = await openPage({ games: names, settings: { view } });
  const list = page.all('.vg')[0];
  assert.deepEqual(['role', 'tabindex', 'aria-label'].map((a) => list.getAttribute(a)), ['listbox', '0', 'All games']);
  assert.equal(page.$('canvas').getAttribute('tabindex'), '-1');
  for (const e of list.children) assert.deepEqual([e.getAttribute('role'), e.getAttribute('aria-setsize')], ['option', '60']);
  assert.equal(list.getAttribute('aria-activedescendant'), null);
  list.focus();
  key(page, 'ArrowRight');
  key(page, 'ArrowRight');
  assert.equal(at(page, list).dataset.path, page.js('S.sel'));
  assert.equal(at(page, list).getAttribute('aria-selected'), 'true');
  key(page, 'End');
  page.fire(page.$('canvas'), 'scroll');
  assert.equal(page.js('S.sel'), 'D:\\Games\\Game 60');
  assert.equal(at(page, list).getAttribute('aria-posinset'), '60');
  // One that is scrolled away isn't there to be named.
  page.$('canvas').scrollTop = 0;
  page.fire(page.$('canvas'), 'scroll');
  if (!page.$('shelf-59')) assert.equal(list.getAttribute('aria-activedescendant'), null);
});

test('the list keeps the keyboard when the shelf is drawn again', async () => {
  const page = await openPage({ games: names });
  page.all('.vg')[0].focus();
  page.js('drawShelf()');
  same(focused(page), page.all('.vg')[0], 'the keyboard is lost');
  // But typing in the search box goes on there.
  page.$('search').focus();
  page.js('S.q = "Game 1"; drawShelf()');
  same(focused(page), page.$('search'), 'typing was broken off');
});

test('every row at home is a list with arrow keys of its own', async () => {
  const page = await openPage({ games: names, settings: { lib: 'home' } });
  const row = page.all('.strip__row')[0];
  assert.deepEqual(['role', 'tabindex', 'aria-label'].map((a) => row.getAttribute(a)), ['listbox', '0', 'New on the shelf']);
  row.focus();
  key(page, 'ArrowRight');
  assert.equal(page.js('S.sel'), row.children[0].dataset.path);
  key(page, 'ArrowRight');
  assert.equal(page.js('S.sel'), row.children[1].dataset.path);
  same(at(page, row), row.children[1], 'another game is named');
  key(page, 'Enter');
  assert.equal(page.asks('play')[0].path, row.children[1].dataset.path);
});

test('the big game at home opens from the keyboard', async () => {
  const page = await openPage({ games: names, settings: { lib: 'home' } });
  const big = page.$('head').querySelector('h1').querySelector('[role="button"]');
  assert.equal(big.getAttribute('tabindex'), '0');
  big.focus();
  key(page, 'Enter');
  assert.equal(page.js('S.sel'), page.js('heroGame().path'));
  assert.equal(page.$('detail').hidden, false);
  // Enter opened the game's page, and did not start the game as well.
  assert.equal(page.asks('play').length, 0);
});

test('questions and settings are called by their heading', async () => {
  const page = await openPage({ games: names });
  for (const [open, name] of [['settingsDialog()', 'Themes and settings'], ['renameLibrary(S.libs[0])', 'Rename library']]) {
    page.js(open);
    const box = page.all('.dialog')[0];
    assert.equal(page.$(box.getAttribute('aria-labelledby')).textContent, name);
    assert.equal(box.getAttribute('aria-modal'), 'true');
    assert.ok(box.contains(focused(page)), 'the keyboard is not in it');
  }
});

test('the keyboard goes back to where it was when a question closes', async () => {
  const page = await openPage({ games: names });
  page.all('.vg')[0].focus();
  page.js('settingsDialog()');
  page.js('closeLayer()');
  same(focused(page), page.all('.vg')[0], 'the keyboard is lost');
});

test('"Remove from shelf" says aloud that it asks once more, and waits', async () => {
  const page = await openPage({ games: names });
  page.js('globalThis.waits = []; { const real = setTimeout; setTimeout = (fn, ms) => { waits.push(ms); return real(fn, ms); }; }');
  page.js('select(S.games[0].path)');
  page.click(page.button('Remove from shelf'));
  assert.equal(page.$('aloud').getAttribute('role'), 'status');
  assert.equal(page.$('aloud').textContent, 'Press again to remove');
  assert.ok(page.js('Math.max(...waits)') >= 10000, 'too short to hear it and press');
  assert.equal(page.asks('hide_game').length, 0);
  page.click(page.button('Press again to remove'));
  await tick(5);
  assert.equal(page.asks('hide_game').length, 1);
});

test('a button that was pressed keeps the keyboard when its part is drawn again', async () => {
  const page = await openPage({ games: names });
  page.js('select(S.games[0].path)');
  for (const [part, find] of [['detail', () => page.button('Favorite', page.$('detail'))], ['detail', () => page.$('detail').querySelector('[aria-label="One more play"]')],
    ['bar', () => page.$('bar').querySelector('[aria-label="Reverse order"]')], ['rail', () => page.$('rail').querySelector('[data-key="fav"]')]]) {
    find().focus();
    page.click(find());
    await tick(5);
    same(focused(page), find(), `${part}: the keyboard is lost`);
  }
  // The panel closes, and the keyboard goes to the shelf.
  page.js('go("all"); select(S.games[0].path)');
  page.$('detail').querySelector('[aria-label="Close"]').focus();
  page.click(focused(page));
  same(focused(page), page.all('.vg')[0], 'the keyboard is lost');
});

test('the pictures of a game are a list of which many can be chosen', async () => {
  const entries = [1, 2, 3].map((n) => ({ n: `ev00${n}`, x: '.png', o: '.png', f: 0, b: 1000, m: n }));
  const page = await openPage({ games: names, settings: { pics: true }, answers: { open_images: () => ({ id: 1, title: 'Niwa', kind: 'RPG Maker MV', root: 'D:\\', cg_dir: 'D:\\CG', folders: ['pictures'], notes: [], entries }) } });
  await page.js('openImages("D:\\\\Games\\\\Game 01")');
  await tick(5);
  const list = page.all('.vg')[0];
  assert.deepEqual(['role', 'aria-label', 'aria-multiselectable'].map((a) => list.getAttribute(a)), ['listbox', 'Niwa', 'true']);
  same(focused(page), list, 'the keyboard is not on the pictures');
  key(page, 'ArrowRight');
  key(page, 'ArrowRight');
  assert.equal(at(page, list).dataset.i, '1');
});

test('the window’s own buttons are reached with Tab', async () => {
  const page = await openPage({ games: names });
  for (const id of ['w-min', 'w-max', 'w-close']) assert.equal(page.$(id).getAttribute('tabindex'), null);
});

test('a place is said apart from its number, and the sign of the theme is no word', async () => {
  const page = await openPage({ games: names });
  // Heard with a real screen reader: of a button with two texts it makes one word, so each such button has a name of its own.
  const said = page.all('.kr-rail__row').map((b) => b.getAttribute('aria-label'));
  assert.ok(said.includes('All games, 60'), said.join(' | '));
  assert.ok(said.includes('Home'), said.join(' | '));
  for (const b of page.all('.kr-rail__row')) assert.ok(!b.getAttribute('title') || !b.getAttribute('aria-label')?.startsWith(b.getAttribute('title')), 'said twice: ' + b.getAttribute('title'));
  const theme = page.all('.kr-rail__row').find((b) => b.textContent.startsWith('Settings'));
  assert.ok(theme.kids.filter((n) => n.getAttribute?.('class') === 'chip' || n.className === 'chip').every((n) => n.getAttribute('aria-hidden') === 'true'));
});

test('a game on the shelf begins with its name, and Enter plays it', async () => {
  for (const view of ['grid', 'list']) {
    const page = await openPage({ games: names, settings: { view } });
    const list = page.all('.vg')[0], first = list.children[0];
    // Heard with a real screen reader: "Play Game 01 Never played, Game 01". The browser takes a button into the name unless the button itself is hidden.
    for (const b of first.querySelectorAll('button')) assert.equal(b.getAttribute('aria-hidden'), 'true');
    assert.equal(first.getAttribute('title'), 'Game 01');
    assert.equal(first.getAttribute('aria-description'), '', 'the name is said a second time');
    list.focus();
    key(page, 'ArrowRight');
    key(page, 'Enter');
    assert.equal(page.asks('play')[0].path, page.js('S.sel'));
  }
});

test('every message below is said once, with what its button does', async () => {
  const page = await openPage({ games: names });
  const said = () => page.$('aloud').textContent;
  page.js(`status('Started Niwa', 'ok')`);
  assert.equal(said(), 'Started Niwa');
  assert.equal(page.$('status').getAttribute('role'), null); // or it would be said twice
  page.js(`status('Removed Niwa from the shelf.', '', { label: 'Undo', fn: () => {} })`);
  assert.equal(said(), 'Removed Niwa from the shelf. Undo');
  page.js(`progress('Exporting', 1, 9)`);
  assert.equal(said(), 'Exporting');
  page.js(`aloud(''); progress('Exporting', 2, 9)`);
  assert.equal(said(), ''); // not with every number
  page.js(`progress(null); progress('Exporting', 1, 3)`);
  assert.equal(said(), 'Exporting');
});
