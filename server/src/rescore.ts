/**
 * One-off: score every submitted duel trade again without spread (duels dropped the spread on 2026-12-04).
 * Same decision (side, order type, order price, SL, TP), same candles, spread 0. Totals follow.
 * Makes a copy of the database first. Run: npm run rescore (add -- --dry to only print the changes).
 */
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import type { Bar } from '../../web/src/types.ts'
import { floorIdx, runDecision, type Decision } from '../../web/src/engine/duel.ts'
import { rPath } from '../../web/src/engine/rpath.ts'
import { ParquetMarkets } from './market.ts'

const DAY = 86400
const dry = process.argv.includes('--dry')
const dbPath = resolve(process.env.RC_DB ?? resolve(import.meta.dirname, '../../data/server/runcandell.db'))
const markets = new ParquetMarkets(resolve(process.env.RC_DATA ?? resolve(import.meta.dirname, '../../data/build')))
const db = new DatabaseSync(dbPath)
if (!dry) {
  const copy = dbPath.replace(/\.db$/, `.before-rescore-${Date.now()}.db`)
  db.exec(`VACUUM INTO '${copy.replace(/'/g, "''")}'`)
  console.log('copy', copy)
}

const flat = (bars: Bar[]) => bars.map((b) => (b.spread ? { ...b, spread: 0 } : b))

interface Row {
  duel_id: number
  round_no: number
  user_id: number
  side: 'buy' | 'sell'
  order_type: 'market' | 'limit' | 'stop' | null
  order_price: number | null
  sl: number
  tp: number | null
  r: number
  reason: string
  symbol: string
  cut_time: number
  run_minutes: number
}
const rows = db
  .prepare(
    `SELECT x.duel_id, x.round_no, x.user_id, x.side, x.order_type, x.order_price, x.sl, x.tp, x.r, x.reason, r.symbol, r.cut_time, d.run_minutes
     FROM duel_decisions x JOIN duel_rounds r ON r.duel_id = x.duel_id AND r.round_no = x.round_no JOIN duels d ON d.id = x.duel_id
     WHERE x.side IN ('buy', 'sell') AND x.reason <> 'timeout' AND x.sl IS NOT NULL`,
  )
  .all() as unknown as Row[]

const update = db.prepare('UPDATE duel_decisions SET entry = ?, exit = ?, exit_time = ?, reason = ?, r = ?, path = ? WHERE duel_id = ? AND round_no = ? AND user_id = ?')
let changed = 0
const kept: string[] = []
if (!dry) db.exec('BEGIN')
try {
for (const x of rows) {
  const m = markets.of(x.symbol)
  const m1 = flat(await m.bars('M1', x.cut_time - 5 * DAY, x.cut_time + 1))
  const i = floorIdx(m1, x.cut_time)
  if (i < 0 || m1[i].time !== x.cut_time) {
    console.log('skip, no cut candle', x.duel_id, x.round_no)
    continue
  }
  const fut = flat(await m.bars('M1', x.cut_time + 1, x.cut_time + x.run_minutes * 60 * 2 + 3600)).slice(0, x.run_minutes)
  const type = x.order_type ?? 'market'
  const dec: Decision = { side: x.side, type, price: type === 'market' ? null : x.order_price, sl: x.sl, tp: x.tp }
  let o: ReturnType<typeof runDecision>
  try {
    o = runDecision(m1[i], fut, dec)
  } catch (e) {
    // an order that was valid with the spread can be invalid without it (a buy limit just under the Ask): keep its old result
    kept.push(`duel ${x.duel_id} round ${x.round_no} user ${x.user_id} ${x.symbol} ${x.side} ${type}: ${(e as Error).message} (kept ${x.reason} ${x.r}R)`)
    continue
  }
  if (o.r !== x.r || o.reason !== x.reason) {
    changed++
    console.log(`duel ${x.duel_id} round ${x.round_no} user ${x.user_id} ${x.symbol} ${x.side}: ${x.reason} ${x.r}R -> ${o.reason} ${o.r}R`)
  }
  if (!dry) update.run(o.entry, o.exit, o.exitTime, o.reason, o.r, JSON.stringify(rPath(o, fut)), x.duel_id, x.round_no, x.user_id)
}

if (!dry) {
  // totals of players who finished
  db.exec(`UPDATE duel_players SET total_r = (
    SELECT ROUND(COALESCE(SUM(x.r), 0), 3) FROM duel_decisions x WHERE x.duel_id = duel_players.duel_id AND x.user_id = duel_players.user_id
  ) WHERE finished_at IS NOT NULL`)
  db.exec('COMMIT')
}
} catch (e) {
  if (!dry) db.exec('ROLLBACK')
  throw e
}
for (const k of kept) console.log('kept', k)
console.log(`${rows.length} trades checked, ${changed} with a new result, ${kept.length} kept${dry ? ' (dry run, nothing written)' : ''}`)
