// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

// What the window says, in the chosen language. The English text is the key; what isn't translated stays English.
// Kura's other half (src-tauri/src/words.rs) puts the texts of lang/ here before any script runs, and hands over new
// ones when another language is chosen. In a key, {n} is a place to fill, and what follows || is a hint for
// translators that nobody sees. A test finds every key by its call, so the text always stands right in it.
'use strict';

let WORDS = window.KURA_WORDS || {};

/** Which form a number takes: Russian has three, Chinese, Japanese and Korean one. */
const FORMS = {
  ru: (n) => (n % 10 === 1 && n % 100 !== 11 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 1 : 2),
  zh: () => 0, ja: () => 0, ko: () => 0,
};
/** For dates. */
const locale = () => ({ en: 'en-GB', zh: 'zh-CN' })[WORDS.lang || 'en'] || WORDS.lang;
/** A number as the language writes it. */
const fmt = (n, how) => Number(n).toLocaleString(locale() === 'en-GB' ? 'en-US' : locale(), how);

const fillIn = (text, values) => text.replace(/\{(\w+)\}/g, (all, k) => (values[k] == null ? all : typeof values[k] === 'number' ? fmt(values[k]) : values[k]));
const english = (key) => key.split('||')[0];

/** A text in the chosen language. `values` go where {name} stands. */
const tr = (key, values = {}) => fillIn(WORDS.table?.[key] ?? english(key), values);

/** The same for `n` things: the key is the English for many. */
function tn(key, n, values = {}) {
  const own = WORDS.table?.[key];
  const forms = [].concat(own ?? WORDS.en?.[key] ?? english(key));
  const form = ((own && FORMS[WORDS.lang]) || ((x) => (x === 1 ? 0 : 1)))(n);
  return fillIn(forms[Math.min(form, forms.length - 1)], { n, ...values });
}

/** Marks a text that is translated later, where it's shown. */
const word = (key) => key;

/** Between two sentences. */
const gap = () => (/^(zh|ja)$/.test(WORDS.lang) ? '' : ' ');
/** Whole sentences, one after the other. */
const sentences = (...all) => all.filter(Boolean).join(gap());

/** A shortcut as the keys are called on that language's keyboard: Strg+O. */
const keys = (s) => s.replace('Ctrl', tr('Ctrl||key')).replace('Enter', tr('Enter||key'));

/** The page's language, for its fonts (words.css) and for whoever has it read out. */
function setWords(words) {
  WORDS = words;
  document.documentElement.lang = WORDS.lang === 'zh' ? 'zh-Hans' : WORDS.lang || 'en';
}
