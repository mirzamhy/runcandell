import { runDecision } from './duel.ts'
import { groupPath, pickGroup, rExtremes, rPath } from './rpath.ts'

let bad = 0
function eq(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) bad++
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}
const bar = (i: number, open: number, high: number, low: number, close: number, spread = 0) => ({ time: i * 60, open, high, low, close, volume: 1, spread })
const cut = bar(0, 100, 100, 100, 100)

// up 1R in the first hour, stop in the second
const fut = [bar(1, 100, 101, 100, 101), bar(30, 101, 110, 101, 105), bar(61, 105, 106, 102, 103), bar(70, 103, 104, 89, 91)]
const sl = runDecision(cut, fut, { side: 'buy', sl: 90, tp: 130 })
eq('stop: hours, OHLC and the final R', [sl.r, rPath(sl, fut)], [-1, [[0, 100, 0, 50], [50, 60, -100, -100]]])
eq('best and worst moment', rExtremes(rPath(sl, fut)), { best: 1, worst: -1 })

const tp = runDecision(cut, fut, { side: 'buy', sl: 90, tp: 108 })
eq('target ends the path at its R', [tp.r, rPath(tp, fut)], [0.8, [[0, 80, 0, 80]]])

// a sell pays the spread: it starts from 0 and is measured at the Ask
const down = [bar(1, 100, 100, 95, 95, 1), bar(2, 95, 95, 92, 92, 1)]
const s = runDecision(cut, down, { side: 'sell', sl: 110, tp: null })
eq('sell closes at the Ask', [s.r, rPath(s, down)], [0.7, [[0, 70, -10, 70]]])

const lim = runDecision(cut, fut, { side: 'buy', type: 'limit', price: 50, sl: 40, tp: null })
eq('an order that never fills has no path', rPath(lim, fut), [])
eq('a skipped round has no path', rPath(runDecision(cut, fut, { side: 'skip' } as never), fut), [])

const gap = [bar(1, 100, 100, 100, 100), bar(200, 100, 105, 100, 105)]
eq('an hour without candles keeps the value', rPath(runDecision(cut, gap, { side: 'buy', sl: 90, tp: null }), gap).length, 4)

eq('grouping sits on the running total', groupPath([[0, 100, 0, 50], [50, 60, -100, -100], [-100, -90, -100, -95]], 2, 2), [[2, 3, 1, 1], [1, 1.1, 1, 1.05]])
eq('grouping picks the smallest that fits', [pickGroup([24, 24], 600), pickGroup([24, 24], 200), pickGroup(Array(150).fill(24), 300)], [1, 2, 24])

if (bad) {
  console.log(`${bad} FAILED`)
  process.exit(1)
}
console.log('ALL PASS')
