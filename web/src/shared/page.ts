/** Pieces shared by the dashboard and the duel pages: app bar, create-a-duel card, duel rows, small charts. */
import { api, duelApi, type DuelListItem, type User } from '../api'
import type { GroupStats } from '../engine/insights'
import { EYES_SIGIL } from '../home/mask'
import { SYMBOL_LIST } from '../instruments'
import { mountLogos } from './brand'

export const UP = '#2fd4b0'
export const DN = '#ff6b5e'

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** +1.20 / −1.00 / 0.00 */
export const num = (x: number) => (Math.abs(x) < 0.005 ? '0.00' : `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(2)}`)
export const fmtR = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `${num(x)}R`)
export const tone = (x: number | null | undefined) => (!x || Math.abs(x) < 0.005 ? '' : x < 0 ? 'down' : 'up')
export const day = (t: number, year = false) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) })
export const minutes = (sec: number) => (sec < 60 ? `${sec} seconds` : sec === 60 ? '1 minute' : `${sec / 60} minutes`)
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
export const icon = (d: string) => `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`
export const ICON = {
  home: 'M2 7.5L8 2.5l6 5V14H2zM6.5 14v-4h3v4',
  chart: 'M4.5 1.5v2M4.5 10v3M2.5 3.5h4V10h-4zM11.5 3v3M11.5 12v2.5M9.500 6h4v6h-4z',
  duel: 'M2 2l9 9M14 2l-9 9M9 13l4-4M7 13L3 9M12 12l2 2M4 12l-2 2',
  cup: 'M4.500 2h7v4a3.500 3.500 0 01-7 0zM4.500 3.500H2c0 2.500 1 3.500 2.700 3.700M11.500 3.500H14c0 2.500-1 3.500-2.700 3.700M8 9.500V13M5 14h6',
  target: 'M2.5 8a5.5 5.5 0 1011 0 5.5 5.5 0 10-11 0M6 8a2 2 0 104 0 2 2 0 10-4 0M8 1v3M8 12v3M1 8h3M12 8h3',
  cal: 'M2 4h12v10H2zM2 7.500h12M5 2v3M11 2v3',
  resume: 'M3 3.500V13M6 3.500l7.500 4.700L6 13z',
}

export const duelUrl = (code: string) => `/duel.html?code=${encodeURIComponent(code)}`
export const playUrl = (code: string, n: number) => `/chart.html?play=${encodeURIComponent(code)}&round=${n}`

export function toast(text: string) {
  let box = document.getElementById('toasts')
  if (!box) {
    box = document.createElement('div')
    box.id = 'toasts'
    box.className = 'toasts'
    box.setAttribute('role', 'status')
  }
  // a modal dialog covers the rest of the page
  const host = document.querySelector('dialog[open]') ?? document.body
  if (box.parentElement !== host) host.append(box)
  const t = document.createElement('div')
  t.textContent = text
  box.append(t)
  while (box.children.length > 3) box.firstChild!.remove()
  setTimeout(() => t.remove(), 5000)
}

export async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(done)
  } catch {
    toast(`Copy is blocked in this browser. Copy it by hand: ${text}`)
  }
}

// ---------- app bar ----------

export function appBar(el: HTMLElement, page: 'home' | 'duel', user: User | null, signedOut: () => void) {
  const link = (k: string, href: string, label: string, d: string) => `<a href="${href}"${k === page ? ' aria-current="page"' : ''}>${icon(d)}${label}</a>`
  el.className = 'app'
  el.innerHTML = `<a class="brand" href="/" aria-label="duelcandle home"><span class="logo"></span>duelcandle</a>
    <nav aria-label="Pages">${link('home', '/', 'Home', ICON.home)}${link('chart', '/chart.html', 'Chart', ICON.chart)}${link('duel', '/duel.html', 'Duel', ICON.duel)}</nav>
    ${
      user
        ? `<div class="pop"><button type="button" class="ava-b" aria-expanded="false" aria-haspopup="true" aria-label="Account: ${esc(user.nickname)}"><span class="ava">${EYES_SIGIL}</span><b>${esc(user.nickname)}</b></button>
      <div class="menu" hidden><button type="button" data-out>Sign out</button></div></div>`
        : ''
    }`
  mountLogos(el)
  if (!user) return
  const btn = el.querySelector<HTMLButtonElement>('.ava-b')!
  const menu = el.querySelector<HTMLElement>('.menu')!
  const open = (v: boolean) => {
    menu.hidden = !v
    btn.setAttribute('aria-expanded', String(v))
  }
  btn.addEventListener('click', () => open(!!menu.hidden))
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || menu.hidden) return
    open(false)
    btn.focus()
  })
  el.addEventListener('focusout', (e) => {
    if (e.relatedTarget && !el.querySelector('.pop')!.contains(e.relatedTarget as Node)) open(false)
  })
  document.addEventListener('pointerdown', (e) => {
    if (!el.querySelector('.pop')?.contains(e.target as Node)) open(false)
  })
  el.querySelector('[data-out]')!.addEventListener('click', () => void api.logout().then(signedOut, (e: Error) => toast(e.message)))
}

// ---------- join by code ----------

export const joinHtml = () =>
  '<form class="join" data-join novalidate><span class="inp"><input name="code" placeholder="Duel code" maxlength="8" autocomplete="off" spellcheck="false" aria-label="Duel code" /></span><button class="btn">Join duel</button></form>'

export function bindJoin(root: ParentNode) {
  root.querySelector<HTMLFormElement>('[data-join]')!.addEventListener('submit', (e) => {
    e.preventDefault()
    const input = (e.currentTarget as HTMLFormElement).querySelector('input')!
    const code = input.value.trim().toUpperCase()
    if (code) location.href = duelUrl(code)
    else {
      toast('Enter the code your friend sent you.')
      input.focus()
    }
  })
}

// ---------- create a duel ----------

const seg = (name: string, label: string, items: [string, string][], def: string, attr = '') =>
  `<div class="opt"${attr}><span id="l-${name}">${label}</span><span class="seg" role="radiogroup" aria-labelledby="l-${name}">${items
    .map(([v, t]) => `<label><input type="radio" name="${name}" value="${v}"${v === def ? ' checked' : ''} />${t}</label>`)
    .join('')}</span></div>`

/** The violet card: short on the dashboard, with every choice in the lobby. */
export function createCard(full: boolean) {
  const opts = [
    seg('mode', 'Opponent', full ? [['solo', 'Solo'], ['match', 'Random player'], ['async', 'Friend with a code']] : [['solo', 'Solo'], ['match', 'Random'], ['async', 'Friend']], 'solo'),
    full ? seg('pair', 'Market', [['random', 'Random'], ...SYMBOL_LIST.map((s): [string, string] => [s, s])], 'random', ' data-own') : '',
    seg('rounds', 'Rounds', ['1', '3', '5', '7', '10'].map((x): [string, string] => [x, x]), '5'),
    seg('analysisSec', 'Time', [['60', '1 min'], ['180', '3 min'], ['600', '10 min']], '180'),
    full ? seg('hardcore', 'Time of day', [['', 'Shown'], ['1', 'Hidden (hardcore)']], '', ' data-own') : '',
  ].join('')
  return `<form class="duel panel card ${full ? 'mk' : 'c4'}" data-create>
    <img class="art" src="/art/mask.webp" alt="" />
    ${full ? `<div class="mkf"><h2>Create a duel</h2>${opts}` : `<h2>Start a duel</h2><p>Date and real price stay hidden until you decide.</p><div class="opts">${opts}`}
      <button class="btn">${CREATE_LABEL}</button></div>
  </form>`
}

const CREATE_LABEL = 'Create duel'
const MATCH_LABEL = 'Find an opponent'

export function bindCreate(root: ParentNode) {
  const form = root.querySelector<HTMLFormElement>('[data-create]')!
  // random opponent: market and time of day come from whoever queued first, so those choices step aside
  const sync = () => {
    const match = new FormData(form).get('mode') === 'match'
    form.querySelectorAll<HTMLElement>('[data-own]').forEach((el) => (el.hidden = match))
    form.querySelector('button')!.textContent = match ? MATCH_LABEL : CREATE_LABEL
  }
  form.addEventListener('change', sync)
  sync()
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const f = e.currentTarget as HTMLFormElement
    const btn = f.querySelector('button')!
    const d = new FormData(f)
    btn.disabled = true
    if (d.get('mode') === 'match') {
      btn.textContent = 'Looking for an opponent…'
      try {
        const { code } = await duelApi.match({ rounds: Number(d.get('rounds')), analysisSec: Number(d.get('analysisSec')) })
        // straight to round 1: its lobby waits for (or meets) the opponent
        location.href = playUrl(code, 1)
      } catch (err) {
        toast((err as Error).message)
        btn.disabled = false
        sync()
      }
      return
    }
    btn.textContent = 'Picking chart slices…'
    try {
      const { code } = await duelApi.create({
        mode: d.get('mode') as 'solo' | 'async',
        rounds: Number(d.get('rounds')),
        analysisSec: Number(d.get('analysisSec')),
        pair: String(d.get('pair') ?? 'random'),
        hardcore: d.get('hardcore') === '1',
      })
      location.href = duelUrl(code)
    } catch (err) {
      toast((err as Error).message)
      btn.disabled = false
      sync()
    }
  })
}

// ---------- duel rows ----------

/** one small bar per round: up for a winning round, down for a losing one */
export const spark = (a: number[]) =>
  `<span class="spark" role="img" aria-label="${a.map((v, i) => `Round ${i + 1}: ${fmtR(v)}`).join(', ')}">${a
    .map((v) => `<i style="height:${v ? Math.max(3, Math.min(1, Math.abs(v) / 2) * 11) : 2}px;--s:${v < 0 ? 1 : -1};background:${v < 0 ? DN : v ? UP : '#6a6284'}"></i>`)
    .join('')}</span>`

export function sides(d: DuelListItem, me: string) {
  const mine = d.players.find((p) => p.nickname === me) ?? d.players[0]
  return { mine, opp: d.players.find((p) => p !== mine) }
}

const ring = (done: number, of: number) =>
  `<svg class="ring" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" fill="none" stroke="#33333f" stroke-width="3"/><circle cx="20" cy="20" r="17" fill="none" stroke="#a78bfa" stroke-width="3" stroke-dasharray="${((done / of) * 106.8).toFixed(1)} 107" transform="rotate(-90 20 20)"/><text x="20" y="24">${done}/${of}</text></svg>`

/** an unfinished duel: play the next round, or wait for the other player */
export function activeRow(d: DuelListItem, me: string) {
  const { opp } = sides(d, me)
  const title = d.mode === 'solo' ? 'Solo duel' : opp ? `Duel with ${esc(opp.nickname)}` : 'Duel, no opponent yet'
  const what = d.nextRound
    ? `${d.pair === 'random' ? 'Random market' : esc(d.pair)}, ${minutes(d.analysisSec)} per round`
    : opp
      ? `You are done. Results open when ${esc(opp.nickname)} finishes.`
      : `Send the code ${d.code} to your opponent.`
  const act = d.nextRound
    ? `<a class="btn pri" href="${duelUrl(d.code)}">Play round ${d.nextRound}</a>`
    : `<button type="button" class="btn" data-copy="${d.code}">Copy code</button>`
  return `<div class="go">${ring(d.results.length, d.rounds)}<div><b><a href="${duelUrl(d.code)}" style="text-decoration:none">${title}</a></b><small>${what}</small></div>${act}</div>`
}

/** w win, l loss, d draw, s solo */
export function resultOf(d: DuelListItem, me: string): 'w' | 'l' | 'd' | 's' {
  const { mine, opp } = sides(d, me)
  if (!opp) return 's'
  const a = mine?.totalR ?? 0
  const b = opp.totalR ?? 0
  return Math.abs(a - b) < 0.005 ? 'd' : a > b ? 'w' : 'l'
}
const RESULT = { w: ['w', 'Win'], l: ['l', 'Loss'], d: ['', 'Draw'], s: ['', 'Solo'] } as const

export function historyTable(list: DuelListItem[], me: string) {
  const rows = list.map((d) => {
    const { mine, opp } = sides(d, me)
    const a = mine?.totalR ?? 0
    const b = opp?.totalR ?? 0
    const res = RESULT[resultOf(d, me)]
    return `<tr data-href="${duelUrl(d.code)}"><td>${day(d.created_at)}</td><td><a href="${duelUrl(d.code)}">${opp ? esc(opp.nickname) : 'Solo'}</a></td><td>${spark(d.results)}</td>
      <td class="num ${tone(a)}" data-k="You">${fmtR(a)}</td><td class="num"${opp ? ' data-k="Opp."' : ''}>${opp ? fmtR(b) : '–'}</td><td class="num"><span class="tag ${res[0]}">${res[1]}</span></td></tr>`
  })
  return `<table class="dl stk"><thead><tr><th>Date</th><th>Opponent</th><th>Rounds</th><th class="num">You</th><th class="num">Opponent</th><th class="num">Result</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
}

/** row clicks and copy buttons anywhere on the page */
export function bindRows(root: HTMLElement) {
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    const copy = t.closest<HTMLElement>('[data-copy]')
    if (copy) return void copyText(copy.dataset.copy!, 'Code copied.')
    const row = t.closest<HTMLElement>('tr[data-href]')
    if (row && !t.closest('a')) location.href = row.dataset.href!
  })
}

/** average R per group around a middle line */
export function groupBars(rows: GroupStats[]) {
  const list = rows.filter((g) => g.avgR !== null)
  const max = Math.max(0.1, ...list.map((g) => Math.abs(g.avgR!)))
  return list
    .map((g) => {
      const v = g.avgR!
      const w = (Math.abs(v) / max) * 48
      const label = g.label === 'London + New York' ? 'London + NY' : g.label === 'Late / rollover' ? 'Late' : g.label
      return `<div class="ses" title="${plural(g.filled, 'trade')}">${esc(label)}<i style="--l:${v < 0 ? 50 - w : 50}%;--w:${w}%;--c:${v < 0 ? DN : UP}"></i><b class="${tone(v)}">${num(v)}</b></div>`
    })
    .join('')
}

/** canvas sized to its box at device resolution; null while it has no size */
export function canvas2d(c: HTMLCanvasElement): [CanvasRenderingContext2D, number, number] | null {
  const w = c.clientWidth
  const h = c.clientHeight
  const d = devicePixelRatio || 1
  if (!w || !h) return null
  if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
    c.width = Math.round(w * d)
    c.height = Math.round(h * d)
  }
  const g = c.getContext('2d')!
  g.setTransform(d, 0, 0, d, 0, 0)
  g.clearRect(0, 0, w, h)
  g.globalAlpha = 1
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = '500 11px Archivo, sans-serif'
  return [g, w, h]
}
