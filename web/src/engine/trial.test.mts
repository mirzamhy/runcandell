import { readFileSync } from 'node:fs'
import { maskSide, pickRounds, risk, runningR, settle, type Candle } from './trial.ts'

let bad = 0
function eq(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) bad++
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}
const c = (o: number, h: number, l: number, cl: number): Candle => [o, h, l, cl]

eq('buy reaches the target', settle([c(1000, 1005, 999, 1004), c(1004, 1021, 1003, 1020)], 1, 10), { n: 2, r: 2 })
eq('sell is stopped', settle([c(1000, 1011, 998, 1009)], -1, 10), { n: 1, r: -1 })
eq('stop and target in one candle: the stop wins', settle([c(1000, 1025, 985, 1000)], 1, 10), { n: 1, r: -1 })
eq('still open at the end: closed at the last price', settle([c(1000, 1004, 997, 1003)], -1, 10), { n: 1, r: -0.3 })
eq('skip scores nothing', settle([c(1000, 1100, 900, 1000)], 0, 10), { n: 0, r: 0 })
eq('risk is 1.5 ATR(14)', risk([...Array(14)].map(() => c(1000, 1004, 1000, 1002)).concat([c(0, 0, 0, 0)]), 14), 6)

const up = [...Array(30)].map((_, i) => c(1000 + i, 1001 + i, 999 + i, 1000 + i))
eq('the mask follows the last 20 candles', [maskSide(up, 25), maskSide([...up].reverse(), 25)], [1, -1])

const after = [c(1000, 1003, 999, 1002), c(1002, 1006, 1001, 1005), c(1005, 1021, 1004, 1020)]
const end = settle(after, 1, 10)
eq('running R before and after the close', [0, 1, 2, 3].map((n) => runningR(after, 1, 10, end, n)), [0, 0.2, 0.5, 2])

let x = 1
const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647
const syms = ['A', 'A', 'B', 'B', 'C', 'C', 'D']
for (let k = 0; k < 50; k++) {
  const p = pickRounds(syms, rnd)
  if (p.length !== 3 || new Set(p.map((i) => syms[i])).size !== 3) eq('three rounds from three pairs', p.map((i) => syms[i]), 'three different')
}
eq('three rounds from three pairs (50 draws)', true, true)

// the sample duel on the landing tells this exact story
const T = JSON.parse(readFileSync(new URL('../home/trial.json', import.meta.url), 'utf8'))
const G = T.duo as { cut: number; bars: Candle[] }
const at = risk(G.bars, G.cut)
const GA = G.bars.slice(G.cut)
const red = settle(GA, -1, at)
const blue = settle(GA, 1, at)
eq('sample duel: Red stopped first, then Blue reaches +2R', [red.r, blue.r, red.n < blue.n], [-1, 2, true])
eq('every pool slice has candles on both sides of the cut', (T.slices as { bars: Candle[] }[]).every((s) => s.bars.length > T.cut + 20 && T.cut > 21), true)

if (bad) process.exit(1)
