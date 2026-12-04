/**
 * Trade review of a finished duel round: the real candles around the cut with both trades drawn in,
 * a side by side table, and a few plain notes on what price did around your own trade.
 */
import { CandlestickSeries, LineSeries, LineStyle, createChart, createSeriesMarkers, type IChartApi, type SeriesMarker, type Time, type UTCTimestamp } from 'lightweight-charts'
import { duelApi, type DuelReview, type ReviewTF } from '../api'
import { WHATIF_STOPS, WHATIF_TARGETS, type Lesson } from '../engine/lesson'
import { DN, UP, esc, fmtR, tone } from '../shared/page'
import { formatWall } from '../time'

type Trade = DuelReview['trades'][number]

const TFS: ReviewTF[] = ['M1', 'M5', 'M15', 'H1']
const TF_SEC: Record<ReviewTF, number> = { M1: 60, M5: 300, M15: 900, H1: 3600 }
const REASON: Record<string, string> = { tp: 'Target', sl: 'Stop', time: '24 h over', skip: 'Skipped', timeout: 'Out of time', stopout: 'Stopped out', unfilled: 'Not filled' }
const YOU = '#ff6b5e'
const OPP = '#6f95ff'

const local = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' })
const clock = (t: number) => formatWall(t).slice(-5)

/** how far price went your way after the trade closed, in R, and whether it still reached the target */
function afterExit(d: DuelReview, t: Trade) {
  const risk = t.entry === null || t.sl === null ? 0 : Math.abs(t.entry - t.sl)
  const after = d.bars.filter((b) => t.exitTime !== null && b.time > t.exitTime)
  if (!risk || !after.length) return null
  const dir = t.side === 'buy' ? 1 : -1
  const far = Math.max(...after.map((b) => (dir > 0 ? b.high - t.entry! : t.entry! - b.low)))
  return { best: far / risk, target: t.tp !== null && far >= (t.tp - t.entry!) * dir }
}

function notes(d: DuelReview, t: Trade) {
  const out: string[] = []
  const px = (v: number) => v.toFixed(d.digits)
  if (t.side === 'skip') {
    const o = d.trades.find((x) => !x.me)
    out.push(t.reason === 'timeout' ? 'No order arrived in time, so the round counted as a skip.' : 'You skipped.')
    if (o && o.side !== 'skip') out.push(`${esc(o.nickname)}'s trade made ${fmtR(o.r)}.`)
    return out
  }
  if (t.reason === 'unfilled' && t.price !== null) {
    const after = d.bars.filter((b) => b.time > d.cutTime && b.time <= d.runEnd)
    // a buy limit and a sell stop wait below the price, the other two above it
    const below = (t.side === 'buy') === (t.type === 'limit')
    const near = below ? Math.min(...after.map((b) => b.low)) : Math.max(...after.map((b) => b.high))
    if (Number.isFinite(near)) out.push(`Price never reached the order at ${px(t.price)}. The closest it got was ${px(near)}.`)
    return out
  }
  if (t.entry === null || t.sl === null) return out
  const x = afterExit(d, t)
  const risk = Math.abs(t.entry - t.sl)
  if (t.reason === 'sl' && t.best >= 0.8) out.push(`You were up ${fmtR(t.best)} before the stop. A break-even stop would have saved about 1R.`)
  if (t.reason === 'sl' && x?.target) {
    // with the replays at hand, only call the stop too close when a wider one really would have won
    if (!t.lesson || widerWin(t, t.lesson)) out.push('After the stop, price still reached your target. The direction was right, the stop was too close.')
    else out.push('Price reached your target later, but only after going past even a stop twice as wide.')
  }
  if (t.reason === 'tp' && x && x.best > Math.abs((t.tp ?? 0) - t.entry) / risk + 1) out.push(`After your target, price went on to ${fmtR(x.best)} from your entry.`)
  if (t.reason === 'time') out.push('Neither stop nor target was reached in 24 hours, so it closed at the last price.')
  return out
}

const span = (s: number) => {
  const m = Math.max(1, Math.round(s / 60))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}
const tgt = (t: number | null) => (t === null ? 'No target' : `${t}R`)

/** the what-if column of your own target (2R when it is not in the grid) */
function myCol(t: Trade) {
  if (t.tp === null || t.entry === null || t.sl === null) return WHATIF_TARGETS.indexOf(null)
  const at = t.price ?? t.entry
  const c = WHATIF_TARGETS.findIndex((x) => x !== null && Math.abs(Math.abs(t.tp! - at) / Math.abs(at - t.sl!) - x) < 0.05)
  return c >= 0 ? c : 1
}

/** the narrowest wider stop that would have won with your target */
function widerWin(t: Trade, L: Lesson): [number, number] | null {
  for (const k of [1.5, 2]) {
    const v = L.whatIf[WHATIF_STOPS.indexOf(k)][myCol(t)]
    if (v !== null && v > 0) return [k, v]
  }
  return null
}

/** the one line worth remembering, only when the numbers clearly say it */
function takeaway(t: Trade, L: Lesson) {
  const row = WHATIF_STOPS.indexOf(1)
  if (t.r < 0) {
    const w = widerWin(t, L)
    if (w) return `A stop ${w[0]}× as wide, same target, would have made <b>${fmtR(w[1])}</b>. The direction was right, the stop was too tight.`
    let win: [number, number, number] | null = null
    L.whatIf.forEach((row, i) => row.forEach((v, j) => {
      if (v !== null && v > 0 && (!win || v > win[2])) win = [i, j, v]
    }))
    if (win) {
      const [i, j, v] = win as [number, number, number]
      return `Only a stop ${WHATIF_STOPS[i]}× yours with ${WHATIF_TARGETS[j] === null ? 'no target' : `a ${WHATIF_TARGETS[j]}R target`} would have won, <b>${fmtR(v)}</b>. At best the trade was ${fmtR(t.best)}.`
    }
    if (L.first === 'down') return `Price reached −1R before it ever reached +1R. At best the trade was ${fmtR(t.best)}, so no stop or target here would have saved it.`
    if (L.before.moveR >= 2) return `Before you entered, price had already run <b>${fmtR(L.before.moveR)}</b> your way in 4 hours. Late entries like this often catch the pullback.`
    if (!L.before.withTrend) return 'You traded against the last 20 candles and price kept going their way.'
  }
  if (t.r > 0 && row >= 0) {
    const best = Math.max(...L.whatIf[row].filter((v): v is number => v !== null))
    const at = L.whatIf[row].indexOf(best)
    if (best > t.r + 0.9) return `Same stop, ${tgt(WHATIF_TARGETS[at]).toLowerCase()}: <b>${fmtR(best)}</b> instead of ${fmtR(t.r)}. Price had more to give.`
  }
  return ''
}

function lessonHtml(t: Trade, L: Lesson) {
  const did = t.side === 'buy' ? 'bought' : 'sold'
  const B = L.before
  const pos = B.rangePos === null ? '' : `<li>Your entry sat at <b>${B.rangePos}%</b> of the last 24 hours' range${B.rangePos >= 80 ? ', near the high' : B.rangePos <= 20 ? ', near the low' : ''}.</li>`
  const move = Math.abs(B.moveR) < 0.25 ? 'Price had hardly moved in the last 4 hours.' : `In the last 4 hours price moved <b>${fmtR(Math.abs(B.moveR))}</b> ${B.moveR > 0 ? 'your way' : 'against your side'}.`
  const first =
    L.first === 'up' ? `<b class="up">+1R</b> came first, at ${clock(L.firstAt!)}.` : L.first === 'down' ? `<b class="dn">−1R</b> came first, at ${clock(L.firstAt!)}.` : L.first === 'both' ? `+1R and −1R inside one minute, at ${clock(L.firstAt!)}.` : 'Price reached neither +1R nor −1R.'
  const best = Math.max(...L.whatIf.flat().filter((v): v is number => v !== null))
  const grid = `<table class="wif"><caption>Same entry, other stop and target</caption><thead><tr><th scope="col">Stop</th>${WHATIF_TARGETS.map((x) => `<th scope="col" class="num">${tgt(x)}</th>`).join('')}</tr></thead><tbody>
    ${WHATIF_STOPS.map((k, i) => `<tr${k === 1 ? ' class="mine"' : ''}><th scope="row">${k}×${k === 1 ? ' <small>yours</small>' : ''}</th>${L.whatIf[i].map((v) => (v === null ? '<td class="num" title="Below the duel minimum stop">–</td>' : `<td class="num ${tone(v)}${v === best && best > 0 ? ' top' : ''}">${fmtR(v)}</td>`)).join('')}</tr>`).join('')}</tbody></table>`
  const lead = takeaway(t, L)
  return `<h3>What this trade teaches</h3>${lead ? `<p class="lead">${lead}</p>` : ''}<div class="lcols">
    <div><h4>Before you decided</h4><ul><li>The last 20 M15 candles went <b>${B.trend > 0 ? 'up' : 'down'}</b>. You ${did} ${B.withTrend ? 'with' : 'against'} them.</li><li>${move}</li>${pos}</ul></div>
    <div><h4>How the trade moved</h4><ul><li>${first}</li><li>Best <b class="${tone(t.best)}">${fmtR(t.best)}</b>${L.bestAt ? ` at ${clock(L.bestAt)}` : ''}, worst <b class="${tone(t.worst)}">${fmtR(t.worst)}</b>${L.worstAt ? ` at ${clock(L.worstAt)}` : ''}.</li>${L.held !== null ? `<li>Held for ${span(L.held)}.</li>` : ''}</ul></div>
    <div>${grid}<p class="fine">Each cell is scored like a duel, in R of that stop, on the same M1 candles. When one candle touches both, the stop wins.</p></div></div>`
}

/** fills `box` and returns the function that shows a round */
export function mountReview(box: HTMLElement, code: string) {
  box.innerHTML = `<div class="rvc"><div class="rvb"><b data-o="sym"></b><div class="tfs" role="group" aria-label="Timeframe">${TFS.map((t) => `<button type="button" data-tf="${t}" aria-pressed="${t === 'M15'}">${t}</button>`).join('')}</div><span class="key"></span></div>
    <div class="rvg" data-o="chart" role="img" aria-label="Candles of the selected round with the trades"></div></div><div class="rvd" data-o="detail" aria-live="polite"></div><section class="rvl" data-o="lesson" aria-label="What this trade teaches" hidden></section>`
  const q = (k: string) => box.querySelector<HTMLElement>(`[data-o="${k}"]`)!
  const cache = new Map<string, DuelReview>()
  let chart: IChartApi | null = null
  let round = 0
  let tf: ReviewTF = 'M15'

  async function load() {
    const key = `${round}${tf}`
    let d = cache.get(key)
    if (!d) {
      box.setAttribute('aria-busy', 'true')
      try {
        d = await duelApi.review(code, round, tf)
        cache.set(key, d)
      } catch (err) {
        if (key !== `${round}${tf}`) return
        box.removeAttribute('aria-busy')
        chart?.remove()
        chart = null
        q('sym').textContent = `Round ${round}`
        q('detail').innerHTML = `<p>Could not load this round. ${esc((err as Error).message)}</p><button type="button" class="btn" data-retry>Retry</button>`
        return
      }
      if (key !== `${round}${tf}`) return // another round was picked meanwhile
    }
    box.removeAttribute('aria-busy')
    draw(d)
    facts(d)
  }

  function draw(d: DuelReview) {
    chart?.remove()
    q('sym').textContent = d.symbol
    box.querySelector('.key')!.innerHTML = d.trades.map((t) => `<i style="--c:${t.me ? YOU : OPP}"></i>${t.me ? 'You' : esc(t.nickname)}`).join('')
    const line = 'rgba(150,135,200,0.1)'
    const c = (chart = createChart(q('chart'), {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: '#a39bb8', fontFamily: "'Archivo', sans-serif", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: line }, horzLines: { color: line } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderColor: line, timeVisible: true, secondsVisible: false },
      handleScroll: { vertTouchDrag: false },
    }))
    const priceFormat = { type: 'price' as const, precision: d.digits, minMove: 1 / 10 ** d.digits }
    const series = c.addSeries(CandlestickSeries, { upColor: UP, downColor: DN, borderVisible: false, wickUpColor: UP, wickDownColor: DN, priceFormat, priceLineVisible: false, lastValueVisible: false })
    series.setData(d.bars.map((b) => ({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close })))
    /** index of the candle that holds a moment */
    const at = (t: number) => {
      let i = d.bars.length - 1
      while (i > 0 && d.bars[i].time > t) i--
      return i
    }
    const snap = (t: number) => d.bars[at(t)].time as UTCTimestamp
    const seg = (t0: number, p0: number, t1: number, p1: number, color: string, lineStyle: LineStyle, title = '') => {
      const a = snap(t0)
      const b = snap(t1)
      if (a >= b) return
      const l = c.addSeries(LineSeries, { color, lineWidth: title ? 1 : 2, lineStyle, title, priceFormat, priceLineVisible: false, lastValueVisible: !!title, crosshairMarkerVisible: false })
      l.setData([
        { time: a, value: p0 },
        { time: b, value: p1 },
      ])
    }
    // the entry arrow already marks the decision when both sit on one candle
    const entered = d.trades.some((t) => t.entryTime !== null && snap(t.entryTime) === snap(d.cutTime))
    const marks: SeriesMarker<Time>[] = entered ? [] : [{ time: snap(d.cutTime), position: 'aboveBar', color: '#a78bfa', shape: 'square', text: 'Decision' }]
    const last = Math.max(...d.trades.map((t) => t.exitTime ?? (t.side === 'skip' ? 0 : d.runEnd)), d.cutTime + 20 * TF_SEC[d.tf])
    for (const t of d.trades) {
      if (t.side === 'skip') continue
      const color = t.me ? YOU : OPP
      const buy = t.side === 'buy'
      if (t.me) {
        if (t.sl !== null) seg(d.cutTime, t.sl, last, t.sl, DN, LineStyle.Dashed, 'Your stop')
        if (t.tp !== null) seg(d.cutTime, t.tp, last, t.tp, UP, LineStyle.Dashed, 'Your target')
        if (t.entry === null && t.price !== null) seg(d.cutTime, t.price, last, t.price, color, LineStyle.Dotted, 'Not filled')
      }
      if (t.entry === null || t.entryTime === null) continue
      marks.push({ time: snap(t.entryTime), position: buy ? 'belowBar' : 'aboveBar', color, shape: buy ? 'arrowUp' : 'arrowDown', text: `${t.me ? 'You' : t.nickname}: ${buy ? 'Buy' : 'Sell'}${t.type === 'market' ? '' : ` ${t.type}`}` })
      if (t.exit === null || t.exitTime === null) continue
      seg(t.entryTime, t.entry, t.exitTime, t.exit, color, LineStyle.Solid)
      marks.push({ time: snap(t.exitTime), position: buy ? 'aboveBar' : 'belowBar', color, shape: 'circle', text: fmtR(t.r) })
    }
    // markers must stay in time order
    createSeriesMarkers(series, marks.sort((a, b) => (a.time as number) - (b.time as number)))
    const wide = q('chart').clientWidth > 600
    c.timeScale().setVisibleLogicalRange({ from: at(d.cutTime) - (wide ? 60 : 16), to: at(last) + (wide ? 8 : 3) })
  }

  function facts(d: DuelReview) {
    const ts = [...d.trades].sort((a, b) => Number(b.me) - Number(a.me))
    const px = (v: number | null) => (v === null ? '–' : v.toFixed(d.digits))
    const timed = (v: number | null, t: number | null) => px(v) + (v !== null && t !== null ? `<small>${clock(t)}</small>` : '')
    const row = (k: string, f: (t: Trade) => string, skip = '–') => `<tr><th scope="row">${k}</th>${ts.map((t) => `<td class="num">${t.side === 'skip' ? skip : f(t)}</td>`).join('')}</tr>`
    const mine = ts.find((t) => t.me)
    const list = mine ? notes(d, mine) : []
    const date = new Date(d.cutTime * 1000).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    q('detail').innerHTML = `<h2>Round ${d.round}, ${esc(d.symbol)}</h2>
      <p>${date}, ${clock(d.cutTime)} UTC <small>(${esc(local.format(d.cutTime * 1000))})</small></p>
      <table class="rvt"><thead><tr><th></th>${ts.map((t) => `<th class="num" scope="col">${t.me ? 'You' : esc(t.nickname)}</th>`).join('')}</tr></thead><tbody>
      ${row('Decision', (t) => `${t.side === 'buy' ? 'Buy' : 'Sell'}${t.type === 'market' ? '' : ` ${t.type}`}`, 'Skip')}
      ${row('Entry', (t) => timed(t.entry, t.entryTime))}${row('Exit', (t) => timed(t.exit, t.exitTime))}
      ${row('Stop', (t) => px(t.sl))}${row('Target', (t) => px(t.tp))}
      ${row('Ended by', (t) => REASON[t.reason] ?? esc(t.reason))}
      ${row('Best moment', (t) => (t.entry === null ? '–' : fmtR(t.best)))}${row('Worst moment', (t) => (t.entry === null ? '–' : fmtR(t.worst)))}
      <tr><th scope="row">Result</th>${ts.map((t) => `<td class="num ${tone(t.r)}"><b>${fmtR(t.r)}</b></td>`).join('')}</tr></tbody></table>
      ${mine?.note ? `<p class="mynote"><b>Your note:</b> ${esc(mine.note)}</p>` : ''}
      ${list.length ? `<p class="tipx">${list.join(' ')}</p>` : ''}`
    const ls = q('lesson')
    ls.hidden = !mine?.lesson
    if (mine?.lesson) ls.innerHTML = lessonHtml(mine, mine.lesson)
  }

  box.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    if (t.closest('[data-retry]')) return void load()
    const b = t.closest<HTMLElement>('[data-tf]')
    if (!b || b.dataset.tf === tf) return
    tf = b.dataset.tf as ReviewTF
    for (const x of box.querySelectorAll<HTMLElement>('[data-tf]')) x.setAttribute('aria-pressed', String(x === b))
    void load()
  })
  return (n: number) => {
    round = n
    return load()
  }
}
