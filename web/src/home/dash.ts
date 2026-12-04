/** Dashboard: R candles, start a duel, continue, sessions, leaderboard, recent duels, practice days. */
import { duelApi, insightsApi, rHistoryApi, statsApi, type DuelListItem, type RHistory, type Stats, type User, type Period } from '../api'
import { buildInsights, type InsightTrade } from '../engine/insights'
import { groupPath, pickGroup } from '../engine/rpath'
import { savedSymbol, setCurrent } from '../current'
import { SYMBOL_LIST } from '../instruments'
import { DN, ICON, UP, activeRow, bindCreate, bindJoin, bindRows, canvas2d, createCard, day, esc, fmtR, groupBars, historyTable, icon, joinHtml, plural, tone } from '../shared/page'

const REASON: Record<string, string> = { tp: 'target hit', sl: 'stop hit', time: 'closed after 24 h', stopout: 'stopped out' }
const GHOST =
  '<svg class="ghost" viewBox="0 0 320 90" aria-hidden="true"><g stroke="#4b3f7d" fill="none" stroke-width="1.5" stroke-dasharray="3 3"><path d="M30 60v22M30 40v8M18 48h24v12H18zM95 30v10M95 62v12M83 40h24v22H83zM160 34v8M160 54v16M148 42h24v12h-24zM225 14v10M225 46v12M213 24h24v22h-24zM290 4v8M290 30v12M278 12h24v18h-24z"/></g></svg>'

const layout = () => `
  <div class="top"><div><h1 id="hh">Home</h1><p id="hs">Your duels, trades and practice.</p></div>${joinHtml()}</div>
  <div class="g">
    <section class="card panel c8" id="rcard" aria-label="Total R">
      <div class="rh"><div class="big"><span>Total R, followed hour by hour through every trade</span><b id="rtot">–</b></div><div><span>Duels finished</span><b id="rdu">–</b></div><div><span>Winning rounds</span><b id="rwr">–</b></div><div><span id="rrl">Rank, 7 days</span><b id="rrk">–</b></div></div>
      <div class="rc"><canvas id="rcv" tabindex="0" role="img" aria-label="Total R as candles, built from the open result of every trade. Use the left and right arrows to read each round."></canvas><div class="tip" id="tip" role="status" hidden></div><div class="empty" id="rem" hidden></div></div>
    </section>
    ${createCard(false)}
    <section class="card panel c4 cont"><h2>${icon(ICON.resume)}Continue</h2><div id="cont"></div></section>
    <section class="card panel c4"><h2>${icon(ICON.target)}Where you win and lose <small>Average R per trade</small></h2><div id="sesb"></div></section>
    <section class="card panel c4"><h2>${icon(ICON.cup)}Leaderboard <span class="lbp" role="group" aria-label="Leaderboard period">${PERIODS.map(([v, t, l]) => `<button type="button" data-lbp="${v}" aria-label="${l}">${t}</button>`).join('')}</span></h2><div id="lb"></div></section>
    <section class="card panel c8 flat"><h2>${icon(ICON.duel)}Recent duels <a class="lnk" href="/duel.html#history">All duels</a></h2><div id="rec"></div></section>
    <section class="card panel c4"><h2>${icon(ICON.cal)}Practice <small>Last 12 weeks</small></h2><div id="heat"></div></section>
  </div>`

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

// ---------- R candles ----------

interface TradeSeg {
  duel: RHistory['duels'][number]
  round: RHistory['duels'][number]['rounds'][number]
  base: number
  x0: number
  x1: number
}
let hist: RHistory | null = null
let trades: TradeSeg[] = []
let sel = -1

function setHistory(h: RHistory | null) {
  hist = h
  trades = []
  sel = -1
  let total = h?.base ?? 0
  for (const duel of h?.duels ?? [])
    for (const round of duel.rounds) {
      if (round.path.length) trades.push({ duel, round, base: total, x0: 0, x1: 0 })
      total += round.r
    }
}

function drawR() {
  const c = hist && trades.length ? canvas2d(el<HTMLCanvasElement>('rcv')) : null
  if (!c || !hist) return
  const [g, w, H] = c
  const axis = 58
  const X = w - axis
  const k = pickGroup(trades.map((t) => t.round.path.length), X)
  const groups = trades.map((t) => groupPath(t.round.path, k, t.base))
  const n = groups.reduce((s, x) => s + x.length, 0)
  // a new account with a few trades gets normal candles on the left, not giant ones
  const cw = Math.min(14, X / (n + 2))
  let i = 0
  trades.forEach((t, j) => {
    t.x0 = i * cw
    i += groups[j].length
    t.x1 = i * cw
  })
  const all = groups.flat()
  const total = hist.total
  const max = Math.max(total, ...all.map((b) => b[1])) + 0.5
  const min = Math.min(total, ...all.map((b) => b[2])) - 0.5
  const y = (v: number) => 8 + ((max - v) / (max - min)) * (H - 34)
  const step = [0.5, 1, 2, 4, 5, 10, 20, 50].find((s) => (max - min) / s < 6) ?? 100
  if (sel >= 0) {
    g.fillStyle = '#2a1f4e'
    g.fillRect(trades[sel].x0, 0, trades[sel].x1 - trades[sel].x0, H - 24)
  }
  for (let v = Math.ceil(min / step) * step; v < max; v += step) {
    g.fillStyle = v ? '#211a36' : '#6a6284'
    g.fillRect(0, Math.round(y(v)), X, 1)
    if (Math.abs(y(v) - y(total)) > 15) {
      g.fillStyle = '#a39bb8'
      g.fillText(`${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}R`, X + 9, y(v))
    }
  }
  let lastX = -99
  trades.forEach((t, j) => {
    if (j && trades[j - 1].duel === t.duel) return
    if (j) {
      g.fillStyle = '#211a36'
      g.fillRect(Math.round(t.x0), 0, 1, H - 24)
    }
    if (t.x0 - lastX < 56 || t.x0 > X - 30) return
    lastX = t.x0
    g.fillStyle = '#a39bb8'
    g.fillText(day(t.duel.finishedAt), t.x0 + (j ? 3 : 0), H - 10)
  })
  all.forEach(([o, h, l, cl], j) => {
    const x = (j + 0.5) * cw
    const bw = Math.max(1, cw * 0.68)
    g.fillStyle = cl >= o ? UP : DN
    g.fillRect(Math.round(x) - 0.5, y(h), 1, y(l) - y(h))
    g.fillRect(x - bw / 2, Math.min(y(o), y(cl)), bw, Math.max(1, Math.abs(y(o) - y(cl))))
  })
  const color = total < 0 ? DN : UP
  const yt = Math.round(y(total)) + 0.5
  g.strokeStyle = color
  g.setLineDash([2, 3])
  g.beginPath()
  g.moveTo(0, yt)
  g.lineTo(X, yt)
  g.stroke()
  g.setLineDash([])
  g.fillStyle = color
  g.beginPath()
  g.roundRect(X + 2, yt - 9, axis - 4, 18, 4)
  g.fill()
  g.fillStyle = '#0b0b0f'
  g.font = '600 11px Archivo, sans-serif'
  g.fillText(fmtR(total), X + 8, yt + 0.5)
}

function pick(i: number) {
  sel = i
  drawR()
  const tip = el('tip')
  tip.hidden = i < 0
  if (i < 0) return
  const t = trades[i]
  const r = t.round
  tip.innerHTML = `${t.duel.opponent ? `Duel with ${esc(t.duel.opponent)}` : 'Solo duel'}, ${day(t.duel.finishedAt)}<br>Round ${r.round}, ${esc(r.symbol)}, ${REASON[r.reason] ?? esc(r.reason)}<br><b class="${tone(r.r)}">${fmtR(r.r)}</b> Total ${fmtR(t.base + r.r)}`
  const w = el('rcv').clientWidth
  const left = t.x1 + 8 + tip.offsetWidth > w ? t.x0 - tip.offsetWidth - 8 : t.x1 + 8
  tip.style.left = `${Math.max(0, left)}px`
}

function bindR() {
  const c = el<HTMLCanvasElement>('rcv')
  const at = (e: PointerEvent) => pick(trades.findIndex((t) => e.offsetX >= t.x0 && e.offsetX < t.x1))
  c.addEventListener('pointermove', at)
  c.addEventListener('pointerdown', at)
  c.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && pick(-1))
  c.addEventListener('blur', () => pick(-1))
  c.addEventListener('keydown', (e) => {
    const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!k || !trades.length) return
    e.preventDefault()
    pick(sel < 0 ? (k > 0 ? 0 : trades.length - 1) : Math.max(0, Math.min(trades.length - 1, sel + k)))
  })
  new ResizeObserver(() => {
    if (sel >= 0) pick(-1)
    else drawR()
  }).observe(c)
  void document.fonts.ready.then(drawR)
}

function renderR(h: RHistory) {
  setHistory(h)
  const empty = !trades.length
  el('rtot').textContent = fmtR(h.total)
  el('rtot').className = tone(h.total)
  el('rdu').textContent = String(h.count)
  el('rcv').style.visibility = empty ? 'hidden' : ''
  el('rem').hidden = !empty
  el('rem').innerHTML = `${GHOST}<b>${h.count ? 'No filled trades yet.' : 'Your first duel draws the first candle.'}</b><span>Five rounds take about 15 minutes.</span>`
  drawR()
}

// ---------- the other cards ----------

/** a replay saved on this device */
function localReplay() {
  let best: { symbol: string; trades: number; open: number; name: string } | null = null
  const current = savedSymbol()
  for (const symbol of SYMBOL_LIST) {
    try {
      const s = JSON.parse(localStorage.getItem(symbol === 'XAUUSD' ? 'rc.v1.replay' : `rc.v1.replay.${symbol}`) ?? 'null')
      if (!s?.account) continue
      const x = { symbol, trades: s.account.history?.length ?? 0, open: s.account.positions?.length ?? 0, name: s.name ?? '' }
      if (!best || symbol === current) best = x
    } catch {
      /* unreadable session */
    }
  }
  return best
}

function renderContinue(list: DuelListItem[], me: string) {
  const open = list.filter((d) => d.status !== 'done')
  const rows = [...open.filter((d) => d.nextRound).slice(0, 2), ...open.filter((d) => !d.nextRound).slice(0, 1)].map((d) => activeRow(d, me))
  let rep: ReturnType<typeof localReplay> = null
  try {
    rep = localReplay()
  } catch {
    /* storage is blocked */
  }
  if (rep)
    rows.splice(1, 0, `<div class="go"><span class="rep" aria-hidden="true">${icon(ICON.chart)}</span><div><b>${rep.symbol} replay</b><small>${rep.open ? plural(rep.open, 'open position') : plural(rep.trades, 'closed trade')}</small></div><button type="button" class="btn" data-replay="${rep.symbol}">Resume</button></div>`)
  el('cont').innerHTML = rows.length ? rows.join('') : '<p class="mut">No unfinished sessions. Start a solo duel to get your first score.</p>'
  const n = open.filter((d) => d.nextRound).length
  const wait = [n ? `${plural(n, 'duel')} ${n === 1 ? 'has' : 'have'} a round waiting for you` : '', rep ? `a ${rep.symbol} replay is open` : ''].filter(Boolean).join(', and ')
  const fresh = !list.length && !rep
  el('hh').textContent = fresh ? 'Welcome. Start with one slice.' : wait ? 'Pick up where you left off' : 'Ready for the next duel'
  el('hs').textContent = fresh ? 'A solo duel needs no opponent and no setup.' : wait ? `${wait[0].toUpperCase()}${wait.slice(1)}.` : 'No unfinished rounds.'
}

function renderSessions(t: InsightTrade[]) {
  const ins = buildInsights(t)
  el('rwr').textContent = ins.overall.winRate === null ? '–' : `${Math.round(ins.overall.winRate * 100)}%`
  const worst = ins.bySession.filter((g) => g.filled >= 3 && g.avgR! < 0).sort((a, b) => a.avgR! - b.avgR!)[0]
  el('sesb').innerHTML = ins.overall.filled
    ? groupBars(ins.bySession) + (worst ? `<p class="tipx"><b>${worst.label} costs you the most.</b> ${worst.filled} trades, ${fmtR(worst.avgR)} on average.</p>` : '')
    : '<p class="mut">Filled trades from finished duels show up here by trading session.</p>'
}

/** leaderboard periods: value, tab text, long name */
const PERIODS: [Period, string, string][] = [
  ['7d', '7D', 'last 7 days'],
  ['30d', '1M', 'last month'],
  ['90d', '3M', 'last 3 months'],
]
const PERIOD_KEY = 'rc.lbPeriod'
const savedPeriod = (): Period => {
  const v = localStorage.getItem(PERIOD_KEY)
  return PERIODS.some(([p]) => p === v) ? (v as Period) : '7d'
}

function renderBoard(s: Stats, me: string) {
  const per = PERIODS.find(([p]) => p === s.period) ?? PERIODS[0]
  for (const b of document.querySelectorAll<HTMLElement>('[data-lbp]')) b.setAttribute('aria-pressed', String(b.dataset.lbp === per[0]))
  el('rrl').textContent = `Rank, ${per[2].replace('last ', '')}`
  el('rrk').textContent = s.me.rank ? `#${s.me.rank}` : '–'
  const row = (rank: number, name: string, r: number, mine: boolean) => `<tr class="${mine ? 'me' : ''}"><td>${rank}</td><td>${esc(name)}</td><td class="num">${fmtR(r)}</td></tr>`
  const top = s.board.slice(0, 5)
  const self = s.me.rank && s.me.rank > 5 && s.me.weekR !== null ? row(s.me.rank, me, s.me.weekR, true) : ''
  el('lb').innerHTML = top.length
    ? `<table class="lb"><tbody>${top.map((x) => row(x.rank, x.nickname, x.totalR, x.me)).join('')}${self}</tbody></table>`
    : `<p class="mut">No finished duels against an opponent in the ${per[2]}. The next one takes first place.</p>`
}

/** 12 weeks of weekdays, oldest first, columns are weeks */
function renderPractice(times: number[]) {
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
  const count = new Map<string, number>()
  for (const t of times) {
    const k = key(new Date(t * 1000))
    count.set(k, (count.get(k) ?? 0) + 1)
  }
  const today = new Date()
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7) - 77)
  let days = 0
  const cells: string[] = []
  for (let w = 0; w < 12; w++)
    for (let d = 0; d < 5; d++) {
      const at = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + w * 7 + d)
      const n = count.get(key(at)) ?? 0
      if (n) days++
      cells.push(`<i class="${at > today ? 'f' : !n ? '' : n < 4 ? 'a' : n < 8 ? 'b' : 'c'}" title="${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}: ${plural(n, 'round')}"></i>`)
    }
  el('heat').innerHTML = `<div class="hm" role="img" aria-label="${plural(days, 'practice day')} in the last 12 weeks, weekdays only">${cells.join('')}</div><div class="hmk">Fewer <i></i><i class="a"></i><i class="b"></i><i class="c"></i> more rounds<b>${plural(days, 'day')}</b></div>`
}

/** each card loads on its own: one failing request only breaks its own card */
function load<T>(get: () => Promise<T>, show: (v: T) => void, cards: [string, string][]) {
  const run = () =>
    get().then(show, () => {
      for (const [id, what] of cards) {
        const box = el(id)
        box.hidden = false
        box.innerHTML = `<p class="mut">Could not load ${what}.</p><button type="button" class="btn">Retry</button>`
        box.querySelector('button')!.onclick = () => {
          for (const [x] of cards) el(x).innerHTML = '<p class="mut">Loading.</p>'
          void run()
        }
      }
    })
  return run()
}

let bound = false
export function renderDash(root: HTMLElement, user: User) {
  root.innerHTML = layout()
  bindJoin(root)
  bindCreate(root)
  if (!bound) {
    bindRows(root)
    root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-replay]')
      if (!b) return
      setCurrent(b.dataset.replay!)
      sessionStorage.setItem('rc.resumeReplay', '1')
      location.href = '/chart.html'
    })
  }
  bound = true
  setHistory(null)
  bindR()
  void load(() => rHistoryApi.get(), renderR, [['rem', 'your R history']])
  void load(
    () => duelApi.list().then((r) => r.items),
    (list) => {
      renderContinue(list, user.nickname)
      const done = list.filter((d) => d.status === 'done').slice(0, 4)
      el('rec').innerHTML = done.length ? historyTable(done, user.nickname) : '<p class="mut" style="padding-bottom:12px">Finished duels are listed here with every round.</p>'
    },
    [
      ['cont', 'your duels'],
      ['rec', 'your duels'],
    ],
  )
  void load(() => insightsApi.duels().then((r) => r.trades), renderSessions, [['sesb', 'your trades']])
  void load(
    () => statsApi.get(savedPeriod()),
    (s) => {
      renderBoard(s, user.nickname)
      renderPractice(s.practice)
    },
    [
      ['lb', 'the leaderboard'],
      ['heat', 'your practice days'],
    ],
  )
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-lbp]'))
    b.onclick = () => {
      const period = b.dataset.lbp as Period
      localStorage.setItem(PERIOD_KEY, period)
      el('lb').innerHTML = '<p class="mut">Loading.</p>'
      void load(() => statsApi.get(period), (s) => renderBoard(s, user.nickname), [['lb', 'the leaderboard']])
    }
}
