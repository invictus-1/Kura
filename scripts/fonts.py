"""Splits a font into what the window always needs and the rest: python scripts/fonts.py <folder with the original .ttf files>
Latin text and the kanji in Kura's own window load at once; the big file only for other Japanese names."""
import pathlib
import re
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

UI = pathlib.Path(__file__).parent.parent / 'ui'
LATIN = set(range(0x20, 0x300)) | set(range(0x2000, 0x2070))
OWN = {ord(c) for f in ('themes.js', 'setup.js', 'setup.html', 'index.html') for c in re.sub(r'[\x00-\u2fff]', '', (UI / f).read_text('utf8'))}
FACES = [('Zen Kaku Gothic New', 400, 'ZenKakuGothicNew-Regular'), ('Zen Kaku Gothic New', 500, 'ZenKakuGothicNew-Medium'), ('Zen Kaku Gothic New', 700, 'ZenKakuGothicNew-Bold'), ('Shippori Mincho', 600, 'ShipporiMincho-SemiBold'), ('IBM Plex Mono', 400, 'IBMPlexMono-Regular')]


def cut(src, chars, out):
    o = subset.Options()
    o.flavor = 'woff2'
    o.layout_features = ['*']
    font = TTFont(src)
    s = subset.Subsetter(o)
    s.populate(unicodes=chars)
    s.subset(font)
    subset.save_font(font, out, o)


css = []
for family, weight, name in FACES:
    src = pathlib.Path(sys.argv[1]) / f'{name}.ttf'
    have = set(TTFont(src).getBestCmap())
    face = f'@font-face {{ font-family: "{family}"; font-weight: {weight}; font-display: swap; src: url("fonts/%s.woff2") format("woff2");%s }}'
    small = (LATIN | (OWN if 'IBM' not in family else set())) & have
    if have - LATIN and 'IBM' not in family:
        cut(src, have, UI / 'fonts' / f'{name}-ja.woff2')
        css.append(face % (f'{name}-ja', ''))
    cut(src, small, UI / 'fonts' / f'{name}.woff2')
    own = ', '.join(f'U+{c:X}' for c in sorted(OWN & have))
    css.append(face % (name, f' unicode-range: U+0-2FF, U+2000-206F, {own};' if 'IBM' not in family else ''))
(UI / 'fonts.css').write_text('/* Made by scripts/fonts.py */\n' + '\n'.join(css) + '\n', 'utf8', newline='\n')
