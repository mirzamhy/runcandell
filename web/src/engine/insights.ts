/**
 * Strategy statistics from finished duel trades: how each pair, session, order type, direction and
 * planned reward:risk performs in R, plus plain-language findings. Pure functions, no DOM.
 * Plain erasable TS: the node test runner loads it directly.
 */

export interface InsightTrade {
  code: string
  round: number
  symbol: string
  /** cut time, UTC seconds */
  cutTime: number
  side: string
  type: string
  price: number | null
  entry: number | null
  exit: number | null
  exitTime: number | null
  sl: number | null
  tp: number | null
  r: number
  reason: string
}

export interface GroupStats {
  key: string
  label: string
  /** trades that were sent (buy/sell), including unfilled orders */
  n: number
  /** trades that actually opened */
  filled: number
  wins: number
  losses: number
  winRate: number | null
  totalR: number
  avgR: number | null
  /** sum of winning R / sum of losing R; null without losses */
  profitFactor: number | null
}

export interface Insights {
  rounds: number
  skipped: number
  timeouts: number
  overall: GroupStats
  byPair: GroupStats[]
  bySession: GroupStats[]
  byType: GroupStats[]
  bySide: GroupStats[]
  byPlan: GroupStats[]
  byExit: GroupStats[]
  findings: string[]
}

/** trading sessions by UTC hour of the decision */
export const SESSIONS = [
  { key: 'asia', label: 'Asia', from: 0, to: 7 },
  { key: 'london', label: 'London', from: 7, to: 12 },
  { key: 'overlap', label: 'London + New York', from: 12, to: 16 },
  { key: 'ny', label: 'New York', from: 16, to: 21 },
  { key: 'late', label: 'Late / rollover', from: 21, to: 24 },
] as const

export const sessionOf = (t: number) => {
  const h = new Date(t * 1000).getUTCHours()
  return SESSIONS.find((s) => h >= s.from && h < s.to)!
}

const traded = (t: InsightTrade) => t.side === 'buy' || t.side === 'sell'
const round2 = (x: number) => Math.round(x * 100) / 100

/** planned TP distance in R: from the entry (or order price when unfilled) to TP, over the SL distance */
export function plannedRR(t: InsightTrade): number | null {
  const base = t.entry ?? t.price
  if (base === null || t.sl === null || t.tp === null) return null
  const risk = Math.abs(base - t.sl)
  return risk ? Math.abs(t.tp - base) / risk : null
}

const PLAN_BUCKETS = [
  { key: 'none', label: 'No TP' },
  { key: 'lt1', label: 'TP under 1R' },
  { key: '1to2', label: 'TP 1–2R' },
  { key: '2to3', label: 'TP 2–3R' },
  { key: 'ge3', label: 'TP 3R or more' },
] as const
function planBucket(t: InsightTrade) {
  const rr = plannedRR(t)
  if (rr === null) return PLAN_BUCKETS[0]
  return rr < 1 ? PLAN_BUCKETS[1] : rr < 2 ? PLAN_BUCKETS[2] : rr < 3 ? PLAN_BUCKETS[3] : PLAN_BUCKETS[4]
}

const EXIT_LABEL: Record<string, string> = { tp: 'Hit TP', sl: 'Hit SL', time: 'Closed at the end', stopout: 'Stop-out', unfilled: 'Never filled' }

export function stats(key: string, label: string, list: InsightTrade[]): GroupStats {
  const filled = list.filter((t) => t.reason !== 'unfilled')
  const wins = filled.filter((t) => t.r > 0)
  const losses = filled.filter((t) => t.r < 0)
  const won = wins.reduce((s, t) => s + t.r, 0)
  const lost = -losses.reduce((s, t) => s + t.r, 0)
  const total = list.reduce((s, t) => s + t.r, 0)
  return {
    key,
    label,
    n: list.length,
    filled: filled.length,
    wins: wins.length,
    losses: losses.length,
    winRate: filled.length ? wins.length / filled.length : null,
    totalR: round2(total),
    avgR: filled.length ? round2(total / filled.length) : null,
    profitFactor: lost > 0 ? round2(won / lost) : null,
  }
}

function group(list: InsightTrade[], by: (t: InsightTrade) => { key: string; label: string }, order?: readonly { key: string }[]): GroupStats[] {
  const m = new Map<string, { label: string; items: InsightTrade[] }>()
  for (const t of list) {
    const g = by(t)
    if (!m.has(g.key)) m.set(g.key, { label: g.label, items: [] })
    m.get(g.key)!.items.push(t)
  }
  const out = [...m].map(([k, v]) => stats(k, v.label, v.items))
  if (order) return out.sort((a, b) => order.findIndex((o) => o.key === a.key) - order.findIndex((o) => o.key === b.key))
  return out.sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
}

/** a group needs this many filled trades before a finding names it */
export const MIN_SAMPLE = 3
const fmtR = (r: number) => `${r > 0 ? '+' : ''}${r.toFixed(2)}R`

export function buildInsights(all: InsightTrade[]): Insights {
  const list = all.filter(traded)
  const byPair = group(list, (t) => ({ key: t.symbol, label: t.symbol }))
  const bySession = group(list, (t) => sessionOf(t.cutTime), SESSIONS)
  const byType = group(list, (t) => ({ key: t.type, label: t.type === 'market' ? 'Market' : t.type === 'limit' ? 'Limit' : 'Stop' }), [{ key: 'market' }, { key: 'limit' }, { key: 'stop' }])
  const bySide = group(list, (t) => ({ key: t.side, label: t.side === 'buy' ? 'Buy' : 'Sell' }), [{ key: 'buy' }, { key: 'sell' }])
  const byPlan = group(list, planBucket, PLAN_BUCKETS)
  const byExit = group(list, (t) => ({ key: t.reason, label: EXIT_LABEL[t.reason] ?? t.reason }), [{ key: 'tp' }, { key: 'sl' }, { key: 'time' }, { key: 'stopout' }, { key: 'unfilled' }])
  const overall = stats('all', 'All trades', list)

  const findings: string[] = []
  if (list.length < MIN_SAMPLE) {
    findings.push(`Only ${list.length} trade${list.length === 1 ? '' : 's'} so far. Play a few more duels before reading much into these numbers.`)
  } else {
    // best and worst groups with a real sample
    const pool = [...byPair.map((g) => ({ ...g, dim: 'pair' })), ...bySession.map((g) => ({ ...g, dim: 'session' })), ...byType.map((g) => ({ ...g, dim: 'order type' }))].filter(
      (g) => g.filled >= MIN_SAMPLE && g.avgR !== null,
    )
    const best = [...pool].sort((a, b) => b.avgR! - a.avgR!)[0]
    const worst = [...pool].sort((a, b) => a.avgR! - b.avgR!)[0]
    if (best && best.avgR! > 0) findings.push(`Your edge so far: ${best.label} (${best.dim}) averages ${fmtR(best.avgR!)} per trade over ${best.filled} trades.`)
    if (worst && worst !== best && worst.avgR! < 0) findings.push(`Your weak spot: ${worst.label} (${worst.dim}) averages ${fmtR(worst.avgR!)} over ${worst.filled} trades. Trade it smaller or skip it.`)

    const pending = list.filter((t) => t.type !== 'market')
    const unfilled = pending.filter((t) => t.reason === 'unfilled').length
    if (pending.length >= MIN_SAMPLE && unfilled / pending.length >= 0.4)
      findings.push(`${unfilled} of your ${pending.length} limit/stop orders never filled. They may sit too far from the price; check where price turned in the review.`)

    const exits = byExit.find((g) => g.key === 'sl')
    if (exits && overall.filled >= MIN_SAMPLE && exits.n / overall.filled >= 0.6)
      findings.push(`${Math.round((exits.n / overall.filled) * 100)}% of your filled trades end at the stop. Open a few in the review: if price later reaches your TP, the stop is too tight.`)

    if (overall.winRate !== null && overall.avgR !== null && overall.filled >= MIN_SAMPLE) {
      if (overall.winRate >= 0.5 && overall.avgR < 0) findings.push('You win more often than you lose but still lose R overall: the losses are bigger than the wins. Aim for TP at 1.5R or more.')
      if (overall.winRate < 0.4 && overall.avgR > 0) findings.push('Low win rate but positive R: your winners pay for the losers. That is a valid style; keep the targets wide.')
    }

    const noTp = byPlan.find((g) => g.key === 'none')
    const withTp = stats('tp', 'With TP', list.filter((t) => plannedRR(t) !== null))
    if (noTp && noTp.filled >= MIN_SAMPLE && withTp.filled >= MIN_SAMPLE && noTp.avgR !== null && withTp.avgR !== null && withTp.avgR - noTp.avgR >= 0.3)
      findings.push(`Trades with a TP average ${fmtR(withTp.avgR)}, without one ${fmtR(noTp.avgR)}. Set a target before you send.`)

    const [buy, sell] = [bySide.find((g) => g.key === 'buy'), bySide.find((g) => g.key === 'sell')]
    if (buy && sell && buy.filled >= MIN_SAMPLE && sell.filled >= MIN_SAMPLE && Math.abs(buy.avgR! - sell.avgR!) >= 0.5)
      findings.push(`Your ${buy.avgR! > sell.avgR! ? 'buys' : 'sells'} do clearly better (${fmtR(Math.max(buy.avgR!, sell.avgR!))} vs ${fmtR(Math.min(buy.avgR!, sell.avgR!))} per trade). Check whether you fight the trend on the other side.`)

    if (!findings.length) findings.push('No clear pattern yet. Keep playing; findings appear once a group has at least 3 filled trades.')
  }

  return {
    rounds: all.length,
    skipped: all.filter((t) => t.side === 'skip').length,
    timeouts: all.filter((t) => t.reason === 'timeout').length,
    overall,
    byPair,
    bySession,
    byType,
    bySide,
    byPlan,
    byExit,
    findings,
  }
}
