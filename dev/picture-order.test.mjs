import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('reversing the pictures keeps the keyboard on the same one', () => {
  const source = readFileSync(new URL('../ui/pictures.js', import.meta.url), 'utf8');
  const entries = ['Dawn', 'Noon', 'Dusk'].map((n, i) => ({ i, n }));
  const img = { entries, list: [...entries], cursor: 0, q: '', sel: new Set([0, 1]) };
  const S = { img, set: { isort: 'name', idir: -1 } };
  class Grid { set(list) { this.items = list; } reveal() {} }
  const render = new Function('S', 'window', 'collator', '$', 'VGrid', 'status',
    source + '\nreturn renderImages;')(S, { __TAURI__: { event: { listen() {} } } }, new Intl.Collator('en'), () => ({}), Grid, () => {});
  render();
  assert.equal(img.list[0].n, 'Noon');
  assert.equal(img.list[img.cursor].n, 'Dawn');
  assert.deepEqual([...img.sel], [0, 1]);
});
