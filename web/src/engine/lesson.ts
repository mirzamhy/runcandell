/**
 * What one duel trade can teach: the chart before the decision, how the trade moved, and the same
 * decision replayed with other stops and targets. Pure: the server builds it with real M1 candles,
 * the tests load it directly.
 */
import type { Bar } from '../types.ts'
import { minStop, runDecision, type Decision, type Outcome } from './duel.ts'

/** stop distance as a multiple of yours, and target in R of that stop (null = no target) */
export const WHATIF_STOPS = [0.5, 1, 1.5, 2]
export const WHATIF_TARGETS: (number | null)[] = [1, 2, 3, null]

export interface Lesson {
  /** the chart the player saw: 20 M15 candles of trend, the last 4 hours in R of this trade, where the entry sat in the last 24 hours (0 low, 100 high) */
  before: { trend: 1 | -1; withTrend: boolean; moveR: number; rangePos: number | null }
  /** which came first after the entry: +1R or -1R ('both' = inside one M1 candle, null = neither) */
  first: 'up' | 'down' | 'both' | null
  firstAt: number | null
  /** best and worst moment of the open trade */
  bestAt: number | null
  worstAt: number | null
  held: number | null
  /** r[row][col] for WHATIF_STOPS x WHATIF_TARGETS, scored like a duel; null where the stop is below the duel minimum */
  whatIf: (number | null)[][]
}

const r2 = (x: number) => Math.round(x * 100) / 100 || 0

/** `m1` = M1 candles up to and including `cut`, `fut` = the run after it */
export function lessonOf(m1: Bar[], cut: Bar, fut: Bar[], d: Decision, o: Outcome): Lesson | null {
  if ((o.side !== 'buy' && o.side !== 'sell') || o.entry === null || o.sl === null || o.entryTime === undefined || o.entryTime === null) return null
  const dir = o.side === 'buy' ? 1 : -1
  const planned = o.price ?? o.entry
  const risk = Math.abs(planned - o.sl)
  if (!risk) return null

  // ---------- before the decision ----------
  const quarter = new Map<number, number>()
  for (const b of m1) if (b.time <= cut.time) quarter.set(Math.floor(b.time / 900), b.close)
  const closes = [...quarter.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c)
  const then = closes[Math.max(0, closes.length - 21)]
  const trend: 1 | -1 = cut.close >= then ? 1 : -1
  const ago = m1.filter((b) => b.time <= cut.time - 4 * 3600)
  const was = ago.length ? ago[ago.length - 1].close : m1[0]?.close ?? cut.close
  const day = m1.filter((b) => b.time > cut.time - 86400 && b.time <= cut.time)
  const hi = Math.max(...day.map((b) => b.high))
  const lo = Math.min(...day.map((b) => b.low))
  const before = {
    trend,
    withTrend: trend === dir,
    moveR: r2(((cut.close - was) * dir) / risk),
    rangePos: hi > lo ? Math.round(((Math.min(hi, Math.max(lo, planned)) - lo) / (hi - lo)) * 100) : null,
  }

  // ---------- the trade as it moved ----------
  // a buy closes at the Bid, a sell at the Ask, as in rPath
  const rAt = (p: number, b: Bar) => (((dir > 0 ? p : p + b.spread) - o.entry!) * dir) / risk
  let first: Lesson['first'] = null
  let firstAt: number | null = null
  let best = -Infinity
  let worst = Infinity
  let bestAt: number | null = null
  let worstAt: number | null = null
  const end = o.exitTime ?? Infinity
  for (const b of fut) {
    if (b.time < o.entryTime || b.time > end) continue
    const a = rAt(b.high, b)
    const z = rAt(b.low, b)
    const up = Math.max(a, z)
    const down = Math.min(a, z)
    if (!first && (up >= 1 || down <= -1)) {
      first = up >= 1 && down <= -1 ? 'both' : up >= 1 ? 'up' : 'down'
      firstAt = b.time
    }
    if (up > best) [best, bestAt] = [up, b.time]
    if (down < worst) [worst, worstAt] = [down, b.time]
  }

  // ---------- the same decision with other stops and targets ----------
  const floor = minStop(m1.slice(-300))
  const whatIf = WHATIF_STOPS.map((k) =>
    WHATIF_TARGETS.map((t) => {
      const dist = risk * k
      if (dist < floor - 1e-9) return null
      return runDecision(cut, fut, { ...d, sl: planned - dir * dist, tp: t === null ? null : planned + dir * dist * t }).r
    }),
  )

  return { before, first, firstAt, bestAt, worstAt, held: o.exitTime !== null ? o.exitTime - o.entryTime : null, whatIf }
}
