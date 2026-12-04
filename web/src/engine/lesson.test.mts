import type { Bar } from '../types.ts'
import { runDecision } from './duel.ts'
import { lessonOf, WHATIF_STOPS, WHATIF_TARGETS } from './lesson.ts'

let bad = 0
function eq(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) bad++
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}
const bar = (time: number, o: number, h: number, l: number, c: number): Bar => ({ time, open: o, high: h, low: l, close: c, volume: 1, spread: 0 })

// one day of flat M1 before the cut, rising 0.01 a minute over the last 4 hours
const T0 = 1_700_000_000 - (1_700_000_000 % 900)
const before: Bar[] = []
for (let i = 1440; i >= 0; i--) {
  const t = T0 - i * 60
  const p = i > 240 ? 100 : 100 + (240 - i) * 0.01
  before.push(bar(t, p, p + 0.05, p - 0.05, p))
}
const cut = before[before.length - 1] // close 102.4
// after the cut: up to +1R, back to -1R, then far up
const fut: Bar[] = []
const path = [102.6, 102.9, 102.5, 101.9, 101.5, 102, 103, 104, 105, 106]
path.forEach((p, i) => fut.push(bar(cut.time + 60 * (i + 1), p, p + 0.05, p - 0.05, p)))

const dec = { side: 'buy' as const, type: 'market' as const, price: null, sl: 101.9, tp: 103.4 }
const o = runDecision(cut, fut, dec)
const L = lessonOf(before, cut, fut, dec, o)!
eq('the buy is stopped at -1R', [o.reason, o.r], ['sl', -1])
eq('before: up trend, bought with it after +4.8R in 4 hours, near the top of the day', L.before, { trend: 1, withTrend: true, moveR: 4.8, rangePos: 98 })
eq('+1R came first, at the second candle', [L.first, L.firstAt], ['up', cut.time + 120])
eq('held from entry to the stop', L.held, o.exitTime! - o.entryTime!)
eq('what-if grid is stops x targets', [L.whatIf.length, L.whatIf[0].length], [WHATIF_STOPS.length, WHATIF_TARGETS.length])
eq('your own stop and target row matches the real result', L.whatIf[1][0], runDecision(cut, fut, { ...dec, tp: 102.9 }).r)
eq('a 2x stop survives the dip, the 2R target fills on a gap at +2.6R', L.whatIf[3][1], 2.6)
eq('a skip has no lesson', lessonOf(before, cut, fut, { side: 'skip' }, runDecision(cut, fut, { side: 'skip' })), null)

if (bad) process.exit(1)
