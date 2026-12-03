/** Landing rules: three rounds against the mask, and the sample duel. Prices start at 1000 at the cut. */

/** open, high, low, close */
export type Candle = [number, number, number, number]

/** 1.5 x ATR(14) of the candles before the cut: what 1R is worth */
export const risk = (bars: Candle[], cut: number) => (bars.slice(cut - 14, cut).reduce((s, b) => s + b[1] - b[2], 0) / 14) * 1.5

/** stop at 1R, target at 2R, from 1000. Same rule as a duel: when one candle touches both, the stop wins.
 * n = candles played until it closed; a trade still open at the end is closed at the last price. */
export function settle(after: Candle[], d: number, at: number): { n: number; r: number } {
  if (!d) return { n: 0, r: 0 }
  for (let i = 0; i < after.length; i++) {
    const [, hi, lo] = after[i]
    if (d > 0 ? lo <= 1000 - at : hi >= 1000 + at) return { n: i + 1, r: -1 }
    if (d > 0 ? hi >= 1000 + 2 * at : lo <= 1000 - 2 * at) return { n: i + 1, r: 2 }
  }
  return { n: after.length, r: ((after[after.length - 1][3] - 1000) * d) / at }
}

/** the mask's only rule: trade the way the last 20 candles went */
export const maskSide = (bars: Candle[], cut: number) => (bars[cut - 1][3] >= bars[cut - 21][3] ? 1 : -1)

/** R so far after n candles, for a trade that closes at `end` */
export const runningR = (after: Candle[], d: number, at: number, end: { n: number; r: number }, n: number) =>
  n >= end.n ? end.r : n ? ((after[n - 1][3] - 1000) * d) / at : 0

/** `count` slice indexes, each from a different pair */
export function pickRounds(symbols: string[], rnd: () => number, count = 3): number[] {
  const order = symbols.map((_, i) => i)
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  const seen = new Set<string>()
  const out: number[] = []
  for (const i of order) {
    if (seen.has(symbols[i])) continue
    seen.add(symbols[i])
    out.push(i)
    if (out.length === count) break
  }
  return out
}
