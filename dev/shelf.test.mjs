import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, tick } from './page.mjs';

const names = Array.from({ length: 24 }, (_, i) => `Game ${String(i + 1).padStart(2, '0')}`);
const said = (page) => page.$('status-left').textContent;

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
