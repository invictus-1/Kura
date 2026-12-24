// node --test dev/problems.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Read as text: they are plain scripts for the window, not modules.
const source = ['words.js', 'problems.js'].map((name) => readFileSync(new URL(`../ui/${name}`, import.meta.url), 'utf8').replace("'use strict';", '')).join('\n');
const load = (window) => new Function('window', `${source}; return { placeOf, noted, aboutPictures };`)(window);
const { placeOf, noted, aboutPictures } = load({});

test('a page error gives its place and nothing else', () => {
  globalThis.location = { origin: 'http://tauri.localhost' };
  const error = (message, stack) => Object.assign(new Error(message), { stack });
  const own = '    at paint (http://tauri.localhost/app.js:212:14)';
  assert.deepEqual(placeOf(error('x is null', `TypeError: x is null\n${own}`)), [212, 14]);
  assert.deepEqual(placeOf(error('x is null', `TypeError: x is null\n    at http://elsewhere.example/a.js:7:8\n${own}`)), [212, 14]);
  // A text made to look like a place.
  const fake = `no such game\n    at f (http://tauri.localhost/diary.js:1987:512)`;
  assert.deepEqual(placeOf(error(fake, `Error: ${fake}\n${own}`)), [212, 14]);
  assert.deepEqual(placeOf(error('', `Error\n${own}`)), [0, 0]);
  assert.deepEqual(placeOf(error('other', `Error: changed\n${own}`)), [0, 0]);
  assert.deepEqual(placeOf('Paper Golem couldn’t start'), [0, 0]);
});

test('an error while looking at pictures is left out', () => {
  const at = (file) => Object.assign(new Error('x'), { stack: `Error: x\n    at f (http://tauri.localhost/app.js:1:2)\n    at g (http://tauri.localhost/${file}:3:4)` });
  assert.equal(aboutPictures(at('app.js')), false);
  assert.equal(aboutPictures(at('pictures.js')), true);
  globalThis.S = { mode: 'images' };
  assert.equal(aboutPictures(at('app.js')), true);
  delete globalThis.S;
});

test('a time is shown as it was', () => {
  assert.equal(noted('2026-12-03 06:05'), '3 Dec 06:05');
  assert.equal(load({ KURA_WORDS: { lang: 'de' } }).noted('2026-12-03 06:05'), '3. Dez. 06:05');
  assert.equal(load({ KURA_WORDS: { lang: 'ja' } }).noted('2026-12-03 06:05'), '12月3日 06:05');
});
