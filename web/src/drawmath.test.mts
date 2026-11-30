import {
  anchoredVolumeProfile,
  anchoredVwap,
  arcCircle3,
  cubicPoint,
  distToCubic,
  distToQuad,
  fixedRangeVolumeProfile,
  linearRegression,
  pitchforkOrigin,
  quadPoint,
  snapAngle,
  type BarLike,
} from './drawmath.ts'

let fails = 0
const eq = (name: string, a: unknown, b: unknown, eps = 1e-6) => {
  const ok =
    typeof a === 'number' && typeof b === 'number'
      ? Math.abs(a - b) < eps
      : JSON.stringify(a) === JSON.stringify(b)
  if (!ok) {
    fails++
    console.log('FAIL', name, a, '!=', b)
  } else console.log('ok  ', name)
}

const bars: BarLike[] = [
  { time: 100, open: 10, high: 12, low: 8, close: 11, volume: 10 }, // tp=31/3
  { time: 200, open: 11, high: 15, low: 9, close: 14, volume: 20 }, // tp=38/3
  { time: 300, open: 14, high: 14, low: 10, close: 10, volume: 30 }, // tp=34/3
  { time: 400, open: 10, high: 11, low: 9, close: 10.5, volume: 40 }, // tp=30.5/3
]

// 1. anchoredVwap
const av = anchoredVwap(bars, 150) // starts at bar index 1 (time=200)
eq('avwap length', av.length, 3)
eq('avwap start index', av[0].index, 1)
const tp1 = (15 + 9 + 14) / 3
const tp2 = (14 + 10 + 10) / 3
eq('avwap bar1 = tp1', av[0].vwap, tp1)
eq('avwap bar1 std = 0', av[0].upper - av[0].vwap, 0)
const expectedVwap2 = (tp1 * 20 + tp2 * 30) / 50
eq('avwap bar2 weighted', av[1].vwap, expectedVwap2)
eq('avwap band symmetry', (av[1].upper + av[1].lower) / 2, av[1].vwap)
eq('avwap after end is empty', anchoredVwap(bars, 999), [])

// 2. fixedRangeVolumeProfile + POC + 70% Value Area
const prof = fixedRangeVolumeProfile(bars, 100, 400, 16)
eq('frvp non-null', prof !== null, true)
if (prof) {
  const sumVol = prof.bins.reduce((s, b) => s + b.total, 0)
  eq('frvp total volume preserved', sumVol, 10 + 20 + 30 + 40, 1e-4)
  eq('frvp poc is max bin', prof.bins[prof.pocIndex].total, prof.maxVol)
  const vaVol = prof.bins.filter((b) => b.inVA).reduce((s, b) => s + b.total, 0)
  eq('frvp VA >= 70%', vaVol >= sumVol * 0.7 - 1e-6, true)
  eq('frvp VAL <= POC <= VAH', prof.val <= prof.pocPrice && prof.pocPrice <= prof.vah, true)
}
const flatBars: BarLike[] = [{ time: 100, open: 50, high: 50, low: 50, close: 50, volume: 25 }]
const flatProf = fixedRangeVolumeProfile(flatBars, 50, 150, 10)
eq('frvp flat bar handled', flatProf?.bins.reduce((s, b) => s + b.total, 0), 25)
eq('frvp empty range null', fixedRangeVolumeProfile(bars, 500, 600, 16), null)

// 3. Bezier curve & distToQuad
const mid = quadPoint({ x: 0, y: 0 }, { x: 50, y: 100 }, { x: 100, y: 0 }, 0.5)
eq('quad midpoint x', mid.x, 50)
eq('quad midpoint y', mid.y, 50)
eq('distToQuad at curve point', distToQuad(50, 50, { x: 0, y: 0 }, { x: 50, y: 100 }, { x: 100, y: 0 }, 20) < 0.5, true)

// 4. Angle snapping
const s0 = snapAngle({ x: 0, y: 0 }, { x: 100, y: 5 })
eq('snapAngle ~0 deg', Math.abs(s0.y) < 1e-6 && Math.hypot(s0.x, s0.y) > 99, true)
const s45 = snapAngle({ x: 0, y: 0 }, { x: 100, y: 92 })
eq('snapAngle ~45 deg', Math.abs(s45.x - s45.y) < 1e-6, true)
const s90 = snapAngle({ x: 0, y: 0 }, { x: 4, y: -80 })
eq('snapAngle ~-90 deg', Math.abs(s90.x) < 1e-6 && s90.y < -79, true)

// 5. anchoredVolumeProfile
const avp = anchoredVolumeProfile(bars, 200, 12)
eq('avp non-null', avp !== null, true)
if (avp) {
  const sum = avp.bins.reduce((s, b) => s + b.total, 0)
  eq('avp total vol from bar 1..3', sum, 20 + 30 + 40, 1e-4)
  const vaVol = avp.bins.filter((b) => b.inVA).reduce((s, b) => s + b.total, 0)
  eq('avp VA >= 70%', vaVol >= sum * 0.7 - 1e-6, true)
}
eq('avp empty bars null', anchoredVolumeProfile([], 100), null)

// 6. linearRegression on exact line y = 100 + 2*k
const lineBars: BarLike[] = [0, 1, 2, 3, 4].map((k) => ({
  time: (k + 1) * 60,
  open: 100 + 2 * k,
  high: 100 + 2 * k,
  low: 100 + 2 * k,
  close: 100 + 2 * k,
  volume: 10,
}))
const reg = linearRegression(lineBars, 60, 300)
eq('reg non-null', reg !== null, true)
if (reg) {
  eq('reg intercept', reg.intercept, 100)
  eq('reg slope', reg.slope, 2)
  eq('reg zero std on exact line', reg.std, 0)
  eq('reg pearson r = 1', reg.pearsonR, 1)
}
eq('reg single bar null', linearRegression(lineBars, 60, 60), null)

// 7. pitchforkOrigin variants
const p0 = { x: 0, y: 100 }
const p1 = { x: 10, y: 20 }
const p2 = { x: 20, y: 60 }
eq('andrews origin', pitchforkOrigin('andrews', p0, p1, p2).origin, p0)
eq('schiff origin', pitchforkOrigin('schiff', p0, p1, p2).origin, { x: 0, y: 60 })
eq('modschiff origin', pitchforkOrigin('modschiff', p0, p1, p2).origin, { x: 5, y: 60 })
eq('inside origin', pitchforkOrigin('inside', p0, p1, p2).origin, { x: 7.5, y: 70 })

// 8. arcCircle3
const cTop = arcCircle3({ x: -10, y: 0 }, { x: 0, y: -10 }, { x: 10, y: 0 })
eq('arc3 center & radius', cTop ? [Math.round(cTop.cx), Math.round(cTop.cy), Math.round(cTop.r)] : null, [0, 0, 10])
eq('arc3 top ccw=false', cTop?.ccw, false)
const cBot = arcCircle3({ x: -10, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 0 })
eq('arc3 bottom ccw=true', cBot?.ccw, true)
eq('arc3 collinear null', arcCircle3({ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 10 }), null)

// 9. cubic Bezier & distToCubic
const cbMid = cubicPoint({ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 }, 0.5)
eq('cubic midpoint', cbMid, { x: 50, y: 75 })
eq('distToCubic at midpoint', distToCubic(50, 75, { x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 }, 24) < 0.25, true)

if (fails) process.exit(1)
console.log('ALL PASS')
