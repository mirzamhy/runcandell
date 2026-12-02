/**
 * Shared order-line editor on the chart (used by duel and replay).
 * Touch: one active line with a 44px drag handle, live price bubble, and bottom edit bar.
 * Mouse: direct relative drag with Ctrl+Z undo; the edit bar stays hidden.
 */
import type { IChartApi, ISeriesApi } from 'lightweight-charts'
import { nudgeMul, nudgeStep, sameLevels, UndoStack, type Levels, type LineField } from './engine/orderlines'

export interface EditTarget {
  id: string
  active: LineField
  levels: Levels
  locked: boolean
  color?: Partial<Record<LineField, string>>
  label(f: LineField): string
  pick(f: LineField): void
  put(f: LineField, price: number): void
  restore(levels: Levels): void
  menu?: (x: number, y: number) => void
  done?: () => void
}

export interface LineEditorOptions {
  host: HTMLElement
  chartEl: HTMLElement
  chart: IChartApi
  series: ISeriesApi<'Candlestick'>
  getTarget: () => EditTarget | null
  digits: () => number
  onModeChange?: () => void
}

const DEFAULT_COLORS: Record<LineField, string> = {
  entry: '#f5b84b',
  sl: '#ff6b5e',
  tp: '#2fd4b0',
}

interface DragState {
  pointerId: number
  targetId: string
  field: LineField
  downX: number
  downY: number
  armLocalY: number
  startPrice: number
  moved: boolean
}

interface HoldState {
  targetId: string
  field: LineField
  dir: 1 | -1
  count: number
  timer: number
}

export function parseOrderPrice(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, '')
  const norm = s.includes('.') ? s.replaceAll(',', '') : s.replace(',', '.')
  if (!/^\d*\.?\d+$/.test(norm)) return null
  const v = Number(norm)
  return Number.isFinite(v) && v > 0 ? v : null
}

export class LineEditor {
  private readonly handle: HTMLButtonElement
  private readonly bubble: HTMLElement
  private readonly bubblePrice: HTMLElement
  private readonly bubbleMeta: HTMLElement
  private readonly bar: HTMLElement
  private readonly input: HTMLInputElement
  private readonly undoBtn: HTMLButtonElement
  private readonly menuBtn: HTMLButtonElement
  private readonly doneBtn: HTMLButtonElement
  private readonly pickBtns: Record<LineField, HTMLButtonElement>
  private readonly undoStack = new UndoStack()
  private readonly coarseMq = matchMedia('(pointer: coarse)')
  private touchSeen = false
  private lastTouch: boolean
  private drag: DragState | null = null
  private hold: HoldState | null = null
  private raf = 0

  constructor(private readonly o: LineEditorOptions) {
    this.handle = document.createElement('button')
    this.handle.type = 'button'
    this.handle.className = 'ol-handle'
    this.handle.dataset.ol = 'handle'
    this.handle.setAttribute('aria-label', 'Drag active line')
    this.handle.hidden = true
    this.handle.innerHTML =
      '<span class="ol-handle-pill"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v14M6 7l4-4 4 4M6 13l4 4 4-4"/></svg></span>'

    this.bubble = document.createElement('div')
    this.bubble.className = 'ol-bubble'
    this.bubble.dataset.ol = 'bubble'
    this.bubble.hidden = true
    this.bubble.innerHTML = '<b></b><span></span>'
    this.bubblePrice = this.bubble.querySelector('b')!
    this.bubbleMeta = this.bubble.querySelector('span')!

    this.bar = document.createElement('div')
    this.bar.className = 'ol-bar'
    this.bar.dataset.ol = 'bar'
    this.bar.setAttribute('role', 'group')
    this.bar.setAttribute('aria-label', 'Edit order lines')
    this.bar.hidden = true
    this.bar.innerHTML = `
      <div class="ol-row1">
        <button type="button" data-k="entry" class="ol-k-entry"><span>Order</span> <b></b></button>
        <button type="button" data-k="sl" class="ol-k-sl"><span>Stop</span> <b></b></button>
        <button type="button" data-k="tp" class="ol-k-tp"><span>Target</span> <b></b></button>
        <button type="button" class="ol-act ol-ico" data-a="undo" aria-label="Undo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5L4 9l4 4M4 9h7.5a4 4 0 0 1 0 8H9"/></svg></button>
        <button type="button" class="ol-act ol-ico ol-fine" data-a="fine" aria-label="Type or step the price" aria-expanded="false"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v8M6 7h8M6 16h8"/></svg></button>
        <button type="button" class="ol-act ol-ico" data-a="done" aria-label="Done" hidden><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9"/></svg></button>
      </div>
      <div class="ol-row2">
        <button type="button" class="ol-nudge" data-n="-1" aria-label="Lower active line">−</button>
        <input type="text" class="ol-input" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="Price of the active line" />
        <button type="button" class="ol-nudge" data-n="1" aria-label="Raise active line">+</button>
        <button type="button" class="ol-act ol-menu" data-a="menu" aria-label="More actions" title="More actions" hidden>⋯</button>
      </div>`

    this.input = this.bar.querySelector<HTMLInputElement>('.ol-input')!
    this.undoBtn = this.bar.querySelector<HTMLButtonElement>('[data-a="undo"]')!
    this.menuBtn = this.bar.querySelector<HTMLButtonElement>('[data-a="menu"]')!
    this.doneBtn = this.bar.querySelector<HTMLButtonElement>('[data-a="done"]')!
    this.pickBtns = {
      entry: this.bar.querySelector<HTMLButtonElement>('[data-k="entry"]')!,
      sl: this.bar.querySelector<HTMLButtonElement>('[data-k="sl"]')!,
      tp: this.bar.querySelector<HTMLButtonElement>('[data-k="tp"]')!,
    }

    o.host.append(this.handle, this.bubble, this.bar)

    this.lastTouch = this.touch
    document.body.classList.toggle('touch-lines', this.lastTouch)
    this.bindEvents()
  }

  get touch(): boolean {
    return this.touchSeen || this.coarseMq.matches || innerWidth <= 640
  }

  owns(target: EventTarget | null): boolean {
    return target instanceof Node && (this.bar.contains(target) || this.handle.contains(target) || this.bubble.contains(target))
  }

  push(): void {
    const target = this.o.getTarget()
    if (!target) return
    this.undoStack.push(target.id, target.levels)
    this.syncButtons()
  }

  trim(): void {
    const target = this.o.getTarget()
    if (target) {
      const prev = this.undoStack.pop(target.id)
      if (prev && !sameLevels(prev, target.levels)) this.undoStack.push(target.id, prev)
    }
    this.sync()
  }

  undo(): boolean {
    const target = this.o.getTarget()
    if (!target) return false
    const prev = this.undoStack.pop(target.id)
    if (!prev) return false
    target.restore(prev)
    this.sync()
    return true
  }

  sync(): void {
    const target = this.o.getTarget()
    if (this.drag && (!target || target.id !== this.drag.targetId || (this.drag.field === 'entry' && target.locked) || target.levels[this.drag.field] === null)) {
      this.abortDrag()
    }
    if (this.hold && (!target || target.id !== this.hold.targetId)) {
      this.stopHold(false)
    }
    if (target) this.undoStack.focus(target.id)

    const showBar = this.touch && !!target
    const wasHidden = this.bar.hidden
    this.bar.hidden = !showBar
    this.o.host.classList.toggle('ol-open', showBar)

    if (showBar && target) {
      for (const f of ['entry', 'sl', 'tp'] as const) {
        const b = this.pickBtns[f]
        b.setAttribute('aria-pressed', String(target.active === f))
        b.disabled = f === 'entry' && target.locked
        const span = b.querySelector('span')!
        if (f === 'entry') span.textContent = target.locked ? 'Entry' : 'Order'
        b.querySelector('b')!.textContent = target.label(f)
      }
      const curPrice = target.levels[target.active]
      if (document.activeElement !== this.input) {
        this.input.value = curPrice === null ? '' : curPrice.toFixed(this.o.digits())
      }
      this.menuBtn.hidden = !target.menu
      this.doneBtn.hidden = !target.done
      this.syncButtons()

      const color = target.color?.[target.active] ?? DEFAULT_COLORS[target.active]
      this.handle.style.setProperty('--ol-k', color)
      this.bubble.style.setProperty('--ol-k', color)

      this.positionHandle()
      if (!this.raf) this.startLoop()
    } else {
      this.handle.hidden = true
      this.bubble.hidden = true
      if (this.raf) {
        cancelAnimationFrame(this.raf)
        this.raf = 0
      }
    }

    if (wasHidden !== this.bar.hidden) {
      requestAnimationFrame(() => {
        if (!this.bar.hidden) this.positionHandle()
      })
    }
  }

  private syncButtons() {
    this.undoBtn.disabled = this.undoStack.size === 0
  }

  private checkMode() {
    const v = this.touch
    document.body.classList.toggle('touch-lines', v)
    if (v === this.lastTouch) return
    this.lastTouch = v
    this.o.onModeChange?.()
    this.sync()
  }

  private startLoop() {
    const step = () => {
      this.raf = 0
      if (this.bar.hidden) return
      this.positionHandle()
      this.raf = requestAnimationFrame(step)
    }
    this.raf = requestAnimationFrame(step)
  }

  private positionHandle() {
    if (this.bar.hidden) {
      this.handle.hidden = true
      return
    }
    const target = this.o.getTarget()
    if (!target || (target.active === 'entry' && target.locked)) {
      this.handle.hidden = true
      return
    }
    const price = target.levels[target.active]
    if (price === null) {
      this.handle.hidden = true
      return
    }
    const y = this.o.series.priceToCoordinate(price)
    const paneH = this.o.chart.panes()[0]?.getHeight() ?? this.o.chartEl.clientHeight
    const plotW = this.o.chart.timeScale().width()
    if (y === null || y < 0 || y > paneH || plotW <= 0) {
      this.handle.hidden = true
      return
    }
    this.handle.hidden = false
    this.handle.style.top = `${Math.round(y - 22)}px`
    this.handle.style.left = `${Math.max(4, Math.round(plotW - 50))}px`
  }

  private abortDrag() {
    const d = this.drag
    if (!d) return
    this.drag = null
    if (this.handle.hasPointerCapture(d.pointerId)) {
      try {
        this.handle.releasePointerCapture(d.pointerId)
      } catch {
        /* ignore release errors */
      }
    }
    this.o.chart.applyOptions({ handleScroll: true, handleScale: true })
    this.bubble.hidden = true
  }

  private stepNudge(dir: 1 | -1, mul: number) {
    const target = this.o.getTarget()
    if (!target || (target.active === 'entry' && target.locked)) return
    const cur = target.levels[target.active]
    if (cur === null || !Number.isFinite(cur)) return
    const step = nudgeStep(cur, this.o.digits()) * mul
    target.put(target.active, cur + dir * step)
  }

  private stopHold(shouldTrim = true) {
    if (!this.hold) return
    clearTimeout(this.hold.timer)
    this.hold = null
    if (shouldTrim) this.trim()
  }

  private bindEvents() {
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch' && !this.touchSeen) {
          this.touchSeen = true
          this.checkMode()
        }
      },
      true,
    )
    window.addEventListener('resize', () => this.checkMode())
    this.coarseMq.addEventListener('change', () => this.checkMode())

    // Drag handle
    this.handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary || this.drag) return
      const target = this.o.getTarget()
      if (!target || (target.active === 'entry' && target.locked)) return
      const startPrice = target.levels[target.active]
      if (startPrice === null) return
      e.stopPropagation()
      e.preventDefault()
      this.input.blur()
      this.drag = {
        pointerId: e.pointerId,
        targetId: target.id,
        field: target.active,
        downX: e.clientX,
        downY: e.clientY,
        armLocalY: 0,
        startPrice,
        moved: false,
      }
      try {
        this.handle.setPointerCapture(e.pointerId)
      } catch {
        /* pointer may lift immediately */
      }
      this.o.chart.applyOptions({ handleScroll: false, handleScale: false })
    })

    this.handle.addEventListener('pointermove', (e) => {
      const d = this.drag
      if (!d || e.pointerId !== d.pointerId) return
      e.stopPropagation()
      const target = this.o.getTarget()
      if (!target || target.id !== d.targetId || (d.field === 'entry' && target.locked)) {
        this.abortDrag()
        this.sync()
        return
      }
      const chartRect = this.o.chartEl.getBoundingClientRect()
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.downX, e.clientY - d.downY) < 4) return
        d.moved = true
        d.armLocalY = e.clientY - chartRect.top
        this.push()
      }
      const pArm = this.o.series.coordinateToPrice(d.armLocalY)
      const pCur = this.o.series.coordinateToPrice(e.clientY - chartRect.top)
      if (pArm !== null && pCur !== null && Number.isFinite(pArm) && Number.isFinite(pCur)) {
        target.put(d.field, d.startPrice + (pCur - pArm))
      }

      const latest = this.o.getTarget()
      if (!latest || latest.id !== d.targetId) {
        this.abortDrag()
        this.sync()
        return
      }
      const pxVal = latest.levels[d.field]
      const pxText = pxVal === null ? '' : pxVal.toFixed(this.o.digits())
      const lbl = latest.label(d.field)
      this.bubblePrice.textContent = pxText
      this.bubbleMeta.textContent = lbl && lbl !== pxText ? lbl : ''
      this.bubble.hidden = false

      const hostRect = this.o.host.getBoundingClientRect()
      const px = e.clientX - hostRect.left
      const py = e.clientY - hostRect.top
      const bw = this.bubble.offsetWidth
      const bh = this.bubble.offsetHeight
      const up = py - 84 > 4
      const left = up ? Math.max(4, Math.min(this.o.host.clientWidth - bw - 4, px - bw / 2)) : Math.max(4, px - bw - 44)
      const top = up ? py - 84 : Math.max(4, py - bh / 2)
      this.bubble.style.left = `${Math.round(left)}px`
      this.bubble.style.top = `${Math.round(top)}px`
      this.positionHandle()
    })

    const endDrag = (e: PointerEvent) => {
      const d = this.drag
      if (!d || e.pointerId !== d.pointerId) return
      e.stopPropagation()
      const moved = d.moved
      this.abortDrag()
      if (moved) this.trim()
      else this.sync()
    }
    this.handle.addEventListener('pointerup', endDrag)
    this.handle.addEventListener('pointercancel', endDrag)
    this.handle.addEventListener('contextmenu', (e) => e.preventDefault())

    // Nudge hold
    this.bar.addEventListener('pointerdown', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-n]')
      if (!btn || e.button !== 0 || !e.isPrimary) return
      const target = this.o.getTarget()
      if (!target || (target.active === 'entry' && target.locked)) return
      if (target.levels[target.active] === null) return
      this.input.blur()
      this.stopHold(false)
      const dir: 1 | -1 = Number(btn.dataset.n) > 0 ? 1 : -1
      const hold: HoldState = { targetId: target.id, field: target.active, dir, count: 0, timer: 0 }
      this.hold = hold
      this.push()
      this.stepNudge(dir, 1)
      const tick = () => {
        if (this.hold !== hold) return
        const cur = this.o.getTarget()
        if (!cur || cur.id !== hold.targetId || cur.active !== hold.field) {
          this.stopHold()
          return
        }
        hold.count++
        this.stepNudge(hold.dir, nudgeMul(hold.count))
        hold.timer = window.setTimeout(tick, 60)
      }
      hold.timer = window.setTimeout(tick, 380)
    })

    window.addEventListener('pointerup', () => this.stopHold())
    window.addEventListener('pointercancel', () => this.stopHold())
    window.addEventListener('blur', () => this.stopHold())

    this.bar.addEventListener('contextmenu', (e) => {
      if (e.target !== this.input) e.preventDefault()
    })

    this.bar.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button')
      const target = this.o.getTarget()
      if (!btn || !target) return
      const k = btn.dataset.k as LineField | undefined
      if (k) {
        if (k === 'entry' && target.locked) return
        target.pick(k)
        this.sync()
        return
      }
      if (btn.dataset.n) {
        if (e.detail === 0) {
          this.push()
          this.stepNudge(Number(btn.dataset.n) > 0 ? 1 : -1, 1)
          this.trim()
        }
        return
      }
      const act = btn.dataset.a
      if (act === 'undo') this.undo()
      else if (act === 'fine') {
        const on = this.o.host.classList.toggle('ol-fine-on')
        btn.setAttribute('aria-expanded', String(on))
        this.positionHandle()
      }
      else if (act === 'menu') {
        const r = btn.getBoundingClientRect()
        target.menu?.(r.right, r.top - 6)
      } else if (act === 'done') {
        target.done?.()
        this.sync()
      }
    })

    this.input.addEventListener('focus', () => this.input.select())
    this.input.addEventListener('change', () => {
      const target = this.o.getTarget()
      const v = parseOrderPrice(this.input.value)
      this.input.blur()
      if (target && v !== null && !(target.active === 'entry' && target.locked)) {
        this.push()
        target.put(target.active, v)
        this.trim()
      } else {
        this.sync()
      }
    })
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.input.blur()
      } else if (e.key === 'Escape') {
        const target = this.o.getTarget()
        const cur = target?.levels[target.active] ?? null
        this.input.value = cur === null ? '' : cur.toFixed(this.o.digits())
        this.input.blur()
      }
    })
  }
}
