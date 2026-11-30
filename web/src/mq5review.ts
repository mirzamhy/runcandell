/**
 * MQ5/MT5 Trade History Review:
 *  - On-chart TradingView-style Long/Short TP+SL shaded box + diagonal connector primitive
 *  - Client-side MT5 .htm Strategy Tester report parser (UTF-16LE / UTF-8) + JSON loader
 *  - Interactive bottom review drawer with Engine/Outcome/Side/Month filters, Prev/Next steppers,
 *    and per-trade Indonesian method + causal multi-timeframe context breakdown.
 */
import type { CanvasRenderingTarget2D } from 'fancy-canvas'
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts'
import { formatWall, makeShifter } from './time'

export interface Mq5Trade {
  id: number
  openTime: number
  closeTime: number
  side: 'buy' | 'sell'
  engine: string
  engineKey: string
  entry: number
  exit: number
  sl: number
  tp: number
  lots: number
  exitReason: string
  profit: number
  profitReal: number
  r: number | null
  retPct: number
  riskPct: number | null
  holdH: number
  ym: string
  layer?: number
  conc?: number
  d1Bear?: boolean
  h4With?: boolean
  h1Chop?: boolean
  h4Weak?: boolean
  h4Rib?: number
  m15Late?: boolean
  flags?: number
  mult3F?: number
  hasContext?: boolean
}

export interface Mq5Month {
  ym: string
  retPct: number
  trades: number
  wins: number
  sumR: number
}

export interface Mq5Dataset {
  meta: {
    title: string
    symbol: string
    ea: string
    period: string
    baseRiskPct: number
    totalTrades: number
  }
  months: Mq5Month[]
  trades: Mq5Trade[]
}

export interface EngineDoc {
  key: string
  badge: string
  name: string
  color: string
  summary: string
  rr: string
  maxPos: string
  rulesBuy: string[]
  rulesSell: string[]
}

export const ENGINE_DOCS: Record<string, EngineDoc> = {
  R1_Div1: {
    key: 'R1_Div1',
    badge: 'R1',
    name: 'R1 Makro (SMA 10..1800 + MACD H1 + RSI14)',
    color: '#4c8dff',
    summary: 'Mesin utama pengumpul profit besar (trend makro terstruktur rapi).',
    rr: 'SL 10×ATR14 · TP 4.0R',
    maxPos: 'Max 3 posisi (min jarak 60 bar, searah)',
    rulesBuy: [
      '6-SMA Makro tersusun rapi naik: SMA200 > SMA600 > SMA1000 > SMA1800 & seluruh slope positif.',
      'Harga close[1] di atas SMA200 & terjadi Golden Cross SMA10 memotong naik SMA20.',
      'Histogram MACD H1 > 0 (momentum H1 searah) & RSI14 di zona sehat 45–70.',
    ],
    rulesSell: [
      '6-SMA Makro tersusun rapi turun: SMA200 < SMA600 < SMA1000 < SMA1800 & seluruh slope negatif.',
      'Harga close[1] di bawah SMA200 & terjadi Death Cross SMA10 memotong turun SMA20.',
      'Histogram MACD H1 < 0 & RSI14 di zona sehat 30–55 (hanya boleh masuk saat D1 Bearish).',
    ],
  },
  R1_Div10: {
    key: 'R1_Div10',
    badge: 'D10',
    name: 'R1 Mikro Div10 (SMA 3..180 + MACD M6 + StochRSI)',
    color: '#09bbc8',
    summary: 'Versi cepat 1/10 skala R1 untuk menangkap impuls lanjutan dengan gerbang volatilitas.',
    rr: 'SL 10×ATR14 · TP 3.0R',
    maxPos: 'Max 1 posisi · Cooldown 5 bar win / 30 bar loss',
    rulesBuy: [
      'VolGate lolos: ATR14 >= 0.90 × ATR240 (mencegah masuk saat pasar mati/choppy sempit).',
      'Ribbon Mikro rapi naik: SMA20 > SMA60 > SMA100 > SMA180 + slope positif, close[1] > SMA20.',
      'Cross naik SMA3/SMA6 + Histogram MACD M6 > 0 + StochRSI %K > %D.',
    ],
    rulesSell: [
      'VolGate lolos: ATR14 >= 0.90 × ATR240.',
      'Ribbon Mikro rapi turun: SMA20 < SMA60 < SMA100 < SMA180 + slope negatif, close[1] < SMA20.',
      'Cross turun SMA3/SMA6 + Histogram MACD M6 < 0 + StochRSI %K < %D (wajib D1 Bearish).',
    ],
  },
  R3: {
    key: 'R3',
    badge: 'R3',
    name: 'R3 Deep Pullback (MA1000 Rebound)',
    color: '#a78bfa',
    summary: 'Menangkap pantulan koreksi dalam dari area SMA1000 saat struktur R1 belum rapi penuh.',
    rr: 'SL 15×ATR14 · TP 4.0R',
    maxPos: 'Max 1 posisi · Cooldown 10 bar win / 60 bar loss',
    rulesBuy: [
      'Struktur R1 tidak dalam mode cleanB, tetapi trend besar masih naik: SMA600 > SMA1000 > SMA1800.',
      'Dalam 20 bar terakhir, low menyentuh area SMA1000 (±2.0×ATR14) lalu close[1] > SMA1000.',
      'Terjadi cross naik SMA10 memotong SMA20 sebagai konfirmasi pantulan.',
    ],
    rulesSell: [
      'Struktur R1 tidak dalam mode cleanS, tetapi trend besar masih turun: SMA600 < SMA1000 < SMA1800.',
      'Dalam 20 bar terakhir, high menyentuh area SMA1000 (±2.0×ATR14) lalu close[1] < SMA1000.',
      'Terjadi cross turun SMA10 memotong SMA20 (wajib D1 Bearish).',
    ],
  },
  R4: {
    key: 'R4',
    badge: 'R4',
    name: 'R4 Major Reject (MA1800 Reject)',
    color: '#f59e0b',
    summary: 'Menangkap pembalikan/kelanjutan trend jangka sangat panjang di sekitar SMA1800.',
    rr: 'SL 15×ATR60 · TP 4.0R',
    maxPos: 'Max 1 posisi · Cooldown 10 bar win / 60 bar loss',
    rulesBuy: [
      'Struktur R1 belum clean & slope SMA1800 > +0.02×ATR14.',
      'Dalam 20 bar terakhir harga mendekati/menyentuh SMA1800 (±2.5×ATR14) dan close[1] > SMA1800.',
      'Cross naik SMA10/SMA20 + RSI14 di zona sehat 45–70.',
    ],
    rulesSell: [
      'Struktur R1 belum clean & slope SMA1800 < -0.02×ATR14.',
      'Dalam 20 bar terakhir harga menyentuh area SMA1800 (±2.5×ATR14) dan close[1] < SMA1800.',
      'Cross turun SMA10/SMA20 + RSI14 30–55 (wajib D1 Bearish).',
    ],
  },
  L1: {
    key: 'L1',
    badge: 'L1',
    name: 'L1 Healthy LTF Ribbon (SMA 5..240 + U-Pullback)',
    color: '#26a69a',
    summary: 'Pullback pendek berbentuk huruf U pada ribbon cepat M1. Wajib lolos filter anti-chop H1.',
    rr: 'SL 10×ATR14 · TP 3.0R',
    maxPos: 'Max 1 posisi (rescue v3a — jauh lebih tajam dari L1Max2)',
    rulesBuy: [
      'Wajib tidak dalam kondisi H1 Choppy (kalau H1 choppy, sinyal L1 dibatalkan total).',
      'Ribbon cepat rapi naik: SMA20 > SMA60 > SMA120 > SMA240 + slope positif, jarak ke SMA60 <= 5×ATR14.',
      'U-Pullback sentuh area SMA20 (±1.5×ATR14) dlm 15 bar + cross naik SMA5/SMA10 + RSI14 45–70.',
    ],
    rulesSell: [
      'Wajib tidak dalam kondisi H1 Choppy + D1 Bearish.',
      'Ribbon cepat rapi turun: SMA20 < SMA60 < SMA120 < SMA240 + slope negatif, jarak ke SMA60 >= -5×ATR14.',
      'Pullback sentuh area SMA20 (±1.5×ATR14) dlm 15 bar + cross turun SMA5/SMA10 + RSI14 30–55.',
    ],
  },
}

const DEFAULT_ENGINE_COLOR = '#9d8cff'
export function engineColor(key: string): string {
  return ENGINE_DOCS[key]?.color ?? DEFAULT_ENGINE_COLOR
}
export function engineBadge(key: string): string {
  return ENGINE_DOCS[key]?.badge ?? (key.slice(0, 5) || 'EA')
}

export interface Mq5Axis {
  toLogical(t: number): number
}

/**
 * On-chart TradingView-style Long/Short position box for the selected MQ5 trade.
 * Never defines a method named `hitTest` (reserved by lightweight-charts).
 */
export class Mq5TradeOverlay implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null
  private series: ISeriesApi<'Candlestick'> | null = null
  private requestUpdate: () => void = () => {}
  private readonly view: IPrimitivePaneView
  private readonly axis: Mq5Axis
  private trade: Mq5Trade | null = null
  private digits = 2

  constructor(axis: Mq5Axis) {
    this.axis = axis
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: CanvasRenderingTarget2D) => {
        target.useMediaCoordinateSpace(({ context, mediaSize }) => this.paint(context, mediaSize.width))
      },
    }
    this.view = { zOrder: () => 'normal', renderer: () => renderer }
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart as IChartApi
    this.series = p.series as ISeriesApi<'Candlestick'>
    this.requestUpdate = p.requestUpdate
  }

  detached() {
    this.chart = null
    this.series = null
    this.requestUpdate = () => {}
  }

  paneViews() {
    return [this.view]
  }

  setTrade(t: Mq5Trade | null, digits?: number) {
    this.trade = t
    if (digits !== undefined) this.digits = digits
    this.requestUpdate()
  }

  refresh() {
    this.requestUpdate()
  }

  private coordX(t: number, width: number): number | null {
    if (!this.chart) return null
    const ts = this.chart.timeScale()
    const l = this.axis.toLogical(t)
    const i = Math.floor(l)
    const x0 = ts.logicalToCoordinate(i as Logical)
    if (x0 === null) {
      const r = ts.getVisibleLogicalRange()
      if (!r) return null
      if (l < r.from) return -40
      if (l > r.to) return width + 40
      return null
    }
    if (l === i) return x0
    const x1 = ts.logicalToCoordinate((i + 1) as Logical)
    if (x1 === null) return x0
    return x0 + (l - i) * (x1 - x0)
  }

  private paint(ctx: CanvasRenderingContext2D, width: number) {
    const t = this.trade
    if (!t || !this.chart || !this.series) return
    const xOpen = this.coordX(t.openTime, width)
    const xClose = this.coordX(t.closeTime, width)
    if (xOpen === null || xClose === null) return
    if (Math.max(xOpen, xClose) < 0 || Math.min(xOpen, xClose) > width) return

    const ye = this.series.priceToCoordinate(t.entry)
    const yExit = this.series.priceToCoordinate(t.exit)
    if (ye === null) return

    const yTp = t.tp > 0 ? this.series.priceToCoordinate(t.tp) : null
    const ySl = t.sl > 0 ? this.series.priceToCoordinate(t.sl) : null

    const boxX0 = Math.max(-24, Math.min(xOpen, xClose))
    const boxX1 = Math.min(width + 24, Math.max(xOpen, xClose, boxX0 + 18))
    const boxW = Math.max(12, boxX1 - boxX0)

    ctx.save()

    // TP shaded reward zone
    if (yTp !== null) {
      ctx.fillStyle = 'rgba(38, 166, 154, 0.16)'
      ctx.fillRect(boxX0, Math.min(ye, yTp), boxW, Math.abs(yTp - ye))
      ctx.strokeStyle = 'rgba(38, 166, 154, 0.55)'
      ctx.lineWidth = 1
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.moveTo(boxX0, yTp)
      ctx.lineTo(boxX1, yTp)
      ctx.stroke()
    }

    // SL shaded risk zone
    if (ySl !== null) {
      ctx.fillStyle = 'rgba(239, 83, 80, 0.16)'
      ctx.fillRect(boxX0, Math.min(ye, ySl), boxW, Math.abs(ySl - ye))
      ctx.strokeStyle = 'rgba(239, 83, 80, 0.55)'
      ctx.lineWidth = 1
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.moveTo(boxX0, ySl)
      ctx.lineTo(boxX1, ySl)
      ctx.stroke()
    }

    // Solid entry horizontal span
    ctx.setLineDash([])
    ctx.strokeStyle = 'rgba(230, 233, 239, 0.78)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(boxX0, ye)
    ctx.lineTo(boxX1, ye)
    ctx.stroke()

    // Diagonal Entry -> Exit connector line
    if (yExit !== null) {
      const win = t.profit >= 0
      const connCol = win ? '#26a69a' : '#ef5350'
      ctx.setLineDash([5, 4])
      ctx.strokeStyle = connCol
      ctx.lineWidth = 1.8
      ctx.beginPath()
      ctx.moveTo(xOpen, ye)
      ctx.lineTo(xClose, yExit)
      ctx.stroke()

      // Entry dot + Exit dot
      ctx.setLineDash([])
      for (const [pxX, pxY, fillCol] of [
        [xOpen, ye, engineColor(t.engineKey)],
        [xClose, yExit, connCol],
      ] as [number, number, string][]) {
        if (pxX >= -10 && pxX <= width + 10) {
          ctx.beginPath()
          ctx.arc(pxX, pxY, 4.2, 0, Math.PI * 2)
          ctx.fillStyle = fillCol
          ctx.fill()
          ctx.lineWidth = 1.5
          ctx.strokeStyle = '#0e0b1f'
          ctx.stroke()
        }
      }

      // Pill badge next to exit (if exit dot on screen)
      if (xClose >= 10 && xClose <= width - 10) {
        const pxFmt = (v: number) => v.toFixed(this.digits)
        const rTxt = t.r !== null ? `${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R` : `$${t.profit.toFixed(0)}`
        const tag = `#${t.id} ${engineBadge(t.engineKey)} · ${rTxt} (${pxFmt(t.exit)})`
        ctx.font = '600 11px "Space Grotesk", ui-sans-serif, system-ui, sans-serif'
        const tw = ctx.measureText(tag).width + 12
        const lx = Math.min(Math.max(xClose + 8, 8), width - tw - 8)
        const ly = win ? Math.max(18, yExit - 14) : yExit + 14
        ctx.fillStyle = win ? 'rgba(18, 92, 82, 0.92)' : 'rgba(128, 36, 36, 0.92)'
        ctx.fillRect(lx, ly - 9, tw, 18)
        ctx.strokeStyle = connCol
        ctx.lineWidth = 1
        ctx.strokeRect(lx, ly - 9, tw, 18)
        ctx.fillStyle = '#f3f5fa'
        ctx.textBaseline = 'middle'
        ctx.fillText(tag, lx + 6, ly)
      }
    }

    ctx.restore()
  }
}

function mapEngineKey(comment: string): string {
  const s = comment.trim()
  if (s.includes('R1Div1')) return 'R1_Div1'
  if (s.includes('Div10') || s.includes('R1_Div10')) return 'R1_Div10'
  if (s.includes('R3')) return 'R3'
  if (s.includes('R4')) return 'R4'
  if (s.includes('L1')) return 'L1'
  if (s.includes('L2')) return 'L2'
  return s || 'MT5'
}

function parseMt5Num(s: string): number {
  const clean = s.replace(/[\s\u00a0]/g, '').replace(/,/g, '')
  const n = Number(clean)
  return Number.isFinite(n) ? n : 0
}

function parseMt5TimeUtc(s: string): number {
  const m = s.trim().match(/^(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?/)
  if (!m) return 0
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) / 1000)
}

/** Decode MT5 UTF-16LE/BE or UTF-8 report and extract closed paired trades + monthly summary. */
export function parseMt5Htm(buf: ArrayBuffer, filename: string): Mq5Dataset {
  const bytes = new Uint8Array(buf)
  let html: string
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) html = new TextDecoder('utf-16le').decode(buf)
  else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) html = new TextDecoder('utf-16be').decode(buf)
  else html = new TextDecoder('utf-8').decode(buf)

  const doc = new DOMParser().parseFromString(html, 'text/html')
  const orderSlTp = new Map<string, { sl: number; tp: number }>()
  const openPos: {
    time: number
    side: 'buy' | 'sell'
    vol: number
    price: number
    order: string
    comm: number
    comment: string
    sym: string
    sl: number
    tp: number
  }[] = []
  const trades: Mq5Trade[] = []
  let balEntry = 100_000
  let symDetected = 'XAUUSD'

  const rows = [...doc.querySelectorAll('tr')]
  for (const tr of rows) {
    const cells = [...tr.querySelectorAll('td')].map((td) => (td.textContent ?? '').trim())
    if (cells.length === 11 && /^\d{4}\.\d{2}\.\d{2}/.test(cells[0])) {
      // Orders table: Open Time | Order | Symbol | Type | Volume | Price | S/L | T/P | Time | State | Comment
      const orderId = cells[1]
      const sl = parseMt5Num(cells[6])
      const tp = parseMt5Num(cells[7])
      if (orderId && (sl > 0 || tp > 0)) orderSlTp.set(orderId, { sl, tp })
      continue
    }
    if (cells.length !== 13 && cells.length !== 14) continue
    if (!/^\d{4}\.\d{2}\.\d{2}/.test(cells[0])) continue
    const [tStr, , sym, typRaw, dirRaw, volStr, priceStr, ordStr, commStr] = cells
    const off = cells.length === 14 ? 1 : 0
    const swapStr = cells[9 + off]
    const profStr = cells[10 + off]
    const balStr = cells[11 + off]
    const comment = cells[12 + off] ?? ''
    const typ = typRaw.toLowerCase()
    const dir = dirRaw.toLowerCase()
    const t = parseMt5TimeUtc(tStr)
    if (!t) continue
    if (typ === 'balance') {
      const b = parseMt5Num(balStr)
      if (b > 0) balEntry = b
      continue
    }
    if (typ !== 'buy' && typ !== 'sell') continue
    if (sym) symDetected = sym
    const vol = parseMt5Num(volStr)
    const price = parseMt5Num(priceStr)
    const comm = parseMt5Num(commStr)
    const swap = parseMt5Num(swapStr)
    const profit = parseMt5Num(profStr)
    const bal = parseMt5Num(balStr)

    if (dir === 'in') {
      const st = orderSlTp.get(ordStr)
      openPos.push({
        time: t,
        side: typ as 'buy' | 'sell',
        vol,
        price,
        order: ordStr,
        comm,
        comment,
        sym,
        sl: st?.sl ?? 0,
        tp: st?.tp ?? 0,
      })
    } else if (dir === 'out' || dir === 'in/out' || dir === 'out by') {
      const wantSide = typ === 'sell' ? 'buy' : 'sell'
      const idx = openPos.findIndex((p) => p.sym === sym && p.side === wantSide)
      if (idx < 0) continue
      const p = openPos.splice(idx, 1)[0]
      const pnlSf = profit + p.comm + comm
      const pnlRl = pnlSf + swap
      const d = new Date(t * 1000)
      const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
      const cLow = comment.toLowerCase()
      const exitReason = cLow.startsWith('sl') ? 'sl' : cLow.startsWith('tp') ? 'tp' : cLow || 'exit'
      const slDist = p.sl > 0 ? Math.abs(p.price - p.sl) : 0
      const tpDist = p.tp > 0 ? Math.abs(p.tp - p.price) : 0
      const signMove = p.side === 'buy' ? price - p.price : p.price - price
      const rVal = slDist > 0 ? Number((signMove / slDist).toFixed(2)) : null
      const baseBal = bal > 0 ? Math.max(1, bal - pnlRl) : balEntry
      const retPct = Number(((pnlSf / baseBal) * 100).toFixed(3))
      const riskPct = slDist > 0 && tpDist >= 0 ? Number((((Math.abs(pnlSf) / Math.max(0.01, Math.abs(rVal ?? 1))) / baseBal) * 100).toFixed(2)) : null
      const eng = p.comment || comment || 'MT5'

      trades.push({
        id: trades.length + 1,
        openTime: p.time,
        closeTime: t,
        side: p.side,
        engine: eng,
        engineKey: mapEngineKey(eng),
        entry: p.price,
        exit: price,
        sl: p.sl,
        tp: p.tp,
        lots: vol || p.vol,
        exitReason,
        profit: Number(pnlSf.toFixed(2)),
        profitReal: Number(pnlRl.toFixed(2)),
        r: rVal,
        retPct,
        riskPct,
        holdH: Number(((t - p.time) / 3600).toFixed(2)),
        ym,
        hasContext: false,
      })
    }
  }

  const byMonth = new Map<string, Mq5Trade[]>()
  for (const tr of trades) {
    const arr = byMonth.get(tr.ym)
    if (arr) arr.push(tr)
    else byMonth.set(tr.ym, [tr])
  }
  const months: Mq5Month[] = [...byMonth.entries()]
    .map(([ym, arr]) => ({
      ym,
      retPct: Number(((arr.reduce((acc, x) => acc * (1 + x.retPct / 100), 1) - 1) * 100).toFixed(2)),
      trades: arr.length,
      wins: arr.filter((x) => x.profit > 0).length,
      sumR: Number(arr.reduce((s, x) => s + (x.r ?? 0), 0).toFixed(2)),
    }))
    .sort((a, b) => b.ym.localeCompare(a.ym))

  return {
    meta: {
      title: filename.replace(/\.(htm|html)$/i, ''),
      symbol: symDetected,
      ea: 'Imported MT5 Report',
      period: trades.length ? `${trades[0].ym} to ${trades[trades.length - 1].ym}` : 'empty',
      baseRiskPct: 0.5,
      totalTrades: trades.length,
    },
    months,
    trades,
  }
}

const KEY_HEIGHT = 'rc.v1.mq5.height'
const KEY_WIDTH = 'rc.v1.mq5.width'
const KEY_DOCK = 'rc.v1.mq5.dock'
const TABLE_CAP_STEP = 350
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
const usd = (n: number, sign = false) => (sign && n > 0 ? '+' : '') + money.format(n)

export type Mq5Dock = 'right' | 'bottom'

function loadNum(key: string): number | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const n = Number(JSON.parse(raw))
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}
function saveVal(key: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* ignore storage limits */
  }
}
function loadDock(): Mq5Dock {
  try {
    return localStorage.getItem(KEY_DOCK) === 'bottom' ? 'bottom' : 'right'
  } catch {
    return 'right'
  }
}

export interface Mq5ReviewOptions {
  root: HTMLElement
  miniRoot: HTMLElement
  zone: () => string
  digits: () => number
  defaultUrl: string
  onSelectTrade: (t: Mq5Trade | null) => void
  onJump: (openTime: number, closeTime: number, focus: 'entry' | 'exit') => void
  onVisibleTradesChange: (trades: Mq5Trade[]) => void
  onLayoutChange: (dock: Mq5Dock, minimized: boolean) => void
  onClose: () => void
}

export class Mq5ReviewUI {
  private dataset: Mq5Dataset | null = null
  private filtered: Mq5Trade[] = []
  private selectedId: number | null = null
  private fEngine = 'all'
  private fOutcome: 'all' | 'win' | 'loss' = 'all'
  private fSide: 'all' | 'buy' | 'sell' = 'all'
  private fMonth = 'all'
  private showAllMarkers = true
  private rowCap = TABLE_CAP_STEP
  private loading = false
  private errorMsg: string | null = null
  private dock: Mq5Dock = loadDock()
  private minimized = false

  private readonly o: Mq5ReviewOptions
  private readonly headStats: HTMLElement
  private readonly dockBtn: HTMLButtonElement
  private readonly filtersEl: HTMLElement
  private readonly listEl: HTMLElement
  private readonly detailEl: HTMLElement
  private readonly fileInput: HTMLInputElement

  constructor(o: Mq5ReviewOptions) {
    this.o = o
    const r = o.root
    r.innerHTML = `
      <header class="bt-head mq5-head">
        <div class="mq5-title">
          <span class="mq5-badge" data-q="badge">MT5</span>
          <strong data-q="title">MT5 Trade Review</strong>
        </div>
        <div class="mq5-acts">
          <button type="button" data-act="prev" title="Previous trade ([)">◀</button>
          <button type="button" data-act="next" title="Next trade (])">▶</button>
          <button type="button" data-act="dock" title="Switch Right Sidebar / Bottom Panel"></button>
          <button type="button" data-act="min" title="Full Chart (minimize panel)">⤢</button>
          <button type="button" class="bt-x" data-act="close" aria-label="Close MT5 review" title="Close">×</button>
        </div>
      </header>
      <div class="mq5-toolbar">
        <div class="mq5-stats" data-q="stats"></div>
        <div class="mq5-tools">
          <label class="mq5-import" title="Load MT5 Strategy Tester .htm or .json">
            Import .htm
            <input type="file" accept=".htm,.html,.json" data-q="file" hidden />
          </label>
          <button type="button" data-act="reload" title="Reload XAUUSD AllStar v3a">Reset</button>
        </div>
      </div>
      <div class="mq5-filters" data-q="filters"></div>
      <div class="bt-body mq5-grid">
        <div class="mq5-table-wrap" data-q="list"></div>
        <div class="mq5-detail-wrap" data-q="detail"></div>
      </div>`

    this.grip(r)
    this.headStats = r.querySelector('[data-q="stats"]')!
    this.dockBtn = r.querySelector<HTMLButtonElement>('[data-act="dock"]')!
    this.filtersEl = r.querySelector('[data-q="filters"]')!
    this.listEl = r.querySelector('[data-q="list"]')!
    this.detailEl = r.querySelector('[data-q="detail"]')!
    this.fileInput = r.querySelector<HTMLInputElement>('[data-q="file"]')!

    this.syncDockButton()

    r.addEventListener('click', (e) => this.onClick(e))
    r.addEventListener('change', (e) => this.onChange(e))
    this.fileInput.addEventListener('change', () => {
      const f = this.fileInput.files?.[0]
      if (f) void this.loadFile(f)
      this.fileInput.value = ''
    })

    o.miniRoot.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-mini]')?.dataset.mini
      if (!act) return
      if (act === 'prev') this.step(-1)
      else if (act === 'next') this.step(1)
      else if (act === 'restore') this.setMinimized(false)
      else if (act === 'close') this.o.onClose()
      else if (act === 'jump') {
        const tr = this.filtered.find((x) => x.id === this.selectedId)
        if (tr) this.o.onJump(tr.openTime, tr.closeTime, 'entry')
      }
    })

    window.addEventListener('keydown', (e) => {
      if (!document.body.classList.contains('mq5')) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.key === '[') {
        e.preventDefault()
        this.step(-1)
      } else if (e.key === ']') {
        e.preventDefault()
        this.step(1)
      }
    })

    this.o.onLayoutChange(this.dock, this.minimized)
  }

  private grip(r: HTMLElement) {
    const g = document.createElement('div')
    g.className = 'bt-grip mq5-grip'
    g.title = 'Drag to resize panel (double-click: reset)'
    r.prepend(g)
    const ws = () => r.parentElement as HTMLElement
    const setH = (px: number | null) => {
      if (px === null) ws().style.removeProperty('--bt-h')
      else ws().style.setProperty('--bt-h', `${Math.round(px)}px`)
      saveVal(KEY_HEIGHT, px === null ? null : Math.round(px))
    }
    const setW = (px: number | null) => {
      if (px === null) ws().style.removeProperty('--mq5-w')
      else ws().style.setProperty('--mq5-w', `${Math.round(px)}px`)
      saveVal(KEY_WIDTH, px === null ? null : Math.round(px))
    }
    const h0 = loadNum(KEY_HEIGHT)
    if (h0) ws().style.setProperty('--bt-h', `${h0}px`)
    const w0 = loadNum(KEY_WIDTH)
    if (w0) ws().style.setProperty('--mq5-w', `${w0}px`)

    const clampH = (px: number) => Math.max(180, Math.min(ws().clientHeight - 140, px))
    const clampW = (px: number) => Math.max(300, Math.min(Math.min(640, ws().clientWidth - 280), px))

    g.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      g.setPointerCapture(e.pointerId)
      const rect = ws().getBoundingClientRect()
      const horizontal = this.dock === 'right' && window.innerWidth > 900
      const move = (ev: PointerEvent) => {
        if (horizontal) setW(clampW(rect.right - ev.clientX))
        else setH(clampH(rect.bottom - ev.clientY))
      }
      const up = () => {
        g.removeEventListener('pointermove', move)
        g.removeEventListener('pointerup', up)
      }
      g.addEventListener('pointermove', move)
      g.addEventListener('pointerup', up)
    })
    g.addEventListener('dblclick', () => {
      if (this.dock === 'right' && window.innerWidth > 900) {
        const cur = r.getBoundingClientRect().width
        setW(cur > 460 ? 390 : clampW(520))
      } else {
        const tall = r.getBoundingClientRect().height > ws().clientHeight * 0.55
        setH(tall ? null : clampH(ws().clientHeight - 160))
      }
    })
  }

  private syncDockButton() {
    if (this.dock === 'right') {
      this.dockBtn.textContent = '⬓'
      this.dockBtn.title = 'Dock to bottom'
    } else {
      this.dockBtn.textContent = '◫'
      this.dockBtn.title = 'Dock to right sidebar'
    }
  }

  getLayout(): { dock: Mq5Dock; minimized: boolean } {
    return { dock: this.dock, minimized: this.minimized }
  }

  setMinimized(min: boolean) {
    this.minimized = min
    this.o.onLayoutChange(this.dock, this.minimized)
    this.renderMini()
  }

  private toggleDock() {
    this.dock = this.dock === 'right' ? 'bottom' : 'right'
    this.minimized = false
    saveVal(KEY_DOCK, this.dock)
    this.syncDockButton()
    this.o.onLayoutChange(this.dock, this.minimized)
    this.renderList()
    this.renderMini()
  }

  hasDataset(): boolean {
    return this.dataset !== null
  }

  getMarkersPool(): Mq5Trade[] {
    if (!this.dataset) return []
    if (this.showAllMarkers) return this.filtered
    const sel = this.filtered.find((t) => t.id === this.selectedId)
    return sel ? [sel] : []
  }

  refreshTimes() {
    this.renderList()
    this.renderDetail()
    this.renderMini()
  }

  async loadDefault() {
    if (this.loading) return
    this.loading = true
    this.errorMsg = null
    this.renderStateOnly('Loading XAUUSD AllStar v3a (3,297 trades)…')
    try {
      const res = await fetch(this.o.defaultUrl)
      if (!res.ok) throw new Error(`HTTP ${res.status} loading ${this.o.defaultUrl}`)
      const ds = (await res.json()) as Mq5Dataset
      this.applyDataset(ds)
    } catch (err) {
      this.errorMsg = (err as Error).message
      this.renderAll()
    } finally {
      this.loading = false
    }
  }

  private async loadFile(file: File) {
    try {
      const buf = await file.arrayBuffer()
      let ds: Mq5Dataset
      if (file.name.toLowerCase().endsWith('.json')) {
        ds = JSON.parse(new TextDecoder('utf-8').decode(buf)) as Mq5Dataset
      } else {
        ds = parseMt5Htm(buf, file.name)
      }
      if (!ds.trades.length) throw new Error('No closed trades found in file.')
      this.applyDataset(ds)
    } catch (err) {
      this.errorMsg = (err as Error).message
      this.renderAll()
    }
  }

  private applyDataset(ds: Mq5Dataset) {
    this.dataset = ds
    this.errorMsg = null
    this.fEngine = 'all'
    this.fOutcome = 'all'
    this.fSide = 'all'
    // Default to latest month if dataset > 500 trades? No, keep "all" filtered cleanly + newest first or latest month accessible
    this.fMonth = 'all'
    this.rowCap = TABLE_CAP_STEP
    const titleEl = this.o.root.querySelector<HTMLElement>('[data-q="title"]')
    const badgeEl = this.o.root.querySelector<HTMLElement>('[data-q="badge"]')
    if (titleEl) titleEl.textContent = ds.meta.title
    if (badgeEl) badgeEl.textContent = ds.meta.symbol
    this.applyFilter(true)
  }

  private applyFilter(jumpToSelected = false) {
    if (!this.dataset) {
      this.filtered = []
      this.selectedId = null
      this.renderAll()
      return
    }
    this.filtered = this.dataset.trades.filter((t) => {
      if (this.fEngine !== 'all' && t.engineKey !== this.fEngine) return false
      if (this.fOutcome === 'win' && t.profit <= 0) return false
      if (this.fOutcome === 'loss' && t.profit > 0) return false
      if (this.fSide !== 'all' && t.side !== this.fSide) return false
      if (this.fMonth !== 'all' && t.ym !== this.fMonth) return false
      return true
    })
    this.rowCap = TABLE_CAP_STEP
    const keep = this.filtered.find((t) => t.id === this.selectedId)
    const target = keep ?? this.filtered[this.filtered.length - 1] ?? null
    this.selectedId = target?.id ?? null
    this.renderAll()
    this.o.onVisibleTradesChange(this.getMarkersPool())
    this.o.onSelectTrade(target)
    if (jumpToSelected && target) this.o.onJump(target.openTime, target.closeTime, 'entry')
  }

  private selectTrade(t: Mq5Trade, focus: 'entry' | 'exit' = 'entry') {
    this.selectedId = t.id
    this.o.onSelectTrade(t)
    if (!this.showAllMarkers) this.o.onVisibleTradesChange([t])
    this.o.onJump(t.openTime, t.closeTime, focus)
    for (const row of this.listEl.querySelectorAll('tr.sel')) row.classList.remove('sel')
    const active = this.listEl.querySelector<HTMLElement>(`tr[data-tid="${t.id}"]`)
    if (active) {
      active.classList.add('sel')
      active.scrollIntoView({ block: 'nearest' })
    }
    this.renderDetail()
    this.renderMini()
  }

  private step(delta: number) {
    if (!this.filtered.length) return
    const curIdx = this.filtered.findIndex((t) => t.id === this.selectedId)
    const nextIdx = curIdx < 0 ? 0 : Math.max(0, Math.min(this.filtered.length - 1, curIdx + delta))
    const tr = this.filtered[nextIdx]
    if (nextIdx >= this.rowCap) {
      this.rowCap = nextIdx + TABLE_CAP_STEP
      this.renderList()
    }
    this.selectTrade(tr, 'entry')
  }

  private onClick(e: Event) {
    const row = (e.target as HTMLElement).closest<HTMLElement>('tr[data-tid]')
    if (row?.dataset.tid) {
      const id = Number(row.dataset.tid)
      const tr = this.filtered.find((x) => x.id === id)
      if (tr) this.selectTrade(tr, 'entry')
      return
    }
    const actEl = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')
    if (!actEl) return
    const act = actEl.dataset.act
    if (act === 'close') return this.o.onClose()
    if (act === 'prev') return this.step(-1)
    if (act === 'next') return this.step(1)
    if (act === 'dock') return this.toggleDock()
    if (act === 'min') return this.setMinimized(true)
    if (act === 'reload') return void this.loadDefault()
    if (act === 'more') {
      this.rowCap += TABLE_CAP_STEP
      this.renderList()
      return
    }
    if (act === 'jump-entry' || act === 'jump-exit') {
      const tr = this.filtered.find((x) => x.id === this.selectedId)
      if (tr) this.o.onJump(tr.openTime, tr.closeTime, act === 'jump-entry' ? 'entry' : 'exit')
    }
  }

  private onChange(e: Event) {
    const el = e.target as HTMLSelectElement | HTMLInputElement
    const k = el.dataset.f
    if (!k) return
    if (k === 'engine') this.fEngine = el.value
    else if (k === 'outcome') this.fOutcome = el.value as 'all' | 'win' | 'loss'
    else if (k === 'side') this.fSide = el.value as 'all' | 'buy' | 'sell'
    else if (k === 'month') this.fMonth = el.value
    else if (k === 'markers') {
      this.showAllMarkers = (el as HTMLInputElement).checked
      this.o.onVisibleTradesChange(this.getMarkersPool())
      return
    }
    this.applyFilter(true)
  }

  private renderStateOnly(msg: string) {
    this.headStats.textContent = msg
    this.filtersEl.innerHTML = ''
    this.listEl.innerHTML = `<p class="bt-empty">${esc(msg)}</p>`
    this.detailEl.innerHTML = ''
    this.renderMini()
  }

  private renderAll() {
    this.renderHeaderStats()
    this.renderFilters()
    this.renderList()
    this.renderDetail()
    this.renderMini()
  }

  private renderMini() {
    const m = this.o.miniRoot
    const t = this.filtered.find((x) => x.id === this.selectedId)
    if (!t) {
      m.innerHTML = `
        <button type="button" data-mini="restore">Panel</button>
        <button type="button" data-mini="close" aria-label="Close">×</button>`
      return
    }
    const rTxt = t.r !== null ? `${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R` : '–'
    const cCls = t.profit >= 0 ? 'pos' : 'neg'
    const col = engineColor(t.engineKey)
    m.innerHTML = `
      <button type="button" data-mini="prev" title="Previous trade ([)">◀</button>
      <button type="button" class="mq5-mini-info" data-mini="jump" title="Jump to entry">
        <b>#${t.id}</b>
        <span class="mq5-eng" style="--eng:${col}">${esc(engineBadge(t.engineKey))}</span>
        <span class="${t.side}">${t.side.toUpperCase()}</span>
        <b class="${cCls}">${rTxt}</b>
        <span class="${cCls}">${usd(t.profit, true)}</span>
      </button>
      <button type="button" data-mini="next" title="Next trade (])">▶</button>
      <button type="button" data-mini="restore" title="Show MT5 Review panel">Panel</button>
      <button type="button" data-mini="close" title="Close MT5 Review" aria-label="Close">×</button>`
  }

  private renderHeaderStats() {
    if (this.errorMsg) {
      this.headStats.innerHTML = `<span class="neg">${esc(this.errorMsg)}</span>`
      return
    }
    const list = this.filtered
    if (!list.length) {
      this.headStats.textContent = '0 trades'
      return
    }
    const wins = list.filter((x) => x.profit > 0)
    const losses = list.filter((x) => x.profit <= 0)
    const gw = wins.reduce((s, x) => s + x.profit, 0)
    const gl = Math.abs(losses.reduce((s, x) => s + x.profit, 0))
    const net = list.reduce((s, x) => s + x.profit, 0)
    const pf = gl > 0 ? gw / gl : gw > 0 ? Infinity : 0
    const sumR = list.reduce((s, x) => s + (x.r ?? 0), 0)
    const wr = (wins.length / list.length) * 100
    this.headStats.innerHTML = `
      <span><b>${list.length}</b> tr</span>
      <span>WR <b>${wr.toFixed(1)}%</b></span>
      <span>PF <b>${Number.isFinite(pf) ? pf.toFixed(2) : '∞'}</b></span>
      <span class="${sumR >= 0 ? 'pos' : 'neg'}"><b>${sumR >= 0 ? '+' : ''}${sumR.toFixed(1)}R</b></span>
      <span class="${net >= 0 ? 'pos' : 'neg'}"><b>${usd(net, true)}</b></span>`
  }

  private renderFilters() {
    const ds = this.dataset
    if (!ds) {
      this.filtersEl.innerHTML = ''
      return
    }
    const engines = [...new Set(ds.trades.map((t) => t.engineKey))].sort()
    this.filtersEl.innerHTML = `
      <label>Engine
        <select data-f="engine">
          <option value="all"${this.fEngine === 'all' ? ' selected' : ''}>All (${ds.trades.length})</option>
          ${engines.map((e) => `<option value="${esc(e)}"${this.fEngine === e ? ' selected' : ''}>${esc(e)}</option>`).join('')}
        </select>
      </label>
      <label>Outcome
        <select data-f="outcome">
          <option value="all"${this.fOutcome === 'all' ? ' selected' : ''}>All</option>
          <option value="win"${this.fOutcome === 'win' ? ' selected' : ''}>Win / TP</option>
          <option value="loss"${this.fOutcome === 'loss' ? ' selected' : ''}>Loss / SL</option>
        </select>
      </label>
      <label>Side
        <select data-f="side">
          <option value="all"${this.fSide === 'all' ? ' selected' : ''}>All</option>
          <option value="buy"${this.fSide === 'buy' ? ' selected' : ''}>BUY</option>
          <option value="sell"${this.fSide === 'sell' ? ' selected' : ''}>SELL</option>
        </select>
      </label>
      <label>Month
        <select data-f="month">
          <option value="all"${this.fMonth === 'all' ? ' selected' : ''}>All months (${ds.months.length})</option>
          ${ds.months
            .map((m) => {
              const tag = `${m.ym} (${m.retPct >= 0 ? '+' : ''}${m.retPct.toFixed(1)}% · ${m.trades} tr)`
              return `<option value="${esc(m.ym)}"${this.fMonth === m.ym ? ' selected' : ''}>${esc(tag)}</option>`
            })
            .join('')}
        </select>
      </label>
      <label class="mq5-chk"><input type="checkbox" data-f="markers"${this.showAllMarkers ? ' checked' : ''} /> Markers on chart</label>`
  }

  private renderList() {
    if (!this.filtered.length) {
      this.listEl.innerHTML = `<p class="bt-empty">${this.errorMsg ? esc(this.errorMsg) : 'No trades match these filters.'}</p>`
      return
    }
    const shift = makeShifter(this.o.zone())
    const d = this.o.digits()
    const total = this.filtered.length
    const shownRows = this.filtered.slice(0, this.rowCap)
    const compact = this.dock === 'right'
    this.listEl.innerHTML = `
      <table class="bt-table mq5-table">
        <thead>
          ${
            compact
              ? '<tr><th>#</th><th>Time</th><th>Eng</th><th>Side</th><th>R</th><th>Net $</th></tr>'
              : '<tr><th>#</th><th>Open Time</th><th>Engine</th><th>Side</th><th>Entry</th><th>Exit</th><th>R</th><th>Hold</th><th>Net $</th></tr>'
          }
        </thead>
        <tbody>
          ${shownRows
            .map((t) => {
              const selCls = t.id === this.selectedId ? ' class="sel"' : ''
              const cCls = t.profit >= 0 ? 'pos' : 'neg'
              const rStr = t.r !== null ? `${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R` : '–'
              const col = engineColor(t.engineKey)
              const tm = formatWall(shift(t.openTime))
              if (compact) {
                return `<tr data-tid="${t.id}"${selCls}>
                  <td>${t.id}</td>
                  <td>${esc(tm.slice(2))}</td>
                  <td><span class="mq5-eng" style="--eng:${col}">${esc(engineBadge(t.engineKey))}</span></td>
                  <td class="${t.side}">${t.side.toUpperCase()}</td>
                  <td class="${cCls}">${rStr}</td>
                  <td class="${cCls}">${usd(t.profit, true)}</td>
                </tr>`
              }
              return `<tr data-tid="${t.id}"${selCls}>
                <td>${t.id}</td>
                <td>${esc(tm)}</td>
                <td><span class="mq5-eng" style="--eng:${col}">${esc(engineBadge(t.engineKey))}</span></td>
                <td class="${t.side}">${t.side.toUpperCase()}</td>
                <td>${t.entry.toFixed(d)}</td>
                <td>${t.exit.toFixed(d)}</td>
                <td class="${cCls}">${rStr}</td>
                <td>${t.holdH.toFixed(1)}h</td>
                <td class="${cCls}">${usd(t.profit, true)}</td>
              </tr>`
            })
            .join('')}
        </tbody>
      </table>
      ${total > shownRows.length ? `<div class="mq5-more"><button type="button" data-act="more">Show ${Math.min(TABLE_CAP_STEP, total - shownRows.length)} more (${shownRows.length}/${total})</button></div>` : ''}`
  }

  private renderDetail() {
    const t = this.filtered.find((x) => x.id === this.selectedId)
    if (!t) {
      this.detailEl.innerHTML = `<p class="bt-empty">Select a trade to inspect its entry method & market context.</p>`
      return
    }
    const d = this.o.digits()
    const shift = makeShifter(this.o.zone())
    const doc = ENGINE_DOCS[t.engineKey]
    const rules = doc ? (t.side === 'buy' ? doc.rulesBuy : doc.rulesSell) : []
    const col = engineColor(t.engineKey)
    const slDist = t.sl > 0 ? Math.abs(t.entry - t.sl) : 0
    const tpDist = t.tp > 0 ? Math.abs(t.tp - t.entry) : 0
    const rrPlan = slDist > 0 && tpDist > 0 ? tpDist / slDist : null
    const win = t.profit >= 0
    const hUtc = new Date(t.openTime * 1000).getUTCHours()
    const sess = hUtc >= 12 && hUtc < 16 ? 'London+NY Overlap' : hUtc >= 7 && hUtc < 12 ? 'London' : hUtc >= 16 ? 'New York' : 'Asia'
    const hasCtx = t.hasContext !== false && t.flags !== undefined

    this.detailEl.innerHTML = `
      <article class="mq5-card">
        <header class="mq5-card-head">
          <div>
            <span class="mq5-eng" style="--eng:${col}">${esc(doc?.name ?? t.engine)}</span>
            <div class="mq5-sub">
              Trade <b>#${t.id}</b> · <b class="${t.side}">${t.side.toUpperCase()}</b> ${t.lots.toFixed(2)} lots
              · <span>${esc(formatWall(shift(t.openTime)))}</span> → <span>${esc(formatWall(shift(t.closeTime)))}</span>
            </div>
          </div>
          <div class="mq5-outcome ${win ? 'pos' : 'neg'}">
            <b>${t.r !== null ? `${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R` : '–'}</b>
            <span>${usd(t.profit, true)}</span>
            <small>Non-SF: ${usd(t.profitReal, true)}</small>
          </div>
        </header>

        <div class="mq5-kv">
          <div><span>Entry</span><b>${t.entry.toFixed(d)}</b></div>
          <div><span>Exit (${esc(t.exitReason.toUpperCase())})</span><b>${t.exit.toFixed(d)}</b></div>
          <div><span>SL</span><b>${t.sl > 0 ? `${t.sl.toFixed(d)} (${slDist.toFixed(2)})` : '–'}</b></div>
          <div><span>TP</span><b>${t.tp > 0 ? `${t.tp.toFixed(d)}${rrPlan ? ` · ${rrPlan.toFixed(1)}R` : ''}` : '–'}</b></div>
          <div><span>Hold</span><b>${t.holdH.toFixed(1)} jam</b></div>
          <div><span>Risk & Stacking</span><b>${t.riskPct !== null ? `${t.riskPct.toFixed(2)}%` : '–'}${t.layer ? ` · L${t.layer} (+${t.conc ?? 0} aktif)` : ''}</b></div>
        </div>

        ${
          hasCtx
            ? `<div class="mq5-ctx">
                <h4>Filter Regime & Sizing Saat Entry (${sess}, ${String(hUtc).padStart(2, '0')}:xx UTC)</h4>
                <div class="mq5-pills">
                  <span class="mq5-pill ${t.side === 'buy' || t.d1Bear ? 'ok' : 'warn'}">D1 Regime: ${t.side === 'buy' ? (t.d1Bear ? 'Bearish (BUY diizinkan)' : 'Bull/Non-Bear (BUY OK)') : t.d1Bear ? 'Bearish (SELL Lolos)' : 'Transisi D1'}</span>
                  <span class="mq5-pill ${t.h4With ? 'ok' : 'warn'}">H4 SMA50: ${t.h4With ? 'Searah (1.0x)' : 'Counter-H4 (0.5x)'}</span>
                  <span class="mq5-pill ${(t.flags ?? 0) === 0 ? 'ok' : (t.flags ?? 0) === 1 ? 'warn' : 'bad'}">3F Score: ${t.flags} flag (${(t.mult3F ?? 1).toFixed(2)}x)</span>
                  <span class="mq5-pill ${t.h1Chop ? 'bad' : 'ok'}">H1 Choppy: ${t.h1Chop ? 'YA' : 'Tidak'}</span>
                  <span class="mq5-pill ${t.h4Weak ? 'warn' : 'ok'}">H4 Ribbon: ${t.h4Rib?.toFixed(1) ?? '–'} ${t.h4Weak ? '(Lemah)' : '(Kuat)'}</span>
                  <span class="mq5-pill ${t.m15Late ? 'warn' : 'ok'}">M15 MACD: ${t.m15Late ? 'Telat (>=5 bar)' : 'Fresh'}</span>
                </div>
              </div>`
            : ''
        }

        <div class="mq5-rules">
          <h4>Penjelasan Metode Entry (${esc(doc?.badge ?? t.engineKey)})</h4>
          ${doc ? `<p class="mq5-desc">${esc(doc.summary)} <small>(${esc(doc.rr)} · ${esc(doc.maxPos)})</small></p>` : ''}
          ${rules.length ? `<ul>${rules.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="mq5-desc">Engine comment: <code>${esc(t.engine)}</code></p>`}
        </div>

        <footer class="mq5-card-foot">
          <button type="button" data-act="jump-entry">Center on Entry</button>
          <button type="button" data-act="jump-exit">Center on Exit</button>
        </footer>
      </article>`
  }
}
