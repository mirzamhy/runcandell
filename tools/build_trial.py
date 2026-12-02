"""Three real M15 slices for "Try one round" on the landing page -> web/src/home/trial.json.

Prices are normalised to 1000 at the cut. The pair and date are in the file too: the page shows them after the choice.
Run again after a data rebuild only if the market start years changed.
"""
import json
import random
from pathlib import Path

import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / 'data' / 'build'
BEFORE, AFTER = 55, 44
random.seed(20261202)


def load(sym):
    man = json.loads((BUILD / sym / 'manifest.json').read_text('utf8'))
    rows = []
    for c in man['timeframes']['M15'][-3:]:
        t = pq.read_table(BUILD / sym / c['file']).to_pydict()
        rows += zip(t['time'], t['open'], t['high'], t['low'], t['close'])
    return man, rows


def slice_of(sym):
    man, rows = load(sym)
    while True:
        i = random.randrange(BEFORE, len(rows) - AFTER)
        part = rows[i - BEFORE + 1:i + AFTER + 1]
        # one stretch of trading, no weekend inside, and not a dead market
        if part[-1][0] - part[0][0] != 900 * (len(part) - 1):
            continue
        z = rows[i][4]
        atr = sum(r[2] - r[3] for r in rows[i - 13:i + 1]) / 14
        k = 6 / atr  # every slice moves about the same on screen
        bars = [[round(1000 + (p - z) * k, 2) for p in r[1:5]] for r in part]
        return {'symbol': sym, 'time': rows[i][0], 'bars': bars}


since = {}
for s in json.loads((BUILD / 'symbols.json').read_text('utf8')):
    man = json.loads((BUILD / s['symbol'] / 'manifest.json').read_text('utf8'))
    from datetime import datetime, timezone
    since[s['symbol']] = datetime.fromtimestamp(min(c['from'] for c in man['timeframes']['M1']), timezone.utc).year
out = {'since': since, 'cut': BEFORE, 'slices': [slice_of(s) for s in ('XAUUSD', 'BTCUSD', 'EURUSD')]}
dst = ROOT / 'web' / 'src' / 'home' / 'trial.json'
dst.write_text(json.dumps(out, separators=(',', ':')) + '\n', 'utf8')
print(dst, dst.stat().st_size, since, [(s['symbol'], s['time']) for s in out['slices']])
