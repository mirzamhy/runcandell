import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Bar, TF } from '../../web/src/types.ts'
import { TF_SEC, aggregate } from '../../web/src/engine/duel.ts'
import { createApp } from './app.ts'
import { openDb } from './db.ts'
import type { MarketData } from './market.ts'

/** 60 days of continuous synthetic M1 + pyramid. */
function fakeMarket(): MarketData {
  const start = 1_700_000_000 - (1_700_000_000 % 86400)
  const m1: Bar[] = []
  let p = 2000
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 60 * 1440; i++) {
    const o = p
    p += (rnd() - 0.5) * 2
    m1.push({ time: start + i * 60, open: o, high: Math.max(o, p) + rnd(), low: Math.min(o, p) - rnd(), close: p, volume: 10, spread: 0.2 })
  }
  const pyramid: Partial<Record<TF, Bar[]>> = { M1: m1 }
  for (const tf of ['M5', 'M15', 'M30', 'H1', 'H4', 'D1'] as TF[]) {
    const s = TF_SEC[tf]
    const groups = new Map<number, Bar[]>()
    for (const b of m1) {
      const k = Math.floor(b.time / s) * s
      groups.set(k, [...(groups.get(k) ?? []), b])
    }
    pyramid[tf] = [...groups].map(([k, parts]) => aggregate(parts, k))
  }
  return {
    span: async () => ({ from: m1[0].time, to: m1[m1.length - 1].time }),
    bars: async (tf, from, to) => pyramid[tf]!.filter((b) => b.time >= from && b.time < to),
  }
}

const market = fakeMarket()

function setup() {
  let clock = 2_000_000_000
  const app = createApp(openDb(':memory:'), { secureCookie: false, market, now: () => clock })
  const client = () => {
    let cookie = ''
    return async (method: string, path: string, body?: unknown) => {
      const h: Record<string, string> = { 'x-rc': '1' }
      if (cookie) h.cookie = cookie
      const raw = body instanceof Uint8Array
      if (body !== undefined) h['content-type'] = raw ? 'image/jpeg' : 'application/json'
      const res = await app.request(path, { method, headers: h, body: body === undefined ? undefined : raw ? new Blob([body as Uint8Array<ArrayBuffer>]) : JSON.stringify(body) })
      const set = res.headers.get('set-cookie')
      if (set) cookie = set.split(';')[0]
      const type = res.headers.get('content-type') ?? ''
      return { status: res.status, body: type.includes('json') ? await res.json() : type.startsWith('text') ? await res.text() : new Uint8Array(await res.arrayBuffer()), headers: res.headers }
    }
  }
  return { client, tick: (s: number) => (clock += s) }
}

const PARAMS = { rounds: 3, analysisSec: 60, runMinutes: 60, hardcore: false }

test('solo duel: snapshot has no future, server scores, timer enforced', async () => {
  const { client, tick } = setup()
  const a = client()
  await a('POST', '/api/auth/guest', { nickname: 'alice' })
  const { code } = (await a('POST', '/api/duels', { mode: 'solo', ...PARAMS })).body
  assert.match(code, /^[A-Z2-9]{8}$/)
  assert.equal((await a('GET', `/api/duels/${code}`)).body.nextRound, 1)
  assert.equal((await a('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'skip' })).status, 409, 'not started')
  assert.equal((await a('POST', `/api/duels/${code}/rounds/2/start`)).status, 409, 'wrong round')

  const s = (await a('POST', `/api/duels/${code}/rounds/1/start`)).body
  assert.equal(s.remaining, 60)
  assert.equal(s.cut.close, 1000, 'price rebased at the cut')
  const m1 = s.bars.M1 as Bar[]
  assert.equal(m1[m1.length - 1].time, s.cut.time, 'M1 ends exactly at the cut')
  for (const tf of ['M5', 'M15', 'H1', 'H4', 'D1']) {
    const bars = s.bars[tf] as Bar[]
    assert.ok(bars.length > 0, tf)
    const last = bars[bars.length - 1]
    assert.ok(last.time <= s.cut.time, `${tf} no candle after the cut`)
    assert.equal(last.close, s.cut.close, `${tf} forming candle closes at the cut`)
  }
  // forming H1 high can only come from minutes up to the cut
  const h1 = (s.bars.H1 as Bar[]).at(-1)!
  const sameHour = m1.filter((b) => b.time >= h1.time)
  assert.equal(h1.high, Math.max(...sameHour.map((b) => b.high)))

  const entry = s.cut.close + s.cut.spread
  const tooClose = await a('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'buy', sl: entry - s.minStop / 2 })
  assert.equal(tooClose.status, 400)
  assert.match(tooClose.body.error, /too close/)
  const d = (await a('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'buy', sl: entry - s.minStop * 2, tp: entry + s.minStop * 4 })).body
  assert.equal(d.future.length, 60, 'run window revealed after deciding')
  assert.ok(d.future[0].time > s.cut.time)
  assert.ok(['tp', 'sl', 'time'].includes(d.outcome.reason))
  assert.ok(d.outcome.r >= -1.0001 && d.outcome.r <= 2.0001, `R in [-1, 2]: ${d.outcome.r}`)
  assert.ok(Array.isArray(d.breaks.H1))
  // deciding twice returns the stored result, no second chance
  const again = (await a('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'sell', sl: entry + 50 })).body
  assert.deepEqual(again.outcome, d.outcome)

  // round 2: too late -> forced skip
  await a('POST', `/api/duels/${code}/rounds/2/start`)
  tick(70)
  const late = (await a('POST', `/api/duels/${code}/rounds/2/decide`, { side: 'buy', sl: 1 })).body
  assert.deepEqual([late.outcome.side, late.outcome.reason, late.outcome.r], ['skip', 'timeout', 0])

  // round 3: started and abandoned -> swept into a skip on the next read
  await a('POST', `/api/duels/${code}/rounds/3/start`)
  tick(200)
  const detail = (await a('GET', `/api/duels/${code}`)).body
  assert.equal(detail.status, 'done')
  assert.equal(detail.nextRound, null)
  assert.equal(detail.rounds[2].results[0].reason, 'timeout')
  assert.ok(detail.rounds[0].realTime > 0, 'real date revealed after the duel')
  assert.equal(detail.players[0].totalR, d.outcome.r)
})

test('async duel: join rules and hidden opponent results', async () => {
  const { client } = setup()
  const a = client()
  const b = client()
  const c = client()
  await a('POST', '/api/auth/guest', { nickname: 'alice' })
  await b('POST', '/api/auth/guest', { nickname: 'bob' })
  await c('POST', '/api/auth/guest', { nickname: 'carol' })
  const { code } = (await a('POST', '/api/duels', { mode: 'async', ...PARAMS, rounds: 1 })).body

  const peek = (await b('GET', `/api/duels/${code}`)).body
  assert.deepEqual([peek.member, peek.joinable], [false, true])
  assert.equal(peek.rounds, 1)
  assert.equal((await b('POST', `/api/duels/${code}/rounds/1/start`)).status, 403, 'must join first')
  assert.equal((await b('POST', `/api/duels/${code}/join`)).status, 200)
  assert.equal((await c('POST', `/api/duels/${code}/join`)).status, 409, 'two players max')

  // alice is ready first: the round waits for bob
  assert.deepEqual((await a('POST', `/api/duels/${code}/rounds/1/start`)).body, { waiting: 'ready', round: 1, rounds: 1, opponent: 'bob' })
  const sb = (await b('POST', `/api/duels/${code}/rounds/1/start`)).body
  const sa = (await a('POST', `/api/duels/${code}/rounds/1/start`)).body
  assert.deepEqual(sb.cut, sa.cut, 'same round for both players')
  assert.equal(sa.remaining, 60, 'one clock for both')
  const wait = (await a('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'sell', sl: sa.cut.close + sa.minStop * 3 })).body
  assert.deepEqual(wait, { waiting: true, opponent: 'bob', opponentLeft: 30 }, 'no result until bob decides; bob has 30 s left')
  // bob has not decided: alice's result stays hidden from him
  const mid = (await b('GET', `/api/duels/${code}`)).body
  assert.equal(mid.status, 'open')
  assert.equal(mid.players.find((p: { nickname: string }) => p.nickname === 'alice').totalR, null)
  assert.equal(mid.rounds[0].results.length, 0)

  await b('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'skip' })
  const end = (await b('GET', `/api/duels/${code}`)).body
  assert.equal(end.status, 'done')
  assert.equal(end.rounds[0].results.length, 2)
  assert.notEqual(end.players.find((p: { nickname: string }) => p.nickname === 'alice').totalR, null)
})

test('stats: own record, board of finished duels against an opponent only, 7/30/90 days', async () => {
  const { client, tick } = setup()
  const a = client()
  const b = client()
  await a('POST', '/api/auth/guest', { nickname: 'alice' })
  await b('POST', '/api/auth/guest', { nickname: 'bob' })
  const empty = (await a('GET', '/api/stats')).body
  assert.deepEqual([empty.me.duels, empty.me.totalR, empty.me.winRate, empty.me.rank, empty.board.length, empty.period], [0, 0, null, null, 0, '7d'])
  assert.equal((await a('GET', '/api/stats?period=1y')).status, 400)

  // alice: solo, 1 round, traded -> her own record, never the board
  const solo = (await a('POST', '/api/duels', { mode: 'solo', ...PARAMS, rounds: 1 })).body.code
  const s = (await a('POST', `/api/duels/${solo}/rounds/1/start`)).body
  const d = (await a('POST', `/api/duels/${solo}/rounds/1/decide`, { side: 'buy', sl: s.cut.close + s.cut.spread - s.minStop * 2 })).body
  const st = (await a('GET', '/api/stats')).body
  assert.equal(st.me.duels, 1)
  assert.equal(st.me.trades, 1)
  assert.equal(st.me.totalR, Math.round(d.outcome.r * 100) / 100)
  assert.equal(st.me.winRate, d.outcome.r > 0 ? 1 : 0)
  assert.deepEqual(st.board, [], 'solo duels are not on the board')
  assert.equal(st.me.rank, null)

  // a duel with bob, both done -> both on the board
  const as = (await a('POST', '/api/duels', { mode: 'async', ...PARAMS, rounds: 1 })).body.code
  await b('POST', `/api/duels/${as}/join`)
  await a('POST', `/api/duels/${as}/rounds/1/start`)
  await b('POST', `/api/duels/${as}/rounds/1/start`)
  await a('POST', `/api/duels/${as}/rounds/1/decide`, { side: 'skip' })
  await b('POST', `/api/duels/${as}/rounds/1/decide`, { side: 'skip' })
  assert.deepEqual((await a('GET', '/api/stats')).body.board.map((x: { nickname: string }) => x.nickname).sort(), ['alice', 'bob'])

  // 10 days later: gone from the week, still in the month and 3 months
  tick(10 * 86400)
  assert.equal((await a('GET', '/api/stats?period=7d')).body.board.length, 0)
  const month = (await a('GET', '/api/stats?period=30d')).body
  assert.equal(month.period, '30d')
  assert.equal(month.board.length, 2)
  assert.ok(month.me.rank !== null)
  assert.equal((await a('GET', '/api/stats?period=90d')).body.board.length, 2)
  tick(40 * 86400)
  assert.equal((await a('GET', '/api/stats?period=30d')).body.board.length, 0)
  assert.equal((await a('GET', '/api/stats?period=90d')).body.board.length, 2)
})

test('sync duel: round starts when both are ready, 30 s after the first lock-in, result runs for both together', async () => {
  const { client, tick } = setup()
  const a = client()
  const b = client()
  await a('POST', '/api/auth/guest', { nickname: 'alice' })
  await b('POST', '/api/auth/guest', { nickname: 'bob' })
  const { code } = (await a('POST', '/api/duels', { mode: 'async', ...PARAMS, analysisSec: 180, rounds: 3 })).body
  assert.equal((await a('GET', `/api/duels/${code}`)).body.sync, true)
  // nobody joined yet
  assert.deepEqual((await a('POST', `/api/duels/${code}/rounds/1/start`)).body.waiting, 'join')
  assert.equal((await a('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'skip' })).status, 409, 'cannot decide before the round starts')
  await b('POST', `/api/duels/${code}/join`)
  tick(500) // waiting time does not count
  assert.equal((await a('GET', `/api/duels/${code}/rounds/1/clock`)).body.started, false)
  const sb = (await b('POST', `/api/duels/${code}/rounds/1/start`)).body
  assert.equal(sb.remaining, 180)
  assert.equal(sb.sync, true)
  assert.equal(sb.opponent, 'alice')
  tick(20)
  const sa = (await a('POST', `/api/duels/${code}/rounds/1/start`)).body
  assert.equal(sa.remaining, 160, 'alice joins the clock already running')

  // alice locks in at 40 s: bob drops from 140 s to 30 s
  tick(20)
  const entry = sa.cut.close
  const wa = (await a('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'buy', sl: entry - sa.minStop * 2, tp: entry + sa.minStop * 4 })).body
  assert.deepEqual([wa.waiting, wa.opponentLeft], [true, 30])
  const cb = (await b('GET', `/api/duels/${code}/rounds/1/clock`)).body
  assert.deepEqual([cb.remaining, cb.opponentDecided, cb.settled], [30, true, false])
  // alice's own result stays hidden until the round runs for both
  assert.deepEqual((await a('GET', `/api/duels/${code}`)).body.rounds[0].results, [])
  assert.deepEqual((await a('GET', '/api/duels')).body.items[0].results, [])

  // bob decides within his 30 s: both get the result
  tick(25)
  const rb = (await b('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'skip' })).body
  assert.equal(rb.outcome.side, 'skip')
  assert.equal(rb.future.length, 60)
  const ra = (await a('POST', `/api/duels/${code}/rounds/1/decide`, {})).body
  assert.equal(ra.outcome.side, 'buy')
  assert.equal(ra.future.length, 60)
  assert.equal((await a('GET', '/api/duels')).body.items[0].results.length, 1)

  // round 2: bob locks in, alice never answers -> after 30 s (+ grace) she is a skip and bob's result runs
  await a('POST', `/api/duels/${code}/rounds/2/start`)
  await b('POST', `/api/duels/${code}/rounds/2/start`)
  assert.equal((await b('POST', `/api/duels/${code}/rounds/2/decide`, { side: 'skip' })).body.waiting, true)
  tick(30 + 6)
  const late = (await b('POST', `/api/duels/${code}/rounds/2/decide`, {})).body
  assert.equal(late.outcome.side, 'skip')
  const end = (await a('GET', `/api/duels/${code}`)).body
  assert.equal(end.nextRound, 3)
  assert.equal(end.rounds[1].results.find((x: { nickname: string }) => x.nickname === 'alice').reason, 'timeout')
})

test('review: real candles and trades, only after the duel is over', async () => {
  const { client } = setup()
  const a = client()
  const b = client()
  await a('POST', '/api/auth/guest', { nickname: 'alice' })
  await b('POST', '/api/auth/guest', { nickname: 'bob' })
  const { code } = (await a('POST', '/api/duels', { mode: 'async', ...PARAMS, rounds: 1 })).body
  await b('POST', `/api/duels/${code}/join`)
  await a('POST', `/api/duels/${code}/rounds/1/start`)
  await b('POST', `/api/duels/${code}/rounds/1/start`)
  const s = (await a('POST', `/api/duels/${code}/rounds/1/start`)).body
  // the data carries a spread, the duel does not: buy and sell fill at the chart price
  assert.equal(s.cut.spread, 0)
  assert.ok(Object.values(s.bars as Record<string, { spread: number }[]>).every((list) => list.every((b) => b.spread === 0)), 'no spread in any timeframe')
  const entry = s.cut.close + s.cut.spread
  await a('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'buy', sl: entry - s.minStop * 2, tp: entry + s.minStop * 4, note: `  ${'trend up '.repeat(30)}` })
  assert.equal((await a('GET', `/api/duels/${code}/rounds/1/review`)).status, 409, 'locked while bob still plays')

  await b('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'skip', note: 'bob was unsure' })
  const detail = (await a('GET', `/api/duels/${code}`)).body
  const mine = detail.rounds[0].results.find((x: { nickname: string }) => x.nickname === 'alice')
  assert.ok(mine.entry > 1500, 'finished duel lists the real entry, not the disguised one')

  assert.equal((await a('GET', `/api/duels/${code}/rounds/1/review?tf=D1`)).status, 400)
  const rv = (await a('GET', `/api/duels/${code}/rounds/1/review?tf=M5`)).body
  assert.equal(rv.symbol, 'XAUUSD')
  assert.equal(rv.tf, 'M5')
  assert.ok(rv.bars.length > 150, 'candles before and after the cut')
  assert.ok(rv.bars[0].time < rv.cutTime && rv.bars.at(-1).time >= rv.runEnd, 'covers the whole trade')
  const t = rv.trades.find((x: { nickname: string }) => x.nickname === 'alice')
  assert.equal(t.me, true)
  assert.equal(t.entry, mine.entry)
  assert.ok(t.note.startsWith('trend up') && t.note.length === 140, 'own note, trimmed and cut')
  assert.ok(!JSON.stringify([rv, detail]).includes('unsure'), 'the note of the other player stays private')
  assert.equal(t.entryTime, rv.cutTime, 'market order opens at the cut')
  assert.equal(t.entry, rv.bid, 'a buy fills at the Bid: no spread in duels')
  assert.equal(rv.ask, rv.bid)
  assert.ok(t.exitTime > rv.cutTime && t.exitTime <= rv.runEnd)
  assert.equal(rv.trades.find((x: { nickname: string }) => x.nickname === 'bob').side, 'skip')
  // the lesson: only for your own trade, and your own stop and target replay to your real result
  assert.ok(t.lesson && t.lesson.whatIf.length === 4 && t.lesson.whatIf.every((r: unknown[]) => r.length === 4))
  assert.equal(t.lesson.whatIf[1][1], t.r, '1x stop with a 2R target is the trade itself')
  assert.equal(t.lesson.before.withTrend, t.lesson.before.trend === 1)
  assert.equal(rv.trades.find((x: { nickname: string }) => x.nickname === 'bob').lesson, null)
  const other = (await b('GET', `/api/duels/${code}/rounds/1/review`))
  assert.equal(other.status, 200, 'both players can review')
  assert.equal(other.body.trades.find((x: { nickname: string }) => x.nickname === 'alice').lesson, null, 'no lesson for the other player')
})

test('insights: only your trades from finished duels, in real prices', async () => {
  const { client } = setup()
  const a = client()
  const b = client()
  await a('POST', '/api/auth/guest', { nickname: 'alice' })
  await b('POST', '/api/auth/guest', { nickname: 'bob' })
  // finished solo duel: one trade, one skip
  const solo = (await a('POST', '/api/duels', { mode: 'solo', ...PARAMS, rounds: 1 })).body.code
  const s = (await a('POST', `/api/duels/${solo}/rounds/1/start`)).body
  const entry = s.cut.close + s.cut.spread
  await a('POST', `/api/duels/${solo}/rounds/1/decide`, { side: 'buy', sl: entry - s.minStop * 2, tp: entry + s.minStop * 4 })
  const skip = (await a('POST', '/api/duels', { mode: 'solo', ...PARAMS, rounds: 1 })).body.code
  await a('POST', `/api/duels/${skip}/rounds/1/start`)
  await a('POST', `/api/duels/${skip}/rounds/1/decide`, { side: 'skip' })
  // open async duel: must not show yet
  const open = (await a('POST', '/api/duels', { mode: 'async', ...PARAMS, rounds: 1 })).body.code
  await b('POST', `/api/duels/${open}/join`)
  await b('POST', `/api/duels/${open}/rounds/1/start`)
  const so = (await a('POST', `/api/duels/${open}/rounds/1/start`)).body
  await a('POST', `/api/duels/${open}/rounds/1/decide`, { side: 'sell', sl: so.cut.close + so.minStop * 3 })

  const mine = (await a('GET', '/api/insights/duels')).body.trades
  assert.equal(mine.length, 2, 'finished duel only')
  assert.deepEqual(mine.map((t: { side: string }) => t.side).sort(), ['buy', 'skip'])
  const buy = mine.find((t: { side: string }) => t.side === 'buy')
  assert.ok(buy.entry > 1500, 'real price')
  assert.equal(buy.symbol, 'XAUUSD')
  assert.deepEqual((await b('GET', '/api/insights/duels')).body.trades, [], "bob sees none of alice's trades")
})

test('R history: hourly path of every trade, only from finished duels', async () => {
  const { client } = setup()
  const a = client()
  const b = client()
  await a('POST', '/api/auth/guest', { nickname: 'alice' })
  await b('POST', '/api/auth/guest', { nickname: 'bob' })
  const { code } = (await a('POST', '/api/duels', { mode: 'async', ...PARAMS, rounds: 1, runMinutes: 240 })).body
  await b('POST', `/api/duels/${code}/join`)
  await a('POST', `/api/duels/${code}/rounds/1/start`)
  await b('POST', `/api/duels/${code}/rounds/1/start`)
  const play = async (c: typeof a, side: string) => {
    const s = (await c('POST', `/api/duels/${code}/rounds/1/start`)).body
    const dir = side === 'buy' ? 1 : -1
    return (await c('POST', `/api/duels/${code}/rounds/1/decide`, { side, sl: s.cut.close - dir * s.minStop * 4, tp: null })).body
  }
  assert.equal((await play(a, 'buy')).waiting, true)
  assert.deepEqual((await a('GET', '/api/insights/path')).body, { total: 0, count: 0, base: 0, duels: [] }, 'nothing before the opponent is done')
  const open = (await a('GET', '/api/duels')).body.items[0]
  assert.deepEqual(open.results, [], 'own result hidden until the round runs for both')
  assert.equal(open.players.find((p: { nickname: string }) => p.nickname === 'bob').totalR, null)
  await play(b, 'sell')
  const mine = (await a('POST', `/api/duels/${code}/rounds/1/decide`, {})).body.outcome
  const h = (await a('GET', '/api/insights/path')).body
  assert.equal(h.count, 1)
  assert.equal(h.total, mine.r)
  assert.equal(h.duels[0].opponent, 'bob')
  const path = h.duels[0].rounds[0].path as number[][]
  assert.ok(path.length >= 1 && path.length <= 4)
  assert.equal(path.at(-1)![3], Math.round(mine.r * 100), 'the last candle closes on the result')
  for (const [o, hi, lo, c] of path) assert.ok(hi >= Math.max(o, c) && lo <= Math.min(o, c))
  const rev = (await a('GET', `/api/duels/${code}/rounds/1/review`)).body.trades.find((t: { me: boolean }) => t.me)
  assert.equal(rev.best, Math.max(0, ...path.map((x) => x[1])) / 100)
  assert.equal((await a('GET', '/api/stats')).body.practice.length, 1)
})

test('shared card: upload signed in, public page with the card as link banner', async () => {
  const { client } = setup()
  const a = client()
  const anon = client()
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
  const path = `/api/shares?title=${encodeURIComponent('Won a duel <b>: +2.00R')}`
  assert.equal((await anon('POST', path, jpeg)).status, 401, 'sign in first')
  await a('POST', '/api/auth/guest', { nickname: 'alice' })
  assert.equal((await a('POST', path, new Uint8Array([1, 2, 3]))).status, 400, 'only images')
  const up = await a('POST', path, jpeg)
  assert.equal(up.status, 201)
  assert.match(up.body.path, /^\/s\/[A-Za-z0-9_-]{10}$/)
  const page = await anon('GET', up.body.path)
  assert.equal(page.status, 200)
  assert.match(page.body, /<meta name="twitter:card" content="summary_large_image" \/>/)
  assert.ok(page.body.includes(`/api/shares/${up.body.id}.jpg`), 'og:image points at the card')
  assert.ok(page.body.includes('Won a duel &#60;b&#62;: +2.00R') && !page.body.includes('<b>:'), 'title escaped')
  const img = await anon('GET', `/api/shares/${up.body.id}.jpg`)
  assert.equal(img.status, 200)
  assert.deepEqual(img.body, jpeg)
  assert.match(img.headers.get('cache-control')!, /immutable/)
  assert.equal((await anon('GET', '/s/nope')).status, 302, 'unknown card goes home')
})

test('random opponent: queue, match only while the creator is in the lobby, same settings only', async () => {
  const { client, tick } = setup()
  const [a, b, c, e] = [client(), client(), client(), client()]
  await a('POST', '/api/auth/guest', { nickname: 'alice' })
  await b('POST', '/api/auth/guest', { nickname: 'bob' })
  await c('POST', '/api/auth/guest', { nickname: 'carol' })
  await e('POST', '/api/auth/guest', { nickname: 'erin' })
  const Q = { rounds: 3, analysisSec: 60 }

  const qa = (await a('POST', '/api/duels/match', Q)).body
  assert.equal(qa.matched, false, 'nobody waiting: alice is queued')
  assert.equal((await a('POST', '/api/duels/match', Q)).body.code, qa.code, 'asking again keeps the same queued duel')
  const lobby = (await a('POST', `/api/duels/${qa.code}/rounds/1/start`)).body
  assert.equal(lobby.waiting, 'join')
  assert.equal(lobby.matching, true)

  const other = (await e('POST', '/api/duels/match', { rounds: 5, analysisSec: 60 })).body
  assert.notEqual(other.code, qa.code, 'other settings do not match')
  assert.equal(other.matched, false)

  tick(60)
  const stale = (await b('POST', '/api/duels/match', Q)).body
  assert.equal(stale.matched, false, 'alice left the lobby a minute ago: bob is queued instead')
  assert.notEqual(stale.code, qa.code)

  await a('POST', `/api/duels/${qa.code}/rounds/1/start`) // alice is back in her lobby
  // bob's own queue is older but he is not in its lobby; carol gets the fresh one (alice)
  const hit = (await c('POST', '/api/duels/match', Q)).body
  assert.equal(hit.matched, true)
  assert.equal(hit.code, qa.code)
  const d = (await c('GET', `/api/duels/${qa.code}`)).body
  assert.equal(d.member, true)
  assert.deepEqual(d.players.map((p: { nickname: string }) => p.nickname).sort(), ['alice', 'carol'])
  assert.equal((await a('POST', `/api/duels/${qa.code}/rounds/1/start`)).body.waiting, 'ready', 'alice now waits for carol to be ready')
  assert.equal((await e('POST', '/api/duels/match', Q)).body.code !== qa.code, true, 'a full duel leaves the queue')
})

test('rematch: same settings, new slices, both players land in the one new duel', async () => {
  const { client } = setup()
  const [a, b, c] = [client(), client(), client()]
  await a('POST', '/api/auth/guest', { nickname: 'alice' })
  await b('POST', '/api/auth/guest', { nickname: 'bob' })
  await c('POST', '/api/auth/guest', { nickname: 'carol' })
  const { code } = (await a('POST', '/api/duels', { mode: 'async', ...PARAMS, rounds: 1, hardcore: true })).body
  await b('POST', `/api/duels/${code}/join`)
  assert.equal((await a('POST', `/api/duels/${code}/rematch`)).status, 409, 'not finished yet')
  await a('POST', `/api/duels/${code}/rounds/1/start`)
  await b('POST', `/api/duels/${code}/rounds/1/start`)
  await a('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'skip' })
  await b('POST', `/api/duels/${code}/rounds/1/decide`, { side: 'skip' })
  assert.equal((await a('GET', `/api/duels/${code}`)).body.rematch, null)
  assert.equal((await c('POST', `/api/duels/${code}/rematch`)).status, 403, 'only the two players')

  const r1 = (await b('POST', `/api/duels/${code}/rematch`)).body
  assert.notEqual(r1.code, code)
  assert.deepEqual((await a('GET', `/api/duels/${code}`)).body.rematch, { code: r1.code, by: 'bob', joined: false }, 'alice sees bob asked')
  assert.deepEqual((await b('POST', `/api/duels/${r1.code}/rounds/1/start`)).body, { waiting: 'join', round: 1, rounds: 1, opponent: null, rematch: 'alice' })

  const r2 = (await a('POST', `/api/duels/${code}/rematch`)).body
  assert.equal(r2.code, r1.code, 'alice joins bob\'s rematch')
  assert.equal((await a('GET', `/api/duels/${code}`)).body.rematch.joined, true)
  assert.equal((await b('POST', `/api/duels/${code}/rematch`)).body.code, r1.code, 'asking again changes nothing')
  const next = (await a('GET', `/api/duels/${r1.code}`)).body
  assert.deepEqual([next.rounds.length, next.analysisSec, next.hardcore, next.sync], [1, 60, true, true], 'same settings')
  assert.equal(next.players.length, 2)

  const { code: solo } = (await a('POST', '/api/duels', { mode: 'solo', ...PARAMS, rounds: 1 })).body
  await a('POST', `/api/duels/${solo}/rounds/1/start`)
  await a('POST', `/api/duels/${solo}/rounds/1/decide`, { side: 'skip' })
  assert.equal((await a('POST', `/api/duels/${solo}/rematch`)).status, 409, 'solo: play again instead')
})
