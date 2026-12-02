/** Landing extras: stars, "Try one round" on real slices, hover light and parallax. Loaded for visitors only. */
import { DN, UP, canvas2d, fmtR, tone } from '../shared/page'
import trial from './trial.json'

type Candle = [number, number, number, number]
const slices = trial.slices as { symbol: string; time: number; bars: Candle[] }[]
const CUT = trial.cut
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

let index = 0
/** -1 sell, 0 skip, 1 buy, null before the choice */
let side: number | null = null
let shown = 0
let timer = 0

const bars = () => slices[index].bars
/** 1.5 x ATR(14) at the cut */
const risk = () => (bars().slice(CUT - 14, CUT).reduce((s, b) => s + b[1] - b[2], 0) / 14) * 1.5

function stars() {
  const c = canvas2d($<HTMLCanvasElement>('stars'))
  if (!c) return
  const [g, w, h] = c
  let x = 7
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 150; i++) {
    const y = rnd() * h
    g.globalAlpha = (1 - y / h) * (0.25 + rnd() * 0.6)
    g.fillStyle = '#d9ccff'
    g.beginPath()
    g.arc(rnd() * w, y, 0.5 + rnd() * 0.9, 0, 7)
    g.fill()
  }
}

function draw() {
  const c = canvas2d($<HTMLCanvasElement>('pcv'))
  if (!c) return
  const [g, w, h] = c
  const all = bars()
  const right = w - 52
  const cw = right / all.length
  const seen = all.slice(0, CUT + shown)
  const at = risk()
  const lines = side ? [1000, 1000 - side * at, 1000 + side * at * 2] : []
  const max = Math.max(...seen.map((b) => b[1]), ...lines) + 3
  const min = Math.min(...seen.map((b) => b[2]), ...lines) - 3
  const y = (p: number) => 6 + ((max - p) / (max - min)) * (h - 12)
  const step = [5, 10, 20, 25, 50].find((s) => (max - min) / s < 6) ?? 100
  for (let p = Math.ceil(min / step) * step; p < max; p += step) {
    g.fillStyle = 'rgba(160,135,255,.1)'
    g.fillRect(0, Math.round(y(p)), right, 1)
    if (lines.every((v) => Math.abs(y(v) - y(p)) > 13)) {
      g.fillStyle = '#a99fc8'
      g.fillText(p.toLocaleString('en-US'), right + 10, y(p))
    }
  }
  const cx = CUT * cw
  if (side === null) {
    const q = g.createLinearGradient(cx, 0, right, 0)
    q.addColorStop(0, 'rgba(122,82,251,.34)')
    q.addColorStop(1, 'rgba(122,82,251,.04)')
    g.fillStyle = q
    g.fillRect(cx, 0, right - cx, h)
    g.fillStyle = '#e6deff'
    g.textAlign = 'center'
    g.font = '600 12px Archivo, sans-serif'
    g.fillText('Next candles hidden', cx + (right - cx) / 2, h / 2)
    g.textAlign = 'left'
    g.font = '500 11px Archivo, sans-serif'
  }
  if (side) {
    const zone = (a: number, b: number, color: string) => {
      g.fillStyle = color
      g.fillRect(cx, Math.min(y(a), y(b)), right - cx, Math.abs(y(a) - y(b)))
    }
    zone(lines[0], lines[2], 'rgba(47,212,176,.14)')
    zone(lines[0], lines[1], 'rgba(255,107,94,.14)')
    for (const [p, color, t] of [[lines[1], DN, 'Stop'], [lines[2], UP, 'Target'], [lines[0], '#e6deff', 'Entry']] as [number, string, string][]) {
      g.fillStyle = color
      g.fillRect(cx, Math.round(y(p)), right - cx, 1)
      g.fillText(t, right + 10, y(p))
    }
  }
  seen.forEach(([o, hi, lo, cl], i) => {
    const x = (i + 0.5) * cw
    const bw = Math.max(2, cw * 0.66)
    g.fillStyle = cl >= o ? UP : DN
    g.fillRect(x - 0.5, y(hi), 1, y(lo) - y(hi))
    g.fillRect(x - bw / 2, Math.min(y(o), y(cl)), bw, Math.max(1, Math.abs(y(o) - y(cl))))
  })
}

function ask() {
  clearInterval(timer)
  shown = 0
  side = null
  $('pinfo').textContent = 'Stop 1.5 ATR, target 2R'
  $('pact').innerHTML = '<div class="three"><button type="button" class="s" data-d="-1">Sell</button><button type="button" class="k" data-d="0">Skip</button><button type="button" class="b" data-d="1">Buy</button></div>'
  draw()
}

/** same rule as a duel: when one candle touches both, the stop wins */
export function settle(after: Candle[], d: number, at: number): { n: number; r: number; text: string } {
  if (!d) return { n: after.length, r: 0, text: `Skipped. Price ended ${after[after.length - 1][3] < 1000 ? 'lower' : 'higher'}.` }
  for (let i = 0; i < after.length; i++) {
    const [, hi, lo] = after[i]
    if (d > 0 ? lo <= 1000 - at : hi >= 1000 + at) return { n: i + 1, r: -1, text: 'Stop hit.' }
    if (d > 0 ? hi >= 1000 + 2 * at : lo <= 1000 - 2 * at) return { n: i + 1, r: 2, text: 'Target hit.' }
  }
  return { n: after.length, r: ((after[after.length - 1][3] - 1000) * d) / at, text: 'Closed at the end of the slice.' }
}

function choose(d: number) {
  side = d
  const res = settle(bars().slice(CUT), d, risk())
  const end = () => {
    const s = slices[index]
    $('pinfo').textContent = `${s.symbol} M15, ${new Date(s.time * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`
    $('pact').innerHTML = `<div class="res"><b class="${tone(res.r)}">${fmtR(res.r)}</b><span>${res.text}</span><button type="button" class="lbtn sm" id="pnx">Next slice</button></div>`
    $('pnx').onclick = () => {
      index = (index + 1) % slices.length
      ask()
      $('pact').querySelector('button')!.focus({ preventScroll: true })
    }
  }
  $('pact').innerHTML = '<div class="res"><span>Playing the next candles</span></div>'
  if (calm.matches) {
    shown = res.n
    draw()
    return end()
  }
  timer = window.setInterval(() => {
    shown++
    draw()
    if (shown < res.n) return
    clearInterval(timer)
    end()
  }, 70)
}

export function startLanding() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-since]')) el.textContent = `M1 since ${(trial.since as Record<string, number>)[el.dataset.since!]}`
  $('pact').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-d]')
    if (b) choose(Number(b.dataset.d))
  }
  const land = $('land')
  const scene = land.querySelector<HTMLElement>('.scene')!
  land.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    scene.style.setProperty('--px', (e.clientX / innerWidth - 0.5).toFixed(3))
    scene.style.setProperty('--py', (e.clientY / innerHeight - 0.5).toFixed(3))
    const card = (e.target as HTMLElement).closest<HTMLElement>('.ft')
    if (!card) return
    const r = card.getBoundingClientRect()
    card.style.setProperty('--mx', `${e.clientX - r.left}px`)
    card.style.setProperty('--my', `${e.clientY - r.top}px`)
  })
  ask()
  stars()
  new ResizeObserver(() => {
    draw()
    stars()
  }).observe(land)
  void document.fonts.ready.then(draw)
}
