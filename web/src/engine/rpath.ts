/**
 * The open result of one trade, hour by hour, as OHLC in R. Used for the R candles on the dashboard
 * and the best / worst moment in a review. Pure: the server and the tests load it directly.
 */
import type { Bar } from '../types.ts'
import type { Outcome } from './duel.ts'

/** [open, high, low, close] in R x 100, one per hour in the trade */
export type RPath = [number, number, number, number][]

const c2 = (x: number) => Math.round(x * 100) || 0

/** `future` = M1 bars after the cut. Empty when the order never filled or the round was skipped. */
export function rPath(o: Outcome, future: Bar[]): RPath {
  if ((o.side !== 'buy' && o.side !== 'sell') || o.entry === null || o.sl === null) return []
  const entry = o.entry
  const risk = Math.abs((o.price ?? entry) - o.sl)
  if (!risk) return []
  const dir = o.side === 'buy' ? 1 : -1
  const from = o.entryTime ?? future[0]?.time ?? 0
  const to = o.exitTime ?? Infinity
  // a buy closes at the Bid, a sell at the Ask
  const r = (p: number, b: Bar) => ((dir > 0 ? p : p + b.spread) - entry) * dir / risk
  const pending = (o.type ?? 'market') !== 'market'

  const out: RPath = []
  let last = 0
  let start = -1
  for (const b of future) {
    if (b.time < from || b.time > to) continue
    if (start < 0) start = b.time
    let hi = Math.max(r(b.high, b), r(b.low, b))
    let lo = Math.min(r(b.high, b), r(b.low, b))
    let close = r(b.close, b)
    // the order of prices inside a candle is unknown: only count what certainly happened in the trade
    if (pending && b.time === from) hi = lo = close
    if (b.time === to) {
      close = o.r
      if (o.reason !== 'time') hi = lo = close
    }
    const h = Math.floor((b.time - start) / 3600)
    if (!out[h]) {
      // an hour without a single candle keeps the last value
      while (out.length < h) out.push([c2(last), c2(last), c2(last), c2(last)])
      out.push([c2(last), c2(last), c2(last), c2(last)])
    }
    const x = out[h]
    x[1] = Math.max(x[1], c2(hi), c2(close))
    x[2] = Math.min(x[2], c2(lo), c2(close))
    x[3] = c2(close)
    last = close
  }
  if (out.length) {
    const x = out[out.length - 1]
    x[3] = c2(o.r)
    x[1] = Math.max(x[1], x[3])
    x[2] = Math.min(x[2], x[3])
  }
  return out
}

/** furthest in profit and against it, in R */
export function rExtremes(p: RPath): { best: number; worst: number } {
  return { best: Math.max(0, ...p.map((x) => x[1])) / 100, worst: Math.min(0, ...p.map((x) => x[2])) / 100 }
}

/** Candles for the chart: `k` hours per candle, never across two rounds. `base` = total R before the round. */
export function groupPath(p: RPath, k: number, base: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = []
  for (let i = 0; i < p.length; i += k) {
    const s = p.slice(i, i + k)
    out.push([base + s[0][0] / 100, base + Math.max(...s.map((x) => x[1])) / 100, base + Math.min(...s.map((x) => x[2])) / 100, base + s[s.length - 1][3] / 100])
  }
  return out
}

/** Smallest grouping whose candles are still wide enough to read. */
export function pickGroup(lengths: number[], width: number, min = 5.4): number {
  return [1, 2, 4, 8].find((k) => width / (lengths.reduce((s, n) => s + Math.ceil(n / k), 0) + 2) >= min) ?? 24
}
