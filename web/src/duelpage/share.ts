/** Share dialog: a 1200 x 630 result card drawn in the browser. Nothing is uploaded. */
import { shareApi, type DuelReview } from '../api'
import { EYES_D, MASK_D } from '../home/mask'
import { DN, UP, fmtR, num, plural, toast } from '../shared/page'

interface Cell {
  r: number
  skip: boolean
}
export interface ShareData {
  you: Cell[]
  opp: { name: string; rounds: Cell[] } | null
  symbols: string[]
  /** time per round, "3 minutes" */
  each: string
  /** candles of your best round */
  best: () => Promise<DuelReview>
  /** extra words on the card: the landing page picture says it is a sample */
  note?: string
}

const W = 1200
const H = 630
const GREY = '#c9c2d4'
const BACKS = [
  ['gold', 'Gold and black'],
  ['city', 'Candle city'],
  ['ridge', 'Ridge'],
  ['aurora', 'Aurora'],
  ['dunes', 'Gold dunes'],
  ['nebula', 'Nebula'],
  ['arena', 'Arena'],
  ['chart', 'Your best round'],
]
const sum = (a: Cell[]) => a.reduce((s, x) => s + x.r, 0)

let back = 'gold'
let photo: HTMLImageElement | null = null
const pics = new Map<string, Promise<HTMLImageElement | null>>()
function pic(src: string) {
  let p = pics.get(src)
  if (!p) {
    p = new Promise((done) => {
      const i = new Image()
      i.onload = () => done(i)
      i.onerror = () => {
        pics.delete(src)
        done(null)
      }
      i.src = src
    })
    pics.set(src, p)
  }
  return p
}

let fonts: Promise<unknown> | null = null
/** the serif of the numbers is only fetched when the dialog opens */
function loadFonts() {
  return (fonts ??= new Promise<void>((done) => {
    const l = document.createElement('link')
    l.rel = 'stylesheet'
    l.href = 'https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,500..600&display=swap'
    l.onload = l.onerror = () => done()
    document.head.append(l)
  }).then(() => Promise.allSettled(['700 40px Unbounded', '500 40px Newsreader', '600 40px Newsreader', '500 20px Archivo'].map((f) => document.fonts.load(f)))))
}

function slope(g: CanvasRenderingContext2D, x0: number, x1: number, a: string, b: string) {
  const q = g.createLinearGradient(x0, 0, x1, 0)
  q.addColorStop(0, a)
  q.addColorStop(1, b)
  return q
}

function poly(g: CanvasRenderingContext2D, pts: number[][], fill: CanvasGradient) {
  g.fillStyle = fill
  g.beginPath()
  for (const [x, y] of pts) g.lineTo(x, y)
  g.fill()
}

function drawBest(g: CanvasRenderingContext2D, d: DuelReview) {
  const t = d.trades.find((x) => x.me)
  const snap = (time: number) => {
    let i = d.bars.length - 1
    while (i > 0 && d.bars[i].time > time) i--
    return i
  }
  const end = Math.min(d.bars.length, snap(t?.exitTime ?? d.runEnd) + 6)
  const off = Math.max(0, end - 74)
  const bars = d.bars.slice(off, end)
  const max = Math.max(...bars.map((b) => b.high))
  const min = Math.min(...bars.map((b) => b.low))
  const y = (p: number) => 70 + ((max - p) / (max - min)) * 490
  const cw = W / 76
  g.fillStyle = slope(g, 0, W, '#0d0820', '#24145c')
  g.fillRect(0, 0, W, H)
  if (t && t.entry !== null && t.exit !== null && t.entryTime !== null) {
    const x = Math.max(0, snap(t.entryTime) - off) * cw
    g.fillStyle = t.r < 0 ? 'rgba(255,107,94,.16)' : 'rgba(47,212,176,.16)'
    g.fillRect(x, Math.min(y(t.entry), y(t.exit)), W - x, Math.abs(y(t.entry) - y(t.exit)))
  }
  bars.forEach((b, i) => {
    const c = (i + 0.5) * cw
    g.fillStyle = b.close >= b.open ? UP : DN
    g.fillRect(c - 1, y(b.high), 2, y(b.low) - y(b.high))
    g.fillRect(c - 5.5, Math.min(y(b.open), y(b.close)), 11, Math.max(2, Math.abs(y(b.open) - y(b.close))))
  })
}

/** the background alone; everything is fetched before the first pixel is drawn */
async function backdrop(k: string, d: ShareData): Promise<(g: CanvasRenderingContext2D) => void> {
  const base = (g: CanvasRenderingContext2D) => {
    g.fillStyle = '#0b0718'
    g.fillRect(0, 0, W, H)
  }
  if (k === 'own' && photo) {
    const i = photo
    const s = Math.max(W / i.width, H / i.height)
    return (g) => {
      base(g)
      g.drawImage(i, W / 2 - (i.width * s) / 2, H / 2 - (i.height * s) / 2, i.width * s, i.height * s)
    }
  }
  if (k === 'arena') {
    const [red, blue] = await Promise.all([pic('/art/maskred.webp'), pic('/art/maskblue.webp')])
    return (g) => {
      poly(g, [[0, 0], [860, 0], [700, H], [0, H]], slope(g, 0, 680, '#5c1024', '#a3222f'))
      poly(g, [[860, 0], [W, 0], [W, H], [700, H]], slope(g, 700, W, '#16206a', '#2f52d4'))
      if (blue) g.drawImage(blue, 850, 90, 360, 438)
      if (red) g.drawImage(red, 478, 70, 400, 486)
    }
  }
  if (k === 'chart') {
    const r = await d.best().catch(() => null)
    return (g) => {
      base(g)
      if (r?.bars.length) drawBest(g, r)
    }
  }
  const i = await pic(`/share/${k}.webp`)
  return (g) => {
    base(g)
    if (i) g.drawImage(i, 0, 0, W, H)
  }
}

/** one headline, one number, then a score sheet where the better result of each round is bright */
export async function drawCard(c: HTMLCanvasElement, k: string, d: ShareData, opt: { opp: boolean; rounds: boolean }, current = () => true) {
  const [bg] = await Promise.all([backdrop(k, d), loadFonts()])
  if (!current()) return // a newer choice is already on its way
  const sheet = document.createElement('canvas')
  sheet.width = W
  sheet.height = H
  const g = sheet.getContext('2d')!
  bg(g)
  if (k === 'own') {
    g.fillStyle = 'rgba(6,4,10,.42)'
    g.fillRect(0, 0, W, H)
  }
  const n = d.you.length
  const a = sum(d.you)
  const b = d.opp ? sum(d.opp.rounds) : 0
  const won = !d.opp || Math.abs(a - b) < 0.005 ? 0 : a > b ? 1 : -1
  const cw = Math.min(94, 600 / n)
  const colX = (i: number) => 324 + (i + 1) * cw
  const right = opt.rounds ? colX(n - 1) : 314

  // dark from the left for the text, darker under the score sheet
  const shade = document.createElement('canvas')
  shade.width = W
  shade.height = H
  const h = shade.getContext('2d')!
  const edge = opt.rounds ? Math.max(620, right + 16) : 620
  let q = h.createLinearGradient(0, 0, edge + 190, 0)
  q.addColorStop(0, 'rgba(6,4,10,.72)')
  q.addColorStop(edge / (edge + 190), 'rgba(6,4,10,.72)')
  q.addColorStop(1, 'rgba(6,4,10,0)')
  h.fillStyle = q
  h.fillRect(0, 0, W, H)
  h.globalCompositeOperation = 'destination-in'
  q = h.createLinearGradient(0, 320, 0, 384)
  q.addColorStop(0, 'rgba(0,0,0,0)')
  q.addColorStop(1, '#000')
  h.fillStyle = q
  h.fillRect(0, 0, W, H)
  g.drawImage(shade, 0, 0)
  q = g.createLinearGradient(0, 0, 960, 0)
  q.addColorStop(0, 'rgba(6,4,10,.92)')
  q.addColorStop(0.66, 'rgba(6,4,10,.80)')
  q.addColorStop(1, 'rgba(6,4,10,0)')
  g.fillStyle = q
  g.fillRect(0, 0, W, H)
  q = g.createLinearGradient(0, 400, 0, H)
  q.addColorStop(0, 'rgba(6,4,10,0)')
  q.addColorStop(1, 'rgba(6,4,10,.80)')
  g.fillStyle = q
  g.fillRect(0, 400, W, H - 400)

  const put = (font: string, t: string, x: number, y: number, color: string, end = false) => {
    g.font = font
    g.fillStyle = color
    g.textAlign = end ? 'right' : 'left'
    g.fillText(t, x, y)
  }
  const text = (t: string, x: number, y: number, px: number, color = '#fff', end = false) => put(`500 ${px}px Archivo, sans-serif`, t, x, y, color, end)
  const figure = (t: string, x: number, y: number, px: number, color = '#fff', end = false, weight = 600) => put(`${weight} ${px}px Newsreader, Georgia, serif`, t, x, y, color, end)
  g.textBaseline = 'alphabetic'
  g.save()
  g.translate(60, 42)
  g.scale(0.17, 0.17)
  g.fillStyle = '#ff2a2a'
  g.fill(new Path2D(MASK_D + EYES_D), 'evenodd')
  g.restore()
  put('700 22px Unbounded, sans-serif', 'duelcandle', 106, 73, '#fff')

  let head = !d.opp ? 'Finished a solo duel' : won ? (won > 0 ? 'Won' : 'Lost') : 'Drew'
  if (d.opp) head += opt.opp ? `${won ? ' against' : ' with'} ${d.opp.name}` : ' the duel'
  text(head, 60, 160, 36)
  figure(fmtR(a), 50, 326, 184, a < 0 ? DN : UP, false, 500)

  const cell = (v: Cell) => (v.skip ? 'skip' : num(v.r))
  let size = 30
  const all = [...d.you, ...(d.opp?.rounds ?? [])]
  if (opt.rounds)
    while (size > 14) {
      g.font = `500 ${size}px Newsreader, Georgia, serif`
      if (all.every((v) => g.measureText(cell(v)).width <= cw - 12)) break
      size--
    }
  const row = (y: number, name: string, total: number, own: Cell[], other: Cell[] | null, bright: boolean) => {
    let z = 24
    const fits = () => {
      g.font = `500 ${z}px Archivo, sans-serif`
      return g.measureText(name).width <= 166
    }
    while (z > 15 && !fits()) z--
    while (!fits()) name = name.replace(/.…?$/u, '…')
    text(name, 60, y, z)
    figure(num(total), 314, y + 1, 36, bright ? '#fff' : GREY, true)
    if (opt.rounds) own.forEach((v, i) => figure(cell(v), colX(i), y, size, !other || v.r > other[i].r + 0.004 ? '#fff' : GREY, true, 500))
  }
  text('Total R', 314, 398, 18, GREY, true)
  if (opt.rounds) d.symbols.forEach((x, i) => text(n > 6 ? String(i + 1) : x, colX(i), 398, n > 6 ? 18 : 17, GREY, true))
  g.fillStyle = 'rgba(255,255,255,.28)'
  g.fillRect(60, 413, right - 60, 1)
  row(454, 'You', a, d.you, d.opp?.rounds ?? null, won >= 0)
  if (d.opp) row(500, opt.opp ? d.opp.name : 'Opponent', b, d.opp.rounds, d.you, won <= 0)
  text(`${plural(n, 'round')}, ${d.each} each${d.note ? `. ${d.note}` : ''}`, 60, 574, 20, GREY)

  const out = c.getContext('2d')!
  out.imageSmoothingQuality = 'high'
  out.drawImage(sheet, 0, 0, c.width, c.height)
}

export function openShare(d: ShareData) {
  const dlg = document.createElement('dialog')
  dlg.className = 'dlg share'
  dlg.setAttribute('aria-labelledby', 'dsh')
  const phone = matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [new File([], 'a.png', { type: 'image/png' })] })
  const tileHtml = ([k, t]: string[]) => `<button type="button" data-bg="${k}" aria-label="${t}" title="${t}"><canvas width="300" height="158"></canvas></button>`
  dlg.innerHTML = `<div class="dsc"><h2 id="dsh">Share result</h2><form method="dialog"><button class="ic" aria-label="Close"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg></button></form></div>
    <canvas class="scv" width="${W}" height="${H}" role="img" aria-label="Result card"></canvas>
    <h3>Background</h3>
    <div class="bgs" role="group" aria-label="Background">${BACKS.map(tileHtml).join('')}<button type="button" data-bg="own" class="own"><canvas width="300" height="158" hidden></canvas><span>Your photo</span></button></div>
    <input type="file" accept="image/*" hidden />
    <div class="sws">${d.opp ? '<label><input type="checkbox" role="switch" data-o="opp" checked />Opponent name</label>' : ''}<label><input type="checkbox" role="switch" data-o="rounds" checked />Round scores</label></div>
    <div class="sbt"><button type="button" class="btn" data-s="copy">Copy image</button><button type="button" class="btn" data-s="x">${phone ? 'Share' : 'Share on X'}</button><button type="button" class="btn pri" data-s="save">Save image</button></div>`
  document.body.append(dlg)
  const card = dlg.querySelector<HTMLCanvasElement>('.scv')!
  const file = dlg.querySelector<HTMLInputElement>('input[type=file]')!
  const on = (k: string) => dlg.querySelector<HTMLInputElement>(`[data-o="${k}"]`)?.checked ?? false
  let run = 0
  const draw = () => {
    const id = ++run
    for (const b of dlg.querySelectorAll<HTMLElement>('[data-bg]')) b.setAttribute('aria-pressed', String(b.dataset.bg === back))
    return drawCard(card, back, d, { opp: on('opp'), rounds: on('rounds') }, () => id === run)
  }
  const tile = async (k: string) => {
    const paint = await backdrop(k, d)
    const g = dlg.querySelector<HTMLCanvasElement>(`[data-bg="${k}"] canvas`)!.getContext('2d')!
    g.setTransform(0.25, 0, 0, 0.25, 0, 0)
    paint(g)
  }
  const ownTile = () => {
    const b = dlg.querySelector<HTMLElement>('.own')!
    b.querySelector('canvas')!.hidden = !photo
    b.querySelector('span')!.textContent = photo ? 'Change photo' : 'Your photo'
    if (photo) void tile('own')
  }
  const blob = () => new Promise<Blob>((done, fail) => card.toBlob((b) => (b ? done(b) : fail(new Error('no image'))), 'image/png'))
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })])
      return true
    } catch {
      return false
    }
  }
  /** the card as a link (its banner on X, WhatsApp, Telegram), made once per look of the card */
  let shared: { key: string; url: Promise<string> } | null = null
  const link = () => {
    const key = `${back}|${on('opp')}|${on('rounds')}|${photo ? photo.src : ''}`
    if (shared?.key !== key) {
      const url = new Promise<Blob>((done, fail) => card.toBlob((b) => (b ? done(b) : fail(new Error('no image'))), 'image/jpeg', 0.9))
        .then((b) => shareApi.upload(b, words()))
        .then((r) => `${location.origin}${r.path}`)
        // not signed in or offline: the home page link still brings people to play
        .catch(() => location.origin)
      shared = { key, url }
    }
    return shared.url
  }
  const post = (url: string) => `${words()}\nPlay and duel: ${url}`
  const words = () => {
    const a = sum(d.you)
    if (!d.opp) return `Finished a solo duelcandle duel: ${fmtR(a)}.`
    const b = sum(d.opp.rounds)
    const w = Math.abs(a - b) < 0.005 ? 'Drew' : a > b ? 'Won' : 'Lost'
    return `${w} a duelcandle duel${on('opp') ? ` ${w === 'Drew' ? 'with' : 'against'} ${d.opp.name}` : ''}: ${fmtR(a)} to ${fmtR(b)}.`
  }

  dlg.addEventListener('change', (e) => {
    if (e.target !== file) return void draw()
    const f = file.files?.[0]
    file.value = ''
    if (!f) return
    const i = new Image()
    const url = URL.createObjectURL(f)
    i.onload = () => {
      photo = i
      back = 'own'
      ownTile()
      void draw()
    }
    i.onerror = () => {
      URL.revokeObjectURL(url)
      toast('That file is not an image this browser can open.')
    }
    i.src = url
  })
  // phones: start the upload on touch, so the share sheet still opens inside the tap
  dlg.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('[data-s="x"]')) void link()
  })
  dlg.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement
    const k = t.closest<HTMLElement>('[data-bg]')?.dataset.bg
    if (k) {
      if (k === 'own' && (!photo || back === 'own')) return file.click()
      back = k
      return void draw()
    }
    const s = t.closest<HTMLElement>('[data-s]')?.dataset.s
    if (s === 'copy') toast((await copy()) ? 'Image copied.' : 'Copy is blocked in this browser. Save the image instead.')
    if (s === 'save') {
      const url = URL.createObjectURL(await blob())
      const a = document.createElement('a')
      a.href = url
      a.download = 'duelcandle-result.png'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }
    if (s !== 'x') return
    if (phone) {
      try {
        await navigator.share({ files: [new File([await blob()], 'duelcandle-result.png', { type: 'image/png' })], text: post(await link()) })
      } catch (err) {
        if ((err as Error).name !== 'AbortError') toast('Sharing is blocked in this browser. Save the image instead.')
      }
      return
    }
    // open the tab now, inside the click, or the popup blocker stops it after the upload
    const tab = open('about:blank', '_blank')
    const url = await link()
    const intent = `https://x.com/intent/post?text=${encodeURIComponent(post(url))}`
    if (tab) {
      tab.opener = null
      tab.location.href = intent
    } else open(intent, '_blank', 'noopener')
    toast(url === location.origin ? 'Sign in to share your card as the link banner.' : 'Your card shows as the banner of the link.')
  })
  dlg.addEventListener('close', () => {
    run++
    // a toast may still be showing inside the dialog
    const box = document.getElementById('toasts')
    if (box) document.body.append(box)
    dlg.remove()
  })
  if (back === 'own' && !photo) back = 'gold'
  dlg.showModal()
  dlg.querySelector<HTMLElement>('[data-s="save"]')!.focus({ preventScroll: true })
  void draw()
  for (const [k] of BACKS) void tile(k)
  ownTile()
}
