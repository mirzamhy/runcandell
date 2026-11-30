import type { CanvasRenderingTarget2D } from 'fancy-canvas'
import type {
  AutoscaleInfo,
  IChartApi,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  Logical,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts'
import { makeShifter } from '../time'

type Draw = (ctx: CanvasRenderingContext2D, width: number, height: number) => void

/** Return contrasting dark or white ink color for a solid hex badge background. */
function contrastText(bg: string): string {
  const m = bg.trim().replace('#', '')
  if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(m)) return '#ffffff'
  const hex = m.length === 3 ? m.replace(/(.)/g, '$1$1') : m
  const n = parseInt(hex, 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#11131a' : '#ffffff'
}

function lastFinite(data: ArrayLike<number>, maxIdx = data.length - 1): number | null {
  for (let i = Math.min(data.length - 1, maxIdx); i >= 0; i--) {
    if (Number.isFinite(data[i])) return data[i]
  }
  return null
}

/** Shared plumbing: attach to a chart series and paint with media (CSS px) coordinates. */
abstract class CanvasPrimitive implements ISeriesPrimitive<Time> {
  protected chart: IChartApi | null = null
  protected series: ISeriesApi<SeriesType> | null = null
  private requestUpdate: () => void = () => {}
  private readonly views: IPrimitivePaneView[]

  constructor(zOrder: 'bottom' | 'normal' | 'top') {
    const renderer = {
      draw: (target: CanvasRenderingTarget2D) => {
        if (!this.chart || !this.series) return
        target.useMediaCoordinateSpace(({ context, mediaSize }) =>
          this.paint(context, mediaSize.width, mediaSize.height),
        )
      },
    }
    this.views = [{ zOrder: () => zOrder, renderer: () => renderer }]
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart as IChartApi
    this.series = p.series as ISeriesApi<SeriesType>
    this.requestUpdate = p.requestUpdate
  }

  detached() {
    this.chart = null
    this.series = null
    this.requestUpdate = () => {}
  }

  paneViews() {
    return this.views
  }

  refresh() {
    this.requestUpdate()
  }

  protected abstract paint: Draw

  /** Visible logical index range, padded by one bar each side. */
  protected visible(): [number, number] | null {
    const r = this.chart?.timeScale().getVisibleLogicalRange()
    if (!r) return null
    return [Math.floor(r.from) - 1, Math.ceil(r.to) + 1]
  }

  protected xAt(i: number): number | null {
    return this.chart!.timeScale().logicalToCoordinate(i as Logical)
  }
}

export interface BandStyle {
  /** fill when upper >= lower */
  fillUp: string
  /** fill when upper < lower (Ichimoku cloud turning bearish); defaults to fillUp */
  fillDown?: string
  /** optional outline colors for the two edges (Ichimoku spans) */
  lineA?: string
  lineB?: string
}

/**
 * Filled area between two series, optionally shifted `offset` bars forward
 * (Ichimoku cloud is plotted ahead of price, past the last candle).
 */
export class BandFill extends CanvasPrimitive {
  a: ArrayLike<number> = []
  b: ArrayLike<number> = []
  offset = 0
  autoscale = false
  hidden = false

  constructor(public style: BandStyle) {
    super('bottom')
  }

  set(a: ArrayLike<number>, b: ArrayLike<number>, offset = 0) {
    this.a = a
    this.b = b
    this.offset = offset
    this.refresh()
  }

  autoscaleInfo(start: Logical, end: Logical): AutoscaleInfo | null {
    if (!this.autoscale || this.hidden) return null
    let min = Infinity
    let max = -Infinity
    for (let p = Math.floor(start); p <= Math.ceil(end); p++) {
      const i = p - this.offset
      for (const v of [this.a[i], this.b[i]]) {
        if (Number.isFinite(v)) {
          if (v < min) min = v
          if (v > max) max = v
        }
      }
    }
    return min <= max ? { priceRange: { minValue: min, maxValue: max } } : null
  }

  protected paint: Draw = (ctx) => {
    if (this.hidden) return
    const vis = this.visible()
    if (!vis) return
    const s = this.series!
    let prev: { x: number; ya: number; yb: number; up: boolean } | null = null
    for (let p = vis[0]; p <= vis[1]; p++) {
      const i = p - this.offset
      const va = this.a[i]
      const vb = this.b[i]
      const x = this.xAt(p)
      const ya = Number.isFinite(va) ? s.priceToCoordinate(va) : null
      const yb = Number.isFinite(vb) ? s.priceToCoordinate(vb) : null
      if (x === null || ya === null || yb === null) {
        prev = null
        continue
      }
      const cur = { x, ya, yb, up: va >= vb }
      if (prev) {
        ctx.beginPath()
        ctx.moveTo(prev.x, prev.ya)
        ctx.lineTo(cur.x, cur.ya)
        ctx.lineTo(cur.x, cur.yb)
        ctx.lineTo(prev.x, prev.yb)
        ctx.closePath()
        ctx.fillStyle = cur.up ? this.style.fillUp : (this.style.fillDown ?? this.style.fillUp)
        ctx.fill()
        if (this.style.lineA) this.segment(ctx, prev.x, prev.ya, cur.x, cur.ya, this.style.lineA)
        if (this.style.lineB) this.segment(ctx, prev.x, prev.yb, cur.x, cur.yb, this.style.lineB)
      }
      prev = cur
    }
  }

  private segment(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string) {
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.stroke()
  }
}

/** Shaded horizontal band between fixed oscillator levels (e.g. 20..80 on Stoch RSI, 30..70 on RSI). */
export class HZoneFill extends CanvasPrimitive {
  hidden = false

  constructor(
    public lo: number,
    public hi: number,
    public color: string,
  ) {
    super('bottom')
  }

  protected paint: Draw = (ctx, width) => {
    if (this.hidden || !this.series) return
    const yHi = this.series.priceToCoordinate(this.hi)
    const yLo = this.series.priceToCoordinate(this.lo)
    if (yHi === null || yLo === null) return
    const top = Math.min(yHi, yLo)
    const h = Math.abs(yLo - yHi)
    if (h <= 0) return
    ctx.fillStyle = this.color
    ctx.fillRect(0, top, width, h)
  }
}

export interface LineSpec {
  color: string
  width: number
  dash?: number[]
  /** hold each value until the next bar (pivots) */
  step?: boolean
  /** plot value i at bar i + offset (negative = shifted back) */
  offset?: number
  /** per-point color; a change of color breaks the line (supertrend flips) */
  colorAt?: (i: number) => string
  visible?: boolean
  priceLabel?: boolean
  tag?: string
  fmt?: (v: number) => string
}

function fillPill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
  ctx.fill()
}

/**
 * Draws indicator lines straight onto the canvas for the visible bars only.
 * Far cheaper than one chart series per line: series setData cost grows with every series on the chart.
 */
export class LinePlot extends CanvasPrimitive {
  lines: { spec: LineSpec; data: ArrayLike<number> }[] = []
  autoscale = true
  hidden = false
  private axisViews: ISeriesPrimitiveAxisView[] = []

  constructor() {
    super('normal')
  }

  add(spec: LineSpec): number {
    this.lines.push({ spec, data: [] })
    this.rebuildAxisViews()
    return this.lines.length - 1
  }

  set(idx: number, data: ArrayLike<number>) {
    this.lines[idx].data = data
    this.rebuildAxisViews()
  }

  setHidden(hidden: boolean) {
    if (this.hidden === hidden) return
    this.hidden = hidden
    this.rebuildAxisViews()
    this.refresh()
  }

  override refresh() {
    this.rebuildAxisViews()
    super.refresh()
  }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this.axisViews
  }

  private rebuildAxisViews() {
    if (this.hidden) {
      this.axisViews = []
      return
    }
    const views: ISeriesPrimitiveAxisView[] = []
    for (const line of this.lines) {
      const { spec } = line
      if (spec.visible === false || !spec.priceLabel) continue
      views.push({
        coordinate: () => {
          const val = lastFinite(line.data)
          if (val === null || !this.series) return -10000
          return this.series.priceToCoordinate(val) ?? -10000
        },
        visible: () => {
          if (this.hidden || line.spec.visible === false || !line.spec.priceLabel || !this.series) return false
          const val = lastFinite(line.data)
          return val !== null && this.series.priceToCoordinate(val) !== null
        },
        text: () => {
          const val = lastFinite(line.data)
          if (val === null) return ''
          return line.spec.fmt ? line.spec.fmt(val) : val.toFixed(2)
        },
        backColor: () => {
          if (line.spec.colorAt && line.data.length) {
            for (let i = line.data.length - 1; i >= 0; i--) {
              if (Number.isFinite(line.data[i])) return line.spec.colorAt(i)
            }
          }
          return line.spec.color
        },
        textColor: () => {
          const bg = line.spec.color
          return contrastText(bg)
        },
      })
    }
    this.axisViews = views
  }

  autoscaleInfo(start: Logical, end: Logical): AutoscaleInfo | null {
    if (!this.autoscale || this.hidden) return null
    let min = Infinity
    let max = -Infinity
    for (const { spec, data } of this.lines) {
      if (spec.visible === false) continue
      const off = spec.offset ?? 0
      for (let p = Math.floor(start); p <= Math.ceil(end); p++) {
        const v = data[p - off]
        if (Number.isFinite(v)) {
          if (v < min) min = v
          if (v > max) max = v
        }
      }
    }
    return min <= max ? { priceRange: { minValue: min, maxValue: max } } : null
  }

  protected paint: Draw = (ctx, width, height) => {
    if (this.hidden) return
    const vis = this.visible()
    if (!vis) return
    const s = this.series!
    ctx.lineJoin = 'round'
    for (const { spec, data } of this.lines) {
      if (spec.visible === false) continue
      const off = spec.offset ?? 0
      ctx.lineWidth = spec.width
      ctx.setLineDash(spec.dash ?? [])
      let open = false
      let prevX = 0
      let prevY = 0
      let prevColor = spec.color
      const flush = () => {
        if (open) {
          ctx.strokeStyle = prevColor
          ctx.stroke()
        }
        open = false
      }
      for (let p = vis[0]; p <= vis[1]; p++) {
        const i = p - off
        const v = data[i]
        const x = Number.isFinite(v) ? this.xAt(p) : null
        const y = x !== null ? s.priceToCoordinate(v) : null
        if (x === null || y === null) {
          flush()
          continue
        }
        const color = spec.colorAt ? spec.colorAt(i) : spec.color
        if (open && color !== prevColor) flush()
        if (!open) {
          ctx.beginPath()
          ctx.moveTo(x, y)
          open = true
        } else if (spec.step) {
          ctx.lineTo(x, prevY)
          ctx.lineTo(x, y)
        } else {
          ctx.lineTo(x, y)
        }
        prevX = x
        prevY = y
        prevColor = color
      }
      if (open && spec.step) ctx.lineTo(prevX + 4, prevY)
      flush()
    }
    ctx.setLineDash([])

    // Right-edge indicator tags (e.g. MA 10 / MA 600 / MA 1800) stacked cleanly without overlapping
    if (height < 36 || width < 80) return
    const lr = this.chart?.timeScale().getVisibleLogicalRange()
    const rightBar = lr ? Math.floor(lr.to) : Infinity
    const tags: { y: number; tag: string; color: string }[] = []
    for (const { spec, data } of this.lines) {
      if (spec.visible === false || !spec.priceLabel || !spec.tag || !data.length) continue
      const off = spec.offset ?? 0
      const cap = Number.isFinite(rightBar) ? rightBar - off : data.length - 1
      const val = lastFinite(data, cap)
      if (val === null) continue
      const y = s.priceToCoordinate(val)
      if (y === null || y < -8 || y > height + 8) continue
      tags.push({ y, tag: spec.tag, color: spec.color })
    }
    if (!tags.length) return
    tags.sort((a, b) => a.y - b.y)
    const minGap = 16
    for (let i = 1; i < tags.length; i++) {
      if (tags[i].y < tags[i - 1].y + minGap) tags[i].y = tags[i - 1].y + minGap
    }
    const maxY = height - 9
    if (tags[tags.length - 1].y > maxY) {
      tags[tags.length - 1].y = maxY
      for (let i = tags.length - 2; i >= 0; i--) {
        if (tags[i].y > tags[i + 1].y - minGap) tags[i].y = tags[i + 1].y - minGap
      }
    }
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const pillH = 14
    for (const t of tags) {
      if (t.y < 7 || t.y > height - 7) continue
      const tw = ctx.measureText(t.tag).width
      const pw = Math.ceil(tw + 10)
      const x = width - 4 - pw
      const y = Math.round(t.y - pillH / 2)
      ctx.globalAlpha = 0.9
      ctx.fillStyle = t.color
      fillPill(ctx, x, y, pw, pillH, 3)
      ctx.globalAlpha = 1
      ctx.fillStyle = contrastText(t.color)
      ctx.fillText(t.tag, x + 5, t.y + 0.5)
    }
  }
}

interface SessionDef {
  zone: string
  from: number // local hour
  to: number
  color: string
}

export const SESSIONS: Record<'asia' | 'london' | 'newyork', SessionDef> = {
  asia: { zone: 'Asia/Tokyo', from: 9, to: 18, color: 'rgba(76,141,255,0.07)' },
  london: { zone: 'Europe/London', from: 8, to: 17, color: 'rgba(46,196,182,0.07)' },
  newyork: { zone: 'America/New_York', from: 8, to: 17, color: 'rgba(245,165,36,0.07)' },
}

/** Vertical background bands for the Asia / London / New York sessions (intraday timeframes). */
export class SessionShade extends CanvasPrimitive {
  times: ArrayLike<number> = []
  hidden = false
  enabled: Record<keyof typeof SESSIONS, boolean> = { asia: true, london: true, newyork: true }
  private readonly shifters = Object.fromEntries(
    Object.entries(SESSIONS).map(([k, s]) => [k, makeShifter(s.zone)]),
  ) as Record<keyof typeof SESSIONS, (t: number) => number>

  constructor() {
    super('bottom')
  }

  set(times: ArrayLike<number>) {
    this.times = times
    this.refresh()
  }

  protected paint: Draw = (ctx, _w, height) => {
    if (this.hidden) return
    const vis = this.visible()
    if (!vis || this.times.length < 2) return
    const ts = this.chart!.timeScale()
    const spacing = (ts.logicalToCoordinate(1 as Logical) ?? 0) - (ts.logicalToCoordinate(0 as Logical) ?? 0)
    const half = spacing / 2
    const lo = Math.max(0, vis[0])
    const hi = Math.min(this.times.length - 1, vis[1])
    for (const key of Object.keys(SESSIONS) as (keyof typeof SESSIONS)[]) {
      if (!this.enabled[key]) continue
      const s = SESSIONS[key]
      const shift = this.shifters[key]
      ctx.fillStyle = s.color
      let runStart: number | null = null
      for (let i = lo; i <= hi + 1; i++) {
        let inside = false
        if (i <= hi) {
          const hour = ((shift(this.times[i]) % 86400) + 86400) % 86400 / 3600
          inside = hour >= s.from && hour < s.to
        }
        if (inside && runStart === null) runStart = i
        if (!inside && runStart !== null) {
          const x0 = this.xAt(runStart)
          const x1 = this.xAt(i - 1)
          if (x0 !== null && x1 !== null) ctx.fillRect(x0 - half, 0, x1 - x0 + spacing, height)
          runStart = null
        }
      }
    }
  }
}
