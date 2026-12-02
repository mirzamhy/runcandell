"""head.html + extra.css + pages.html + app.js + data4.json + hist5.json + ../render/*.webp -> ../mockup.html"""
import base64
import json
from pathlib import Path
S = Path(__file__).parent
t = lambda n: (S / n).read_text(encoding='utf-8')
img = {p.stem: 'data:image/webp;base64,' + base64.b64encode(p.read_bytes()).decode() for p in sorted((S.parent / 'render').glob('*.webp'))}
data = json.loads(t('data4.json')) | {'hist': json.loads(t('hist5.json'))}
js = t('app.js').replace('/*DATA*/{}', json.dumps(data, separators=(',', ':'))).replace('/*IMG*/{}', json.dumps(img))
out = t('head.html').replace('/*EXTRA*/', t('extra.css')) + t('pages.html') + '<script>\n' + js + '</script>\n</body>\n</html>\n'
(S.parent / 'mockup.html').write_text(out, encoding='utf-8', newline='\n')
print('built', len(out) // 1024, 'KB')
