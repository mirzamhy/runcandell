import {
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LineData,
  type LineWidth,
  type SeriesType,
  type Time,
} from 'lightweight-charts'
import { TIMEFRAMES, TF_SECONDS, type TF } from '../types'
import * as C from './calc'
import { BandFill, HZoneFill, LinePlot, SessionShade, type LineSpec } from './primitives'
import { pxAuto } from '../current'

export type LineStyleKind = 'solid' | 'dashed' | 'dotted'

export interface PlotStyle {
  visible?: boolean
  width?: number
  style?: LineStyleKind
}

export interface OutputOpts {
  priceScaleLabels?: boolean
  statusValues?: boolean
  statusInputs?: boolean
}

/** Everything an indicator needs to compute, built once per render. */
export interface Ctx {
  times: Time[] // chart display times, aligned with bars
  rawTimes: Float64Array // UTC seconds
  o: Float64Array
  h: Float64Array
  l: Float64Array
  c: Float64Array
  v: Float64Array
  day: Float64Array // trading-day id
  intraday: boolean // below D1
  tfSec: number
  tf: TF
  /** same bar window as last time, only the tail changed (replay step): series may update just the tail */
  incremental: boolean
}

export interface ParamDef {
  key: string
  label: string
  value: number
  min: number
  max: number
  step: number
  section?: string
  disabledWhen?: (opts: Record<string, string | boolean>) => boolean
}

export interface OptionDef {
  key: string
  label: string
  kind: 'select' | 'bool'
  value: string | boolean
  choices?: { value: string; label: string }[]
  section?: string
  disabledWhen?: (opts: Record<string, string | boolean>) => boolean
}

export interface ColorDef {
  key: string
  label: string
  value: string
  line?: boolean
  defaultWidth?: number
  defaultStyle?: LineStyleKind
  toggleable?: boolean
}

export interface IndicatorConfig {
  id: string
  type: string
  params: Record<string, number>
  colors: Record<string, string>
  hidden?: boolean
  options?: Record<string, string | boolean>
  styles?: Record<string, PlotStyle>
  output?: OutputOpts
  visibility?: Partial<Record<TF, boolean>>
}

export interface Instance {
  update(ctx: Ctx): void
  /** Values at bar i for the legend chip: [label, value, color]. */
  values(i: number): [string, string, string][]
  restyle(tf?: TF): void
  destroy(): void
  /** Pane index (looked up live; panes shift when others are removed). */
  pane(): number
}

export interface IndicatorDef {
  type: string
  name: string
  shortName?: string
  group?: 'preset' | 'overlay' | 'pane'
  place: 'overlay' | 'pane'
  params: ParamDef[]
  options?: OptionDef[]
  colors: ColorDef[]
  defaultPriceLabels?: boolean
  label(cfg: IndicatorConfig): string
  create(env: Env, cfg: IndicatorConfig): Instance
}

export interface Env {
  chart: IChartApi
  candles: ISeriesApi<'Candlestick'>
}

// ---------- helpers ----------

const P = (key: string, label: string, value: number, min = 1, max = 500, step = 1): ParamDef => ({
  key,
  label,
  value,
  min,
  max,
  step,
})

const K = (key: string, label: string, value: string, extra: Partial<ColorDef> = {}): ColorDef => ({
  key,
  label,
  value,
  line: true,
  defaultWidth: 1,
  defaultStyle: 'solid',
  toggleable: true,
  ...extra,
})

const SOURCE_OPT: OptionDef = {
  key: 'source',
  label: 'Source',
  kind: 'select',
  value: 'close',
  choices: [
    { value: 'close', label: 'Close' },
    { value: 'open', label: 'Open' },
    { value: 'high', label: 'High' },
    { value: 'low', label: 'Low' },
    { value: 'hl2', label: 'HL2' },
    { value: 'hlc3', label: 'HLC3' },
    { value: 'ohlc4', label: 'OHLC4' },
  ],
}

const TF_OPTS: OptionDef[] = [
  {
    key: 'tf',
    label: 'Timeframe',
    kind: 'select',
    value: 'Chart',
    section: 'CALCULATION',
    choices: [
      { value: 'Chart', label: 'Chart' },
      ...TIMEFRAMES.map((t) => ({ value: t, label: t })),
    ],
  },
  {
    key: 'waitClose',
    label: 'Wait for timeframe closes',
    kind: 'bool',
    value: true,
    section: 'CALCULATION',
    disabledWhen: (opts) => !opts.tf || opts.tf === 'Chart',
  },
]

const srcOf = (c: Ctx, cfg: IndicatorConfig) =>
  C.sourceSeries(c.o, c.h, c.l, c.c, (cfg.options?.source as C.SourceKind) ?? 'close')

const tfSuffix = (cfg: IndicatorConfig) => {
  const tf = String(cfg.options?.tf ?? 'Chart')
  return tf && tf !== 'Chart' ? ` · ${tf}` : ''
}

export function isVisibleOnTf(cfg: IndicatorConfig, tf: TF): boolean {
  return cfg.visibility?.[tf] !== false
}

export function isActive(cfg: IndicatorConfig, tf: TF): boolean {
  return !cfg.hidden && isVisibleOnTf(cfg, tf)
}

function plotVisible(cfg: IndicatorConfig, key: string): boolean {
  return cfg.styles?.[key]?.visible !== false
}

function clampWidth(w?: number): LineWidth {
  const n = Math.round(w ?? 1)
  if (n <= 1) return 1
  if (n === 2) return 2
  if (n === 3) return 3
  return 4
}

function plotStyle(cfg: IndicatorConfig, key: string, fallback: LineStyleKind = 'solid'): LineStyleKind {
  return cfg.styles?.[key]?.style ?? fallback
}

function dashFor(kind?: LineStyleKind): number[] | undefined {
  if (kind === 'dashed') return [6, 4]
  if (kind === 'dotted') return [2, 3]
  return undefined
}

function lwStyle(kind?: LineStyleKind): LineStyle {
  if (kind === 'dashed') return LineStyle.Dashed
  if (kind === 'dotted') return LineStyle.Dotted
  return LineStyle.Solid
}

function priceLabelsEnabled(cfg: IndicatorConfig, def: IndicatorDef): boolean {
  return cfg.output?.priceScaleLabels ?? def.defaultPriceLabels ?? true
}

/** Run `fn` on a higher timeframe if configured (`tf > ctx.tf`), then project causally back onto chart bars. */
function computeMTF<T extends Record<string, ArrayLike<number>>>(
  ctx: Ctx,
  cfg: IndicatorConfig,
  fn: (c: Ctx) => T,
): T {
  const raw = String(cfg.options?.tf ?? 'Chart')
  const targetTf = (TIMEFRAMES as readonly string[]).includes(raw) ? (raw as TF) : null
  if (!targetTf || TF_SECONDS[targetTf] <= ctx.tfSec) return fn(ctx)
  const targetSec = TF_SECONDS[targetTf]
  const mtf = C.resampleMTF(ctx.rawTimes, ctx.o, ctx.h, ctx.l, ctx.c, ctx.v, ctx.day, targetSec)
  const htfCtx: Ctx = {
    times: [],
    rawTimes: mtf.rawTimes,
    o: mtf.o,
    h: mtf.h,
    l: mtf.l,
    c: mtf.c,
    v: mtf.v,
    day: mtf.day,
    intraday: targetSec < 86400,
    tfSec: targetSec,
    tf: targetTf,
    incremental: false,
  }
  const res = fn(htfCtx)
  const waitClose = cfg.options?.waitClose !== false
  const out: Record<string, ArrayLike<number>> = {}
  for (const [k, arr] of Object.entries(res)) out[k] = C.projectMTF(arr, mtf.bucketIdx, waitClose)
  return out as T
}

function lineData(times: Time[], arr: ArrayLike<number>): LineData<Time>[] {
  const out: LineData<Time>[] = []
  for (let i = 0; i < arr.length && i < times.length; i++) {
    if (Number.isFinite(arr[i])) out.push({ time: times[i], value: arr[i] })
  }
  return out
}

interface SyncState {
  len: number
  first: Time | null
}

/**
 * setData is O(n) and slow with many series; on a replay step only the last points change,
 * so update the tail instead. Indicators here are causal: older values never change.
 */
function syncSeries(s: ISeriesApi<SeriesType>, pts: { time: Time }[], st: SyncState, incremental: boolean) {
  const n = pts.length
  if (incremental && n && st.len && pts[0].time === st.first && n >= st.len && n - st.len <= 500) {
    for (let i = st.len - 1; i < n; i++) s.update(pts[i] as never)
  } else {
    s.setData(pts as never)
  }
  st.len = n
  st.first = pts[0]?.time ?? null
}

const fmt2 = (v: number) => (Number.isFinite(v) ? pxAuto(v) : '–')
const fmtInt = (v: number) => (Number.isFinite(v) ? Math.round(v).toLocaleString('en-US') : '–')

/** Hex color + alpha → rgba() for fills. */
export function alpha(hex: string, a: number): string {
  const m = hex.replace('#', '')
  const n = parseInt(m.length === 3 ? m.replace(/(.)/g, '$1$1') : m, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

const DASH = [4, 3]
const DOT = [1, 3]

type Shown = { key: string; label: string; color: string; fmt?: (v: number) => string; offset?: number }

interface SpecMeta {
  idx: number
  key: string
  defaultWidth: LineWidth
  defaultStyle: LineStyleKind
  defaultDash?: number[]
  tagFn?: () => string
}

/**
 * Lines drawn by a LinePlot primitive.
 * Overlay: plot attached to the candle series, no extra chart series.
 * Pane: one real "host" series creates the pane and its price scale; other lines go on the plot.
 */
class Lines implements Instance {
  readonly plot = new LinePlot()
  private readonly specs: SpecMeta[] = []
  private readonly zones: HZoneFill[] = []
  private readonly bands: { fill: BandFill; visFn: () => boolean }[] = []
  private host: ISeriesApi<SeriesType> | null = null
  private hostColor = ''
  private hostIsHist = false
  private readonly hostSync: SyncState = { len: 0, first: null }
  protected curTf: TF = 'M15'
  data: Record<string, ArrayLike<number>> = {}

  constructor(
    protected readonly env: Env,
    protected readonly cfg: IndicatorConfig,
    protected readonly def: IndicatorDef,
    readonly place: 'overlay' | 'pane',
    private readonly shown: Shown[],
  ) {
    if (place === 'overlay') env.candles.attachPrimitive(this.plot)
  }

  private colorDef(key: string): ColorDef | undefined {
    return this.def.colors.find((c) => c.key === key)
  }

  private widthOf(key: string, fallback = 1): LineWidth {
    return clampWidth(this.cfg.styles?.[key]?.width ?? this.colorDef(key)?.defaultWidth ?? fallback)
  }

  private styleOf(key: string, fallback: LineStyleKind = 'solid'): LineStyleKind {
    return plotStyle(this.cfg, key, this.colorDef(key)?.defaultStyle ?? fallback)
  }

  /** Pane only: the series that owns the pane and its price scale. */
  hostLine(color: string, opts: Record<string, unknown> = {}) {
    const active = isActive(this.cfg, this.curTf)
    const vis = plotVisible(this.cfg, color)
    const priceLabels = priceLabelsEnabled(this.cfg, this.def)
    const s = this.env.chart.addSeries(
      LineSeries,
      {
        color: vis ? this.cfg.colors[color] : 'rgba(0,0,0,0)',
        lineWidth: this.widthOf(color, 1),
        lineStyle: lwStyle(this.styleOf(color, 'solid')),
        crosshairMarkerVisible: false,
        priceLineVisible: false,
        lastValueVisible: active && vis && priceLabels,
        visible: active,
        ...opts,
      },
      this.env.chart.panes().length,
    )
    this.adoptHost(s, color, false)
    return s
  }

  hostHistogram(color: string) {
    const active = isActive(this.cfg, this.curTf)
    const s = this.env.chart.addSeries(
      HistogramSeries,
      { color: this.cfg.colors[color] ?? '#26a69a', priceLineVisible: false, lastValueVisible: false, visible: active },
      this.env.chart.panes().length,
    )
    this.adoptHost(s, color, true)
    return s
  }

  private adoptHost(s: ISeriesApi<SeriesType>, color: string, isHist: boolean) {
    this.host = s
    this.hostColor = color
    this.hostIsHist = isHist
    s.attachPrimitive(this.plot)
    for (const z of this.zones) s.attachPrimitive(z)
  }

  bandZone(lo: number, hi: number, color: string) {
    const z = new HZoneFill(lo, hi, color)
    z.hidden = !isActive(this.cfg, this.curTf)
    if (this.host) this.host.attachPrimitive(z)
    else this.env.candles.attachPrimitive(z)
    this.zones.push(z)
    return z
  }

  trackBand(fill: BandFill, visFn: () => boolean = () => true) {
    this.bands.push({ fill, visFn })
  }

  line(key: string, spec: Partial<LineSpec> & { tagFn?: () => string } = {}) {
    const { tagFn, ...rest } = spec
    const defW = clampWidth(rest.width ?? this.colorDef(key)?.defaultWidth ?? 1)
    const defS = this.colorDef(key)?.defaultStyle ?? 'solid'
    const priceLabels = priceLabelsEnabled(this.cfg, this.def)
    const idx = this.plot.add({
      color: this.cfg.colors[key],
      width: this.widthOf(key, defW),
      dash: dashFor(this.styleOf(key, defS)) ?? rest.dash,
      visible: plotVisible(this.cfg, key),
      priceLabel: priceLabels,
      tag: tagFn?.(),
      fmt: fmt2,
      ...rest,
      // override explicit rest width/dash with user style overrides when saved
      ...(this.cfg.styles?.[key]?.width ? { width: this.widthOf(key, defW) } : {}),
      ...(this.cfg.styles?.[key]?.style ? { dash: dashFor(this.cfg.styles[key]!.style) } : {}),
    })
    this.specs.push({ idx, key, defaultWidth: defW, defaultStyle: defS, defaultDash: rest.dash, tagFn })
    this.plot.setHidden(!isActive(this.cfg, this.curTf))
    return idx
  }

  setLine(idx: number, data: ArrayLike<number>) {
    this.plot.set(idx, data)
  }

  setHost(data: ArrayLike<number>, ctx: Ctx) {
    if (this.host) syncSeries(this.host, lineData(ctx.times, data), this.hostSync, ctx.incremental)
  }

  /** For hosts that need custom points (MACD histogram colors). */
  setHostPoints(pts: { time: Time }[], ctx: Ctx) {
    if (this.host) syncSeries(this.host, pts, this.hostSync, ctx.incremental)
  }

  guide(price: number): IPriceLine | null {
    if (!this.host) return null
    return this.host.createPriceLine({ price, color: '#3a4256', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false })
  }

  update(_ctx: Ctx) {}

  values(i: number): [string, string, string][] {
    return this.shown
      .filter((x) => plotVisible(this.cfg, x.color))
      .map((x) => [
        x.label,
        (x.fmt ?? fmt2)(this.data[x.key]?.[i - (x.offset ?? 0)] ?? NaN),
        this.cfg.colors[x.color],
      ])
  }

  restyle(tf?: TF) {
    if (tf) this.curTf = tf
    const active = isActive(this.cfg, this.curTf)
    const priceLabels = priceLabelsEnabled(this.cfg, this.def)

    for (const m of this.specs) {
      const s = this.plot.lines[m.idx].spec
      s.color = this.cfg.colors[m.key]
      s.visible = plotVisible(this.cfg, m.key)
      s.width = this.widthOf(m.key, m.defaultWidth)
      s.dash = dashFor(this.styleOf(m.key, m.defaultStyle)) ?? m.defaultDash
      s.priceLabel = priceLabels
      s.tag = m.tagFn?.()
    }
    this.plot.hidden = !active

    for (const z of this.zones) {
      z.hidden = !active
      z.refresh()
    }
    for (const b of this.bands) {
      b.fill.hidden = !active || !b.visFn()
      b.fill.refresh()
    }

    if (this.host && this.hostColor) {
      if (this.hostIsHist) {
        this.host.applyOptions({ visible: active, lastValueVisible: false })
      } else {
        const hostVis = plotVisible(this.cfg, this.hostColor)
        this.host.applyOptions({
          visible: active,
          color: hostVis ? this.cfg.colors[this.hostColor] : 'rgba(0,0,0,0)',
          lineWidth: this.widthOf(this.hostColor, 1),
          lineStyle: lwStyle(this.styleOf(this.hostColor, 'solid')),
          lastValueVisible: active && hostVis && priceLabels,
        })
      }
    }
    this.plot.refresh()
  }

  destroy() {
    for (const z of this.zones) {
      if (this.host) this.host.detachPrimitive(z)
      else this.env.candles.detachPrimitive(z)
    }
    if (this.host) {
      this.host.detachPrimitive(this.plot)
      this.env.chart.removeSeries(this.host)
      this.host = null
    } else {
      this.env.candles.detachPrimitive(this.plot)
    }
  }

  pane(): number {
    return this.host ? this.host.getPane().paneIndex() : 0
  }
}

/** Overlay with a filled band between two lines (Bollinger, Donchian, SMA+BB). */
class Banded extends Lines {
  readonly fill: BandFill

  constructor(
    env: Env,
    cfg: IndicatorConfig,
    def: IndicatorDef,
    shown: Shown[],
    private readonly fillKey: string,
    private readonly fillAlpha: number,
    visFn?: () => boolean,
  ) {
    super(env, cfg, def, 'overlay', shown)
    this.fill = new BandFill({ fillUp: alpha(cfg.colors[fillKey], fillAlpha) })
    env.candles.attachPrimitive(this.fill)
    this.trackBand(this.fill, () => plotVisible(this.cfg, this.fillKey) && (visFn ? visFn() : true))
  }

  restyle(tf?: TF) {
    this.fill.style.fillUp = alpha(this.cfg.colors[this.fillKey], this.fillAlpha)
    super.restyle(tf)
  }

  destroy() {
    this.env.candles.detachPrimitive(this.fill)
    super.destroy()
  }
}

// ---------- presets ----------

const WAVE_KEYS = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'] as const

const wave6ma: IndicatorDef = {
  type: 'wave6ma',
  name: '6-MA Wave Regime',
  shortName: '6-MA Wave',
  group: 'preset',
  place: 'overlay',
  defaultPriceLabels: true,
  params: [
    P('m1', 'MA 1', 10, 1, 5000),
    P('m2', 'MA 2', 20, 1, 5000),
    P('m3', 'MA 3', 200, 1, 5000),
    P('m4', 'MA 4', 600, 1, 5000),
    P('m5', 'MA 5', 1000, 1, 5000),
    P('m6', 'MA 6', 1800, 1, 5000),
  ],
  options: [
    {
      key: 'maType',
      label: 'MA Type',
      kind: 'select',
      value: 'SMA',
      choices: [
        { value: 'SMA', label: 'SMA' },
        { value: 'EMA', label: 'EMA' },
      ],
    },
    SOURCE_OPT,
    ...TF_OPTS,
  ],
  colors: [
    K('m1', 'MA 1 (Fast)', '#e91e63', { defaultWidth: 2 }),
    K('m2', 'MA 2 (Base)', '#e6e9ef', { defaultWidth: 2 }),
    K('m3', 'MA 3 (200)', '#f5a524', { defaultWidth: 2 }),
    K('m4', 'MA 4 (600)', '#ff6d00', { defaultWidth: 2 }),
    K('m5', 'MA 5 (1000)', '#d32f2f', { defaultWidth: 2 }),
    K('m6', 'MA 6 (1800)', '#7f1d1d', { defaultWidth: 3 }),
  ],
  label: (c) => {
    const t = String(c.options?.maType ?? 'SMA')
    const p = WAVE_KEYS.map((k) => c.params[k]).join('/')
    return `6-MA Wave (${t} ${p})${tfSuffix(c)}`
  },
  create(env, cfg) {
    const inst = new Lines(env, cfg, wave6ma, 'overlay', [])
    const idx = WAVE_KEYS.map((k) => inst.line(k, { tagFn: () => `MA ${cfg.params[k]}` }))
    inst.update = (ctx) => {
      const maKind = (cfg.options?.maType === 'EMA' ? 'EMA' : 'SMA') as C.MaKind
      const res = computeMTF(ctx, cfg, (c) => {
        const src = srcOf(c, cfg)
        return Object.fromEntries(WAVE_KEYS.map((k) => [k, C.ma(src, cfg.params[k], maKind)]))
      })
      inst.data = res
      WAVE_KEYS.forEach((k, j) => inst.setLine(idx[j], res[k]))
    }
    inst.values = (i) =>
      WAVE_KEYS.filter((k) => plotVisible(cfg, k)).map((k) => [
        String(cfg.params[k]),
        fmt2(inst.data[k]?.[i] ?? NaN),
        cfg.colors[k],
      ])
    return inst
  },
}

// ---------- overlays ----------

function movingAverage(kind: 'sma' | 'ema'): IndicatorDef {
  const def: IndicatorDef = {
    type: kind,
    name: kind === 'sma' ? 'Simple Moving Average' : 'Exponential Moving Average',
    shortName: kind.toUpperCase(),
    place: 'overlay',
    defaultPriceLabels: true,
    params: [
      P('length', 'Period', kind === 'sma' ? 50 : 20, 1, 5000),
      P('offset', 'Offset', 0, -500, 500),
      {
        ...P('smoothLen', 'Length', 14, 1, 500),
        section: 'SMOOTHING',
        disabledWhen: (o) => !o.smoothType || o.smoothType === 'None',
      },
      {
        ...P('bbMult', 'BB StdDev', 2, 0.1, 10, 0.1),
        section: 'SMOOTHING',
        disabledWhen: (o) => o.smoothType !== 'SMA+BB',
      },
    ],
    options: [
      SOURCE_OPT,
      {
        key: 'smoothType',
        label: 'Type',
        kind: 'select',
        value: 'None',
        section: 'SMOOTHING',
        choices: [
          { value: 'None', label: 'None' },
          { value: 'SMA', label: 'SMA' },
          { value: 'EMA', label: 'EMA' },
          { value: 'SMA+BB', label: 'SMA + Bollinger Bands' },
        ],
      },
      ...TF_OPTS,
    ],
    colors: [
      K('line', 'MA', kind === 'sma' ? '#4c8dff' : '#f5a524', { defaultWidth: 2 }),
      K('smooth', 'Smoothing', kind === 'sma' ? '#f5a524' : '#2ec4b6', { defaultWidth: 1 }),
      K('bb', 'BB Band', '#26a69a', { defaultWidth: 1 }),
    ],
    label: (c) => `${kind.toUpperCase()} ${c.params.length}${tfSuffix(c)}`,
    create(env, cfg) {
      const inst = new Banded(env, cfg, def, [], 'bb', 0.06, () => cfg.options?.smoothType === 'SMA+BB')
      const ln = inst.line('line', { tagFn: () => `${kind.toUpperCase()} ${cfg.params.length}` })
      const sm = inst.line('smooth')
      const up = inst.line('bb')
      const lo = inst.line('bb')
      inst.fill.hidden = cfg.options?.smoothType !== 'SMA+BB'
      inst.update = (ctx) => {
        const off = cfg.params.offset ?? 0
        const st = String(cfg.options?.smoothType ?? 'None')
        const sl = cfg.params.smoothLen ?? 14
        const bm = cfg.params.bbMult ?? 2
        const res = computeMTF(ctx, cfg, (c) => {
          const src = srcOf(c, cfg)
          const raw = (kind === 'sma' ? C.sma : C.ema)(src, cfg.params.length)
          const v = C.shiftSeries(raw, off)
          if (st === 'None') return { v, s: [], u: [], l: [] }
          if (st === 'SMA+BB') {
            const b = C.bollinger(raw, sl, bm)
            return { v, s: C.shiftSeries(b.mid, off), u: C.shiftSeries(b.upper, off), l: C.shiftSeries(b.lower, off) }
          }
          return { v, s: C.shiftSeries(C.ma(raw, sl, st as C.MaKind), off), u: [], l: [] }
        })
        inst.data = res
        inst.setLine(ln, res.v)
        inst.setLine(sm, res.s)
        inst.setLine(up, res.u)
        inst.setLine(lo, res.l)
        inst.fill.set(res.u, res.l)
      }
      inst.values = (i) => {
        const out: [string, string, string][] = []
        if (plotVisible(cfg, 'line')) out.push(['', fmt2(inst.data.v?.[i] ?? NaN), cfg.colors.line])
        if (cfg.options?.smoothType && cfg.options.smoothType !== 'None' && plotVisible(cfg, 'smooth')) {
          out.push(['S', fmt2(inst.data.s?.[i] ?? NaN), cfg.colors.smooth])
        }
        return out
      }
      return inst
    },
  }
  return def
}

const bollinger: IndicatorDef = {
  type: 'bb',
  name: 'Bollinger Bands',
  shortName: 'BB',
  place: 'overlay',
  defaultPriceLabels: true,
  params: [P('length', 'Period', 20), P('mult', 'Deviation', 2, 0.1, 10, 0.1)],
  options: [SOURCE_OPT, ...TF_OPTS],
  colors: [K('mid', 'Middle', '#f5a524'), K('band', 'Band', '#4c8dff')],
  label: (c) => `BB ${c.params.length} ${c.params.mult}${tfSuffix(c)}`,
  create(env, cfg) {
    const inst = new Banded(
      env,
      cfg,
      bollinger,
      [
        { key: 'upper', label: 'U', color: 'band' },
        { key: 'mid', label: 'M', color: 'mid' },
        { key: 'lower', label: 'L', color: 'band' },
      ],
      'band',
      0.06,
    )
    const mid = inst.line('mid')
    const up = inst.line('band')
    const lo = inst.line('band')
    inst.update = (ctx) => {
      const r = computeMTF(ctx, cfg, (c) => C.bollinger(srcOf(c, cfg), cfg.params.length, cfg.params.mult))
      inst.data = r
      inst.setLine(mid, r.mid)
      inst.setLine(up, r.upper)
      inst.setLine(lo, r.lower)
      inst.fill.set(r.upper, r.lower)
    }
    return inst
  },
}

const donchian: IndicatorDef = {
  type: 'donchian',
  name: 'Donchian Channel',
  shortName: 'DC',
  place: 'overlay',
  defaultPriceLabels: true,
  params: [P('length', 'Period', 20)],
  options: [...TF_OPTS],
  colors: [K('band', 'Band', '#2ec4b6'), K('mid', 'Middle', '#7d8590', { defaultStyle: 'dashed' })],
  label: (c) => `DC ${c.params.length}${tfSuffix(c)}`,
  create(env, cfg) {
    const inst = new Banded(
      env,
      cfg,
      donchian,
      [
        { key: 'upper', label: 'U', color: 'band' },
        { key: 'lower', label: 'L', color: 'band' },
      ],
      'band',
      0.05,
    )
    const up = inst.line('band')
    const lo = inst.line('band')
    const mid = inst.line('mid', { dash: DASH })
    inst.update = (ctx) => {
      const r = computeMTF(ctx, cfg, (c) => C.donchian(c.h, c.l, cfg.params.length))
      inst.data = r
      inst.setLine(up, r.upper)
      inst.setLine(lo, r.lower)
      inst.setLine(mid, r.mid)
      inst.fill.set(r.upper, r.lower)
    }
    return inst
  },
}

const vwap: IndicatorDef = {
  type: 'vwap',
  name: 'VWAP (daily, tick volume)',
  shortName: 'VWAP',
  place: 'overlay',
  defaultPriceLabels: true,
  params: [],
  colors: [K('line', 'Line', '#e879f9', { defaultWidth: 2 })],
  label: () => 'VWAP',
  create(env, cfg) {
    const inst = new Lines(env, cfg, vwap, 'overlay', [{ key: 'v', label: '', color: 'line' }])
    const ln = inst.line('line', { tagFn: () => 'VWAP' })
    inst.update = (ctx) => {
      const v = ctx.intraday ? C.vwap(ctx.h, ctx.l, ctx.c, ctx.v, ctx.day) : new Float64Array(ctx.c.length).fill(NaN)
      inst.data = { v }
      inst.setLine(ln, v)
    }
    return inst
  },
}

const supertrend: IndicatorDef = {
  type: 'supertrend',
  name: 'Supertrend',
  shortName: 'Supertrend',
  place: 'overlay',
  defaultPriceLabels: true,
  params: [P('length', 'ATR period', 10), P('mult', 'Multiplier', 3, 0.1, 20, 0.1)],
  options: [...TF_OPTS],
  colors: [
    K('up', 'Up', '#26a69a', { defaultWidth: 2 }),
    K('down', 'Down', '#ef5350', { line: false, toggleable: false }),
  ],
  label: (c) => `Supertrend ${c.params.length} ${c.params.mult}${tfSuffix(c)}`,
  create(env, cfg) {
    let dir: ArrayLike<number> = new Int8Array(0)
    const inst = new Lines(env, cfg, supertrend, 'overlay', [])
    const ln = inst.line('up', { width: 2, colorAt: (i) => (dir[i] === -1 ? cfg.colors.down : cfg.colors.up) })
    inst.update = (ctx) => {
      const r = computeMTF(ctx, cfg, (c) => C.supertrend(c.h, c.l, c.c, cfg.params.length, cfg.params.mult))
      dir = r.dir
      inst.data = { v: r.line }
      inst.setLine(ln, r.line)
    }
    inst.values = (i) => [['', fmt2(inst.data.v?.[i] ?? NaN), dir[i] === -1 ? cfg.colors.down : cfg.colors.up]]
    return inst
  },
}

const ichimoku: IndicatorDef = {
  type: 'ichimoku',
  name: 'Ichimoku Cloud',
  shortName: 'Ichimoku',
  place: 'overlay',
  defaultPriceLabels: false,
  params: [P('conv', 'Tenkan', 9), P('base', 'Kijun', 26), P('spanB', 'Senkou B', 52), P('disp', 'Displacement', 26)],
  options: [...TF_OPTS],
  colors: [
    K('tenkan', 'Tenkan', '#4c8dff'),
    K('kijun', 'Kijun', '#ef5350'),
    K('lagging', 'Chikou', '#a78bfa'),
    K('cloudUp', 'Cloud up', '#26a69a', { line: false }),
    K('cloudDown', 'Cloud down', '#ef5350', { line: false, toggleable: false }),
  ],
  label: (c) => `Ichimoku ${c.params.conv} ${c.params.base} ${c.params.spanB} ${c.params.disp}${tfSuffix(c)}`,
  create(env, cfg) {
    const style = () => ({
      fillUp: alpha(cfg.colors.cloudUp, 0.12),
      fillDown: alpha(cfg.colors.cloudDown, 0.12),
      lineA: alpha(cfg.colors.cloudUp, 0.8),
      lineB: alpha(cfg.colors.cloudDown, 0.8),
    })
    const cloud = new BandFill(style())
    cloud.autoscale = true
    env.candles.attachPrimitive(cloud)
    const inst = new Lines(env, cfg, ichimoku, 'overlay', [])
    inst.trackBand(cloud, () => plotVisible(cfg, 'cloudUp'))
    const tenkan = inst.line('tenkan')
    const kijun = inst.line('kijun')
    const lagging = inst.line('lagging')
    const off = () => cfg.params.disp - 1
    inst.update = (ctx) => {
      const r = computeMTF(ctx, cfg, (c) => C.ichimoku(c.h, c.l, c.c, cfg.params.conv, cfg.params.base, cfg.params.spanB))
      inst.data = r
      inst.setLine(tenkan, r.tenkan)
      inst.setLine(kijun, r.kijun)
      inst.plot.lines[lagging].spec.offset = -off()
      inst.setLine(lagging, r.lagging)
      cloud.set(r.spanA, r.spanB, off())
    }
    inst.values = (i) => [
      ['T', fmt2(inst.data.tenkan?.[i] ?? NaN), cfg.colors.tenkan],
      ['K', fmt2(inst.data.kijun?.[i] ?? NaN), cfg.colors.kijun],
      ['A', fmt2(inst.data.spanA?.[i - off()] ?? NaN), cfg.colors.cloudUp],
      ['B', fmt2(inst.data.spanB?.[i - off()] ?? NaN), cfg.colors.cloudDown],
    ]
    const baseRestyle = inst.restyle.bind(inst)
    inst.restyle = (tf?: TF) => {
      baseRestyle(tf)
      cloud.style = style()
      cloud.refresh()
    }
    const baseDestroy = inst.destroy.bind(inst)
    inst.destroy = () => {
      env.candles.detachPrimitive(cloud)
      baseDestroy()
    }
    return inst
  },
}

const PIVOT_KEYS = ['r3', 'r2', 'r1', 'p', 's1', 's2', 's3'] as const

const pivotsDef: IndicatorDef = {
  type: 'pivots',
  name: 'Daily Pivot Points (classic)',
  shortName: 'Pivots',
  place: 'overlay',
  defaultPriceLabels: false,
  params: [],
  colors: [
    K('p', 'Pivot', '#f5a524'),
    K('r', 'Resistance', '#ef5350', { defaultStyle: 'dotted' }),
    K('s', 'Support', '#26a69a', { defaultStyle: 'dotted' }),
  ],
  label: () => 'Daily pivots',
  create(env, cfg) {
    const inst = new Lines(env, cfg, pivotsDef, 'overlay', [
      { key: 'r1', label: 'R1', color: 'r' },
      { key: 'p', label: 'P', color: 'p' },
      { key: 's1', label: 'S1', color: 's' },
    ])
    inst.plot.autoscale = false
    const idx = PIVOT_KEYS.map((k) => inst.line(k === 'p' ? 'p' : k[0], { step: true, dash: k === 'p' ? undefined : DOT }))
    inst.update = (ctx) => {
      const r = ctx.intraday ? C.pivots(ctx.h, ctx.l, ctx.c, ctx.day) : null
      inst.data = r ?? {}
      PIVOT_KEYS.forEach((k, j) => inst.setLine(idx[j], r ? r[k] : []))
    }
    return inst
  },
}

const sessions: IndicatorDef = {
  type: 'sessions',
  name: 'Market sessions (Asia, London, New York)',
  shortName: 'Sessions',
  place: 'overlay',
  defaultPriceLabels: false,
  params: [],
  colors: [],
  label: () => 'Sessions: Asia · London · NY',
  create(env, cfg) {
    const shade = new SessionShade()
    shade.hidden = !isActive(cfg, 'M15')
    env.candles.attachPrimitive(shade)
    let curTf: TF = 'M15'
    return {
      update(ctx: Ctx) {
        curTf = ctx.tf
        shade.hidden = !isActive(cfg, curTf)
        shade.set(ctx.tfSec <= 3600 ? ctx.rawTimes : [])
      },
      values: () => [
        ['Asia', '', '#4c8dff'],
        ['London', '', '#2ec4b6'],
        ['NY', '', '#f5a524'],
      ],
      restyle(tf?: TF) {
        if (tf) curTf = tf
        shade.hidden = !isActive(cfg, curTf)
        shade.refresh()
      },
      destroy() {
        env.candles.detachPrimitive(shade)
      },
      pane: () => 0,
    }
  },
}

// ---------- panes ----------

const range0to100 = () => ({ priceRange: { minValue: 0, maxValue: 100 } })

function oscillator(
  def: Omit<IndicatorDef, 'create' | 'place'>,
  compute: (ctx: Ctx, cfg: IndicatorConfig) => Record<string, ArrayLike<number>>,
  shown: Shown[],
  opts: { bounded?: boolean; guides?: number[]; zone?: [number, number, string]; volumeFormat?: boolean } = {},
): IndicatorDef {
  const full: IndicatorDef = {
    ...def,
    defaultPriceLabels: true,
    place: 'pane',
    create(env, cfg) {
      const inst = new Lines(env, cfg, full, 'pane', shown)
      const [first, ...rest] = shown
      inst.hostLine(first.color, {
        ...(opts.bounded ? { autoscaleInfoProvider: range0to100 } : {}),
        ...(opts.volumeFormat ? { priceFormat: { type: 'volume' } } : {}),
      })
      const extra = rest.map((s) => inst.line(s.color))
      if (opts.zone) inst.bandZone(opts.zone[0], opts.zone[1], opts.zone[2])
      for (const g of opts.guides ?? []) inst.guide(g)
      inst.update = (ctx) => {
        inst.data = computeMTF(ctx, cfg, (c) => compute(c, cfg))
        inst.setHost(inst.data[first.key], ctx)
        rest.forEach((s, j) => inst.setLine(extra[j], inst.data[s.key]))
      }
      return inst
    },
  }
  return full
}

const stochRsiDef = oscillator(
  {
    type: 'stochrsi',
    name: 'Stochastic RSI',
    shortName: 'Stoch RSI',
    params: [P('k', 'K', 3), P('d', 'D', 3), P('rsiLen', 'RSI Length', 14), P('stochLen', 'Stochastic Length', 14)],
    options: [{ ...SOURCE_OPT, label: 'RSI Source' }, ...TF_OPTS],
    colors: [K('k', '%K', '#2962ff', { defaultWidth: 2 }), K('d', '%D', '#ff6d00')],
    label: (c) => `Stoch RSI ${c.params.k} ${c.params.d} ${c.params.rsiLen} ${c.params.stochLen}${tfSuffix(c)}`,
  },
  (ctx, cfg) => C.stochRsi(srcOf(ctx, cfg), cfg.params.rsiLen, cfg.params.stochLen, cfg.params.k, cfg.params.d),
  [
    { key: 'k', label: 'K', color: 'k' },
    { key: 'd', label: 'D', color: 'd' },
  ],
  { bounded: true, guides: [80, 50, 20], zone: [20, 80, 'rgba(41,98,255,0.08)'] },
)

const rsiDef = oscillator(
  {
    type: 'rsi',
    name: 'Relative Strength Index',
    shortName: 'RSI',
    params: [P('length', 'Period', 14)],
    options: [SOURCE_OPT, ...TF_OPTS],
    colors: [K('line', 'Line', '#a78bfa', { defaultWidth: 2 })],
    label: (c) => `RSI ${c.params.length}${tfSuffix(c)}`,
  },
  (ctx, cfg) => ({ v: C.rsi(srcOf(ctx, cfg), cfg.params.length) }),
  [{ key: 'v', label: '', color: 'line' }],
  { bounded: true, guides: [70, 50, 30], zone: [30, 70, 'rgba(167,139,250,0.08)'] },
)

const stochDef = oscillator(
  {
    type: 'stoch',
    name: 'Stochastic',
    shortName: 'Stoch',
    params: [P('k', '%K', 14), P('smooth', 'Smooth %K', 3), P('d', '%D', 3)],
    options: [...TF_OPTS],
    colors: [K('k', '%K', '#4c8dff'), K('d', '%D', '#f5a524')],
    label: (c) => `Stoch ${c.params.k} ${c.params.smooth} ${c.params.d}${tfSuffix(c)}`,
  },
  (ctx, cfg) => C.stochastic(ctx.h, ctx.l, ctx.c, cfg.params.k, cfg.params.smooth, cfg.params.d),
  [
    { key: 'k', label: 'K', color: 'k' },
    { key: 'd', label: 'D', color: 'd' },
  ],
  { bounded: true, guides: [80, 20], zone: [20, 80, 'rgba(76,141,255,0.08)'] },
)

const atrDef = oscillator(
  {
    type: 'atr',
    name: 'Average True Range',
    shortName: 'ATR',
    params: [P('length', 'Period', 14)],
    options: [...TF_OPTS],
    colors: [K('line', 'Line', '#ef5350')],
    label: (c) => `ATR ${c.params.length}${tfSuffix(c)}`,
  },
  (ctx, cfg) => ({ v: C.atr(ctx.h, ctx.l, ctx.c, cfg.params.length) }),
  [{ key: 'v', label: '', color: 'line' }],
)

const obvDef = oscillator(
  {
    type: 'obv',
    name: 'On Balance Volume (tick volume)',
    shortName: 'OBV',
    params: [],
    colors: [K('line', 'Line', '#2ec4b6')],
    label: () => 'OBV',
  },
  (ctx) => ({ v: C.obv(ctx.c, ctx.v) }),
  [{ key: 'v', label: '', color: 'line', fmt: fmtInt }],
  { volumeFormat: true },
)

const mfiDef = oscillator(
  {
    type: 'mfi',
    name: 'Money Flow Index (tick volume)',
    shortName: 'MFI',
    params: [P('length', 'Period', 14)],
    options: [...TF_OPTS],
    colors: [K('line', 'Line', '#e879f9')],
    label: (c) => `MFI ${c.params.length}${tfSuffix(c)}`,
  },
  (ctx, cfg) => ({ v: C.mfi(ctx.h, ctx.l, ctx.c, ctx.v, cfg.params.length) }),
  [{ key: 'v', label: '', color: 'line' }],
  { bounded: true, guides: [80, 20], zone: [20, 80, 'rgba(232,121,249,0.08)'] },
)

const macdDef: IndicatorDef = {
  type: 'macd',
  name: 'MACD',
  shortName: 'MACD',
  place: 'pane',
  defaultPriceLabels: true,
  params: [P('fast', 'Fast length', 12), P('slow', 'Slow length', 26), P('signal', 'Signal length', 9)],
  options: [
    SOURCE_OPT,
    {
      key: 'oscMa',
      label: 'Oscillator MA type',
      kind: 'select',
      value: 'EMA',
      choices: [
        { value: 'EMA', label: 'EMA' },
        { value: 'SMA', label: 'SMA' },
      ],
    },
    {
      key: 'sigMa',
      label: 'Signal MA type',
      kind: 'select',
      value: 'EMA',
      choices: [
        { value: 'EMA', label: 'EMA' },
        { value: 'SMA', label: 'SMA' },
      ],
    },
    ...TF_OPTS,
  ],
  colors: [
    K('macd', 'MACD', '#2962ff', { defaultWidth: 2 }),
    K('signal', 'Signal', '#ff6d00'),
    K('upGrow', 'Histogram + Grow', '#26a69a', { line: false }),
    K('upFall', 'Histogram + Fall', '#b2dfdb', { line: false, toggleable: false }),
    K('downGrow', 'Histogram − Grow', '#ff5252', { line: false, toggleable: false }),
    K('downFall', 'Histogram − Fall', '#ffcdd2', { line: false, toggleable: false }),
  ],
  label: (c) => `MACD ${c.params.fast} ${c.params.slow} ${c.params.signal}${tfSuffix(c)}`,
  create(env, cfg) {
    const inst = new Lines(env, cfg, macdDef, 'pane', [])
    inst.hostHistogram('upGrow')
    inst.guide(0)
    const line = inst.line('macd')
    const sig = inst.line('signal')
    inst.update = (ctx) => {
      const oscMa = (cfg.options?.oscMa === 'SMA' ? 'SMA' : 'EMA') as C.MaKind
      const sigMa = (cfg.options?.sigMa === 'SMA' ? 'SMA' : 'EMA') as C.MaKind
      const r = computeMTF(ctx, cfg, (c) => C.macd(srcOf(c, cfg), cfg.params.fast, cfg.params.slow, cfg.params.signal, oscMa, sigMa))
      inst.data = { line: r.line, signal: r.signal, hist: r.hist }
      const showHist = plotVisible(cfg, 'upGrow')
      const upGrow = cfg.colors.upGrow ?? '#26a69a'
      const upFall = cfg.colors.upFall ?? '#b2dfdb'
      const downGrow = cfg.colors.downGrow ?? '#ff5252'
      const downFall = cfg.colors.downFall ?? '#ffcdd2'
      const hist = []
      for (let i = 0; i < r.hist.length; i++) {
        const v = r.hist[i]
        if (!Number.isFinite(v)) continue
        const prev = i > 0 ? r.hist[i - 1] : NaN
        const col = v >= 0 ? (!Number.isFinite(prev) || v >= prev ? upGrow : upFall) : !Number.isFinite(prev) || v <= prev ? downGrow : downFall
        hist.push({ time: ctx.times[i], value: v, color: showHist ? alpha(col, 0.78) : 'rgba(0,0,0,0)' })
      }
      inst.setHostPoints(hist, ctx)
      inst.setLine(line, r.line)
      inst.setLine(sig, r.signal)
    }
    inst.values = (i) => {
      const h = inst.data.hist?.[i] ?? NaN
      const hCol = Number.isFinite(h) && h < 0 ? cfg.colors.downGrow : cfg.colors.upGrow
      return [
        ['H', fmt2(h), hCol],
        ['MACD', fmt2(inst.data.line?.[i] ?? NaN), cfg.colors.macd],
        ['S', fmt2(inst.data.signal?.[i] ?? NaN), cfg.colors.signal],
      ]
    }
    return inst
  },
}

export const INDICATORS: IndicatorDef[] = [
  wave6ma,
  movingAverage('ema'),
  movingAverage('sma'),
  bollinger,
  vwap,
  supertrend,
  ichimoku,
  donchian,
  pivotsDef,
  sessions,
  stochRsiDef,
  rsiDef,
  macdDef,
  stochDef,
  atrDef,
  obvDef,
  mfiDef,
]

export const INDICATOR_BY_TYPE = Object.fromEntries(INDICATORS.map((d) => [d.type, d]))

export function defaultConfig(def: IndicatorDef): IndicatorConfig {
  const styles: Record<string, PlotStyle> = {}
  for (const c of def.colors) {
    styles[c.key] = {
      visible: true,
      width: c.defaultWidth ?? 1,
      style: c.defaultStyle ?? 'solid',
    }
  }
  const options: Record<string, string | boolean> = {}
  for (const o of def.options ?? []) options[o.key] = o.value
  const visibility: Partial<Record<TF, boolean>> = {}
  for (const tf of TIMEFRAMES) visibility[tf] = true
  return {
    id: crypto.randomUUID(),
    type: def.type,
    params: Object.fromEntries(def.params.map((p) => [p.key, p.value])),
    colors: Object.fromEntries(def.colors.map((c) => [c.key, c.value])),
    hidden: false,
    options,
    styles,
    output: {
      priceScaleLabels: def.defaultPriceLabels ?? true,
      statusValues: true,
      statusInputs: true,
    },
    visibility,
  }
}

export function normalizeConfig(cfg: IndicatorConfig): IndicatorConfig | null {
  const def = INDICATOR_BY_TYPE[cfg.type]
  if (!def) return null
  const base = defaultConfig(def)
  const rawColors: Record<string, string> = { ...(cfg.colors ?? {}) }
  if (cfg.type === 'macd') {
    if (rawColors.up && !rawColors.upGrow) rawColors.upGrow = rawColors.up
    if (rawColors.down && !rawColors.downGrow) rawColors.downGrow = rawColors.down
    delete rawColors.up
    delete rawColors.down
  }
  const styles: Record<string, PlotStyle> = { ...base.styles }
  for (const [k, s] of Object.entries(cfg.styles ?? {})) {
    styles[k] = { ...styles[k], ...s }
  }
  return {
    ...base,
    ...cfg,
    hidden: Boolean(cfg.hidden),
    params: { ...base.params, ...(cfg.params ?? {}) },
    colors: { ...base.colors, ...rawColors },
    options: { ...base.options, ...(cfg.options ?? {}) },
    styles,
    output: { ...base.output, ...(cfg.output ?? {}) },
    visibility: { ...base.visibility, ...(cfg.visibility ?? {}) },
  }
}
