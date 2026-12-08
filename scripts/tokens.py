"""Compile design/project/tokens.json into ui/tokens.css and copy the component stylesheet.

Run after changing the design system:  python scripts/tokens.py

Every theme is checked first: text pairs must meet 4.5:1 and control borders 3:1 (WCAG AA),
the same promise the design README makes. A theme that misses one is reported and nothing
is written.
"""
import json, os, re, shutil, sys

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(here)
t = json.load(open(os.path.join(root, 'design', 'project', 'tokens.json'), encoding='utf-8'))
themes = [th['id'] for th in t['color']['themes']]
schemes = {th['id']: th.get('scheme', 'dark') for th in t['color']['themes']}


def val(v, theme):
    if isinstance(v, dict):
        v = v.get(theme, v.get(themes[0]))
    m = re.fullmatch(r'\{(.+)\}', str(v))
    return f'var(--{m.group(1)})' if m else v


# ------------------------------------------------------------------ contrast check

def lum(hex_):
    h = hex_.lstrip('#')[:6]
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


GROUNDS = ['kura', 'surface', 'surface-raised', 'surface-overlay']
CHECKS = (
    [(fg, bg, 4.5) for fg in ('ink', 'ink-muted', 'ink-faint', 'beni', 'ruri', 'kin', 'success', 'danger') for bg in GROUNDS]
    + [('line-strong', bg, 3.0) for bg in GROUNDS]
    + [('ink', s, 4.5) for s in ('beni-soft', 'ruri-soft', 'kin-soft', 'danger-soft')]
    + [('ink-muted', 'beni-soft', 4.5), ('beni', 'beni-soft', 4.5), ('ruri', 'ruri-soft', 4.5), ('kin', 'kin-soft', 4.5), ('danger', 'danger-soft', 4.5)]
    + [('on-beni', 'beni', 4.5), ('on-ruri', 'ruri', 4.5), ('on-kin', 'kin', 4.5)]
)

colors = {tok['name']: tok['value'] for tok in t['color']['tokens']}
problems = []
for th in themes:
    for fg, bg, need in CHECKS:
        a, b = val(colors[fg], th), val(colors[bg], th)
        r = ratio(a, b)
        if r < need:
            problems.append(f'{th}: {fg} {a} on {bg} {b} is {r:.2f}:1, needs {need}:1')
if problems:
    print('\n'.join(problems))
    sys.exit('Contrast check failed; ui/tokens.css was not written.')

# ------------------------------------------------------------------ write

out = [f"/* {t['name']} — generated from tokens.json */"]
for i, th in enumerate(themes):
    sel = f':root, [data-theme="{th}"]' if i == 0 else f'[data-theme="{th}"]'
    out.append(sel + ' {')
    out.append(f'  color-scheme: {schemes[th]};')
    for fam in ('color', 'shadow'):
        for tok in t.get(fam, {}).get('tokens', []):
            out.append(f"  --{tok['name']}: {val(tok['value'], th)};")
    out.append('}')
out.append(':root {')
for fam, body in t.items():
    if fam in ('color', 'shadow', 'type') or not isinstance(body, dict) or 'tokens' not in body:
        continue
    for tok in body['tokens']:
        out.append(f"  --{tok['name']}: {tok['value']};")
for key, stack in t['type']['families'].items():
    out.append(f'  --font-{key}: {stack};')
out.append('}')

open(os.path.join(root, 'ui', 'tokens.css'), 'w', encoding='utf-8', newline='\n').write('\n'.join(out) + '\n')
shutil.copyfile(os.path.join(root, 'design', 'project', 'components', 'bundle.css'), os.path.join(root, 'ui', 'bundle.css'))
print(f'wrote ui/tokens.css ({len(themes)} themes) and ui/bundle.css')
