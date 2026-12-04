/**
 * Duel page: lobby (create, join, active, history, insights, rules) and one duel with its rounds.
 * Rounds are played on the chart page (chart.html?play=CODE&round=N), which comes back here.
 */
import { api, duelApi, insightsApi, type DuelDetail, type DuelListItem, type DuelRoundResult, type User } from '../api'
import type { InsightTrade } from '../engine/insights'
import { setFavicon } from '../shared/brand'
import { activeRow, appBar, bindCreate, bindJoin, bindRows, copyText, createCard, duelUrl, esc, fmtR, historyTable, joinHtml, resultOf, minutes, num, playUrl, plural, toast } from '../shared/page'
import '../shared/theme.css'
import '../shared/app.css'
import './duel.css'
import { insightsHtml, switchInsightsTab, type InsightsTab } from './insights'
import { openShare } from './share'

setFavicon()

const app = document.getElementById('app')!
let me: User
let detail: DuelDetail | null = null

// ---------- lobby ----------

const RULES = [
  ['Same slices', 'Both players get the same cut points in the same order.'],
  ['One order', 'Buy, sell or skip before the timer ends. No answer counts as a skip.'],
  ['Stop loss required', 'The distance to your stop is 1R. The target is optional.'],
  ['24 hours of candles', 'Stop, target or the end of the day closes the trade. If one candle touches both, the stop wins.'],
  ['Market, limit or stop', 'A limit or stop order that price never reaches scores 0R.'],
  ['Scored in R', 'Every round adds to your total. No spread: buy and sell fill at the price on the chart. The higher total wins.'],
  ['Hidden until done', 'Nobody sees the other result before both have finished.'],
]
type Tab = 'active' | 'history' | 'insights' | 'rules'
const TABS: Tab[] = ['active', 'history', 'insights', 'rules']

async function renderLobby() {
  app.innerHTML = `
    <div class="top"><div><h1>Duel</h1><p>Same chart slices for both players. Results open when both are done.</p></div>${joinHtml()}</div>
    ${createCard(true)}
    <section class="panel lob">
      <div class="dh" role="tablist" aria-label="Duels">${TABS.map((t) => `<button type="button" role="tab" id="t-${t}" data-l="${t}" aria-controls="lbody">${t[0].toUpperCase()}${t.slice(1)}<em hidden></em></button>`).join('')}</div>
      <div id="lbody" role="tabpanel"></div>
    </section>`
  bindJoin(app)
  bindCreate(app)
  const body = document.getElementById('lbody')!
  let list: DuelListItem[] | null = null
  let trades: InsightTrade[] | null = null
  let failed = ''
  let tab: Tab = TABS.find((t) => location.hash === `#${t}`) ?? 'active'
  /** History filter */
  const hf: { res: 'all' | 'w' | 'l' | 'd' | 's'; pair: string } = { res: 'all', pair: 'all' }

  const show = () => {
    for (const b of app.querySelectorAll<HTMLElement>('[data-l]')) {
      const on = b.dataset.l === tab
      b.setAttribute('aria-selected', String(on))
      b.tabIndex = on ? 0 : -1
    }
    body.setAttribute('aria-labelledby', `t-${tab}`)
    const inner = (html: string) => (body.innerHTML = `<div class="in">${html}</div>`)
    if (tab === 'rules') {
      body.innerHTML = `<dl class="rules">${RULES.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`
      return
    }
    if (tab === 'insights' ? !trades : !list) {
      inner(failed ? `<p class="mut">${esc(failed)}</p><button type="button" class="btn" data-a="retry">Retry</button>` : '<p class="mut">Loading.</p>')
      return
    }
    if (tab === 'insights') {
      body.innerHTML = insightsHtml(trades!)
      return
    }
    const open = list!.filter((d) => d.status !== 'done')
    const done = list!.filter((d) => d.status === 'done')
    if (tab === 'active') inner(open.length ? open.map((d) => activeRow(d, me.nickname)).join('') : '<p class="mut">No active duels. Create one above, or join with a code.</p>')
    else if (!done.length) inner('<p class="mut">Finished duels are listed here with every round. Open one to review each trade.</p>')
    else {
      const pairs = [...new Set(done.map((d) => d.pair))].sort()
      if (!pairs.includes(hf.pair)) hf.pair = 'all'
      const rows = done.filter((d) => (hf.res === 'all' || resultOf(d, me.nickname) === hf.res) && (hf.pair === 'all' || d.pair === hf.pair))
      const chip = (v: typeof hf.res, t: string) => `<button type="button" class="hfc" data-a="hf-res" data-v="${v}" aria-pressed="${hf.res === v}">${t}</button>`
      inner(`<div class="hf" role="group" aria-label="Filter finished duels">${chip('all', 'All')}${chip('w', 'Wins')}${chip('l', 'Losses')}${chip('d', 'Draws')}${done.some((d) => resultOf(d, me.nickname) === 's') ? chip('s', 'Solo') : ''}
        <label class="hfp">Pair <select data-a="hf-pair"><option value="all">All pairs</option>${pairs.map((x) => `<option value="${esc(x)}"${x === hf.pair ? ' selected' : ''}>${x === 'random' ? 'Mixed' : esc(x)}</option>`).join('')}</select></label>
        <span class="mut hfn">${plural(rows.length, 'duel')}. Open a duel to review every trade.</span></div>
        ${rows.length ? historyTable(rows, me.nickname) : '<p class="mut">No finished duels match this filter.</p>'}`)
    }
  }
  const load = async () => {
    failed = ''
    show()
    try {
      ;[list, trades] = await Promise.all([duelApi.list().then((r) => r.items), insightsApi.duels().then((r) => r.trades)])
      const count = (t: Tab, n: number) => {
        const em = app.querySelector<HTMLElement>(`#t-${t} em`)!
        em.textContent = String(n)
        em.hidden = !n
      }
      count('active', list.filter((d) => d.status !== 'done').length)
      count('history', list.filter((d) => d.status === 'done').length)
    } catch (e) {
      failed = (e as Error).message
    }
    show()
  }
  const tabs = app.querySelector<HTMLElement>('.dh')!
  const go = (t: Tab) => {
    tab = t
    history.replaceState(null, '', t === 'active' ? location.pathname : `#${t}`)
    show()
  }
  tabs.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-l]')
    if (b) go(b.dataset.l as Tab)
  })
  tabs.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!d) return
    go(TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length])
    document.getElementById(`t-${tab}`)!.focus()
  })
  body.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')
    if (b?.dataset.a === 'retry') void load()
    if (b?.dataset.a === 'in-tab' && trades) switchInsightsTab(body, trades, b.dataset.v as InsightsTab)
    if (b?.dataset.a === 'hf-res') {
      hf.res = b.dataset.v as typeof hf.res
      show()
      body.querySelector<HTMLElement>(`[data-a="hf-res"][data-v="${hf.res}"]`)?.focus()
    }
  })
  body.addEventListener('change', (e) => {
    const t = e.target as HTMLSelectElement
    if (t.dataset.a !== 'hf-pair') return
    hf.pair = t.value
    show()
    body.querySelector<HTMLElement>('[data-a="hf-pair"]')?.focus()
  })
  await load()
  if (tab !== 'active') app.querySelector('.lob')!.scrollIntoView()
}

// ---------- one duel ----------

const RED = '/art/maskred.webp'
const BLUE = '/art/maskblue.webp'

const player = (img: string, name: string, value: string, right = false) =>
  `<div class="pl${right ? ' r' : ''}"><img class="m3" src="${img}" alt="" /><div><span>${name}</span><b>${value}</b></div></div>`

const stage = (d: DuelDetail, left: string, right: string, word: string, sub: string, actions: string) =>
  `<h1 class="vh">Duel ${d.code}</h1>
    <section class="stage${right ? '' : ' solo'}">${left}<div class="vic"><b>${word}</b><span>${sub}</span><div class="va">${actions}</div></div>${right}</section>`

/** a round as two bars; once the duel is over it is a button that opens the review */
function roundCell(r: DuelRoundResult, d: DuelDetail, opp: string | null) {
  const done = d.status === 'done'
  const bar = (who: string, label: string, color: string) => {
    const x = r.results.find((y) => y.nickname === who)
    if (!x) return `<span class="vs">${label}<i style="--w:0%"></i><b>${!done && who === opp ? 'hidden' : '–'}</b></span>`
    return `<span class="vs">${label}<i style="--w:${Math.max(3, Math.min(1, Math.abs(x.r) / 2) * 100)}%;--c:${x.r < 0 ? '#4a4260' : color}"></i><b>${x.side === 'skip' ? 'skip' : num(x.r)}</b></span>`
  }
  const played = r.results.some((x) => x.nickname === me.nickname)
  const note = r.symbol ?? (played ? 'Done' : r.round === d.nextRound ? 'Next' : 'Not played')
  const inner = `<span class="rt">Round ${r.round} <small>${esc(note)}</small></span>${bar(me.nickname, 'You', '#ff6b5e')}${opp ? bar(opp, 'Opp.', '#6f95ff') : ''}`
  return done ? `<button type="button" data-r="${r.round}" aria-pressed="false">${inner}</button>` : `<div>${inner}</div>`
}

async function renderDuel(code: string) {
  const d = (detail = await duelApi.get(code))
  const total = typeof d.rounds === 'number' ? d.rounds : d.rounds.length
  const params = `${plural(total, 'round')}, ${minutes(d.analysisSec)} each`
  const extra = `${d.pair && d.pair !== 'random' ? esc(d.pair) : 'Random market'}${d.hardcore ? ', time of day hidden' : ''}`
  const back = '<a class="lnk bk" href="/duel.html">All duels</a>'

  if (!d.member) {
    const host = esc(d.players[0]?.nickname ?? 'A player')
    app.innerHTML =
      back +
      stage(
        d,
        player(RED, 'You', esc(me.nickname)),
        player(BLUE, d.joinable ? 'Challenger' : 'Player', host, true),
        'VS',
        d.joinable ? `${host} challenges you. ${params}. ${extra}.` : 'This duel is full, or it is a solo duel.',
        d.joinable ? '<button type="button" class="btn big" data-a="join">Accept the challenge</button>' : '<a class="btn" href="/duel.html">Create your own</a>',
      )
    return
  }

  const rounds = d.rounds as DuelRoundResult[]
  const done = d.status === 'done'
  const solo = d.mode === 'solo'
  const a = d.players.find((p) => p.nickname === me.nickname)
  const b = d.players.find((p) => p !== a) ?? null
  const own = rounds.flatMap((r) => r.results.filter((x) => x.nickname === me.nickname))
  const ra = a?.totalR ?? own.reduce((s, x) => s + x.r, 0)
  const rb = b?.totalR ?? 0
  const left = player(RED, 'You', own.length ? fmtR(ra) : 'Ready')
  const right = solo ? '' : player(BLUE, b ? esc(b.nickname) : 'Opponent', done ? fmtR(rb) : b ? (b.finished ? 'Done' : 'Playing') : 'Waiting', true)

  let word = solo ? 'SOLO' : 'VS'
  let sub = params
  let actions = '<button type="button" class="btn" data-a="refresh">Check again</button>'
  if (done) {
    word = !b ? 'FINISHED' : Math.abs(ra - rb) < 0.005 ? 'DRAW' : ra > rb ? 'VICTORY' : 'DEFEAT'
    const shareBtn = '<button type="button" class="btn" data-a="share">Share result</button>'
    if (solo || !b) actions = `${shareBtn}<button type="button" class="btn pri" data-a="again">Play again</button>`
    else {
      const re = d.rematch
      const asked = re && !re.joined && re.by !== me.nickname
      if (asked) sub = `<b>${esc(b.nickname)}</b> wants a rematch. Same settings, new charts.`
      const main = re?.joined
        ? `<a class="btn pri" href="${duelUrl(re.code)}">Open the rematch</a>`
        : `<button type="button" class="btn pri" data-a="rematch">${asked ? 'Accept rematch' : 'Rematch'}</button>`
      actions = `${main}<button type="button" class="btn" data-a="match">New opponent</button>${shareBtn}`
    }
    watchRematch(d, !!b && !solo)
  } else if (d.nextRound) {
    sub = `${params}. ${extra}. The timer starts when the round opens.`
    actions = `<a class="btn big" href="${playUrl(d.code, d.nextRound)}">Play round ${d.nextRound}</a>`
  } else sub = b ? `You are done. Results open when ${esc(b.nickname)} finishes.` : 'You are done. Send the link, results open when your opponent finishes.'

  const invite =
    !solo && !done && !b
      ? `<section class="panel inv"><div><h2>Invite your opponent</h2><p class="mut">Code <code>${d.code}</code>. ${d.sync ? 'Each round starts once you are both in it, and plays for both of you at the same time.' : 'They can play at any time.'}</p></div>
        <span class="inp"><input readonly value="${esc(location.origin + duelUrl(d.code))}" aria-label="Duel link" /></span><button type="button" class="btn pri" data-a="link">Copy link</button></section>`
      : ''
  app.innerHTML = `${back}${stage(d, left, right, word, sub, actions)}${invite}
    <section class="panel rounds" style="--n:${Math.min(5, rounds.length)}" role="group" aria-label="Rounds">${rounds.map((r) => roundCell(r, d, b?.nickname ?? null)).join('')}</section>
    ${done ? '<section class="panel rev" id="rev"></section>' : ''}`
  if (!done) return

  // the chart library is only needed for a finished duel
  const { mountReview } = await import('./review')
  const review = mountReview(document.getElementById('rev')!, d.code)
  const strip = app.querySelector<HTMLElement>('.rounds')!
  const open = (n: number) => {
    for (const x of strip.querySelectorAll<HTMLElement>('[data-r]')) x.setAttribute('aria-pressed', String(Number(x.dataset.r) === n))
    void review(n)
  }
  strip.addEventListener('click', (e) => {
    const x = (e.target as HTMLElement).closest<HTMLElement>('[data-r]')
    if (!x) return
    x.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    open(Number(x.dataset.r))
  })
  open(rounds[0].round)
}

// a finished duel with an opponent: notice when they ask for a rematch, without a reload
let rematchPoll = 0
function watchRematch(d: DuelDetail, on: boolean) {
  clearInterval(rematchPoll)
  if (!on || d.rematch?.joined) return
  const seen = d.rematch?.code ?? ''
  rematchPoll = window.setInterval(async () => {
    if (document.hidden) return
    try {
      const now = await duelApi.get(d.code)
      if ((now.rematch?.code ?? '') === seen) return
      clearInterval(rematchPoll)
      if (now.rematch && now.rematch.by !== me.nickname) toast(`${now.rematch.by ?? 'Your opponent'} wants a rematch.`)
      await renderDuel(d.code)
    } catch {
      // try again on the next tick
    }
  }, 4000)
}

function share(d: DuelDetail) {
  const rounds = d.rounds as DuelRoundResult[]
  const opp = d.players.find((p) => p.nickname !== me.nickname) ?? null
  const of = (who: string) => rounds.map((r) => r.results.find((x) => x.nickname === who)).map((x) => ({ r: x?.r ?? 0, skip: !x || x.side === 'skip' }))
  const you = of(me.nickname)
  const best = you.reduce((m, x, i) => (x.r > you[m].r ? i : m), 0)
  let review: ReturnType<typeof duelApi.review> | null = null
  openShare({
    you,
    opp: opp ? { name: opp.nickname, rounds: of(opp.nickname) } : null,
    symbols: rounds.map((r) => r.symbol ?? ''),
    each: minutes(d.analysisSec),
    best: () => (review ??= duelApi.review(d.code, rounds[best].round, 'M15')),
  })
}

app.addEventListener('click', async (e) => {
  const el = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-a]')
  const d = detail
  if (!el || !d) return
  const a = el.dataset.a
  if (a === 'link') return void copyText(location.origin + duelUrl(d.code), 'Link copied. Send it to your opponent.')
  if (a === 'share') return share(d)
  if (a !== 'join' && a !== 'again' && a !== 'refresh' && a !== 'rematch' && a !== 'match') return
  el.disabled = true
  const label = el.textContent
  try {
    if (a === 'join') await duelApi.join(d.code)
    if (a === 'rematch' || a === 'match') {
      el.textContent = a === 'rematch' ? 'Setting up the rematch…' : 'Looking for an opponent…'
      const total = (d.rounds as DuelRoundResult[]).length
      const { code } = a === 'rematch' ? await duelApi.rematch(d.code) : await duelApi.match({ rounds: total, analysisSec: d.analysisSec })
      clearInterval(rematchPoll)
      // straight into round 1: its lobby waits for the other player
      location.href = playUrl(code, 1)
      return
    }
    if (a === 'again') {
      el.textContent = 'Picking chart slices…'
      const { code } = await duelApi.create({ mode: d.mode, rounds: (d.rounds as DuelRoundResult[]).length, analysisSec: d.analysisSec, pair: d.pair ?? 'random', hardcore: d.hardcore })
      location.href = duelUrl(code)
      return
    }
    await renderDuel(d.code)
    if (a === 'refresh' && detail?.status !== 'done') toast('Your opponent is not done yet.')
  } catch (err) {
    toast((err as Error).message)
    el.disabled = false
    el.textContent = label
  }
})

async function boot() {
  const bar = document.getElementById('appbar')!
  const code = new URLSearchParams(location.search).get('code')?.toUpperCase()
  try {
    me = (await api.me()).user
  } catch {
    // not signed in: the landing has the sign-up, then comes back here
    sessionStorage.setItem('rc.next', location.pathname + location.search)
    appBar(bar, 'duel', null, () => {})
    app.innerHTML = `<section class="gate"><h1>${code ? `Duel ${esc(code)}` : 'Duel'}</h1><p class="mut">Sign in or create an account. You come straight back here.</p><a class="btn pri" href="/#join">Sign in</a></section>`
    return
  }
  appBar(bar, 'duel', me, () => (location.href = '/'))
  bindRows(app)
  try {
    if (code) await renderDuel(code)
    else await renderLobby()
  } catch (err) {
    app.innerHTML = `<section class="gate"><h1>${code ? 'Cannot open this duel' : 'Cannot load duels'}</h1><p class="mut">${esc((err as Error).message)}</p><a class="btn" href="/duel.html">All duels</a></section>`
  }
}
void boot()
