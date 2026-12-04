/** Client for the runcandell API (server/). Same origin: dev goes through the Vite proxy. */

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'X-RC': '1' }
  let payload: BodyInit | undefined
  if (body instanceof Blob) payload = body
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  let res: Response
  try {
    res = await fetch(`/api${path}`, { method, headers, body: payload, credentials: 'same-origin' })
  } catch {
    throw new ApiError(0, 'Cannot reach the account server.')
  }
  const type = res.headers.get('content-type') ?? ''
  if (!type.includes('json')) {
    if (!res.ok) throw new ApiError(res.status, res.status >= 500 ? 'Cannot reach the account server.' : `HTTP ${res.status}`)
    return (await res.blob()) as T
  }
  const data = await res.json()
  if (!res.ok) throw new ApiError(res.status, data.error ?? `HTTP ${res.status}`)
  return data as T
}

export interface User {
  id: number
  nickname: string
  /** set when the account signs in with Google (only on /me) */
  google?: { email: string | null } | null
  /** email + password sign-in (only on /me) */
  login?: { email: string } | null
}

/** answer of POST /auth/google: signed in / linked, or a new account that still needs a nickname */
export type GoogleResult = { user: User; linked?: boolean } | { needNickname: true; suggestion: string }

export interface ReplayItem {
  id: number
  name: string
  start_time: number
  cursor_time: number
  trades: number
  balance: number
  updated_at: number
}

export interface BacktestItem {
  id: number
  name: string
  spec: unknown
  metrics: { net: number; trades: number; winRate: number; profitFactor: number; maxDdPct: number }
  from: number
  to: number
  created_at: number
}

export interface JournalTrade {
  side: 'buy' | 'sell'
  lots: number
  entry: number
  exit: number
  sl: number | null
  tp: number | null
  pnl: number
  r: number | null
  reason: string
  openTime: number
  closeTime: number
}

export interface JournalEntry {
  id: number
  source: 'replay' | 'backtest' | 'manual'
  replayId: number | null
  trade: JournalTrade | null
  setup: string
  emotion: string
  note: string
  tags: string[]
  hasShot: boolean
  created_at: number
}

export type JournalInput = Pick<JournalEntry, 'setup' | 'emotion' | 'note' | 'tags'> & {
  source: JournalEntry['source']
  trade?: JournalTrade | null
  replayId?: number | null
}

export const api = {
  me: () => call<{ user: User }>('GET', '/me'),
  guest: (nickname: string) => call<{ user: User; recoveryCode: string }>('POST', '/auth/guest', { nickname }),
  recover: (code: string) => call<{ user: User }>('POST', '/auth/recover', { code }),
  logout: () => call<{ ok: true }>('POST', '/auth/logout'),
  newRecovery: () => call<{ recoveryCode: string }>('POST', '/me/recovery'),
  register: (b: { nickname: string; email: string; password: string }) => call<{ user: User }>('POST', '/auth/register', b),
  login: (login: string, password: string) => call<{ user: User }>('POST', '/auth/login', { login, password }),
  setPassword: (b: { email?: string; password: string; current?: string }) => call<{ ok: true; email: string }>('POST', '/me/password', b),
  authConfig: () => call<{ googleClientId: string | null }>('GET', '/auth/config'),
  google: (credential: string, nickname?: string) => call<GoogleResult>('POST', '/auth/google', { credential, nickname }),

  replays: () => call<{ items: ReplayItem[] }>('GET', '/replays'),
  replay: (id: number) => call<{ id: number; name: string; session: unknown }>('GET', `/replays/${id}`),
  saveReplay: (name: string, session: unknown, id?: number) =>
    id ? call<{ ok: true }>('PUT', `/replays/${id}`, { name, session }).then(() => ({ id })) : call<{ id: number }>('POST', '/replays', { name, session }),
  deleteReplay: (id: number) => call('DELETE', `/replays/${id}`),

  backtests: () => call<{ items: BacktestItem[] }>('GET', '/backtests'),
  backtest: (id: number) => call<BacktestItem & { curve: { t: number[]; v: number[] } }>('GET', `/backtests/${id}`),
  saveBacktest: (b: { name: string; spec: unknown; metrics: unknown; curve: unknown; from: number; to: number }) => call<{ id: number }>('POST', '/backtests', b),
  deleteBacktest: (id: number) => call('DELETE', `/backtests/${id}`),

  journal: () => call<{ items: JournalEntry[] }>('GET', '/journal'),
  addJournal: (e: JournalInput) => call<{ id: number }>('POST', '/journal', e),
  updateJournal: (id: number, e: Pick<JournalEntry, 'setup' | 'emotion' | 'note' | 'tags'>) => call('PATCH', `/journal/${id}`, e),
  deleteJournal: (id: number) => call('DELETE', `/journal/${id}`),
  uploadShot: (id: number, img: Blob) => call('PUT', `/journal/${id}/shot`, img),
  shotUrl: (id: number) => `/api/journal/${id}/shot`,
}

// ---------- duel (F6) ----------

export interface DuelParams {
  mode: 'solo' | 'async'
  rounds: number
  analysisSec: number
  /** server default: 1 day */
  runMinutes?: number
  hardcore: boolean
  /** an instrument, or 'random' (each round its own) */
  pair?: string
}

export interface DuelPlayer {
  nickname: string
  finished?: boolean
  totalR?: number | null
}

/** GET /duels/:code. `rounds` is a number for non-members, the per-round results for members. */
export interface DuelDetail extends Omit<DuelParams, 'rounds' | 'runMinutes'> {
  runMinutes: number
  code: string
  member: boolean
  joinable?: boolean
  status?: 'open' | 'done'
  nextRound?: number | null
  /** rounds start and run together */
  sync?: boolean
  players: DuelPlayer[]
  rounds: number | DuelRoundResult[]
  /** finished duel: the rematch one of you asked for, and whether you are in it */
  rematch?: { code: string; by: string | null; joined: boolean } | null
}

export interface DuelRoundResult {
  round: number
  realTime: number | null
  k: number | null
  /** pair, after the duel is over */
  symbol?: string | null
  results: DuelTradeResult[]
}

/** One player's trade in a round; prices are real and only present once the duel is over. */
export interface DuelTradeResult {
  nickname: string
  side: string
  r: number
  reason: string
  type?: 'market' | 'limit' | 'stop'
  price?: number | null
  entry?: number | null
  exit?: number | null
  exitTime?: number | null
  sl?: number | null
  tp?: number | null
}

export type ReviewTF = 'M1' | 'M5' | 'M15' | 'H1'

/** A finished round with real candles and every player's trade. */
export interface DuelReview {
  code: string
  round: number
  rounds: number
  symbol: string
  digits: number
  tf: ReviewTF
  cutTime: number
  runMinutes: number
  runEnd: number
  bid: number
  ask: number
  from: number
  to: number
  bars: import('./types').Bar[]
  trades: (Required<Omit<DuelTradeResult, 'type'>> & { type: 'market' | 'limit' | 'stop'; me: boolean; note: string | null; entryTime: number | null; best: number; worst: number; lesson: import('./engine/lesson').Lesson | null })[]
}

export interface DuelListItem {
  code: string
  mode: 'solo' | 'async'
  rounds: number
  status: 'open' | 'done'
  created_at: number
  analysisSec: number
  pair: string
  nextRound: number | null
  /** your own R per round played so far */
  results: number[]
  players: DuelPlayer[]
}

export interface Snapshot {
  round: number
  rounds: number
  analysisSec: number
  runMinutes: number
  hardcore: boolean
  remaining: number
  /** rounds start and run together with the opponent */
  sync?: boolean
  opponent?: string | null
  opponentDecided?: boolean
  minStop: number
  cut: import('./types').Bar
  bars: Record<import('./types').TF, import('./types').Bar[]>
}

export interface DuelOutcome {
  side: 'buy' | 'sell' | 'skip'
  type?: 'market' | 'limit' | 'stop'
  /** order price for limit/stop */
  price?: number | null
  r: number
  reason: string
  entry: number | null
  exit: number | null
  exitTime: number | null
  sl: number | null
  tp: number | null
}

/** sync duel: the round has not started, you are waiting for your opponent to join or to be ready */
export interface StartWait {
  waiting: 'join' | 'ready'
  round: number
  rounds: number
  opponent: string | null
  /** in the random-opponent queue: anyone who looks for an opponent with these settings can land here */
  matching?: true
  /** rematch: the opponent from the finished duel, who has not accepted yet */
  rematch?: string
}
/** sync duel: you locked in, the result runs once your opponent decided */
export interface DecideWait {
  waiting: true
  opponent: string | null
  /** seconds your opponent has left */
  opponentLeft: number | null
}
export interface RoundClock {
  started: boolean
  remaining: number | null
  decided: boolean
  opponent: string | null
  opponentReady: boolean
  opponentDecided: boolean
  settled: boolean
}

export interface DecideResult {
  outcome: DuelOutcome
  future: import('./types').Bar[]
  breaks: Partial<Record<import('./types').TF, number[]>>
  finished: boolean
  totalR: number | null
  /** the round's pair, revealed after deciding */
  symbol?: string
}

export const duelApi = {
  create: (p: DuelParams) => call<{ code: string }>('POST', '/duels', p),
  /** random opponent: joins someone waiting with the same rounds and time, or queues a new duel */
  /** rematch a finished duel: the first to ask makes it, the other lands in the same one */
  rematch: (code: string) => call<{ code: string }>('POST', `/duels/${encodeURIComponent(code)}/rematch`),
  match: (p: { rounds: number; analysisSec: number }) => call<{ code: string; matched: boolean }>('POST', '/duels/match', p),
  list: () => call<{ items: DuelListItem[] }>('GET', '/duels'),
  get: (code: string) => call<DuelDetail>('GET', `/duels/${encodeURIComponent(code)}`),
  join: (code: string) => call<{ ok: true }>('POST', `/duels/${encodeURIComponent(code)}/join`),
  start: (code: string, n: number) => call<Snapshot | StartWait>('POST', `/duels/${encodeURIComponent(code)}/rounds/${n}/start`),
  clock: (code: string, n: number) => call<RoundClock>('GET', `/duels/${encodeURIComponent(code)}/rounds/${n}/clock`),
  decide: (code: string, n: number, d: { side: 'buy' | 'sell' | 'skip'; type?: 'market' | 'limit' | 'stop'; price?: number | null; sl?: number | null; tp?: number | null; note?: string }) =>
    call<DecideResult | DecideWait>('POST', `/duels/${encodeURIComponent(code)}/rounds/${n}/decide`, d),
  /** sync duel: ask again for the result of a round you already locked in */
  result: (code: string, n: number) => call<DecideResult | DecideWait>('POST', `/duels/${encodeURIComponent(code)}/rounds/${n}/decide`, {}),
  review: (code: string, n: number, tf: ReviewTF) => call<DuelReview>('GET', `/duels/${encodeURIComponent(code)}/rounds/${n}/review?tf=${tf}`),
}

export type Period = '7d' | '30d' | '90d'
export interface Stats {
  /** leaderboard window */
  period: Period
  me: { totalR: number; duels: number; trades: number; winRate: number | null; rank: number | null; weekR: number | null }
  board: { rank: number; nickname: string; duels: number; totalR: number; me: boolean }[]
  /** UTC seconds of every round you decided in the last 90 days */
  practice: number[]
}
/** a result card shared as a link: /s/:id shows it as the link banner */
export const shareApi = {
  upload: (card: Blob, title: string) => call<{ id: string; path: string }>('POST', `/shares?title=${encodeURIComponent(title)}`, card),
}
export const statsApi = { get: (period: Period = '7d') => call<Stats>('GET', `/stats?period=${period}`) }

/** your trades from finished duels, real prices, for the strategy statistics */
export const insightsApi = { duels: () => call<{ trades: import('./engine/insights').InsightTrade[] }>('GET', '/insights/duels') }

/** your last 30 finished duels, oldest first, each trade as hourly OHLC in R x 100 */
export interface RHistory {
  total: number
  count: number
  /** total R before the first duel in the list */
  base: number
  duels: {
    code: string
    opponent: string | null
    finishedAt: number
    rounds: { round: number; symbol: string; r: number; reason: string; path: import('./engine/rpath').RPath }[]
  }[]
}
export const rHistoryApi = { get: () => call<RHistory>('GET', '/insights/path') }
