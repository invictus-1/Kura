import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, tick } from './page.mjs';
// Run with this one: the list of the test program names the files one by one, and these are new.
import './words.test.mjs';
import './reader.test.mjs';

const names = Array.from({ length: 24 }, (_, i) => `Game ${String(i + 1).padStart(2, '0')}`);
const said = (page) => page.$('status-left').textContent;

test('a double-click starts the game its first click was on', async () => {
  const page = await openPage({ games: names });
  const place = (e) => e.style.transform.match(/[\d.]+/g).map(Number);
  const under = ([x, y]) => page.all('.kr-card').find((e) => { const [a, b] = place(e); return x >= a && x < a + parseFloat(e.style.width) && y >= b && y < b + parseFloat(e.style.height); });
  const fifth = page.all('.kr-card').find((e) => e.dataset.path.endsWith('Game 05'));
  const [x, y] = place(fifth), spot = [x + 60, y + 60];
  page.fire(fifth, 'click', { detail: 1 });
  assert.equal(page.$('detail').hidden, false);
  // The panel takes its place from the shelf, so another box is there now.
  page.$('canvas').clientWidth -= 344;
  page.resize();
  const now = under(spot);
  assert.notEqual(now.dataset.path, fifth.dataset.path);
  page.fire(now, 'click', { detail: 2 });
  page.fire(now, 'dblclick', { detail: 2 });
  assert.deepEqual(page.asks('play').map((a) => a.path), ['D:\\Games\\Game 05']);
  assert.equal(page.js('S.sel'), 'D:\\Games\\Game 05');
});

test('a second click that falls on the panel presses nothing there', async () => {
  const page = await openPage({ games: names });
  page.fire(page.all('.kr-card')[3], 'click', { detail: 1 });
  const favorite = page.button('Favorite', page.$('detail'));
  page.fire(favorite, 'click', { detail: 2 });
  page.fire(favorite, 'dblclick', { detail: 2 });
  assert.deepEqual([page.asks('play').length, page.asks('patch_game').length], [1, 0]);
  // Clicking quickly in the panel itself still counts each time.
  const plus = () => page.$('detail').querySelector('[aria-label="One more play"]');
  page.fire(plus(), 'click', { detail: 1 });
  page.fire(plus(), 'click', { detail: 2 });
  await tick(5);
  assert.equal(page.asks('patch_game').length, 2);
});

test('a shelf that could not be saved is said until it is', async () => {
  const page = await openPage({ games: names });
  page.tell('save-failed', 'the disk is full');
  // The scan that failed to save has found a new game.
  const more = page.snap();
  more.games.push({ ...more.games[0], path: 'D:\\Games\\New', name: 'New' });
  page.tell('library', more);
  assert.match(said(page), /Couldn’t save the shelf: the disk is full/);
  // The answer to Play comes after it.
  await page.js('play(S.games[0].path)');
  assert.match(said(page), /Couldn’t save the shelf.*Started Game 01/);
  page.tell('saved');
  assert.equal(said(page), 'Started Game 01');
});

test('Undo stays when the shelf is drawn again, and goes once it is used', async () => {
  const page = await openPage({ games: names });
  await page.js('removeGame(S.games[0].path)');
  page.tell('library', page.snap({ games: page.shelf.slice(2) }));
  page.js('go("all")');
  assert.match(said(page), /^Removed Game 01/);
  page.click(page.button('Undo'));
  await tick(5);
  assert.equal(said(page), '');
  assert.equal(page.js('S.games.length'), 24);
});

test('removed games can be put back in Settings', async () => {
  const page = await openPage({ games: names, answers: { unhide_games: () => page.snap() } });
  page.js('settingsDialog()');
  assert.doesNotMatch(page.$('layer').textContent, /Removed games/);
  await page.js('removeGame(S.games[0].path)');
  assert.equal(page.js('S.games.length'), 23);
  page.js('settingsDialog()');
  assert.match(page.$('layer').textContent, /Removed games: 1/);
  page.click(page.button('Put them back'));
  await tick(5);
  assert.equal(page.asks('unhide_games').length, 1);
  assert.equal(page.js('S.games.length'), 24);
  assert.doesNotMatch(page.$('layer').textContent, /Removed games: 1/);
});

test('quick clicks on + all count, in their order', async () => {
  let wait = 40;
  const kept = [];
  const page = await openPage({ games: names, answers: { patch_game: async ({ path, patch }) => { await tick(wait -= 10); kept.push(patch.plays); return { ...page.shelf[0], path, plays: patch.plays }; } } });
  page.js('select(S.games[0].path)');
  const plus = () => page.$('detail').querySelector('[aria-label="One more play"]');
  for (let i = 0; i < 3; i++) page.click(plus());
  assert.match(page.$('detail').querySelector('.stepper').textContent, /3/);
  await tick(150);
  assert.deepEqual(kept, [1, 2, 3]);
  assert.equal(page.js('S.games[0].plays'), 3);
});

test('closing waits for clicks that are still being saved', async () => {
  const kept = [];
  const page = await openPage({ games: names, answers: { patch_game: async ({ patch }) => { await tick(10); kept.push(patch.plays); return { ...page.shelf[0], plays: patch.plays }; } } });
  for (const plays of [1, 2, 3]) page.js(`patch(S.games[0].path, { plays: ${plays} }), 0`);
  await page.js('beforeClose({ preventDefault() {} })');
  assert.deepEqual(kept, [1, 2, 3]);
  assert.equal(page.calls.at(-1)[0], 'closed');
});

test('a favorite redraws its own box and no other', async () => {
  const page = await openPage({ games: names });
  const box = (n) => page.all('.kr-card').find((e) => e.dataset.path.endsWith(n));
  const shown = () => page.js('S.grid.items.map((g) => g.name).join()').split(',');
  const [one, two] = [box('Game 01'), box('Game 02')], many = page.all('.kr-card').length;
  await page.js('patch(S.games[0].path, { favorite: true })');
  // Yes or no only: for two different elements Node would write out the whole page, over and over, until the memory is full.
  assert.ok(box('Game 02') === two, 'another box was drawn again');
  assert.ok(box('Game 01') !== one, 'its own box was not drawn again');
  assert.equal(page.all('.kr-card').length, many);
  // In an order it changes, the game moves.
  page.js('S.set.sort = "favorite"; drawShelf()');
  await page.js('patch(S.games[4].path, { favorite: true })');
  assert.deepEqual(shown().slice(0, 3), ['Game 01', 'Game 05', 'Game 02']);
  // And it leaves a place it no longer belongs to.
  page.js('go("fav")');
  await page.js('patch(S.games[4].path, { favorite: false })');
  assert.deepEqual(shown(), ['Game 01']);
});

test('a spine asks for its cover once', async () => {
  const page = await openPage({ games: names, settings: { view: 'spines' } });
  await tick(5);
  const before = page.asked.length;
  assert.equal(before, page.all('.spine').length);
  page.js('drawShelf()');
  await tick(5);
  assert.equal(page.asked.length, before);
  for (const e of page.all('.spine')) assert.equal(e.querySelector('canvas').drawn.length, 1);
});
