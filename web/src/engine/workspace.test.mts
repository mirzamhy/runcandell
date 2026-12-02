import assert from 'node:assert/strict'
import { Account, DEFAULT_CONFIG } from './account.ts'
import { lotsForRisk } from './sizing.ts'
import { stripStats } from './strip.ts'

const bar = (time: number, open: number, high: number, low: number, close: number, spread = 0.2) => ({ time, open, high, low, close, volume: 1, spread })
const day = (t: number) => Math.floor(t / 100)

// strip: today only, change against yesterday's last close
{
  const bars = [bar(10, 1, 99, 0.5, 50), bar(110, 50, 60, 48, 55), bar(150, 55, 58, 45, 52, 0.3)]
  assert.deepEqual(stripStats(bars, day), { last: 52, change: 2, changePct: 4, high: 60, low: 45, spread: 0.3 })
  // what comes later never counts: the visible part alone decides
  assert.equal(stripStats(bars.slice(0, 2), day)!.low, 48)
  // first loaded day: no previous close
  assert.equal(stripStats(bars.slice(0, 1), day)!.change, null)
  assert.equal(stripStats([], day), null)
}

// sizing: never above the asked risk, for dollar and yen quotes
{
  const gold = { equity: 10_000, riskPct: 1, entry: 2000, sl: 1990, contract: 100, quoteJpy: false, lotStep: 0.01 }
  assert.equal(lotsForRisk(gold), 0.1)
  assert.equal(lotsForRisk({ ...gold, sl: 1989 }), 0.09)
  assert.equal(lotsForRisk({ ...gold, sl: 1000 }), 0)
  assert.equal(lotsForRisk({ ...gold, sl: 2000 }), 0)
  assert.equal(lotsForRisk({ ...gold, contract: 1, lotStep: 0.1 }), 10)
  for (const [contract, quoteJpy, entry, dist, lotStep] of [
    [100, false, 3574.81, 10.14, 0.01],
    [100_000, false, 1.08213, 0.00231, 0.01],
    [100_000, true, 151.234, 0.417, 0.01],
    [1, false, 18_250.5, 73.3, 0.1],
  ] as const)
    for (const dir of [1, -1])
      for (const riskPct of [0.25, 1, 3]) {
        const sl = entry - dir * dist
        const acc = new Account({ ...DEFAULT_CONFIG, contractSize: contract, quoteJpy })
        const lots = lotsForRisk({ equity: 10_000, riskPct, entry, sl, contract, quoteJpy, lotStep })
        const loss = -acc.pnl(dir > 0 ? 'buy' : 'sell', entry, sl, lots)
        assert.ok(loss <= 100 * riskPct + 0.01, `${lots} lots lose ${loss}`)
        const more = -acc.pnl(dir > 0 ? 'buy' : 'sell', entry, sl, lots + lotStep)
        assert.ok(more > 100 * riskPct - 0.01, `${lots} is too small: ${more}`)
      }
}
console.log('workspace: ALL PASS')
