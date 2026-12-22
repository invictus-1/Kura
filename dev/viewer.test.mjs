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

test('name, Save and Copy belong to the picture that is shown', async () => {
  const page = await viewer();
  const saved = () => page.asks('save_image').at(-1)?.index;
  page.dialog.save = async () => 'x.png';
  page.js('lightbox(0)');
  await page.come('0');
  assert.deepEqual(page.shown(), ['cg1.png', '0']);
  page.key('ArrowRight');
  await tick(1);
  // The next one is on its way: the first is still there, and still the one that is saved.
  assert.deepEqual(page.shown(), ['cg1.png', '0']);
  page.key('s', { ctrlKey: true });
  await tick(1);
  assert.equal(saved(), 0);
  await page.come('1');
  assert.deepEqual(page.shown(), ['cg2.png', '1']);
  page.click(page.button('Save a copy'));
  await tick(1);
  assert.equal(saved(), 1);
  // One that can't be read isn't covered up by the one before.
  page.key('ArrowRight');
  await page.come('2', false);
  assert.deepEqual(page.shown(), ['cg3.png', null]);
});

test('the pictures beside it are asked for once it is there', async () => {
  const page = await viewer();
  page.js('lightbox(4)');
  await tick(1);
  assert.deepEqual(page.waiting(), ['4']);
  await page.come('4');
  assert.deepEqual(page.waiting(), ['5', '3']);
});

test('with the arrow held it ends on the right picture', async () => {
  const page = await viewer();
  page.js('lightbox(0)');
  for (let i = 0; i < 6; i++) page.key('ArrowRight');
  await page.come('0');
  // Those in between that nobody waits for any more aren't fetched.
  assert.deepEqual(page.waiting(), ['6']);
  await page.come('6');
  assert.deepEqual(page.shown(), ['cg7.png', '6']);
  // Closed while one is on its way: nothing happens any more.
  page.key('ArrowRight');
  page.key('Escape');
  await page.come('7');
  assert.equal(page.all('.lightbox').length, 0);
  assert.equal(page.js('S.img.cursor'), 7);
});

test('a picture is saved from the game it was chosen in', async () => {
  const page = await viewer();
  // Another game's pictures open behind Windows' save box.
  page.dialog.save = async () => { page.js('S.img = { ...S.img, id: 2 }'); return 'x.png'; };
  await page.js('saveImage(S.img.list[0])');
  assert.equal(page.asks('save_image')[0].set, 1);
});

test('a name from an archive never becomes a path in the save box', async () => {
  const page = await viewer();
  let path;
  page.dialog.save = async (o) => { path = o.defaultPath; return null; };
  await page.js(String.raw`saveImage({ ...S.img.list[0], n: '\\\\example.invalid\\share\\a:b/c\u0001"d' })`);
  assert.equal(path, '__example.invalid_share_a_b_c__d.png');
  await page.js('saveImage({ ...S.img.list[0], n: "雨の日 (2)" })');
  assert.equal(path, '雨の日 (2).png');
});

test('pictures scrolled past are not asked for', async () => {
  const page = await viewer(3000);
  const canvas = page.$('canvas'), tiles = () => page.all('.kr-thumb').length, asked = () => page.asked.filter((u) => u.includes('/thumb/')).length;
  const first = asked();
  assert.equal(first, tiles()); // the first screen comes at once
  for (let i = 1; i <= 20; i++) { canvas.scrollTop = i * 3000; page.fire(canvas, 'scroll'); }
  await tick(150);
  assert.equal(asked() - first, tiles());
  // One that was there before comes at once.
  const all = asked();
  canvas.scrollTop = 0;
  page.fire(canvas, 'scroll');
  assert.equal(asked() - all, tiles());
});
