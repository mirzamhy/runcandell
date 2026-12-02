/** Position size from a risk percentage. Rounds down, so the loss at the stop never goes over the number asked for. */
export interface RiskInput {
  equity: number
  riskPct: number
  entry: number
  sl: number
  contract: number
  /** quote currency JPY: the loss is converted to USD at the stop price */
  quoteJpy: boolean
  lotStep: number
}

/** 0 when even one lot step loses more than the risk. */
export function lotsForRisk(i: RiskInput): number {
  const perLot = (Math.abs(i.entry - i.sl) * i.contract) / (i.quoteJpy ? i.sl : 1)
  if (!(perLot > 0) || !(i.equity > 0) || !(i.riskPct > 0)) return 0
  const steps = Math.floor((i.equity * i.riskPct) / 100 / perLot / i.lotStep + 1e-9)
  return Number((steps * i.lotStep).toFixed(2))
}
