/** Numbers of the instrument strip. They come from the candles on the screen only, so a replay never shows its own future. */
import type { Bar } from '../types'

export interface StripStats {
  last: number
  /** change since the previous trading day's last visible close; null when that day is not loaded */
  change: number | null
  changePct: number | null
  high: number
  low: number
  spread: number
}

/** `dayOf` gives the trading day a candle belongs to (time.ts: the day starts 17:00 New York). */
export function stripStats(bars: Bar[], dayOf: (t: number) => number): StripStats | null {
  const b = bars[bars.length - 1]
  if (!b) return null
  const day = dayOf(b.time)
  let high = -Infinity
  let low = Infinity
  let i = bars.length - 1
  for (; i >= 0 && dayOf(bars[i].time) === day; i--) {
    if (bars[i].high > high) high = bars[i].high
    if (bars[i].low < low) low = bars[i].low
  }
  const prev = i >= 0 ? bars[i].close : null
  const change = prev === null ? null : b.close - prev
  return { last: b.close, change, changePct: change === null ? null : (change / prev!) * 100, high, low, spread: b.spread }
}
