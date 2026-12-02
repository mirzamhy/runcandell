import { moveLine, nudgeMul, nudgeStep, UndoStack, type LineRule } from './orderlines.ts'

let bad = 0
function eq(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) bad++
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}

const buyLimit: LineRule = { side: 'buy', type: 'limit', bid: 1000, ask: 1000.2, digits: 2, minStop: 1 }
const L = { entry: 995, sl: 990, tp: 1005 }

eq('order carries SL and TP', moveLine(L, 'entry', 997, buyLimit), { entry: 997, sl: 992, tp: 1007 })
eq('SL moves alone', moveLine(L, 'sl', 991, buyLimit), { entry: 995, sl: 991, tp: 1005 })
eq('TP moves alone', moveLine(L, 'tp', 1010.456, buyLimit), { entry: 995, sl: 990, tp: 1010.46 })
eq('buy limit stops under the Ask, bracket shifts by the real move', moveLine(L, 'entry', 1500, buyLimit), { entry: 1000.19, sl: 995.19, tp: 1010.19 })
eq('SL keeps the minimum distance', moveLine(L, 'sl', 999, buyLimit), { entry: 995, sl: 994, tp: 1005 })
eq('TP stays past the order', moveLine(L, 'tp', 900, buyLimit), { entry: 995, sl: 990, tp: 995.01 })
eq('missing SL stays missing', moveLine({ entry: 995, sl: null, tp: null }, 'entry', 996, buyLimit), { entry: 996, sl: null, tp: null })

eq('sell limit stays above the Bid', moveLine({ entry: 1005, sl: 1010, tp: 995 }, 'entry', 990, { ...buyLimit, side: 'sell' }), { entry: 1000.01, sl: 1005.01, tp: 990.01 })
eq('buy stop stays above the Ask', moveLine({ entry: 1005, sl: 1000, tp: 1015 }, 'entry', 990, { ...buyLimit, type: 'stop' }).entry, 1000.21)
eq('sell stop stays under the Bid', moveLine({ entry: 995, sl: 1000, tp: 985 }, 'entry', 1010, { ...buyLimit, side: 'sell', type: 'stop' }).entry, 999.99)

const mkt: LineRule = { ...buyLimit, type: 'market' }
eq('market entry is locked', moveLine({ entry: 1000.2, sl: 990, tp: null }, 'entry', 990, mkt), { entry: 1000.2, sl: 990, tp: null })
eq('market SL keeps the minimum distance', moveLine({ entry: 1000.2, sl: 990, tp: null }, 'sl', 1000, mkt).sl, 999.2)
eq('market SL also stays under the Bid', moveLine({ entry: 1000.2, sl: 990, tp: null }, 'sl', 1001, { ...mkt, minStop: 0.1 }).sl, 999.99)

const pos: LineRule = { ...buyLimit, type: 'position', minStop: 0 }
eq('position SL may pass the entry, not the Bid', moveLine({ entry: 980, sl: 970, tp: 1010 }, 'sl', 990, pos).sl, 990)
eq('position SL stops at the Bid', moveLine({ entry: 980, sl: 970, tp: 1010 }, 'sl', 1200, pos).sl, 999.99)
eq('sell position SL stops at the Ask', moveLine({ entry: 1020, sl: 1030, tp: 900 }, 'sl', 900, { ...pos, side: 'sell' }).sl, 1000.21)
eq('5 digits are kept', moveLine({ entry: 1.0, sl: 1.1, tp: null }, 'sl', 1.084567, { side: 'buy', type: 'position', bid: 1.09, ask: 1.0901, digits: 5, minStop: 0 }).sl, 1.08457)
eq('garbage changes nothing', moveLine(L, 'sl', NaN, buyLimit), L)

eq('nudge steps', [nudgeStep(1000, 2), nudgeStep(3600, 2), nudgeStep(1.1, 5), nudgeStep(150, 3), nudgeStep(20000, 2)], [0.1, 0.1, 0.0001, 0.01, 1])
eq('hold speeds up', [nudgeMul(1), nudgeMul(9), nudgeMul(21)], [1, 5, 10])

const u = new UndoStack()
u.push('a', L)
u.push('a', L)
eq('same state is stored once', u.size, 1)
u.push('a', { ...L, sl: 1 })
eq('undo returns the last state', u.pop('a'), { ...L, sl: 1 })
u.focus('b')
eq('another order has its own history', [u.size, u.pop('b')], [0, null])

if (bad) {
  console.log(`${bad} FAILED`)
  process.exit(1)
}
console.log('ALL PASS')
