// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

// The themes: their names, the scene at the top of a page, and what drifts through it.
// Colors are in tokens.css, shelves and materials in themes.css.
'use strict';

(() => {
  /** The same scene every time. */
  const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const times = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
  const f1 = (n) => n.toFixed(1);
  const grad = (id, a, b, more = '') => `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>${more}`;
  const halo = (id, c, o = 0.5) => `<radialGradient id="${id}"><stop stop-color="${c}" stop-opacity="${o}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
  const stars = (r, n, c = '#fff', h = 200) => `<g fill="${c}">${times(n, () => `<circle cx="${(r() * 1200).toFixed()}" cy="${(r() * h).toFixed()}" r="${f1(0.5 + r() * 1.1)}" opacity="${f1(0.2 + r() * 0.6)}"/>`)}</g>`;

  /** Pixel pictures: every letter is one square, looked up in the colors. */
  const pixels = (rows, x, y, s, colors) => {
    let out = '';
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length;) {
        const c = row[i];
        let k = i;
        while (row[k] === c) k++;
        if (colors[c]) out += `<path fill="${colors[c]}" d="M${x + i * s},${y + j * s}h${(k - i) * s}v${s}h${(i - k) * s}z"/>`;
        i = k;
      }
    });
    return out;
  };

  /** A storehouse, 220 wide, standing on 0,0. c: wall, shade, roof, tile, lattice, door, iron, light */
  const storehouse = (c) => `
<path d="M-100,-124H100V0H-100Z" fill="${c.wall}"/><path d="M34,-124H100V0H34Z" fill="${c.shade}" opacity=".35"/>
<path d="M-100,-42H100V0H-100Z" fill="${c.lattice}"/><svg x="-100" y="-42" width="200" height="42" viewBox="-100 -42 200 42"><g stroke="${c.wall}" stroke-width="3.4" fill="none">${times(13, (i) => `<path d="M${-114 + i * 18},-42l42,42M${-72 + i * 18},-42l-42,42"/>`)}</g></svg>
<path d="M-104,-45H104V-40H-104ZM-104,-3H104V2H-104Z" fill="${c.iron}"/>
<path d="M-124,-122L0,-196L124,-122L116,-112L0,-180L-116,-112Z" fill="${c.roof}"/><path d="M-102,-122L0,-182L102,-122Z" fill="${c.wall}"/><path d="M0,-182L102,-122H20Z" fill="${c.shade}" opacity=".3"/>
<g fill="${c.tile}">${times(8, (i) => `<circle cx="${-116 + i * 15.4}" cy="${-114 - i * 9.1}" r="4.6"/><circle cx="${116 - i * 15.4}" cy="${-114 - i * 9.1}" r="4.6"/>`)}</g><path d="M-15,-196q15,-13 30,0l-4,12h-22z" fill="${c.roof}"/><circle cy="-193" r="4" fill="${c.tile}"/>
<rect x="-17" y="-158" width="34" height="28" rx="2" fill="${c.iron}"/><rect x="-13" y="-154" width="26" height="20" fill="${c.light}"/><path d="M-4.500,-154v20M4.500,-154v20" stroke="${c.iron}" stroke-width="2.500"/>
<path d="M-33,-92H33V0H-33Z" fill="${c.iron}"/><path d="M-27,-86H27V0H-27Z" fill="${c.light}"/><path d="M-27,-86H-3V0H-27Z" fill="${c.door}"/><path d="M27,-86H15V0H27Z" fill="${c.door}"/>
<path d="M-58,-94L-34,-90V0H-58Z" fill="${c.wall}" stroke="${c.iron}" stroke-width="2"/><path d="M58,-94L34,-90V0H58Z" fill="${c.wall}" stroke="${c.iron}" stroke-width="2"/><path d="M-53,-86L-39,-84V-6H-53ZM53,-86L39,-84V-6H53Z" fill="none" stroke="${c.iron}" stroke-width="1.300" opacity=".6"/>
<circle cx="-8" cy="-44" r="2.600" fill="${c.latch}"/>`;

  const lantern = (x, y, s, c, mark) => `<g transform="translate(${x} ${y}) scale(${s})"><circle r="46" fill="url(#mt-glow)"/><path d="M0,-30v8" stroke="#1a0b12" stroke-width="2"/><ellipse rx="17" ry="21" fill="${c}"/><ellipse rx="10" ry="20" fill="#fff3c8" opacity=".5"/><path d="M-16,-8h32M-17,0h34M-16,8h32" stroke="#7a1e12" stroke-width=".8" opacity=".55"/><path d="M-9,-22h18v4h-18zM-9,18h18v4h-18z" fill="#1d0d12"/>${mark ? `<text y="6" text-anchor="middle" font-family="Zen Kaku Gothic New, sans-serif" font-weight="700" font-size="16" fill="#5a120b">${mark}</text>` : ''}</g>`;
  const firework = (r, x, y, R, c) => `<g transform="translate(${x} ${y})" stroke="${c}" stroke-linecap="round">${times(22, (i) => { const a = (i / 22) * 6.283, k = 0.86 + r() * 0.2; return `<path d="M${f1(Math.cos(a) * R * 0.32)},${f1(Math.sin(a) * R * 0.32)}L${f1(Math.cos(a) * R * k)},${f1(Math.sin(a) * R * k)}" stroke-width="1.800" stroke-dasharray="1 6"/><circle cx="${f1(Math.cos(a) * R * k)}" cy="${f1(Math.sin(a) * R * k)}" r="1.900" fill="${c}" stroke="none"/>`; })}</g>`;
  const pine = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0,0C-8,-40 14,-60 0,-104" stroke="${c}" stroke-width="9" fill="none"/><g fill="${c}"><ellipse cx="4" cy="-112" rx="46" ry="17"/><ellipse cx="-34" cy="-84" rx="36" ry="13"/><ellipse cx="38" cy="-72" rx="38" ry="13"/><ellipse cx="-10" cy="-128" rx="28" ry="13"/></g></g>`;

  const BLOSSOM = `<g id="sk-b">${times(5, (i) => `<path transform="rotate(${i * 72})" d="M0,0C5,-3 7,-9 3,-13L0,-11L-3,-13C-7,-9 -5,-3 0,0Z"/>`)}<circle r="2.100" fill="#c24a78"/></g>`;
  const MAPLE = '<path id="ws-l" d="M0,16L-1.500,6L-10,9L-7,3L-15,-1L-8,-4L-12,-12L-4,-8L0,-18L4,-8L12,-12L8,-4L15,-1L7,3L10,9L1.500,6L1.500,16Z"/>';
  const cloud = (x, y, s, c, shade) => `<g transform="translate(${x} ${y}) scale(${s})"><g fill="${shade}"><circle cx="-52" cy="-14" r="30"/><circle cx="-12" cy="-34" r="42"/><circle cx="40" cy="-22" r="35"/><circle cx="76" cy="-8" r="22"/><rect x="-92" y="-14" width="200" height="24" rx="12"/></g><g fill="${c}"><circle cx="-54" cy="-20" r="27"/><circle cx="-14" cy="-42" r="38"/><circle cx="36" cy="-30" r="31"/><circle cx="72" cy="-14" r="18"/><rect x="-88" y="-20" width="188" height="20" rx="10"/></g></g>`;

  const IMP = ['#...###...#', '##.#####.##', '.#########.', '.#..###..#.', '.#.#.#.#.#.', '.#########.', '..##.#.##..', '..#.....#..'];
  const GHOUL = ['...####...', '..######..', '.########.', '.#..##..#.', '.#..##..#.', '.########.', '.###..###.', '.#.#..#.#.'];
  const CASTLE = ['r....r......r....r', 'rr...rr.....rr...r', 'W....W..r...W....W', 'WWW.WWW.rr.WWW.WWW', 'WwW.WwW.W..WwW.WwW', 'WWWWWWWWWWWWWWWWWW', '.WWwWWWWWWWWWWwWW.', '.WWWWWWdddWWWWWWW.', '.WWWWWddddDWWWWWW.', '.WWwWWddddDWWwWWW.', '.WWWWWddddDWWWWWW.'];
  const HERO = ['..hhhh..', '.hhhhhh.', '.hffffh.', '..f..f..', '..ffff..', '.cccccc.', 'fccccccf', '.cccccc.', '..b..b..', '.bb..bb.'];
  const MAGE = ['...mm...', '..mmmm..', '.mmmmmm.', 'mmffffmm', '..f..f..', '.rrrrrr.', 'rrrrrrrr', '.rrrrrr.', '.rrrrrr.', '.rr..rr.'];
  const SLIME = ['..........', '...ssss...', '.sslsssss.', 'sslsssssss', 'ssosssosss', 'ssosssosss', 'ssssssssss', 'ssssssssss'];
  const CHEST = ['.gggggggggg.', 'gbbbbbbbbbbg', 'gbbbbbbbbbbg', 'gggggkkggggg', 'gbbbbkkbbbbg', 'gbbbbbbbbbbg', 'gbbbbbbbbbbg', 'gggggggggggg'];

  // Drawn in 1200 by 360. The right end is always seen; the left fades out behind the words.
  const SCENES = {
    night() {
      const r = dice(7);
      return `<defs>${halo('ng-h', '#f6e6ff', 0.32)}${halo('ng-l', '#ffb35c', 0.55)}${grad('ng-g', '#1d151d', '#130e13')}</defs>${stars(r, 60)}
<circle cx="770" cy="92" r="170" fill="url(#ng-h)"/><circle cx="770" cy="92" r="44" fill="#f3e8ee"/><g fill="#d9c8d4" opacity=".7"><circle cx="758" cy="80" r="9"/><circle cx="784" cy="104" r="7"/><circle cx="782" cy="76" r="4"/></g>
<g fill="#8e7a8d" opacity=".16"><rect x="640" y="104" width="190" height="8" rx="4"/><rect x="700" y="118" width="230" height="7" rx="3.500"/><rect x="330" y="66" width="170" height="6" rx="3"/></g>
<path d="M0,318C160,262 300,276 430,300S700,236 860,276S1100,250 1200,262V360H0Z" fill="#20171f"/>${pine(690, 322, 1.15, '#171017')}
<g transform="translate(850 320) scale(.74)" opacity=".6">${storehouse({ wall: '#8d7c8c', shade: '#3b2f3c', roof: '#2a2029', tile: '#4a3c49', lattice: '#2a2029', door: '#4c3029', iron: '#231a22', light: '#2b1e22', latch: '#b99345' })}</g>
<circle cx="1030" cy="286" r="150" fill="url(#ng-l)"/><g transform="translate(1030 330) scale(1.180)">${storehouse({ wall: '#e9dde6', shade: '#5b4860', roof: '#2d222c', tile: '#594858', lattice: '#3a2d39', door: '#6b4030', iron: '#2a1f29', light: '#ffbf66', latch: '#e8c268' })}</g>
<path d="M0,330C300,322 800,334 1200,326V360H0Z" fill="url(#ng-g)"/><path d="M988,331L1072,331L1110,360H950Z" fill="#ffb35c" opacity=".16"/>${pine(1168, 334, 0.9, '#120c12')}`;
    },
    matsuri() {
      const r = dice(19);
      const stall = (x, w, a, b, mark) => `<g transform="translate(${x} 0)"><rect x="6" y="236" width="${w - 12}" height="100" fill="#2a1018"/><rect x="10" y="240" width="${w - 20}" height="50" fill="#ffbe6a" opacity=".85"/><rect x="10" y="240" width="${w - 20}" height="50" fill="url(#mt-in)"/><g fill="#6b2416"><circle cx="${w * 0.3}" cy="268" r="10"/><path d="M${w * 0.3 - 13},290q13,-18 26,0z"/><circle cx="${w * 0.68}" cy="271" r="9"/><path d="M${w * 0.68 - 12},291q12,-17 24,0z"/></g><rect x="2" y="288" width="${w - 4}" height="50" fill="#4b1a1c"/><rect x="2" y="288" width="${w - 4}" height="7" fill="#8a3a2a"/><text x="${w / 2}" y="322" text-anchor="middle" font-family="Zen Kaku Gothic New, sans-serif" font-weight="700" font-size="20" letter-spacing="2" fill="#ffe1a8">${mark}</text>${times(Math.round(w / 18), (i) => `<path d="M${i * 18 - 4},206h18l${i * 18 + 5 > w / 2 ? 6 : -6},34q-9,9 -18,0z" fill="${i % 2 ? a : b}"/>`)}</g>`;
      return `<defs>${halo('mt-glow', '#ff9a4d', 0.5)}${halo('mt-sky', '#ff7a4a', 0.28)}${grad('mt-in', '#3a0f0a00', '#7a2a12')}</defs>${stars(r, 40, '#ffe9d6', 170)}<ellipse cx="960" cy="330" rx="520" ry="190" fill="url(#mt-sky)"/>
<g opacity=".9">${firework(r, 716, 96, 70, '#ffd36b')}${firework(r, 716, 96, 40, '#ff8d6b')}${firework(r, 1112, 72, 56, '#7fe0f2')}${firework(r, 920, 58, 38, '#ff9bd0')}${firework(r, 520, 70, 34, '#ffd36b')}</g>
<path d="M0,322C200,286 420,300 600,284S900,300 1200,280V360H0Z" fill="#1f0d1a"/><g fill="none" stroke="#8c2a22"><path d="M590,206C640,216 700,216 750,206" stroke-width="13"/><path d="M606,234H734" stroke-width="8"/><path d="M628,214V330M712,214V330" stroke-width="11"/></g><path d="M583,199C640,212 700,212 757,199L754,207C700,218 640,218 586,207Z" fill="#26121c"/>
${stall(796, 144, '#d8402f', '#fbeede', 'たこ焼')}${stall(948, 126, '#2c7f9c', '#f6ecdc', '金魚')}${stall(1082, 150, '#e0a12c', '#fbeede', 'りんご飴')}
<path d="M0,336H1200V360H0Z" fill="#170a13"/><g fill="none" stroke="#1a0b12" stroke-width="2"><path d="M380,104Q600,196 806,134T1210,96"/></g>${[[440, 152, 0.7], [520, 176, 0.75], [606, 190, 0.8], [770, 172, 0.95, '祭'], [862, 148, 0.95], [954, 148, 1, '祭'], [1048, 148, 1], [1142, 136, 1.05, '祭']].map(([x, y, s, m]) => lantern(x, y, s, m ? '#ffb24a' : '#ff6a45', m)).join('')}`;
    },
    showa() {
      const crow = (x, y, s) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0,0C6,-9 13,-9 18,-1C24,-9 31,-8 37,0C29,-4 23,-2 18,5C13,-2 7,-4 0,0Z" fill="#2a1512"/>`;
      const pole = (x, s) => `<g transform="translate(${x} 336) scale(${s})" stroke="#24120f" fill="#24120f"><path d="M0,0V-270" stroke-width="8"/><path d="M-44,-246H44M-34,-222H34" stroke-width="6"/><g stroke="none">${[-40, -16, 16, 40].map((k) => `<rect x="${k - 3}" y="-257" width="6" height="9"/>`).join('')}<rect x="8" y="-206" width="17" height="32" rx="3"/></g></g>`;
      return `<defs>${grad('sw-s', '#ffd98a', '#ff7a3c')}${halo('sw-h', '#ff9a4f', 0.6)}${grad('sw-w', '#ffe2a0', '#f0a24c')}</defs><circle cx="742" cy="236" r="260" fill="url(#sw-h)"/><circle cx="742" cy="236" r="78" fill="url(#sw-s)"/>
<g fill="#ffb27a" opacity=".28"><rect x="560" y="122" width="230" height="9" rx="4.500"/><rect x="640" y="140" width="290" height="7" rx="3.500"/><rect x="330" y="98" width="200" height="7" rx="3.500"/><rect x="820" y="92" width="210" height="6" rx="3"/></g>
<path d="M0,300C130,262 250,286 360,276S560,240 680,276S900,270 1200,256V360H0Z" fill="#4a241b"/><path d="M0,314h70v-22h44v22h60v-34l34,-16l34,16v34h80v-20h52v20h60v-30l30,-14l30,14v30h90v-18h60v18h560v46H0Z" fill="#341913"/>
${pole(560, 0.82)}${pole(846, 1.05)}<g fill="none" stroke="#24120f" stroke-width="1.600"><path d="M-10,90Q280,190 526,134T804,78T1210,60M-10,110Q280,206 590,134T888,78T1210,84M-10,128Q290,222 534,154T812,100T1210,108"/></g>${crow(612, 92, 0.9)}${crow(660, 72, 0.7)}${crow(694, 100, 0.6)}
<g transform="translate(896 0)"><path d="M8,170H300V338H8Z" fill="#5a3424"/><g stroke="#45261a" stroke-width="2">${times(12, (i) => `<path d="M8,${182 + i * 13}H300"/>`)}</g><path d="M-14,176L24,116H310V176Z" fill="#2e1a17"/><g stroke="#46302b" stroke-width="3">${times(16, (i) => `<path d="M${30 + i * 18},118L${-8 + i * 20},176"/>`)}</g>
<rect x="34" y="186" width="240" height="30" rx="2" fill="#f3dcae"/><text x="154" y="209" text-anchor="middle" font-family="Dela Gothic One, sans-serif" font-size="21" letter-spacing="8" fill="#8a2c1c">駄菓子屋</text>
<rect x="30" y="226" width="250" height="112" fill="url(#sw-w)"/><g fill="#8d4a27"><rect x="30" y="270" width="112" height="4"/><rect x="30" y="300" width="112" height="4"/></g>${times(6, (i) => `<rect x="${38 + i * 17}" y="252" width="12" height="18" rx="3" fill="${['#e2543c', '#3f9c8c', '#f6c646', '#d96a9a', '#5a8fd0', '#8abf4d'][i]}"/><circle cx="${45 + i * 17}" cy="293" r="6.500" fill="${['#f6c646', '#e2543c', '#8abf4d', '#5a8fd0', '#e2543c', '#d96a9a'][i]}"/>`)}
<path d="M152,226h128v42h-128z" fill="#1f5a56"/><g fill="#eeddb8"><circle cx="184" cy="246" r="9"/><circle cx="216" cy="246" r="9"/><circle cx="248" cy="246" r="9"/></g><path d="M184,268v-14M216,268v-14M248,268v-14" stroke="#163f3d" stroke-width="2"/>
<rect x="34" y="306" width="62" height="32" rx="3" fill="#b03a2a"/><rect x="34" y="306" width="62" height="6" fill="#e8674a"/><text x="65" y="331" text-anchor="middle" font-family="Zen Kaku Gothic New, sans-serif" font-weight="700" font-size="17" fill="#ffe9c9">氷</text></g><path d="M0,336H1200V360H0Z" fill="#1e0f0c"/>`;
    },
    meikyu() {
      const r = dice(31);
      const wall = times(10, (j) => times(17, (i) => { const x = i * 74 + (j % 2) * 37 - 40; return `<rect x="${x}" y="${j * 33}" width="71" height="30" rx="3" fill="${['#1b2127', '#1f262c', '#181d22', '#232b32'][(r() * 4) | 0]}"/>`; }));
      const torch = (x) => `<g transform="translate(${x} 168)"><circle r="170" fill="url(#mk-f)"/><path d="M-5,20h10l-3,56h-4z" fill="#5b3a20"/><path d="M-12,14h24l-5,14h-14z" fill="#7b828a"/><g class="flame"><path d="M0,-44C20,-18 17,2 8,14H-8C-18,2 -15,-12 -6,-20C-6,-28 -4,-36 0,-44Z" fill="#ff8a2c"/><path d="M1,-20C11,-6 9,6 4,14H-5C-11,4 -7,-8 1,-20Z" fill="#ffe08a"/></g></g>`;
      return `<defs>${halo('mk-f', '#ff9a3c', 0.46)}${halo('mk-c', '#63e0f5', 0.5)}${grad('mk-d', '#030405', '#0d1216')}</defs><g opacity=".85">${wall}</g>
<path d="M812,336V196a88,88 0 0 1 176,0V336Z" fill="#2e373f"/><path d="M830,336V198a70,70 0 0 1 140,0V336Z" fill="url(#mk-d)"/><g fill="#39444d" stroke="#171c20" stroke-width="2">${times(9, (i) => { const a = Math.PI * (i / 8); return `<path transform="translate(${f1(900 - Math.cos(a) * 80)} ${f1(196 - Math.sin(a) * 80)}) rotate(${f1((a * 180) / Math.PI - 90)})" d="M-14,-12H14L10,12H-10Z"/>`; })}</g>
<g fill="#232b31">${times(5, (i) => `<rect x="${846 + i * 9}" y="${324 - i * 13}" width="${108 - i * 18}" height="6" opacity="${f1(1 - i * 0.17)}"/>`)}</g><g fill="#ffd75e"><circle cx="884" cy="226" r="3"/><circle cx="902" cy="226" r="3"/></g>
${torch(766)}${torch(1034)}<circle cx="1140" cy="296" r="70" fill="url(#mk-c)"/><path d="M1126,336L1118,288L1134,250L1148,286L1144,336ZM1146,336L1158,296L1172,318L1168,336Z" fill="#4fc6dc"/><path d="M1134,250L1148,286L1144,336L1134,300Z" fill="#b4f3fc"/>
<path d="M0,334H1200V360H0Z" fill="#0c0f12"/><g fill="#242c33">${times(17, (i) => `<rect x="${i * 74 - 10}" y="336" width="70" height="30" rx="3"/>`)}</g>${pixels(CHEST, 1060, 304, 4, { g: '#e7bf52', b: '#8a4b25', k: '#fff0b4' })}${pixels(SLIME, 690, 308, 3.5, { s: '#58c98b', l: '#b5f2d0', o: '#0d1f17' })}`;
    },
    arcade() {
      const r = dice(13), neon = ['#ff5fb0', '#45e2f2', '#ffe45c', '#8d6bff'];
      const cabinet = (x, c, art, ac) => `<g transform="translate(${x} 0)"><rect x="-70" y="60" width="140" height="300" fill="url(#ac-${neon.indexOf(c)})"/><path d="M-44,336V150l10,-34h68l10,34v186z" fill="#17122c" stroke="${c}" stroke-width="2"/><rect x="-32" y="122" width="64" height="20" fill="${c}"/><rect x="-32" y="122" width="64" height="20" fill="#fff" opacity=".25"/><rect x="-34" y="152" width="68" height="62" rx="5" fill="#04030a" stroke="#3b3267" stroke-width="3"/>${pixels(art, -art[0].length * 2, 164, 4, { '#': ac })}<g fill="${ac}" opacity=".85"><rect x="-26" y="203" width="10" height="3"/><rect x="16" y="203" width="10" height="3"/></g><path d="M-44,226h88l8,20h-104z" fill="#2a2250"/><path d="M-28,238v-13" stroke="#c9c2ee" stroke-width="3"/><circle cx="-28" cy="223" r="5" fill="#ff5f6d"/><circle cx="6" cy="236" r="4" fill="#ffe45c"/><circle cx="20" cy="234" r="4" fill="#45e2f2"/><circle cx="34" cy="237" r="4" fill="#ff5fb0"/><rect x="-16" y="266" width="32" height="26" rx="2" fill="#0c0919" stroke="#453b78"/><path d="M-6,272v12M6,272v12" stroke="${c}" stroke-width="2"/></g>`;
      return `<defs>${neon.map((c, i) => halo(`ac-${i}`, c, 0.42)).join('')}${grad('ac-f', '#2c1b66', '#0b0917')}</defs>
<rect y="300" width="1200" height="60" fill="url(#ac-f)" opacity=".7"/><g stroke="#7a4cff" stroke-width="1.200" opacity=".55">${times(31, (i) => `<path d="M${600 + (i - 15) * 40},300L${600 + (i - 15) * 130},360"/>`)}${[300, 306, 315, 328, 345].map((y) => `<path d="M0,${y}H1200"/>`).join('')}</g>
<g font-family="DotGothic16, monospace" font-size="64" fill="none"><text x="656" y="78" stroke="#ff5fb0" stroke-width="14" stroke-linejoin="round" opacity=".12">遊技場</text><text x="656" y="78" stroke="#ff5fb0" stroke-width="6" stroke-linejoin="round" opacity=".28">遊技場</text><text x="656" y="78" fill="#ff9ed0">遊技場</text></g><path d="M652,92H852" stroke="#45e2f2" stroke-width="3"/><path d="M652,92H852" stroke="#45e2f2" stroke-width="11" opacity=".2"/>
${pixels(IMP, 520, 60, 5, { '#': '#5b4aa8' })}${pixels(GHOUL, 430, 130, 4, { '#': '#3b3178' })}${pixels(GHOUL, 1060, 34, 4, { '#': '#4c8fa8' })}${pixels(IMP, 930, 46, 4, { '#': '#8a4a86' })}
<g transform="translate(365 111) scale(.67)">${cabinet(700, '#45e2f2', IMP, '#62f092')}${cabinet(820, '#ff5fb0', GHOUL, '#ffe45c')}${cabinet(940, '#ffe45c', IMP, '#ff5fb0')}${cabinet(1060, '#8d6bff', GHOUL, '#45e2f2')}${cabinet(1172, '#45e2f2', IMP, '#ff9166')}</g>`;
    },
    quest() {
      const r = dice(5), S = 6, hill = (y, a, f, c) => `<path fill="${c}" d="M0,360${times(201, (i) => { const h = Math.round((y + Math.sin(i / f) * a + Math.sin(i / (f * 0.41)) * a * 0.4) / S) * S; return `V${h}H${(i + 1) * S}`; })}V360Z"/>`;
      const puff = ['...wwww.....', '..wwwwwwww..', 'wwwwwwwwwwww', '.vvvvvvvvvv.'];
      const tree = ['..tt..', '.tttt.', 'tttttt', '.tttt.', 'tttttt', '..bb..'];
      return `<g fill="#cfe0ff">${times(46, () => `<rect x="${((r() * 200) | 0) * S}" y="${((r() * 26) | 0) * S}" width="3" height="3" opacity="${f1(0.25 + r() * 0.6)}"/>`)}</g><g shape-rendering="crispEdges">
${pixels(['..yyyy..', '.yyyyyy.', 'yyyyyzyy', 'yyzyyyyy', 'yyyyyyyy', 'yyyyzyyy', '.yyyyyy.', '..yyyy..'], 694, 40, 8, { y: '#ffe9a0', z: '#e6c368' })}${pixels(puff, 560, 108, 7, { w: '#4a63b8', v: '#33489a' })}${pixels(puff, 1090, 70, 7, { w: '#4a63b8', v: '#33489a' })}${pixels(puff, 400, 60, 5, { w: '#33489a', v: '#26387f' })}
${hill(246, 34, 13, '#1b2a70')}${pixels(CASTLE, 884, 96, 10, { W: '#c9d3f5', w: '#ffd95e', r: '#ff7f93', d: '#7a4a2c', D: '#5b3520' })}${hill(222, 16, 21, '#2a4aa0')}${hill(272, 12, 9, '#2f7a62')}${hill(312, 5, 17, '#3fa06d')}
${[[640, 238], [676, 248], [1110, 236], [1146, 244], [560, 252]].map(([x, y]) => pixels(tree, x, y, 6, { t: '#1f6350', b: '#5b3a28' })).join('')}<path d="M828,360V342H852V324H876V300H912V276H936V206H1000V276H976V300H948V324H924V342H906V360Z" fill="#d9b878"/>
${pixels(HERO, 716, 282, 5, { h: '#ffcf5e', f: '#ffd9b8', c: '#3f7be0', b: '#6b3f2a' })}${pixels(MAGE, 770, 282, 5, { m: '#8d5fe0', f: '#ffd9b8', r: '#f2f2ff' })}${pixels(SLIME, 1080, 306, 4.5, { s: '#b48cff', l: '#ecdfff', o: '#0a1840' })}</g>`;
    },
    ai() {
      const R = 46, r = dice(9);
      const rows = times(6, (j) => `<g>${times(16, (i) => `<use href="#ai-w" x="${i * R * 2 + (j % 2) * R - R}" y="${250 + j * R * 0.5 + (j > 2 ? (j - 2) * 4 : 0)}"/>`)}</g>`);
      return `<defs><g id="ai-w"><circle r="${R}" fill="#12306a" stroke="#081127" stroke-width="2"/>${[0.86, 0.66, 0.46, 0.26].map((k, i) => `<circle r="${f1(R * k)}" fill="${i % 2 ? '#1b4590' : '#dfeaff'}" fill-opacity="${i % 2 ? 1 : 0.82}"/><circle r="${f1(R * (k - 0.07))}" fill="${i % 2 ? '#12306a' : '#173c80'}"/>`).join('')}</g>${halo('ai-h', '#cfe0ff', 0.3)}</defs>${stars(r, 44, '#dbe8ff', 170)}
<circle cx="1034" cy="104" r="190" fill="url(#ai-h)"/><circle cx="1034" cy="104" r="62" fill="#eaf1ff"/><path d="M0,214C150,208 260,170 400,208S700,186 860,214S1080,196 1200,206V300H0Z" fill="#0f2451"/>
<path d="M700,212L800,128L838,158L852,148L940,212Z" fill="#1c3c7c"/><path d="M800,128L838,158L852,148L874,164L852,170L836,164L820,174L798,160L776,166L764,158Z" fill="#e6eeff"/>
<g fill="none" stroke="#cfe0ff" stroke-width="3" stroke-linecap="round" opacity=".85"><path d="M930,86c10,-10 18,-9 24,1c7,-10 16,-11 26,-2M972,60c8,-8 14,-7 19,1c6,-8 13,-8 21,-1M898,62c6,-6 11,-5 15,1c5,-6 10,-6 16,-1"/></g>
<g transform="translate(1100 222) scale(.8)"><path d="M0,0H110L92,20H16Z" fill="#081127"/><path d="M54,0V-74" stroke="#081127" stroke-width="4"/><path d="M50,-72H12C22,-50 22,-30 12,-8H50ZM58,-72H94C86,-50 86,-30 94,-8H58Z" fill="#dfeaff"/><path d="M14,-52H92M18,-30H88" stroke="#7d9ad0" stroke-width="2"/></g>${rows}`;
    },
    fuji() {
      const r = dice(17), tone = ['#b98cf0', '#9a6be0', '#d4b0ff', '#8458c8', '#e9d4ff'];
      const bunch = (x, y, len) => `<path d="M${x},${y - 14}V${y + len}" stroke="#4c3a6e" stroke-width="1.500"/>${times((len / 5) | 0, (i) => { const k = i / (len / 5), w = (1 - k) * 15 + 2; return times(3, () => `<ellipse cx="${f1(x + (r() - 0.5) * w * 2)}" cy="${f1(y + i * 5 + r() * 4)}" rx="${f1(5.4 - k * 2.4)}" ry="${f1(4 - k * 1.6)}" fill="${tone[(r() * (k > 0.6 ? 2 : 5)) | 0]}" opacity="${f1(0.7 + r() * 0.3)}"/>`); })}`;
      const xs = [[470, 70], [540, 96], [604, 120], [662, 88], [716, 150], [772, 190], [826, 130], [876, 214], [928, 168], [980, 236], [1032, 176], [1080, 226], [1128, 150], [1176, 204]];
      return `<defs>${halo('fj-h', '#d3b4ff', 0.34)}${grad('fj-w', '#3a2a66', '#1a1230')}</defs>${stars(r, 30, '#efe4ff', 180)}<circle cx="850" cy="236" r="230" fill="url(#fj-h)"/><circle cx="850" cy="226" r="40" fill="#efe2ff" opacity=".9"/>
<path d="M0,312C220,280 380,300 560,296S900,284 1200,300V360H0Z" fill="url(#fj-w)"/><g fill="#efe2ff" opacity=".5">${times(7, (i) => `<rect x="${850 - 34 + i * 3 + (i % 2) * 6}" y="${306 + i * 7}" width="${62 - i * 6}" height="2" rx="1"/>`)}</g>
<path d="M664,322C730,266 820,266 886,322L874,326C816,282 734,282 676,326Z" fill="#8c3350"/><g stroke="#8c3350" stroke-width="5">${times(9, (i) => `<path d="M${684 + i * 23},${f1(312 - Math.sin(((i + 0.6) / 9) * 3.1) * 34)}v-22"/>`)}</g><path d="M668,302C734,246 816,246 882,302" stroke="#b04a68" stroke-width="5" fill="none"/>
<path d="M420,42H1210M440,24H1210" stroke="#2c1f45" stroke-width="9"/><g stroke="#2c1f45" stroke-width="7">${times(15, (i) => `<path d="M${450 + i * 54},16V52"/>`)}</g><path d="M1150,360C1172,250 1130,160 1166,20" stroke="#24183a" stroke-width="20" fill="none"/><path d="M1166,60C1080,20 900,60 700,34S500,50 440,36" stroke="#33244f" stroke-width="7" fill="none"/>${xs.map(([x, l]) => bunch(x, 50, l)).join('')}<g fill="#4c7a5e">${times(30, (i) => `<ellipse cx="${f1(450 + r() * 750)}" cy="${f1(34 + r() * 24)}" rx="13" ry="5" transform="rotate(${f1(r() * 50 - 25)} ${450 + i * 25} 44)" opacity=".85"/>`)}</g>`;
    },
    matcha() {
      const r = dice(23);
      const field = (y, x, w, c, d) => `<g><path d="M${x - w},362C${x - w * 0.6},${y} ${x + w * 0.6},${y} ${x + w},362Z" fill="${c}"/><g fill="none" stroke="${d}" stroke-width="5" opacity=".75">${times(7, (i) => `<path d="M${f1(x - w * (0.92 - i * 0.1))},${362}C${f1(x - w * (0.58 - i * 0.07))},${y + 14 + i * 13} ${f1(x + w * (0.58 - i * 0.07))},${y + 14 + i * 13} ${f1(x + w * (0.92 - i * 0.1))},362"/>`)}</g></g>`;
      return `<defs>${halo('mc-h', '#dfffc0', 0.3)}${grad('mc-m', '#2d5741', '#16301f')}</defs>${stars(r, 46, '#eafff0', 160)}<circle cx="1082" cy="84" r="160" fill="url(#mc-h)"/><path d="M1096,46A42,42 0 1 0 1120,108A34,34 0 1 1 1096,46Z" fill="#f3ffdc"/>
<path d="M560,290L760,110Q790,90 820,110L1030,290Z" fill="url(#mc-m)"/><path d="M727,140L760,110Q790,90 820,110L856,141L838,152L820,140L802,158L784,142L764,156L748,142Z" fill="#dcefd9"/><g fill="#9fc4a8" opacity=".14"><rect x="610" y="206" width="280" height="12" rx="6"/><rect x="760" y="226" width="320" height="10" rx="5"/></g>
${field(230, 1010, 330, '#1e4a2e', '#2f6b41')}${field(250, 560, 360, '#1a4129', '#28603a')}${field(262, 840, 330, '#24573a', '#3c8152')}${field(276, 1160, 240, '#2b6541', '#479360')}
<g transform="translate(1042 268)"><path d="M-40,0L0,-30L40,0Z" fill="#2b2016"/><rect x="-30" y="0" width="60" height="30" fill="#4a3826"/><rect x="-20" y="6" width="18" height="24" fill="#ffd98a"/><rect x="6" y="8" width="18" height="12" fill="#ffd98a"/><path d="M6,14H24M15,8V20M-11,6V30" stroke="#4a3826" stroke-width="2"/></g>`;
    },
    sumi() {
      return `<defs><filter id="sm-r" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".012 .09" numOctaves="3" seed="4"/><feDisplacementMap in="SourceGraphic" scale="16"/></filter></defs>
<g fill="none" stroke-linecap="round" filter="url(#sm-r)"><path d="M1062,82A118,118 0 1 0 1098,196" stroke="#d6d6d6" stroke-width="25" opacity=".9"/><path d="M1052,70A132,132 0 1 0 1112,200" stroke="#8d8d8d" stroke-width="7" opacity=".6"/><path d="M1060,98A102,102 0 1 0 1084,190" stroke="#5f5f5f" stroke-width="5" opacity=".7"/></g>
<text x="990" y="204" text-anchor="middle" font-family="Shippori Mincho, serif" font-weight="600" font-size="112" fill="#f2f2f2">蔵</text><rect x="1108" y="252" width="38" height="38" rx="5" fill="#d8334a"/><path d="M1118,262h18M1118,271h18M1118,280h18M1127,262v18" stroke="#120507" stroke-width="2.600"/>
<g fill="none" stroke="#3d3d3d" stroke-linecap="round" filter="url(#sm-r)"><path d="M300,318C520,300 760,326 1200,306" stroke-width="8"/><path d="M460,334C680,324 900,338 1120,326" stroke-width="3"/></g>`;
    },
    shikkui() {
      const r = dice(41);
      return `<defs>${grad('sh-w', '#ffffff', '#f3ece6')}</defs><path d="M560,-10H1210V360H560Z" fill="url(#sh-w)"/><g transform="translate(560 0)"><path d="M-14,196H660V360H-14Z" fill="#4d4650"/><g stroke="#f7f1ec" stroke-width="11" fill="none">${times(15, (i) => `<path d="M${-190 + i * 66},196l164,164M${-26 + i * 66},196l-164,164"/>`)}</g><path d="M-20,188H660V202H-20Z" fill="#d8cdc6"/><path d="M-20,188H660V192H-20Z" fill="#f9f5f1"/>
<rect x="298" y="34" width="150" height="126" rx="3" fill="#cfc3bc"/><rect x="306" y="42" width="134" height="110" fill="#3a3138"/><rect x="318" y="54" width="110" height="86" fill="#f1c88c"/><g fill="#3a3138">${times(5, (i) => `<rect x="${334 + i * 18}" y="54" width="6" height="86"/>`)}</g><path d="M234,30L294,40V154L234,166ZM512,30L452,40V154L512,166Z" fill="#fbf7f3" stroke="#cfc3bc" stroke-width="3"/><path d="M244,44L284,51V143L244,152ZM502,44L462,51V143L502,152Z" fill="none" stroke="#ddd2ca" stroke-width="3"/><path d="M286,14H460L474,28H272Z" fill="#5a525c"/><g fill="#77707a">${times(10, (i) => `<circle cx="${282 + i * 20.4}" cy="28" r="6"/>`)}</g></g>
<g><path d="M1210,20C1130,40 1090,86 1030,92M1150,44C1130,80 1126,110 1096,130" stroke="#5f4a44" stroke-width="6" fill="none"/>${[[1034, 92, 1], [1096, 128, 0.9], [1082, 74, 1.1], [1136, 92, 0.8], [1164, 34, 1.1], [1184, 74, 0.75]].map(([x, y, s]) => `<g transform="translate(${x} ${y}) scale(${s}) rotate(${(r() * 90).toFixed()})"><path d="M-34,10q16,-22 34,-8q-12,18 -34,8M32,16q-20,-20 -32,-14q8,20 32,14" fill="#3e6b4c"/>${times(5, (i) => `<circle cx="${f1(Math.cos(i * 1.257) * 9)}" cy="${f1(Math.sin(i * 1.257) * 9)}" r="10" fill="${i % 2 ? '#cf3a58' : '#bb2b4a'}"/>`)}<circle r="6" fill="#f3c95c"/></g>`).join('')}</g>`;
    },
    sakura() {
      const r = dice(11), tone = ['#f7b3ca', '#fbd0de', '#ee93b4', '#ffe6ee'];
      const flowers = (n, x0, y0, x1, y1, s) => times(n, () => { const t = r(); return `<use href="#sk-b" transform="translate(${f1(x0 + (x1 - x0) * t + (r() - 0.5) * s)} ${f1(y0 + (y1 - y0) * t + (r() - 0.5) * s)}) rotate(${(r() * 72).toFixed()}) scale(${(0.8 + r() * 0.9).toFixed(2)})" fill="${tone[(r() * 4) | 0]}"/>`; });
      return `<defs>${BLOSSOM}${grad('sk-m', '#e9bccd', '#f9e6ec')}</defs><circle cx="780" cy="130" r="70" fill="#fff" opacity=".75"/><path d="M0,300C160,230 280,250 420,280S640,170 790,220S1040,190 1200,240V360H0Z" fill="url(#sk-m)"/><path d="M0,330C220,290 420,320 640,306S980,280 1200,310V360H0Z" fill="#f0c9d7"/>
<g transform="translate(700 306)" fill="#a8546f"><path d="M-58,-84Q0,-70 58,-84L60,-76Q0,-62 -60,-76Z"/><rect x="-46" y="-60" width="92" height="7"/><rect x="-36" y="-74" width="9" height="80"/><rect x="27" y="-74" width="9" height="80"/></g>
<g fill="none" stroke="#6b4450" stroke-linecap="round"><path stroke-width="26" d="M1180,370C1150,290 1200,210 1150,130"/><path stroke-width="15" d="M1154,150C1100,90 1010,110 930,62"/><path stroke-width="9" d="M1060,98C1010,130 960,128 890,158M1156,170C1190,110 1170,60 1200,10"/><path stroke-width="6" d="M930,62C880,40 840,60 790,42M980,82C960,50 970,30 950,8"/></g>
${flowers(70, 1200, 60, 1080, 80, 130)}${flowers(60, 1070, 92, 900, 56, 72)}${flowers(34, 1040, 112, 880, 160, 46)}${flowers(34, 930, 56, 780, 40, 44)}${flowers(22, 970, 60, 950, 0, 46)}`;
    },
    washi() {
      const r = dice(29), tone = ['#c8412c', '#df6a2c', '#e8a13a', '#a82f2c', '#d9542f'];
      const leaves = (n, x0, y0, x1, y1, s) => times(n, () => { const t = r(); return `<use href="#ws-l" transform="translate(${f1(x0 + (x1 - x0) * t + (r() - 0.5) * s)} ${f1(y0 + (y1 - y0) * t + (r() - 0.5) * s)}) rotate(${(r() * 360).toFixed()}) scale(${(0.8 + r() * 0.8).toFixed(2)})" fill="${tone[(r() * 5) | 0]}"/>`; });
      return `<defs>${MAPLE}${grad('ws-s', '#f7dfae', '#f0b873')}<clipPath id="ws-c"><circle cx="850" cy="184" r="132"/></clipPath></defs>
<path d="M560,-10H1210V350H560Z" fill="#f7f0e0"/><g transform="translate(56 0)"><circle cx="850" cy="184" r="146" fill="#7c5a3a"/><circle cx="850" cy="184" r="132" fill="url(#ws-s)"/><g clip-path="url(#ws-c)"><circle cx="800" cy="130" r="34" fill="#fff3d6"/><path d="M700,262C760,200 800,220 850,206S950,170 1000,220V330H700Z" fill="#c98a4c"/><path d="M700,286C780,246 860,276 1000,250V330H700Z" fill="#a8643a"/>${times(22, () => `<circle cx="${f1(720 + r() * 270)}" cy="${f1(258 + r() * 26)}" r="${f1(8 + r() * 10)}" fill="${tone[(r() * 5) | 0]}"/>`)}</g>
<g stroke="#7c5a3a" stroke-width="4">${[-66, 0, 66].map((d) => { const h = Math.sqrt(132 * 132 - d * d); return `<path d="M${850 + d},${f1(184 - h)}V${f1(184 + h)}M${f1(850 - h)},${184 + d}H${f1(850 + h)}"/>`; }).join('')}</g></g><path d="M0,346H1210V360H0Z" fill="#b98f5f"/>
<g fill="none" stroke="#5b3d2a" stroke-linecap="round"><path stroke-width="12" d="M1210,110C1140,96 1110,40 1040,44"/><path stroke-width="6" d="M1130,82C1100,120 1070,120 1040,146M1040,44C1000,44 980,24 940,26"/></g>${leaves(40, 1200, 100, 1040, 40, 90)}${leaves(18, 1120, 96, 1030, 150, 50)}${leaves(14, 1040, 40, 930, 24, 44)}${leaves(9, 620, 350, 1180, 344, 12)}`;
    },
    sora() {
      const bell = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0,${-y / s}V-26" stroke="#5c7391" stroke-width="1.500"/><path d="M-27,14A30,30 0 1 1 27,14Z" fill="#fff" opacity=".72"/><path d="M-27,14A30,30 0 1 1 27,14Z" fill="none" stroke="#7d9cc0" stroke-width="2"/><g fill="${c}"><circle cx="-10" cy="-3" r="5"/><circle cx="3" cy="-11" r="5"/><circle cx="12" cy="1" r="5"/><path d="M-20,9q20,-8 40,0v3h-40z" opacity=".5"/></g><g class="sway"><path d="M0,10V42" stroke="#5c7391" stroke-width="1.500"/><rect x="-9" y="42" width="18" height="58" rx="2" fill="#fff"/><path d="M-9,42h18v12h-18z" fill="${c}"/><path d="M0,62v28" stroke="${c}" stroke-width="2"/></g></g>`;
      return `<defs>${grad('so-m', '#5f93d6', '#a9cbef')}${grad('so-s', '#4f95e0', '#cfe5fb')}</defs><rect width="1200" height="360" fill="url(#so-s)" opacity=".85"/>${cloud(720, 238, 1.5, '#ffffff', '#d5e5f7')}${cloud(1020, 262, 1.9, '#ffffff', '#d5e5f7')}${cloud(470, 250, 1, '#fdfeff', '#dceafa')}${cloud(1150, 96, 0.6, '#ffffff', '#dceafa')}
<path d="M0,310C200,284 360,306 520,292S860,312 1200,286V360H0Z" fill="#3f8fd2"/><g fill="#fff" opacity=".6"><rect x="640" y="312" width="90" height="3" rx="1.500"/><rect x="780" y="322" width="130" height="3" rx="1.500"/><rect x="980" y="310" width="80" height="3" rx="1.500"/></g><path d="M0,346C260,322 520,350 760,338S1060,326 1200,338V360H0Z" fill="#f2dfae"/>
<g transform="translate(-246 44)"><path d="M846,252l26,-64v64zM880,252v-74l40,74z" fill="#fff" stroke="#b9d2ee" stroke-width="1.500"/><path d="M836,258h96l-14,18h-66z" fill="#24507f"/><path d="M836,258h96l-4,6h-88z" fill="#d8433f"/></g>${bell(1010, 96, 1, '#d8433f')}${bell(1092, 124, 1.15, '#2f74c4')}${bell(1168, 88, 0.9, '#e39a1f')}
<g fill="#23405f"><path d="M640,96c14,-4 22,2 28,10c8,-8 18,-10 30,-6c-12,2 -20,8 -24,18l-6,10l-3,-11c-5,-10 -13,-17 -25,-21z"/><path transform="translate(60 -36) scale(.9)" d="M640,96c14,-4 22,2 28,10c8,-8 18,-10 30,-6c-12,2 -20,8 -24,18l-6,10l-3,-11c-5,-10 -13,-17 -25,-21z"/></g>`;
    },
    pocket() {
      const A = '#14270f', B = '#3f5a2c', C = '#7f9650', S = 8;
      const brick = ['BBBBBBB.', 'BCCCCCC.', 'BCCCCCC.', '........', 'BBB.BBBB', 'CCC.BCCC', 'CCC.BCCC', '........'];
      const block = ['AAAAAAAA', 'ACCCCCCA', 'ACCAACCA', 'ACAccACA', 'ACAccACA', 'ACCAACCA', 'ACCCCCCA', 'AAAAAAAA'];
      const puff = ['....AAAA......', '..AAccccAAA...', '.AccccccccAAA.', 'AcccccccccccAA', 'AcccccccccccccA', '.AAAAAAAAAAAAA'];
      const bush = ['....BB....BB....', '..BBCCBBBBCCBB..', '.BCCCCCCCCCCCCB.', 'BCCCCCCCCCCCCCCB'];
      const hop = ['A......A', 'AA....AA', 'AAAAAAAA', 'AcAccAcA', 'AccccccA', '.AccccA.', 'BBBBBBBB', '.AccccAB', '.AccccAB', '.AA..AA.'];
      const tower = ['A.A.A.A.A', 'AAAAAAAAA', '.ACCCCCA.', '.ACCACCA.', '.ACCACCA.', '.ACCCCCA.', '.ACCCCCA.', '.ACAAACA.', '.ACAAACA.'];
      const pal = { A, B, C, c: '#e3ebc4' };
      return `<g shape-rendering="crispEdges">${[[520, 52, 4], [816, 34, 5], [1080, 66, 5]].map(([x, y, s]) => pixels(puff, x, y, s, pal)).join('')}<path d="M0,304${times(150, (i) => `V${Math.round((262 + Math.sin(i / 8) * 26 + Math.sin(i / 3.1) * 8) / S) * S}H${(i + 1) * S}`)}V304Z" fill="${C}" opacity=".6"/>
${pixels(tower, 1066, 172, 14, pal)}${pixels(bush, 620, 272, 8, pal)}${pixels(bush, 900, 280, 6, pal)}${pixels(block, 802, 160, 5, pal)}${pixels(block, 842, 160, 5, pal)}${pixels(block, 882, 160, 5, pal)}${pixels(hop, 834, 92, 6, pal)}${pixels(SLIME, 950, 264, 5, { s: B, l: C, o: '#e3ebc4' })}
${[944, 980, 1016].map((x) => pixels(['.AAA.', 'AcccA', 'AcAcA', 'AcAcA', 'AcccA', '.AAA.'], x, 190, 5, pal)).join('')}<rect y="304" width="1200" height="56" fill="${A}"/>${times(21, (i) => pixels(brick, i * 64 - 20, 312, 8, pal))}</g>`;
    },
  };

  // What drifts by: how many, how fast (pixels a second) and how one is drawn at 0,0.
  const dot = (c, g) => { c.fillStyle = g.tone; c.beginPath(); c.arc(0, 0, g.r, 0, 7); c.fill(); };
  const glow = (c, g) => { const a = c.globalAlpha; c.fillStyle = g.tone; for (const [k, o] of [[6, 0.13], [3, 0.25], [1, 1]]) { c.globalAlpha = a * o; c.beginPath(); c.arc(0, 0, g.r * k, 0, 7); c.fill(); } };
  const square = (c, g) => { c.fillStyle = g.tone; const s = Math.round(g.r) * 2; c.fillRect(-s / 2, -s / 2, s, s); };
  const petal = (c, g) => { c.fillStyle = g.tone; c.scale(1, 0.45 + 0.5 * Math.abs(Math.sin(g.t * 1.1))); c.beginPath(); c.moveTo(0, g.r); c.quadraticCurveTo(g.r * 1.3, 0, g.r * 0.4, -g.r); c.lineTo(0, -g.r * 0.6); c.lineTo(-g.r * 0.4, -g.r); c.quadraticCurveTo(-g.r * 1.3, 0, 0, g.r); c.fill(); };
  const leafShape = new Path2D('M0,16L-1.5,6L-10,9L-7,3L-15,-1L-8,-4L-12,-12L-4,-8L0,-18L4,-8L12,-12L8,-4L15,-1L7,3L10,9L1.5,6L1.5,16Z');
  const leaf = (c, g) => { c.fillStyle = g.tone; c.scale(g.r / 10, (g.r / 10) * (0.4 + 0.6 * Math.abs(Math.sin(g.t)))); c.fill(leafShape); };
  const ring = (c, g) => { c.strokeStyle = g.tone; c.lineWidth = 1; c.beginPath(); c.arc(0, 0, g.r, 0, 7); c.stroke(); };
  const AIR = {
    night: { n: 34, vx: [2, 8], vy: [-7, -2], r: [0.6, 1.5], tones: ['#ffd9a0', '#f4ecf1', '#e8c268'], blink: 1, draw: dot },
    matsuri: { n: 34, vx: [-5, 9], vy: [-30, -12], r: [0.8, 1.8], sway: 8, blink: 1, tones: ['#ffcb5c', '#ff8a5c', '#ffe9b0'], draw: glow },
    showa: { n: 22, vx: [-9, -3], vy: [-3, 4], r: [0.7, 1.6], blink: 1, sway: 8, tones: ['#ffd98a', '#ffb070'], draw: dot },
    meikyu: { n: 30, vx: [-5, 7], vy: [-38, -16], r: [0.8, 1.7], sway: 9, blink: 1, tones: ['#ffb45c', '#ff8236', '#ffe08a'], draw: glow },
    arcade: { n: 34, vx: [0, 0], vy: [-26, -8], r: [1, 2.4], steady: 0.6, tones: ['#ff62ac', '#45e2f2', '#ffe45c', '#8d6bff'], draw: square },
    quest: { n: 26, vx: [-3, 3], vy: [-12, -4], r: [1, 2], blink: 1, tones: ['#ffffff', '#ffdd66', '#82d7ff'], draw: square },
    ai: { n: 26, vx: [6, 18], vy: [-14, -3], r: [1.2, 4], sway: 6, steady: 0.4, tones: ['#ffffff', '#cfe0ff', '#8fb8f0'], draw: ring },
    fuji: { n: 30, vx: [4, 15], vy: [12, 28], r: [2, 4], sway: 11, spin: 1, steady: 0.8, tones: ['#d4b0ff', '#b98cf0', '#efdcff'], draw: petal },
    matcha: { n: 24, vx: [-9, 9], vy: [-7, 4], r: [1, 1.9], blink: 1, sway: 16, tones: ['#eaff8a', '#d3f25c', '#f7ffc4'], draw: glow },
    sumi: null,
    shikkui: { n: 12, vx: [5, 14], vy: [12, 24], r: [3, 5], sway: 10, spin: 1, steady: 0.8, tones: ['#cf3a58', '#bb2b4a', '#e6788f'], draw: petal },
    sakura: { n: 40, vx: [8, 26], vy: [14, 32], r: [2.6, 5], sway: 12, spin: 1, steady: 0.9, tones: ['#f7b3ca', '#ee93b4', '#fbd0de'], draw: petal },
    washi: { n: 13, vx: [-20, -6], vy: [14, 30], r: [4, 7], sway: 16, spin: 1.2, steady: 0.9, tones: ['#c8412c', '#df6a2c', '#e8a13a'], draw: leaf },
    sora: { n: 16, vx: [8, 22], vy: [-9, -2], r: [2, 6], sway: 6, steady: 0.75, tones: ['#ffffff'], draw: ring },
    pocket: { n: 16, vx: [-14, -6], vy: [0, 0], r: [1, 2], steady: 0.6, tones: ['#3f5a2c', '#7f9650'], draw: square },
  };

  /** In the order the picker shows them. */
  window.THEMES = [
    ['night', word('Storehouse'), '蔵', word('White walls under the moon')],
    ['matsuri', word('Festival'), '祭', word('Lanterns, stalls and fireworks')],
    ['showa', word('Candy Shop'), '夕焼', word('Home before the sun is down')],
    ['meikyu', word('Dungeon||a theme'), '迷宮', word('Torchlight, a chest, a slime')],
    ['arcade', word('Arcade||a theme like a games arcade'), '遊技', word('Insert coin')],
    ['quest', word('Quest||a theme like an old role-playing game'), '冒険', word('The castle is that way')],
    ['ai', word('Indigo'), '藍', word('A boat on dyed waves')],
    ['fuji', word('Wisteria'), '藤', word('Flowers over a red bridge')],
    ['matcha', word('Tea Hills'), '茶', word('Fireflies over the fields')],
    ['sumi', word('Ink||a theme, black like Japanese ink'), '墨', word('Black, and one brush stroke')],
    ['shikkui', word('White Walls'), '漆喰', word('Plaster and camellias')],
    ['sakura', word('Blossom||a theme with cherry blossoms'), '桜', word('Spring by the shrine gate')],
    ['washi', word('Autumn'), '紅葉', word('Maple at a round window')],
    ['sora', word('Summer Sky'), '夏空', word('Wind chimes by the sea')],
    ['pocket', word('Pocket||a theme like an old handheld console'), '携帯', word('Four shades of green')],
  ].map(([id, name, kanji, note]) => ({ id, get name() { return tr(name); }, kanji, get note() { return tr(note); }, air: AIR[id], svg: () => `<svg viewBox="0 0 1200 360" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">${SCENES[id]()}</svg>` }));

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  /** Lets a theme's petals, sparks or leaves drift over an element while it is on screen. Returns a function that stops it. */
  window.drift = (host, air) => {
    if (!air || still.matches) return () => {};
    const cv = document.createElement('canvas'), c = cv.getContext('2d');
    cv.className = 'air';
    host.append(cv);
    let W = 0, H = 0, last = 0, raf = 0, timer = 0, seen = true;
    const pick = ([a, b]) => a + Math.random() * (b - a);
    const born = (g = {}) => Object.assign(g, { x: Math.random() * W, y: Math.random() * H, vx: pick(air.vx), vy: pick(air.vy), r: pick(air.r), t: Math.random() * 60, p: Math.random() * 6, a: Math.random() * 6, tone: air.tones[(Math.random() * air.tones.length) | 0] });
    const size = () => { const d = Math.min(devicePixelRatio, 1.5); W = host.clientWidth; H = host.clientHeight; cv.width = W * d; cv.height = H * d; c.setTransform(d, 0, 0, d, 0, 0); };
    size();
    // Flames and lanterns move on the same clock: left alone they repaint the whole scene at the display's full rate.
    const loops = host.getAnimations({ subtree: true });
    for (const a of loops) a.pause();
    const grains = Array.from({ length: air.n }, () => born());
    const frame = (now) => {
      raf = 0;
      if (!seen || document.hidden || !document.hasFocus()) return;
      // About 30 a second. Asking for every frame of a fast display would keep the processor busy for nothing.
      timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(frame); }, 26);
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      for (const a of loops) a.currentTime += dt * 1000;
      c.clearRect(0, 0, W, H);
      for (const g of grains) {
        g.t += dt; g.x += (g.vx + (air.sway ? Math.sin(g.t * 1.2 + g.p) * air.sway : 0)) * dt; g.y += g.vy * dt; g.a += (air.spin || 0) * dt;
        if (g.x < -20) g.x = W + 18; else if (g.x > W + 20) g.x = -18;
        if (g.y < -20) g.y = H + 18; else if (g.y > H + 20) g.y = -18;
        c.save(); c.translate(g.x, g.y); if (air.spin) c.rotate(g.a);
        c.globalAlpha = air.blink ? Math.max(0, Math.sin(g.t * 1.1 + g.p)) : air.steady || 0.6;
        air.draw(c, g); c.restore();
      }
    };
    const go = () => { if (!raf && !timer) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    const eye = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) go(); });
    const ruler = new ResizeObserver(size);
    eye.observe(host); ruler.observe(host);
    addEventListener('focus', go); document.addEventListener('visibilitychange', go);
    go();
    return () => { seen = false; cancelAnimationFrame(raf); clearTimeout(timer); eye.disconnect(); ruler.disconnect(); removeEventListener('focus', go); document.removeEventListener('visibilitychange', go); cv.remove(); };
  };
})();
