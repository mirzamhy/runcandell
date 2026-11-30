/**
 * "Strategy insights" on the duel lobby: findings in plain words and a table per dimension
 * (pair, session, order type, direction, planned TP, how trades ended). Numbers come from
 * engine/insights.ts over your trades in finished duels.
 */
import { SESSIONS, buildInsights, type GroupStats, type InsightTrade, type Insights } from '../engine/insights'

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const fmtR = (r: number | null) => (r === null ? '–' : `${r > 0 ? '+' : ''}${r.toFixed(2)}R`)
const tone = (n: number | null) => (!n ? '' : n > 0 ? 'pos' : 'neg')
const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`)

const TABS = [
  { key: 'byPair', label: 'Pair' },
  { key: 'bySession', label: 'Session' },
  { key: 'byType', label: 'Order type' },
  { key: 'bySide', label: 'Direction' },
  { key: 'byPlan', label: 'Planned TP' },
  { key: 'byExit', label: 'How it ended' },
] as const
type TabKey = (typeof TABS)[number]['key']

/** "07:00–14:00" in the reader's own clock for a UTC hour range */
function localRange(from: number, to: number) {
  const off = -new Date().getTimezoneOffset() / 60
  const h = (x: number) => `${String((((x + off) % 24) + 24) % 24).padStart(2, '0')}:00`
  return `${h(from)}–${h(to)}`
}
const sessionHint = (key: string) => {
  const s = SESSIONS.find((x) => x.key === key)
  return s ? `${String(s.from).padStart(2, '0')}–${String(s.to).padStart(2, '0')} UTC · ${localRange(s.from, s.to)} your time` : ''
}

function table(rows: GroupStats[], tab: TabKey) {
  if (!rows.length) return '<p class="dp-empty">No trades here yet.</p>'
  const max = Math.max(0.5, ...rows.map((r) => Math.abs(r.avgR ?? 0)))
  const body = rows
    .map((g) => {
      const w = Math.round((Math.abs(g.avgR ?? 0) / max) * 50)
      const bar = g.avgR === null ? '' : `<span class="in-bar ${tone(g.avgR)}" style="${g.avgR >= 0 ? 'left:50%' : `left:${50 - w}%`};width:${w}%"></span>`
      const hint = tab === 'bySession' ? `<small>${sessionHint(g.key)}</small>` : ''
      const few = g.filled < 3 ? ' title="Fewer than 3 filled trades: not much to go on yet"' : ''
      return `<tr${few} class="${g.filled < 3 ? 'few' : ''}">
        <th scope="row">${esc(g.label)}${hint}</th>
        <td>${g.n}${g.filled !== g.n ? `<small>${g.filled} filled</small>` : ''}</td>
        <td>${pct(g.winRate)}</td>
        <td class="in-avg"><div><span class="in-track">${bar}</span><b class="${tone(g.avgR)}">${fmtR(g.avgR)}</b></div></td>
        <td class="${tone(g.totalR)}">${fmtR(g.totalR)}</td>
        <td>${g.profitFactor === null ? '–' : g.profitFactor.toFixed(2)}</td>
      </tr>`
    })
    .join('')
  return `<div class="in-scroll"><table class="in-table">
    <thead><tr><th scope="col">${TABS.find((t) => t.key === tab)!.label}</th><th scope="col">Trades</th><th scope="col">Win rate</th><th scope="col">Avg R</th><th scope="col">Total</th><th scope="col" title="Profit factor: winning R / losing R">PF</th></tr></thead>
    <tbody>${body}</tbody></table></div>`
}

function summary(ins: Insights) {
  const o = ins.overall
  const cell = (v: string, k: string, cls = '') => `<div class="dp-stat"><b class="${cls}">${v}</b><span>${k}</span></div>`
  return `<div class="in-sum">
    ${cell(String(o.n), 'Trades sent')}
    ${cell(pct(o.winRate), 'Win rate')}
    ${cell(fmtR(o.avgR), 'Avg R per trade', tone(o.avgR))}
    ${cell(o.profitFactor === null ? '–' : o.profitFactor.toFixed(2), 'Profit factor', o.profitFactor === null ? '' : o.profitFactor >= 1 ? 'pos' : 'neg')}
  </div>`
}

/** HTML for the lobby section; `tab` picks the table */
export function insightsHtml(trades: InsightTrade[], tab: TabKey = 'byPair') {
  const head = '<h2>Strategy insights</h2>'
  if (!trades.length)
    return `<section class="dp-insights" id="insights">${head}<p class="dp-empty">Finish a duel to see how your trades do by pair, session and order type.</p></section>`
  const ins = buildInsights(trades)
  return `<section class="dp-insights" id="insights">
    ${head}
    <p class="dp-note">From ${ins.rounds} round${ins.rounds === 1 ? '' : 's'} in finished duels${ins.skipped ? `, ${ins.skipped} skipped${ins.timeouts ? ` (${ins.timeouts} out of time)` : ''}` : ''}. Win rate counts filled trades; unfilled orders score 0R.</p>
    ${summary(ins)}
    <ul class="in-findings">${ins.findings.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
    <div class="in-tabs" role="tablist" aria-label="Group trades by">${TABS.map(
      (t) => `<button type="button" role="tab" data-a="in-tab" data-v="${t.key}" aria-selected="${t.key === tab}">${t.label}</button>`,
    ).join('')}</div>
    <div data-o="in-table">${table(ins[tab], tab)}</div>
  </section>`
}

/** switch the table without rebuilding the section */
export function switchInsightsTab(root: HTMLElement, trades: InsightTrade[], tab: TabKey) {
  const ins = buildInsights(trades)
  for (const b of root.querySelectorAll<HTMLElement>('[data-a="in-tab"]')) b.setAttribute('aria-selected', String(b.dataset.v === tab))
  root.querySelector('[data-o="in-table"]')!.innerHTML = table(ins[tab], tab)
}
export type { TabKey as InsightsTab }
