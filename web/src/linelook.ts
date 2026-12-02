/** Look of the order lines: outlined label in the chart, price tag on the axis, shaded risk and reward. */
import type { IChartApi, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts'

export interface LineLabel {
  price: number
  color: string
  /** no text = only the price on the axis */
  title?: string
  /** the user can drag this line */
  drag?: boolean
  /** which line this is, for at() */
  key?: string
}

export interface TradeZone {
  /** pane x where the trade starts, null = not on screen */
  x: number | null
  entry: number
  sl: number | null
  tp: number | null
}

export interface LineLookSource {
  labels: () => LineLabel[]
  zones: () => TradeZone[]
  fmt: (price: number) => string
  /** pane y of the touch handle, null when there is none: its label moves aside */
  handleY: () => number | null
}

type Target = Parameters<NonNullable<ReturnType<IPrimitivePaneView['renderer']>>['draw']>[0]

/** labels never overlap: this is the smallest distance between two of them */
const GAP = 21
const FONT = "600 11px Archivo, system-ui, sans-serif"

/** Move labels apart, keeping their order, inside 0..height. */
export function spread(ys: number[], gap: number, height: number): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b])
  const out = [...ys]
  const top = gap / 2
  const bottom = height - gap / 2
  let at = -Infinity
  for (const i of order) {
    // a label outside the chart stays outside
    if (ys[i] < 0 || ys[i] > height) continue
    at = out[i] = Math.max(top, at + gap, ys[i])
  }
  at = Infinity
  for (const i of order.reverse()) {
    if (ys[i] < 0 || ys[i] > height) continue
    at = out[i] = Math.min(bottom, at - gap, out[i])
  }
  return out
}

export class LineLook implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null
  private series: ISeriesApi<'Candlestick'> | null = null
  private readonly pane: IPrimitivePaneView[]
  private readonly axis: IPrimitivePaneView[]
  private update: () => void = () => {}
  private boxes: { key: string; x: number; y: number }[] = []

  private readonly src: LineLookSource

  constructor(src: LineLookSource) {
    this.src = src
    const view = (z: 'bottom' | 'top', paint: (c: CanvasRenderingContext2D, w: number, h: number) => void): IPrimitivePaneView => ({
      zOrder: () => z,
      renderer: () => ({ draw: (t: Target) => t.useMediaCoordinateSpace(({ context, mediaSize }) => paint(context, mediaSize.width, mediaSize.height)) }),
    })
    this.pane = [view('bottom', (c, w) => this.paintZones(c, w)), view('top', (c, w, h) => this.paintLabels(c, w, h))]
    this.axis = [view('top', (c, w, h) => this.paintAxis(c, w, h))]
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart as IChartApi
    this.series = p.series as ISeriesApi<'Candlestick'>
    this.update = p.requestUpdate
  }

  detached() {
    this.chart = this.series = null
    this.update = () => {}
  }

  refresh() {
    this.update()
  }

  /** key of the line whose label or axis tag is at this point; labels can sit away from their line */
  at(x: number, y: number): string | null {
    return this.boxes.find((b) => x >= b.x && Math.abs(y - b.y) <= 10)?.key ?? null
  }

  paneViews() {
    return this.pane
  }

  priceAxisPaneViews() {
    return this.axis
  }

  private layout(h: number) {
    const list = this.src.labels().flatMap((l) => {
      const y = this.series?.priceToCoordinate(l.price)
      return y === null || y === undefined ? [] : [{ ...l, line: y as number, y: y as number }]
    })
    const ys = spread(list.map((l) => l.y), GAP, h)
    list.forEach((l, i) => (l.y = Math.round(ys[i])))
    return list.filter((l) => l.line >= 0 && l.line <= h)
  }

  private paintZones(c: CanvasRenderingContext2D, w: number) {
    if (!this.chart || !this.series) return
    const y = (p: number) => this.series!.priceToCoordinate(p) as number | null
    for (const z of this.src.zones()) {
      if (z.x === null || z.x >= w) continue
      const x = Math.max(0, z.x)
      const a = y(z.entry)
      if (a === null) continue
      for (const [p, rgb] of [
        [z.tp, '47,212,176'],
        [z.sl, '255,107,94'],
      ] as const) {
        const b = p === null ? null : y(p)
        if (b === null) continue
        const g = c.createLinearGradient(x, 0, w, 0)
        g.addColorStop(0, `rgba(${rgb},0.24)`)
        g.addColorStop(1, `rgba(${rgb},0.08)`)
        c.fillStyle = g
        c.fillRect(x, Math.min(a, b), w - x, Math.abs(b - a))
      }
    }
  }

  private paintLabels(c: CanvasRenderingContext2D, w: number, h: number) {
    c.font = FONT
    c.textBaseline = 'middle'
    const hy = this.src.handleY()
    this.boxes = []
    for (const l of this.layout(h)) {
      if (!l.title) continue
      const grip = l.drag ? 14 : 0
      const bw = Math.ceil(c.measureText(l.title).width) + 16 + grip
      const right = w - (hy !== null && Math.abs(hy - l.y) < 26 ? 58 : 8)
      const x = right - bw
      if (l.key) this.boxes.push({ key: l.key, x, y: l.y })
      c.beginPath()
      c.roundRect(x + 0.5, l.y - 9.5, bw - 1, 19, 5)
      c.fillStyle = '#121218'
      c.fill()
      c.strokeStyle = c.fillStyle = l.color
      c.lineWidth = 1
      c.stroke()
      if (grip) {
        c.beginPath()
        for (const dy of [-3, 0, 3]) {
          c.moveTo(x + 8, l.y + dy + 0.5)
          c.lineTo(x + 16, l.y + dy + 0.5)
        }
        c.stroke()
      }
      c.fillText(l.title, x + 8 + grip, l.y + 0.5)
    }
  }

  private paintAxis(c: CanvasRenderingContext2D, w: number, h: number) {
    c.font = FONT
    c.textBaseline = 'middle'
    for (const l of this.layout(h)) {
      c.beginPath()
      c.roundRect(2, l.y - 10, w - 5, 20, 4)
      // locked lines have a see-through colour: keep the axis numbers from showing
      c.fillStyle = '#121218'
      c.fill()
      c.fillStyle = l.color
      c.fill()
      c.fillStyle = '#0b0b0f'
      c.fillText(this.src.fmt(l.price), 9, l.y + 0.5)
    }
  }
}
