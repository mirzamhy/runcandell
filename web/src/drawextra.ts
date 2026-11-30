import {
  anchoredVolumeProfile,
  arcCircle3,
  distToCubic,
  linearRegression,
  pitchforkOrigin,
  type BarLike,
  type VolumeProfile,
  type XY,
} from './drawmath'

export type ExtraDash = 'solid' | 'dash' | 'dot'

export interface ExtraStyle {
  color: string
  width: number
  dash: ExtraDash
  text?: string
  fill?: string
  fillAlpha?: number
  showFill?: boolean
  extendL?: boolean
  extendR?: boolean
  frvpBins?: number
}

export interface ExtraDrawing {
  id: string
  kind: string
  pts: { t: number; p: number }[]
}

export type ExtraKind =
  | 'trendangle'
  | 'regtrend'
  | 'flatchannel'
  | 'disjoint'
  | 'pitchfork'
  | 'schiff'
  | 'modschiff'
  | 'insidefork'
  | 'fibchannel'
  | 'fibtime'
  | 'fibfan'
  | 'fibtrendtime'
  | 'fibcircle'
  | 'fibspiral'
  | 'fibarc'
  | 'fibwedge'
  | 'pitchfan'
  | 'gannbox'
  | 'gannsqfix'
  | 'gannsq'
  | 'gannfan'
  | 'cypher'
  | 'hns'
  | 'abcd'
  | 'tripat'
  | 'threedrives'
  | 'elliottabc'
  | 'elliotttri'
  | 'elliottwxy'
  | 'elliottwxyz'
  | 'cyclic'
  | 'timecycles'
  | 'sineline'
  | 'forecast'
  | 'barspattern'
  | 'ghostfeed'
  | 'sector'
  | 'avp'
  | 'arrowmarker'
  | 'rotrect'
  | 'polyline'
  | 'arc'
  | 'dblcurve'

export const EXTRA_LABELS: Record<ExtraKind, string> = {
  trendangle: 'Trend angle',
  regtrend: 'Regression trend',
  flatchannel: 'Flat top/bottom',
  disjoint: 'Disjoint channel',
  pitchfork: 'Pitchfork',
  schiff: 'Schiff pitchfork',
  modschiff: 'Modified Schiff pitchfork',
  insidefork: 'Inside pitchfork',
  fibchannel: 'Fib channel',
  fibtime: 'Fib time zone',
  fibfan: 'Fib speed resistance fan',
  fibtrendtime: 'Trend-based fib time',
  fibcircle: 'Fib circles',
  fibspiral: 'Fib spiral',
  fibarc: 'Fib speed resistance arcs',
  fibwedge: 'Fib wedge',
  pitchfan: 'Pitchfan',
  gannbox: 'Gann box',
  gannsqfix: 'Gann square fixed',
  gannsq: 'Gann square',
  gannfan: 'Gann fan',
  cypher: 'Cypher pattern',
  hns: 'Head and shoulders',
  abcd: 'ABCD pattern',
  tripat: 'Triangle pattern',
  threedrives: 'Three drives pattern',
  elliottabc: 'Elliott correction wave (ABC)',
  elliotttri: 'Elliott triangle wave (ABCDE)',
  elliottwxy: 'Elliott double combo wave (WXY)',
  elliottwxyz: 'Elliott triple combo wave (WXYXZ)',
  cyclic: 'Cyclic lines',
  timecycles: 'Time cycles',
  sineline: 'Sine line',
  forecast: 'Position forecast',
  barspattern: 'Bars pattern',
  ghostfeed: 'Ghost feed',
  sector: 'Sector',
  avp: 'Anchored volume profile',
  arrowmarker: 'Arrow marker',
  rotrect: 'Rotated rectangle',
  polyline: 'Polyline',
  arc: 'Arc',
  dblcurve: 'Double curve',
}

export const EXTRA_NEED: Record<ExtraKind, number> = {
  trendangle: 2,
  regtrend: 2,
  flatchannel: 3,
  disjoint: 3,
  pitchfork: 3,
  schiff: 3,
  modschiff: 3,
  insidefork: 3,
  fibchannel: 3,
  fibtime: 2,
  fibfan: 2,
  fibtrendtime: 3,
  fibcircle: 2,
  fibspiral: 2,
  fibarc: 2,
  fibwedge: 3,
  pitchfan: 3,
  gannbox: 2,
  gannsqfix: 2,
  gannsq: 2,
  gannfan: 2,
  cypher: 5,
  hns: 7,
  abcd: 4,
  tripat: 4,
  threedrives: 7,
  elliottabc: 4,
  elliotttri: 6,
  elliottwxy: 4,
  elliottwxyz: 6,
  cyclic: 2,
  timecycles: 2,
  sineline: 2,
  forecast: 2,
  barspattern: 3,
  ghostfeed: 2,
  sector: 3,
  avp: 1,
  arrowmarker: 2,
  rotrect: 3,
  polyline: 999,
  arc: 3,
  dblcurve: 4,
}

const mk = (color: string, width = 1, dash: ExtraDash = 'solid', showFill = true): ExtraStyle => ({
  color,
  width,
  dash,
  showFill,
})

export const EXTRA_DEFAULTS: Record<ExtraKind, ExtraStyle> = {
  trendangle: mk('#4c8dff', 2),
  regtrend: mk('#4c8dff', 1),
  flatchannel: mk('#a78bfa', 1),
  disjoint: mk('#a78bfa', 1),
  pitchfork: mk('#f5a524', 1),
  schiff: mk('#f5a524', 1),
  modschiff: mk('#f5a524', 1),
  insidefork: mk('#f5a524', 1),
  fibchannel: mk('#2ec4b6', 1),
  fibtime: mk('#2ec4b6', 1),
  fibfan: mk('#2ec4b6', 1),
  fibtrendtime: mk('#2ec4b6', 1),
  fibcircle: mk('#2ec4b6', 1),
  fibspiral: mk('#2ec4b6', 1),
  fibarc: mk('#2ec4b6', 1),
  fibwedge: mk('#2ec4b6', 1),
  pitchfan: mk('#f5a524', 1),
  gannbox: mk('#4c8dff', 1),
  gannsqfix: mk('#4c8dff', 1),
  gannsq: mk('#4c8dff', 1),
  gannfan: mk('#4c8dff', 1),
  cypher: mk('#a78bfa', 2),
  hns: mk('#ef5350', 2),
  abcd: mk('#2ec4b6', 2),
  tripat: mk('#a78bfa', 2),
  threedrives: mk('#f5a524', 2),
  elliottabc: mk('#2ec4b6', 2),
  elliotttri: mk('#2ec4b6', 2),
  elliottwxy: mk('#a78bfa', 2),
  elliottwxyz: mk('#a78bfa', 2),
  cyclic: mk('#9aa4b2', 1, 'dash'),
  timecycles: mk('#4c8dff', 1),
  sineline: mk('#4c8dff', 2),
  forecast: mk('#26a69a', 1),
  barspattern: mk('#2ec4b6', 1),
  ghostfeed: mk('#9aa4b2', 1),
  sector: mk('#4c8dff', 1),
  avp: { color: '#4c8dff', width: 1, dash: 'solid', frvpBins: 32 },
  arrowmarker: mk('#f5a524', 3),
  rotrect: mk('#a78bfa', 1),
  polyline: mk('#4c8dff', 2),
  arc: mk('#4c8dff', 2),
  dblcurve: mk('#4c8dff', 2),
}

export const EXTRA_PT_NAMES: Partial<Record<ExtraKind, string[]>> = {
  flatchannel: ['Start', 'End', 'Level'],
  disjoint: ['Start', 'End', 'Level'],
  pitchfork: ['Origin', 'High', 'Low'],
  schiff: ['Origin', 'High', 'Low'],
  modschiff: ['Origin', 'High', 'Low'],
  insidefork: ['Origin', 'High', 'Low'],
  pitchfan: ['Origin', 'High', 'Low'],
  fibchannel: ['Start', 'End', 'Width'],
  fibtrendtime: ['Start', 'End', 'Origin'],
  fibwedge: ['Vertex', 'Ray 1', 'Ray 2'],
  cypher: ['X', 'A', 'B', 'C', 'D'],
  hns: ['L Base', 'L Shoulder', 'Neck 1', 'Head', 'Neck 2', 'R Shoulder', 'R Base'],
  abcd: ['A', 'B', 'C', 'D'],
  tripat: ['A', 'B', 'C', 'D'],
  threedrives: ['0', 'Drive 1', 'A', 'Drive 2', 'B', 'Drive 3', 'C'],
  elliottabc: ['0', 'A', 'B', 'C'],
  elliotttri: ['0', 'A', 'B', 'C', 'D', 'E'],
  elliottwxy: ['0', 'W', 'X', 'Y'],
  elliottwxyz: ['0', 'W', 'X', 'Y', 'X2', 'Z'],
  barspattern: ['Source start', 'Source end', 'Project from'],
  sector: ['Center', 'Edge 1', 'Edge 2'],
  rotrect: ['Corner 1', 'Corner 2', 'Depth'],
  arc: ['Start', 'Through', 'End'],
  dblcurve: ['Start', 'Control 1', 'Control 2', 'End'],
}

const FILLABLE = new Set<string>([
  'flatchannel',
  'disjoint',
  'rotrect',
  'sector',
  'cypher',
  'hns',
  'abcd',
  'tripat',
  'threedrives',
  'gannbox',
  'gannsqfix',
  'gannsq',
  'fibchannel',
  'fibwedge',
  'forecast',
])

export const isExtraFillable = (k: string) => FILLABLE.has(k)

export interface ExtraHelper {
  width: number
  height: number
  digits: number
  x(t: number): number | null
  y(p: number): number | null
  toLogical(t: number): number
  bars(): readonly BarLike[]
  label(text: string, x: number, y: number, bg?: string, fg?: string): number
  extend(a: XY, b: XY): XY
  line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void
  distToSegment(px: number, py: number, a: XY, b: XY): number
  inPolygon(x: number, y: number, poly: XY[]): boolean
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: XY[], close = false) {
  if (pts.length < 2) return
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  if (close) ctx.closePath()
  ctx.stroke()
}

function fillPoly(ctx: CanvasRenderingContext2D, pts: XY[], fill: string, alpha: number) {
  if (pts.length < 3 || alpha <= 0) return
  ctx.save()
  ctx.fillStyle = fill
  ctx.globalAlpha = alpha
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function rotRectPoly(s: XY[]): XY[] | null {
  if (s.length < 3) return null
  const [a, b, c] = s
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  const off = (c.x - a.x) * nx + (c.y - a.y) * ny
  const ox = nx * off
  const oy = ny * off
  return [a, b, { x: b.x + ox, y: b.y + oy }, { x: a.x + ox, y: a.y + oy }]
}

function pitchRays(kind: string, s: XY[], h: ExtraHelper) {
  const variant =
    kind === 'schiff' ? 'schiff' : kind === 'modschiff' ? 'modschiff' : kind === 'insidefork' ? 'inside' : 'andrews'
  const { origin, mid } = pitchforkOrigin(variant, s[0], s[1], s[2])
  const vx = mid.x - origin.x
  const vy = mid.y - origin.y
  const mv = (p: XY) => h.extend(p, { x: p.x + vx, y: p.y + vy })
  const hiHalf = { x: (mid.x + s[1].x) / 2, y: (mid.y + s[1].y) / 2 }
  const loHalf = { x: (mid.x + s[2].x) / 2, y: (mid.y + s[2].y) / 2 }
  return {
    origin,
    mid,
    med: [origin, mv(mid)] as [XY, XY],
    upper: [s[1], mv(s[1])] as [XY, XY],
    lower: [s[2], mv(s[2])] as [XY, XY],
    hiHalf: [hiHalf, mv(hiHalf)] as [XY, XY],
    loHalf: [loHalf, mv(loHalf)] as [XY, XY],
  }
}

function paintVolumeProfile(
  ctx: CanvasRenderingContext2D,
  prof: VolumeProfile,
  x0: number,
  x1: number,
  h: ExtraHelper,
) {
  const px = (p: number) => p.toFixed(h.digits)
  const profW = Math.max(36, Math.min(180, (x1 - x0) * 0.45))
  for (const bin of prof.bins) {
    if (bin.total <= 0 || prof.maxVol <= 0) continue
    const bh0 = h.y(bin.hi)
    const bh1 = h.y(bin.lo)
    if (bh0 === null || bh1 === null) continue
    const ry = Math.min(bh0, bh1)
    const rh = Math.max(1.5, Math.abs(bh1 - bh0) - 1)
    const totalW = (bin.total / prof.maxVol) * profW
    const upW = totalW * (bin.upVol / bin.total)
    const dnW = totalW - upW
    ctx.fillStyle = '#26a69a'
    ctx.globalAlpha = bin.inVA ? 0.72 : 0.28
    ctx.fillRect(x0, ry, upW, rh)
    ctx.fillStyle = '#ef5350'
    ctx.fillRect(x0 + upW, ry, dnW, rh)
  }
  ctx.globalAlpha = 1
  const yVah = h.y(prof.vah)
  const yVal = h.y(prof.val)
  ctx.save()
  ctx.strokeStyle = 'rgba(163,155,198,0.65)'
  ctx.lineWidth = 1
  ctx.setLineDash([3, 3])
  if (yVah !== null) h.line(ctx, x0, yVah, x1, yVah)
  if (yVal !== null) h.line(ctx, x0, yVal, x1, yVal)
  ctx.restore()
  const yPoc = h.y(prof.pocPrice)
  if (yPoc !== null) {
    ctx.save()
    ctx.setLineDash([])
    ctx.strokeStyle = '#ff6d00'
    ctx.lineWidth = 2
    h.line(ctx, x0, yPoc, x1, yPoc)
    ctx.restore()
    h.label(`POC ${px(prof.pocPrice)}`, Math.min(h.width - 78, x1 + 4), yPoc, '#ff6d00', '#ffffff')
  }
}

export function paintExtra(
  ctx: CanvasRenderingContext2D,
  d: ExtraDrawing,
  s: XY[],
  st: ExtraStyle,
  selected: boolean,
  h: ExtraHelper,
): boolean {
  const color = st.color
  const fill = st.fill ?? color
  const fillA = st.showFill === false ? 0 : (st.fillAlpha ?? 15) / 100
  const px = (p: number) => p.toFixed(h.digits)

  switch (d.kind as ExtraKind) {
    case 'trendangle': {
      if (s.length < 2) break
      h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
      const rad = Math.min(44, Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y))
      const rawAng = Math.atan2(s[1].y - s[0].y, s[1].x - s[0].x)
      const deg = -Math.round((rawAng * 180) / Math.PI)
      ctx.save()
      ctx.setLineDash([4, 3])
      ctx.globalAlpha = 0.65
      h.line(ctx, s[0].x, s[0].y, s[0].x + Math.max(48, rad + 12), s[0].y)
      if (rad > 8) {
        ctx.beginPath()
        ctx.arc(s[0].x, s[0].y, Math.min(28, rad * 0.6), Math.min(0, rawAng), Math.max(0, rawAng))
        ctx.stroke()
      }
      ctx.restore()
      h.label(`${deg}°`, s[0].x + 34, s[0].y - 12, color, '#0b0e14')
      break
    }
    case 'regtrend': {
      if (s.length < 2) break
      const bars = h.bars()
      const reg = linearRegression(bars, d.pts[0].t, d.pts[1].t)
      if (!reg) {
        ctx.save()
        ctx.setLineDash([4, 3])
        h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
        ctx.restore()
        h.label('Reg (no bars)', s[0].x + 4, s[0].y - 12, color, '#0b0e14')
        break
      }
      const x0 = h.x(bars[reg.startIdx].time)
      const x1 = h.x(bars[reg.endIdx].time)
      const y0 = h.y(reg.intercept)
      const y1 = h.y(reg.intercept + reg.slope * (reg.endIdx - reg.startIdx))
      const yu0 = h.y(reg.intercept + 2 * reg.std)
      const yu1 = h.y(reg.intercept + reg.slope * (reg.endIdx - reg.startIdx) + 2 * reg.std)
      const yl0 = h.y(reg.intercept - 2 * reg.std)
      const yl1 = h.y(reg.intercept + reg.slope * (reg.endIdx - reg.startIdx) - 2 * reg.std)
      if (x0 !== null && x1 !== null && y0 !== null && y1 !== null && yu0 !== null && yu1 !== null && yl0 !== null && yl1 !== null) {
        fillPoly(ctx, [{ x: x0, y: yu0 }, { x: x1, y: yu1 }, { x: x1, y: yl1 }, { x: x0, y: yl0 }], fill, fillA)
        h.line(ctx, x0, yu0, x1, yu1)
        h.line(ctx, x0, yl0, x1, yl1)
        ctx.save()
        ctx.setLineDash([5, 3])
        h.line(ctx, x0, y0, x1, y1)
        ctx.restore()
        h.label(`r = ${reg.pearsonR.toFixed(2)}`, x0 + 6, yu0 - 12, color, '#0b0e14')
      }
      break
    }
    case 'flatchannel': {
      if (s.length < 2) break
      h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
      if (s.length >= 3) {
        const b0 = { x: s[0].x, y: s[2].y }
        const b1 = { x: s[1].x, y: s[2].y }
        fillPoly(ctx, [s[0], s[1], b1, b0], fill, fillA)
        h.line(ctx, b0.x, b0.y, b1.x, b1.y)
        ctx.save()
        ctx.setLineDash([4, 3])
        ctx.globalAlpha = 0.6
        h.line(ctx, s[0].x, (s[0].y + b0.y) / 2, s[1].x, (s[1].y + b1.y) / 2)
        ctx.restore()
      }
      break
    }
    case 'disjoint': {
      if (s.length < 2) break
      h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
      if (s.length >= 3) {
        const r0 = { x: s[0].x, y: s[2].y }
        const r1 = { x: s[1].x, y: s[2].y - (s[1].y - s[0].y) }
        fillPoly(ctx, [s[0], s[1], r1, r0], fill, fillA)
        h.line(ctx, r0.x, r0.y, r1.x, r1.y)
      }
      break
    }
    case 'pitchfork':
    case 'schiff':
    case 'modschiff':
    case 'insidefork': {
      if (s.length < 2) break
      if (s.length < 3) {
        h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
        break
      }
      const p = pitchRays(d.kind, s, h)
      h.line(ctx, s[1].x, s[1].y, s[2].x, s[2].y)
      ctx.save()
      ctx.setLineDash([3, 3])
      ctx.globalAlpha = 0.55
      h.line(ctx, s[0].x, s[0].y, p.origin.x, p.origin.y)
      ctx.restore()
      h.line(ctx, p.med[0].x, p.med[0].y, p.med[1].x, p.med[1].y)
      h.line(ctx, p.upper[0].x, p.upper[0].y, p.upper[1].x, p.upper[1].y)
      h.line(ctx, p.lower[0].x, p.lower[0].y, p.lower[1].x, p.lower[1].y)
      ctx.save()
      ctx.setLineDash([4, 3])
      ctx.globalAlpha = 0.55
      h.line(ctx, p.hiHalf[0].x, p.hiHalf[0].y, p.hiHalf[1].x, p.hiHalf[1].y)
      h.line(ctx, p.loHalf[0].x, p.loHalf[0].y, p.loHalf[1].x, p.loHalf[1].y)
      ctx.restore()
      break
    }
    case 'fibchannel': {
      if (s.length < 2) break
      h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
      if (s.length >= 3) {
        const [a, b, c] = s
        const k = b.x === a.x ? 0 : (c.x - a.x) / (b.x - a.x)
        const off = c.y - (a.y + (b.y - a.y) * k)
        for (const lv of [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618]) {
          const p0 = { x: a.x, y: a.y + off * lv }
          const p1 = { x: b.x, y: b.y + off * lv }
          const end = st.extendR ? h.extend(p0, p1) : p1
          h.line(ctx, st.extendL ? h.extend(p1, p0).x : p0.x, st.extendL ? h.extend(p1, p0).y : p0.y, end.x, end.y)
          ctx.fillText(String(lv), p1.x + 4, p1.y - 3)
        }
      }
      break
    }
    case 'fibtime': {
      if (s.length < 2) break
      const dxRaw = s[1].x - s[0].x
      const step = Math.sign(dxRaw || 1) * Math.max(4, Math.abs(dxRaw))
      for (const f of [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89]) {
        const x = Math.round(s[0].x + f * step) + 0.5
        if (x < -10 || x > h.width + 10) continue
        h.line(ctx, x, 0, x, h.height)
        ctx.fillText(String(f), x + 3, 14)
      }
      break
    }
    case 'fibfan': {
      if (s.length < 2) break
      const [a, b] = s
      ctx.save()
      ctx.setLineDash([4, 3])
      ctx.globalAlpha = 0.45
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y))
      ctx.restore()
      for (const lv of [0.25, 0.382, 0.5, 0.618, 0.75, 1]) {
        const rPt = { x: b.x, y: a.y + (b.y - a.y) * lv }
        const e1 = h.extend(a, rPt)
        h.line(ctx, a.x, a.y, e1.x, e1.y)
        ctx.fillText(String(lv), rPt.x + 4, rPt.y)
        if (lv < 1) {
          const bPt = { x: a.x + (b.x - a.x) * lv, y: b.y }
          const e2 = h.extend(a, bPt)
          h.line(ctx, a.x, a.y, e2.x, e2.y)
        }
      }
      break
    }
    case 'fibtrendtime': {
      if (s.length < 2) break
      const dxRaw = s[1].x - s[0].x
      const step = Math.sign(dxRaw || 1) * Math.max(4, Math.abs(dxRaw))
      const orgX = (s[2] ?? s[1]).x
      ctx.save()
      ctx.setLineDash([4, 3])
      ctx.globalAlpha = 0.5
      h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
      ctx.restore()
      for (const lv of [0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.618]) {
        const x = Math.round(orgX + lv * step) + 0.5
        if (x < -10 || x > h.width + 10) continue
        h.line(ctx, x, 0, x, h.height)
        ctx.fillText(String(lv), x + 3, 14)
      }
      break
    }
    case 'fibcircle': {
      if (s.length < 2) break
      const R = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y)
      for (const lv of [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618]) {
        const r = R * lv
        if (r > 3000) continue
        ctx.beginPath()
        ctx.arc(s[0].x, s[0].y, r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillText(String(lv), s[0].x + r + 3, s[0].y)
      }
      break
    }
    case 'fibspiral': {
      if (s.length < 2) break
      const phi = (1 + Math.sqrt(5)) / 2
      const b = Math.log(phi) / (Math.PI / 2)
      const ang0 = Math.atan2(s[1].y - s[0].y, s[1].x - s[0].x)
      const r0 = Math.max(2, Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y))
      ctx.beginPath()
      let first = true
      for (let t = -4 * Math.PI; t <= 2.5 * Math.PI; t += 0.08) {
        const r = r0 * Math.exp(b * t)
        if (r > 3000) break
        const x = s[0].x + r * Math.cos(ang0 + t)
        const y = s[0].y + r * Math.sin(ang0 + t)
        if (first) {
          ctx.moveTo(x, y)
          first = false
        } else ctx.lineTo(x, y)
      }
      ctx.stroke()
      break
    }
    case 'fibarc': {
      if (s.length < 2) break
      const R = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y)
      const base = Math.atan2(s[0].y - s[1].y, s[0].x - s[1].x)
      ctx.save()
      ctx.setLineDash([4, 3])
      ctx.globalAlpha = 0.5
      h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
      ctx.restore()
      for (const lv of [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618]) {
        const r = R * lv
        if (r > 3000) continue
        ctx.beginPath()
        ctx.arc(s[1].x, s[1].y, r, base - Math.PI / 2, base + Math.PI / 2)
        ctx.stroke()
        ctx.fillText(String(lv), s[1].x + r * Math.cos(base) + 3, s[1].y + r * Math.sin(base))
      }
      break
    }
    case 'fibwedge': {
      if (s.length < 2) break
      const R = Math.max(Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y), s[2] ? Math.hypot(s[2].x - s[0].x, s[2].y - s[0].y) : 0)
      h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
      if (s.length >= 3) {
        h.line(ctx, s[0].x, s[0].y, s[2].x, s[2].y)
        let a1 = Math.atan2(s[1].y - s[0].y, s[1].x - s[0].x)
        let a2 = Math.atan2(s[2].y - s[0].y, s[2].x - s[0].x)
        let diff = ((a2 - a1 + Math.PI * 3) % (Math.PI * 2)) - Math.PI
        if (diff < 0) [a1, a2, diff] = [a2, a1, -diff]
        for (const lv of [0.236, 0.382, 0.5, 0.618, 0.786, 1]) {
          ctx.beginPath()
          ctx.arc(s[0].x, s[0].y, R * lv, a1, a1 + diff)
          ctx.stroke()
          ctx.fillText(String(lv), s[0].x + R * lv * Math.cos(a1 + diff / 2) + 3, s[0].y + R * lv * Math.sin(a1 + diff / 2))
        }
      }
      break
    }
    case 'pitchfan': {
      if (s.length < 2) break
      h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
      if (s.length >= 3) {
        ctx.save()
        ctx.setLineDash([4, 3])
        ctx.globalAlpha = 0.5
        h.line(ctx, s[1].x, s[1].y, s[2].x, s[2].y)
        ctx.restore()
        for (const lv of [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]) {
          const tPt = { x: s[1].x + (s[2].x - s[1].x) * lv, y: s[1].y + (s[2].y - s[1].y) * lv }
          const e = h.extend(s[0], tPt)
          h.line(ctx, s[0].x, s[0].y, e.x, e.y)
        }
      }
      break
    }
    case 'gannbox':
    case 'gannsq':
    case 'gannsqfix': {
      if (s.length < 2) break
      let x0 = s[0].x
      let y0 = s[0].y
      let x1 = s[1].x
      let y1 = s[1].y
      if (d.kind === 'gannsqfix') {
        const side = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))
        x1 = x0 + Math.sign(x1 - x0 || 1) * side
        y1 = y0 + Math.sign(y1 - y0 || 1) * side
      }
      const lx = Math.min(x0, x1)
      const rx = Math.max(x0, x1)
      const ty = Math.min(y0, y1)
      const by = Math.max(y0, y1)
      const w = rx - lx
      const ht = by - ty
      fillPoly(ctx, [{ x: lx, y: ty }, { x: rx, y: ty }, { x: rx, y: by }, { x: lx, y: by }], fill, fillA)
      ctx.strokeRect(lx, ty, w, ht)
      ctx.save()
      ctx.lineWidth = 1
      ctx.globalAlpha = 0.6
      for (const r of [0.25, 0.382, 0.5, 0.618, 0.75]) {
        h.line(ctx, lx + w * r, ty, lx + w * r, by)
        h.line(ctx, lx, ty + ht * r, rx, ty + ht * r)
      }
      h.line(ctx, lx, ty, rx, by)
      h.line(ctx, lx, by, rx, ty)
      h.line(ctx, lx, ty, lx + w * 0.5, by)
      h.line(ctx, lx, ty, rx, ty + ht * 0.5)
      if (d.kind !== 'gannbox') {
        ctx.beginPath()
        ctx.ellipse(lx + w / 2, ty + ht / 2, w / 2, ht / 2, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.restore()
      break
    }
    case 'gannfan': {
      if (s.length < 2) break
      const dx = s[1].x - s[0].x || 1
      const dy = s[1].y - s[0].y
      const specs: [number, string][] = [
        [8, '8x1'],
        [4, '4x1'],
        [3, '3x1'],
        [2, '2x1'],
        [1, '1x1'],
        [0.5, '1x2'],
        [1 / 3, '1x3'],
        [0.25, '1x4'],
        [0.125, '1x8'],
      ]
      for (const [m, tag] of specs) {
        const tgt = { x: s[0].x + dx, y: s[0].y + dy * m }
        const e = h.extend(s[0], tgt)
        h.line(ctx, s[0].x, s[0].y, e.x, e.y)
        ctx.fillText(tag, tgt.x + 4, tgt.y)
      }
      break
    }
    case 'cypher': {
      const names = ['X', 'A', 'B', 'C', 'D']
      if (s.length >= 3) fillPoly(ctx, [s[0], s[1], s[2]], fill, fillA)
      if (s.length >= 5) fillPoly(ctx, [s[2], s[3], s[4]], fill, fillA)
      tracePoly(ctx, s)
      ctx.save()
      ctx.setLineDash([4, 3])
      ctx.globalAlpha = 0.75
      if (s.length >= 4) {
        h.line(ctx, s[0].x, s[0].y, s[3].x, s[3].y)
        const xa = Math.abs(d.pts[1].p - d.pts[0].p)
        const xc = Math.abs(d.pts[3].p - d.pts[0].p)
        if (xa > 0) ctx.fillText(`XC ${(xc / xa).toFixed(3)}`, (s[0].x + s[3].x) / 2, (s[0].y + s[3].y) / 2)
      }
      if (s.length >= 5) {
        h.line(ctx, s[2].x, s[2].y, s[4].x, s[4].y)
        const xc = Math.abs(d.pts[3].p - d.pts[0].p)
        const cd = Math.abs(d.pts[4].p - d.pts[3].p)
        if (xc > 0) ctx.fillText(`CD ${(cd / xc).toFixed(3)}`, (s[2].x + s[4].x) / 2, (s[2].y + s[4].y) / 2)
      }
      ctx.restore()
      s.forEach((p, i) => h.label(names[i] ?? String(i), p.x + 5, p.y - 8, color, '#0b0e14'))
      break
    }
    case 'hns': {
      const names = ['', 'LS', '', 'HEAD', '', 'RS', '']
      tracePoly(ctx, s)
      if (s.length >= 3) fillPoly(ctx, [s[0], s[1], s[2]], fill, fillA)
      if (s.length >= 5) {
        fillPoly(ctx, [s[2], s[3], s[4]], fill, fillA)
        ctx.save()
        ctx.setLineDash([5, 3])
        const nl0 = { x: s[2].x - 20, y: s[2].y - ((s[4].y - s[2].y) / (s[4].x - s[2].x || 1)) * 20 }
        const nl1 = { x: s[4].x + 30, y: s[4].y + ((s[4].y - s[2].y) / (s[4].x - s[2].x || 1)) * 30 }
        h.line(ctx, nl0.x, nl0.y, nl1.x, nl1.y)
        ctx.restore()
      }
      if (s.length >= 7) fillPoly(ctx, [s[4], s[5], s[6]], fill, fillA)
      s.forEach((p, i) => {
        if (names[i]) h.label(names[i], p.x - 14, p.y - 12, color, '#0b0e14')
      })
      break
    }
    case 'abcd': {
      const names = ['A', 'B', 'C', 'D']
      if (s.length >= 4) fillPoly(ctx, s, fill, fillA * 0.7)
      tracePoly(ctx, s)
      ctx.save()
      ctx.setLineDash([4, 3])
      if (s.length >= 3) h.line(ctx, s[0].x, s[0].y, s[2].x, s[2].y)
      if (s.length >= 4) h.line(ctx, s[1].x, s[1].y, s[3].x, s[3].y)
      ctx.restore()
      s.forEach((p, i) => h.label(names[i] ?? String(i), p.x + 5, p.y - 8, color, '#0b0e14'))
      break
    }
    case 'tripat': {
      const names = ['A', 'B', 'C', 'D']
      if (s.length >= 4) fillPoly(ctx, [s[0], s[2], s[3], s[1]], fill, fillA)
      tracePoly(ctx, s)
      if (s.length >= 3) h.line(ctx, s[0].x, s[0].y, s[2].x, s[2].y)
      if (s.length >= 4) h.line(ctx, s[1].x, s[1].y, s[3].x, s[3].y)
      s.forEach((p, i) => h.label(names[i] ?? String(i), p.x + 5, p.y - 8, color, '#0b0e14'))
      break
    }
    case 'threedrives': {
      const names = ['0', '1', 'A', '2', 'B', '3', 'C']
      if (s.length >= 3) fillPoly(ctx, [s[0], s[1], s[2]], fill, fillA)
      if (s.length >= 5) fillPoly(ctx, [s[2], s[3], s[4]], fill, fillA)
      if (s.length >= 7) fillPoly(ctx, [s[4], s[5], s[6]], fill, fillA)
      tracePoly(ctx, s)
      s.forEach((p, i) => h.label(names[i] ?? String(i), p.x + 4, p.y - 8, color, '#0b0e14'))
      break
    }
    case 'elliottabc':
    case 'elliotttri':
    case 'elliottwxy':
    case 'elliottwxyz': {
      const lbls =
        d.kind === 'elliottabc'
          ? ['0', 'A', 'B', 'C']
          : d.kind === 'elliotttri'
            ? ['0', 'A', 'B', 'C', 'D', 'E']
            : d.kind === 'elliottwxy'
              ? ['0', 'W', 'X', 'Y']
              : ['0', 'W', 'X', 'Y', 'X', 'Z']
      tracePoly(ctx, s)
      if (d.kind === 'elliotttri' && s.length >= 5) {
        ctx.save()
        ctx.setLineDash([4, 3])
        ctx.globalAlpha = 0.6
        h.line(ctx, s[1].x, s[1].y, s[3].x, s[3].y)
        if (s.length >= 6) h.line(ctx, s[2].x, s[2].y, s[5].x, s[5].y)
        ctx.restore()
      }
      ctx.save()
      ctx.setLineDash([])
      ctx.font = 'bold 11px ui-sans-serif, system-ui, sans-serif'
      ctx.textAlign = 'center'
      s.forEach((p, idx) => {
        const prev = s[idx - 1]
        const next = s[idx + 1]
        const peak = prev ? p.y <= prev.y : next ? p.y < next.y : true
        ctx.textBaseline = peak ? 'bottom' : 'top'
        ctx.fillText(`(${lbls[idx] ?? idx})`, p.x, p.y + (peak ? -6 : 6))
      })
      ctx.restore()
      break
    }
    case 'cyclic': {
      if (s.length < 2) break
      const step = Math.max(8, Math.abs(s[1].x - s[0].x))
      let cur = s[0].x
      while (cur >= step) cur -= step
      for (let i = 0; cur <= h.width && i < 200; cur += step, i++) {
        h.line(ctx, Math.round(cur) + 0.5, 0, Math.round(cur) + 0.5, h.height)
      }
      break
    }
    case 'timecycles': {
      if (s.length < 2) break
      const step = Math.max(12, Math.abs(s[1].x - s[0].x))
      const r = step / 2
      const cy = Math.min(h.height - 8, Math.max(24, s[0].y))
      let cur = s[0].x
      while (cur > -step) cur -= step
      for (let i = 0; cur <= h.width + step && i < 200; cur += step, i++) {
        ctx.beginPath()
        ctx.arc(cur + r, cy, r, Math.PI, 0)
        ctx.stroke()
      }
      break
    }
    case 'sineline': {
      if (s.length < 2) break
      const dx = Math.max(8, Math.abs(s[1].x - s[0].x))
      const amp = (s[0].y - s[1].y) / 2 || 20
      const midY = (s[0].y + s[1].y) / 2
      ctx.beginPath()
      const startX = Math.max(0, s[0].x - dx * 10)
      const endX = Math.min(h.width, s[0].x + dx * 30)
      let first = true
      for (let x = startX; x <= endX; x += 3) {
        const y = midY - amp * Math.cos(((x - s[0].x) * Math.PI) / dx)
        if (first) {
          ctx.moveTo(x, y)
          first = false
        } else ctx.lineTo(x, y)
      }
      ctx.stroke()
      break
    }
    case 'forecast': {
      if (s.length < 2) break
      const [a, b] = s
      const up = d.pts[1].p >= d.pts[0].p
      const col = up ? '#26a69a' : '#ef5350'
      ctx.fillStyle = up ? 'rgba(38,166,154,0.16)' : 'rgba(239,83,80,0.16)'
      ctx.strokeStyle = col
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y))
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y))
      h.line(ctx, a.x, a.y, b.x, b.y)
      const dp = d.pts[1].p - d.pts[0].p
      const pct = d.pts[0].p ? (dp / d.pts[0].p) * 100 : 0
      const bars = Math.round(h.toLogical(d.pts[1].t) - h.toLogical(d.pts[0].t))
      h.label(`Forecast ${dp >= 0 ? '+' : ''}${px(dp)} (${pct.toFixed(2)}%) · ${bars}b`, Math.min(a.x, b.x) + 4, b.y - 12, col, '#fff')
      break
    }
    case 'barspattern': {
      if (s.length < 2) break
      const bars = h.bars()
      const t0 = Math.min(d.pts[0].t, d.pts[1].t)
      const t1 = Math.max(d.pts[0].t, d.pts[1].t)
      const sub = bars.filter((b) => b.time >= t0 && b.time <= t1)
      if (s.length < 3 || !sub.length) {
        ctx.save()
        ctx.setLineDash([4, 3])
        ctx.strokeRect(Math.min(s[0].x, s[1].x), Math.min(s[0].y, s[1].y), Math.abs(s[1].x - s[0].x), Math.abs(s[1].y - s[0].y))
        ctx.restore()
        h.label(sub.length ? `${sub.length} bars` : 'Bars pattern', s[0].x + 4, s[0].y - 12, color, '#0b0e14')
        break
      }
      const stepSkip = Math.max(1, Math.ceil(sub.length / 220))
      const baseO = sub[0].open
      const targetO = d.pts[2].p
      ctx.save()
      ctx.globalAlpha = 0.65
      ctx.setLineDash([])
      for (let i = 0; i < sub.length; i += stepSkip) {
        const b = sub[i]
        const bx = (h.x(b.time) ?? s[0].x) - s[0].x + s[2].x
        const bo = h.y(targetO + (b.open - baseO))
        const bh = h.y(targetO + (b.high - baseO))
        const bl = h.y(targetO + (b.low - baseO))
        const bc = h.y(targetO + (b.close - baseO))
        if (bo === null || bh === null || bl === null || bc === null) continue
        const up = b.close >= b.open
        ctx.strokeStyle = up ? '#26a69a' : '#ef5350'
        ctx.fillStyle = ctx.strokeStyle
        ctx.lineWidth = 1
        h.line(ctx, bx, bh, bx, bl)
        ctx.fillRect(bx - 2, Math.min(bo, bc), 4, Math.max(2, Math.abs(bc - bo)))
      }
      ctx.restore()
      break
    }
    case 'ghostfeed': {
      if (s.length < 2) break
      const n = Math.max(6, Math.min(36, Math.round(Math.abs(s[1].x - s[0].x) / 10)))
      let seed = 0
      for (let i = 0; i < d.id.length; i++) seed = (seed * 31 + d.id.charCodeAt(i)) >>> 0
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 4294967296
      }
      ctx.save()
      ctx.globalAlpha = 0.55
      ctx.setLineDash([])
      const stepX = (s[1].x - s[0].x) / n
      let curY = s[0].y
      const targetY = s[1].y
      const amp = Math.max(8, Math.abs(targetY - s[0].y) * 0.18)
      for (let i = 0; i < n; i++) {
        const cx = s[0].x + (i + 0.5) * stepX
        const drift = (targetY - curY) / Math.max(1, n - i)
        const move = drift + (rand() - 0.5) * amp
        const nextY = curY + move
        const hi = Math.min(curY, nextY) - rand() * amp * 0.5
        const lo = Math.max(curY, nextY) + rand() * amp * 0.5
        const up = nextY <= curY
        ctx.strokeStyle = up ? '#26a69a' : '#ef5350'
        ctx.fillStyle = ctx.strokeStyle
        ctx.lineWidth = 1
        h.line(ctx, cx, hi, cx, lo)
        ctx.fillRect(cx - 2.5, Math.min(curY, nextY), 5, Math.max(2, Math.abs(nextY - curY)))
        curY = nextY
      }
      ctx.restore()
      break
    }
    case 'sector': {
      if (s.length < 2) break
      const r = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y)
      if (s.length < 3) {
        h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
        break
      }
      const a1 = Math.atan2(s[1].y - s[0].y, s[1].x - s[0].x)
      const a2 = Math.atan2(s[2].y - s[0].y, s[2].x - s[0].x)
      ctx.beginPath()
      ctx.moveTo(s[0].x, s[0].y)
      ctx.arc(s[0].x, s[0].y, r, a1, a2)
      ctx.closePath()
      if (fillA > 0) {
        ctx.save()
        ctx.fillStyle = fill
        ctx.globalAlpha = fillA
        ctx.fill()
        ctx.restore()
      }
      ctx.stroke()
      break
    }
    case 'avp': {
      const prof = anchoredVolumeProfile(h.bars(), d.pts[0].t, st.frvpBins ?? 32)
      const x1 = Math.max(s[0].x + 120, h.width - 10)
      if (!prof) {
        h.line(ctx, s[0].x, 0, s[0].x, h.height)
        h.label('AVP (no bars)', s[0].x + 4, s[0].y, color, '#0b0e14')
        break
      }
      ctx.save()
      ctx.setLineDash([3, 3])
      ctx.globalAlpha = 0.5
      h.line(ctx, s[0].x, 0, s[0].x, h.height)
      ctx.restore()
      paintVolumeProfile(ctx, prof, s[0].x, x1, h)
      break
    }
    case 'arrowmarker': {
      if (s.length < 2) break
      const ang = Math.atan2(s[1].y - s[0].y, s[1].x - s[0].x)
      const len = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y)
      const head = Math.min(len * 0.45, 16 + st.width * 3)
      const sw = 2 + st.width
      ctx.save()
      ctx.translate(s[0].x, s[0].y)
      ctx.rotate(ang)
      ctx.beginPath()
      ctx.moveTo(0, -sw)
      ctx.lineTo(len - head, -sw)
      ctx.lineTo(len - head, -head * 0.55)
      ctx.lineTo(len, 0)
      ctx.lineTo(len - head, head * 0.55)
      ctx.lineTo(len - head, sw)
      ctx.lineTo(0, sw)
      ctx.closePath()
      ctx.fillStyle = color
      ctx.globalAlpha = 0.78
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.stroke()
      ctx.restore()
      break
    }
    case 'rotrect': {
      if (s.length < 2) break
      const poly = rotRectPoly(s)
      if (!poly) {
        h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
        break
      }
      fillPoly(ctx, poly, fill, fillA)
      tracePoly(ctx, poly, true)
      break
    }
    case 'polyline': {
      if (s.length < 2) break
      const close = s.length >= 3 && Math.hypot(s[s.length - 1].x - s[0].x, s[s.length - 1].y - s[0].y) <= 12
      if (close && fillA > 0) fillPoly(ctx, s.slice(0, -1), fill, fillA)
      tracePoly(ctx, close ? s.slice(0, -1) : s, close)
      break
    }
    case 'arc': {
      if (s.length < 2) break
      if (s.length < 3) {
        h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
        break
      }
      const c = arcCircle3(s[0], s[1], s[2])
      if (!c) {
        tracePoly(ctx, s)
        break
      }
      ctx.beginPath()
      ctx.arc(c.cx, c.cy, c.r, c.a0, c.a1, c.ccw)
      ctx.stroke()
      break
    }
    case 'dblcurve': {
      if (s.length < 2) break
      ctx.beginPath()
      ctx.moveTo(s[0].x, s[0].y)
      if (s.length === 2) ctx.lineTo(s[1].x, s[1].y)
      else if (s.length === 3) ctx.quadraticCurveTo(s[1].x, s[1].y, s[2].x, s[2].y)
      else ctx.bezierCurveTo(s[1].x, s[1].y, s[2].x, s[2].y, s[3].x, s[3].y)
      ctx.stroke()
      if (selected && s.length >= 4) {
        ctx.save()
        ctx.setLineDash([3, 3])
        ctx.globalAlpha = 0.4
        h.line(ctx, s[0].x, s[0].y, s[1].x, s[1].y)
        h.line(ctx, s[3].x, s[3].y, s[2].x, s[2].y)
        ctx.restore()
      }
      break
    }
    default:
      return false
  }
  return true
}

export function hitExtra(d: ExtraDrawing, s: XY[], x: number, y: number, h: ExtraHelper): boolean | null {
  const TOL = 7
  const polyHit = (pts: XY[]) => {
    for (let i = 1; i < pts.length; i++) if (h.distToSegment(x, y, pts[i - 1], pts[i]) <= TOL) return true
    return false
  }
  const box = (a: XY, b: XY) => {
    const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)]
    const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)]
    return x >= x0 - TOL && x <= x1 + TOL && y >= y0 - TOL && y <= y1 + TOL
  }
  switch (d.kind as ExtraKind) {
    case 'trendangle':
    case 'fibfan':
    case 'gannfan':
    case 'arrowmarker':
    case 'ghostfeed':
      return s.length >= 2 && (h.distToSegment(x, y, s[0], s[1]) <= TOL + 4 || box(s[0], s[1]))
    case 'regtrend': {
      if (s.length < 2) return false
      const bars = h.bars()
      const reg = linearRegression(bars, d.pts[0].t, d.pts[1].t)
      if (!reg) return box(s[0], s[1])
      const yu0 = h.y(reg.intercept + 2 * reg.std) ?? s[0].y
      const yl1 = h.y(reg.intercept + reg.slope * (reg.endIdx - reg.startIdx) - 2 * reg.std) ?? s[1].y
      return box({ x: s[0].x, y: yu0 }, { x: s[1].x, y: yl1 })
    }
    case 'flatchannel': {
      if (s.length < 3) return polyHit(s)
      return h.inPolygon(x, y, [s[0], s[1], { x: s[1].x, y: s[2].y }, { x: s[0].x, y: s[2].y }]) || polyHit(s)
    }
    case 'disjoint': {
      if (s.length < 3) return polyHit(s)
      const r0 = { x: s[0].x, y: s[2].y }
      const r1 = { x: s[1].x, y: s[2].y - (s[1].y - s[0].y) }
      return h.inPolygon(x, y, [s[0], s[1], r1, r0]) || h.distToSegment(x, y, s[0], s[1]) <= TOL || h.distToSegment(x, y, r0, r1) <= TOL
    }
    case 'pitchfork':
    case 'schiff':
    case 'modschiff':
    case 'insidefork': {
      if (s.length < 3) return polyHit(s)
      const p = pitchRays(d.kind, s, h)
      return [p.med, p.upper, p.lower].some(([a, b]) => h.distToSegment(x, y, a, b) <= TOL)
    }
    case 'fibchannel':
    case 'pitchfan':
    case 'fibwedge':
      return s.length >= 3 && (h.distToSegment(x, y, s[0], s[1]) <= TOL || h.distToSegment(x, y, s[1], s[2]) <= TOL || h.distToSegment(x, y, s[0], s[2]) <= TOL)
    case 'fibtime': {
      if (s.length < 2) return false
      const dxRaw = s[1].x - s[0].x
      const step = Math.sign(dxRaw || 1) * Math.max(4, Math.abs(dxRaw))
      return [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89].some((f) => Math.abs(x - (s[0].x + f * step)) <= TOL)
    }
    case 'fibtrendtime': {
      if (s.length < 2) return false
      const dxRaw = s[1].x - s[0].x
      const step = Math.sign(dxRaw || 1) * Math.max(4, Math.abs(dxRaw))
      const orgX = (s[2] ?? s[1]).x
      return [0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.618].some((lv) => Math.abs(x - (orgX + lv * step)) <= TOL)
    }
    case 'fibcircle': {
      if (s.length < 2) return false
      const R = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y)
      const dist = Math.hypot(x - s[0].x, y - s[0].y)
      return [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618].some((lv) => Math.abs(dist - R * lv) <= TOL)
    }
    case 'fibspiral':
    case 'fibarc':
      return s.length >= 2 && Math.hypot(x - s[0].x, y - s[0].y) <= Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y) + TOL
    case 'gannbox':
    case 'gannsq':
    case 'gannsqfix': {
      if (s.length < 2) return false
      if (d.kind === 'gannsqfix') {
        const side = Math.max(Math.abs(s[1].x - s[0].x), Math.abs(s[1].y - s[0].y))
        const ex = s[0].x + Math.sign(s[1].x - s[0].x || 1) * side
        const ey = s[0].y + Math.sign(s[1].y - s[0].y || 1) * side
        return box(s[0], { x: ex, y: ey })
      }
      return box(s[0], s[1])
    }
    case 'cypher':
    case 'hns':
    case 'abcd':
    case 'tripat':
    case 'threedrives':
    case 'elliottabc':
    case 'elliotttri':
    case 'elliottwxy':
    case 'elliottwxyz':
    case 'polyline':
      return polyHit(s)
    case 'cyclic': {
      if (s.length < 2) return false
      const step = Math.max(8, Math.abs(s[1].x - s[0].x))
      let cur = s[0].x
      while (cur >= step) cur -= step
      for (let i = 0; cur <= h.width && i < 200; cur += step, i++) if (Math.abs(x - cur) <= TOL) return true
      return false
    }
    case 'timecycles':
    case 'sineline':
      return s.length >= 2 && (Math.abs(y - s[0].y) <= 24 || h.distToSegment(x, y, s[0], s[1]) <= TOL)
    case 'forecast':
      return s.length >= 2 && box(s[0], s[1])
    case 'barspattern':
      return s.length >= 2 && (box(s[0], s[1]) || (s[2] ? Math.hypot(x - s[2].x, y - s[2].y) <= 60 : false))
    case 'sector':
      return s.length >= 2 && Math.hypot(x - s[0].x, y - s[0].y) <= Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y) + TOL
    case 'avp': {
      if (Math.abs(x - s[0].x) <= TOL) return true
      const prof = anchoredVolumeProfile(h.bars(), d.pts[0].t, 32)
      if (!prof) return false
      const y0 = h.y(prof.maxPrice) ?? s[0].y
      const y1 = h.y(prof.minPrice) ?? s[0].y
      const x1 = Math.max(s[0].x + 120, h.width - 10)
      return box({ x: s[0].x, y: y0 }, { x: x1, y: y1 })
    }
    case 'rotrect': {
      const poly = rotRectPoly(s)
      return poly ? h.inPolygon(x, y, poly) : polyHit(s)
    }
    case 'arc': {
      if (s.length < 3) return polyHit(s)
      const c = arcCircle3(s[0], s[1], s[2])
      return c ? Math.abs(Math.hypot(x - c.cx, y - c.cy) - c.r) <= TOL + 2 : polyHit(s)
    }
    case 'dblcurve':
      if (s.length < 4) return polyHit(s)
      return distToCubic(x, y, s[0], s[1], s[2], s[3]) <= TOL
    default:
      return null
  }
}
