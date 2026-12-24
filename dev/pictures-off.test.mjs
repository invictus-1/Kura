import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('a late answer cannot show pictures after switching them off', async () => {
  const source = readFileSync(new URL('../ui/pictures.js', import.meta.url), 'utf8');
  const S = { mode: 'shelf', set: { pics: true } };
  const calls = [];
  const invoke = async name => {
    calls.push(name);
    if (name === 'open_images') return { id: 9, entries: [{ i: 0 }], notes: [] };
  };
  const noop = () => {};
  const open = new Function('S', 'window', 'invoke', 'status', 'closeLayer', 'tr',
    source + '\nreturn openImages;')(S, { __TAURI__: { event: { listen: noop } } }, invoke, noop, () => assert.fail('Opening the viewer would close Settings'), (text) => text);
  const pending = open('Paper Lily');
  S.set.pics = false;
  await pending;
  assert.equal(S.mode, 'shelf');
  assert.deepEqual(calls, ['open_images', 'close_images']);
});
