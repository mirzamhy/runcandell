"""Landing concept mockup: page.html + extra.css + app.js on the app's own CSS and art -> ../../landing-mockup.html
Needs data/candles-h1.json (gitignored) for the sample duel. hero.webp comes from ../../render/candles (scene "hero")."""
import base64
import datetime as dt
import json
import re
from pathlib import Path

S = Path(__file__).parent
R = S.parents[3]
W = R / 'web'


def t(p):
    return p.read_text(encoding='utf-8')


def uri(m):
    p = S / 'hero.webp' if m[1] == 'hero' else W / f'public/art/{m[1]}.webp'
    return 'data:image/webp;base64,' + base64.b64encode(p.read_bytes()).decode()


src = t(W / 'index.html')


def cut(a, b):
    i = src.index(a)
    return src[i:src.index(b, i) + len(b)]


CUT, AT = 48, 3083  # C[AT] is the first candle that plays
C = json.loads(t(R / 'data/candles-h1.json'))[AT - CUT:AT + 24]
e = C[CUT - 1][4]
day = dt.datetime.fromtimestamp(C[CUT][0], dt.timezone.utc)
k = 20 / (sum(b[2] - b[3] for b in C[CUT - 14:CUT]) / 14 * 1.5)  # rebased to 1000 like a duel, 1R = 20 points
duo = {'cut': CUT, 'label': f'XAUUSD H1, {day.day} {day:%b %Y}', 'bars': [[round((v - e) * k + 1000, 2) for v in b[1:]] for b in C]}

css = ''.join(re.sub(r'@import[^;]+;', '', t(W / 'src' / p)) for p in ('shared/theme.css', 'shared/app.css', 'home/home.css')) + t(S / 'extra.css')
join = re.sub(r'<button type="button" class="eye".*?</button>', '', cut('<section class="join3"', '</section>'))
join = join.replace('<form id="login-form" class="stack">', '<form id="login-form" class="stack" hidden>').replace('<form id="register-form" class="stack" hidden>', '<form id="register-form" class="stack">')
logo = re.search(r'<svg xmlns.*?</svg>', src)[0].replace('%23', '#')
head = cut('<header class="lh">', '</header>').replace('href="#how">How a round works', 'href="#duo">How a duel is scored').replace('<span class="logo"></span>', f'<span class="logo">{logo}</span>')
page = t(S / 'page.html')
for a, b in (('HEADER', head), ('MARKETS', cut('<section class="mk5"', '</section>')), ('FEATURES', cut('<section class="sec" id="features"', '</section>')), ('JOIN', join)):
    page = page.replace(f'<!--{a}-->', b)
page = re.sub(r'src="/art/(\w+)\.webp"', r'src="IMG:\1"', page)
js = t(S / 'app.js').replace('/*TRIAL*/ null', t(W / 'src/home/trial.json').strip()).replace('/*DUO*/ null', json.dumps(duo))
top = src[:src.index('<body')].replace('<title>duelcandle</title>', '<title>duelcandle landing mockup</title>').replace('</head>', f'<style>{css}</style></head>')
out = re.sub(r'IMG:(\w+)', uri, f'{top}<body data-view="login">{page}<script>{js}</script></body></html>\n')
(S.parents[1] / 'landing-mockup.html').write_text(out, encoding='utf-8', newline='\n')
print('built', len(out) // 1024, 'KB', duo['label'])
