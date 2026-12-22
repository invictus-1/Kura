import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, tick } from './page.mjs';

const pictures = (n) => ({ id: 1, title: 'Paper Golem', kind: '', root: 'x', cg_dir: 'x\\CG Set', folders: ['pictures'], notes: [],
  entries: Array.from({ length: n }, (_, i) => ({ n: `cg${i + 1}`, x: '.png', o: '.png', f: 0, b: 1000, m: 0 })) });
const last = (url) => url.split('/').at(-1);

/** The page with a game's pictures open. Each big one is held back until `come` says it's there. */
async function viewer(many = 9) {
  const held = [];
  const page = await openPage({ settings: { pics: true }, answers: { open_images: () => pictures(many), save_image: ({ index }) => `cg${index + 1}` },
    picture: (url) => (url.includes('/full/') ? new Promise((yes, no) => held.push({ is: last(url), yes, no })) : [40, 30]) });
  await page.js('openImages("Paper Golem")');
  const box = () => page.all('.lightbox')[0];
  return Object.assign(page, {
    waiting: () => held.map((h) => h.is),
    async come(which, good = true) {
      await tick(1);
      for (const h of held.filter((x) => x.is === which)) { good ? h.yes([800, 600]) : h.no(new Error('404')); held.splice(held.indexOf(h), 1); }
      await tick(1);
    },
    key: (key, how = {}) => page.fire(box(), 'keydown', { key, ...how }),
    /** The name on top, and the picture under it. */
    shown() { const img = box().querySelector('img'); return [box().querySelector('b').textContent, img.style.visibility === 'hidden' || !img.naturalWidth ? null : last(img.src)]; },
  });
}

test('a name from an archive never becomes a path in the save box', async () => {
  const page = await viewer();
  let path;
  page.dialog.save = async (o) => { path = o.defaultPath; return null; };
  await page.js(String.raw`saveImage({ ...S.img.list[0], n: '\\\\example.invalid\\share\\a:b/c\u0001"d' })`);
  assert.equal(path, '__example.invalid_share_a_b_c__d.png');
  await page.js('saveImage({ ...S.img.list[0], n: "雨の日 (2)" })');
  assert.equal(path, '雨の日 (2).png');
});
