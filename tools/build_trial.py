"""Landing data -> web/src/home/trial.json: a pool of real M15 slices for the three rounds against the mask
(the page picks three of different pairs), and the sample duel on XAUUSD H1 for "Same slice, opposite orders".

Prices are normalised to 1000 at the cut. The pair and date are in the file too: the page shows them after the choice.
Run again after a data rebuild only if the market start years changed.
"""
import json
import random
from datetime import datetime, timezone
from pathlib import Path

import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / 'data' / 'build'
BEFORE, AFTER = 55, 44
PER_PAIR = 10  # enough that a visitor rarely sees the same round twice
YEARS = 6  # slices come from the last six years of M15
# sample duel: 48 hours before the cut, 24 after; seller stopped, buyer reaches +2R
DUO_CUT, DUO_BEFORE, DUO_AFTER = 1752148800, 48, 24
random.seed(20261202)


def load(sym):
    man = json.loads((BUILD / sym / 'manifest.json').read_text('utf8'))
    rows = []
    for c in man['timeframes']['M15'][-YEARS:]:
        t = pq.read_table(BUILD / sym / c['file']).to_pydict()
        rows += zip(t['time'], t['open'], t['high'], t['low'], t['close'])
    return man, rows


def slices_of(sym):
    man, rows = load(sym)
    out, used = [], []
    while len(out) < PER_PAIR:
        i = random.randrange(BEFORE, len(rows) - AFTER)
        # no two slices of one pair share a candle
        if any(abs(i - j) < BEFORE + AFTER for j in used):
            continue
        part = rows[i - BEFORE + 1:i + AFTER + 1]
        # one stretch of trading, no weekend inside, and not a dead market
        if part[-1][0] - part[0][0] != 900 * (len(part) - 1):
            continue
        z = rows[i][4]
        atr = sum(r[2] - r[3] for r in rows[i - 13:i + 1]) / 14
        k = 6 / atr  # every slice moves about the same on screen
        bars = [[round(1000 + (p - z) * k, 1) for p in r[1:5]] for r in part]
        used.append(i)
        out.append({'symbol': sym, 'time': rows[i][0], 'bars': bars})
    return out


since = {}
for s in json.loads((BUILD / 'symbols.json').read_text('utf8')):
    man = json.loads((BUILD / s['symbol'] / 'manifest.json').read_text('utf8'))
    since[s['symbol']] = datetime.fromtimestamp(min(c['from'] for c in man['timeframes']['M1']), timezone.utc).year


def duo():
    man = json.loads((BUILD / 'XAUUSD' / 'manifest.json').read_text('utf8'))
    rows = []
    for c in man['timeframes']['H1']:
        if c['to'] >= DUO_CUT - DUO_BEFORE * 3600 and c['from'] <= DUO_CUT + DUO_AFTER * 3600:
            t = pq.read_table(BUILD / 'XAUUSD' / c['file']).to_pydict()
            rows += zip(t['time'], t['open'], t['high'], t['low'], t['close'])
    i = next(j for j, r in enumerate(rows) if r[0] == DUO_CUT)
    part = rows[i - DUO_BEFORE:i + DUO_AFTER]
    z = rows[i - 1][4]
    k = 20 / (sum(r[2] - r[3] for r in rows[i - 14:i]) / 14 * 1.5)  # 1R = 20 points on screen
    day = datetime.fromtimestamp(DUO_CUT, timezone.utc)
    return {'cut': DUO_BEFORE, 'label': f'XAUUSD H1, {day.day} {day:%b %Y}', 'bars': [[round((p - z) * k + 1000, 2) for p in r[1:5]] for r in part]}


# US100 closes every day: no 99 M15 candles in a row without a gap, so it is left out
pairs = ('XAUUSD', 'EURUSD', 'USDJPY', 'BTCUSD')
out = {'since': since, 'cut': BEFORE, 'slices': [x for s in pairs for x in slices_of(s)], 'duo': duo()}
dst = ROOT / 'web' / 'src' / 'home' / 'trial.json'
dst.write_text(json.dumps(out, separators=(',', ':')) + '\n', 'utf8')
print(dst, dst.stat().st_size, since, len(out['slices']), 'slices', out['duo']['label'])
