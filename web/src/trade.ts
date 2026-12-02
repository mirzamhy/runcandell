import {
  LineStyle,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts'
import { openMenu, type MenuItem } from './ctxmenu'
import { alpha } from './chartsettings'
import { TradeError, stats, type Account, type AccountEvent, type PendingType, type Side, type ClosedTrade } from './engine/account'
import { moveLine, type Levels, type LineField, type LineRule } from './engine/orderlines'
import { lotsForRisk } from './engine/sizing'
import type { LineLabel } from './linelook'
import { canvas2d } from './shared/page'
import { current, digits, px, pxStep } from './current'
import { type EditTarget, type LineEditor } from './lineeditor'

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
const fmtMoney = (n: number, sign = false) => (sign && n > 0 ? '+' : '') + money.format(n)
const fmtPx = (n: number | null) => (n === null ? '–' : px(n))
const roundPx = (n: number) => Number(n.toFixed(digits()))
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const COLORS = { buy: '#2fd4b0', sell: '#ff6b5e', sl: '#ff6b5e', tp: '#2fd4b0', pending: '#f5b84b', entry: '#c4c4d2' }
const TYPE = { market: 'Market', limit: 'Limit', stop: 'Stop' }
const tone = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '')

type Tab = 'pos' | 'orders' | 'hist' | 'perf'
const TABS: [Tab, string][] = [
  ['pos', 'Positions'],
  ['orders', 'Orders'],
  ['hist', 'History'],
  ['perf', 'Performance'],
]

/** how the ticket sizes a trade, remembered on this device */
const SIZE_KEY = 'rc.v2.size'
function loadSizing(): { mode: 'risk' | 'lot'; risk: number; lot: number } {
  const def = { mode: 'lot' as const, risk: 1, lot: 0.1 }
  try {
    const v = JSON.parse(localStorage.getItem(SIZE_KEY) ?? '{}')
    return { mode: v.mode === 'risk' ? 'risk' : 'lot', risk: v.risk > 0 ? v.risk : def.risk, lot: v.lot > 0 ? v.lot : def.lot }
  } catch {
    return def
  }
}
const REASON: Record<string, string> = { tp: 'TP', sl: 'SL', manual: 'Manual', stopout: 'Stop-out', signal: 'Signal', time: 'Time', end: 'End of data' }

// ---------- toast ----------

let toastHost: HTMLElement | null = null

export function toast(msg: string, kind: 'info' | 'good' | 'bad' = 'info') {
  if (!toastHost) {
    toastHost = document.createElement('div')
    toastHost.className = 'toasts'
    toastHost.setAttribute('role', 'status')
    toastHost.setAttribute('aria-live', 'polite')
    document.body.append(toastHost)
  }
  const el = document.createElement('div')
  el.className = `toast ${kind}`
  el.textContent = msg
  toastHost.append(el)
  setTimeout(() => el.remove(), 3200)
}

// ---------- order lines on the chart (draggable, MT5 style) ----------

/** `${kind}:${id}`; kinds: entry, sl, tp (positions), order, osl, otp (pending), tk (ticket preview), new (SL/TP being pulled out) */
type LineKey = string
type DragKind = 'entry' | 'sl' | 'tp' | 'order' | 'osl' | 'otp' | 'tk'

export type ReplaySel =
  | { kind: 'pos'; id: number; field: LineField }
  | { kind: 'order'; id: number; field: LineField }
  | { kind: 'ticket'; field: LineField }

interface DragState {
  key: LineKey
  id: number
  kind: DragKind
  /** ticket preview field when kind = tk */
  field?: 'price' | 'sl' | 'tp'
  pointerId: number
  startX: number
  startY: number
  armY: number
  startPrice: number
  moved: boolean
  levels?: Levels
}

export interface TicketPreview {
  price: number | null
  sl: number | null
  tp: number | null
}

const HIT_Y = 8
const HIT_TOUCH = 20
const ARM_PX = 4

class OrderLines {
  private lines = new Map<LineKey, IPriceLine>()
  private drag: DragState | null = null
  private tap: { sel: ReplaySel; x: number; y: number; t: number; pointer: number } | null = null
  private readonly chart: IChartApi
  private readonly series: ISeriesApi<'Candlestick'>
  private readonly host: HTMLElement
  private readonly getAccount: () => Account | null
  private readonly onModified: () => void
  /** a click (no drag) on a position or order line */
  onClick: (kind: 'entry' | 'order', id: number, clientX: number, clientY: number) => void = () => {}
  getTicket: () => TicketPreview | null = () => null
  getTicketRule: () => { rule: LineRule; levels: Levels } | null = () => null
  setTicketLevels: (l: Levels) => void = () => {}
  isTouch: () => boolean = () => matchMedia('(pointer: coarse)').matches
  owns: (target: EventTarget | null) => boolean = () => false
  getSelection: () => ReplaySel | null = () => null
  onSelect: (sel: ReplaySel, fromTouch: boolean) => void = () => {}
  pushUndo: () => void = () => {}
  /** the line whose label is at this point */
  labelAt: (x: number, y: number) => string | null = () => null
  trimUndo: () => void = () => {}

  constructor(chart: IChartApi, series: ISeriesApi<'Candlestick'>, host: HTMLElement, getAccount: () => Account | null, onModified: () => void) {
    this.chart = chart
    this.series = series
    this.host = host
    this.getAccount = getAccount
    this.onModified = onModified
    host.addEventListener('pointerdown', (e) => this.down(e), true)
    host.addEventListener('pointermove', (e) => this.move(e), true)
    host.addEventListener('pointerup', (e) => this.up(e), true)
    host.addEventListener('pointercancel', (e) => this.cancel(e), true)
  }

  clear() {
    for (const l of this.lines.values()) this.series.removePriceLine(l)
    this.lines.clear()
  }

  sync() {
    const acc = this.getAccount()
    const touch = this.isTouch()
    const sel = this.getSelection()
    const want = new Map<LineKey, Parameters<ISeriesApi<'Candlestick'>['createPriceLine']>[0]>()
    const style = (active: boolean, color: string, mouseStyle: LineStyle, mouseWidth: 1 | 2 = 1) => {
      if (!touch) return { color, lineWidth: mouseWidth, lineStyle: mouseStyle }
      return active
        ? { color, lineWidth: 2 as const, lineStyle: LineStyle.Solid }
        : { color: alpha(color, 0.55), lineWidth: 1 as const, lineStyle: LineStyle.Dotted }
    }
    if (acc) {
      for (const p of acc.positions) {
        const pnl = acc.positionPnl(p)
        const isSel = sel?.kind === 'pos' && sel.id === p.id
        want.set(`entry:${p.id}`, {
          price: p.entry,
          color: touch && sel && !isSel ? alpha(COLORS.entry, 0.55) : COLORS.entry,
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: false,
          title: `${p.side === 'buy' ? 'Buy' : 'Sell'} ${p.lots.toFixed(2)}  ${fmtMoney(pnl, true)}`,
        })
        if (p.sl !== null) {
          const risk = acc.pnl(p.side, p.entry, p.sl, p.lots)
          want.set(`sl:${p.id}`, {
            price: p.sl,
            ...style(isSel && sel.field === 'sl', COLORS.sl, LineStyle.Dashed),
            axisLabelVisible: false,
            title: `SL ${fmtMoney(risk, true)}`,
          })
        }
        if (p.tp !== null) {
          const gain = acc.pnl(p.side, p.entry, p.tp, p.lots)
          want.set(`tp:${p.id}`, {
            price: p.tp,
            ...style(isSel && sel.field === 'tp', COLORS.tp, LineStyle.Dashed),
            axisLabelVisible: false,
            title: `TP ${fmtMoney(gain, true)}`,
          })
        }
      }
      for (const o of acc.orders) {
        const isSel = sel?.kind === 'order' && sel.id === o.id
        want.set(`order:${o.id}`, {
          price: o.price,
          ...style(isSel && sel.field === 'entry', COLORS.pending, LineStyle.Dashed, 2),
          axisLabelVisible: false,
          title: `${o.side === 'buy' ? 'Buy' : 'Sell'} ${o.type} ${o.lots.toFixed(2)}`,
        })
        // on touch, SL/TP of pending orders are drawn only when that order is selected
        if (!touch || isSel) {
          if (o.sl !== null)
            want.set(`osl:${o.id}`, {
              price: o.sl,
              ...style(isSel && sel.field === 'sl', COLORS.sl, LineStyle.Dotted),
              axisLabelVisible: false,
              title: 'Order SL',
            })
          if (o.tp !== null)
            want.set(`otp:${o.id}`, {
              price: o.tp,
              ...style(isSel && sel.field === 'tp', COLORS.tp, LineStyle.Dotted),
              axisLabelVisible: false,
              title: 'Order TP',
            })
        }
      }
      // ticket preview: the pending price and SL/TP typed in the ticket, draggable before the order exists
      const tk = this.getTicket()
      const isTkSel = sel?.kind === 'ticket'
      const tkLine = (field: 'price' | 'sl' | 'tp', lf: LineField, v: number | null, color: string, title: string) => {
        if (v !== null && Number.isFinite(v))
          want.set(`tk:${field}`, {
            price: v,
            ...style(!!isTkSel && sel.field === lf, color, LineStyle.LargeDashed),
            axisLabelVisible: false,
            title,
          })
      }
      if (tk) {
        tkLine('price', 'entry', tk.price, COLORS.pending, 'Order price')
        tkLine('sl', 'sl', tk.sl, COLORS.sl, 'Ticket SL')
        tkLine('tp', 'tp', tk.tp, COLORS.tp, 'Ticket TP')
      }
    }
    for (const [k, l] of this.lines) {
      if (!want.has(k) && !k.startsWith('new:')) {
        this.series.removePriceLine(l)
        this.lines.delete(k)
      }
    }
    for (const [k, opts] of want) {
      if (this.drag?.moved) {
        if (this.drag.kind === 'tk' && k.startsWith('tk:')) continue
        if ((this.drag.kind === 'order' || this.drag.kind === 'osl' || this.drag.kind === 'otp') && (k === `order:${this.drag.id}` || k === `osl:${this.drag.id}` || k === `otp:${this.drag.id}`)) continue
        if (this.drag.key === k && this.drag.kind !== 'entry') continue
      }
      const l = this.lines.get(k)
      if (l) l.applyOptions(opts)
      else this.lines.set(k, this.series.createPriceLine(opts))
    }
  }

  /** what linelook.ts draws, straight from the lines so a drag shows at once */
  look(): { labels: LineLabel[]; zones: { t: number; entry: number; sl: number | null; tp: number | null }[] } {
    const touch = this.isTouch()
    const labels = [...this.lines].map(([k, l]) => {
      const o = l.options()
      return { price: o.price, color: o.color, title: o.title, key: k as string, drag: !touch && !k.startsWith('entry:') }
    })
    const at = (k: LineKey) => this.lines.get(k)?.options().price ?? null
    const zones = (this.getAccount()?.positions ?? []).map((p) => ({ t: p.openTime, entry: p.entry, sl: at(`sl:${p.id}`), tp: at(`tp:${p.id}`) }))
    return { labels, zones }
  }

  private local(e: PointerEvent) {
    const r = this.host.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  private hit(x: number, y: number, slop = HIT_Y): { key: LineKey; id: number; kind: DragKind; field?: 'price' | 'sl' | 'tp' } | null {
    // the price-axis label counts too: it is the easiest thing to grab
    if (x > this.host.clientWidth || y > this.chart.panes()[0].getHeight()) return null
    const label = this.labelAt(x, y) as LineKey | null
    let best: { key: LineKey; d: number } | null = label && this.lines.has(label) ? { key: label, d: 0 } : null
    for (const [key, line] of best ? [] : this.lines) {
      if (key.startsWith('new:')) continue
      const ly = this.series.priceToCoordinate(line.options().price)
      if (ly === null) continue
      const d = Math.abs(ly - y)
      // SL/TP can sit on the entry: prefer them
      const bias = key.startsWith('entry:') || key.startsWith('order:') ? 1.5 : 0
      if (d <= slop && (!best || d + bias < best.d)) best = { key, d: d + bias }
    }
    if (!best) return null
    const [kind, id] = best.key.split(':')
    if (kind === 'tk') return { key: best.key, id: 0, kind: 'tk', field: id as DragState['field'] }
    return { key: best.key, id: Number(id), kind: kind as DragKind }
  }

  private hitToSel(h: NonNullable<ReturnType<OrderLines['hit']>>): ReplaySel {
    if (h.kind === 'tk') return { kind: 'ticket', field: h.field === 'price' ? 'entry' : h.field! }
    if (h.kind === 'order' || h.kind === 'osl' || h.kind === 'otp') {
      return { kind: 'order', id: h.id, field: h.kind === 'order' ? 'entry' : h.kind === 'osl' ? 'sl' : 'tp' }
    }
    if (h.kind === 'sl' || h.kind === 'tp') return { kind: 'pos', id: h.id, field: h.kind }
    const acc = this.getAccount()
    const p = acc?.positions.find((x) => x.id === h.id)
    return { kind: 'pos', id: h.id, field: p && p.sl === null && p.tp !== null ? 'tp' : 'sl' }
  }

  private down(e: PointerEvent) {
    if (this.owns(e.target)) return
    // buttons and bars over the chart keep their own clicks, even where a line runs behind them
    if (!this.chart.chartElement().contains(e.target as Node) || this.host.classList.contains('picking')) return
    if (e.button !== 0 || !e.isPrimary || !this.getAccount()) return
    const { x, y } = this.local(e)
    const touch = e.pointerType === 'touch' || this.isTouch()
    this.tap = null
    if (touch) {
      // on touch a line tap only selects it; dragging on the chart always pans
      const h = this.hit(x, y, HIT_TOUCH)
      if (h) this.tap = { sel: this.hitToSel(h), x: e.clientX, y: e.clientY, t: e.timeStamp, pointer: e.pointerId }
      return
    }
    const h = this.hit(x, y, HIT_Y)
    if (!h) return
    const startPrice = this.lines.get(h.key)?.options().price
    if (startPrice === undefined) return
    e.stopPropagation()
    e.preventDefault()
    this.drag = { ...h, pointerId: e.pointerId, startX: x, startY: y, armY: y, startPrice, moved: false }
    try {
      this.host.setPointerCapture(e.pointerId)
    } catch {
      // the pointer already lifted (a very quick tap): the drag still works without capture
    }
    this.chart.applyOptions({ handleScroll: false, handleScale: false })
  }

  private move(e: PointerEvent) {
    if (this.owns(e.target)) return
    const { x, y } = this.local(e)
    const tp = this.tap
    if (tp && e.pointerId === tp.pointer && Math.hypot(e.clientX - tp.x, e.clientY - tp.y) > 10) this.tap = null
    const d = this.drag
    if (!d) {
      if (e.pointerType === 'touch' || this.isTouch()) return
      const h = this.getAccount() ? this.hit(x, y) : null
      if (h) this.host.style.cursor = 'ns-resize'
      else if (this.host.style.cursor === 'ns-resize') this.host.style.cursor = ''
      return
    }
    if (e.pointerId !== d.pointerId) return
    e.stopPropagation()
    const acc = this.getAccount()
    const q = acc?.quote()
    if (!acc || !q) return
    if (!d.moved) {
      if (Math.hypot(x - d.startX, y - d.startY) < ARM_PX) return
      d.moved = true
      d.armY = y
      this.onSelect(this.hitToSel(d), false)
      this.pushUndo()
    }
    const pArm = this.series.coordinateToPrice(d.armY)
    const pCur = this.series.coordinateToPrice(y)
    if (pArm === null || pCur === null || !Number.isFinite(pArm) || !Number.isFinite(pCur)) return
    const rawTarget = d.startPrice + (pCur - pArm)
    const dig = digits()

    if (d.kind === 'entry') {
      // pulling a position line out makes a TP (towards profit) or an SL (towards loss)
      const p = acc.positions.find((val) => val.id === d.id)
      if (!p) return
      const isTp = acc.pnl(p.side, p.entry, rawTarget, p.lots) > 0
      const field: LineField = isTp ? 'tp' : 'sl'
      const next = moveLine({ entry: p.entry, sl: p.sl, tp: p.tp }, field, rawTarget, {
        side: p.side,
        type: 'position',
        bid: q.bid,
        ask: q.ask,
        digits: dig,
        minStop: 0,
      })
      const price = next[field]!
      d.levels = next
      const pnl = acc.pnl(p.side, p.entry, price, p.lots)
      const opts = {
        price,
        color: isTp ? COLORS.tp : COLORS.sl,
        lineWidth: 1 as const,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: `${isTp ? 'TP' : 'SL'} ${fmtMoney(pnl, true)}`,
      }
      const key = `new:${d.id}`
      const l = this.lines.get(key)
      if (l) l.applyOptions(opts)
      else this.lines.set(key, this.series.createPriceLine(opts))
      return
    }

    if (d.kind === 'order' || d.kind === 'osl' || d.kind === 'otp') {
      const o = acc.orders.find((val) => val.id === d.id)
      if (!o) return
      const field: LineField = d.kind === 'order' ? 'entry' : d.kind === 'osl' ? 'sl' : 'tp'
      const next = moveLine({ entry: o.price, sl: o.sl, tp: o.tp }, field, rawTarget, {
        side: o.side,
        type: o.type,
        bid: q.bid,
        ask: q.ask,
        digits: dig,
        minStop: 0,
      })
      d.levels = next
      this.lines.get(`order:${o.id}`)?.applyOptions({ price: next.entry })
      if (next.sl !== null) this.lines.get(`osl:${o.id}`)?.applyOptions({ price: next.sl })
      if (next.tp !== null) this.lines.get(`otp:${o.id}`)?.applyOptions({ price: next.tp })
      return
    }

    if (d.kind === 'tk') {
      const tk = this.getTicketRule()
      if (!tk) return
      const field: LineField = d.field === 'price' ? 'entry' : d.field!
      const next = moveLine(tk.levels, field, rawTarget, tk.rule)
      d.levels = next
      if (tk.rule.type !== 'market') this.lines.get('tk:price')?.applyOptions({ price: next.entry })
      if (next.sl !== null) this.lines.get('tk:sl')?.applyOptions({ price: next.sl })
      if (next.tp !== null) this.lines.get('tk:tp')?.applyOptions({ price: next.tp })
      this.setTicketLevels(next)
      return
    }

    const p = acc.positions.find((val) => val.id === d.id)
    if (!p) return
    const next = moveLine({ entry: p.entry, sl: p.sl, tp: p.tp }, d.kind, rawTarget, {
      side: p.side,
      type: 'position',
      bid: q.bid,
      ask: q.ask,
      digits: dig,
      minStop: 0,
    })
    d.levels = next
    const price = next[d.kind]!
    this.lines.get(d.key)?.applyOptions({
      price,
      title: `${d.kind.toUpperCase()} ${fmtMoney(acc.pnl(p.side, p.entry, price, p.lots), true)}`,
    })
  }

  private cancel(e: PointerEvent) {
    if (this.tap && e.pointerId === this.tap.pointer) this.tap = null
    const d = this.drag
    if (!d || e.pointerId !== d.pointerId) return
    const moved = d.moved
    this.drag = null
    if (this.host.hasPointerCapture(e.pointerId)) {
      try {
        this.host.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
    this.chart.applyOptions({ handleScroll: true, handleScale: true })
    const temp = this.lines.get(`new:${d.id}`)
    if (temp) {
      this.series.removePriceLine(temp)
      this.lines.delete(`new:${d.id}`)
    }
    if (moved) this.trimUndo()
    this.onModified() // puts a half-dragged line back where it was
  }

  private up(e: PointerEvent) {
    if (this.owns(e.target)) return
    const tp = this.tap
    if (tp && e.pointerId === tp.pointer) {
      this.tap = null
      if (e.timeStamp - tp.t < 450) this.onSelect(tp.sel, true)
      return
    }
    const d = this.drag
    if (!d || e.pointerId !== d.pointerId) return
    e.stopPropagation()
    this.drag = null
    if (this.host.hasPointerCapture(e.pointerId)) {
      try {
        this.host.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
    this.chart.applyOptions({ handleScroll: true, handleScale: true })
    const acc = this.getAccount()
    if (!acc) return
    if (!d.moved) {
      if (d.kind === 'entry' || d.kind === 'order') this.onClick(d.kind, d.id, e.clientX, e.clientY)
      return
    }
    const temp = this.lines.get(`new:${d.id}`)
    const tempPrice = temp?.options().price
    if (temp) {
      this.series.removePriceLine(temp)
      this.lines.delete(`new:${d.id}`)
    }
    const lv = d.levels
    if (!lv) return
    try {
      if (d.kind === 'tk') this.setTicketLevels(lv)
      else if (d.kind === 'order' || d.kind === 'osl' || d.kind === 'otp') {
        const o = acc.orders.find((x) => x.id === d.id)
        if (o) acc.modifyOrder(o.id, lv.entry, lv.sl, lv.tp)
      } else if (d.kind === 'entry') {
        const p = acc.positions.find((x) => x.id === d.id)
        if (p && tempPrice !== undefined) acc.modifyPosition(p.id, lv.sl, lv.tp)
      } else {
        const p = acc.positions.find((x) => x.id === d.id)
        if (p) acc.modifyPosition(p.id, lv.sl, lv.tp)
      }
    } catch (err) {
      toast((err as Error).message, 'bad')
    }
    this.trimUndo()
    this.onModified()
  }
}

// ---------- panel ----------

export interface TradeUIOptions {
  /** right panel: account and order ticket */
  root: HTMLElement
  /** table of positions, orders, history and performance */
  dock: HTMLElement
  /** phones and tablets: SELL / BUY bar under the chart */
  sheet?: HTMLElement
  /** "Adjust on the chart": make room for the chart */
  onAdjust?: () => void
  /** an order went out */
  onPlaced?: () => void
  /** a table tab was chosen */
  onTab?: () => void
  /** show the candle at UTC time t */
  onGo?: (t: number) => void
  chartHost: HTMLElement
  chart: IChartApi
  candles: ISeriesApi<'Candlestick'>
  /** chart time of the visible candle that contains UTC time t, or null if not on screen */
  chartTimeOf: (t: number) => Time | null
  onChange: () => void
  /** trade journal (F5): button on finished trades */
  journal?: { has: (t: ClosedTrade) => boolean; open: (t: ClosedTrade) => void }
  /** one-tap SELL / BUY and a limit/stop button drawn over the chart */
  quick?: HTMLElement
  /** wait for a tap on the chart; the price there and where the tap was (for the menu) */
  pickPrice?: (label: string) => Promise<{ price: number; x: number; y: number } | null>
  editor?: LineEditor
}

export class TradeUI {
  account: Account | null = null
  private readonly lines: OrderLines
  private readonly markers: ISeriesMarkersPluginApi<Time>
  private tab: Tab = 'pos'
  private structureSig = ''
  private sel: ReplaySel | null = null
  private readonly el: Record<string, HTMLElement> = {}

  constructor(private readonly o: TradeUIOptions) {
    this.lines = new OrderLines(o.chart, o.candles, o.chartHost, () => this.account, () => {
      this.refresh()
      o.onChange()
    })
    this.markers = createSeriesMarkers(o.candles, [])
    this.build()
    this.lines.onClick = (kind, id, x, y) => this.lineMenu(kind, id, x, y)
    this.lines.getTicket = () => this.ticketPreview()
    this.lines.getTicketRule = () => this.ticketRule()
    this.lines.setTicketLevels = (l) => this.setTicketLevels(l)
    this.lines.isTouch = () => this.isTouch()
    this.lines.owns = (t) => this.o.editor?.owns(t) ?? false
    this.lines.getSelection = () => this.sel
    this.lines.onSelect = (sel) => {
      this.sel = sel
      this.lines.sync()
      this.o.editor?.sync()
    }
    this.lines.pushUndo = () => this.o.editor?.push()
    this.lines.trimUndo = () => this.o.editor?.trim()
    this.buildQuick()
  }

  private isTouch() {
    return this.o.editor?.touch ?? matchMedia('(pointer: coarse)').matches
  }

  refreshLines() {
    if (this.account) this.lines.sync()
  }

  editTarget(): EditTarget | null {
    const acc = this.account
    const q = acc?.quote()
    if (!acc || !q || !this.sel) return null
    const sel = this.sel
    const dig = digits()

    if (sel.kind === 'pos') {
      const p = acc.positions.find((x) => x.id === sel.id)
      if (!p) {
        this.sel = null
        return null
      }
      if (sel.field === 'entry') sel.field = p.sl === null && p.tp !== null ? 'tp' : 'sl'
      const rule: LineRule = { side: p.side, type: 'position', bid: q.bid, ask: q.ask, digits: dig, minStop: 0 }
      const levels: Levels = { entry: p.entry, sl: p.sl, tp: p.tp }
      return {
        id: `replay:pos:${p.id}`,
        active: sel.field,
        levels,
        locked: true,
        color: { entry: COLORS[p.side], sl: COLORS.sl, tp: COLORS.tp },
        label: (f) => {
          if (f === 'entry') return px(p.entry)
          const v = f === 'sl' ? p.sl : p.tp
          return v === null ? 'Add' : fmtMoney(acc.pnl(p.side, p.entry, v, p.lots), true)
        },
        pick: (f) => {
          if (f === 'entry') return
          sel.field = f
          if (p[f] === null) {
            const closeAt = p.side === 'buy' ? q.bid : q.ask
            const dir = (p.side === 'buy' ? 1 : -1) * (f === 'tp' ? 1 : -1)
            const next = moveLine(levels, f, closeAt + dir * this.defaultDist(closeAt), rule)
            this.o.editor?.push()
            this.act(() => acc.modifyPosition(p.id, next.sl, next.tp))
            this.o.editor?.trim()
          } else {
            this.lines.sync()
            this.o.editor?.sync()
          }
        },
        put: (f, price) => {
          if (f === 'entry') return
          const next = moveLine(levels, f, price, rule)
          this.act(() => acc.modifyPosition(p.id, next.sl, next.tp))
        },
        restore: (lv) => this.act(() => acc.modifyPosition(p.id, lv.sl, lv.tp)),
        menu: (x, y) => this.lineMenu('entry', p.id, x, y),
        done: () => {
          this.sel = null
          this.refresh()
        },
      }
    }

    if (sel.kind === 'order') {
      const o = acc.orders.find((x) => x.id === sel.id)
      if (!o) {
        this.sel = null
        return null
      }
      const rule: LineRule = { side: o.side, type: o.type, bid: q.bid, ask: q.ask, digits: dig, minStop: 0 }
      const levels: Levels = { entry: o.price, sl: o.sl, tp: o.tp }
      return {
        id: `replay:order:${o.id}:${o.side}:${o.type}`,
        active: sel.field,
        levels,
        locked: false,
        color: { entry: COLORS.pending, sl: COLORS.sl, tp: COLORS.tp },
        label: (f) => {
          if (f === 'entry') return px(o.price)
          const v = f === 'sl' ? o.sl : o.tp
          return v === null ? 'Add' : fmtMoney(acc.pnl(o.side, o.price, v, o.lots), true)
        },
        pick: (f) => {
          sel.field = f
          if ((f === 'sl' || f === 'tp') && o[f] === null) {
            const dir = (o.side === 'buy' ? 1 : -1) * (f === 'tp' ? 1 : -1)
            const next = moveLine(levels, f, o.price + dir * this.defaultDist(o.price), rule)
            this.o.editor?.push()
            this.act(() => acc.modifyOrder(o.id, next.entry, next.sl, next.tp))
            this.o.editor?.trim()
          } else {
            this.lines.sync()
            this.o.editor?.sync()
          }
        },
        put: (f, price) => {
          const next = moveLine(levels, f, price, rule)
          this.act(() => acc.modifyOrder(o.id, next.entry, next.sl, next.tp))
        },
        restore: (lv) => this.act(() => acc.modifyOrder(o.id, lv.entry, lv.sl, lv.tp)),
        menu: (x, y) => this.lineMenu('order', o.id, x, y),
        done: () => {
          this.sel = null
          this.refresh()
        },
      }
    }

    const tk = this.ticketRule()
    if (!tk) {
      this.sel = null
      return null
    }
    const locked = tk.type === 'market'
    if (locked && sel.field === 'entry') sel.field = tk.levels.sl === null && tk.levels.tp !== null ? 'tp' : 'sl'
    const lots = this.quickLots()
    return {
      id: `replay:ticket:${tk.type}:${tk.rule.side}`,
      active: sel.field,
      levels: tk.levels,
      locked,
      color: { entry: locked ? COLORS[tk.rule.side] : COLORS.pending, sl: COLORS.sl, tp: COLORS.tp },
      label: (f) => {
        if (f === 'entry') return px(tk.levels.entry)
        const v = f === 'sl' ? tk.levels.sl : tk.levels.tp
        return v === null ? 'Add' : fmtMoney(acc.pnl(tk.rule.side, tk.levels.entry, v, lots), true)
      },
      pick: (f) => {
        if (f === 'entry' && locked) return
        sel.field = f
        if ((f === 'sl' || f === 'tp') && tk.levels[f] === null) {
          const ref = locked ? (tk.rule.side === 'buy' ? q.bid : q.ask) : tk.levels.entry
          const dir = (tk.rule.side === 'buy' ? 1 : -1) * (f === 'tp' ? 1 : -1)
          const next = moveLine(tk.levels, f, ref + dir * this.defaultDist(ref), tk.rule)
          this.o.editor?.push()
          this.setTicketLevels(next)
          this.o.editor?.trim()
        } else {
          this.lines.sync()
          this.o.editor?.sync()
        }
      },
      put: (f, price) => {
        if (f === 'entry' && locked) return
        const next = moveLine(tk.levels, f, price, tk.rule)
        this.setTicketLevels(next)
      },
      restore: (lv) => this.setTicketLevels(lv),
      done: () => {
        this.sel = null
        this.lines.sync()
        this.o.editor?.sync()
      },
    }
  }

  // ---------- quick order over the chart ----------

  /** Lots from the ticket, or the default when it holds nothing usable. */
  private quickLots() {
    const l = this.num('lots')
    return l && Number.isFinite(l) && l > 0 ? l : this.sizing.lot
  }

  private buildQuick() {
    const q = this.o.quick
    if (!q) return
    q.innerHTML = `
      <button type="button" class="sell" data-q="sell"><small>SELL</small><span data-q-bid>–</span></button>
      <span class="dq-spread" data-q-spread></span>
      <button type="button" class="buy" data-q="buy"><small>BUY</small><span data-q-ask>–</span></button>
      <button type="button" class="rq-pend" data-q="pending" title="Place a limit or stop order: tap the chart at its price">Limit / Stop</button>`
    q.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-q]')?.dataset.q
      if (act === 'sell' || act === 'buy') this.quickMarket(act)
      if (act === 'pending') void this.quickPending()
    })
  }

  private quickMarket(side: Side) {
    const acc = this.account
    if (!acc) return
    const lots = this.quickLots()
    this.act(() => {
      const p = acc.market(side, lots, null, null)
      toast(`${side.toUpperCase()} ${lots.toFixed(2)} at ${fmtPx(p.entry)}. ${this.isTouch() ? 'Tap its line' : 'Drag its line'} to set SL/TP.`)
    })
  }

  private async quickPending() {
    if (!this.account || !this.o.pickPrice) return
    const hit = await this.o.pickPrice('Tap the chart at the order price')
    if (!hit) return
    openMenu(hit.x, hit.y, this.pendingItems(hit.price))
  }

  /** Menu entries that place a limit or stop at `price` right away, with the ticket's lots. */
  pendingItems(price: number): MenuItem[] {
    const acc = this.account
    const q = acc?.quote()
    if (!acc || !q) return []
    const p = roundPx(price)
    const lots = this.quickLots()
    // below the market a buy waits as a limit and a sell as a stop; above it is the other way round
    const below = p < q.bid
    const place = (side: Side, type: PendingType) => () =>
      this.act(() => {
        acc.pending(side, type, lots, p, null, null)
        toast(`${side.toUpperCase()} ${type} ${lots.toFixed(2)} @ ${fmtPx(p)} placed. ${this.isTouch() ? 'Tap its line' : 'Drag its line'} to move it.`)
      })
    const lot = `${lots.toFixed(2)} lot`
    return below
      ? [
          { label: `Buy limit at ${px(p)}`, hint: lot, act: place('buy', 'limit') },
          { label: `Sell stop at ${px(p)}`, hint: lot, act: place('sell', 'stop') },
        ]
      : [
          { label: `Sell limit at ${px(p)}`, hint: lot, act: place('sell', 'limit') },
          { label: `Buy stop at ${px(p)}`, hint: lot, act: place('buy', 'stop') },
        ]
  }

  private syncQuick() {
    const q = this.o.quick
    if (!q) return
    const quote = this.account?.quote()
    q.querySelector('[data-q-bid]')!.textContent = quote ? fmtPx(quote.bid) : '–'
    q.querySelector('[data-q-ask]')!.textContent = quote ? fmtPx(quote.ask) : '–'
    q.querySelector('[data-q-spread]')!.textContent = quote ? fmtPx(quote.ask - quote.bid) : ''
  }

  /** Ticket values shown as draggable preview lines (pending price only for limit/stop). */
  private ticketPreview() {
    const form = this.el.ticket as HTMLFormElement | undefined
    if (!form) return null
    const pending = (form.elements.namedItem('type') as HTMLSelectElement).value !== 'market'
    const v = (n: string) => {
      const x = this.num(n)
      return x === null || Number.isNaN(x) ? null : x
    }
    return { price: pending ? v('price') : null, sl: v('sl'), tp: v('tp') }
  }

  private ticketType(): 'market' | 'limit' | 'stop' {
    const form = this.el.ticket as HTMLFormElement | undefined
    if (!form) return 'market'
    const v = (form.elements.namedItem('type') as HTMLSelectElement).value
    return v === 'limit' ? 'limit' : v === 'stop' ? 'stop' : 'market'
  }

  private ticketSide(type: 'market' | 'limit' | 'stop', price: number | null, sl: number | null, tp: number | null): Side {
    const q = this.account?.quote()
    if (!q) return 'buy'
    if (type === 'market') {
      if (sl !== null) return sl < q.bid ? 'buy' : 'sell'
      if (tp !== null) return tp > q.ask ? 'buy' : 'sell'
      return 'buy'
    }
    const ref = price ?? q.ask
    // the order type and where its price sits decide: below the market a limit buys, a stop sells
    if (price !== null) return (type === 'limit') === price < q.ask ? 'buy' : 'sell'
    if (sl !== null) return sl < ref ? 'buy' : 'sell'
    if (tp !== null) return tp > ref ? 'buy' : 'sell'
    return 'buy'
  }

  private ticketRule(): { rule: LineRule; levels: Levels; type: 'market' | 'limit' | 'stop' } | null {
    const q = this.account?.quote()
    const tk = this.ticketPreview()
    if (!q || !tk || (tk.price === null && tk.sl === null && tk.tp === null)) return null
    const type = this.ticketType()
    const side = this.ticketSide(type, tk.price, tk.sl, tk.tp)
    const entry = type === 'market' ? (side === 'buy' ? q.ask : q.bid) : (tk.price ?? (side === 'buy' ? q.ask : q.bid))
    return {
      type,
      levels: { entry, sl: tk.sl, tp: tk.tp },
      rule: { side, type, bid: q.bid, ask: q.ask, digits: digits(), minStop: 0 },
    }
  }

  private setTicketLevels(l: Levels) {
    const form = this.el.ticket as HTMLFormElement | undefined
    if (!form) return
    const type = this.ticketType()
    const set = (name: string, val: number | null) => {
      const inp = form.elements.namedItem(name) as HTMLInputElement | null
      if (inp) inp.value = val === null ? '' : px(val)
    }
    if (type !== 'market') set('price', l.entry)
    set('sl', l.sl)
    set('tp', l.tp)
    this.updateRisk()
    this.lines.sync()
    this.o.editor?.sync()
  }

  /** A sensible first distance for a new SL/TP: about a tenth of the visible chart height. */
  private defaultDist(price: number) {
    const y = this.o.candles.priceToCoordinate(price)
    const h = this.o.chart.panes()[0].getHeight()
    const other = y === null ? null : this.o.candles.coordinateToPrice(y + h * 0.1)
    const d = other === null ? price * 0.002 : Math.abs(price - other)
    const minTick = 10 ** -digits() * 5
    return Math.max(minTick, roundPx(d))
  }

  private addLevel(id: number, which: 'sl' | 'tp') {
    const acc = this.account
    const p = acc?.positions.find((x) => x.id === id)
    const q = acc?.quote()
    if (!acc || !p || !q) return
    const closeAt = p.side === 'buy' ? q.bid : q.ask
    const d = this.defaultDist(closeAt)
    const dir = (p.side === 'buy' ? 1 : -1) * (which === 'tp' ? 1 : -1)
    const next = moveLine({ entry: p.entry, sl: p.sl, tp: p.tp }, which, closeAt + dir * d, {
      side: p.side,
      type: 'position',
      bid: q.bid,
      ask: q.ask,
      digits: digits(),
      minStop: 0,
    })
    const v = next[which]!
    this.act(() => acc.modifyPosition(id, next.sl, next.tp))
    toast(`${which.toUpperCase()} set at ${fmtPx(v)}. ${this.isTouch() ? 'Use the bar below or handle' : 'Drag its line on the chart'} to adjust.`)
  }

  private addOrderLevel(id: number, which: 'sl' | 'tp') {
    const acc = this.account
    const o = acc?.orders.find((x) => x.id === id)
    const q = acc?.quote()
    if (!acc || !o || !q) return
    const d = this.defaultDist(o.price)
    const dir = (o.side === 'buy' ? 1 : -1) * (which === 'tp' ? 1 : -1)
    const next = moveLine({ entry: o.price, sl: o.sl, tp: o.tp }, which, o.price + dir * d, {
      side: o.side,
      type: o.type,
      bid: q.bid,
      ask: q.ask,
      digits: digits(),
      minStop: 0,
    })
    this.act(() => acc.modifyOrder(id, next.entry, next.sl, next.tp))
  }

  /** run an account change, report errors, refresh everything */
  private act(fn: () => void) {
    try {
      fn()
    } catch (err) {
      toast((err as Error).message, 'bad')
    }
    this.structureSig = ''
    this.refresh()
    this.o.onChange()
  }

  /** Menu for a click on a position or order line in the chart. */
  private lineMenu(kind: 'entry' | 'order', id: number, x: number, y: number) {
    const acc = this.account
    if (!acc) return
    let items: MenuItem[] = []
    if (kind === 'entry') {
      const p = acc.positions.find((q) => q.id === id)
      if (!p) return
      items = [
        p.sl === null ? { label: '+ Set SL', act: () => this.addLevel(id, 'sl') } : { label: 'Remove SL', act: () => this.act(() => acc.modifyPosition(id, null, p.tp)) },
        p.tp === null ? { label: '+ Set TP', act: () => this.addLevel(id, 'tp') } : { label: 'Remove TP', act: () => this.act(() => acc.modifyPosition(id, p.sl, null)) },
        'sep',
        { label: `Close ${p.side.toUpperCase()} ${p.lots.toFixed(2)}`, hint: fmtMoney(acc.positionPnl(p), true), danger: true, act: () => this.act(() => acc.closePosition(id)) },
      ]
    } else {
      const o = acc.orders.find((q) => q.id === id)
      if (!o) return
      items = [
        o.sl === null ? { label: '+ Set SL', act: () => this.addOrderLevel(id, 'sl') } : { label: 'Remove SL', act: () => this.act(() => acc.modifyOrder(id, o.price, null, o.tp)) },
        o.tp === null ? { label: '+ Set TP', act: () => this.addOrderLevel(id, 'tp') } : { label: 'Remove TP', act: () => this.act(() => acc.modifyOrder(id, o.price, o.sl, null)) },
        'sep',
        { label: 'Cancel order', danger: true, act: () => this.act(() => acc.cancelOrder(id)) },
      ]
    }
    openMenu(x, y, items)
  }

  /** Rebuild the lists on the next refresh (e.g. journal state changed). */
  invalidate() {
    this.structureSig = ''
    if (this.account) this.refresh()
  }

  attach(acc: Account) {
    this.account = acc
    acc.onEvent = (e) => this.onEvent(e)
    this.structureSig = ''
    this.refresh()
  }

  detach() {
    if (this.account) this.account.onEvent = () => {}
    this.account = null
    this.sel = null
    this.lines.clear()
    this.markers.setMarkers([])
    this.o.editor?.sync()
  }

  private onEvent(e: AccountEvent) {
    if (e.kind === 'open' && e.fromOrder) {
      if (this.sel?.kind === 'order' && this.sel.id === e.fromOrder.id) {
        this.sel = null
        this.o.editor?.sync()
      }
      toast(`${e.pos.side.toUpperCase()} ${e.fromOrder.type} order filled at ${fmtPx(e.pos.entry)}`)
    }
    if (e.kind === 'cancel' && this.sel?.kind === 'order' && this.sel.id === e.order.id) {
      this.sel = null
      this.o.editor?.sync()
    }
    if (e.kind === 'close') {
      if (this.sel?.kind === 'pos' && this.sel.id === e.trade.id) {
        this.sel = null
        this.o.editor?.sync()
      }
      if (e.trade.reason !== 'manual') {
        const t = e.trade
        toast(`${REASON[t.reason]} ${t.side.toUpperCase()} ${t.lots.toFixed(2)}: ${fmtMoney(t.pnl, true)}`, t.pnl >= 0 ? 'good' : 'bad')
      }
    }
  }

  // ---------- DOM ----------

  private build() {
    const r = this.o.root
    const d = this.o.dock
    const num = (name: string, hint = '') => `<span class="inp"><input name="${name}" type="number" step="${pxStep()}" inputmode="decimal"${hint ? ` placeholder="${hint}"` : ''}></span>`
    r.innerHTML = `
      <section class="panel acc" aria-label="Account">
        <div><span>Equity</span><b data-f="equity"></b></div>
        <div><span>Balance</span><b data-f="balance"></b></div>
        <div class="meter"><i data-f="meter"></i></div>
        <div><span>Margin used</span><b data-f="used"></b></div>
        <div><span>Free margin</span><b data-f="free"></b></div>
      </section>
      <form class="panel ticket" data-f="ticket" novalidate>
        <h2 class="vh">Order ticket</h2>
        <select name="type" hidden aria-hidden="true"><option value="market"></option><option value="limit"></option><option value="stop"></option></select>
        <input name="lots" type="hidden">
        <div class="seg full" role="group" aria-label="Order type">${(['market', 'limit', 'stop'] as const)
          .map((t) => `<button type="button" data-ty="${t}" aria-pressed="${t === 'market'}">${TYPE[t]}</button>`)
          .join('')}</div>
        <div class="f pend" data-f="pend" hidden>
          <div class="seg full" role="group" aria-label="Side"><button type="button" data-td="buy">Buy</button><button type="button" data-td="sell">Sell</button></div>
          <button type="button" class="btn adj" data-adj>Adjust on the chart</button>
        </div>
        <label class="f price-row" hidden><span class="h">Order price</span>${num('price')}</label>
        <div class="f">
          <div class="h"><span id="tk-size">Risk per trade</span><span class="seg" role="group" aria-label="Size mode"><button type="button" data-m="risk">Risk %</button><button type="button" data-m="lot">Lot</button></span></div>
          <span class="inp"><input name="size" type="number" inputmode="decimal" aria-labelledby="tk-size"><span data-f="unit"></span></span>
          <input name="slider" type="range" aria-labelledby="tk-size">
        </div>
        <div class="two">
          <label class="f"><span class="h">Stop loss</span>${num('sl', 'optional')}</label>
          <label class="f"><span class="h">Take profit</span>${num('tp', 'optional')}</label>
        </div>
        <div class="rr"><div class="l" data-f="rl"><small>Risk</small><span data-f="risk"></span></div><div class="w" data-f="rw"><small>Reward</small><span data-f="reward"></span></div></div>
        <div class="kvs">
          <div class="kv"><span>Size</span><b data-f="olot"></b></div>
          <div class="kv"><span>Reward to risk</span><b data-f="orr"></b></div>
          <div class="kv"><span data-f="lev">Margin</span><b data-f="omargin"></b></div>
          <div class="kv"><span>Risk after lot rounding</span><b data-f="opct"></b></div>
        </div>
        <div class="sides">
          <button type="button" class="sell" data-side="sell">Sell<b data-f="bid"></b></button>
          <button type="button" class="buy" data-side="buy">Buy<b data-f="ask"></b></button>
        </div>
        <p class="why" data-f="why" aria-live="polite"></p>
      </form>
      <section class="panel mini" aria-label="Closed trades">
        <div class="kv"><span>Closed trades, R each</span><b data-f="netr"></b></div>
        <div class="bars" data-f="bars"></div>
      </section>`
    d.innerHTML = `
      <div class="dock-grip" data-grip role="separator" aria-orientation="horizontal" aria-label="Resize the trades table" tabindex="0"></div>
      <div class="dh">
        <div role="tablist" aria-label="Trades" class="dtabs">${TABS.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}">${l}<em data-n="${k}"></em></button>`).join('')}</div>
        <span class="sum">Open P/L <b data-f="floating"></b></span>
        <button type="button" data-dock="tog" aria-expanded="true">Hide</button>
      </div>
      <div class="db" data-f="body" role="tabpanel"></div>`
    for (const el of [...r.querySelectorAll<HTMLElement>('[data-f]'), ...d.querySelectorAll<HTMLElement>('[data-f]')]) this.el[el.dataset.f!] = el

    const form = this.el.ticket as HTMLFormElement
    const typeSel = form.elements.namedItem('type') as HTMLSelectElement
    typeSel.addEventListener('change', () => {
      const pending = typeSel.value !== 'market'
      ;(r.querySelector('.price-row') as HTMLElement).hidden = !pending
      this.el.pend.hidden = !pending
      for (const b of r.querySelectorAll<HTMLElement>('[data-ty]')) b.setAttribute('aria-pressed', String(b.dataset.ty === typeSel.value))
      if (pending) {
        const p = this.num('price')
        const q = this.account?.quote()
        if (q && (p === null || Number.isNaN(p))) this.field('price').value = px(this.pendPrice('buy'))
      }
      this.syncTicket()
    })
    form.addEventListener('submit', (e) => e.preventDefault())
    form.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement
      if (t.name === 'slider') this.field('size').value = this.sizing.mode === 'risk' ? Number(t.value).toFixed(2) : String(Number(t.value))
      if (t.name === 'lots') {
        // set from outside: that is a lot size
        this.setMode('lot')
        this.field('size').value = t.value
      }
      if (['slider', 'size', 'lots'].includes(t.name)) this.keepSize()
      this.syncTicket()
    })
    form.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button')
      if (!b) return
      if (b.dataset.ty) {
        typeSel.value = b.dataset.ty
        typeSel.dispatchEvent(new Event('change'))
      }
      if (b.dataset.m) {
        this.setMode(b.dataset.m as 'risk' | 'lot')
        this.syncTicket()
      }
      if (b.dataset.td) this.setPendSide(b.dataset.td as Side)
      if (b.dataset.side) this.submit(b.dataset.side as Side)
      if (b.dataset.adj !== undefined) {
        this.sel = { kind: 'ticket', field: 'entry' }
        this.o.onAdjust?.()
        this.lines.sync()
        this.o.editor?.sync()
      }
    })
    for (const b of d.querySelectorAll<HTMLButtonElement>('[data-tab]')) b.addEventListener('click', () => this.showTab(b.dataset.tab as Tab))
    d.querySelector('[role="tablist"]')!.addEventListener('keydown', (e) => {
      const k = (e as KeyboardEvent).key
      if (k !== 'ArrowLeft' && k !== 'ArrowRight') return
      const i = TABS.findIndex(([t]) => t === this.tab)
      const next = TABS[(i + (k === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0]
      this.showTab(next)
      d.querySelector<HTMLElement>(`[data-tab="${next}"]`)!.focus()
    })
    this.el.body.addEventListener('click', (e) => this.onBodyClick(e))
    this.el.body.addEventListener('change', (e) => this.onBodyChange(e))

    const m = this.o.sheet
    if (m) {
      m.innerHTML = `<button type="button" class="sell" data-side="sell"></button><button type="button" class="buy" data-side="buy"></button>`
      m.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('[data-side]')
        if (b) this.submit(b.dataset.side as Side)
      })
    }
    this.setMode(this.sizing.mode)
  }

  set labelAt(f: (x: number, y: number) => string | null) {
    this.lines.labelAt = f
  }

  look() {
    return this.lines.look()
  }

  showTab(t: Tab) {
    this.tab = t
    this.structureSig = ''
    this.o.onTab?.()
    this.refresh()
  }

  private field(n: string) {
    return (this.el.ticket as HTMLFormElement).elements.namedItem(n) as HTMLInputElement
  }

  // ---------- size: risk % or lots ----------

  private readonly sizing = loadSizing()

  private setMode(mode: 'risk' | 'lot') {
    this.sizing.mode = mode
    const risk = mode === 'risk'
    const step = current().lotStep
    const s = this.field('slider')
    s.min = risk ? '0.25' : String(step)
    s.max = risk ? '3' : String(step * 100)
    s.step = risk ? '0.25' : String(step)
    const size = this.field('size')
    size.step = risk ? '0.01' : '0.01'
    size.value = risk ? this.sizing.risk.toFixed(2) : this.sizing.lot.toFixed(2)
    this.o.root.querySelector('#tk-size')!.textContent = risk ? 'Risk per trade' : 'Lot size'
    this.el.unit.textContent = risk ? '%' : 'lot'
    for (const b of this.o.root.querySelectorAll<HTMLElement>('[data-m]')) b.setAttribute('aria-pressed', String(b.dataset.m === mode))
    this.keepSize()
  }

  private keepSize() {
    const v = this.num('size')
    if (v && v > 0) this.sizing[this.sizing.mode] = v
    try {
      localStorage.setItem(SIZE_KEY, JSON.stringify(this.sizing))
    } catch {
      /* not remembered */
    }
  }

  /** lots the ticket would trade on `side`; null = nothing usable, 0 = the stop is too far for this risk */
  private lotsFor(side: Side): number | null {
    const size = this.num('size')
    if (size === null || !(size > 0)) return null
    if (this.sizing.mode === 'lot') return size
    const acc = this.account
    const q = acc?.quote()
    const sl = this.num('sl')
    if (!acc || !q || sl === null || Number.isNaN(sl)) return null
    const entry = this.ticketType() === 'market' ? (side === 'buy' ? q.ask : q.bid) : this.num('price')
    if (entry === null || Number.isNaN(entry)) return null
    return lotsForRisk({ equity: acc.equity(), riskPct: size, entry, sl, contract: acc.cfg.contractSize, quoteJpy: !!acc.cfg.quoteJpy, lotStep: current().lotStep })
  }

  // ---------- ticket ----------

  /** a pending price a little away from the market, on the side the order type needs */
  private pendPrice(side: Side) {
    const q = this.account!.quote()!
    const below = (this.ticketType() === 'limit') === (side === 'buy')
    const now = side === 'buy' ? q.ask : q.bid
    return roundPx(now + (below ? -1 : 1) * this.defaultDist(now))
  }

  private setPendSide(side: Side) {
    if (!this.account?.quote()) return
    this.field('price').value = px(this.pendPrice(side))
    this.field('sl').value = ''
    this.field('tp').value = ''
    this.syncTicket()
  }

  private syncTicket() {
    this.updateRisk()
    this.lines.sync()
    this.o.editor?.sync()
  }

  /** Fill the ticket with a pending order at `price` (from the chart's right-click menu). */
  prefill(type: 'limit' | 'stop', price: number) {
    const sel = this.field('type') as unknown as HTMLSelectElement
    sel.value = type
    sel.dispatchEvent(new Event('change'))
    this.field('price').value = px(price)
    this.syncTicket()
    this.field('sl').focus()
  }

  private num(name: string): number | null {
    const v = this.field(name).value.trim().replace(',', '.')
    if (v === '') return null
    const n = Number(v)
    return Number.isFinite(n) ? n : NaN
  }

  /** Why the ticket cannot go out on this side; null = it can. */
  private blocked(side: Side): string | null {
    const acc = this.account
    const q = acc?.quote()
    if (!acc || !q) return 'No price yet.'
    const sl = this.num('sl')
    const tp = this.num('tp')
    const type = this.ticketType()
    const size = this.num('size')
    if (Number.isNaN(sl) || Number.isNaN(tp)) return 'Enter valid numbers.'
    const buy = side === 'buy'
    let ref = buy ? q.bid : q.ask
    if (type !== 'market') {
      const p = this.num('price')
      if (p === null || Number.isNaN(p)) return 'Enter the order price.'
      const now = buy ? q.ask : q.bid
      const below = (type === 'limit') === buy
      if (below ? p >= now : p <= now) return `A ${side} ${type} waits ${below ? 'below' : 'above'} the market.`
      ref = p
    }
    if (sl !== null && (buy ? sl >= ref : sl <= ref)) return `A ${side} needs its stop loss ${buy ? 'below' : 'above'} the entry.`
    if (tp !== null && (buy ? tp <= ref : tp >= ref)) return `A ${side} needs its take profit ${buy ? 'above' : 'below'} the entry.`
    if (size === null || !(size > 0)) return this.sizing.mode === 'risk' ? 'Enter the risk per trade.' : 'Enter the lot size.'
    if (this.sizing.mode === 'risk' && sl === null) return 'Risk % needs a stop loss. Set one, or switch to Lot.'
    const lots = this.lotsFor(side)!
    if (lots === 0) return `Stop is too far for ${size}% risk. Minimum size is ${current().lotStep} lot.`
    if (type === 'market' && acc.marginOf(lots, buy ? q.ask : q.bid) > acc.freeMargin()) return 'Not enough free margin for this size.'
    return null
  }

  private submit(side: Side) {
    const acc = this.account
    if (!acc) return
    const type = this.ticketType()
    const why = this.blocked(side)
    if (why) return toast(why, 'bad')
    const lots = this.lotsFor(side)!
    const sl = this.num('sl')
    const tp = this.num('tp')
    const name = side === 'buy' ? 'Buy' : 'Sell'
    try {
      if (type === 'market') {
        const p = acc.market(side, lots, sl, tp)
        this.tab = 'pos'
        toast(`${name} ${lots.toFixed(2)} at ${fmtPx(p.entry)}`)
      } else {
        const price = this.num('price')!
        acc.pending(side, type, lots, price, sl, tp)
        this.tab = 'orders'
        toast(`${name} ${type} ${lots.toFixed(2)} placed at ${fmtPx(price)}`)
      }
    } catch (err) {
      toast((err as Error).message, 'bad')
      return
    }
    // the order has its own lines now
    for (const n of ['sl', 'tp', 'price']) this.field(n).value = ''
    if (this.sel?.kind === 'ticket') this.sel = null
    if (type !== 'market') {
      const s = this.field('type') as unknown as HTMLSelectElement
      s.value = 'market'
      s.dispatchEvent(new Event('change'))
    }
    this.o.onPlaced?.()
    this.refresh()
    this.o.onChange()
  }

  /** Everything in the ticket that follows from its numbers. */
  private updateRisk() {
    const acc = this.account
    const q = acc?.quote()
    if (!acc || !q) return
    const e = this.el
    const type = this.ticketType()
    const sl = this.num('sl')
    const tp = this.num('tp')
    const price = this.num('price')
    const side = this.ticketSide(type, price, Number.isNaN(sl) ? null : sl, Number.isNaN(tp) ? null : tp)
    const entry = type === 'market' ? (side === 'buy' ? q.ask : q.bid) : price
    const lots = this.lotsFor(side)
    this.field('lots').value = lots ? String(lots) : ''

    const s = this.field('slider')
    s.value = String(this.num('size') || s.min)
    s.style.setProperty('--v', `${((Number(s.value) - Number(s.min)) / (Number(s.max) - Number(s.min))) * 100}%`)

    const known = lots && entry !== null && !Number.isNaN(entry)
    const risk = known && sl ? -acc.pnl(side, entry, sl, lots) : null
    const reward = known && tp ? acc.pnl(side, entry, tp, lots) : null
    e.risk.textContent = risk === null || risk <= 0 ? (sl === null ? 'No stop' : '–') : fmtMoney(-risk)
    e.reward.textContent = reward === null || reward <= 0 ? (tp === null ? 'No target' : '–') : fmtMoney(reward, true)
    const rr = risk && reward && risk > 0 && reward > 0 ? reward / risk : null
    e.rw.style.flex = `${Math.max(0.5, Math.min(3, rr ?? 1))} 1 0`
    e.rl.style.flex = '1 1 0'
    e.olot.textContent = lots ? `${lots.toFixed(2)} lot` : '–'
    e.orr.textContent = rr ? `${rr.toFixed(2)}R` : '–'
    e.lev.textContent = `Margin, 1:${acc.cfg.leverage}`
    e.omargin.textContent = known ? fmtMoney(acc.marginOf(lots, entry)) : '–'
    e.opct.textContent = risk && risk > 0 ? `${((risk / acc.equity()) * 100).toFixed(2)}%` : '–'

    const no = { buy: this.blocked('buy'), sell: this.blocked('sell') }
    for (const x of ['buy', 'sell'] as const) {
      const at = fmtPx(type === 'market' || price === null || Number.isNaN(price) ? (x === 'buy' ? q.ask : q.bid) : price)
      e[x === 'buy' ? 'ask' : 'bid'].textContent = at
      const btn = this.o.root.querySelector<HTMLButtonElement>(`.sides .${x}`)!
      btn.disabled = !!no[x]
      const sheet = this.o.sheet?.querySelector<HTMLButtonElement>(`.${x}`)
      if (sheet) {
        sheet.disabled = !!no[x]
        sheet.textContent = `${x === 'buy' ? 'Buy' : 'Sell'} ${at}`
      }
    }
    for (const b of this.o.root.querySelectorAll<HTMLElement>('[data-td]')) b.setAttribute('aria-pressed', String(b.dataset.td === side))
    const one = no.buy === null ? 'buy' : 'sell'
    const why =
      no.buy && no.sell
        ? no[side]!
        : no.buy || no.sell
          ? type !== 'market'
            ? `This price makes it a ${one} ${type}.${sl === null ? ' No stop loss: risk is not limited.' : ''}`
            : sl !== null
              ? `Stop is ${one === 'buy' ? 'below' : 'above'} the entry, so this is a ${one}.`
              : `Target is ${one === 'buy' ? 'above' : 'below'} the entry, so this is a ${one}. No stop loss: risk is not limited.`
          : 'No stop loss: risk is not limited.'
    if (e.why.textContent !== why) e.why.textContent = why
  }

  // ---------- trades table ----------

  /** R of a trade: its result over what the stop would have cost; null without a stop that loses */
  private rOf(t: { side: Side; entry: number; sl: number | null; lots: number }, pnl: number): number | null {
    if (t.sl === null) return null
    const risk = -this.account!.pnl(t.side, t.entry, t.sl, t.lots)
    return risk > 0 ? pnl / risk : null
  }

  private onBodyClick(e: Event) {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')
    const acc = this.account
    if (!t || !acc) return
    const id = Number(t.dataset.id)
    const act = t.dataset.act!
    if (act === 'journal') {
      const tr = acc.history.find((x) => x.id === id)
      if (tr) this.o.journal?.open(tr)
      return
    }
    if (act === 'go') {
      const at = acc.positions.find((x) => x.id === id)?.openTime ?? acc.history.find((x) => x.id === id)?.openTime
      if (at) this.o.onGo?.(at)
      return
    }
    if (act === 'add-sl' || act === 'add-tp') return this.addLevel(id, act === 'add-sl' ? 'sl' : 'tp')
    if (act === 'oadd-sl' || act === 'oadd-tp') return this.addOrderLevel(id, act === 'oadd-sl' ? 'sl' : 'tp')
    const p = acc.positions.find((x) => x.id === id)
    if (act === 'be') {
      if (p) this.act(() => acc.modifyPosition(id, p.entry, p.tp))
      return
    }
    this.act(() => {
      if (act === 'close') acc.closePosition(id)
      if (act === 'cancel') acc.cancelOrder(id)
      if (act === 'close-all') acc.closeAll()
    })
  }

  private onBodyChange(e: Event) {
    const input = e.target as HTMLInputElement
    const acc = this.account
    if (!acc) return
    const raw = input.value.trim().replace(',', '.')
    const v = raw === '' ? null : Number(raw)
    const id = Number(input.dataset.id)
    const rv = v === null ? null : roundPx(v)
    // the typed value stays in the field until the list is rebuilt from what the account took
    input.blur()
    this.act(() => {
      if (v !== null && !Number.isFinite(v)) throw new TradeError('Invalid number.')
      if (input.dataset.oedit) {
        const o = acc.orders.find((x) => x.id === id)
        const f = input.dataset.oedit
        if (f === 'price' && v === null) throw new TradeError('Enter the order price.')
        if (o) acc.modifyOrder(o.id, f === 'price' ? rv! : o.price, f === 'sl' ? rv : o.sl, f === 'tp' ? rv : o.tp)
      } else if (input.dataset.edit) {
        const p = acc.positions.find((x) => x.id === id)
        if (p) acc.modifyPosition(id, input.dataset.edit === 'sl' ? rv : p.sl, input.dataset.edit === 'tp' ? rv : p.tp)
      }
    })
  }

  // ---------- refresh ----------

  /** Cheap per-step update; the lists are only rebuilt when their structure changes. */
  refresh() {
    const acc = this.account
    if (!acc) return
    const e = this.el
    e.balance.textContent = fmtMoney(acc.balance)
    e.equity.textContent = fmtMoney(acc.equity())
    e.used.textContent = fmtMoney(acc.usedMargin())
    e.free.textContent = fmtMoney(acc.freeMargin())
    e.meter.style.width = `${Math.max(0, Math.min(100, (acc.usedMargin() / acc.equity()) * 100 || 0))}%`
    const fl = acc.floating()
    e.floating.textContent = fmtMoney(fl, true)
    e.floating.className = tone(fl)
    this.syncQuick()

    const n: Record<string, number> = { pos: acc.positions.length, orders: acc.orders.length, hist: acc.history.length, perf: 0 }
    for (const b of this.o.dock.querySelectorAll<HTMLElement>('[data-tab]')) {
      const on = b.dataset.tab === this.tab
      b.setAttribute('aria-selected', String(on))
      b.tabIndex = on ? 0 : -1
      const em = b.querySelector('em')!
      em.textContent = n[b.dataset.tab!] ? String(n[b.dataset.tab!]) : ''
    }

    const sig = JSON.stringify([
      this.tab,
      acc.positions.map((p) => [p.id, p.sl, p.tp]),
      acc.orders.map((o) => [o.id, o.price, o.sl, o.tp]),
      acc.history.length,
    ])
    const focus = document.activeElement as HTMLElement | null
    const inside = !!focus && e.body.contains(focus)
    if (sig !== this.structureSig && !(inside && focus.tagName === 'INPUT')) {
      this.structureSig = sig
      const key = inside && focus.dataset.act ? `[data-act="${focus.dataset.act}"][data-id="${focus.dataset.id}"]` : null
      this.renderBody()
      this.renderMini()
      // keyboard users stay where they were
      if (inside) (key && e.body.querySelector<HTMLElement>(key) ? e.body.querySelector<HTMLElement>(key)! : this.o.dock.querySelector<HTMLElement>('[aria-selected="true"]')!).focus()
    }
    if (this.tab === 'pos') this.updateRows()
    if (this.tab === 'perf') this.drawCurve()

    this.updateRisk()
    this.lines.sync()
    this.o.editor?.sync()
    this.syncMarkers()
  }

  private updateRows() {
    const acc = this.account!
    const q = acc.quote()
    if (!q) return
    for (const p of acc.positions) {
      const row = this.el.body.querySelector<HTMLElement>(`[data-row="${p.id}"]`)
      if (!row) continue
      const v = acc.positionPnl(p)
      const now = p.side === 'buy' ? q.bid : q.ask
      const r = this.rOf(p, v)
      const set = (k: string, text: string, cls?: string) => {
        const c = row.querySelector<HTMLElement>(`[data-${k}]`)
        if (!c) return
        c.textContent = text
        if (cls !== undefined) {
          c.classList.toggle('up', cls === 'up')
          c.classList.toggle('down', cls === 'down')
        }
      }
      set('cur', fmtPx(now))
      set('r', r === null ? '–' : `${r > 0 ? '+' : ''}${r.toFixed(2)}R`, r === null ? '' : tone(r))
      set('pnl', fmtMoney(v, true), tone(v))
      const path = row.querySelector<HTMLElement>('.path')
      if (path && p.sl !== null && p.tp !== null) {
        const at = (x: number) => `${Math.max(0, Math.min(100, ((x - p.sl!) / (p.tp! - p.sl!)) * 100))}%`
        path.style.setProperty('--e', at(p.entry))
        path.style.setProperty('--p', at(now))
      }
    }
  }

  private renderBody() {
    const acc = this.account!
    // a level: its field, or a button that places it for dragging
    const level = (kind: 'sl' | 'tp', v: number | null, id: number, order = false) =>
      v === null
        ? `<button type="button" class="act" data-act="${order ? 'o' : ''}add-${kind}" data-id="${id}">Set ${kind.toUpperCase()}</button>`
        : `<input class="cell" aria-label="${kind === 'sl' ? 'Stop loss' : 'Take profit'}" title="Clear the field to remove it" type="number" step="${pxStep()}" inputmode="decimal" ${order ? 'data-oedit' : 'data-edit'}="${kind}" data-id="${id}" value="${px(v)}">`
    const tag = (s: Side, extra = '') => `<span class="sd ${s}">${s === 'buy' ? 'Buy' : 'Sell'}${extra}</span>`
    const table = (head: string[], rows: string) =>
      `<table class="stk"><thead><tr>${head.map((h) => `<th${h === '-Stop to target' ? ' class="w2"' : h.startsWith('-') ? '' : ' class="num"'}>${h.replace('-', '')}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`
    const empty = (t: string) => `<p class="empty">${t}</p>`
    let html = ''
    if (this.tab === 'pos') {
      html = acc.positions.length
        ? table(
            ['-Side', 'Lots', 'Entry', 'Current', 'Stop loss', '-Stop to target', 'Take profit', 'R', 'P/L', ''],
            acc.positions
              .map(
                (p) => `<tr data-row="${p.id}"><td>${tag(p.side)}</td><td class="num" data-k="Lots">${p.lots.toFixed(2)}</td><td class="num" data-k="Entry">${fmtPx(p.entry)}</td><td class="num" data-k="Now"><span data-cur></span></td>
                  <td class="num" data-k="SL">${level('sl', p.sl, p.id)}</td><td class="w2">${p.sl !== null && p.tp !== null ? '<span class="path"></span>' : '<span class="nil">Set both to see it</span>'}</td><td class="num" data-k="TP">${level('tp', p.tp, p.id)}</td>
                  <td class="num" data-k="R"><b data-r></b></td><td class="num" data-k="P/L"><b data-pnl="${p.id}"></b></td>
                  <td class="num acts"><button type="button" class="act" data-act="go" data-id="${p.id}">Go to entry</button><button type="button" class="act" data-act="be" data-id="${p.id}" title="Move the stop loss to the entry price">Break-even</button><button type="button" class="act" data-act="close" data-id="${p.id}">Close</button></td></tr>`,
              )
              .join(''),
          ) + (acc.positions.length > 1 ? '<button type="button" class="act all" data-act="close-all" data-id="0">Close all</button>' : '')
        : empty('No open positions. Set a stop loss, then press SELL or BUY.')
    } else if (this.tab === 'orders') {
      html = acc.orders.length
        ? table(
            ['-Order', 'Lots', 'Price', 'Stop loss', 'Take profit', ''],
            acc.orders
              .map(
                (o) => `<tr><td>${tag(o.side, ` ${o.type}`)}</td><td class="num" data-k="Lots">${o.lots.toFixed(2)}</td>
                  <td class="num" data-k="Price"><input class="cell" aria-label="Order price" type="number" step="${pxStep()}" inputmode="decimal" data-oedit="price" data-id="${o.id}" value="${px(o.price)}"></td>
                  <td class="num" data-k="SL">${level('sl', o.sl, o.id, true)}</td><td class="num" data-k="TP">${level('tp', o.tp, o.id, true)}</td>
                  <td class="num acts"><button type="button" class="act" data-act="cancel" data-id="${o.id}">Cancel</button></td></tr>`,
              )
              .join(''),
          )
        : empty(`No pending orders. Choose Limit or Stop in the ticket, or ${this.isTouch() ? 'hold your finger on' : 'right-click'} the chart at the price you want.`)
    } else if (this.tab === 'hist') {
      const rows = acc.history.slice(-100).reverse()
      html = rows.length
        ? table(
            ['-Side', 'Lots', 'Entry', 'Exit', '-Closed by', 'R', 'P/L', ''],
            rows
              .map((t) => {
                const r = this.rOf(t, t.pnl)
                return `<tr><td>${tag(t.side)}</td><td class="num" data-k="Lots">${t.lots.toFixed(2)}</td><td class="num" data-k="Entry">${fmtPx(t.entry)}</td><td class="num" data-k="Exit">${fmtPx(t.exit)}</td><td data-k="By">${esc(REASON[t.reason])}</td>
                  <td class="num ${r === null ? '' : tone(r)}" data-k="R">${r === null ? '–' : `${r > 0 ? '+' : ''}${r.toFixed(2)}R`}</td><td class="num ${tone(t.pnl)}" data-k="P/L">${fmtMoney(t.pnl, true)}</td>
                  <td class="num acts"><button type="button" class="act" data-act="go" data-id="${t.id}">Go to entry</button>${this.o.journal ? `<button type="button" class="act jr-btn" data-act="journal" data-id="${t.id}">${this.o.journal.has(t) ? 'Edit journal' : 'Journal'}</button>` : ''}</td></tr>`
              })
              .join(''),
          )
        : empty('No closed trades in this replay yet.')
    } else {
      const s = stats(acc.history, acc.cfg.balance)
      const rs = acc.history.map((t) => this.rOf(t, t.pnl)).filter((x): x is number => x !== null)
      const avg = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null
      const cell = (k: string, v: string, c = '') => `<div><span>${k}</span><b class="${c}">${v}</b></div>`
      html = s.trades
        ? `<div class="perf">${cell('Net', fmtMoney(s.net, true), tone(s.net))}${cell('Win rate', `${(s.winRate * 100).toFixed(0)}%`)}${cell('Profit factor', s.profitFactor === Infinity ? 'No losses' : s.profitFactor.toFixed(2))}${cell('Max drawdown', `${(s.maxDrawdown * 100).toFixed(1)}%`)}${cell('Average R', avg === null ? '–' : `${avg > 0 ? '+' : ''}${avg.toFixed(2)}R`, avg === null ? '' : tone(avg))}${cell('Trades', String(s.trades))}<canvas data-curve role="img" aria-label="Equity curve of this replay"></canvas></div>`
        : empty('No closed trades in this replay yet.')
    }
    this.el.body.innerHTML = html
  }

  /** one bar per closed trade, up to the last eight, around a zero line */
  private renderMini() {
    const acc = this.account!
    const rs = acc.history.map((t) => this.rOf(t, t.pnl)).filter((x): x is number => x !== null)
    const net = rs.reduce((a, b) => a + b, 0)
    this.el.netr.textContent = rs.length ? `${net > 0 ? '+' : ''}${net.toFixed(2)}R` : ''
    const list = rs.slice(-8)
    if (!list.length) {
      this.el.bars.innerHTML = '<p class="empty">No closed trades in this replay yet.</p>'
      return
    }
    const hi = Math.max(0.01, ...list)
    const lo = Math.min(0, ...list)
    const span = hi - lo
    // room for the numbers above and below the bars
    const y = (v: number) => 18 + ((hi - v) / span) * 64
    this.el.bars.innerHTML = list
      .map((v) => {
        const a = y(Math.max(0, v))
        const b = y(Math.min(0, v))
        return `<div style="--z:${y(0)}%"><i style="top:${a}%;height:${Math.max(1.5, b - a)}%;background:${v < 0 ? COLORS.sl : COLORS.tp}"></i><b class="${tone(v)}" style="${v < 0 ? `top:calc(${b}% + 3px)` : `bottom:calc(${100 - a}% + 3px)`}">${v > 0 ? '+' : ''}${v.toFixed(1)}</b></div>`
      })
      .join('')
  }

  private drawCurve() {
    const acc = this.account!
    const cv = this.el.body.querySelector<HTMLCanvasElement>('[data-curve]')
    const got = cv && canvas2d(cv)
    if (!got) return
    const [ctx, w, h] = got
    const pts = acc.equityCurve
    if (pts.length < 2) return
    const vals = pts.map((p) => p[1])
    const lo = Math.min(...vals, acc.cfg.balance)
    const hi = Math.max(...vals, acc.cfg.balance)
    const y = (v: number) => (hi === lo ? h / 2 : h - 4 - ((v - lo) / (hi - lo)) * (h - 8))
    ctx.lineWidth = 1
    ctx.strokeStyle = '#3a3a47'
    ctx.beginPath()
    ctx.moveTo(0, y(acc.cfg.balance))
    ctx.lineTo(w, y(acc.cfg.balance))
    ctx.stroke()
    ctx.strokeStyle = vals[vals.length - 1] >= acc.cfg.balance ? COLORS.tp : COLORS.sl
    ctx.lineWidth = 1.5
    ctx.beginPath()
    vals.forEach((v, i) => {
      const x = (i / (vals.length - 1)) * w
      if (i === 0) ctx.moveTo(x, y(v))
      else ctx.lineTo(x, y(v))
    })
    ctx.stroke()
  }

  /** Entry/exit arrows on the candles, placed on the visible candle containing each fill. */
  syncMarkers() {
    const acc = this.account
    if (!acc) {
      this.markers.setMarkers([])
      return
    }
    const out: SeriesMarker<Time>[] = []
    const add = (t: number, m: Omit<SeriesMarker<Time>, 'time'>) => {
      const time = this.o.chartTimeOf(t)
      if (time !== null) out.push({ time, ...m } as SeriesMarker<Time>)
    }
    for (const t of acc.history.slice(-300)) {
      add(t.openTime, t.side === 'buy'
        ? { position: 'belowBar', shape: 'arrowUp', color: COLORS.buy, text: 'B' }
        : { position: 'aboveBar', shape: 'arrowDown', color: COLORS.sell, text: 'S' })
      add(t.closeTime, { position: t.side === 'buy' ? 'aboveBar' : 'belowBar', shape: 'circle', color: t.pnl >= 0 ? COLORS.tp : COLORS.sl, text: fmtMoney(t.pnl, true) })
    }
    for (const p of acc.positions) {
      add(p.openTime, p.side === 'buy'
        ? { position: 'belowBar', shape: 'arrowUp', color: COLORS.buy, text: 'B' }
        : { position: 'aboveBar', shape: 'arrowDown', color: COLORS.sell, text: 'S' })
    }
    out.sort((a, b) => (a.time as number) - (b.time as number))
    this.markers.setMarkers(out)
  }
}
