/** Landing for visitors: three rounds against the mask, and a sample duel the page scroll plays out. */
import { maskSide, pickRounds, risk, runningR, settle, type Candle } from '../engine/trial'
import { DN, UP, canvas2d, fmtR, num, tone } from '../shared/page'
import trial from './trial.json'

type Slice = { symbol: string; time: number; bars: Candle[] }
const pool = trial.slices as Slice[]
const K = trial.cut
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const put = (el: HTMLElement, r: number) => {
  el.textContent = fmtR(r)
  el.className = tone(r)
}

type Line = [price: number, color: string, label: string]
type Chart = {
  bars: Candle[]
  cut: number
  shown: number
  range: [number, number]
  hide?: boolean
  gutter?: number
  zones?: [number, number, string][]
  lines?: Line[]
  marks?: { n: number; p: number; c: string }[]
}

/** candles up to cut + shown, the rest of the box empty or marked hidden */
function chart(c: HTMLCanvasElement, o: Chart) {
  const box = canvas2d(c)
  if (!box) return
  const [g, w, h] = box
  const right = w - (o.gutter ?? 52)
  const cw = right / o.bars.length
  const [min, max] = o.range
  const y = (p: number) => 8 + ((max - p) / (max - min)) * (h - 16)
  const cx = o.cut * cw
  const lines = o.lines ?? []
  const step = [5, 10, 20, 25, 50].find((s) => (max - min) / s < 6) ?? 100
  for (let p = Math.ceil(min / step) * step; p < max; p += step) {
    g.fillStyle = 'rgba(160,135,255,.1)'
    g.fillRect(0, Math.round(y(p)), right, 1)
    if (lines.every(([v]) => Math.abs(y(v) - y(p)) > 13)) {
      g.fillStyle = '#a99fc8'
      g.fillText(p.toLocaleString('en-US'), right + 8, y(p))
    }
  }
  if (o.hide) {
    g.fillStyle = 'rgba(122,82,251,.16)'
    g.fillRect(cx, 0, right - cx, h)
    g.fillStyle = '#e6deff'
    g.textAlign = 'center'
    g.font = '600 12px Archivo, sans-serif'
    const full = 'Next candles hidden'
    g.fillText(g.measureText(full).width + 24 < right - cx ? full : 'Hidden', cx + (right - cx) / 2, h / 2)
    g.textAlign = 'left'
    g.font = '500 11px Archivo, sans-serif'
  }
  for (const [a, b, color] of o.zones ?? []) {
    g.fillStyle = color
    g.fillRect(cx, Math.min(y(a), y(b)), right - cx, Math.abs(y(a) - y(b)))
  }
  for (const [p, color, t] of lines) {
    g.fillStyle = color
    g.fillRect(cx, Math.round(y(p)), right - cx, 1)
    g.fillText(t, right + 8, y(p))
  }
  o.bars.slice(0, o.cut + o.shown).forEach(([op, hi, lo, cl], i) => {
    const x = (i + 0.5) * cw
    const bw = Math.max(2, cw * 0.66)
    g.fillStyle = cl >= op ? UP : DN
    g.fillRect(x - 0.5, y(hi), 1, y(lo) - y(hi))
    g.fillRect(x - bw / 2, Math.min(y(op), y(cl)), bw, Math.max(1, Math.abs(y(op) - y(cl))))
  })
  for (const m of o.marks ?? []) {
    if (o.shown < m.n) continue
    g.fillStyle = m.c
    g.strokeStyle = '#fff'
    g.lineWidth = 1.5
    g.beginPath()
    g.arc((o.cut + m.n - 0.5) * cw, y(m.p), 5, 0, 7)
    g.fill()
    g.stroke()
  }
}

// ---------- three rounds against the mask ----------

let rounds: Slice[] = []
let round = 0
/** -1 sell, 0 skip, 1 buy, null before the choice */
let side: number | null = null
let shown = 0
let you: number[] = []
let mask: number[] = []
let timer = 0
const sum = (a: number[]) => a.reduce((x, v) => x + v, 0)
/** slices already played on this visit: Play again deals new ones until the pool runs out */
const seen = new Set<Slice>()
function deal() {
  let left = pool.filter((s) => !seen.has(s))
  if (new Set(left.map((s) => s.symbol)).size < 3) {
    seen.clear()
    left = pool
  }
  rounds = pickRounds(left.map((s) => s.symbol), Math.random).map((i) => left[i])
  for (const s of rounds) seen.add(s)
}

function drawPlay() {
  const B = rounds[round].bars
  const at = risk(B, K)
  const L = side ? [1000, 1000 - side * at, 1000 + side * at * 2] : []
  const seen = B.slice(0, K + shown)
  chart($<HTMLCanvasElement>('pcv'), {
    bars: B,
    cut: K,
    shown,
    hide: side === null,
    range: [Math.min(...seen.map((b) => b[2]), ...L) - 3, Math.max(...seen.map((b) => b[1]), ...L) + 3],
    zones: side ? [[L[0], L[2], 'rgba(47,212,176,.14)'], [L[0], L[1], 'rgba(255,107,94,.14)']] : [],
    lines: side ? [[L[1], DN, 'Stop'], [L[2], UP, 'Target'], [L[0], '#e6deff', 'Entry']] : [],
  })
}

function board() {
  put($('sy'), sum(you))
  put($('sm'), sum(mask))
  $('py').textContent = you.map(num).join('  ')
  $('pm').textContent = mask.map(num).join('  ')
  $('rn').textContent = `Round ${round + 1} of 3`
}

function ask(focus = false) {
  clearInterval(timer)
  side = null
  shown = 0
  $('mk').className = 'mk'
  $('ly').textContent = 'You'
  $('lm').textContent = 'Opponent'
  board()
  $('pact').innerHTML = '<div class="three"><button type="button" class="s" data-d="-1">Sell</button><button type="button" class="k" data-d="0">Skip</button><button type="button" class="b" data-d="1">Buy</button></div>'
  drawPlay()
  if (focus) $('pact').querySelector('button')!.focus({ preventScroll: true })
}

function finish(d: number, m: number, a: number, b: number) {
  you.push(a)
  mask.push(b)
  board()
  $('mk').className = `mk ${a > b ? 'lost' : a < b ? 'won' : ''}`
  const s = rounds[round]
  const day = new Date(s.time * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  const did = d ? (d > 0 ? 'You bought' : 'You sold') : 'You skipped'
  const what = `${did}, the opponent ${m > 0 ? 'bought' : 'sold'}. ${s.symbol} M15, ${day}.`
  if (round < 2) {
    $('pact').innerHTML = `<div class="res"><b class="${tone(a)}">${fmtR(a)}</b><span>${what}</span><button type="button" class="lbtn sm" id="nx">Next round</button></div>`
    $('nx').onclick = () => {
      round++
      ask(true)
    }
    return
  }
  const w = sum(you) - sum(mask)
  const head = w > 0.005 ? 'You win' : w < -0.005 ? 'Opponent wins' : 'Draw'
  $('pact').innerHTML = `<div class="res end"><b>${head}</b><span>${what}</span><div class="two3"><button type="button" class="lbtn gh sm" id="ag">Play again</button><a class="lbtn sm" href="#join" data-pane="register">Duel a friend</a></div></div>`
  $('ag').onclick = () => {
    round = 0
    you = []
    mask = []
    deal()
    ask(true)
  }
}

function choose(d: number) {
  side = d
  const B = rounds[round].bars
  const A = B.slice(K)
  const at = risk(B, K)
  const m = maskSide(B, K)
  const a = settle(A, d, at)
  const b = settle(A, m, at)
  const n = Math.max(a.n, b.n)
  $('ly').textContent = d ? (d > 0 ? 'You bought' : 'You sold') : 'You skipped'
  $('lm').textContent = m > 0 ? 'Opponent bought' : 'Opponent sold'
  $('pact').innerHTML = `<div class="res"><span>The opponent ${m > 0 ? 'bought' : 'sold'}. Playing the next candles.</span></div>`
  if (calm.matches || !n) {
    shown = n
    drawPlay()
    return finish(d, m, a.r, b.r)
  }
  drawPlay()
  timer = window.setInterval(() => {
    shown++
    drawPlay()
    if (shown < n) return
    clearInterval(timer)
    finish(d, m, a.r, b.r)
  }, 90)
}

// ---------- one chart, two orders: the page scroll runs the candles ----------

const G = trial.duo as { cut: number; label: string; bars: Candle[] }
const gat = risk(G.bars, G.cut)
const GA = G.bars.slice(G.cut)
const red = settle(GA, -1, gat)
const blue = settle(GA, 1, gat)
const range: [number, number] = [Math.min(...G.bars.map((b) => b[2]), 1000 - 2 * gat) - 2, Math.max(...G.bars.map((b) => b[1]), 1000 + 2 * gat) + 2]
const RED = '#ff8a80'
const BLUE = '#8fb0ff'
let steps: HTMLElement[] = []

function drawDuo() {
  // the reader's line: middle of the screen, lower on phones, where the sticky chart covers the top
  const at = innerHeight * (innerWidth <= 900 ? 0.66 : 0.5)
  const boxes = steps.map((s) => s.getBoundingClientRect())
  let k = 0
  boxes.forEach((r, i) => {
    if (r.top <= at) k = i
  })
  const p = Math.max(0, Math.min(1, (at - boxes[2].top) / (boxes[2].height * 0.9)))
  const n = k < 2 ? 0 : k > 2 ? GA.length : Math.round(p * GA.length)
  steps.forEach((s, i) => {
    s.classList.toggle('on', i === k)
    s.classList.toggle('past', i < k)
  })
  put($('ra'), runningR(GA, -1, gat, red, n))
  put($('rb'), runningR(GA, 1, gat, blue, n))
  $('dw').textContent = k === 3 ? G.label : k === 2 ? `Hour ${n} of ${GA.length}` : 'Market hidden'
  chart($<HTMLCanvasElement>('dcv'), {
    bars: G.bars,
    cut: G.cut,
    shown: n,
    hide: k < 1,
    range,
    gutter: 66,
    lines: k ? [[1000, '#e6deff', 'Entry'], [1000 + gat, RED, 'Red stop'], [1000 - gat, BLUE, 'Blue stop'], [1000 + 2 * gat, BLUE, 'Blue +2R'], [1000 - 2 * gat, RED, 'Red +2R']] : [],
    marks: [{ n: red.n, p: 1000 + gat, c: '#d8303a' }, { n: blue.n, p: 1000 + 2 * gat, c: '#3b62f0' }],
  })
}

export function startLanding() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-since]')) el.textContent = `M1 since ${(trial.since as Record<string, number>)[el.dataset.since!]}`
  $('pact').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-d]')
    if (b) choose(Number(b.dataset.d))
  }
  const land = $('land')
  // hover light on the feature cards
  land.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    const card = (e.target as HTMLElement).closest<HTMLElement>('.ft')
    if (!card) return
    const r = card.getBoundingClientRect()
    card.style.setProperty('--mx', `${e.clientX - r.left}px`)
    card.style.setProperty('--my', `${e.clientY - r.top}px`)
  })
  steps = [...land.querySelectorAll<HTMLElement>('.st li')]
  let queued = 0
  addEventListener(
    'scroll',
    () => {
      if (queued || document.body.dataset.view !== 'login') return
      queued = requestAnimationFrame(() => {
        queued = 0
        drawDuo()
      })
    },
    { passive: true },
  )
  deal()
  ask()
  drawDuo()
  new ResizeObserver(() => {
    drawPlay()
    drawDuo()
  }).observe(land)
  void document.fonts.ready.then(() => {
    drawPlay()
    drawDuo()
  })
}
