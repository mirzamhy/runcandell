/** Rules for moving an order, its stop loss or its take profit. Pure: no DOM, no chart. */

export type LineField = 'entry' | 'sl' | 'tp'

export interface Levels {
  entry: number
  sl: number | null
  tp: number | null
}

export interface LineRule {
  side: 'buy' | 'sell'
  /** market: the entry follows the price. position: already open, levels are checked against the price now */
  type: 'market' | 'limit' | 'stop' | 'position'
  bid: number
  ask: number
  digits: number
  minStop: number
}

/** The order carries its SL and TP; SL and TP move alone. A level that would be refused stops at the last valid price. */
export function moveLine(l: Levels, field: LineField, price: number, r: LineRule): Levels {
  if (!Number.isFinite(price)) return l
  const tick = 10 ** -r.digits
  const round = (n: number) => Number(n.toFixed(r.digits))
  const dir = r.side === 'buy' ? 1 : -1
  /** at least `gap` away from `ref` in direction `s` */
  const beyond = (v: number, ref: number, s: number, gap: number) => ((v - ref) * s >= gap ? v : ref + s * gap)
  // positions close at the Bid (buy) or the Ask (sell)
  const closeAt = r.side === 'buy' ? r.bid : r.ask

  if (field === 'entry') {
    if (r.type === 'market' || r.type === 'position') return l
    const now = r.side === 'buy' ? r.ask : r.bid
    const s = (r.type === 'limit') === (r.side === 'buy') ? -1 : 1
    const entry = round(beyond(price, now, s, tick))
    const shift = entry - l.entry
    return { entry, sl: l.sl === null ? null : round(l.sl + shift), tp: l.tp === null ? null : round(l.tp + shift) }
  }

  const s = field === 'sl' ? -dir : dir
  const open = r.type === 'position'
  let v = beyond(price, open ? closeAt : l.entry, s, field === 'sl' && !open ? Math.max(tick, r.minStop) : tick)
  if (field === 'sl' && r.type === 'market') v = beyond(v, closeAt, s, tick)
  return { ...l, [field]: round(v) }
}

/** one press of − or +: about a pip, scaled to the price */
export function nudgeStep(price: number, digits: number): number {
  return Math.max(10 ** -digits, Number((10 ** Math.round(Math.log10(price * 5e-5))).toFixed(digits)))
}

/** holding the button speeds up */
export const nudgeMul = (n: number) => (n > 20 ? 10 : n > 8 ? 5 : 1)

/** Undo history of the order being edited. Another order starts with an empty one. */
export class UndoStack {
  private id = ''
  private items: Levels[] = []

  get size() {
    return this.items.length
  }

  focus(id: string) {
    if (id === this.id) return
    this.id = id
    this.items = []
  }

  push(id: string, l: Levels) {
    this.focus(id)
    const last = this.items.at(-1)
    if (last && sameLevels(last, l)) return
    this.items.push({ ...l })
    if (this.items.length > 50) this.items.shift()
  }

  pop(id: string): Levels | null {
    return id === this.id ? (this.items.pop() ?? null) : null
  }
}

export const sameLevels = (a: Levels, b: Levels) => a.entry === b.entry && a.sl === b.sl && a.tp === b.tp
