import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  createChart,
  createSeriesMarkers,
  createTextWatermark,
  type AutoscaleInfo,
  type CandlestickData,
  type HistogramData,
  type Logical,
  type LogicalRange,
  type MouseEventParams,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import './style.css'
import './workspace.css'
import { LineLook, type LineLabel } from './linelook'
import './lineeditor.css'
import { mountLogos, setFavicon } from './shared/brand'

mountLogos()
setFavicon()

// old links: the duel lobby has its own page now
{
  const q = new URLSearchParams(location.search)
  if (q.get('duel')) location.replace(`/duel.html?code=${encodeURIComponent(q.get('duel')!)}`)
  else if (q.get('open') === 'duel') location.replace('/duel.html')
}
import { AccountUI } from './account'
import type { BacktestUI } from './backtest/ui'
import { DuelUI, type DuelLine, type DuelMarker, type LineField } from './duel'
import type { BtTrade } from './backtest/run'
import { SeriesStore, TIMEFRAMES, dataSpan, loadManifest, loadRange, loadSymbols, type Bar, type Manifest, type SymbolInfo, type TF } from './data'
import { ChartSettingsDialog, alpha, applyLook, loadLook, saveLook } from './chartsettings'
import { ChartTypes, KINDS } from './charttype'
import { openMenu, type MenuItem } from './ctxmenu'
import { DrawingLayer, type Drawing } from './drawings'
import { askClear, DrawTools, magnetLabel } from './drawtools'
import { ask, askDate, askText } from './shared/ask'
import { DEFAULT_CONFIG } from './engine/account'
import { IndicatorManager } from './indicators/manager'
import type { IndicatorConfig } from './indicators/registry'
import { Replay, floorIndex, type ReplaySession } from './replay'
import { ZONES, d1DisplayTime, formatWall, makeShifter, parseZoned, toInputValue } from './time'
import { TradeUI, toast } from './trade'
import { current, digits, px, setCurrent, setDigitsOverride } from './current'
import { LineEditor } from './lineeditor'
import { Workspace, isPhone } from './workspace'
import type { Mq5Dock, Mq5ReviewUI, Mq5Trade, Mq5TradeOverlay } from './mq5review'

// ---------- persisted settings ----------

// gold keeps the original keys, so earlier drawings and replay sessions stay
const SYM_SUFFIX = current().symbol === 'XAUUSD' ? '' : `.${current().symbol}`
const KEY = {
  zone: 'rc.v1.zone',
  drawings: `rc.v1.drawings${SYM_SUFFIX}`,
  indicators: 'rc.v1.indicators',
  chipsCollapsed: 'rc.v1.chipsCollapsed',
  replay: `rc.v1.replay${SYM_SUFFIX}`,
  speed: 'rc.v1.replaySpeed',
}

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

function save(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable: settings just won't persist */
  }
}

// ---------- DOM ----------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
/** phones and tablets: no right-click, no hover, no keyboard shortcuts */
const TOUCH = matchMedia('(pointer: coarse)').matches
const chartEl = $('chart')
const chartWrap = chartEl.parentElement as HTMLElement
const legendEl = $('legend')
const overlayEl = $('overlay')
const statusEl = $('status')
const statusInfo = document.createElement('span')
const attribution = document.createElement('a')
attribution.href = 'https://www.tradingview.com/'
attribution.target = '_blank'
attribution.rel = 'noopener'
attribution.textContent = 'Chart: TradingView Lightweight Charts™'
attribution.className = 'attribution'
const saveState = Object.assign(document.createElement('button'), { type: 'button', className: 'lnk', hidden: true })
const keysBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'lnk keys-btn', textContent: 'Shortcuts ?' })
statusEl.append(statusInfo, saveState, keysBtn, attribution)
const tfsEl = $('tfs')
const zoneEl = $<HTMLSelectElement>('zone')
const gotoForm = $<HTMLFormElement>('goto')
const gotoInput = $<HTMLInputElement>('goto-input')
const replayBtn = $<HTMLButtonElement>('replay-btn')
const replayBar = $('replay-bar')
const pickBar = $('pick-bar')
const pickLine = $('pick-line')
const pickMark = $('pick-mark')
const pickDim = $('pick-dim')
const pickMsg = $('pick-msg')
const pickStartBtn = pickBar.querySelector<HTMLButtonElement>('[data-p="start"]')!
/** how the replay start was last chosen; the main replay-bar button repeats it */
type StartMode = 'bar' | 'date' | 'first' | 'random'
const START_LABEL: Record<StartMode, string> = { bar: 'Select bar', date: 'Select date', first: 'First available date', random: 'Select random bar' }
/** icon paths per mode (16 x 16): bar |<-, calendar, first |<<, dice */
const START_ICON: Record<StartMode, string> = {
  bar: '<path d="M3 2.5v11M14 8H6.5M9.5 5L6.5 8l3 3" />',
  date: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />',
  first: '<path d="M3 2.5v11M13.5 4L9 8l4.5 4M9.5 4L5 8l4.5 4" />',
  random: '<rect x="2.5" y="2.5" width="11" height="11" rx="2.5" /><circle cx="5.8" cy="5.8" r=".9" /><circle cx="10.2" cy="10.2" r=".9" /><circle cx="8" cy="8" r=".9" />',
}
const showStartMode = (m: StartMode) => {
  replayBar.querySelector('[data-o="pick-label"]')!.textContent = START_LABEL[m]
  replayBar.querySelector('[data-o="pick-icon"]')!.innerHTML = START_ICON[m]
  replayBar.querySelector('[data-r="pick"]')!.setAttribute('title', m === 'bar' ? 'Select bar: click or drag on the chart to choose the start' : START_LABEL[m])
}
let startMode: StartMode = (['bar', 'date', 'first', 'random'] as const).find((m) => m === localStorage.getItem('rc.replayStart')) ?? 'bar'
showStartMode(startMode)
const tradeEl = $('trade')
const viewBtn = $<HTMLButtonElement>('view-btn')
const modeSel = $<HTMLSelectElement>('mode-sel')
const tfSel = $<HTMLSelectElement>('tf-sel')
const btEl = $('bt')
const mq5El = $('mq5')
const mq5MiniEl = $('mq5-mini')

const css = getComputedStyle(document.documentElement)
const color = (name: string) => css.getPropertyValue(name).trim()

// ---------- state ----------

let manifest: Manifest
let store: SeriesStore
/** every visit (and every duel round) starts on M15 */
const START_TF: TF = 'M15'
let tf: TF = START_TF
let zone = load<string>(KEY.zone, 'Asia/Jakarta')
if (!ZONES.some((z) => z.id === zone)) zone = 'UTC'
let shift = makeShifter(zone)
let busy = false

let replay: Replay | null = null
let picking = false
/** replay start being chosen: open time of the last candle that stays visible (null = not chosen yet) */
let pickTime: number | null = null
let pickDragging = false
/** x of the candle under the cursor while choosing a start: the dimmed future follows it */
let pickHoverX: number | null = null
let playing = false
let speed = load<number>(KEY.speed, 5)
/** bars currently on the chart (all loaded bars, or the replay-visible part) and their chart times */
let shown: Bar[] = []
let shownTimes: Time[] = []

/** duel mode: normalised bars per timeframe (null outside a duel) */
let duelBars: Record<TF, Bar[]> | null = null
let duelHard = false
const hideDate = () => !!replay?.hideDate || !!duelBars
const hideTime = () => !!duelBars && duelHard
const displayTime = (t: number) => (tf === 'D1' ? d1DisplayTime(t) : shift(t))

// ---------- chart ----------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')

const chart = createChart(chartEl, {
  autoSize: true,
  layout: {
    background: { type: ColorType.Solid, color: color('--s0') },
    textColor: color('--t2'),
    fontFamily: "'Archivo', ui-sans-serif, system-ui, 'Segoe UI', sans-serif",
    panes: { separatorColor: color('--line') },
    // Logo hidden; TradingView attribution is in the status bar instead (Apache-2.0 NOTICE).
    attributionLogo: false,
  },
  grid: {
    vertLines: { color: '#141924' },
    horzLines: { color: '#141924' },
  },
  crosshair: { mode: CrosshairMode.Normal },
  rightPriceScale: { borderColor: color('--line') },
  timeScale: {
    borderColor: color('--line'),
    timeVisible: true,
    secondsVisible: false,
    rightOffset: 10,
    // chart times are wall-clock seconds "as if UTC"; dates can be hidden for replay practice
    tickMarkFormatter: (time: Time, type: TickMarkType) => {
      const d = new Date((time as number) * 1000)
      if (type === TickMarkType.Time || type === TickMarkType.TimeWithSeconds) return hideTime() ? '' : `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
      if (hideDate()) return ''
      if (type === TickMarkType.Year) return String(d.getUTCFullYear())
      if (type === TickMarkType.Month) return MONTHS[d.getUTCMonth()]
      return String(d.getUTCDate())
    },
  },
  localization: {
    timeFormatter: (time: Time) => {
      const wall = time as number
      if (hideTime()) return ''
      if (hideDate()) return tf === 'D1' ? '' : formatWall(wall).slice(11)
      return formatWall(wall, tf !== 'D1')
    },
  },
})

const candles = chart.addSeries(CandlestickSeries, {
  upColor: color('--up'),
  downColor: color('--down'),
  wickUpColor: color('--up'),
  wickDownColor: color('--down'),
  borderVisible: false,
  priceFormat: { type: 'price', precision: current().digits, minMove: 10 ** -current().digits },
  // replaced by explicit Bid/Ask lines below
  priceLineVisible: false,
  lastValueVisible: false,
})

// MT5 candles are Bid prices; Ask = Bid + spread.
const ASK_COLOR = '#4c8dff'
const bidLine = candles.createPriceLine({
  price: 0,
  color: color('--up'),
  lineWidth: 1,
  lineStyle: LineStyle.Dotted,
  axisLabelVisible: false,
  title: 'Bid',
})
const askLine = candles.createPriceLine({
  price: 0,
  color: ASK_COLOR,
  lineWidth: 1,
  lineStyle: LineStyle.Dotted,
  axisLabelVisible: false,
  title: 'Ask',
})

const volume = chart.addSeries(
  HistogramSeries,
  { priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false },
  1,
)
chart.panes()[0].setStretchFactor(4)
chart.panes()[1].setStretchFactor(1)
const types = new ChartTypes(chart, candles, current().digits)

// ---------- chart look (settings dialog) ----------
let look = loadLook()
const watermark = createTextWatermark(chart.panes()[0], { visible: false, horzAlign: 'center', vertAlign: 'center', lines: [] })
function updateWatermark() {
  const c = alpha(look.textColor, 0.14)
  watermark.applyOptions({
    visible: look.watermark,
    lines: [
      { text: duelBars ? 'DUEL' : current().symbol, color: c, fontSize: 56, fontStyle: 'bold' },
      { text: tf, color: c, fontSize: 28 },
    ],
  })
}
function setLook(l: typeof look) {
  look = l
  applyLook(chart, candles, volume, look)
  types.apply(look)
  syncTypeBtn()
  // an empty volume pane would keep its height: shrink it instead
  chart.panes()[1]?.setStretchFactor(look.volume ? 1 : 0.0001)
  updateWatermark()
  updateQuoteLines()
  if (shown.length) render()
}
/** the toolbar button shows the current chart type, like TradingView */
function syncTypeBtn() {
  const k = KINDS.find((x) => x.id === look.candle) ?? KINDS[1]
  const b = $('type-btn')
  b.title = `Chart type: ${k.label}`
  b.setAttribute('aria-label', `Chart type: ${k.label}`)
  b.querySelector('path')!.setAttribute('d', k.icon)
}
syncTypeBtn()
$('type-btn').addEventListener('click', (e) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  openMenu(
    r.left,
    r.bottom + 4,
    KINDS.map((k) => ({
      label: k.label,
      hint: k.id === look.candle ? 'on' : '',
      act: () => {
        if (k.id === look.candle) return
        setLook({ ...look, candle: k.id })
        saveLook(look)
      },
    })),
  )
})
const lookDialog = new ChartSettingsDialog(look, setLook)
const openChartSettings = () => lookDialog.open(look)
applyLook(chart, candles, volume, look)
types.apply(look)
if (!look.volume) chart.panes()[1]?.setStretchFactor(0.0001)

const drawings = new DrawingLayer(
  {
    toLogical: (t) => (store ? store.indexOfTime(t) : 0),
    toTime: (l) => (store ? store.timeOfIndex(l) : 0),
    // magnet: the candle as drawn (in replay the last one is still forming)
    bar: (l) => shown[l] ?? null,
    bars: () => shown,
    formatTime: (t) => toInputValue(shift(t)).replace('T', ' ').slice(2),
  },
  chartEl,
)
candles.attachPrimitive(drawings)
drawings.load(load<Drawing[]>(KEY.drawings, []))
drawings.onChange = () => save(KEY.drawings, drawings.drawings)
const drawTools = new DrawTools($('tools'), chartWrap, drawings, {
  toInput: (t) => toInputValue(shift(t)),
  fromInput: (v) => parseZoned(v, zone),
  timeframes: TIMEFRAMES,
})

const indicators = new IndicatorManager({ chart, candles }, $('chips'), $('pane-chips'), $<HTMLDialogElement>('ind-dialog'))
indicators.onSave = (list) => save(KEY.indicators, list)
indicators.collapsed = load<boolean>(KEY.chipsCollapsed, false)
indicators.onCollapse = (c) => save(KEY.chipsCollapsed, c)

const ws = new Workspace(() => {
  if (typeof trade !== 'undefined' && replay) trade.refresh()
})

let duel!: DuelUI
const lineEditor = new LineEditor({
  host: chartWrap,
  chartEl,
  chart,
  series: candles,
  getTarget: () => (duel?.active ? duel.editTarget() : replay ? trade.editTarget() : null),
  digits,
  onModeChange: () => {
    if (duel?.active) duel.refreshLines()
    if (replay) trade.refreshLines()
  },
})

window.addEventListener(
  'keydown',
  (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
      if (lineEditor.undo()) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
  },
  true,
)

const trade = new TradeUI({
  root: tradeEl,
  dock: $('dock'),
  sheet: $('msheet'),
  quick: $('replay-quick'),
  onAdjust: () => ws.sheet(''),
  onPlaced: () => ws.sheet(''),
  onTab: () => {
    replayHelp.hidden = true
    ws.toggleDock(true)
  },
  onGo: (t) => {
    ws.sheet('')
    void goTo(t)
  },
  editor: lineEditor,
  pickPrice: async (label) => {
    const p = await pickChartPrice(label)
    return p === null ? null : { price: p, ...lastPickTap }
  },
  chartHost: chartWrap,
  chart,
  candles,
  chartTimeOf: (t) => {
    const i = floorIndex(shown, t)
    return i < 0 ? null : (shownTimes[i] ?? null)
  },
  onChange: () => {
    updateQuoteLines()
    saveSession()
  },
  journal: {
    has: (t) => account.isJournaled(t),
    open: (t) => {
      const risk = t.sl === null || !replay ? 0 : -replay.account.pnl(t.side, t.entry, t.sl, t.lots)
      void account.openEntry({
        source: 'replay',
        replayId: replay?.serverId ?? null,
        trade: { ...t, r: risk > 0 ? t.pnl / risk : null },
        shot: chartShot,
      })
    },
  },
})

ws.bindDock()
keysBtn.addEventListener('click', () => ws.shortcuts())

// ---------- account + journal (F5) ----------

/** Chart picture for the journal: WebP, scaled down if large. */
function chartShot(): Promise<Blob | null> {
  const src = chart.takeScreenshot()
  const scale = Math.min(1, 1400 / src.width)
  const c = document.createElement('canvas')
  c.width = Math.round(src.width * scale)
  c.height = Math.round(src.height * scale)
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
  return new Promise((res) => c.toBlob((b) => res(b), 'image/webp', 0.82))
}

const account = new AccountUI({
  button: $<HTMLButtonElement>('acct-btn'),
  dialog: $<HTMLDialogElement>('acct-dialog'),
  entryDialog: $<HTMLDialogElement>('jr-dialog'),
  zone: () => zone,
  onLoadReplay: (session) => {
    closeDevPanels()
    const s = session as ReplaySession
    const sym = s.symbol ?? 'XAUUSD'
    if (sym !== current().symbol) {
      // another pair: store it as that pair's session and open the chart on it
      setCurrent(sym)
      save(sym === 'XAUUSD' ? 'rc.v1.replay' : `rc.v1.replay.${sym}`, s)
      sessionStorage.setItem('rc.resumeReplay', '1')
      location.reload()
      return
    }
    void startReplay(s.cursorTime, s)
  },
  onUseBacktest: (b, asCompare) => {
    void setBacktest(true).then(() => bt?.loadSaved(b as never, asCompare))
  },
  onJournalChange: () => trade.invalidate(),
})

async function saveReplayToAccount() {
  if (!replay) return
  stopPlay()
  const label = formatWall(shift(replay.startTime))
  try {
    const r = await account.saveReplay(replay.session(), `Replay ${label}`)
    if (r && replay) {
      replay.serverId = r.id
      replay.name = r.name
      saveSession(true)
      savedAt = formatWall(shift(Math.floor(Date.now() / 1000))).slice(11, 16)
      syncSaveState()
    }
  } catch (err) {
    toast((err as Error).message, 'bad')
  }
}

/** when this replay last went to the account (the browser keeps its own copy all the time) */
let savedAt = ''
function syncSaveState() {
  saveState.hidden = !replay
  saveState.textContent = savedAt ? `Saved ${savedAt}` : account.user ? 'Save session' : 'Not saved: sign in'
  saveState.title = 'This browser keeps the session by itself. Saving it to your account brings it to other devices.'
}
saveState.addEventListener('click', () => void saveReplayToAccount())

// ---------- backtest and MT5 review: dev tools, not part of the production build ----------

let mq5Overlay: Mq5TradeOverlay | null = null
let mq5Mod: typeof import('./mq5review') | null = null
const devBtn = (id: string, label: string, title: string) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', id, title, className: 'it', textContent: label })
  b.setAttribute('aria-pressed', 'false')
  $('cs-btn').after(b)
  return b
}
const mq5Btn = import.meta.env.DEV ? devBtn('mq5-btn', 'MT5', 'Review MT5/MQ5 trade history on chart') : null
const btBtn = import.meta.env.DEV ? devBtn('bt-btn', 'Backtest', 'Backtest an automated strategy') : null


let bt: BacktestUI | null = null
let btTrades: BtTrade[] | null = null
const btMarkers = createSeriesMarkers(candles, [])
const btOpen = () => document.body.classList.contains('bt')

/** Entry arrows and exit dots of backtest trades inside the loaded window. */
function syncBtMarkers() {
  if (!btTrades || !btOpen() || replay || duelBars || !shown.length) return btMarkers.setMarkers([])
  const first = shown[0].time
  const end = shown[shown.length - 1].time + store.tfSec
  const out: SeriesMarker<Time>[] = []
  const at = (t: number) => (t >= first && t < end ? (shownTimes[floorIndex(shown, t)] ?? null) : null)
  for (const t of btTrades) {
    const a = at(t.openTime)
    const b = at(t.closeTime)
    if (a !== null)
      out.push(t.side === 'buy'
        ? { time: a, position: 'belowBar', shape: 'arrowUp', color: '#2fd4b0', text: 'B' }
        : { time: a, position: 'aboveBar', shape: 'arrowDown', color: '#ff6b5e', text: 'S' })
    if (b !== null)
      out.push({ time: b, position: t.side === 'buy' ? 'aboveBar' : 'belowBar', shape: 'circle', color: t.pnl >= 0 ? '#2fd4b0' : '#ff6b5e', text: (t.pnl >= 0 ? '+' : '') + t.pnl.toFixed(0) })
  }
  out.sort((x, y) => (x.time as number) - (y.time as number))
  btMarkers.setMarkers(out)
}

async function setBacktest(open: boolean) {
  if (!import.meta.env.DEV) return
  if (open && replay) return toast('Exit replay first to run a backtest.', 'bad')
  if (open && mq5Open()) void setMq5(false)
  if (open && !bt) {
    const { BacktestUI } = await import('./backtest/ui')
    bt = new BacktestUI({
      root: btEl,
      zone: () => zone,
      span: dataSpan(manifest),
      onTrades: (t) => {
        btTrades = t
        syncBtMarkers()
      },
      onJump: async (t, stf) => {
        if (stf !== tf) await switchTF(stf)
        await goTo(t)
      },
      onClose: () => void setBacktest(false),
      onSave: (r) => {
        void account
          .saveBacktest({ spec: r.spec, metrics: r.metrics, curve: r.curve, from: r.from, to: r.to }, r.spec.name || `Backtest ${r.spec.tf}`)
          .catch((err) => toast((err as Error).message, 'bad'))
      },
    })
  }
  document.body.classList.toggle('bt', open)
  btEl.hidden = !open
  btBtn?.setAttribute('aria-pressed', String(open))
  syncBtMarkers()
}

// ---------- MQ5 review ----------

let mq5: Mq5ReviewUI | null = null
let mq5Trades: Mq5Trade[] = []
let mq5Sel: Mq5Trade | null = null
const mq5Markers = createSeriesMarkers(candles, [])
const mq5Open = () => document.body.classList.contains('mq5')
const mq5Lines = new Map<'entry' | 'tp' | 'sl', ReturnType<typeof candles.createPriceLine>>()
const MQ5_DATA_URL = `${(import.meta.env.VITE_DATA_URL ?? '/data').replace(/\/$/, '')}/mq5/XAUUSD_AllStar_v3a_L1Max1.json`

function syncMq5PriceLines() {
  const badge = mq5Mod?.engineBadge ?? String
  for (const l of mq5Lines.values()) candles.removePriceLine(l)
  mq5Lines.clear()
  if (!mq5Open() || !mq5Sel || replay || duelBars) return
  const t = mq5Sel
  mq5Lines.set(
    'entry',
    candles.createPriceLine({
      price: t.entry,
      color: '#e6e9ef',
      lineWidth: 1,
      lineStyle: LineStyle.Solid,
      axisLabelVisible: true,
      title: `#${t.id} ${badge(t.engineKey)} ${t.side.toUpperCase()}`,
    }),
  )
  if (t.tp > 0) {
    mq5Lines.set(
      'tp',
      candles.createPriceLine({
        price: t.tp,
        color: '#26a69a',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `TP #${t.id}`,
      }),
    )
  }
  if (t.sl > 0) {
    mq5Lines.set(
      'sl',
      candles.createPriceLine({
        price: t.sl,
        color: '#ef5350',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `SL #${t.id}`,
      }),
    )
  }
}

function syncMq5Markers() {
  if (!mq5Mod || !mq5Trades.length || !mq5Open() || replay || duelBars || !shown.length) return mq5Markers.setMarkers([])
  const { engineBadge, engineColor } = mq5Mod
  const first = shown[0].time
  const end = shown[shown.length - 1].time + store.tfSec
  const out: SeriesMarker<Time>[] = []
  const at = (t: number) => (t >= first && t < end ? (shownTimes[floorIndex(shown, t)] ?? null) : null)
  for (const t of mq5Trades) {
    const a = at(t.openTime)
    const b = at(t.closeTime)
    const col = engineColor(t.engineKey)
    const sel = mq5Sel?.id === t.id
    if (a !== null) {
      out.push(
        t.side === 'buy'
          ? { time: a, position: 'belowBar', shape: 'arrowUp', color: col, text: `${sel ? '★' : ''}B·${engineBadge(t.engineKey)}` }
          : { time: a, position: 'aboveBar', shape: 'arrowDown', color: col, text: `${sel ? '★' : ''}S·${engineBadge(t.engineKey)}` },
      )
    }
    if (b !== null) {
      const rTxt = t.r !== null ? `${t.r >= 0 ? '+' : ''}${t.r.toFixed(1)}R` : (t.profit >= 0 ? '+' : '') + t.profit.toFixed(0)
      out.push({
        time: b,
        position: t.side === 'buy' ? 'aboveBar' : 'belowBar',
        shape: 'circle',
        color: t.profit >= 0 ? '#26a69a' : '#ef5350',
        text: rTxt,
      })
    }
  }
  out.sort((x, y) => (x.time as number) - (y.time as number))
  mq5Markers.setMarkers(out)
}

function closeDevPanels() {
  if (btOpen()) void setBacktest(false)
  if (mq5Open()) void setMq5(false)
}

function syncMq5Layout(open: boolean, dock: Mq5Dock, minimized: boolean) {
  document.body.classList.toggle('mq5', open)
  document.body.classList.toggle('mq5-bot', open && dock === 'bottom')
  document.body.classList.toggle('mq5-min', open && minimized)
  mq5El.hidden = !open || minimized
  mq5MiniEl.hidden = !open || !minimized
  mq5Btn?.setAttribute('aria-pressed', String(open))
  mq5Overlay?.refresh()
}

async function setMq5(open: boolean) {
  if (!import.meta.env.DEV) return
  if (open && replay) return toast('Exit replay first to review MT5 trades.', 'bad')
  if (open && duelBars) return toast('Exit duel first to review MT5 trades.', 'bad')
  if (open && btOpen()) void setBacktest(false)
  if (open && !mq5) {
    mq5Mod = await import('./mq5review')
    mq5Overlay = new mq5Mod.Mq5TradeOverlay({ toLogical: (t) => (store ? store.indexOfTime(t) : 0) })
    candles.attachPrimitive(mq5Overlay)
    mq5 = new mq5Mod.Mq5ReviewUI({
      root: mq5El,
      miniRoot: mq5MiniEl,
      zone: () => zone,
      digits: () => current().digits,
      defaultUrl: MQ5_DATA_URL,
      onSelectTrade: (t) => {
        mq5Sel = t
        mq5Overlay?.setTrade(t, current().digits)
        syncMq5PriceLines()
        syncMq5Markers()
      },
      onJump: async (openTime, closeTime, focus) => {
        const target = focus === 'exit' ? closeTime : openTime
        await withBusy(async () => {
          await store.loadAround(target)
          render()
          const iOpen = store.indexOfTime(openTime)
          const iClose = store.indexOfTime(closeTime)
          const curSpan = currentSpan()
          const needed = Math.round(Math.abs(iClose - iOpen) * 1.45 + 36)
          const span = focus === 'entry' && needed > curSpan && needed <= 500 ? needed : curSpan
          if (focus === 'entry') {
            chart.timeScale().setVisibleLogicalRange({ from: iOpen - span * 0.22, to: iOpen + span * 0.78 })
          } else {
            setRange(iClose, span)
          }
          const b = store.barAt(Math.floor(focus === 'exit' ? iClose : iOpen))
          if (b) chart.setCrosshairPosition(b.close, displayTime(b.time) as UTCTimestamp, candles)
          mq5Overlay?.refresh()
        })
      },
      onVisibleTradesChange: (list) => {
        mq5Trades = list
        syncMq5Markers()
      },
      onLayoutChange: (dock, minimized) => {
        if (mq5Open()) syncMq5Layout(true, dock, minimized)
      },
      onClose: () => void setMq5(false),
    })
  }
  if (open && mq5) {
    const lay = mq5.getLayout()
    syncMq5Layout(true, lay.dock, lay.minimized)
    if (!mq5.hasDataset()) {
      if (current().symbol === 'XAUUSD') void mq5.loadDefault()
      else toast('Switch pair to XAUUSD for AllStar v3a or import an MT5 .htm report.', 'good')
    }
  } else {
    syncMq5Layout(false, 'right', false)
  }
  mq5Overlay?.setTrade(open ? mq5Sel : null, current().digits)
  syncMq5PriceLines()
  syncMq5Markers()
}

// ---------- duel (F6) ----------

const duelPanelEl = $('duel-panel')
const duelQuickEl = $('duel-quick')
const pricePick = $('price-pick')
const duelMarkersApi = createSeriesMarkers(candles, [])
let duelMarks: DuelMarker[] = []
let savedDrawings: Drawing[] | null = null
let savedTF: TF = tf
let pickResolve: ((p: number | null) => void) | null = null
/** where the last price-pick tap landed, to open a menu there */
let lastPickTap = { x: 0, y: 0 }

function pickChartPrice(label: string): Promise<number | null> {
  return new Promise((res) => {
    pickResolve?.(null)
    pickResolve = res
    pricePick.textContent = `${label} · ${TOUCH ? 'tap here to cancel' : 'Esc to cancel'}`
    pricePick.hidden = false
    chartWrap.classList.add('picking')
  })
}
const duelLines = new Map<LineField, { line: ReturnType<typeof candles.createPriceLine>; spec: DuelLine }>()

function abortDuelDrag() {
  const d = duelDrag
  if (!d) return
  duelDrag = null
  if (chartWrap.hasPointerCapture(d.pointerId)) {
    try {
      chartWrap.releasePointerCapture(d.pointerId)
    } catch {
      /* ignore */
    }
  }
  chart.applyOptions({ handleScroll: true, handleScale: true })
}

/** order prices a duel round keeps in view; a level further away than the candles' own range is left out */
let duelFit: number[] = []
candles.applyOptions({
  autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
    const info = original()
    const r = info?.priceRange
    if (!duelFit.length || !r) return info
    const span = r.maxValue - r.minValue
    const near = duelFit.filter((p) => p > r.minValue - span && p < r.maxValue + span)
    return { ...info, priceRange: { minValue: Math.min(r.minValue, ...near), maxValue: Math.max(r.maxValue, ...near) } }
  },
})

function fitDuelLines(prices: number[]) {
  if (prices.join() === duelFit.join()) return
  duelFit = prices
  candles.applyOptions({}) // recompute the automatic range
}

function setDuelLines(list: DuelLine[]) {
  if (duelDrag && (!duel.play || duel.play.revealed || duel.play.submitting)) abortDuelDrag()
  const want = new Set(list.map((l) => l.field))
  for (const [f, x] of duelLines) {
    if (!want.has(f)) {
      candles.removePriceLine(x.line)
      duelLines.delete(f)
    }
  }
  const touchMode = lineEditor.touch && !duel.play?.revealed
  for (const spec of list) {
    const opts = touchMode
      ? {
          price: spec.price,
          color: spec.active ? spec.color : alpha(spec.color, 0.55),
          lineWidth: (spec.active ? 2 : 1) as 1 | 2,
          lineStyle: spec.active ? LineStyle.Solid : LineStyle.Dotted,
          axisLabelVisible: false,
          title: spec.title,
        }
      : {
          price: spec.price,
          color: spec.color,
          lineWidth: 1 as const,
          lineStyle: spec.solid ? LineStyle.Solid : LineStyle.Dashed,
          axisLabelVisible: false,
          title: spec.title,
        }
    const x = duelLines.get(spec.field)
    if (x) {
      x.line.applyOptions(opts)
      x.spec = spec
    } else duelLines.set(spec.field, { line: candles.createPriceLine(opts), spec })
  }
  lineEditor.sync()
  lineLook.refresh()
}

/** pane x of the candle that holds UTC time t, null when it is not loaded */
function xOfTime(t: number): number | null {
  let i = shown.length - 1
  while (i >= 0 && shown[i].time > t) i--
  return i < 0 ? null : chart.timeScale().logicalToCoordinate(i as Logical)
}

const lineLook = new LineLook({
  labels: () => {
    const last = shown[shown.length - 1]
    const out: LineLabel[] = bidLine.options().lineVisible && last ? [{ price: last.close, color: '#f0f0f5' }] : []
    if (duelBars) {
      for (const { line, spec } of duelLines.values())
        out.push({ price: line.options().price, color: line.options().color, title: spec.title, key: spec.field, drag: spec.drag && !lineEditor.touch && !duel.play?.revealed })
    } else if (replay) out.push(...trade.look().labels)
    return out
  },
  zones: () => {
    if (!duelBars) return replay ? trade.look().zones.map((z) => ({ ...z, x: xOfTime(z.t) })) : []
    const at = (k: LineField) => duelLines.get(k)?.line.options().price ?? null
    const entry = at('entry')
    return entry === null || duel.play?.revealed ? [] : [{ x: xOfTime(Infinity), entry, sl: at('sl'), tp: at('tp') }]
  },
  fmt: (p) => fmt(p),
  handleY: () => {
    const h = chartWrap.querySelector<HTMLElement>('.ol-handle:not([hidden])')
    return h ? h.offsetTop + 22 : null
  },
})
candles.attachPrimitive(lineLook)
trade.labelAt = (x, y) => lineLook.at(x, y)

// dragging the order / SL / TP lines (mouse: direct relative drag; touch: tap only selects, handle drags)
let duelDrag: { field: LineField; pointerId: number; downY: number; armY: number; startPrice: number; moved: boolean } | null = null
let duelTap: { field: LineField; x: number; y: number; t: number; pointerId: number } | null = null

function duelLocal(e: PointerEvent) {
  const r = chartEl.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top, inPane: e.clientY - r.top <= chart.panes()[0].getHeight() && e.clientX - r.left <= r.width }
}

function duelHit(x: number, y: number, slop = 8): LineField | null {
  const label = duelLines.get(lineLook.at(x, y) as LineField)
  if (label?.spec.drag) return label.spec.field
  let best: { f: LineField; d: number } | null = null
  for (const [f, x] of duelLines) {
    if (!x.spec.drag) continue
    const ly = candles.priceToCoordinate(x.line.options().price)
    if (ly === null) continue
    // SL/TP can sit on the entry: prefer them
    const d = Math.abs(ly - y) + (f === 'entry' ? 1.5 : 0)
    if (Math.abs(ly - y) <= slop && (!best || d < best.d)) best = { f, d }
  }
  return best?.f ?? null
}

chartWrap.addEventListener(
  'pointerdown',
  (e) => {
    if (lineEditor.owns(e.target)) return
    if (!duelBars || !duel.play || duel.play.revealed || duel.play.submitting || e.button !== 0 || pickResolve) return
    // buttons over the chart keep their own clicks, even where a line runs behind them
    if (!chartEl.contains(e.target as Node)) return
    const { x, y, inPane } = duelLocal(e)
    if (!inPane) return
    const touch = e.pointerType === 'touch' || lineEditor.touch
    if (touch) {
      duelTap = null
      if (!e.isPrimary) return
      const f = duelHit(x, y, 20)
      if (f) duelTap = { field: f, x: e.clientX, y: e.clientY, t: e.timeStamp, pointerId: e.pointerId }
      return
    }
    if (!e.isPrimary) return
    const f = duelHit(x, y, 8)
    if (!f) return
    e.stopPropagation()
    e.preventDefault()
    duelDrag = {
      field: f,
      pointerId: e.pointerId,
      downY: y,
      armY: y,
      startPrice: duelLines.get(f)!.line.options().price,
      moved: false,
    }
    try {
      chartWrap.setPointerCapture(e.pointerId)
    } catch {
      // the pointer already lifted (a very quick tap)
    }
    chart.applyOptions({ handleScroll: false, handleScale: false })
  },
  true,
)
chartWrap.addEventListener(
  'pointermove',
  (e) => {
    if (lineEditor.owns(e.target)) return
    if (duelTap && e.pointerId === duelTap.pointerId && Math.hypot(e.clientX - duelTap.x, e.clientY - duelTap.y) > 10) {
      duelTap = null
    }
    if (!duelBars || !duel.play || duel.play.revealed || duel.play.submitting) {
      if (duelDrag) abortDuelDrag()
      return
    }
    const { x, y } = duelLocal(e)
    const d = duelDrag
    if (!d) {
      if (e.pointerType === 'touch' || lineEditor.touch) return
      const f = duelHit(x, y, 8)
      if (f) chartWrap.style.cursor = 'ns-resize'
      else if (chartWrap.style.cursor === 'ns-resize') chartWrap.style.cursor = ''
      return
    }
    if (e.pointerId !== d.pointerId) return
    e.stopPropagation()
    if (!d.moved) {
      if (Math.abs(y - d.downY) < 4) return
      d.moved = true
      d.armY = y
      lineEditor.push()
    }
    const pArm = candles.coordinateToPrice(d.armY)
    const pCur = candles.coordinateToPrice(y)
    if (pArm !== null && pCur !== null && Number.isFinite(pArm) && Number.isFinite(pCur)) {
      duel.dragLine(d.field, d.startPrice + (pCur - pArm))
    }
  },
  true,
)
chartWrap.addEventListener(
  'pointerup',
  (e) => {
    if (lineEditor.owns(e.target)) return
    const tap = duelTap
    if (tap && e.pointerId === tap.pointerId) {
      duelTap = null
      if (duelBars && duel.play && !duel.play.revealed && !duel.play.submitting && e.timeStamp - tap.t < 450) {
        duel.pickLine(tap.field)
      }
    }
    const d = duelDrag
    if (!d || e.pointerId !== d.pointerId) return
    e.stopPropagation()
    const moved = d.moved
    abortDuelDrag()
    if (moved) lineEditor.trim()
  },
  true,
)

// the scale holds still while a line is dragged; once the pointer lifts, bring every level back into view
// (capture: the drag handlers stop the event)
for (const ev of ['pointerup', 'pointercancel'] as const) {
  window.addEventListener(
    ev,
    () => {
      if (!duelBars) return
      setTimeout(() => duelBars && duel.play && !duel.play.revealed && fitDuelLines([...duelLines.values()].map((x) => x.line.options().price)))
    },
    true,
  )
}

// the browser took the touch back mid-drag: drop it, the draft still holds the last good price
chartWrap.addEventListener('pointercancel', (e) => {
  if (lineEditor.owns(e.target)) return
  if (duelTap && e.pointerId === duelTap.pointerId) duelTap = null
  if (duelDrag && e.pointerId === duelDrag.pointerId) {
    const moved = duelDrag.moved
    abortDuelDrag()
    if (moved) lineEditor.trim()
  }
})

/** A store over fixed bars (duel snapshot): no chunks, never loads. */
function duelStore(t: TF): SeriesStore {
  const s = new SeriesStore({ timeframes: { [t]: [] } } as unknown as Manifest, t)
  s.bars = duelBars![t]
  return s
}

function syncDuelMarkers() {
  if (!duelBars || !shown.length) return duelMarkersApi.setMarkers([])
  const out: SeriesMarker<Time>[] = []
  for (const m of duelMarks) {
    const i = floorIndex(shown, m.time)
    if (i >= 0) out.push({ time: shownTimes[i], position: m.position, shape: m.shape, color: m.color, text: m.text })
  }
  out.sort((a, b) => (a.time as number) - (b.time as number))
  duelMarkersApi.setMarkers(out)
}

function setDuelUI(on: boolean) {
  document.body.classList.toggle('duel', on)
  // normalised duel prices sit around 1000: two decimals for every pair
  const d = on ? 2 : current().digits
  setDigitsOverride(on ? 2 : null)
  candles.applyOptions({ priceFormat: { type: 'price', precision: d, minMove: 10 ** -d } })
  drawings.setDigits(d)
  duelPanelEl.hidden = !on
  if (!on) duelQuickEl.hidden = true
  $('strip').hidden = on
  $('duel-strip').hidden = !on
  $('tb-note').textContent = on && !TOUCH ? 'Drag a line to move it. Ctrl+Z undoes.' : ''
  document.querySelector<HTMLElement>('.app a[aria-current]')?.removeAttribute('aria-current')
  document.querySelectorAll('.app nav a')[on ? 2 : 1].setAttribute('aria-current', 'page')
  for (const el of [gotoInput, gotoForm.querySelector('button')!, replayBtn, viewBtn, btBtn, mq5Btn]) if (el) (el as HTMLButtonElement).disabled = on
}

duel = new DuelUI(duelPanelEl, duelQuickEl, $('duel-strip'), {
  requireLogin: () => account.requireLogin(),
  enter: (bars, hardcore) => {
    if (replay) {
      // leave replay first; its session stays saved
      stopPlay()
      saveSession(true)
      trade.detach()
      replay = null
      setReplayUI(false)
    }
    closeDevPanels()
    if (!duelBars) {
      savedDrawings = drawings.drawings
      savedTF = tf
      drawings.onChange = () => {}
    }
    drawings.load([])
    duelBars = bars
    duelHard = hardcore
    duelMarks = []
    setDuelUI(true)
    chart.applyOptions({}) // re-run time formatters
    tf = START_TF
    syncTFButtons()
    store = duelStore(tf)
    render()
    showLatest(Math.min(currentSpan(), SPAN))
  },
  update: () => {
    store.bars = duelBars![tf]
    render({ incremental: true })
  },
  exit: () => {
    duelBars = null
    duelMarks = []
    fitDuelLines([])
    setDuelLines([])
    duelMarkersApi.setMarkers([])
    setDuelUI(false)
    drawings.load(savedDrawings ?? [])
    drawTools.rebindChange(() => save(KEY.drawings, drawings.drawings))
    chart.applyOptions({})
    tf = savedTF
    syncTFButtons()
    void withBusy(async () => {
      store = new SeriesStore(manifest, tf)
      await store.loadAround(null)
      render()
      showLatest(SPAN)
    })
  },
  setLines: (l) => setDuelLines(l),
  fitLines: fitDuelLines,
  setMarkers: (m) => {
    duelMarks = m
    syncDuelMarkers()
  },
  pickPrice: pickChartPrice,
  menuAtPick: (items) => openMenu(lastPickTap.x, lastPickTap.y, items.map((x) => ({ ...x, hint: 'order' }))),
  isTouch: () => lineEditor.touch,
  openMenu: (x, y, items) => openMenu(x, y, items),
  pushUndo: () => lineEditor.push(),
  trimUndo: () => lineEditor.trim(),
})

function endPricePick(p: number | null) {
  const r = pickResolve
  pickResolve = null
  pricePick.hidden = true
  chartWrap.classList.remove('picking')
  r?.(p)
}

// price pick: capture phase so drawings / chart do not also react to the click
chartWrap.addEventListener(
  'pointerdown',
  (e) => {
    if (lineEditor.owns(e.target)) return
    if (!pickResolve || e.button !== 0) return
    const rect = chartEl.getBoundingClientRect()
    if ((e.target as HTMLElement).closest('#price-pick')) {
      e.stopPropagation()
      endPricePick(null)
      return
    }
    const price = candles.coordinateToPrice(e.clientY - rect.top)
    lastPickTap = { x: e.clientX, y: e.clientY }
    e.stopPropagation()
    e.preventDefault()
    endPricePick(price === null ? null : Number(price.toFixed(digits())))
  },
  true,
)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && pickResolve) endPricePick(null)
})
window.addEventListener('beforeunload', (e) => {
  if (duel.active && !duel.play?.revealed) e.preventDefault()
})

// ---------- rendering ----------

/** Identity of the bar window on the chart: incremental updates are only valid within one. */
let renderKey = ''
let renderedLen = 0
let renderedFirst: Time | null = null
let lastIndicatorRun = 0
let indicatorTimer = 0

let indicatorsIncremental = false

function runIndicators() {
  clearTimeout(indicatorTimer)
  indicatorTimer = 0
  lastIndicatorRun = performance.now()
  indicators.update(shown, shownTimes, store.tfSec, indicatorsIncremental)
  indicatorsIncremental = true
}

function render(opts: { incremental?: boolean } = {}) {
  shown = replay ? replay.visible(store) : store.bars
  const bars = shown
  const c: CandlestickData<Time>[] = new Array(bars.length)
  const v: HistogramData<Time>[] = new Array(bars.length)
  const upVol = alpha(look.up, 0.45)
  const downVol = alpha(look.down, 0.45)
  let prev = -Infinity
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    let t = displayTime(b.time)
    if (t <= prev) t = prev + 1 // DST fall-back can repeat wall-clock time
    prev = t
    const time = t as UTCTimestamp
    c[i] = { time, open: b.open, high: b.high, low: b.low, close: b.close }
    v[i] = { time, value: b.volume, color: b.close >= b.open ? upVol : downVol }
  }
  shownTimes = c.map((x) => x.time)
  const drawn = types.shape(c)

  const key = `${tf}|${zone}`
  const n = c.length
  const canAppend =
    opts.incremental && key === renderKey && renderedLen > 0 && n >= renderedLen && n - renderedLen <= 500 && c[0]?.time === renderedFirst
  if (canAppend) {
    // replay step: only the last candle changed and maybe a few were added
    for (let i = renderedLen - 1; i < n; i++) {
      candles.update(drawn[i])
      types.update(c[i])
      volume.update(v[i])
    }
  } else {
    candles.setData(drawn)
    types.setData(c)
    volume.setData(v)
  }
  renderKey = key
  renderedLen = n
  renderedFirst = c[0]?.time ?? null

  // indicators are the expensive part: tail-only series updates on replay steps,
  // and throttled while replay is playing
  if (!canAppend) indicatorsIncremental = false
  if (opts.incremental && playing && performance.now() - lastIndicatorRun < 150) {
    if (!indicatorTimer) indicatorTimer = window.setTimeout(runIndicators, 150)
  } else runIndicators()

  updateQuoteLines()
  drawings.refresh()
  updateLegend()
  updateStatus()
  updateDataWin(-1)
  void syncCompare()
  if (!duelBars) ws.strip({ bars: shown, replay: !!replay, hideDate: hideDate(), fmt })
  if (replay) {
    trade.refresh()
    updateClock()
  } else {
    syncBtMarkers()
    syncMq5Markers()
    mq5Overlay?.refresh()
  }
  if (duelBars) syncDuelMarkers()
}

const fmt = (n: number) => px(n)

/** Bid/Ask lines at the newest visible bar (the replay cursor in replay mode). */
function updateQuoteLines() {
  const last = shown[shown.length - 1]
  const show = look.bidAsk && !!last && (replay || duelBars ? true : store.atLatest)
  bidLine.applyOptions({ price: last?.close ?? 0, color: '#f0f0f5', lineVisible: show })
  askLine.applyOptions({ price: last ? last.close + last.spread : 0, color: 'rgba(76, 140, 255, 0.6)', lineVisible: show })
}

function updateLegend(param?: MouseEventParams<Time>) {
  if (!shown.length) {
    legendEl.textContent = ''
    return
  }
  let i = shown.length - 1
  if (param?.logical !== undefined && param.point) i = Math.min(Math.round(param.logical), shown.length - 1)
  const b: Bar | undefined = shown[i]
  if (!b) return
  const prev = shown[i - 1]
  const chg = prev ? b.close - prev.close : b.close - b.open
  const pct = (chg / (prev ? prev.close : b.open)) * 100
  const cls = chg >= 0 ? 'up' : 'down'
  const wall = displayTime(b.time)
  const when = hideTime() ? '' : hideDate() ? (tf === 'D1' ? '' : formatWall(wall).slice(11)) : formatWall(wall, tf !== 'D1')
  legendEl.innerHTML = [
    `<span><b>${duelBars ? 'DUEL' : manifest.symbol} ${tf}</b>${when ? ` <span class="k when">${when}</span>` : ''}</span>`,
    `<span><span class="k">O</span>${fmt(b.open)}</span>`,
    `<span><span class="k">H</span>${fmt(b.high)}</span>`,
    `<span><span class="k">L</span>${fmt(b.low)}</span>`,
    `<span><span class="k">C</span><span class="${cls}">${fmt(b.close)}</span></span>`,
    `<span class="${cls}">${chg >= 0 ? '+' : ''}${fmt(chg)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)</span>`,
    `<span><span class="k">Vol</span>${b.volume.toLocaleString('en-US')}</span>`,
    ...(cmp && cmpVals.has(b.time) ? [`<span style="color:${CMP_COLOR}"><span class="k">${cmp.sym}</span>${cmpVals.get(b.time)!.toFixed(cmp.digits)}</span>`] : []),
  ].join('')
}

function updateStatus() {
  rangesEl.hidden = !!duelBars
  const zoneLabel = ZONES.find((z) => z.id === zone)?.label ?? zone
  if (duelBars) {
    statusInfo.textContent = `Prices are rescaled so the market stays hidden. Date${duelHard ? ' and time' : ''} hidden too. Candles are Bid.`
    return
  }
  if (replay) {
    statusInfo.textContent =
      `${hideDate() ? 'Dates hidden' : `Replay from ${formatWall(shift(replay.startTime))}`}. Candles are Bid, Ask is Bid plus spread.`
    return
  }
  const m1 = manifest.timeframes.M1
  const total = m1.reduce((s, c) => s + c.bars, 0)
  const from = formatWall(shift(m1[0].from), false)
  const to = formatWall(shift(m1[m1.length - 1].to), false)
  statusInfo.textContent =
    `${manifest.symbol} ${from} to ${to}, ${total.toLocaleString('en-US')} M1 candles. ` +
    `${tf === 'D1' ? 'Days start 17:00 New York' : `Times in ${zoneLabel}`}. Candles are Bid.`
}

function showOverlay(html: string | null) {
  overlayEl.hidden = html === null
  overlayEl.innerHTML = html ?? ''
}

// ---------- navigation ----------

let queue: Promise<unknown> = Promise.resolve()

/** Run data operations one at a time; user actions queue up instead of being dropped. */
function withBusy<T>(fn: () => Promise<T>): Promise<T | undefined> {
  const p = queue.then(async () => {
    busy = true
    try {
      return await fn()
    } catch (err) {
      console.error(err)
      showOverlay(`Could not load data: ${(err as Error).message}`)
      return undefined
    } finally {
      busy = false
    }
  })
  queue = p
  return p
}

/** the time zone list, for menus on toolbars that have no room for it */
const zoneItems = () =>
  ZONES.map((z) => ({
    label: `Time zone: ${z.label}`,
    hint: z.id === zone ? 'on' : '',
    act: () => {
      zoneEl.value = z.id
      zoneEl.dispatchEvent(new Event('change'))
    },
  }))

/** candles in view at the start */
const SPAN = innerWidth <= 640 ? 70 : isPhone() ? 120 : 160

function setRange(center: number, span: number) {
  chart.timeScale().setVisibleLogicalRange({ from: center - span / 2, to: center + span / 2 })
}

function showLatest(span: number) {
  const n = shown.length
  chart.timeScale().setVisibleLogicalRange({ from: n - span * 0.9, to: n + span * 0.1 })
}

function currentSpan() {
  const r = chart.timeScale().getVisibleLogicalRange()
  return r ? Math.max(30, r.to - r.from) : SPAN
}

async function switchTF(next: TF) {
  if (duelBars) {
    tf = next
    syncTFButtons()
    store = duelStore(next)
    render()
    showLatest(Math.min(currentSpan(), SPAN))
    return
  }
  const r = chart.timeScale().getVisibleLogicalRange()
  let centerT: number | null = null
  let span = SPAN
  let followLatest = true
  if (store && r) {
    centerT = store.timeOfIndex((r.from + r.to) / 2)
    span = Math.max(30, r.to - r.from)
    followLatest = replay ? true : store.atLatest && r.to >= store.bars.length - 2
  }
  await withBusy(async () => {
    const s = new SeriesStore(manifest, next)
    await s.loadAround(replay ? replay.cursorTime : followLatest ? null : centerT)
    store = s
    tf = next
    syncTFButtons()
    render()
    if (followLatest || centerT === null) showLatest(span)
    else setRange(store.indexOfTime(centerT), span)
  })
}

async function goTo(t: number) {
  const span = currentSpan()
  await withBusy(async () => {
    await store.loadAround(t)
    render()
    const idx = store.indexOfTime(t)
    setRange(idx, span)
    const b = store.barAt(Math.floor(idx))
    if (b) chart.setCrosshairPosition(b.close, displayTime(b.time) as UTCTimestamp, candles)
  })
}

async function goLatest() {
  const span = currentSpan()
  if (duelBars) return showLatest(span)
  await withBusy(async () => {
    if (!replay && !store.atLatest) {
      await store.loadAround(null)
      render()
    }
    showLatest(span)
  })
}

const toLatest = $('to-latest')
/** the » button: only while the newest candle is off screen, placed left of the price scale, above the time axis */
function syncToLatest(r: LogicalRange | null = chart.timeScale().getVisibleLogicalRange()) {
  const away = !!r && !!store && (r.to < shown.length - 1 || (!replay && !duelBars && !store.atLatest))
  toLatest.hidden = !away
  const w = chartWrap.getBoundingClientRect()
  const c = chartEl.getBoundingClientRect()
  const psW = chart.priceScale('right').width()
  navFloat.style.left = `${c.left - w.left + (c.width - psW) / 2}px`
  navFloat.style.bottom = `${w.bottom - c.bottom + chart.timeScale().height() + 10}px`
  dataWin.style.right = `${w.right - c.right + psW + 8}px`
  if (!away) return
  toLatest.style.right = `${w.right - c.right + chart.priceScale('right').width() + 8}px`
  toLatest.style.bottom = `${w.bottom - c.bottom + chart.timeScale().height() + 8}px`
}

// ---------- TradingView extras: navigation buttons, data window, range presets, fullscreen, snapshot, compare ----------

const escH = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!)
let symbolList: SymbolInfo[] = []

const navFloat = $('nav-float')
function zoomBy(k: number) {
  const r = chart.timeScale().getVisibleLogicalRange()
  if (!r) return
  const span = Math.max(10, Math.min(5000, (r.to - r.from) * k))
  chart.timeScale().setVisibleLogicalRange({ from: r.to - span, to: r.to })
}
function scrollBars(k: number) {
  const r = chart.timeScale().getVisibleLogicalRange()
  if (!r) return
  const d = (r.to - r.from) * k
  chart.timeScale().setVisibleLogicalRange({ from: r.from + d, to: r.to + d })
}
function resetView() {
  chart.priceScale('right').applyOptions({ autoScale: true })
  showLatest(SPAN)
}
navFloat.addEventListener('click', (e) => {
  const n = (e.target as HTMLElement).closest<HTMLElement>('[data-n]')?.dataset.n
  if (n === 'out') zoomBy(1.25)
  else if (n === 'in') zoomBy(0.8)
  else if (n === 'left') scrollBars(-0.25)
  else if (n === 'right') scrollBars(0.25)
  else if (n === 'reset') resetView()
})

// data window: every value of the candle under the cursor, like TradingView's side panel
const dataWin = $('data-win')
const DW_KEY = 'rc.v1.dataWindow'
let dwIdx = -1
function setDataWin(on: boolean) {
  save(DW_KEY, on || null)
  dataWin.hidden = !on
  if (on) updateDataWin(dwIdx)
}
function updateDataWin(i: number) {
  dwIdx = i
  if (dataWin.hidden || !shown.length) return
  const k = i < 0 || i >= shown.length ? shown.length - 1 : i
  const b = shown[k]
  const prev = shown[k - 1]
  const chg = prev ? b.close - prev.close : b.close - b.open
  const pct = (chg / (prev ? prev.close : b.open)) * 100
  const wall = displayTime(b.time)
  const when = hideTime() ? '' : hideDate() ? (tf === 'D1' ? '' : formatWall(wall).slice(11)) : formatWall(wall, tf !== 'D1')
  const row = (l: string, v: string, c = '') => `<div class="dw-r"><span>${escH(l)}</span><b${c ? ` style="color:${c}"` : ''}>${escH(v)}</b></div>`
  const cls = chg >= 0 ? look.up : look.down
  let h = `<div class="dw-h"><b>${escH(duelBars ? 'DUEL' : manifest.symbol)} ${tf}</b><button type="button" class="dw-x" aria-label="Close data window">×</button></div>`
  if (when) h += row('Time', when)
  h += row('Open', fmt(b.open)) + row('High', fmt(b.high)) + row('Low', fmt(b.low)) + row('Close', fmt(b.close), cls)
  h += row('Change', `${chg >= 0 ? '+' : ''}${fmt(chg)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`, cls)
  h += row('Range', fmt(b.high - b.low)) + row('Volume', b.volume.toLocaleString('en-US'))
  if (!duelBars && b.spread) h += row('Spread', fmt(b.spread))
  const cv = cmpVals.get(b.time)
  if (cmp && cv !== undefined) h += `<div class="dw-g">Compare</div>` + row(cmp.sym, cv.toFixed(cmp.digits), CMP_COLOR)
  for (const g of indicators.dataRows(k)) {
    h += `<div class="dw-g">${escH(g.name)}</div>`
    for (const [l, v, c] of g.vals) h += row(l || 'Value', v, c)
  }
  dataWin.innerHTML = h
}
dataWin.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('.dw-x')) setDataWin(false)
})
const dwBtn = $('dw-btn')
dwBtn.addEventListener('click', () => setDataWin(!!dataWin.hidden))
new MutationObserver(() => dwBtn.setAttribute('aria-pressed', String(!dataWin.hidden))).observe(dataWin, { attributes: true, attributeFilter: ['hidden'] })
dataWin.hidden = !load<boolean>(DW_KEY, false)

// range presets under the chart: 1D in M1 ... 5Y in D1, counted back from the newest candle shown
const RANGES: [string, number, TF, string][] = [
  ['1D', 86400, 'M1', '1 day in 1 minute candles'],
  ['5D', 5 * 86400, 'M5', '5 days in 5 minute candles'],
  ['1M', 30 * 86400, 'M30', '1 month in 30 minute candles'],
  ['3M', 91 * 86400, 'H1', '3 months in 1 hour candles'],
  ['6M', 182 * 86400, 'H4', '6 months in 4 hour candles'],
  ['1Y', 365 * 86400, 'D1', '1 year in daily candles'],
  ['5Y', 5 * 365 * 86400, 'D1', '5 years in daily candles'],
]
const rangesEl = Object.assign(document.createElement('div'), { className: 'ranges' })
rangesEl.setAttribute('role', 'group')
rangesEl.setAttribute('aria-label', 'Date range')
rangesEl.innerHTML = RANGES.map(([l, , , t]) => `<button type="button" data-rg="${l}" title="${t}">${l}</button>`).join('')
statusEl.prepend(rangesEl)
rangesEl.addEventListener('click', (e) => {
  const l = (e.target as HTMLElement).closest<HTMLElement>('[data-rg]')?.dataset.rg
  const r = RANGES.find((x) => x[0] === l)
  if (r) void showRange(r[1], r[2])
})
async function showRange(sec: number, t: TF) {
  if (duelBars) return
  if (t !== tf) await switchTF(t)
  else if (!replay && !store.atLatest) await goLatest()
  const last = shown[shown.length - 1]
  if (!last) return
  const from = last.time - sec
  if (store.bars[0] && store.bars[0].time > from && store.canLeft) {
    await withBusy(async () => {
      let added = 0
      for (let k = 0; k < 40 && store.canLeft && store.bars[0].time > from; k++) added += await store.extendLeft()
      if (added) render()
    })
  }
  let i = shown.findIndex((b) => b.time >= from)
  if (i < 0) i = 0
  chart.timeScale().setVisibleLogicalRange({ from: i, to: shown.length - 1 + look.rightOffset })
}

// fullscreen + snapshot
const fsBtn = $('fs-btn')
fsBtn.addEventListener('click', () => {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen?.().catch(() => toast('Fullscreen is not allowed here', 'bad'))
})
document.addEventListener('fullscreenchange', () => {
  const on = !!document.fullscreenElement
  fsBtn.title = on ? 'Exit fullscreen' : 'Fullscreen'
  fsBtn.setAttribute('aria-label', fsBtn.title)
  fsBtn.setAttribute('aria-pressed', String(on))
})
function shotBlob(): Promise<Blob | null> {
  return new Promise((res) => chart.takeScreenshot().toBlob((b) => res(b), 'image/png'))
}
function downloadShot(b: Blob) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(b), download: shotName() })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
function shotName() {
  const last = shown[shown.length - 1]
  const when = last && !hideDate() ? formatWall(displayTime(last.time)).slice(0, 10) : 'chart'
  return `${duelBars ? 'duel' : manifest.symbol}-${tf}-${when}.png`
}
$('shot-btn').addEventListener('click', (e) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  openMenu(r.left, r.bottom + 4, [
    {
      label: 'Download image',
      act: () => void shotBlob().then((b) => b && downloadShot(b)),
    },
    {
      label: 'Copy image',
      act: () =>
        void shotBlob()
          .then((b) => b && navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]))
          .then(() => toast('Chart image copied'))
          .catch(() => toast('Copy did not work here. Use Download image.', 'bad')),
    },
  ])
})

// compare: another pair's close on its own overlay scale (no axis: a left axis would shift the plot,
// and drawings, orders and the replay picker all measure from the chart's left edge)
const CMP_COLOR = '#f5a623'
let cmp: { sym: string; m: Manifest; digits: number } | null = null
let cmpKey = ''
const cmpVals = new Map<number, number>()
const cmpLine = chart.addSeries(LineSeries, {
  priceScaleId: 'cmp',
  color: CMP_COLOR,
  lineWidth: 2,
  priceLineVisible: false,
  lastValueVisible: false,
  crosshairMarkerVisible: false,
  visible: false,
})
async function setCompare(sym: string | null) {
  if (!sym) cmp = null
  else {
    const info = symbolList.find((x) => x.symbol === sym)
    const m = await withBusy(() => loadManifest(sym))
    if (!m || !info) return
    cmp = { sym, m, digits: info.digits }
    cmpLine.applyOptions({ priceFormat: { type: 'price', precision: info.digits, minMove: 10 ** -info.digits } })
  }
  cmpKey = ''
  cmpVals.clear()
  cmpLine.applyOptions({ visible: !!cmp, title: cmp?.sym ?? '' })
  chart.priceScale('cmp').applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 } })
  if (!cmp) cmpLine.setData([])
  void syncCompare()
  updateLegend()
}
async function syncCompare() {
  if (!cmp || duelBars || !shown.length) return
  const from = shown[0].time
  const to = shown[shown.length - 1].time + 1 // never past the newest candle shown (replay)
  const key = `${cmp.sym}|${tf}|${zone}|${from}|${to}`
  if (key === cmpKey) return
  cmpKey = key
  const bars = await loadRange(cmp.m, tf, from, to).catch((): Bar[] => [])
  if (key !== cmpKey) return
  cmpVals.clear()
  for (const b of bars) cmpVals.set(b.time, b.close)
  const data: { time: Time; value: number }[] = []
  for (let i = 0; i < shown.length; i++) {
    const v = cmpVals.get(shown[i].time)
    if (v !== undefined) data.push({ time: shownTimes[i], value: v })
  }
  cmpLine.setData(data)
  updateLegend()
}
$('cmp-btn').addEventListener('click', (e) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const others = symbolList.filter((x) => x.symbol !== current().symbol)
  openMenu(r.left, r.bottom + 4, [
    ...others.map((x) => ({ label: `${x.symbol} · ${x.label}`, hint: cmp?.sym === x.symbol ? 'on' : '', act: () => void setCompare(x.symbol) })),
    ...(cmp ? (['sep', { label: 'Remove compare', act: () => void setCompare(null) }] as MenuItem[]) : []),
    ...(others.length ? [] : [{ label: 'No other pair has data', disabled: true, act: () => {} }]),
  ])
})

/** Load neighbouring chunks when the user scrolls near the edge of what is loaded. */
function onRangeChange(r: LogicalRange | null) {
  syncToLatest(r)
  // the chosen line follows scroll/zoom (again next frame, once the new coordinates are drawn)
  if (picking) {
    syncPick()
    requestAnimationFrame(() => picking && syncPick())
  }
  if (!r || busy || !store || duelBars) return
  const n = store.bars.length
  if (r.from < 200 && store.canLeft) {
    void withBusy(async () => {
      const added = await store.extendLeft()
      const cur = chart.timeScale().getVisibleLogicalRange() ?? r
      render()
      chart.timeScale().setVisibleLogicalRange({ from: cur.from + added, to: cur.to + added })
    })
  } else if (!replay && r.to > n - 200 && store.canRight) {
    void withBusy(async () => {
      const cur = chart.timeScale().getVisibleLogicalRange() ?? r
      await store.extendRight()
      render()
      chart.timeScale().setVisibleLogicalRange(cur)
    })
  }
}

// ---------- replay ----------

let lastSave = 0
let saveTimer = 0

/** Save at most once a second, with a trailing save so the last step is never lost. */
function saveSession(force = false) {
  if (!replay) return
  const now = performance.now()
  if (!force && now - lastSave < 1000) {
    if (!saveTimer) saveTimer = window.setTimeout(() => saveSession(true), 1000)
    return
  }
  clearTimeout(saveTimer)
  saveTimer = 0
  lastSave = now
  save(KEY.replay, replay.session())
}

window.addEventListener('pagehide', () => saveSession(true))
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveSession(true)
})

function updateClock() {
  const clock = replayBar.querySelector<HTMLElement>('[data-r="clock"]')!
  if (!replay) return
  const wall = shift(replay.cursorTime)
  const s = formatWall(wall)
  clock.innerHTML = hideDate() ? s.slice(11) : `<span class="yr">${s.slice(0, 5)}</span>${s.slice(5)}`
}

const HELP_KEY = 'rc.v1.replayHelpSeen'
const replayHelp = document.createElement('div')
replayHelp.className = 'replay-help'
replayHelp.hidden = true
replayHelp.innerHTML = `
  <ol>
    ${TOUCH
      ? '<li><b>Play</b> runs the candles, <b>Step</b> shows one more. Set the speed next to them.</li>'
      : '<li><b>Play</b> (<kbd>Space</kbd>) runs the candles, <b>Step</b> (<kbd>Shift</kbd>+<kbd>→</kbd>) shows one more.</li>'}
    <li><b>Order</b> from the ticket: stop loss, size, then SELL or BUY. Or ${TOUCH ? 'hold your finger on' : 'right-click'} the chart for a limit or stop at that price.</li>
    <li><b>Lines</b> on the chart are your levels. ${TOUCH ? 'Tap one, then drag its handle.' : 'Drag one to move it, click it for more.'}</li>
    <li><b>Leave</b> any time. The session stays in this browser, or save it to your account.</li>
  </ol>
  <button type="button" data-help="close">Got it</button>`
$('dock').append(replayHelp)
replayHelp.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('[data-help="close"]')) replayHelp.hidden = true
})

function showReplayHelp(force = false) {
  if (!force && (load<boolean>(HELP_KEY, false) || isPhone())) return
  replayHelp.hidden = false
  ws.toggleDock(true)
  if (isPhone()) ws.sheet('d')
  save(HELP_KEY, true)
}

function setReplayUI(on: boolean) {
  if (!on) replayHelp.hidden = true
  document.body.classList.toggle('replay', on)
  replayBar.hidden = !on
  tradeEl.hidden = !on
  $('replay-quick').hidden = !on
  $('dock').hidden = !on
  $('msheet').hidden = !on
  ws.sheet('')
  replayBtn.setAttribute('aria-pressed', String(on))
  viewBtn.setAttribute('aria-pressed', String(!on))
  modeSel.value = on ? 'replay' : 'view'
  savedAt = ''
  syncSaveState()
  for (const el of [gotoInput, gotoForm.querySelector('button')!, $('latest')]) (el as HTMLButtonElement).disabled = on
  syncPlayButton()
}

function syncPlayButton() {
  const b = replayBar.querySelector<HTMLButtonElement>('[data-r="play"]')!
  b.innerHTML = `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="${playing ? 'M2 1h3v10H2zM7 1h3v10H7z' : 'M2 0l10 6-10 6z'}" /></svg>`
  b.setAttribute('aria-label', playing ? 'Pause' : 'Play')
  b.title = playing ? 'Pause (Space)' : 'Play (Space)'
}

// ---------- choosing the replay start: point, adjust, then confirm ----------

function setPicking(on: boolean, at: number | null = null) {
  picking = on
  pickTime = on ? at : null
  pickHoverX = null
  pickDragging = false
  pickBar.hidden = !on
  pickLine.hidden = true
  chartWrap.classList.toggle('picking', on)
  syncPick()
}

/** candle label as on the chart's time axis */
const candleLabel = (t: number) => formatWall(displayTime(t), tf !== 'D1')
/** index of the candle at x (clamped to the candles on the chart: in replay only up to the replay point), or null off the plot */
function indexAtX(x: number): number | null {
  if (x < 0 || x > chart.timeScale().width() || !shown.length) return null
  const l = chart.timeScale().coordinateToLogical(x)
  return l === null ? null : Math.max(0, Math.min(Math.round(l), shown.length - 1))
}
const pickIndex = () => (pickTime === null ? null : Math.floor(store.indexOfTime(pickTime) + 1e-6))

/** dim from half a candle after x to the right edge of the plot (x null: nothing dimmed) */
function dimFrom(x: number | null) {
  const w = chart.timeScale().width()
  const from = x === null ? w : Math.max(0, x + chart.timeScale().options().barSpacing / 2)
  pickDim.hidden = from >= w
  pickDim.style.left = `${from}px`
  pickDim.style.width = `${Math.max(0, w - from)}px`
}

/** where the chosen line, the dimmed future and the bar text are */
function syncPick() {
  const i = picking ? pickIndex() : null
  const w = chart.timeScale().width()
  const x = i === null ? null : chart.timeScale().logicalToCoordinate(i as Logical)
  pickMark.hidden = x === null || x < 0 || x > w
  dimFrom(pickHoverX ?? x)
  if (x !== null) {
    pickMark.style.left = `${x}px`
    pickMark.firstElementChild!.textContent = candleLabel(store.bars[i!]?.time ?? pickTime!)
  }
  pickStartBtn.hidden = pickTime === null
  pickMsg.innerHTML =
    pickTime === null
      ? '<b>Click a candle</b> to start there <small>· drag to scroll</small>'
      : `Start <b>${candleLabel(pickTime)}</b> <small>· drag the line or ← →</small>`
}

function setStartMode(m: StartMode) {
  startMode = m
  localStorage.setItem('rc.replayStart', m)
  showStartMode(m)
}

/** first candle with a week of history before it (indicators need some) */
const firstStart = () => manifest.timeframes.M1[0].from + 7 * 86400

/** start the replay at once at time t: the end of the candle of this timeframe that holds t */
function startAt(t: number) {
  void startReplay(t - (t % store.tfSec) + store.tfSec - 1)
}

/** TradingView's "Select date": a date and time, then the replay starts there */
async function startAtDate() {
  const m1 = manifest.timeframes.M1
  const z = tf === 'D1' ? 'UTC' : zone
  const v = toInputValue(displayTime(replay?.cursorTime ?? store.bars[store.bars.length - 1]?.time ?? firstStart()))
  const ymd = (t: number) => toInputValue(displayTime(t)).slice(0, 10)
  const got = await askDate({ date: v.slice(0, 10), time: v.slice(11, 16) }, { min: ymd(m1[0].from), max: ymd(m1[m1.length - 1].to), first: 'Select the first available day' })
  if (got === null) return
  setStartMode(got === 'first' ? 'first' : 'date')
  if (got === 'first') return startAt(firstStart())
  const t = parseZoned(`${got.date}T${got.time}`, z)
  if (t === null) return toast('Choose a date and time.', 'bad')
  if (t < m1[0].from || t > m1[m1.length - 1].to) return toast('No candles at that date.', 'bad')
  startAt(Math.max(t, firstStart()))
}

/** run a start mode: bar = pick on the chart, the others start at once */
async function runStart(m: StartMode) {
  if (m === 'date') return startAtDate()
  setStartMode(m)
  if (m === 'random') return startRandom()
  if (m === 'first') return startAt(firstStart())
  // bar: pick on the chart. In replay the candles after the replay point stay hidden, as in
  // TradingView; Cancel goes back to this replay, a new start replaces it.
  stopPlay()
  setPicking(true)
}

function placePick(i: number) {
  const b = store.bars[Math.max(0, Math.min(i, shown.length - 1))]
  if (!b) return
  pickTime = b.time
  syncPick()
}

/** arrow keys: one candle (Shift: ten), and scroll along when the line leaves the screen */
function nudgePick(step: number) {
  const i = pickIndex()
  if (i === null) return
  placePick(i + step)
  const r = chart.timeScale().getVisibleLogicalRange()
  const j = pickIndex()!
  if (r && (j < r.from + 2 || j > r.to - 2)) {
    const span = r.to - r.from
    chart.timeScale().setVisibleLogicalRange({ from: j - span * 0.7, to: j + span * 0.3 })
  }
}

/** Random: start the replay at once, at the end of a random candle of this timeframe */
function startRandom() {
  startAt(randomStart())
}

function confirmPick() {
  if (pickTime === null) return
  const i = pickIndex()
  const b = i === null ? null : store.bars[i]
  // start at the end of the chosen candle: it is the last one shown
  if (b) void startReplay(b.time + store.tfSec - 1)
}

function randomStart(): number {
  const m1 = manifest.timeframes.M1
  const from = m1[0].from + 7 * 86400 // leave history for indicators
  const to = m1[m1.length - 1].to - 2 * 86400 // leave something to replay
  return Math.floor(from + Math.random() * Math.max(0, to - from))
}

async function startReplay(t: number, session?: ReplaySession) {
  stopPlay()
  setPicking(false)
  const r = new Replay(manifest, { ...DEFAULT_CONFIG, contractSize: current().contract, quoteJpy: current().quote === 'JPY' })
  const span = currentSpan()
  await withBusy(async () => {
    if (session) await r.resume(session)
    else await r.start(t)
    await store.loadAround(r.cursorTime)
    replay = r
    trade.attach(r.account)
    setReplayUI(true)
    render()
    showLatest(Math.min(span, 200))
    saveSession(true)
  })
  showReplayHelp()
}

async function exitReplay() {
  stopPlay()
  saveSession(true)
  trade.detach()
  replay = null
  setReplayUI(false)
  await withBusy(async () => {
    await store.loadAround(null)
    render()
    showLatest(currentSpan())
  })
}

async function stepOnce(): Promise<boolean> {
  const r = replay
  if (!r) return false
  let moved = false
  await withBusy(async () => {
    moved = await r.step(store)
    if (moved) {
      render({ incremental: true })
      keepCursorInView()
      saveSession()
    }
  })
  if (!moved) toast('End of data, replay finished.')
  return moved
}

/** Step back one candle: undoes the last step, trades opened after it included. */
function stepBack() {
  const r = replay
  if (!r) return
  stopPlay()
  if (!r.back()) {
    toast(r.cursorTime > r.startTime ? 'Can only go back over steps made since you opened this session. Use Restart to start over.' : 'This is the start point.', 'bad')
    return
  }
  trade.attach(r.account)
  render()
  saveSession()
}

/** Scroll along when the newest candle reaches the right edge (like a live chart). */
function keepCursorInView() {
  const r = chart.timeScale().getVisibleLogicalRange()
  if (!r) return
  const n = shown.length
  if (n - 1 > r.to - 2 && n - 1 < r.to + 20) {
    const span = r.to - r.from
    chart.timeScale().setVisibleLogicalRange({ from: n - span * 0.85, to: n + span * 0.15 })
  }
}

let playTimer = 0

function stopPlay() {
  playing = false
  clearTimeout(playTimer)
  if (indicatorTimer) runIndicators()
  syncPlayButton()
}

function play() {
  if (!replay) return
  playing = true
  syncPlayButton()
  const tick = async () => {
    if (!playing) return
    const t0 = performance.now()
    const ok = await stepOnce()
    if (!ok) return stopPlay()
    playTimer = window.setTimeout(tick, Math.max(0, 1000 / speed - (performance.now() - t0)))
  }
  void tick()
}

/** back to View: the session stays, but ask first */
async function leaveReplay() {
  if (!replay) return true
  stopPlay()
  const ok = await ask('Your session is kept.', { title: 'Leave replay?', ok: 'Leave replay', cancel: 'Stay' })
  if (ok && replay) await exitReplay()
  return ok
}

function setHideDate(on: boolean) {
  if (!replay) return
  replay.hideDate = on
  chart.applyOptions({}) // re-run time formatters
  render()
  saveSession(true)
}

function buildReplayControls() {
  viewBtn.addEventListener('click', () => {
    if (picking) setPicking(false)
    void leaveReplay()
  })
  modeSel.addEventListener('change', () => {
    const want = modeSel.value
    // the select follows the real mode, which changes only once the user agrees
    modeSel.value = replay ? 'replay' : 'view'
    ;(want === 'replay' ? replayBtn : viewBtn).click()
  })
  replayBtn.addEventListener('click', () => {
    if (replay) return
    closeDevPanels()
    if (picking) return setPicking(false)
    const saved = load<ReplaySession | null>(KEY.replay, null)
    if (!saved) return setPicking(true)
    modeSel.value = 'view'
    void ask('Positions, orders and history from your last session are still saved.', { title: 'Resume replay?', ok: 'Resume', cancel: 'New session' }).then((ok) =>
      ok ? startReplay(saved.cursorTime, saved) : setPicking(true),
    )
  })

  pickBar.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-p]')?.dataset.p
    if (act === 'date') void runStart('date')
    if (act === 'random') void runStart('random')
    if (act === 'start') confirmPick()
    if (act === 'cancel') setPicking(false)
  })

  // choose the start candle, as in TradingView: the line and the dimmed future follow the cursor,
  // dragging scrolls the chart, a click starts the replay at that candle.
  // A line set by Random, the arrows or the context menu can be dragged and confirmed with Start / Enter.
  // Capture phase on the wrapper runs before chart and drawing handlers.
  const plotX = (e: PointerEvent) => e.clientX - chartEl.getBoundingClientRect().left
  /** is the pointer on the chosen line: a few px either side, wider for fingers */
  const onPickLine = (e: PointerEvent) => {
    const i = pickIndex()
    const x = i === null ? null : chart.timeScale().logicalToCoordinate(i as Logical)
    if ((e.target as HTMLElement).closest('.pick-mark')) return true
    return x !== null && Math.abs(plotX(e) - x) <= (e.pointerType === 'mouse' ? 7 : 18)
  }
  /** a press that is not on the line: a click if it stays put, a chart scroll if it moves */
  let press: { x: number; y: number; id: number } | null = null
  chartWrap.addEventListener(
    'pointerdown',
    (e) => {
      if (lineEditor.owns(e.target)) return
      if (!picking || e.button !== 0 || (e.target as HTMLElement).closest('.pick-bar, .legend-stack')) return
      if (indexAtX(plotX(e)) === null) return
      if (pickTime !== null && onPickLine(e)) {
        e.stopPropagation()
        e.preventDefault()
        pickDragging = true
        chartWrap.setPointerCapture(e.pointerId)
        return
      }
      // let the chart have it, so it can scroll
      press = { x: e.clientX, y: e.clientY, id: e.pointerId }
    },
    true,
  )
  chartWrap.addEventListener(
    'pointermove',
    (e) => {
      if (!picking) return
      const i = indexAtX(plotX(e))
      if (pickDragging) {
        e.stopPropagation()
        if (i !== null) placePick(i)
      }
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) press = null
      const near = !pickDragging && pickTime !== null && e.pointerType === 'mouse' && onPickLine(e)
      chartWrap.classList.toggle('pick-near', near || pickDragging)
      // hover line snaps to the candle under the cursor and shows its time; the future after it is dimmed
      const x = i === null ? null : chart.timeScale().logicalToCoordinate(i as Logical)
      const hover = x !== null && !pickDragging && !near && e.pointerType !== 'touch'
      pickLine.hidden = !hover
      pickHoverX = hover ? x : null
      if (hover) {
        pickLine.style.left = `${x}px`
        pickLine.firstElementChild!.textContent = candleLabel(store.bars[i!].time)
      }
      syncPick()
    },
    true,
  )
  const endDrag = (e: PointerEvent) => {
    const click = press && press.id === e.pointerId && e.type === 'pointerup'
    press = null
    pickDragging = false
    if (!picking || !click) return
    const i = indexAtX(plotX(e))
    const b = i === null ? null : store.bars[i]
    // start at the end of the clicked candle: it is the last one shown
    if (b) void startReplay(b.time + store.tfSec - 1)
  }
  chartWrap.addEventListener('pointerup', endDrag)
  chartWrap.addEventListener('pointercancel', endDrag)
  chartWrap.addEventListener('pointerleave', () => {
    pickLine.hidden = true
    chartWrap.classList.remove('pick-near')
    pickHoverX = null
    if (picking) syncPick()
  })

  replayBar.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-r]')?.dataset.r
    if (!replay) return
    if (act === 'play') playing ? stopPlay() : play()
    if (act === 'step') {
      stopPlay()
      void stepOnce()
    }
    if (act === 'back') stepBack()
    if (act === 'restart') {
      const from = replay.startTime
      void ask('Positions and history of this session are cleared.', { title: 'Restart from the start point?', ok: 'Restart', danger: true }).then((ok) => {
        if (ok) void startReplay(from)
      })
    }
    if (act === 'exit') void leaveReplay()
    if (act === 'pick') void runStart(startMode)
    if (act === 'pickmenu') {
      const r = (e.target as HTMLElement).closest('[data-r]')!.getBoundingClientRect()
      openMenu(
        r.left,
        r.top - 4,
        [
          { label: 'Select starting point', disabled: true, act: () => {} },
          { label: 'Bar', hint: 'click the chart', act: () => void runStart('bar') },
          { label: 'Date…', act: () => void runStart('date') },
          { label: 'First available date', act: () => void runStart('first') },
          { label: 'Random bar', act: () => void runStart('random') },
        ],
        true,
      )
    }
    if (act === 'more') {
      const r = (e.target as HTMLElement).closest('[data-r]')!.getBoundingClientRect()
      openMenu(r.right, r.bottom + 4, [
        { label: hideDate() ? 'Show dates' : 'Hide dates', act: () => setHideDate(!hideDate()) },
        { label: 'Save to account', act: () => void saveReplayToAccount() },
        { label: 'How replay works', act: () => showReplayHelp(true) },
        ...(innerWidth > 900 && !isPhone() ? [{ label: ws.sideShut ? 'Show side panel' : 'Hide side panel', hint: 'K', act: () => ws.toggleSide() }] : []),
        'sep',
        ...(!isPhone() && innerWidth <= 1360 ? [...zoneItems(), 'sep' as const] : []),
        { label: 'Restart', act: () => replayBar.querySelector<HTMLButtonElement>('[data-r="restart"]')!.click() },
        { label: 'Exit replay', danger: true, act: () => void leaveReplay() },
      ])
    }
  })
  const speedSel = replayBar.querySelector<HTMLSelectElement>('[data-r="speed"]')!
  for (const s of [1, 2, 5, 10, 20]) speedSel.add(new Option(`${s}×`, String(s), false, s === speed))
  speedSel.addEventListener('change', () => {
    speed = Number(speedSel.value)
    save(KEY.speed, speed)
  })
  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    if (e.altKey) return // Alt+Shift+→ is "scroll to the newest candle", handled below
    if (picking) {
      if (e.key === 'Escape') setPicking(false)
      else if (e.key === 'Enter') {
        if (tag !== 'BUTTON') confirmPick() // a focused button does its own thing
      }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        nudgePick((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1))
      }
      return
    }
    if (tag === 'BUTTON') return
    if (!replay) return
    if (e.key === 'ArrowLeft' && e.shiftKey) {
      e.preventDefault()
      stepBack()
      return
    }
    if (e.key === 'ArrowRight' && e.shiftKey) {
      e.preventDefault()
      stopPlay()
      void stepOnce()
    } else if (e.key === ' ') {
      e.preventDefault()
      playing ? stopPlay() : play()
    }
  })
}

// ---------- controls ----------

/** Right click on the chart: drawing actions, a line at this price, orders at this price in replay. */
function buildContextMenu() {
  // touch: hold still on the chart to get the same menu (iOS never sends contextmenu)
  let hold: { id: number; x: number; y: number; timer: number } | null = null
  let heldAt = 0
  const cancelHold = () => {
    if (hold) clearTimeout(hold.timer)
    hold = null
  }
  chartWrap.addEventListener('pointerdown', (e) => {
    cancelHold()
    if (lineEditor.owns(e.target)) return
    if (e.pointerType !== 'touch' || picking || pickResolve) return
    const { clientX: x, clientY: y } = e
    hold = {
      id: e.pointerId,
      x,
      y,
      timer: window.setTimeout(() => {
        hold = null
        if (openChartMenu(x, y)) {
          heldAt = Date.now()
          navigator.vibrate?.(15)
        }
      }, 500),
    }
  })
  chartWrap.addEventListener('pointermove', (e) => {
    if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) cancelHold()
  })
  for (const t of ['pointerup', 'pointercancel'] as const) chartWrap.addEventListener(t, cancelHold)
  chartWrap.addEventListener('contextmenu', (e) => {
    // Android also sends contextmenu on a long press: the hold above already handled it
    if (Date.now() - heldAt < 1500 || openChartMenu(e.clientX, e.clientY)) e.preventDefault()
  })
}

/** The chart menu at a screen point; false when the point is off the price pane. */
function openChartMenu(cx: number, cy: number): boolean {
  {
    const rect = chartEl.getBoundingClientRect()
    const x = cx - rect.left
    const y = cy - rect.top
    if (x < 0 || y < 0 || x > rect.width || y > chart.panes()[0].getHeight()) return false
    const price = candles.coordinateToPrice(y)
    const pt = drawings.pointAt(x, y)
    const hit = drawings.hitAt(x, y)
    const pxs = price === null ? '' : px(price)
    const items: MenuItem[] = []

    if (hit) {
      drawings.select(hit)
      items.push(
        { label: 'Duplicate drawing', hint: 'Ctrl+D', act: () => drawings.duplicate(hit) },
        { label: 'Delete drawing', hint: 'Del', danger: true, act: () => drawings.removeSelected() },
        'sep',
      )
    }

    if (duelBars && price !== null) {
      const d = duel.menuAt(price)
      if (d.length) items.push(...d.map((x) => ({ label: x.label, hint: 'order', act: x.act })), 'sep')
    }

    if (replay && price !== null) {
      const pend = trade.pendingItems(price)
      if (pend.length) items.push(...pend, 'sep')
    }

    if (pt && price !== null) {
      items.push(
        { label: `Horizontal line at ${pxs}`, act: () => drawings.addAt('hline', { t: pt.t, p: price }) },
        { label: `Copy price ${pxs}`, act: () => void navigator.clipboard?.writeText(pxs) },
      )
    }
    if (!replay && !duelBars && !btOpen()) {
      items.push({
        label: 'Start replay from this candle',
        act: () => {
          const l = chart.timeScale().coordinateToLogical(x)
          if (l === null) return
          const bar = store.bars[Math.max(0, Math.min(Math.round(l), store.bars.length - 1))]
          // same confirm step as the Replay button: the line can still be moved
          setPicking(true, bar.time)
        },
      })
    }
    items.push(
      'sep',
      { label: magnetLabel(drawings.magnet), hint: 'switch', act: () => drawTools.cycleMagnet() },
      { label: 'Chart settings…', act: openChartSettings },
      {
        label: 'Reset chart scale',
        act: () => {
          chart.priceScale('right').applyOptions({ autoScale: true })
          showLatest(currentSpan())
        },
      },
    )
    if (drawings.drawings.length) {
      items.push({ label: 'Delete all drawings', danger: true, act: () => void askClear().then((ok) => ok && drawings.clear()) })
    }
    openMenu(cx, cy, items)
    return true
  }
}

function syncTFButtons() {
  updateWatermark()
  drawings.setTF(tf)
  for (const b of tfsEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tf === tf))
  tfSel.value = tf
}

function buildControls() {
  for (const t of TIMEFRAMES) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = t
    b.dataset.tf = t
    b.addEventListener('click', () => t !== tf && void switchTF(t))
    tfsEl.append(b)
    tfSel.add(new Option(t, t))
  }
  tfSel.addEventListener('change', () => void switchTF(tfSel.value as TF))
  syncTFButtons()

  for (const z of ZONES) zoneEl.add(new Option(z.label, z.id, false, z.id === zone))
  zoneEl.addEventListener('change', () => {
    const r = chart.timeScale().getVisibleLogicalRange()
    zone = zoneEl.value
    save(KEY.zone, zone)
    shift = makeShifter(zone)
    render()
    mq5?.refreshTimes()
    if (r) chart.timeScale().setVisibleLogicalRange(r)
  })

  gotoForm.addEventListener('submit', (e) => {
    e.preventDefault()
    const t = parseZoned(gotoInput.value, tf === 'D1' ? 'UTC' : zone)
    if (t !== null) void goTo(t)
  })

  $('latest').addEventListener('click', () => void goLatest())
  toLatest.addEventListener('click', () => void goLatest())
  addEventListener('keydown', (e) => {
    if (!(e.altKey && e.shiftKey && e.key === 'ArrowRight')) return
    const tag = (e.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    e.preventDefault()
    void goLatest()
  })
  $('cs-btn').addEventListener('click', openChartSettings)

  buildContextMenu()

  chart.subscribeCrosshairMove((p) => {
    updateLegend(p)
    const i = p.logical !== undefined && p.point ? Math.round(p.logical) : shown.length - 1
    indicators.legend(Math.min(Math.max(i, 0), shown.length - 1))
    updateDataWin(p.logical !== undefined && p.point ? i : -1)
  })

  const indBtn = $('ind-btn')
  const indMenu = $('ind-menu')
  const renderMenu = indicators.buildMenu(indMenu)
  const setMenu = (open: boolean) => {
    if (open) renderMenu()
    indMenu.hidden = !open
    indBtn.setAttribute('aria-expanded', String(open))
    if (open) {
      // keep the menu inside the viewport on narrow screens
      indMenu.style.left = '0px'
      const r = indMenu.getBoundingClientRect()
      const overflow = r.right - (document.documentElement.clientWidth - 8)
      if (overflow > 0) indMenu.style.left = `${-Math.min(overflow, r.left - 8)}px`
    }
  }
  indBtn.addEventListener('click', () => setMenu(indMenu.hasAttribute('hidden')))
  document.addEventListener('pointerdown', (e) => {
    if (!indMenu.hasAttribute('hidden') && !(e.target as HTMLElement).closest('.ind-wrap')) setMenu(false)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !indMenu.hasAttribute('hidden')) setMenu(false)
  })
  chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange)
  buildReplayControls()
  btBtn?.addEventListener('click', () => void setBacktest(!btOpen()))
  mq5Btn?.addEventListener('click', () => void setMq5(!mq5Open()))
  // narrow toolbars: what does not fit
  $('tb-more').addEventListener('click', (e) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    openMenu(r.right, r.bottom + 4, [
      ...(isPhone()
        ? [
            {
              label: 'Drawing tools',
              hint: document.body.classList.contains('draw') ? 'on' : '',
              act: () => void document.body.classList.toggle('draw'),
            },
            ...(duelBars ? [] : [{ label: 'Account', act: () => $('acct-btn').click() }]),
          ]
        : []),
      ...(replay || duelBars
        ? []
        : [
            {
              label: 'Go to date…',
              act: () =>
                void askText('Date and time (YYYY-MM-DD HH:MM)', gotoInput.value.replace('T', ' ')).then((v) => {
                  const t = v === null ? null : parseZoned(v.trim().replace(' ', 'T'), tf === 'D1' ? 'UTC' : zone)
                  if (v !== null && t === null) toast('That is not a date. Example: 2024-03-08 14:30', 'bad')
                  if (t !== null) void goTo(t)
                }),
            },
            { label: 'Latest candle', act: () => void goLatest() },
          ]),
      ...(duelHard && duelBars ? [] : zoneItems()),
      'sep',
      { label: 'Data window', hint: dataWin.hidden ? '' : 'on', act: () => setDataWin(!!dataWin.hidden) },
      { label: 'Snapshot: download image', act: () => void shotBlob().then((b) => b && downloadShot(b)) },
      { label: document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen', act: () => fsBtn.click() },
      { label: 'Chart settings…', act: openChartSettings },
    ])
  })
}

if (import.meta.env.DEV) {
  ;(window as unknown as Record<string, unknown>).__rc = {
    chart,
    candles,
    getStore: () => store,
    getReplay: () => replay,
    getShown: () => shown,
    drawings,
    indicators,
    trade,
    stepOnce,
    startReplay,
    getBacktest: () => bt,
    setBacktest,
    getMq5: () => mq5,
    setMq5,
    duel,
    lineEditor,
  }
}

// ---------- instrument picker ----------

function buildSymbolPicker(list: SymbolInfo[]) {
  const el = $<HTMLSelectElement>('symbol')
  const items = list.length ? list : [{ symbol: current().symbol, label: current().label }]
  el.innerHTML = items.map((x) => `<option value="${x.symbol}" ${x.symbol === current().symbol ? 'selected' : ''}>${x.symbol}</option>`).join('')
  el.title = current().label
  el.addEventListener('change', () => {
    if (duel.active) {
      el.value = current().symbol
      return
    }
    stopPlay()
    if (replay) saveSession(true)
    // every pair has its own drawings, replay session and price format: start the page fresh
    setCurrent(el.value)
    location.reload()
  })
}

// ---------- boot ----------

async function boot() {
  showOverlay('Loading data…')
  try {
    const list = await loadSymbols().catch((): SymbolInfo[] => [])
    if (list.length && !list.some((x) => x.symbol === current().symbol)) {
      // remembered pair has no data any more: fall back to the first one
      setCurrent(list[0].symbol)
      location.reload()
      return
    }
    buildSymbolPicker(list)
    symbolList = list
    manifest = await loadManifest(current().symbol)
  } catch {
    showOverlay(
      'No data yet. From the repo folder run:' +
        '<code>python tools/export_mt5.py</code><code>python tools/build_data.py --strict</code>',
    )
    return
  }
  drawings.setDigits(current().digits)
  indicators.load(load<IndicatorConfig[]>(KEY.indicators, []))
  buildControls()
  store = new SeriesStore(manifest, tf)
  try {
    await store.loadAround(null)
  } catch (err) {
    showOverlay(`Could not load data: ${(err as Error).message}`)
    return
  }
  render()
  showLatest(SPAN)
  if (sessionStorage.getItem('rc.resumeReplay')) {
    // a replay from the account on another pair: the page reloaded onto that pair
    sessionStorage.removeItem('rc.resumeReplay')
    const s = load<ReplaySession | null>(KEY.replay, null)
    if (s) void startReplay(s.cursorTime, s)
  }
  void account.init().then(() => {
    syncSaveState()
    const q = new URLSearchParams(location.search)
    const play = q.get('play')
    const n = Number(q.get('round'))
    if (play && n > 0) {
      // came from the duel page: play this round, keep the URL clean for reloads
      history.replaceState(null, '', location.pathname)
      void account.requireLogin().then((ok) => {
        if (ok) void duel.startRound(play.toUpperCase(), n)
      })
    }
  })
  gotoInput.value = toInputValue(displayTime(store.bars[store.bars.length - 1].time))
  showOverlay(null)
}

void boot()

// dev only: poke at the chart from the console
if (import.meta.env.DEV) Object.assign(window, { __rc: { chart, cmpLine, drawings } })
