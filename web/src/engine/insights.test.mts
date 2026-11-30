import { buildInsights, plannedRR, sessionOf, stats, type InsightTrade } from './insights.ts'

let fails = 0
const eq = (name: string, a: unknown, b: unknown) => {
  const ok = typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : JSON.stringify(a) === JSON.stringify(b)
  if (!ok) { fails++; console.log('FAIL', name, a, '!=', b) } else console.log('ok  ', name)
}

const DAY = 1_700_000_000 - (1_700_000_000 % 86400) // 00:00 UTC
let n = 0
const t = (o: Partial<InsightTrade>): InsightTrade => ({
  code: 'X',
  round: ++n,
  symbol: 'XAUUSD',
  cutTime: DAY + 9 * 3600, // London
  side: 'buy',
  type: 'market',
  price: null,
  entry: 100,
  exit: 101,
  exitTime: null,
  sl: 99,
  tp: 102,
  r: 1,
  reason: 'tp',
  ...o,
})

// sessions by UTC hour
eq('03:00 asia', sessionOf(DAY + 3 * 3600).key, 'asia')
eq('07:00 london', sessionOf(DAY + 7 * 3600).key, 'london')
eq('13:00 overlap', sessionOf(DAY + 13 * 3600).key, 'overlap')
eq('18:00 ny', sessionOf(DAY + 18 * 3600).key, 'ny')
eq('23:00 late', sessionOf(DAY + 23 * 3600).key, 'late')

// planned R:R uses the order price when the order never filled
eq('planned 2R', plannedRR(t({})), 2)
eq('planned from order price', plannedRR(t({ entry: null, price: 100, sl: 98, tp: 103, reason: 'unfilled' })), 1.5)
eq('no TP', plannedRR(t({ tp: null })), null)

// group numbers: unfilled orders count as sent but not in the win rate
const g = stats('k', 'K', [t({ r: 2 }), t({ r: -1, reason: 'sl' }), t({ r: -1, reason: 'sl' }), t({ r: 0, reason: 'unfilled', entry: null, price: 99 })])
eq('sent', g.n, 4)
eq('filled', g.filled, 3)
eq('win rate over filled', g.winRate, 1 / 3)
eq('total R', g.totalR, 0)
eq('avg R per filled trade', g.avgR, 0)
eq('profit factor', g.profitFactor, 1)
eq('no losses -> PF null', stats('k', 'K', [t({ r: 1 })]).profitFactor, null)

// whole report: skips are counted apart, groups and findings
const all = [
  t({ symbol: 'XAUUSD', r: 2 }),
  t({ symbol: 'XAUUSD', r: 1.5 }),
  t({ symbol: 'XAUUSD', r: 2 }),
  t({ symbol: 'EURUSD', r: -1, reason: 'sl', cutTime: DAY + 3 * 3600 }),
  t({ symbol: 'EURUSD', r: -1, reason: 'sl', cutTime: DAY + 3 * 3600 }),
  t({ symbol: 'EURUSD', r: -1, reason: 'sl', cutTime: DAY + 3 * 3600 }),
  t({ side: 'skip', r: 0, reason: 'skip', entry: null, sl: null, tp: null }),
  t({ side: 'skip', r: 0, reason: 'timeout', entry: null, sl: null, tp: null }),
]
const ins = buildInsights(all)
eq('rounds', ins.rounds, 8)
eq('skipped', ins.skipped, 2)
eq('timeouts', ins.timeouts, 1)
eq('traded', ins.overall.n, 6)
eq('pairs sorted by count then name', ins.byPair.map((x) => x.key), ['EURUSD', 'XAUUSD'])
eq('sessions in clock order', ins.bySession.map((x) => x.key), ['asia', 'london'])
eq('best named', ins.findings.some((f) => f.startsWith('Your edge so far: XAUUSD') || f.startsWith('Your edge so far: London')), true)
eq('worst named', ins.findings.some((f) => f.startsWith('Your weak spot: EURUSD') || f.startsWith('Your weak spot: Asia')), true)
eq('few trades message', buildInsights([t({})]).findings[0].startsWith('Only 1 trade so far'), true)

// unfilled limit orders get flagged
const lim = [1, 2, 3].map(() => t({ type: 'limit', entry: null, price: 99, r: 0, reason: 'unfilled' }))
eq('unfilled flagged', buildInsights([...lim, t({}), t({})]).findings.some((f) => f.includes('never filled')), true)

console.log(fails ? `${fails} FAILED` : 'ALL PASS')
process.exit(fails ? 1 : 0)
