/** The frame around the chart: market strip, trades dock, side panel, phone sheets, shortcut list. */
import { current } from './current'
import { sessionOf } from './engine/insights'
import { stripStats } from './engine/strip'
import { tradingDay } from './time'
import type { Bar } from './types'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const DOCK_KEY = 'rc.v2.dock'
const MIN_H = 120
const MAX_H = 420

const COIN: Record<string, [bg: string, art: string]> = {
  XAUUSD: ['#e3a526', '<path d="M11 12h10l2 5H9zM6.5 19h8l1.5 4.5H5zM17.5 19h8l1.5 4.5H16z" fill="#fff6dc"/>'],
  EURUSD: ['#2c55c9', '<path d="M21 11.500a6 6 0 100 9M9 14.500h8M9 17.500h7" fill="none" stroke="#fff" stroke-width="2"/>'],
  USDJPY: ['#c0374a', '<path d="M11 9l5 7 5-7M16 16v8M11.500 16h9M11.500 19.500h9" fill="none" stroke="#fff" stroke-width="2"/>'],
  US100: ['#18748c', '<path d="M8 21l5-5 4 3 7-9M24 10h-4.500M24 10v4.500" fill="none" stroke="#fff" stroke-width="2"/>'],
  BTCUSD: ['#e8832a', '<path d="M12 9v14M12 9h5.500a3.300 3.300 0 010 7H12h6.500a3.500 3.500 0 010 7H12M14 7v2M18 7v2M14 23v2M18 23v2" fill="none" stroke="#fff" stroke-width="2"/>'],
}

export interface StripInput {
  bars: Bar[]
  replay: boolean
  hideDate: boolean
  fmt: (n: number) => string
}

const PHONE = matchMedia('(max-width: 640px), (max-width: 960px) and (max-height: 500px)')
/** phone layout, also on its side; the same query as in workspace.css */
export const isPhone = () => PHONE.matches

export class Workspace {
  private readonly dock = $('dock')
  private readonly body = document.body
  private dockState = { h: 146, shut: false }
  private readonly keys = $<HTMLDialogElement>('keys')

  constructor(private readonly onLayout: () => void) {
    try {
      const d = JSON.parse(localStorage.getItem(DOCK_KEY) ?? '{}')
      if (d.h >= MIN_H && d.h <= MAX_H) this.dockState.h = d.h
      this.dockState.shut = !!d.shut
    } catch {
      /* defaults */
    }
    const [bg, art] = COIN[current().symbol] ?? ['#454553', '']
    $('coin').innerHTML = `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="${bg}"/>${art}</svg>`
    $('pair-name').textContent = current().label
  }

  /** after TradeUI has filled the dock */
  bindDock() {
    this.dock.querySelector('[data-dock="tog"]')!.addEventListener('click', () => this.toggleDock())
    const grip = this.dock.querySelector<HTMLElement>('[data-grip]')!
    let start: { y: number; h: number } | null = null
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      start = { y: e.clientY, h: this.dockState.h }
      grip.setPointerCapture(e.pointerId)
    })
    grip.addEventListener('pointermove', (e) => {
      if (start) this.setDock({ h: start.h + start.y - e.clientY, shut: false })
    })
    const end = () => {
      if (!start) return
      start = null
      this.keep()
    }
    grip.addEventListener('pointerup', end)
    grip.addEventListener('pointercancel', end)
    grip.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowUp' ? 20 : e.key === 'ArrowDown' ? -20 : 0
      if (!d) return
      e.preventDefault()
      this.setDock({ h: this.dockState.h + d, shut: false })
      this.keep()
    })
    this.setDock({})

    const sheet = $('msheet')
    sheet.insertAdjacentHTML('beforeend', '<button type="button" class="btn" data-sheet="t" aria-expanded="false">Ticket</button>')
    const head = document.createElement('div')
    head.className = 'shb'
    head.innerHTML = '<button type="button" data-sheet="t">Ticket</button><button type="button" data-sheet="d">Trades</button><button type="button" data-sheet="">Close</button>'
    sheet.before(head)
    const onSheet = (e: Event) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-sheet]')
      if (!b) return
      const want = b.dataset.sheet as '' | 't' | 'd'
      // the button in the bar closes what is open
      this.sheet(b.closest('#msheet') && this.openSheet ? '' : want)
    }
    sheet.addEventListener('click', onSheet)
    head.addEventListener('click', onSheet)

    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(t?.tagName ?? '') || t?.isContentEditable || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return
      if (e.key === '?') this.shortcuts()
      else if (e.key === 'Escape' && this.openSheet) this.sheet('')
      else if (this.body.classList.contains('replay') && e.key.toLowerCase() === 'j') this.toggleDock()
      else if (this.body.classList.contains('replay') && e.key.toLowerCase() === 'k') this.toggleSide()
    })
    this.keys.addEventListener('click', (e) => e.target === this.keys && this.keys.close())
  }

  shortcuts() {
    this.keys.showModal()
  }

  // ---------- dock ----------

  private setDock(d: Partial<{ h: number; shut: boolean }>) {
    Object.assign(this.dockState, d)
    const s = this.dockState
    s.h = Math.max(MIN_H, Math.min(MAX_H, s.h))
    this.dock.classList.toggle('shut', s.shut)
    this.dock.style.setProperty('--dock-h', `${s.h}px`)
    const grip = this.dock.querySelector('[data-grip]')
    for (const [n, v] of [['min', MIN_H], ['max', MAX_H], ['now', s.h]] as const) grip?.setAttribute(`aria-value${n}`, String(Math.round(v)))
    const b = this.dock.querySelector('[data-dock="tog"]')!
    b.textContent = s.shut ? 'Show' : 'Hide'
    b.setAttribute('aria-expanded', String(!s.shut))
    this.onLayout()
  }

  private keep() {
    try {
      localStorage.setItem(DOCK_KEY, JSON.stringify(this.dockState))
    } catch {
      /* not remembered */
    }
  }

  toggleDock(open = this.dockState.shut) {
    if (open === !this.dockState.shut) return
    this.setDock({ shut: !open })
    this.keep()
  }

  // ---------- side panel and sheets ----------

  get sideShut() {
    return this.body.classList.contains('side-shut')
  }

  toggleSide() {
    this.body.classList.toggle('side-shut')
    this.onLayout()
  }

  private get openSheet(): '' | 't' | 'd' {
    return this.body.classList.contains('sh-t') ? 't' : this.body.classList.contains('sh-d') ? 'd' : ''
  }

  sheet(which: '' | 't' | 'd') {
    this.body.classList.toggle('sh-t', which === 't')
    this.body.classList.toggle('sh-d', which === 'd')
    for (const b of document.querySelectorAll<HTMLElement>('.shb [data-sheet]')) if (b.dataset.sheet) b.setAttribute('aria-pressed', String(b.dataset.sheet === which))
    const bar = document.querySelector('#msheet [data-sheet]')
    if (bar) {
      bar.textContent = which ? 'Close' : 'Ticket'
      bar.setAttribute('aria-expanded', String(!!which))
    }
  }

  // ---------- strip ----------

  strip(i: StripInput) {
    const s = stripStats(i.bars, tradingDay)
    if (!s) return
    const set = (id: string, t: string, cls = '') => {
      const el = $(id)
      if (el.textContent !== t) el.textContent = t
      el.className = cls
    }
    const tone = s.change === null ? '' : s.change < 0 ? 'down' : s.change > 0 ? 'up' : ''
    const sign = (x: number) => (x < 0 ? '−' : x > 0 ? '+' : '')
    const last = i.bars[i.bars.length - 1]
    const prev = i.bars[i.bars.length - 2]
    set('s-last', i.fmt(s.last), prev ? (s.last < prev.close ? 'down' : s.last > prev.close ? 'up' : '') : '')
    set('s-chg', s.change === null ? '–' : `${sign(s.change)}${i.fmt(Math.abs(s.change))} (${sign(s.changePct!)}${Math.abs(s.changePct!).toFixed(2)}%)`, tone)
    set('s-lo', i.fmt(s.low))
    set('s-hi', i.fmt(s.high))
    $('s-range').style.setProperty('--p', `${s.high === s.low ? 50 : ((s.last - s.low) / (s.high - s.low)) * 100}%`)
    set('s-spread', i.fmt(s.spread))
    set('s-session', sessionOf(last.time).label)
    // with hidden dates these would give the year away
    const warn = i.hideDate || current().symbol !== 'XAUUSD' ? '' : last.time < SPARSE ? 'Sparse data' : last.time < SPREAD ? 'Estimated spread' : ''
    set('s-state', warn || (i.replay ? 'Replay' : 'Historical'), warn ? 'warn' : '')
    $('s-state').title = warn === 'Sparse data' ? 'Before 2008 about half of the minutes have no candle.' : warn ? 'Before November 2010 the spread is filled in, not recorded.' : ''
  }
}

/** XAUUSD: half of the minutes are missing before 2008, the spread is filled in before 2010-11 */
const SPARSE = Date.UTC(2008, 0, 1) / 1000
const SPREAD = Date.UTC(2010, 10, 1) / 1000
