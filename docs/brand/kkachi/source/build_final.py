# Final Kkachi icon (user's pick 2026-10-25: direction C, plain body, teal tail tip).
import importlib.util, os, sys, json
spec = importlib.util.spec_from_file_location('k', os.path.join(os.path.dirname(__file__), 'kkachi_icons.py'))
k = importlib.util.module_from_spec(spec); spec.loader.exec_module(k)
OUT = sys.argv[1]
C = {'bg': '#BFE0EF', 'word': '#F0B429', 'tail_tip': '#1F7A70', 'dark_bg': '#1F3442'}
os.makedirs(os.path.join(OUT, 'layers'), exist_ok=True)
word, ink, whites = k.direction_c()
word = word.replace(k.P['accent'], C['word'])
tip = k.path(k.C_TAIL_TIP, C['tail_tip'])
layers = {'1-word': word, '2-body': ink, '3-tail-tip': tip, '4-white': whites}
for name, body in layers.items():
    open(os.path.join(OUT, 'layers', name + '.svg'), 'w').write(k.svg(body))
art = word + ink + tip + whites
open(os.path.join(OUT, 'master.svg'), 'w').write(k.svg(art, C['bg']))
s_, cx, cy = 1.12, 500, 600
g = f'<g transform="translate({k.fmt(512 - cx * s_)} {k.fmt(512 - cy * s_)}) scale({s_})">'
open(os.path.join(OUT, 'small.svg'), 'w').write(k.svg(g + art + '</g>', C['bg']))
open(os.path.join(OUT, 'glyph.svg'), 'w').write(k.glyph('c'))
json.dump(C, open(os.path.join(OUT, 'colours.json'), 'w'), indent=1)
print('ok')
