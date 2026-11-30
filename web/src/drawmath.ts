/**
 * Pure geometry and volume-analytics math for TradingView-style drawing tools:
 * Anchored VWAP, Fixed Range Volume Profile (POC + 70% Value Area), quadratic Bezier, and angle snapping.
 */

export interface BarLike {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface AvwapPoint {
  index: number
  vwap: number
  upper: number
  lower: number
}

export interface VolumeBin {
  lo: number
  hi: number
  mid: number
  upVol: number
  downVol: number
  total: number
  inVA: boolean
}

export interface VolumeProfile {
  minPrice: number
  maxPrice: number
  maxVol: number
  pocPrice: number
  pocIndex: number
  vah: number
  val: number
  bins: VolumeBin[]
}

export interface XY {
  x: number
  y: number
}

function firstBarAtOrAfter(bars: readonly BarLike[], t: number): number {
  let lo = 0
  let hi = bars.length - 1
  let ans = bars.length
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].time >= t) {
      ans = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }
  return ans
}

/** Cumulative Anchored VWAP + ±1σ standard-deviation bands starting from `startTime`. */
export function anchoredVwap(bars: readonly BarLike[], startTime: number): AvwapPoint[] {
  const start = firstBarAtOrAfter(bars, startTime)
  if (start >= bars.length) return []
  const out: AvwapPoint[] = []
  let pv = 0
  let pv2 = 0
  let volSum = 0
  for (let i = start; i < bars.length; i++) {
    const b = bars[i]
    const tp = (b.high + b.low + b.close) / 3
    const vol = b.volume > 0 ? b.volume : 1
    pv += tp * vol
    pv2 += tp * tp * vol
    volSum += vol
    const vwap = pv / volSum
    const std = Math.sqrt(Math.max(0, pv2 / volSum - vwap * vwap))
    out.push({ index: i, vwap, upper: vwap + std, lower: vwap - std })
  }
  return out
}

/** Fixed Range Volume Profile across `[t0, t1]` with Point of Control (POC) and 70% Value Area. */
export function fixedRangeVolumeProfile(
  bars: readonly BarLike[],
  t0: number,
  t1: number,
  binCount = 32,
): VolumeProfile | null {
  const loT = Math.min(t0, t1)
  const hiT = Math.max(t0, t1)
  const start = firstBarAtOrAfter(bars, loT)
  let end = start - 1
  for (let i = start; i < bars.length && bars[i].time <= hiT; i++) end = i
  if (end < start) return null

  let minPrice = Infinity
  let maxPrice = -Infinity
  for (let i = start; i <= end; i++) {
    if (bars[i].low < minPrice) minPrice = bars[i].low
    if (bars[i].high > maxPrice) maxPrice = bars[i].high
  }
  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) return null
  if (maxPrice <= minPrice) {
    minPrice -= 1e-4
    maxPrice += 1e-4
  }

  const count = Math.max(8, Math.min(80, Math.round(binCount)))
  const step = (maxPrice - minPrice) / count
  const bins: VolumeBin[] = Array.from({ length: count }, (_, idx) => {
    const lo = minPrice + idx * step
    const hi = idx === count - 1 ? maxPrice : lo + step
    return { lo, hi, mid: (lo + hi) / 2, upVol: 0, downVol: 0, total: 0, inVA: false }
  })

  const clampBin = (p: number) => Math.max(0, Math.min(count - 1, Math.floor((p - minPrice) / step)))
  let totalVol = 0

  for (let i = start; i <= end; i++) {
    const b = bars[i]
    const vol = b.volume > 0 ? b.volume : 1
    const isUp = b.close >= b.open
    totalVol += vol
    if (b.high <= b.low) {
      const bin = bins[clampBin(b.close)]
      if (isUp) bin.upVol += vol
      else bin.downVol += vol
      bin.total += vol
      continue
    }
    const bLo = clampBin(b.low)
    const bHi = clampBin(b.high)
    const span = b.high - b.low
    for (let k = bLo; k <= bHi; k++) {
      const bin = bins[k]
      const overlap = Math.max(0, Math.min(b.high, bin.hi) - Math.max(b.low, bin.lo))
      const frac = overlap > 0 ? overlap / span : 1 / (bHi - bLo + 1)
      const part = vol * frac
      if (isUp) bin.upVol += part
      else bin.downVol += part
      bin.total += part
    }
  }

  let pocIndex = 0
  let maxVol = 0
  for (let i = 0; i < count; i++) {
    if (bins[i].total > maxVol) {
      maxVol = bins[i].total
      pocIndex = i
    }
  }

  let loIdx = pocIndex
  let hiIdx = pocIndex
  bins[pocIndex].inVA = true
  let vaVol = bins[pocIndex].total
  const targetVa = 0.7 * totalVol
  while (vaVol < targetVa && (loIdx > 0 || hiIdx < count - 1)) {
    const prevVol = loIdx > 0 ? bins[loIdx - 1].total : -1
    const nextVol = hiIdx < count - 1 ? bins[hiIdx + 1].total : -1
    if (nextVol >= prevVol) {
      hiIdx++
      bins[hiIdx].inVA = true
      vaVol += bins[hiIdx].total
    } else {
      loIdx--
      bins[loIdx].inVA = true
      vaVol += bins[loIdx].total
    }
  }

  return {
    minPrice,
    maxPrice,
    maxVol,
    pocPrice: bins[pocIndex].mid,
    pocIndex,
    vah: bins[hiIdx].hi,
    val: bins[loIdx].lo,
    bins,
  }
}

/** Evaluate quadratic Bezier curve with endpoints `a`, `b` and control point `c` at parameter `t`. */
export function quadPoint(a: XY, c: XY, b: XY, t: number): XY {
  const u = 1 - t
  return {
    x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
  }
}

function segDist(px: number, py: number, a: XY, b: XY): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2))
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy))
}

/** Minimum pixel distance from `(px, py)` to a sampled quadratic Bezier curve. */
export function distToQuad(px: number, py: number, a: XY, c: XY, b: XY, steps = 20): number {
  let best = Infinity
  let prev = a
  for (let i = 1; i <= steps; i++) {
    const cur = quadPoint(a, c, b, i / steps)
    const d = segDist(px, py, prev, cur)
    if (d < best) best = d
    prev = cur
  }
  return best
}

/** Snap screen vector `origin -> target` to the nearest 45-degree increment preserving radius. */
export function snapAngle(origin: XY, target: XY): XY {
  const dx = target.x - origin.x
  const dy = target.y - origin.y
  const r = Math.hypot(dx, dy)
  if (r === 0) return { ...target }
  const step = Math.PI / 4
  const ang = Math.round(Math.atan2(dy, dx) / step) * step
  return { x: origin.x + r * Math.cos(ang), y: origin.y + r * Math.sin(ang) }
}
