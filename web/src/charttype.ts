/**
 * Chart types like TradingView's "Candles" menu: candles, hollow candles, bars, Heikin Ashi, line, area.
 * The candlestick series always stays: price lines, markers and drawings hang on it. For bars, line
 * and area it turns see-through and one more series draws on top. Heikin Ashi only changes the
 * candles that are drawn; prices in the legend, orders and trades stay the real Bid.
 */
import { AreaSeries, BarSeries, LineSeries, type CandlestickData, type IChartApi, type ISeriesApi, type Time } from 'lightweight-charts'
import { alpha, type Look } from './chartsettings'

export type ChartKind = Look['candle']

export const KINDS: { id: ChartKind; label: string; icon: string }[] = [
  { id: 'bars', label: 'Bars', icon: 'M4 2v12M2 5h2M4 11h2M11 3v11M9 6h2M11 12h2' },
  { id: 'solid', label: 'Candles', icon: 'M4 1.5v13M2.5 4h3v7h-3zM11.5 2v12M10 5.5h3v5h-3z' },
  { id: 'hollow', label: 'Hollow candles', icon: 'M4 1.5v13M2.5 4h3v7h-3zM11.5 2v3.5M11.5 10.5V14M10 5.5h3v5h-3z' },
  { id: 'heikin', label: 'Heikin Ashi', icon: 'M4 2v12M2.5 4.5h3v6h-3zM11.5 2v12M10 4h3v5h-3z' },
  { id: 'line', label: 'Line', icon: 'M1.5 12l4-5 3 3 6-7' },
  { id: 'area', label: 'Area', icon: 'M1.5 12l4-5 3 3 6-7M1.5 14.5h13' },
]

const CLEAR = 'rgba(0,0,0,0)'

/** Heikin Ashi candles of real candles: close = OHLC average, open = middle of the previous HA body. */
export function heikinAshi<T extends { open: number; high: number; low: number; close: number }>(c: T[]): T[] {
  const out = new Array<T>(c.length)
  let po = 0
  let pc = 0
  for (let i = 0; i < c.length; i++) {
    const b = c[i]
    const close = (b.open + b.high + b.low + b.close) / 4
    const open = i === 0 ? (b.open + b.close) / 2 : (po + pc) / 2
    out[i] = { ...b, open, close, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close) }
    po = open
    pc = close
  }
  return out
}

export class ChartTypes {
  readonly bars: ISeriesApi<'Bar'>
  readonly line: ISeriesApi<'Line'>
  readonly area: ISeriesApi<'Area'>
  private kind: ChartKind = 'solid'

  constructor(chart: IChartApi, private candles: ISeriesApi<'Candlestick'>, digits: number) {
    const base = {
      visible: false,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceFormat: { type: 'price' as const, precision: digits, minMove: 10 ** -digits },
    }
    this.bars = chart.addSeries(BarSeries, { ...base, thinBars: false })
    this.line = chart.addSeries(LineSeries, { ...base, lineWidth: 2 })
    this.area = chart.addSeries(AreaSeries, { ...base, lineWidth: 2 })
  }

  get current(): ChartKind {
    return this.kind
  }

  /** call after applyLook: colors the extra series and hides the candles under them */
  apply(l: Look) {
    this.kind = l.candle
    const k = this.kind
    this.bars.applyOptions({ visible: k === 'bars', upColor: l.up, downColor: l.down })
    this.line.applyOptions({ visible: k === 'line', color: l.up })
    this.area.applyOptions({ visible: k === 'area', lineColor: l.up, topColor: alpha(l.up, 0.32), bottomColor: alpha(l.up, 0.02) })
    if (k === 'bars' || k === 'line' || k === 'area') {
      this.candles.applyOptions({ upColor: CLEAR, downColor: CLEAR, wickUpColor: CLEAR, wickDownColor: CLEAR, borderVisible: false, wickVisible: false })
    }
  }

  /** candles to draw on the candlestick series (Heikin Ashi or the real ones) */
  shape(c: CandlestickData<Time>[]): CandlestickData<Time>[] {
    return this.kind === 'heikin' ? heikinAshi(c) : c
  }

  setData(c: CandlestickData<Time>[]) {
    const k = this.kind
    this.bars.setData(k === 'bars' ? c : [])
    this.line.setData(k === 'line' ? c.map((b) => ({ time: b.time, value: b.close })) : [])
    this.area.setData(k === 'area' ? c.map((b) => ({ time: b.time, value: b.close })) : [])
  }

  update(b: CandlestickData<Time>) {
    const k = this.kind
    if (k === 'bars') this.bars.update(b)
    else if (k === 'line') this.line.update({ time: b.time, value: b.close })
    else if (k === 'area') this.area.update({ time: b.time, value: b.close })
  }
}
