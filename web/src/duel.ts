/**
 * Playing a duel round on the chart: strip with the timer, decision panel on the right,
 * draggable order / SL / TP lines, and the reveal. The lobby is duel.html.
 */
import { duelApi, type DecideResult, type DecideWait, type Snapshot, type StartWait } from './api'
import { checkDecision, pendingTypeFor, type DuelOrderType } from './engine/duel'
import { moveLine, type Levels, type LineField, type LineRule } from './engine/orderlines'
import { type EditTarget } from './lineeditor'
import { ask } from './shared/ask'
import { toast } from './trade'
import { EYES_SIGIL } from './home/mask'
import { esc } from './shared/page'
import type { Bar, TF } from './types'

export type { LineField }

const fmtR = (r: number | null | undefined) => (r === null || r === undefined ? '–' : `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(2)}R`)
const cls = (n: number | null | undefined) => (!n ? '' : n > 0 ? 'up' : 'down')
const REASON: Record<string, string> = {
  tp: 'Hit TP',
  sl: 'Hit SL',
  time: 'Time up',
  skip: 'Skipped',
  timeout: 'Too late, counts as a skip',
  stopout: 'Stop-out',
  unfilled: 'Order not filled',
}
const TYPE: Record<DuelOrderType, string> = { market: 'Market', limit: 'Limit', stop: 'Stop' }
const COLOR = { buy: '#2fd4b0', sell: '#ff6b5e', sl: '#ff6b5e', tp: '#2fd4b0', pending: '#f5b84b' }
const round2 = (x: number) => Math.round(x * 100) / 100

export interface DuelMarker {
  time: number
  text: string
  color: string
  position: 'aboveBar' | 'belowBar'
  shape: 'arrowUp' | 'arrowDown' | 'circle'
}

export interface DuelLine {
  field: LineField
  price: number
  title: string
  color: string
  solid: boolean
  /** can be dragged on the chart */
  drag: boolean
  active?: boolean
}

export interface DuelHost {
  requireLogin(): Promise<boolean>
  /** switch the chart to these (normalised) bars */
  enter(bars: Record<TF, Bar[]>, hardcore: boolean): void
  /** bars were extended in place (reveal) */
  update(): void
  exit(): void
  setLines(l: DuelLine[]): void
  setMarkers(m: DuelMarker[]): void
  /** keep these prices inside the chart's automatic price range */
  fitLines(prices: number[]): void
  /** resolve with the price of the next click on the chart (null if cancelled) */
  pickPrice(label: string): Promise<number | null>
  /** a menu where the last price-pick tap landed */
  menuAtPick(items: { label: string; act: () => void }[]): void
  isTouch(): boolean
  openMenu(x: number, y: number, items: { label: string; hint?: string; act: () => void }[]): void
  pushUndo?(): void
  trimUndo?(): void
}

interface Draft {
  side: 'buy' | 'sell' | null
  type: DuelOrderType
  /** order price (limit/stop only) */
  price: number | null
  sl: number | null
  tp: number | null
}

interface Play {
  code: string
  snap: Snapshot
  bars: Record<TF, Bar[]>
  draft: Draft
  deadline: number
  timer: number
  submitting: boolean
  revealed: DecideResult | null
  /** sync duel: locked in, waiting for the opponent before the result runs */
  waiting: DecideWait | null
  /** sync duel: clock / result polling */
  poll: number
  /** the opponent's lock-in was announced */
  oppTold: boolean
  note: string
  /** seconds already announced to screen readers */
  said: number
}

/** seconds between asks while waiting on the opponent */
const POLL_MS = 2000

export class DuelUI {
  play: Play | null = null
  /** sync duel: waiting for the opponent to join or be ready, before the round exists here */
  private lobby: { code: string; n: number; el: HTMLElement; poll: number } | null = null
  private activeField: LineField = 'sl'
  /** your R of the rounds played in this duel */
  private results: number[] = []

  /**
   * @param panel right-hand order panel
   * @param quick BUY / SELL buttons on the chart
   * @param strip round, results so far and the timer
   */
  constructor(
    private readonly panel: HTMLElement,
    private readonly quick: HTMLElement,
    private readonly strip: HTMLElement,
    private readonly host: DuelHost,
  ) {
    panel.addEventListener('click', (e) => void this.onClick(e))
    quick.addEventListener('click', (e) => void this.onClick(e))
    panel.addEventListener('change', (e) => this.onInput(e))
    panel.addEventListener('input', (e) => {
      const t = e.target as HTMLTextAreaElement
      if (this.play && t.matches('textarea')) this.play.note = t.value
    })
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.target as HTMLElement).matches('input')) this.onInput(e)
    })
    // phones: the order options cover the chart while open, a tap outside closes them
    window.addEventListener('pointerdown', (e) => !panel.contains(e.target as Node) && this.setOpen(false), true)
    window.addEventListener('keydown', (e) => e.key === 'Escape' && this.setOpen(false))
  }

  get active() {
    return !!this.play
  }

  /** phones only: show or hide the order options above the bottom bar */
  private setOpen(on: boolean) {
    if (this.panel.classList.contains('open') === on) return
    this.panel.classList.toggle('open', on)
    if (this.play && !this.play.revealed) this.sync()
  }

  /** the duel page: lobby, or one duel's VS screen and results */
  open(code?: string) {
    location.href = code ? `/duel.html?code=${encodeURIComponent(code)}` : '/duel.html'
  }

  // ---------- a round ----------

  async startRound(code: string, n: number) {
    let got: Snapshot | StartWait
    try {
      got = await duelApi.start(code, n)
    } catch (err) {
      this.closeLobby()
      toast((err as Error).message, 'bad')
      // round already played or not allowed: show the duel instead
      setTimeout(() => this.open(code), 1500)
      return
    }
    if ('waiting' in got) return this.showLobby(code, n, got)
    this.closeLobby()
    const snap = got
    // leaving the previous round's screen (Play next round)
    if (this.play) {
      clearInterval(this.play.timer)
      clearInterval(this.play.poll)
    }
    // copies: the reveal appends to these
    const bars = Object.fromEntries(Object.entries(snap.bars).map(([k, v]) => [k, [...v]])) as Record<TF, Bar[]>
    this.play = {
      code,
      snap,
      bars,
      draft: { side: null, type: 'market', price: null, sl: null, tp: null },
      deadline: performance.now() + snap.remaining * 1000,
      timer: 0,
      submitting: false,
      revealed: null,
      waiting: null,
      poll: 0,
      oppTold: false,
      note: '',
      said: Infinity,
    }
    this.activeField = 'sl'
    this.setOpen(false)
    this.host.enter(bars, snap.hardcore)
    this.host.setMarkers([])
    this.renderStrip()
    this.render()
    // the rounds already played (a missing list only leaves their pips empty)
    const play = this.play
    void duelApi
      .list()
      .then((l) => {
        if (this.play !== play || play.revealed) return
        this.results = (l.items.find((x) => x.code === code)?.results ?? []).slice(0, n - 1)
        this.renderPips()
      })
      .catch(() => {})
    this.play.timer = window.setInterval(() => this.tick(), 250)
    this.tick()
    if (snap.sync) {
      if (snap.opponentDecided) this.tellOpponentLocked()
      this.play.poll = window.setInterval(() => void this.pollClock(play), POLL_MS)
    }
  }

  // ---------- sync duels: both players together ----------

  /** Full-screen card while the opponent has not joined or is not ready for this round. */
  private showLobby(code: string, n: number, w: StartWait) {
    if (!this.lobby || this.lobby.code !== code || this.lobby.n !== n) {
      this.closeLobby()
      const el = document.createElement('div')
      el.className = 'dwait'
      el.setAttribute('role', 'dialog')
      el.setAttribute('aria-live', 'polite')
      document.body.append(el)
      el.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('[data-w]')
        if (!b) return
        if (b.dataset.w === 'back') {
          this.closeLobby()
          this.quit()
          this.open(code)
        }
        if (b.dataset.w === 'copy') {
          const url = `${location.origin}/duel.html?code=${encodeURIComponent(code)}`
          void navigator.clipboard?.writeText(url).then(() => toast('Invite link copied.'), () => toast(url))
        }
      })
      this.lobby = { code, n, el, poll: window.setInterval(() => void this.startRound(code, n), POLL_MS) }
    }
    const who = w.opponent ? `<b>${esc(w.opponent)}</b>` : 'your opponent'
    this.lobby.el.innerHTML = `<div class="dwait-card">
      <span class="dwait-dot" aria-hidden="true"></span>
      <h2>Round ${w.round} of ${w.rounds}</h2>
      <p>${w.rematch
        ? `Waiting for <b>${esc(w.rematch)}</b> to accept the rematch. They see it on the result page of your last duel. Same settings, new charts.`
        : w.matching
        ? `Looking for a random opponent with the same rounds and time. Keep this screen open: the round starts as soon as someone joins. Or invite a friend with the code <code>${esc(code)}</code>.`
        : w.waiting === 'join'
          ? `Waiting for an opponent to join. Send them the code <code>${esc(code)}</code>.`
          : `Waiting for ${who} to be ready. The round and its timer start for both of you at the same moment.`}</p>
      <div class="dwait-act">
        ${w.waiting === 'join' && !w.rematch ? `<button type="button" class="btn${w.matching ? '' : ' pri'}" data-w="copy">Copy invite link</button>` : ''}
        <button type="button" class="btn" data-w="back">${w.matching ? 'Stop searching' : 'Back to the duel'}</button>
      </div>
    </div>`
  }

  private closeLobby() {
    if (!this.lobby) return
    clearInterval(this.lobby.poll)
    this.lobby.el.remove()
    this.lobby = null
  }

  private tellOpponentLocked() {
    const p = this.play
    if (!p || p.oppTold) return
    p.oppTold = true
    const name = p.snap.opponent ?? 'Your opponent'
    if (!p.revealed && !p.waiting && !p.submitting) toast(`${name} locked in. You have 30 seconds at most.`, 'bad')
    const where = this.strip.querySelector('[data-o="where"]')
    if (where && !p.revealed) where.textContent = `Round ${p.snap.round} of ${p.snap.rounds}, ${name} locked in`
  }

  /** While you analyse: follow the shared clock (it drops to 30 s once the opponent locks in). */
  private async pollClock(p: Play) {
    if (this.play !== p || p.revealed || p.waiting || p.submitting) return
    try {
      const c = await duelApi.clock(p.code, p.snap.round)
      if (this.play !== p || p.revealed || p.waiting) return
      if (c.remaining !== null) {
        const end = performance.now() + c.remaining * 1000
        // only ever shorten: the server is the clock, a late poll must not hand out time
        if (end < p.deadline - 1000) p.deadline = end
      }
      if (c.opponentDecided) this.tellOpponentLocked()
    } catch {
      // a missed poll changes nothing; the server still enforces the time
    }
  }

  /** Locked in: ask for the result until the opponent has decided too, then run it. */
  private async awaitResult(p: Play) {
    if (this.play !== p || p.revealed) return
    try {
      const res = await duelApi.result(p.code, p.snap.round)
      if (this.play !== p || p.revealed) return
      if ('waiting' in res) {
        p.waiting = res
        this.renderWaiting()
        return
      }
      clearInterval(p.poll)
      p.waiting = null
      p.revealed = res
      await this.reveal(res)
    } catch {
      // try again on the next poll
    }
  }

  // ---------- draft: one order, edited from the panel or the chart ----------

  private bid() {
    return this.play!.snap.cut.close
  }
  private ask() {
    const c = this.play!.snap.cut
    return c.close + c.spread
  }

  /** where the order fills: Ask/Bid now for market, the order price for limit/stop */
  private entry(d = this.play!.draft): number | null {
    if (!d.side) return null
    if (d.type === 'market') return d.side === 'buy' ? this.ask() : this.bid()
    return d.price
  }

  private stopDist() {
    return this.play!.snap.minStop
  }

  /** starting SL 2x the minimum stop, TP at 2R */
  private bracket(entry: number, side: 'buy' | 'sell') {
    const dir = side === 'buy' ? 1 : -1
    const risk = this.stopDist() * 2
    return { sl: round2(entry - dir * risk), tp: round2(entry + dir * risk * 2) }
  }

  /** a sensible pending price for a type: two minimum stops away from the market, on its side */
  private defaultPrice(side: 'buy' | 'sell', type: 'limit' | 'stop') {
    const now = side === 'buy' ? this.ask() : this.bid()
    const below = (type === 'limit') === (side === 'buy')
    return round2(now + (below ? -1 : 1) * this.stopDist() * 2)
  }

  private setSide(side: 'buy' | 'sell') {
    const d = this.play!.draft
    if (d.side === side && d.sl !== null) return this.sync()
    d.side = side
    if (d.type !== 'market') {
      if (d.price === null) d.price = this.defaultPrice(side, d.type)
      d.type = pendingTypeFor(this.play!.snap.cut, side, d.price)
    }
    Object.assign(d, this.bracket(this.entry()!, side))
    this.activeField = d.type === 'market' ? 'sl' : 'entry'
    this.render()
  }

  private setType(type: DuelOrderType) {
    const d = this.play!.draft
    if (!d.side) d.side = 'buy'
    const before = this.entry()
    d.type = type
    if (type === 'market') d.price = null
    else if (d.price === null || pendingTypeFor(this.play!.snap.cut, d.side, d.price) !== type) d.price = this.defaultPrice(d.side, type)
    this.moveBracket(before)
    this.activeField = type === 'market' ? 'sl' : 'entry'
    this.render()
  }

  private placePending(side: 'buy' | 'sell', type: 'limit' | 'stop') {
    const d = this.play!.draft
    this.host.pushUndo?.()
    d.side = side
    d.type = type
    d.price = this.defaultPrice(side, type)
    Object.assign(d, this.bracket(d.price, side))
    this.activeField = 'entry'
    this.render()
    this.host.trimUndo?.()
  }

  /** set the order price (menu, drag, input); limit vs stop follows from where it sits */
  private setPrice(price: number) {
    const p = this.play!
    const d = p.draft
    if (!d.side) d.side = 'buy'
    const before = this.entry()
    d.price = round2(price)
    const now = d.side === 'buy' ? this.ask() : this.bid()
    if (Math.abs(d.price - now) < 0.005) {
      d.type = 'market'
      d.price = null
    } else d.type = pendingTypeFor(p.snap.cut, d.side, d.price)
    this.moveBracket(before)
    this.render()
  }

  /** SL/TP keep their distance when the entry moves, like dragging a bracket order */
  private moveBracket(before: number | null) {
    const d = this.play!.draft
    const after = this.entry()
    if (after === null) return
    if (before === null || d.sl === null) {
      Object.assign(d, this.bracket(after, d.side!))
      return
    }
    const shift = after - before
    d.sl = round2(d.sl + shift)
    if (d.tp !== null) d.tp = round2(d.tp + shift)
  }

  private rule(): LineRule {
    const p = this.play!
    const d = p.draft
    return {
      side: d.side!,
      type: d.type,
      bid: this.bid(),
      ask: this.ask(),
      digits: 2,
      minStop: this.stopDist(),
    }
  }

  private levels(): Levels {
    const d = this.play!.draft
    return {
      entry: this.entry(d)!,
      sl: d.sl,
      tp: d.tp,
    }
  }

  private applyLevels(l: Levels) {
    const d = this.play!.draft
    if (d.type !== 'market') d.price = l.entry
    d.sl = l.sl
    d.tp = l.tp
  }

  /** a line was dragged or nudged on the chart */
  dragLine(field: LineField, price: number) {
    const p = this.play
    if (!p || p.revealed || p.submitting || !p.draft.side) return
    const next = moveLine(this.levels(), field, price, this.rule())
    this.applyLevels(next)
    this.sync()
  }

  /** choose which line the touch handle edits */
  pickLine(field: LineField) {
    const p = this.play
    if (!p || p.revealed || p.submitting || !p.draft.side) return
    const d = p.draft
    if (field === 'entry' && d.type === 'market') return
    if (field === 'tp' && d.tp === null) {
      const e = this.entry()
      if (e !== null) {
        this.host.pushUndo?.()
        const dir = d.side === 'buy' ? 1 : -1
        const risk = d.sl !== null ? Math.abs(e - d.sl) : this.stopDist() * 2
        d.tp = round2(e + dir * risk * 2)
        this.activeField = field
        this.render()
        this.host.trimUndo?.()
        return
      }
    }
    this.activeField = field
    this.sync()
  }

  refreshLines() {
    if (this.play && !this.play.revealed) this.drawLines()
  }

  editTarget(): EditTarget | null {
    const p = this.play
    if (!p || p.revealed || p.submitting || !p.draft.side) return null
    const d = p.draft
    const side = d.side
    if (!side) return null
    const e = this.entry()
    if (e === null) return null
    if (d.type === 'market' && this.activeField === 'entry') this.activeField = 'sl'
    const risk = d.sl === null ? 0 : Math.abs(e - d.sl)
    return {
      id: `duel:${p.code}:${p.snap.round}:${side}:${d.type}`,
      active: this.activeField,
      levels: { entry: e, sl: d.sl, tp: d.tp },
      locked: d.type === 'market',
      color: { entry: d.type === 'market' ? COLOR[side] : COLOR.pending, sl: COLOR.sl, tp: COLOR.tp },
      label: (f) => {
        if (f === 'entry') return e.toFixed(2)
        if (f === 'sl') return d.sl === null ? 'Add' : '−1R'
        if (d.tp === null) return 'Add'
        return risk ? `+${(Math.abs(d.tp - e) / risk).toFixed(2)}R` : d.tp.toFixed(2)
      },
      pick: (f) => this.pickLine(f),
      put: (f, price) => this.dragLine(f, price),
      restore: (lv) => {
        this.applyLevels(lv)
        this.sync()
      },
    }
  }

  /** right-click menu entries at a price */
  menuAt(price: number): { label: string; act: () => void }[] {
    const p = this.play
    if (!p || p.revealed || p.submitting) return []
    const px = round2(price)
    return (['buy', 'sell'] as const).map((side) => ({
      label: `${side === 'buy' ? 'Buy' : 'Sell'} ${pendingTypeFor(p.snap.cut, side, px)} at ${px.toFixed(2)}`,
      act: () => {
        this.host.pushUndo?.()
        p.draft.side = side
        p.draft.sl = null
        this.setPrice(px)
        this.activeField = p.draft.type === 'market' ? 'sl' : 'entry'
        this.host.trimUndo?.()
      },
    }))
  }

  private error(): string | null {
    const p = this.play!
    const d = p.draft
    if (!d.side) return null
    return checkDecision({ side: d.side, type: d.type, price: d.price, sl: d.sl, tp: d.tp }, p.snap.cut, p.snap.minStop)
  }

  // ---------- rendering ----------

  private renderStrip() {
    const p = this.play!
    const s = p.snap
    this.strip.innerHTML = `
      <a class="back" href="/duel.html" aria-label="Back to duels"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg></a>
      <div class="pair"><span class="coin dc" aria-hidden="true">${EYES_SIGIL}</span><div><b>DUEL</b><span data-o="where">Round ${s.round} of ${s.rounds}, market hidden</span></div></div>
      <div><span>Last price</span><b>${s.cut.close.toFixed(2)}</b></div>
      <div class="pips" data-o="pips"></div>
      <div class="tm"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5"/><circle data-o="arc" cx="18" cy="18" r="15.5" pathLength="100"/></svg><b data-o="timer"></b><span class="vh" role="status" data-o="say"></span></div>`
    this.renderPips()
  }

  private renderPips() {
    const p = this.play
    const el = this.strip.querySelector('[data-o="pips"]')
    if (!p || !el) return
    el.innerHTML = Array.from({ length: p.snap.rounds }, (_, i) => {
      const r = this.results[i]
      if (r === undefined) return `<i class="${i + 1 === p.snap.round ? 'now' : ''}">${i + 1}</i>`
      return `<i class="${cls(r)}" title="Round ${i + 1}: ${fmtR(r)}">${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(1)}</i>`
    }).join('')
  }

  private render() {
    const p = this.play
    if (!p) return
    if (p.revealed) return this.renderResult()
    if (p.waiting) return this.renderWaiting()
    const s = p.snap
    const d = p.draft
    const off = d.side ? '' : 'disabled'
    const e = this.entry()
    const rr = e !== null && d.sl !== null && d.tp !== null ? Math.abs(d.tp - e) / Math.abs(e - d.sl) : null
    const field = (k: 'price' | 'sl' | 'tp', label: string, hint = '') =>
      `<label class="f fi-${k}"><span class="h">${label}</span><span class="inp"><input type="number" step="0.01" inputmode="decimal" data-i="${k}" value="${d[k] === null ? '' : d[k]!.toFixed(2)}" placeholder="${hint}" ${off} /></span></label>`
    this.panel.innerHTML = `
      <h2>Round ${s.round} of ${s.rounds}</h2>
      <p class="lead">What happens in the next 24 hours? One order, no changes after you lock it in.</p>
      <div class="bs" role="group" aria-label="Side">
        <button type="button" class="sell" data-b="sell" aria-pressed="${d.side === 'sell'}">Sell</button>
        <button type="button" class="buy" data-b="buy" aria-pressed="${d.side === 'buy'}">Buy</button>
      </div>
      <div class="seg full oty" role="group" aria-label="Order type">${(['market', 'limit', 'stop'] as const)
        .map((t) => `<button type="button" data-b="type" data-v="${t}" aria-pressed="${d.type === t}">${TYPE[t]}</button>`)
        .join('')}</div>
      ${d.type === 'market' ? '' : `${field('price', 'Order price')}<p class="qw">Not reached in 24 hours: 0R.</p>`}
      <div class="two">${field('sl', 'Stop loss')}${field('tp', 'Target', 'none')}</div>
      <div class="chips-r" role="group" aria-label="Target in R">
        ${[1, 1.5, 2, 3].map((r) => `<button type="button" data-b="rr" data-v="${r}" aria-pressed="${rr !== null && Math.abs(rr - r) < 0.02}" ${off}>${r}R</button>`).join('')}
        <button type="button" data-b="clear-tp" aria-pressed="${!!d.side && d.tp === null}" ${off}>None</button>
      </div>
      <div class="rs">
        <div class="kv"><span>If the target is hit</span><b class="up" data-o="win"></b></div>
        <div class="kv"><span>If the stop is hit</span><b class="down">−1.00R</b></div>
        <div class="kv"><span>Stop distance, minimum ${s.minStop.toFixed(2)}</span><b data-o="dist"></b></div>
      </div>
      <p class="dp-err" data-o="err" role="alert"></p>
      <label class="f nt"><span class="h">Why? <small>Optional, shown in your review</small></span><textarea maxlength="140" rows="2" placeholder="Reason for this trade">${esc(p.note)}</textarea></label>
      <button type="button" class="btn opts" data-b="opts" data-o="opts"></button>
      <button type="button" class="btn lock" data-b="send" data-o="send"></button>
      <button type="button" class="btn sk" data-b="skip">Skip<span> this round</span></button>`
    this.sync()
    // only here, not in sync(): the scale must hold still while a line is dragged
    this.host.fitLines(d.side ? [e, d.sl, d.tp].filter((x): x is number => x !== null) : [])
  }

  /** everything that depends on the draft values, without rebuilding the panel */
  private sync() {
    const p = this.play
    if (!p || p.revealed || p.waiting) return
    const d = p.draft
    const e = this.entry()
    const err = this.error()
    const q = <T extends HTMLElement>(sel: string) => this.panel.querySelector<T>(sel)

    for (const k of ['price', 'sl', 'tp'] as const) {
      const el = q<HTMLInputElement>(`[data-i="${k}"]`)
      if (el && document.activeElement !== el) el.value = d[k] === null ? '' : d[k]!.toFixed(2)
    }
    const risk = e !== null && d.sl !== null ? Math.abs(e - d.sl) : null
    const set = (k: string, t: string) => {
      const el = q(`[data-o="${k}"]`)
      if (el) el.textContent = t
    }
    const rr = risk && d.tp !== null && e !== null ? Math.abs(d.tp - e) / risk : null
    set('win', rr === null ? (d.side ? 'No target' : '–') : fmtR(rr))
    set('dist', risk === null ? '–' : risk.toFixed(2))
    set('err', err ?? '')
    for (const b of this.panel.querySelectorAll<HTMLElement>('[data-b="rr"]')) b.setAttribute('aria-pressed', String(rr !== null && Math.abs(rr - Number(b.dataset.v)) < 0.02))
    const send = q<HTMLButtonElement>('[data-o="send"]')
    if (send) {
      send.disabled = !d.side || !!err || p.submitting
      send.className = `btn lock ${d.side ?? ''}`
      send.textContent = !d.side ? 'Choose Sell or Buy' : `Lock in ${d.side}${d.type === 'market' ? '' : ` ${d.type}`}`
    }
    this.panel.classList.toggle('picked', !!d.side)
    const opts = q('[data-o="opts"]')
    if (opts) {
      const open = this.panel.classList.contains('open')
      opts.textContent = open ? 'Close' : `${TYPE[d.type]}, ${rr === null ? 'no target' : `${Math.round(rr * 100) / 100}R`}`
      opts.setAttribute('aria-expanded', String(open))
      opts.setAttribute('aria-label', open ? 'Close order options' : `Order options: ${opts.textContent}`)
    }
    this.renderQuick()
    this.drawLines()
  }

  private renderQuick() {
    const p = this.play
    if (!p || p.revealed) {
      this.quick.hidden = true
      return
    }
    const d = p.draft
    this.quick.hidden = false
    this.quick.innerHTML = `
      <button type="button" class="sell" data-b="sell" aria-pressed="${d.side === 'sell'}"><small>SELL</small>${this.bid().toFixed(2)}</button>
      <button type="button" class="buy" data-b="buy" aria-pressed="${d.side === 'buy'}"><small>BUY</small>${this.ask().toFixed(2)}</button>
      <button type="button" class="rq-pend" data-b="pend" title="Place a limit or stop order">Limit / Stop</button>`
  }

  private drawLines() {
    const p = this.play!
    const d = p.draft
    const e = this.entry()
    if (!d.side || e === null) return this.host.setLines([])
    const risk = d.sl === null ? 0 : Math.abs(e - d.sl)
    const pending = d.type !== 'market'
    const lines: DuelLine[] = [
      {
        field: 'entry',
        price: e,
        title: `${d.side === 'buy' ? 'Buy' : 'Sell'}${pending ? ` ${d.type}` : ''}`,
        color: pending ? COLOR.pending : COLOR[d.side],
        solid: !pending,
        drag: pending,
        active: this.activeField === 'entry',
      },
    ]
    if (d.sl !== null)
      lines.push({ field: 'sl', price: d.sl, title: 'Stop −1R', color: COLOR.sl, solid: false, drag: true, active: this.activeField === 'sl' })
    if (d.tp !== null)
      lines.push({
        field: 'tp',
        price: d.tp,
        title: `Target ${risk ? `+${(Math.abs(d.tp - e) / risk).toFixed(2)}R` : ''}`,
        color: COLOR.tp,
        solid: false,
        drag: true,
        active: this.activeField === 'tp',
      })
    this.host.setLines(lines)
  }

  /** Locked in, the opponent is still deciding. */
  private renderWaiting() {
    const p = this.play!
    const w = p.waiting!
    const s = p.snap
    const d = p.draft
    const name = w.opponent ? esc(w.opponent) : 'your opponent'
    const what = d.side ? `${d.side === 'buy' ? 'Buy' : 'Sell'}${d.type === 'market' ? '' : ` ${d.type}`}` : 'Skip'
    const left = w.opponentLeft === null ? '' : ` They have ${Math.ceil(w.opponentLeft)} s left.`
    this.panel.innerHTML = `
      <h2>Round ${s.round} of ${s.rounds}</h2>
      <p class="lead"><b>${what}</b> locked in. Waiting for <b>${name}</b> to decide.${left} The next candles play for both of you at the same time.</p>
      <p class="dwait-inline"><span class="dwait-dot" aria-hidden="true"></span>Waiting for ${name}</p>`
    const tm = this.strip.querySelector<HTMLElement>('.tm')
    if (tm) tm.hidden = true
    this.quick.hidden = true
  }

  private renderResult() {
    const p = this.play!
    const s = p.snap
    const res = p.revealed!
    const o = res.outcome
    const last = s.round === s.rounds
    const type = (o.type ?? 'market') as DuelOrderType
    const row = (k: string, v: string, c = '') => `<div class="kv"><span>${k}</span><b class="${c}">${v}</b></div>`
    this.panel.innerHTML = `
      <h2>Round ${s.round} of ${s.rounds}</h2>
      <b class="live ${cls(o.r)}">${fmtR(o.r)}</b>
      <p class="lead">${o.side === 'skip' ? '' : `${o.side === 'buy' ? 'Buy' : 'Sell'}${type === 'market' ? '' : ` ${type}`}. `}${REASON[o.reason] ?? o.reason}.${res.symbol ? ` The market was <b>${res.symbol}</b>.` : ''}</p>
      <div class="rs">
        ${o.price !== null && o.price !== undefined ? row('Order price', o.price.toFixed(2)) : ''}
        ${o.entry !== null ? row('Entry', o.entry.toFixed(2)) : ''}
        ${o.exit !== null ? row('Exit', o.exit.toFixed(2)) : ''}
        ${o.sl !== null ? row('Stop loss', o.sl.toFixed(2)) : ''}
        ${o.tp !== null ? row('Target', o.tp.toFixed(2)) : ''}
        ${res.totalR !== null ? row('Duel total', fmtR(res.totalR), cls(res.totalR)) : ''}
      </div>
      <button type="button" class="btn pri lock" data-b="${last ? 'summary' : 'next'}">${last ? 'See duel result' : `Play round ${s.round + 1}`}</button>
      <button type="button" class="btn sk" data-b="quit">Back to <span>the </span>duel</button>`
    this.results[s.round - 1] = o.r
    this.renderPips()
    this.strip.querySelector<HTMLElement>('.tm')!.hidden = true
    this.strip.querySelector('[data-o="where"]')!.textContent = `Round ${s.round} of ${s.rounds}${res.symbol ? `, ${res.symbol}` : ''}`
    this.quick.hidden = true
  }

  private tick() {
    const p = this.play
    if (!p || p.revealed || p.waiting) return
    const left = Math.max(0, (p.deadline - performance.now()) / 1000)
    const el = this.strip.querySelector<HTMLElement>('[data-o="timer"]')
    if (el) {
      const sec = Math.ceil(left)
      el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
      el.parentElement!.classList.toggle('hot', left < 15)
      this.strip.querySelector<SVGElement>('[data-o="arc"]')!.style.strokeDashoffset = String(100 - Math.min(100, (left / p.snap.analysisSec) * 100))
      const mark = sec <= 10 ? 10 : sec <= 30 ? 30 : Infinity
      if (mark < p.said) {
        p.said = mark
        if (sec > 0) this.strip.querySelector('[data-o="say"]')!.textContent = `${sec} seconds left`
      }
    }
    if (left <= 0 && !p.submitting) {
      // time is up: send a valid order (the server still allows a few seconds), else skip
      void this.submit(p.draft.side && !this.error() ? 'order' : 'skip', true)
    }
  }

  // ---------- events ----------

  private onInput(e: Event) {
    const el = e.target as HTMLInputElement
    const k = el.dataset.i as 'price' | 'sl' | 'tp' | undefined
    const p = this.play
    if (!k || !p || p.revealed || !p.draft.side) return
    const raw = el.value.trim().replace(',', '.')
    const v = raw === '' ? null : Number(raw)
    if (v !== null && (!Number.isFinite(v) || v <= 0)) {
      el.value = p.draft[k] === null ? '' : p.draft[k]!.toFixed(2)
      return
    }
    this.host.pushUndo?.()
    if (v === null) {
      if (k === 'tp') {
        p.draft.tp = null
        this.render()
      } else {
        el.value = p.draft[k] === null ? '' : p.draft[k]!.toFixed(2)
      }
      this.host.trimUndo?.()
      return
    }
    const field: LineField = k === 'price' ? 'entry' : k
    const next = moveLine(this.levels(), field, v, this.rule())
    this.applyLevels(next)
    const saved = p.draft[k]
    el.value = saved === null ? '' : saved.toFixed(2)
    if (k === 'tp') this.render()
    else this.sync()
    this.host.trimUndo?.()
  }

  private async onClick(e: Event) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-b]')
    const p = this.play
    if (!el || !p) return
    const a = el.dataset.b
    const v = el.dataset.v
    if (p.revealed) {
      if (a === 'next') await this.startRound(p.code, p.snap.round + 1)
      if (a === 'summary' || a === 'quit') {
        const code = p.code
        this.quit()
        this.open(code)
      }
      return
    }
    if (p.waiting) return
    if (a === 'opts') this.setOpen(!this.panel.classList.contains('open'))
    if (a === 'buy' || a === 'sell') this.setSide(a)
    if (a === 'pend') {
      if (this.host.isTouch()) {
        const r = el.getBoundingClientRect()
        const opts: ['buy' | 'sell', 'limit' | 'stop', string][] = [
          ['buy', 'limit', 'Buy limit'],
          ['buy', 'stop', 'Buy stop'],
          ['sell', 'limit', 'Sell limit'],
          ['sell', 'stop', 'Sell stop'],
        ]
        this.host.openMenu(
          r.left,
          r.bottom + 4,
          opts.map(([side, type, label]) => ({
            label,
            hint: this.defaultPrice(side, type).toFixed(2),
            act: () => this.placePending(side, type),
          })),
        )
        return
      }
      const price = await this.host.pickPrice('Click the chart at the order price')
      if (price === null || this.play !== p || p.revealed) return
      this.host.menuAtPick(this.menuAt(price))
    }
    if (a === 'type') this.setType(v as DuelOrderType)
    if (a === 'rr' && p.draft.side && p.draft.sl !== null) {
      this.host.pushUndo?.()
      const e0 = this.entry()!
      const risk = Math.abs(e0 - p.draft.sl)
      p.draft.tp = round2(e0 + (p.draft.side === 'buy' ? 1 : -1) * risk * Number(v))
      this.render()
      this.host.trimUndo?.()
    }
    if (a === 'clear-tp') {
      this.host.pushUndo?.()
      p.draft.tp = null
      this.render()
      this.host.trimUndo?.()
    }
    if (a === 'send') await this.submit('order', false)
    if (a === 'skip' && (await ask('This round scores 0R.', { title: 'Skip this round?', ok: 'Skip' }))) await this.submit('skip', false)
  }

  private async submit(what: 'order' | 'skip', auto: boolean) {
    const p = this.play
    if (!p || p.submitting || p.revealed) return
    const d = p.draft
    if (what === 'order') {
      const err = this.error()
      if (!d.side || err) return toast(err ?? 'Choose Sell or Buy.', 'bad')
    }
    p.submitting = true
    this.sync()
    try {
      const res = await duelApi.decide(
        p.code,
        p.snap.round,
        what === 'skip' ? { side: 'skip', note: p.note } : { note: p.note, side: d.side!, type: d.type, price: d.type === 'market' ? null : d.price, sl: d.sl, tp: d.tp },
      )
      clearInterval(p.timer)
      if ('waiting' in res) {
        // sync duel: your order is locked, the result runs when your opponent has decided
        clearInterval(p.poll)
        p.waiting = res
        this.renderWaiting()
        p.poll = window.setInterval(() => void this.awaitResult(p), POLL_MS)
        return
      }
      clearInterval(p.poll)
      p.revealed = res
      if (auto && res.outcome.reason === 'timeout') toast('Time is up: the round counts as a skip.', 'bad')
      await this.reveal(res)
    } catch (err) {
      p.submitting = false
      this.sync()
      toast((err as Error).message, 'bad')
      // a rejected decision at the buzzer becomes a skip
      if (auto) void this.submit('skip', false)
    }
  }

  /** Play the hidden candles forward, then show the result. */
  private async reveal(res: DecideResult) {
    const p = this.play!
    const o = res.outcome
    const lines: DuelLine[] = []
    const at = o.entry ?? o.price ?? null
    if (o.side !== 'skip' && at !== null)
      lines.push({ field: 'entry', price: at, title: o.entry === null ? 'Order (not filled)' : 'Entry', color: COLOR[o.side], solid: true, drag: false })
    if (o.sl !== null) lines.push({ field: 'sl', price: o.sl, title: 'SL', color: COLOR.sl, solid: false, drag: false })
    if (o.tp !== null) lines.push({ field: 'tp', price: o.tp, title: 'TP', color: COLOR.tp, solid: false, drag: false })
    this.host.setLines(lines)
    this.render()
    // a full day is 1440 minutes: play it in about 5 s, several minutes per frame
    const total = res.future.length
    const frames = Math.min(total, 200)
    const per = Math.max(1, Math.ceil(total / Math.max(1, frames)))
    for (let i = 0; i < total; i += per) {
      if (this.play !== p) return
      for (const m of res.future.slice(i, i + per)) appendMinute(p.bars, m, res.breaks)
      this.host.update()
      await new Promise((r) => setTimeout(r, 25))
    }
    const marks: DuelMarker[] = []
    if (o.side !== 'skip' && o.entry !== null) {
      // market orders enter at the cut; a limit/stop fills later, its entry line shows where
      if ((o.type ?? 'market') === 'market')
        marks.push(
          o.side === 'buy'
            ? { time: p.snap.cut.time, text: 'B', color: COLOR.buy, position: 'belowBar', shape: 'arrowUp' }
            : { time: p.snap.cut.time, text: 'S', color: COLOR.sell, position: 'aboveBar', shape: 'arrowDown' },
        )
      if (o.exitTime !== null)
        marks.push({ time: o.exitTime, text: fmtR(o.r), color: o.r >= 0 ? '#2fd4b0' : '#ff6b5e', position: o.side === 'buy' ? 'aboveBar' : 'belowBar', shape: 'circle' })
    }
    this.host.setMarkers(marks)
  }

  quit() {
    this.closeLobby()
    const p = this.play
    if (!p) return
    clearInterval(p.timer)
    clearInterval(p.poll)
    this.play = null
    this.panel.innerHTML = ''
    this.strip.innerHTML = ''
    this.results = []
    this.quick.innerHTML = ''
    this.quick.hidden = true
    this.host.exit()
  }
}

/** Add one revealed M1 candle to every timeframe, opening a new candle where the server says one starts. */
export function appendMinute(bars: Record<TF, Bar[]>, m: Bar, breaks: Partial<Record<TF, number[]>>) {
  for (const tf of Object.keys(bars) as TF[]) {
    const arr = bars[tf]
    if (tf === 'M1') {
      arr.push({ ...m })
      continue
    }
    const last = arr[arr.length - 1]
    const start = (breaks[tf] ?? []).filter((t) => t <= m.time && (!last || t > last.time)).pop()
    if (!last || start !== undefined) arr.push({ ...m, time: start ?? m.time })
    else {
      if (m.high > last.high) last.high = m.high
      if (m.low < last.low) last.low = m.low
      last.close = m.close
      last.volume += m.volume
      last.spread = m.spread
    }
  }
}
