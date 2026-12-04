/**
 * Duel API (async + solo). The server owns everything that decides a round:
 * it picks cuts, sends only candles up to the cut, times the analysis, validates and scores
 * the decision with the shared engine, and only then sends the candles after the cut.
 */
import type { Context, Hono } from 'hono'
import { randomInt } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Bar, TF } from '../../web/src/types.ts'
import {
  DUEL_TFS,
  SNAPSHOT_COUNT,
  TF_SEC,
  checkDecision,
  findCut,
  floorIdx,
  makeNorm,
  minStop,
  normBar,
  normPrice,
  normTime,
  realPrice,
  runDecision,
  snapshotTF,
  type Decision,
  type Norm,
  type Outcome,
} from '../../web/src/engine/duel.ts'
import { rExtremes, rPath, type RPath } from '../../web/src/engine/rpath.ts'
import { lessonOf, type Lesson } from '../../web/src/engine/lesson.ts'
import type { Env } from './app.ts'
import { HttpError, json } from './http.ts'
import type { MarketData, MarketSource } from './market.ts'
import { instrument } from '../../web/src/instruments.ts'

/** seconds of network slack on top of the analysis timer */
export const GRACE = 5
/** once your opponent has locked in, you have at most this many seconds left */
export /** a queued duel can be matched while its creator polled the lobby within this many seconds */
const MATCH_FRESH = 15
const OPPONENT_CUT = 30
const DAY = 86400
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
/** timeframes a finished round can be reviewed in, and how many candles before the cut each shows */
const REVIEW_TFS = ['M1', 'M5', 'M15', 'H1'] as const
const REVIEW_BEFORE = 150

interface DuelRow {
  id: number
  code: string
  mode: 'solo' | 'async'
  rounds: number
  analysis_sec: number
  run_minutes: number
  hardcore: number
  pair: string
  status: 'open' | 'done'
  created_by: number
  created_at: number
  /** 1 = rounds start together and run together (duels against an opponent made after that rule) */
  sync: number
  /** 1 = in the random-opponent queue */
  public: number
  seen_at: number | null
  /** the finished duel this one is a rematch of */
  rematch_of: number | null
}
interface RoundRow {
  round_no: number
  cut_time: number
  k: number
  symbol: string
  /** sync duels: when both players were ready, the analysis timer starts here for both */
  started_at: number | null
}
interface DecisionRow {
  round_no: number
  user_id: number
  sent_at: number
  submitted_at: number | null
  side: string | null
  sl: number | null
  tp: number | null
  entry: number | null
  exit: number | null
  exit_time: number | null
  reason: string | null
  r: number | null
  order_type: string | null
  order_price: number | null
  path: string | null
  note: string | null
}

const pick = <T extends readonly unknown[]>(v: unknown, allowed: T, field: string): T[number] => {
  if (!allowed.includes(v)) throw new HttpError(400, `Invalid ${field.toLowerCase()}.`)
  return v as T[number]
}

export function mountDuels(app: Hono<Env>, db: DatabaseSync, source: MarketSource | null, now: () => number) {
  const needSource = (): MarketSource => {
    if (!source) throw new HttpError(503, 'Candle data is not available on the server yet.')
    return source
  }
  /** Duels are a game, not a broker account: every candle is read without spread, so buy and sell
   *  fill, stop and take profit at the one price on the chart. Replay and backtest keep the spread. */
  const needMarket = (symbol: string): MarketData => {
    const m = needSource().of(symbol)
    return { span: () => m.span(), bars: async (tf, from, to) => (await m.bars(tf, from, to)).map((b) => (b.spread ? { ...b, spread: 0 } : b)) }
  }

  const duelByCode = (code: string): DuelRow => {
    const d = db.prepare('SELECT * FROM duels WHERE code = ?').get(code.toUpperCase()) as DuelRow | undefined
    if (!d) throw new HttpError(404, 'Duel not found.')
    return d
  }
  const players = (duelId: number) =>
    db
      .prepare('SELECT p.user_id, u.nickname, p.finished_at, p.total_r FROM duel_players p JOIN users u ON u.id = p.user_id WHERE p.duel_id = ? ORDER BY p.joined_at')
      .all(duelId) as { user_id: number; nickname: string; finished_at: number | null; total_r: number | null }[]
  const isMember = (duelId: number, userId: number) => !!db.prepare('SELECT 1 FROM duel_players WHERE duel_id = ? AND user_id = ?').get(duelId, userId)
  const roundOf = (duelId: number, n: number) => {
    const r = db.prepare('SELECT round_no, cut_time, k, symbol, started_at FROM duel_rounds WHERE duel_id = ? AND round_no = ?').get(duelId, n) as RoundRow | undefined
    if (!r) throw new HttpError(404, 'Round not found.')
    return r
  }
  const decisions = (duelId: number, userId?: number) =>
    (userId === undefined
      ? db.prepare('SELECT * FROM duel_decisions WHERE duel_id = ? ORDER BY round_no').all(duelId)
      : db.prepare('SELECT * FROM duel_decisions WHERE duel_id = ? AND user_id = ? ORDER BY round_no').all(duelId, userId)) as unknown as DecisionRow[]
  /** next round to play, or null when finished */
  const currentRound = (d: DuelRow, userId: number) => {
    const done = decisions(d.id, userId).filter((x) => x.side !== null).length
    return done < d.rounds ? done + 1 : null
  }

  /** Mark the duel done once every player finished (solo: 1 player, async: 2). */
  const settle = (d: DuelRow) => {
    const ps = players(d.id)
    const need = d.mode === 'solo' ? 1 : 2
    if (ps.length >= need && ps.every((p) => p.finished_at !== null)) db.prepare("UPDATE duels SET status = 'done' WHERE id = ?").run(d.id)
  }

  const store = (d: DuelRow, userId: number, n: number, o: Outcome, timeout: boolean, path: RPath = []) => {
    db.prepare(
      'UPDATE duel_decisions SET submitted_at = ?, side = ?, sl = ?, tp = ?, entry = ?, exit = ?, exit_time = ?, reason = ?, r = ?, order_type = ?, order_price = ?, path = ? WHERE duel_id = ? AND round_no = ? AND user_id = ?',
    ).run(now(), o.side, o.sl, o.tp, o.entry, o.exit, o.exitTime, timeout ? 'timeout' : o.reason, o.r, o.type ?? null, o.price ?? null, JSON.stringify(path), d.id, n, userId)
    if (n === d.rounds) {
      const total = decisions(d.id, userId).reduce((s, x) => s + (x.r ?? 0), 0)
      db.prepare('UPDATE duel_players SET finished_at = ?, total_r = ? WHERE duel_id = ? AND user_id = ?').run(now(), Math.round(total * 1000) / 1000, d.id, userId)
      settle(d)
    }
  }

  const SKIP: Outcome = { side: 'skip', r: 0, reason: 'skip', entry: null, exit: null, exitTime: null, sl: null, tp: null }

  const isSync = (d: DuelRow) => d.mode === 'async' && !!d.sync
  const decisionOf = (d: DuelRow, n: number, userId: number) =>
    db.prepare('SELECT * FROM duel_decisions WHERE duel_id = ? AND round_no = ? AND user_id = ?').get(d.id, n, userId) as DecisionRow | undefined
  const opponentOf = (d: DuelRow, userId: number) => players(d.id).find((p) => p.user_id !== userId) ?? null

  /**
   * When a player's analysis time for a round ends (unix s), or null while a sync round waits for both players.
   * Sync: one clock for both from started_at, and once the opponent locked in an order or a skip,
   * at most OPPONENT_CUT seconds more.
   */
  const deadline = (d: DuelRow, x: DecisionRow): number | null => {
    if (!isSync(d)) return x.sent_at + d.analysis_sec
    const r = roundOf(d.id, x.round_no)
    if (r.started_at === null) return null
    let end = r.started_at + d.analysis_sec
    const opp = db
      .prepare('SELECT submitted_at, reason FROM duel_decisions WHERE duel_id = ? AND round_no = ? AND user_id <> ? AND side IS NOT NULL')
      .get(d.id, x.round_no, x.user_id) as { submitted_at: number | null; reason: string | null } | undefined
    if (opp && opp.submitted_at !== null && opp.reason !== 'timeout') end = Math.min(end, Math.max(r.started_at, opp.submitted_at) + OPPONENT_CUT)
    return end
  }

  /** Rounds whose analysis time ran out without a decision become skips (every player's: a sync round waits on both). */
  const sweep = (d: DuelRow) => {
    for (const x of decisions(d.id)) {
      if (x.side !== null) continue
      const end = deadline(d, x)
      if (end !== null && now() > end + GRACE) store(d, x.user_id, x.round_no, SKIP, true)
    }
  }

  /** Sync duels: a round's result is shown only once every player decided it. */
  const settledRound = (d: DuelRow, n: number) => {
    if (!isSync(d)) return true
    const ps = players(d.id)
    const done = db.prepare('SELECT COUNT(*) AS n FROM duel_decisions WHERE duel_id = ? AND round_no = ? AND side IS NOT NULL').get(d.id, n) as { n: number }
    return ps.length >= 2 && done.n >= ps.length
  }

  // ---------- market helpers ----------

  /** Cuts for every round; `pool` = instruments to draw from (one each round, at random). */
  async function pickRounds(src: MarketSource, pool: string[], count: number, runMinutes: number): Promise<{ symbol: string; cut: number; k: number }[]> {
    const spans = new Map<string, { from: number; to: number }>()
    const out: { symbol: string; cut: number; k: number }[] = []
    for (let tries = 0; out.length < count && tries < count * 40; tries++) {
      const symbol = pool[randomInt(0, pool.length)]
      const m = src.of(symbol)
      if (!spans.has(symbol)) spans.set(symbol, await m.span())
      const span = spans.get(symbol)!
      const lo = span.from + 45 * DAY // enough history for H4/D1 context
      const hi = span.to - 2 * DAY - runMinutes * 60
      if (hi <= lo) continue
      const t = lo + randomInt(0, hi - lo)
      const m1 = await m.bars('M1', t, t + 3 * DAY)
      if (m1.length < runMinutes + 2) continue
      const i = findCut(m1, randomInt(0, Math.max(1, Math.min(m1.length - runMinutes - 1, 1440))), runMinutes)
      if (i < 0) continue
      const cut = m1[i].time
      if (out.some((x) => x.symbol === symbol && Math.abs(x.cut - cut) < DAY)) continue
      out.push({ symbol, cut, k: Math.round((0.7 + randomInt(0, 701) / 1000) * 1000) / 1000 })
    }
    if (out.length < count) throw new HttpError(503, 'Could not pick chart slices. Try again.')
    return out
  }

  async function cutContext(m: MarketData, r: RoundRow) {
    const m1 = await m.bars('M1', r.cut_time - 5 * DAY, r.cut_time + 1)
    const i = floorIdx(m1, r.cut_time)
    if (i < 0 || m1[i].time !== r.cut_time) throw new HttpError(503, 'The slice candle was not found.')
    // every pair moves on screen about like gold: k x the instrument's scale
    return { m1, cut: m1[i], norm: makeNorm(m1[i], r.k * instrument(r.symbol).duelScale) }
  }

  async function future(m: MarketData, r: RoundRow, runMinutes: number) {
    return (await m.bars('M1', r.cut_time + 1, r.cut_time + runMinutes * 60 * 2 + 3600)).slice(0, runMinutes)
  }

  const outcomeOut = (n: Norm, o: Outcome) => ({
    side: o.side,
    type: o.type ?? 'market',
    price: o.price === null || o.price === undefined ? null : normPrice(n, o.price),
    r: o.r,
    reason: o.reason,
    entry: o.entry === null ? null : normPrice(n, o.entry),
    exit: o.exit === null ? null : normPrice(n, o.exit),
    exitTime: o.exitTime === null ? null : normTime(n, o.exitTime),
    sl: o.sl === null ? null : normPrice(n, o.sl),
    tp: o.tp === null ? null : normPrice(n, o.tp),
  })
  const rowOutcome = (x: DecisionRow): Outcome => ({
    side: (x.side ?? 'skip') as Outcome['side'],
    type: (x.order_type ?? 'market') as Outcome['type'],
    price: x.order_price,
    r: x.r ?? 0,
    reason: (x.reason ?? 'skip') as Outcome['reason'],
    entry: x.entry,
    exit: x.exit,
    exitTime: x.exit_time,
    sl: x.sl,
    tp: x.tp,
  })

  // ---------- routes ----------

  const ROUND_COUNTS = [1, 3, 5, 7, 10] as const
  // analysis modes: Kilat 60 s, Normal 180 s, Mendalam 600 s (older values still accepted)
  const ANALYSIS = [30, 60, 90, 120, 180, 300, 600] as const

  interface NewDuel {
    mode: 'solo' | 'async'
    rounds: number
    analysisSec: number
    runMinutes: number
    hardcore: boolean
    pair: string
    public: boolean
    rematchOf?: number
  }
  const rematchOf = (id: number) => db.prepare('SELECT * FROM duels WHERE rematch_of = ? ORDER BY id LIMIT 1').get(id) as DuelRow | undefined
  const createDuel = async (userId: number, o: NewDuel) => {
    const src = needSource()
    const available = await src.symbols()
    const chosen = await pickRounds(src, o.pair === 'random' ? available : [o.pair], o.rounds, o.runMinutes)
    // both players may ask for the rematch at once: whoever got here second uses the first one's duel
    if (o.rematchOf !== undefined) {
      const first = rematchOf(o.rematchOf)
      if (first) return first.code
    }
    let code = ''
    for (let i = 0; i < 8; i++) code += CODE_CHARS[randomInt(0, CODE_CHARS.length)]
    db.exec('BEGIN')
    try {
      const r = db
        .prepare(
          "INSERT INTO duels (code, mode, rounds, analysis_sec, run_minutes, hardcore, pair, status, created_by, created_at, sync, public, seen_at, rematch_of) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)",
        )
        .run(code, o.mode, o.rounds, o.analysisSec, o.runMinutes, o.hardcore ? 1 : 0, o.pair, userId, now(), o.mode === 'async' ? 1 : 0, o.public ? 1 : 0, o.public ? now() : null, o.rematchOf ?? null)
      const id = Number(r.lastInsertRowid)
      chosen.forEach((x, i) => db.prepare('INSERT INTO duel_rounds (duel_id, round_no, cut_time, k, symbol) VALUES (?, ?, ?, ?, ?)').run(id, i + 1, x.cut, x.k, x.symbol))
      db.prepare('INSERT INTO duel_players (duel_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, userId, now())
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    return code
  }

  app.post('/api/duels', async (c) => {
    const b = await json(c)
    const mode = pick(b.mode, ['solo', 'async'] as const, 'Mode')
    const rounds = pick(b.rounds, ROUND_COUNTS, 'Round count')
    const analysisSec = pick(b.analysisSec, ANALYSIS, 'Analysis time')
    // the result always runs one day after the decision, the same for everyone
    const runMinutes = b.runMinutes === undefined ? 1440 : pick(b.runMinutes, [30, 60, 90, 120, 240, 1440] as const, 'Run window')
    const available = await needSource().symbols()
    const pair = b.pair === undefined || b.pair === 'random' ? 'random' : pick(b.pair, available, 'Pair')
    const code = await createDuel(c.get('user').id, { mode, rounds, analysisSec, runMinutes, hardcore: b.hardcore === true, pair, public: false })
    return c.json({ code }, 201)
  })

  /**
   * Random opponent: join the oldest queued duel with the same rounds and time whose creator is in its lobby
   * right now (seen within MATCH_FRESH seconds), or else put a new duel in the queue and wait there.
   * Queued duels are ordinary sync duels, so the invite code still works for them.
   */
  app.post('/api/duels/match', async (c) => {
    const b = await json(c)
    const rounds = pick(b.rounds, ROUND_COUNTS, 'Round count')
    const analysisSec = pick(b.analysisSec, ANALYSIS, 'Analysis time')
    const user = c.get('user')
    const open = (mine: boolean) =>
      db
        .prepare(
          `SELECT d.* FROM duels d WHERE d.public = 1 AND d.status = 'open' AND d.rounds = ? AND d.analysis_sec = ?
             AND ${mine ? 'd.created_by = ?' : 'd.created_by <> ? AND d.seen_at >= ?'}
             AND (SELECT COUNT(*) FROM duel_players p WHERE p.duel_id = d.id) = 1
           ORDER BY d.created_at LIMIT 1`,
        )
        .get(...(mine ? [rounds, analysisSec, user.id] : [rounds, analysisSec, user.id, now() - MATCH_FRESH])) as DuelRow | undefined
    const other = open(false)
    if (other) {
      db.prepare('INSERT INTO duel_players (duel_id, user_id, joined_at) VALUES (?, ?, ?)').run(other.id, user.id, now())
      db.prepare('UPDATE duels SET public = 0 WHERE id = ?').run(other.id)
      return c.json({ code: other.code, matched: true })
    }
    // already waiting in the queue with these settings: back to that one
    const own = open(true)
    if (own) {
      db.prepare('UPDATE duels SET seen_at = ? WHERE id = ?').run(now(), own.id)
      return c.json({ code: own.code, matched: false })
    }
    const code = await createDuel(user.id, { mode: 'async', rounds, analysisSec, runMinutes: 1440, hardcore: false, pair: 'random', public: true })
    return c.json({ code, matched: false }, 201)
  })

  app.get('/api/duels', (c) => {
    const user = c.get('user')
    const rows = db
      .prepare('SELECT d.* FROM duels d JOIN duel_players p ON p.duel_id = d.id WHERE p.user_id = ? ORDER BY d.created_at DESC LIMIT 100')
      .all(user.id) as unknown as DuelRow[]
    return c.json({
      items: rows.map((d) => {
        sweep(d)
        const ps = players(d.id)
        const fresh = db.prepare('SELECT status FROM duels WHERE id = ?').get(d.id) as { status: string }
        return {
          code: d.code,
          mode: d.mode,
          rounds: d.rounds,
          status: fresh.status,
          created_at: d.created_at,
          analysisSec: d.analysis_sec,
          pair: d.pair,
          nextRound: currentRound(d, user.id),
          // your own result per round played so far
          results: decisions(d.id, user.id)
            .filter((x) => x.side !== null && settledRound(d, x.round_no))
            .map((x) => x.r ?? 0),
          sync: isSync(d),
          players: ps.map((p) => ({
            nickname: p.nickname,
            finished: p.finished_at !== null,
            totalR: fresh.status === 'done' || (p.user_id === user.id && !isSync(d)) ? p.total_r : null,
          })),
        }
      }),
    })
  })

  app.get('/api/duels/:code', (c) => {
    const user = c.get('user')
    const d = duelByCode(c.req.param('code'))
    const params = { code: d.code, mode: d.mode, rounds: d.rounds, analysisSec: d.analysis_sec, runMinutes: d.run_minutes, hardcore: !!d.hardcore, pair: d.pair, sync: isSync(d) }
    const member = isMember(d.id, user.id)
    const ps = players(d.id)
    if (!member) {
      const joinable = d.mode === 'async' && ps.length < 2
      return c.json({ ...params, member: false, joinable, players: ps.map((p) => ({ nickname: p.nickname })) })
    }
    sweep(d)
    const status = (db.prepare('SELECT status FROM duels WHERE id = ?').get(d.id) as { status: string }).status
    const done = status === 'done'
    const rounds = (db.prepare('SELECT round_no, cut_time, k, symbol FROM duel_rounds WHERE duel_id = ? ORDER BY round_no').all(d.id) as unknown as RoundRow[]).map((r) => {
      const all = decisions(d.id).filter((x) => x.round_no === r.round_no && x.side !== null)
      const visible = done ? all : all.filter((x) => x.user_id === user.id && settledRound(d, r.round_no))
      return {
        round: r.round_no,
        // the real date and scale are revealed only after the duel is over
        realTime: done ? r.cut_time : null,
        k: done ? r.k : null,
        symbol: done ? r.symbol : null,
        results: visible.map((x) => ({
          nickname: ps.find((p) => p.user_id === x.user_id)?.nickname ?? '?',
          side: x.side,
          r: x.r,
          reason: x.reason,
          // real prices only once the duel is over, like the date
          ...(done ? { type: x.order_type ?? 'market', price: x.order_price, entry: x.entry, exit: x.exit, exitTime: x.exit_time, sl: x.sl, tp: x.tp } : {}),
        })),
      }
    })
    // a rematch someone asked for: who, and whether you are in it already
    const re = done ? rematchOf(d.id) : undefined
    const rematch = re
      ? { code: re.code, by: ps.find((p) => p.user_id === re.created_by)?.nickname ?? null, joined: isMember(re.id, user.id) }
      : null
    return c.json({
      ...params,
      member: true,
      status,
      rematch,
      nextRound: currentRound(d, user.id),
      players: players(d.id).map((p) => ({ nickname: p.nickname, finished: p.finished_at !== null, totalR: done || (p.user_id === user.id && !isSync(d)) ? p.total_r : null })),
      rounds,
    })
  })

  /**
   * Rematch a finished duel against the same opponent: the first to ask makes a new duel with the same settings
   * (new chart slices), the second lands in that same duel. Answers its code; round 1's lobby waits for the other.
   */
  app.post('/api/duels/:code/rematch', async (c) => {
    const user = c.get('user')
    const d = duelByCode(c.req.param('code'))
    if (!isMember(d.id, user.id)) throw new HttpError(403, 'You are not a player in this duel.')
    sweep(d)
    const ps = players(d.id)
    const status = (db.prepare('SELECT status FROM duels WHERE id = ?').get(d.id) as { status: string }).status
    if (status !== 'done') throw new HttpError(409, 'Finish this duel first.')
    if (d.mode !== 'async' || ps.length < 2) throw new HttpError(409, 'A rematch needs an opponent. Play again instead.')
    let code = rematchOf(d.id)?.code
    code ??= await createDuel(user.id, {
      mode: 'async',
      rounds: d.rounds,
      analysisSec: d.analysis_sec,
      runMinutes: d.run_minutes,
      hardcore: !!d.hardcore,
      pair: d.pair,
      public: false,
      rematchOf: d.id,
    })
    const next = duelByCode(code)
    if (!isMember(next.id, user.id)) {
      if (players(next.id).length >= 2) throw new HttpError(409, 'This rematch is full.')
      db.prepare('INSERT INTO duel_players (duel_id, user_id, joined_at) VALUES (?, ?, ?)').run(next.id, user.id, now())
    }
    return c.json({ code })
  })

  app.post('/api/duels/:code/join', (c) => {
    const user = c.get('user')
    const d = duelByCode(c.req.param('code'))
    if (isMember(d.id, user.id)) return c.json({ ok: true })
    if (d.mode !== 'async' || players(d.id).length >= 2) throw new HttpError(409, 'This duel is full.')
    db.prepare('INSERT INTO duel_players (duel_id, user_id, joined_at) VALUES (?, ?, ?)').run(d.id, user.id, now())
    return c.json({ ok: true })
  })

  const roundParam = (c: Context) => {
    const n = Number(c.req.param('n'))
    if (!Number.isInteger(n) || n < 1) throw new HttpError(404, 'Round not found.')
    return n
  }

  app.post('/api/duels/:code/rounds/:n/start', async (c) => {
    const user = c.get('user')
    const d = duelByCode(c.req.param('code'))
    if (!isMember(d.id, user.id)) throw new HttpError(403, 'You are not a player in this duel.')
    const n = roundParam(c)
    sweep(d)
    const next = currentRound(d, user.id)
    if (next !== n) throw new HttpError(409, next === null ? 'The duel is finished.' : `Round ${next} is next.`)
    let r = roundOf(d.id, n)
    const m = needMarket(r.symbol)
    let row = decisionOf(d, n, user.id)
    if (!row) {
      // sync duels: this row says you are ready; the clock starts once your opponent is too
      db.prepare('INSERT INTO duel_decisions (duel_id, round_no, user_id, sent_at) VALUES (?, ?, ?, ?)').run(d.id, n, user.id, now())
      row = decisionOf(d, n, user.id)!
    }
    const opp = opponentOf(d, user.id)
    if (isSync(d)) {
      if (r.started_at === null && opp && decisionOf(d, n, opp.user_id)) {
        db.prepare('UPDATE duel_rounds SET started_at = ? WHERE duel_id = ? AND round_no = ? AND started_at IS NULL').run(now(), d.id, n)
        r = roundOf(d.id, n)
      }
      if (r.started_at === null) {
        // a queued duel stays matchable only while its creator sits in this lobby
        if (!opp && d.public) db.prepare('UPDATE duels SET seen_at = ? WHERE id = ?').run(now(), d.id)
        // rematch: the opponent from the finished duel is the one expected
        const invited = !opp && d.rematch_of !== null ? players(d.rematch_of).find((p) => p.user_id !== user.id)?.nickname : undefined
        return c.json({
          waiting: opp ? 'ready' : 'join',
          round: n,
          rounds: d.rounds,
          opponent: opp?.nickname ?? null,
          ...(!opp && d.public ? { matching: true } : {}),
          ...(invited ? { rematch: invited } : {}),
        })
      }
    }
    const { m1, cut, norm } = await cutContext(m, r)
    const bars: Partial<Record<TF, Bar[]>> = {}
    for (const tf of DUEL_TFS) {
      const count = SNAPSHOT_COUNT[tf]
      const src = tf === 'M1' ? [] : await m.bars(tf, r.cut_time - count * TF_SEC[tf] * 2 - 5 * DAY, r.cut_time + 1)
      bars[tf] = snapshotTF(src, m1, r.cut_time, count, tf === 'M1').map((b) => normBar(norm, b))
    }
    return c.json({
      round: n,
      rounds: d.rounds,
      analysisSec: d.analysis_sec,
      runMinutes: d.run_minutes,
      hardcore: !!d.hardcore,
      remaining: Math.max(0, deadline(d, row)! - now()),
      sync: isSync(d),
      opponent: opp?.nickname ?? null,
      opponentDecided: !!(opp && decisionOf(d, n, opp.user_id)?.side),
      minStop: Math.round(minStop(m1.slice(0, floorIdx(m1, r.cut_time) + 1)) * norm.k * 1000) / 1000,
      cut: normBar(norm, cut),
      bars,
    })
  })

  /** Sync duels, polled while a round is on: has it started, how long you have, has your opponent locked in. */
  app.get('/api/duels/:code/rounds/:n/clock', (c) => {
    const user = c.get('user')
    const d = duelByCode(c.req.param('code'))
    if (!isMember(d.id, user.id)) throw new HttpError(403, 'You are not a player in this duel.')
    const n = roundParam(c)
    sweep(d)
    const row = decisionOf(d, n, user.id)
    const opp = opponentOf(d, user.id)
    const end = row ? deadline(d, row) : null
    const oppRow = opp ? decisionOf(d, n, opp.user_id) : undefined
    return c.json({
      started: end !== null,
      remaining: end === null ? null : Math.max(0, end - now()),
      decided: !!row?.side,
      opponent: opp?.nickname ?? null,
      opponentReady: !!oppRow,
      opponentDecided: !!oppRow?.side,
      settled: settledRound(d, n),
    })
  })

  app.post('/api/duels/:code/rounds/:n/decide', async (c) => {
    const user = c.get('user')
    const d = duelByCode(c.req.param('code'))
    if (!isMember(d.id, user.id)) throw new HttpError(403, 'You are not a player in this duel.')
    const n = roundParam(c)
    const row = decisionOf(d, n, user.id)
    if (!row) throw new HttpError(409, 'The round has not started.')
    const until = deadline(d, row)
    if (until === null) throw new HttpError(409, 'The round has not started: your opponent is not ready yet.')
    const r = roundOf(d.id, n)
    const m = needMarket(r.symbol)
    const { m1, cut, norm } = await cutContext(m, r)

    let outcome: Outcome
    let path: RPath = []
    let timeout = false
    if (row.side !== null) outcome = rowOutcome(row)
    else {
      const b = await json(c)
      const side = pick(b.side, ['buy', 'sell', 'skip'] as const, 'Decision')
      const late = now() > until + GRACE
      if (late) {
        outcome = SKIP
        timeout = true
      } else {
        const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? realPrice(norm, v) : null)
        const type = b.type === undefined ? 'market' : pick(b.type, ['market', 'limit', 'stop'] as const, 'Order type')
        const dec: Decision = { side, type, price: type === 'market' ? null : num(b.price), sl: num(b.sl), tp: b.tp === null || b.tp === undefined ? null : num(b.tp) }
        const stop = minStop(m1.slice(0, floorIdx(m1, r.cut_time) + 1))
        const err = checkDecision(dec, cut, stop, (x) => (x * norm.k).toFixed(2))
        if (err) throw new HttpError(400, err)
        const run = await future(m, r, d.run_minutes)
        outcome = runDecision(cut, run, dec)
        path = rPath(outcome, run)
      }
      store(d, user.id, n, outcome, timeout, path)
      const note = typeof b.note === 'string' ? b.note.trim().slice(0, 140) : ''
      if (note) db.prepare('UPDATE duel_decisions SET note = ? WHERE duel_id = ? AND round_no = ? AND user_id = ?').run(note, d.id, n, user.id)
    }

    // sync: the result runs for both at once, when the opponent has decided too (or ran out of time)
    if (isSync(d)) {
      sweep(d)
      if (!settledRound(d, n)) {
        const opp = opponentOf(d, user.id)
        const oppRow = opp ? decisionOf(d, n, opp.user_id) : undefined
        const oppEnd = oppRow ? deadline(d, oppRow) : null
        return c.json({ waiting: true, opponent: opp?.nickname ?? null, opponentLeft: oppEnd === null ? null : Math.max(0, oppEnd - now()) })
      }
    }

    // only now: the candles after the cut, plus where each timeframe starts a new candle
    const fut = await future(m, r, d.run_minutes)
    const end = fut.length ? fut[fut.length - 1].time : r.cut_time
    const breaks: Partial<Record<TF, number[]>> = {}
    for (const tf of DUEL_TFS) {
      if (tf === 'M1') continue
      breaks[tf] = (await m.bars(tf, r.cut_time + 1, end + 1)).map((b) => normTime(norm, b.time))
    }
    const me = db.prepare('SELECT finished_at, total_r FROM duel_players WHERE duel_id = ? AND user_id = ?').get(d.id, user.id) as {
      finished_at: number | null
      total_r: number | null
    }
    return c.json({
      outcome: { ...outcomeOut(norm, outcome), reason: timeout ? 'timeout' : (row.reason ?? outcome.reason) },
      future: fut.map((b) => normBar(norm, b)),
      breaks,
      finished: me.finished_at !== null,
      totalR: me.total_r,
      // the pair is revealed once you have decided
      symbol: r.symbol,
    })
  })

  /**
   * Review of a finished round: real candles around the cut and every player's trade in real prices,
   * so a player can see where it entered, where it left and where SL/TP sat.
   */
  app.get('/api/duels/:code/rounds/:n/review', async (c) => {
    const user = c.get('user')
    const d = duelByCode(c.req.param('code'))
    if (!isMember(d.id, user.id)) throw new HttpError(403, 'You are not a player in this duel.')
    sweep(d)
    const status = (db.prepare('SELECT status FROM duels WHERE id = ?').get(d.id) as { status: string }).status
    if (status !== 'done') throw new HttpError(409, 'The review opens once every player has finished the duel.')
    const n = roundParam(c)
    const tf = c.req.query('tf') === undefined ? 'M5' : pick(c.req.query('tf'), REVIEW_TFS, 'Timeframe')
    const r = roundOf(d.id, n)
    const m = needMarket(r.symbol)
    const { cut, m1 } = await cutContext(m, r)
    const fut = await future(m, r, d.run_minutes)
    const runEnd = fut.length ? fut[fut.length - 1].time : r.cut_time
    const step = TF_SEC[tf]
    const tail = Math.max(step * 20, 3600)
    const bars = await m.bars(tf, r.cut_time - REVIEW_BEFORE * step, runEnd + tail)
    const ps = players(d.id)
    const trades = decisions(d.id)
      .filter((x) => x.round_no === n && x.side !== null)
      .map((x) => {
        const o = rowOutcome(x)
        // the fill time is not stored: replay the same decision on the same candles (deterministic)
        let entryTime: number | null = null
        let ex = { best: 0, worst: 0 }
        let lesson: Lesson | null = null
        if ((o.side === 'buy' || o.side === 'sell') && x.reason !== 'timeout' && o.sl !== null) {
          const dec = { side: o.side, type: o.type ?? 'market', price: o.price ?? null, sl: o.sl, tp: o.tp }
          const again = runDecision(cut, fut, dec)
          entryTime = again.entryTime ?? null
          ex = rExtremes(rPath(again, fut))
          // only your own trade gets the lesson: it replays the round sixteen times
          if (x.user_id === user.id) lesson = lessonOf(m1, cut, fut, dec, again)
        }
        return {
          nickname: ps.find((p) => p.user_id === x.user_id)?.nickname ?? '?',
          me: x.user_id === user.id,
          side: o.side,
          type: o.type ?? 'market',
          price: o.price ?? null,
          entry: o.entry,
          entryTime,
          exit: o.exit,
          exitTime: o.exitTime,
          sl: o.sl,
          tp: o.tp,
          r: o.r,
          reason: x.reason,
          note: x.user_id === user.id ? x.note : null,
          lesson,
          ...ex,
        }
      })
    return c.json({
      code: d.code,
      round: n,
      rounds: d.rounds,
      symbol: r.symbol,
      digits: instrument(r.symbol).digits,
      tf,
      cutTime: r.cut_time,
      runMinutes: d.run_minutes,
      runEnd,
      bid: cut.close,
      ask: cut.close + cut.spread,
      from: bars.length ? bars[0].time : r.cut_time,
      to: bars.length ? bars[bars.length - 1].time : runEnd,
      bars,
      trades,
    })
  })

  /**
   * Every decision of yours in finished duels, in real prices, for the strategy statistics.
   * Only finished duels: an open duel's pair and date stay hidden.
   */
  app.get('/api/insights/duels', (c) => {
    const user = c.get('user')
    // settle stale rounds first so a duel that just timed out counts
    for (const d of db.prepare("SELECT d.* FROM duels d JOIN duel_players p ON p.duel_id = d.id WHERE p.user_id = ? AND d.status = 'open'").all(user.id) as unknown as DuelRow[])
      sweep(d)
    const rows = db
      .prepare(
        `SELECT d.code, x.round_no, r.symbol, r.cut_time, x.side, x.order_type, x.order_price, x.entry, x.exit, x.exit_time, x.sl, x.tp, x.r, x.reason
         FROM duel_decisions x
         JOIN duels d ON d.id = x.duel_id
         JOIN duel_rounds r ON r.duel_id = x.duel_id AND r.round_no = x.round_no
         WHERE x.user_id = ? AND d.status = 'done' AND x.side IS NOT NULL
         ORDER BY r.cut_time DESC LIMIT 2000`,
      )
      .all(user.id) as {
      code: string
      round_no: number
      symbol: string
      cut_time: number
      side: string
      order_type: string | null
      order_price: number | null
      entry: number | null
      exit: number | null
      exit_time: number | null
      sl: number | null
      tp: number | null
      r: number | null
      reason: string | null
    }[]
    return c.json({
      trades: rows.map((x) => ({
        code: x.code,
        round: x.round_no,
        symbol: x.symbol,
        cutTime: x.cut_time,
        side: x.side,
        type: x.order_type ?? 'market',
        price: x.order_price,
        entry: x.entry,
        exit: x.exit,
        exitTime: x.exit_time,
        sl: x.sl,
        tp: x.tp,
        r: x.r ?? 0,
        reason: x.reason ?? 'skip',
      })),
    })
  })

  /**
   * Your last 30 finished duels with the open result of every trade hour by hour (R candles).
   * `base` = total R of the finished duels before those. Paths are stored when a round is decided;
   * rounds from before that column existed are worked out once and kept.
   */
  app.get('/api/insights/path', async (c) => {
    const user = c.get('user')
    const all = db
      .prepare(
        `SELECT d.*, p.total_r, p.finished_at FROM duels d JOIN duel_players p ON p.duel_id = d.id
         WHERE p.user_id = ? AND d.status = 'done' ORDER BY p.finished_at DESC, d.id DESC`,
      )
      .all(user.id) as unknown as (DuelRow & { total_r: number | null; finished_at: number })[]
    const total = all.reduce((s, d) => s + (d.total_r ?? 0), 0)
    const duels = []
    for (const d of all.slice(0, 30)) {
      const rounds = []
      for (const x of decisions(d.id, user.id)) {
        if (x.side === null) continue
        const r = roundOf(d.id, x.round_no)
        let path: RPath = []
        if (x.path !== null) path = JSON.parse(x.path) as RPath
        else if (x.entry !== null) {
          try {
            const m = needMarket(r.symbol)
            const { cut } = await cutContext(m, r)
            const fut = await future(m, r, d.run_minutes)
            const o = rowOutcome(x)
            path = rPath(runDecision(cut, fut, { side: o.side, type: o.type ?? 'market', price: o.price ?? null, sl: o.sl, tp: o.tp }), fut)
            db.prepare('UPDATE duel_decisions SET path = ? WHERE duel_id = ? AND round_no = ? AND user_id = ?').run(JSON.stringify(path), d.id, x.round_no, user.id)
          } catch (e) {
            // the candles of this round are not available right now
            if (!(e instanceof HttpError)) throw e
          }
        }
        // no path: one candle from 0 to the result
        if (!path.length && x.entry !== null) {
          const end = Math.round((x.r ?? 0) * 100)
          path = [[0, Math.max(0, end), Math.min(0, end), end]]
        }
        rounds.push({ round: x.round_no, symbol: r.symbol, r: x.r ?? 0, reason: x.reason ?? 'skip', path })
      }
      const opp = players(d.id).find((p) => p.user_id !== user.id)
      duels.push({ code: d.code, opponent: opp?.nickname ?? null, finishedAt: d.finished_at, rounds })
    }
    const sum = duels.reduce((s, d) => s + d.rounds.reduce((a, x) => a + x.r, 0), 0)
    const r2 = (x: number) => Math.round(x * 100) / 100 || 0
    return c.json({ total: r2(total), count: all.length, base: r2(total - sum), duels: duels.reverse() })
  })

  /**
   * Dashboard numbers. The board (last 7, 30 or 90 days) counts only duels against an opponent that are over (both players done),
   * so an opponent's hidden result never leaks through a total.
   */
  app.get('/api/stats', (c) => {
    const user = c.get('user')
    const period = c.req.query('period') === undefined ? '7d' : pick(c.req.query('period'), ['7d', '30d', '90d'] as const, 'Period')
    const since = now() - Number(period.slice(0, -1)) * DAY
    // solo duels have no opponent: they never count on the board
    const board = db
      .prepare(
        `SELECT u.id, u.nickname, COUNT(*) AS duels, ROUND(SUM(p.total_r), 2) AS total_r
         FROM duel_players p JOIN duels d ON d.id = p.duel_id JOIN users u ON u.id = p.user_id
         WHERE d.status = 'done' AND d.mode <> 'solo' AND p.finished_at >= ?
         GROUP BY u.id ORDER BY total_r DESC, duels DESC, u.nickname LIMIT 100`,
      )
      .all(since) as { id: number; nickname: string; duels: number; total_r: number }[]
    const mine = db
      .prepare('SELECT COUNT(*) AS duels, ROUND(COALESCE(SUM(total_r), 0), 2) AS total_r FROM duel_players WHERE user_id = ? AND finished_at IS NOT NULL')
      .get(user.id) as { duels: number; total_r: number }
    const trades = db
      .prepare("SELECT COUNT(*) AS n, COALESCE(SUM(r > 0), 0) AS wins FROM duel_decisions WHERE user_id = ? AND side IN ('buy', 'sell')")
      .get(user.id) as { n: number; wins: number }
    // when you decided a round; the browser turns these into days of your own clock
    const practice = db
      .prepare('SELECT submitted_at AS t FROM duel_decisions WHERE user_id = ? AND submitted_at >= ? ORDER BY submitted_at')
      .all(user.id, now() - 90 * DAY) as { t: number }[]
    const rank = board.findIndex((x) => x.id === user.id)
    return c.json({
      me: {
        totalR: mine.total_r,
        duels: mine.duels,
        trades: trades.n,
        winRate: trades.n ? trades.wins / trades.n : null,
        rank: rank >= 0 ? rank + 1 : null,
        weekR: rank >= 0 ? board[rank].total_r : null,
      },
      period,
      board: board.slice(0, 10).map((x, i) => ({ rank: i + 1, nickname: x.nickname, duels: x.duels, totalR: x.total_r, me: x.id === user.id })),
      practice: practice.map((x) => x.t),
    })
  })
}
