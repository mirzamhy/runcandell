import { ma, macd, projectMTF, resampleMTF, shiftSeries, sma, sourceSeries, stochRsi, wma } from './calc.ts'

let fails = 0
const eq = (name: string, a: unknown, b: unknown, eps = 1e-6) => {
  const ok =
    typeof a === 'number' && typeof b === 'number'
      ? Number.isNaN(a) && Number.isNaN(b)
        ? true
        : Math.abs(a - b) < eps
      : JSON.stringify(a) === JSON.stringify(b)
  if (!ok) {
    fails++
    console.log('FAIL', name, a, '!=', b)
  } else console.log('ok  ', name)
}

// 1. sourceSeries
const o = [10, 20]
const h = [15, 25]
const l = [5, 15]
const c = [12, 22]
eq('source close zero-copy', sourceSeries(o, h, l, c, 'close') === c, true)
eq('source hl2', Array.from(sourceSeries(o, h, l, c, 'hl2')), [10, 20])
eq('source hlc3', Array.from(sourceSeries(o, h, l, c, 'hlc3')), [(15 + 5 + 12) / 3, (25 + 15 + 22) / 3])
eq('source ohlc4', Array.from(sourceSeries(o, h, l, c, 'ohlc4')), [10.5, 20.5])

// 2. shiftSeries
eq('shift +1', Array.from(shiftSeries([10, 20, 30], 1)).map((v) => (Number.isNaN(v) ? null : v)), [null, 10, 20])
eq('shift -1', Array.from(shiftSeries([10, 20, 30], -1)).map((v) => (Number.isNaN(v) ? null : v)), [20, 30, null])

// 3. wma & ma
const seq = [10, 20, 30, 40, 50]
const w3 = wma(seq, 3)
eq('wma[0..1] NaN', [Number.isNaN(w3[0]), Number.isNaN(w3[1])], [true, true])
eq('wma[2]', w3[2], (10 * 1 + 20 * 2 + 30 * 3) / 6)
eq('wma[4]', w3[4], (30 * 1 + 40 * 2 + 50 * 3) / 6)
eq('ma SMA', Array.from(ma(seq, 3, 'SMA')), Array.from(sma(seq, 3)))
eq('ma WMA', Array.from(ma(seq, 3, 'WMA')), Array.from(w3))
eq('wma with leading NaN', wma([NaN, NaN, 10, 20, 30], 3)[4], (10 + 40 + 90) / 6)

// 4. macd custom MA types (SMA / SMA)
const mSma = macd(seq, 2, 3, 2, 'SMA', 'SMA')
const expectedLine4 = (40 + 50) / 2 - (30 + 40 + 50) / 3 // 45 - 40 = 5
const expectedLine3 = (30 + 40) / 2 - (20 + 30 + 40) / 3 // 35 - 30 = 5
eq('macd SMA line[4]', mSma.line[4], expectedLine4)
eq('macd SMA signal[4]', mSma.signal[4], (expectedLine3 + expectedLine4) / 2)
eq('macd SMA hist[4]', mSma.hist[4], 0)

// 5. stochRsi bounds and leading NaNs
const osc = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i * 0.6) * 10 + i * 0.1)
const sr = stochRsi(osc, 14, 14, 3, 3)
eq('stochRsi warmup NaN count', Number.isNaN(sr.k[27]), true)
eq('stochRsi finite after warmup', Number.isFinite(sr.d[40]), true)
let inRange = true
for (let i = 0; i < sr.d.length; i++) {
  if (Number.isFinite(sr.k[i]) && (sr.k[i] < -1e-9 || sr.k[i] > 100 + 1e-9)) inRange = false
  if (Number.isFinite(sr.d[i]) && (sr.d[i] < -1e-9 || sr.d[i] > 100 + 1e-9)) inRange = false
}
eq('stochRsi bounded 0..100', inRange, true)

// 6. MTF resampling & waitClose causality (zero lookahead)
const rt = [0, 300, 600, 900, 1200, 1500] // 6 M5 bars -> 2 M15 buckets
const mo = [100, 102, 101, 110, 112, 115]
const mh = [105, 104, 106, 120, 118, 125]
const ml = [99, 100, 98, 108, 111, 114]
const mc = [102, 101, 104, 112, 115, 122]
const mv = [10, 20, 30, 40, 50, 60]
const mday = [0, 0, 0, 0, 0, 0]
const mtf = resampleMTF(rt, mo, mh, ml, mc, mv, mday, 900)
eq('mtf bucket count', mtf.c.length, 2)
eq('mtf bucket0 close', mtf.c[0], 104)
eq('mtf bucket0 high', mtf.h[0], 106)
eq('mtf bucket0 vol', mtf.v[0], 60)
eq('mtf bucket1 low', mtf.l[1], 108)

const wcTrue = projectMTF(mtf.c, mtf.bucketIdx, true)
eq('waitClose=true hides forming bucket0', [Number.isNaN(wcTrue[0]), Number.isNaN(wcTrue[2])], [true, true])
eq('waitClose=true projects closed bucket0 to bucket1', [wcTrue[3], wcTrue[5]], [104, 104])

// mutating future bar 5 (inside bucket 1) must not affect waitClose=true on bar 3 or earlier
const mcAlt = [...mc]
mcAlt[5] = 999
const mtfAlt = resampleMTF(rt, mo, mh, ml, mcAlt, mv, mday, 900)
const wcAlt = projectMTF(mtfAlt.c, mtfAlt.bucketIdx, true)
eq('waitClose=true strictly causal', wcAlt[3], wcTrue[3])

// waitClose=false reflects live forming bucket close
const wcFalse = projectMTF(mtf.c, mtf.bucketIdx, false)
eq('waitClose=false live bucket', [wcFalse[0], wcFalse[3]], [104, 122])

// D1 uses trading day ids instead of raw UTC mod 86400
const d1 = resampleMTF(
  [100, 200, 300, 400],
  [1, 2, 3, 4],
  [2, 5, 4, 6],
  [1, 1, 2, 3],
  [2, 4, 3, 5],
  [1, 1, 1, 1],
  [10, 10, 11, 11],
  86400,
)
eq('mtf D1 buckets by day array', Array.from(d1.c), [4, 5])

if (fails) process.exit(1)
console.log('ALL PASS')
