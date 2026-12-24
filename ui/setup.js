// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md
'use strict';

(async () => {
  setWords(WORDS);
  document.title = tr('Kura Setup');
  const T = window.__TAURI__, call = T.core.invoke, win = T.window.getCurrentWindow();
  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const info = await call('setup_info');
  const removing = info.mode === 'uninstall';
  const theme = THEMES.find((t) => t.id === info.theme) || THEMES[0];
  document.documentElement.dataset.theme = theme.id;
  $('scene').innerHTML = theme.svg();
  drift($('scene'), theme.air);

  // What stands on the shelf: kinds of games, as spines.
  const KINDS = ['冒険', '迷宮', '恋愛', '推理', '剣', '魔法', '旅', '怪談', '釣り', '料理', '忍者', '宇宙', '猫', '将棋', '電車', '対戦', '農園', '探検', '音', '夢'];
  const TONES = ['#b5443f', '#2f5d8c', '#c98a2e', '#3f7a5c', '#6c4a8f', '#2a7f86', '#a6486f', '#4a5568', '#8c5a34', '#33518f'];
  const spines = KINDS.map((k, i) => {
    const e = document.createElement('i');
    e.textContent = k;
    e.style.setProperty('--c', TONES[(i * 7) % TONES.length]);
    e.style.height = `${[92, 84, 96, 78, 88][(i * 3) % 5]}%`;
    e.classList.toggle('in', removing || info.existing);
    return e;
  });
  $('shelf').append(...spines);
  /** Puts the games on the shelf one after another, or takes them off again. */
  async function fill(on) {
    for (const s of on ? spines : [...spines].reverse()) { s.classList.toggle('in', on); if (!still) await wait(48); }
    if (!still) await wait(260);
  }

  function say(title, text, go) {
    $('title').textContent = title;
    $('text').textContent = text;
    $('go').hidden = !go;
    $('go').textContent = go || '';
  }
  let done = false, busy = false;

  $('close').setAttribute('aria-label', tr('Close'));
  $('no').textContent = tr('Cancel');

  $('bar-name').textContent = removing ? tr('Uninstall Kura') : `Kura ${info.version}`;
  $('option-text').textContent = removing ? tr('Also delete my covers, favorites and play counts') : tr('Put Kura on the desktop');
  $('tick').checked = !removing && info.desktop;
  $('no').hidden = !removing;
  $('where').textContent = removing ? tr('Your games stay where they are.') : info.dir;
  if (removing) say(tr('Remove Kura?'), tr('Your games aren’t touched. Your shelf is kept for next time, unless you tick the box.'), tr('Remove'));
  else if (info.existing) say(tr('Update Kura'), tr('Your shelf, covers and play counts stay as they are.'), tr('Update'));
  else say('Kura', tr('A shelf for all your games, with their covers, play counts and the pictures inside them.'), tr('Install'));

  async function go() {
    if (busy) return;
    if (done) return removing ? win.close() : call('setup_launch').catch((e) => say('Kura', String(e), tr('Try again')));
    busy = true;
    $('option').hidden = $('no').hidden = true;
    say(removing ? tr('Clearing the shelf') : tr('Filling the shelf'), removing ? tr('One moment.') : tr('This takes a second or two.'));
    try {
      if (!removing && info.existing) await fill(false);
      const [left] = await Promise.all([call('setup_run', { tick: $('tick').checked }), fill(!removing)]);
      done = true;
      if (removing) say(left ? tr('Kura is uninstalled') : tr('Kura is gone'), sentences(tr('Your games are still here.'), left), tr('Close'));
      else say(tr('Kura is ready'), info.existing ? tr('Everything is back on the shelf.') : tr('Open it and add the folder your games are in.'), tr('Open Kura'));
    } catch (e) {
      await fill(removing || info.existing);
      $('option').hidden = false;
      $('no').hidden = !removing;
      say(tr('That didn’t work'), String(e), tr('Try again'));
    }
    busy = false;
    $('go').focus({ focusVisible: false });
  }

  $('go').onclick = go;
  $('no').onclick = () => win.close();
  $('close').onclick = () => { if (!busy) win.close(); };
  addEventListener('contextmenu', (e) => e.preventDefault());

  await Promise.race([document.fonts.ready, new Promise((go) => setTimeout(go, 300))]);
  if (!still && !removing) {
    document.documentElement.classList.add('opening');
    setTimeout(() => document.documentElement.classList.remove('opening'), 1250);
  }
  await win.show();
})();
