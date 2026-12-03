const T = /*TRIAL*/ null
const G = /*DUO*/ null
const $ = (i) => document.getElementById(i)
const UP = '#2fd4b0'
const DN = '#ff6b5e'
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const num = (x) => (Math.abs(x) < 0.005 ? '0.00' : (x < 0 ? '−' : '+') + Math.abs(x).toFixed(2))
const tone = (x) => (Math.abs(x) < 0.005 ? '' : x < 0 ? 'down' : 'up')
const put = (el, r) => {
  el.textContent = num(r) + 'R'
  el.className = tone(r)
}

/** same rule as a duel: when one candle touches both, the stop wins */
function settle(A, d, at) {
  if (!d) return { n: 0, r: 0 }
  for (let i = 0; i < A.length; i++) {
    if (d > 0 ? A[i][2] <= 1000 - at : A[i][1] >= 1000 + at) return { n: i + 1, r: -1 }
    if (d > 0 ? A[i][1] >= 1000 + 2 * at : A[i][2] <= 1000 - 2 * at) return { n: i + 1, r: 2 }
  }
  return { n: A.length, r: ((A[A.length - 1][3] - 1000) * d) / at }
}
/** 1.5 x ATR(14) at the cut */
const risk = (B, k) => (B.slice(k - 14, k).reduce((s, b) => s + b[1] - b[2], 0) / 14) * 1.5

/** o: bars, cut, shown, range [min, max], zones [[a, b, color]], lines [[price, color, text]], marks, hide */
function chart(c, o) {
  const r = c.getBoundingClientRect()
  if (!r.width) return
  const d = Math.min(devicePixelRatio || 1, 2)
  c.width = r.width * d
  c.height = r.height * d
  const g = c.getContext('2d')
  g.scale(d, d)
  g.font = '500 11px Archivo, sans-serif'
  g.textBaseline = 'middle'
  const h = r.height
  const right = r.width - (o.gutter || 52)
  const cw = right / o.bars.length
  const [min, max] = o.range
  const y = (p) => 8 + ((max - p) / (max - min)) * (h - 16)
  const cx = o.cut * cw
  const lines = o.lines || []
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
  for (const [a, b, color] of o.zones || []) {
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
  for (const m of o.marks || []) {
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

const K = T.cut
let round = 0
let side = null
let shown = 0
let you = []
let mask = []
let timer = 0
const sum = (a) => a.reduce((x, y) => x + y, 0)
const bars = () => T.slices[round].bars
/** the mask's only rule: the way the last 20 candles went */
const rule = (B) => (B[K - 1][3] >= B[K - 21][3] ? 1 : -1)

function drawPlay() {
  const B = bars()
  const at = risk(B, K)
  const L = side ? [1000, 1000 - side * at, 1000 + side * at * 2] : []
  const seen = B.slice(0, K + shown)
  chart($('pcv'), {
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

function ask(focus) {
  clearInterval(timer)
  side = null
  shown = 0
  $('mk').className = 'mk'
  $('ly').textContent = 'You'
  $('lm').textContent = 'Mask'
  board()
  $('pact').innerHTML =
    '<div class="three"><button type="button" class="s" data-d="-1">Sell</button><button type="button" class="k" data-d="0">Skip</button><button type="button" class="b" data-d="1">Buy</button></div>'
  drawPlay()
  if (focus) $('pact').querySelector('button').focus({ preventScroll: true })
}

function finish(d, m, a, b) {
  you.push(a.r)
  mask.push(b.r)
  board()
  $('mk').className = `mk ${a.r > b.r ? 'lost' : a.r < b.r ? 'won' : ''}`
  const s = T.slices[round]
  const day = new Date(s.time * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  const did = d ? (d > 0 ? 'You bought' : 'You sold') : 'You skipped'
  const what = `${did}, the mask ${m > 0 ? 'bought' : 'sold'}. ${s.symbol} M15, ${day}.`
  if (round < 2) {
    $('pact').innerHTML = `<div class="res"><b class="${tone(a.r)}">${num(a.r)}R</b><span>${what}</span><button type="button" class="lbtn sm" id="nx">Next round</button></div>`
    $('nx').onclick = () => {
      round++
      ask(true)
    }
    return
  }
  const w = sum(you) - sum(mask)
  const head = w > 0.005 ? 'You win' : w < -0.005 ? 'Mask wins' : 'Draw'
  $('pact').innerHTML = `<div class="res end"><b>${head}</b><span>${what}</span><div class="two3"><button type="button" class="lbtn gh sm" id="ag">Play again</button><a class="lbtn sm" href="#join">Duel a friend</a></div></div>`
  $('ag').onclick = () => {
    round = 0
    you = []
    mask = []
    ask(true)
  }
}

function choose(d) {
  side = d
  const B = bars()
  const A = B.slice(K)
  const at = risk(B, K)
  const m = rule(B)
  const a = settle(A, d, at)
  const b = settle(A, m, at)
  const n = Math.max(a.n, b.n)
  $('ly').textContent = d ? (d > 0 ? 'You bought' : 'You sold') : 'You skipped'
  $('lm').textContent = m > 0 ? 'Mask bought' : 'Mask sold'
  $('pact').innerHTML = `<div class="res"><span>The mask ${m > 0 ? 'bought' : 'sold'}. Playing the next candles.</span></div>`
  drawPlay()
  if (calm.matches) {
    shown = n
    drawPlay()
    return finish(d, m, a, b)
  }
  timer = setInterval(() => {
    shown++
    drawPlay()
    if (shown < n) return
    clearInterval(timer)
    finish(d, m, a, b)
  }, 90)
}
$('pact').onclick = (e) => {
  const b = e.target.closest('[data-d]')
  if (b) choose(Number(b.dataset.d))
}

// ---------- one chart, two orders: the page scroll runs the candles ----------

const gat = risk(G.bars, G.cut)
const GA = G.bars.slice(G.cut)
const red = settle(GA, -1, gat)
const blue = settle(GA, 1, gat)
const steps = [...document.querySelectorAll('.st li')]
const range = [Math.min(...G.bars.map((b) => b[2]), 1000 - 2 * gat) - 2, Math.max(...G.bars.map((b) => b[1]), 1000 + 2 * gat) + 2]
const RED = '#ff8a80'
const BLUE = '#8fb0ff'

function drawDuo() {
  // the reader's line: middle of the screen, lower on phones, where the chart covers the top
  const at = innerHeight * (innerWidth <= 900 ? 0.66 : 0.5)
  const tops = steps.map((s) => s.getBoundingClientRect())
  const k = Math.max(0, tops.findLastIndex((r) => r.top <= at))
  const p = Math.max(0, Math.min(1, (at - tops[2].top) / (tops[2].height * 0.9)))
  const n = k < 2 ? 0 : k > 2 ? GA.length : Math.round(p * GA.length)
  steps.forEach((s, i) => {
    s.classList.toggle('on', i === k)
    s.classList.toggle('past', i < k)
  })
  const run = (d, s) => (n >= s.n ? s.r : n ? ((GA[n - 1][3] - 1000) * d) / gat : 0)
  put($('ra'), run(-1, red))
  put($('rb'), run(1, blue))
  $('dw').textContent = k === 3 ? G.label : k === 2 ? `Hour ${n} of ${GA.length}` : 'Market hidden'
  chart($('dcv'), {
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

let queued = 0
addEventListener(
  'scroll',
  () => {
    if (queued) return
    queued = requestAnimationFrame(() => {
      queued = 0
      drawDuo()
    })
  },
  { passive: true },
)
addEventListener('resize', () => {
  drawPlay()
  drawDuo()
})
for (const e of document.querySelectorAll('[data-since]')) e.textContent = `M1 since ${T.since[e.dataset.since]}`
document.addEventListener('submit', (e) => e.preventDefault())
ask()
drawDuo()
document.fonts.ready.then(() => {
  drawPlay()
  drawDuo()
})
