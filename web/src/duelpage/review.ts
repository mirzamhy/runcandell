/**
 * Trade review of a finished duel round: the real candles around the cut with both trades drawn in,
 * a side by side table, and a few plain notes on what price did around your own trade.
 */
import { CandlestickSeries, LineSeries, LineStyle, createChart, createSeriesMarkers, type IChartApi, type SeriesMarker, type Time, type UTCTimestamp } from 'lightweight-charts'
import { duelApi, type DuelReview, type ReviewTF } from '../api'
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
  if (t.reason === 'sl' && x?.target) out.push('After the stop, price still reached your target. The direction was right, the stop was too close.')
  if (t.reason === 'tp' && x && x.best > Math.abs((t.tp ?? 0) - t.entry) / risk + 1) out.push(`After your target, price went on to ${fmtR(x.best)} from your entry.`)
  if (t.reason === 'time') out.push('Neither stop nor target was reached in 24 hours, so it closed at the last price.')
  return out
}

/** fills `box` and returns the function that shows a round */
export function mountReview(box: HTMLElement, code: string) {
  box.innerHTML = `<div class="rvc"><div class="rvb"><b data-o="sym"></b><div class="tfs" role="group" aria-label="Timeframe">${TFS.map((t) => `<button type="button" data-tf="${t}" aria-pressed="${t === 'M15'}">${t}</button>`).join('')}</div><span class="key"></span></div>
    <div class="rvg" data-o="chart" role="img" aria-label="Candles of the selected round with the trades"></div></div><div class="rvd" data-o="detail" aria-live="polite"></div>`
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
      marks.push({ time: snap(t.entryTime), position: buy ? 'belowBar' : 'aboveBar', color, shape: buy ? 'arrowUp' : 'arrowDown', text: buy ? 'Buy' : 'Sell' })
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
