import type { Time } from 'lightweight-charts'
import type { Bar } from '../data'
import { tradingDay } from '../time'
import { TIMEFRAMES, TF_SECONDS, type TF } from '../types'
import {
  INDICATORS,
  INDICATOR_BY_TYPE,
  defaultConfig,
  isVisibleOnTf,
  normalizeConfig,
  type ColorDef,
  type Ctx,
  type Env,
  type IndicatorConfig,
  type IndicatorDef,
  type Instance,
  type LineStyleKind,
  type OptionDef,
  type ParamDef,
} from './registry'

/** Indicators that only make sense once on a chart. */
const SINGLETON = new Set(['sessions', 'vwap', 'pivots'])

const TF_BY_SEC = new Map<number, TF>(TIMEFRAMES.map((t) => [TF_SECONDS[t], t]))

const ICON_EYE = '<svg viewBox="0 0 20 20"><path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z"/><circle cx="10" cy="10" r="2.5"/></svg>'
const ICON_EYEOFF =
  '<svg viewBox="0 0 20 20"><path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z"/><path d="M3.5 3.5l13 13"/></svg>'
const ICON_GEAR =
  '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.6 1.6M13.7 13.7l1.6 1.6M4.7 15.3l1.6-1.6M13.7 6.3l1.6-1.6"/></svg>'
const ICON_UP = '<svg viewBox="0 0 20 20"><path d="M5.5 12.5L10 8l4.5 4.5"/></svg>'
const ICON_DOWN = '<svg viewBox="0 0 20 20"><path d="M5.5 7.5L10 12l4.5-4.5"/></svg>'
const ICON_MAX = '<svg viewBox="0 0 20 20"><path d="M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4"/></svg>'
const ICON_RESTORE = '<svg viewBox="0 0 20 20"><path d="M8 4v4H4M12 4v4h4M8 16v-4H4M12 16v-4h4"/></svg>'
const ICON_X = '<svg viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15"/></svg>'

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export class IndicatorManager {
  configs: IndicatorConfig[] = []
  private readonly instances = new Map<string, Instance>()
  private ctx: Ctx | null = null
  private curTf: TF = 'M15'
  private lastIndex = -1
  private readonly paneChipEls: HTMLElement[] = []
  private readonly paneActEls: HTMLElement[] = []
  private readonly paneBoxes = new Map<number, HTMLElement>()
  private readonly paneActions = new Map<number, HTMLElement>()
  onSave: (list: IndicatorConfig[]) => void = () => {}

  constructor(
    private readonly env: Env,
    private readonly chipsEl: HTMLElement,
    private readonly paneLayer: HTMLElement,
    private readonly dialog: HTMLDialogElement,
  ) {
    // The chart lays out panes on its own schedule (resize, pane drag, add/remove),
    // so re-check pane chip positions every frame; DOM is only written when something moved.
    const tick = () => {
      this.positionPaneChips()
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }

  load(list: IndicatorConfig[]) {
    for (const raw of list) {
      const merged = normalizeConfig(raw)
      if (!merged) continue
      const def = INDICATOR_BY_TYPE[merged.type]
      if (!def) continue
      this.configs.push(merged)
      const inst = def.create(this.env, merged)
      inst.restyle(this.curTf)
      this.instances.set(merged.id, inst)
    }
    this.renderChips()
  }

  has(type: string) {
    return this.configs.some((c) => c.type === type)
  }

  canAdd(def: IndicatorDef) {
    return !(SINGLETON.has(def.type) && this.has(def.type))
  }

  add(type: string) {
    const def = INDICATOR_BY_TYPE[type]
    if (!def || !this.canAdd(def)) return
    const cfg = defaultConfig(def)
    this.configs.push(cfg)
    const inst = def.create(this.env, cfg)
    this.instances.set(cfg.id, inst)
    if (this.ctx) inst.update({ ...this.ctx, incremental: false })
    inst.restyle(this.curTf)
    this.save()
  }

  remove(id: string) {
    this.instances.get(id)?.destroy()
    this.instances.delete(id)
    this.configs = this.configs.filter((c) => c.id !== id)
    this.dropEmptyPanes()
    this.save()
  }

  /** Recompute every indicator for the bars currently loaded on the chart. */
  update(bars: Bar[], times: Time[], tfSec: number, incremental = false) {
    const n = bars.length
    const tf = TF_BY_SEC.get(tfSec) ?? this.curTf
    const tfChanged = tf !== this.curTf
    this.curTf = tf
    const ctx: Ctx = {
      times,
      rawTimes: new Float64Array(n),
      o: new Float64Array(n),
      h: new Float64Array(n),
      l: new Float64Array(n),
      c: new Float64Array(n),
      v: new Float64Array(n),
      day: new Float64Array(n),
      intraday: tfSec < 86400,
      tfSec,
      tf,
      incremental,
    }
    for (let i = 0; i < n; i++) {
      const b = bars[i]
      ctx.rawTimes[i] = b.time
      ctx.o[i] = b.open
      ctx.h[i] = b.high
      ctx.l[i] = b.low
      ctx.c[i] = b.close
      ctx.v[i] = b.volume
      ctx.day[i] = tradingDay(b.time)
    }
    this.ctx = ctx
    this.lastIndex = -1 // old crosshair index belongs to the previous bar window
    for (const inst of this.instances.values()) {
      inst.update(ctx)
      if (tfChanged) inst.restyle(tf)
    }
    this.renderChips()
  }

  /** Data window rows: every visible indicator with its values at bar i. */
  dataRows(i: number): { name: string; vals: [string, string, string][] }[] {
    const out: { name: string; vals: [string, string, string][] }[] = []
    for (const cfg of this.configs) {
      const inst = this.instances.get(cfg.id)
      const def = INDICATOR_BY_TYPE[cfg.type]
      if (!inst || !def || cfg.hidden || !isVisibleOnTf(cfg, this.curTf)) continue
      const vals = inst.values(i).filter(([, v]) => v !== '')
      if (vals.length) out.push({ name: def.label(cfg), vals: vals as [string, string, string][] })
    }
    return out
  }

  /** pane shown alone (TradingView "Maximize pane"); null = all panes */
  private maxed: number | null = null
  private stretch: number[] = []
  toggleMaxPane(idx: number) {
    const panes = this.env.chart.panes()
    if (this.maxed === null) {
      this.stretch = panes.map((p) => p.getStretchFactor())
      panes.forEach((p, k) => p.setStretchFactor(k === idx ? 1 : 0.0001))
      this.maxed = idx
    } else {
      panes.forEach((p, k) => p.setStretchFactor(this.stretch[k] ?? 1))
      this.maxed = null
    }
    this.renderChips()
  }

  /** Update chip values for the bar under the crosshair (or the last bar). */
  legend(i: number) {
    this.lastIndex = i
    this.positionPaneChips()
    for (const cfg of this.configs) {
      const el = document.querySelector<HTMLElement>(`[data-ind="${cfg.id}"] .chip-vals`)
      const inst = this.instances.get(cfg.id)
      if (!el || !inst) continue
      if (cfg.hidden || !isVisibleOnTf(cfg, this.curTf) || cfg.output?.statusValues === false) {
        el.innerHTML = ''
        continue
      }
      el.innerHTML = inst
        .values(i)
        .map(([label, value, color]) =>
          value === ''
            ? `<span style="color:${color}">${label}</span>`
            : `<span style="color:${color}">${label ? `<span class="k">${label}</span>` : ''}${value}</span>`,
        )
        .join('')
    }
  }

  private save() {
    this.renderChips()
    this.onSave(this.configs)
  }

  private dropEmptyPanes() {
    const panes = this.env.chart.panes()
    // pane 0 = candles, pane 1 = volume; remove from the bottom so indices stay valid
    for (let i = panes.length - 1; i >= 2; i--) {
      if (panes[i].getSeries().length === 0) this.env.chart.removePane(i)
    }
  }

  private movePane(fromIdx: number, toIdx: number) {
    const panes = this.env.chart.panes()
    if (fromIdx < 2 || toIdx < 2 || fromIdx >= panes.length || toIdx >= panes.length || fromIdx === toIdx) return
    panes[fromIdx].moveTo(toIdx)
    const overlays = this.configs.filter((c) => INDICATOR_BY_TYPE[c.type]?.place === 'overlay')
    const lower = this.configs
      .filter((c) => INDICATOR_BY_TYPE[c.type]?.place === 'pane')
      .sort((a, b) => (this.instances.get(a.id)?.pane() ?? 0) - (this.instances.get(b.id)?.pane() ?? 0))
    this.configs = [...overlays, ...lower]
    this.save()
  }

  // ---------- chips ----------

  private chip(cfg: IndicatorConfig): HTMLElement {
    const def = INDICATOR_BY_TYPE[cfg.type]
    const el = document.createElement('div')
    const tfHidden = !cfg.hidden && !isVisibleOnTf(cfg, this.curTf)
    el.className = 'chip' + (cfg.hidden ? ' is-hidden' : '') + (tfHidden ? ' is-tf-hidden' : '')
    el.dataset.ind = cfg.id
    const showInputs = cfg.output?.statusInputs !== false
    const title = showInputs ? def.label(cfg) : (def.shortName ?? def.name)
    el.innerHTML =
      `<button type="button" class="chip-name" aria-expanded="false">${esc(title)}</button><span class="chip-vals"></span>` +
      `<button type="button" class="chip-btn" data-act="toggle" title="${cfg.hidden ? 'Show' : 'Hide'}" aria-label="${cfg.hidden ? 'Show' : 'Hide'} ${esc(title)}">${cfg.hidden ? ICON_EYEOFF : ICON_EYE}</button>` +
      `<button type="button" class="chip-btn" data-act="edit" title="Settings" aria-label="Settings for ${esc(title)}">${ICON_GEAR}</button>` +
      `<button type="button" class="chip-btn" data-act="remove" title="Remove" aria-label="Remove ${esc(title)}">${ICON_X}</button>`
    el.addEventListener('click', (e) => {
      const name = (e.target as HTMLElement).closest('.chip-name')
      if (name) {
        // one open at a time: on a phone an open row covers the candles
        const open = !el.classList.contains('open')
        for (const c of document.querySelectorAll('.chip.open')) {
          c.classList.remove('open')
          c.querySelector('.chip-name')?.setAttribute('aria-expanded', 'false')
        }
        el.classList.toggle('open', open)
        name.setAttribute('aria-expanded', String(open))
        return
      }
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act
      if (act === 'toggle') {
        cfg.hidden = !cfg.hidden
        this.refreshOne(cfg.id, false)
        this.save()
      } else if (act === 'remove') this.remove(cfg.id)
      else if (act === 'edit') this.openEditor(cfg.id)
    })
    return el
  }

  collapsed = false
  onCollapse: (collapsed: boolean) => void = () => {}

  private renderChips() {
    this.chipsEl.replaceChildren()
    const overlays = this.configs.filter((c) => INDICATOR_BY_TYPE[c.type]?.place === 'overlay')
    if (overlays.length) {
      const t = document.createElement('button')
      t.type = 'button'
      t.className = 'chips-toggle'
      t.setAttribute('aria-expanded', String(!this.collapsed))
      t.textContent = this.collapsed ? `▸ ${overlays.length} indicators` : '▾ hide'
      t.addEventListener('click', () => {
        this.collapsed = !this.collapsed
        this.onCollapse(this.collapsed)
        this.renderChips()
      })
      this.chipsEl.append(t)
    }
    for (const el of this.paneChipEls) el.remove()
    for (const el of this.paneActEls) el.remove()
    this.paneChipEls.length = 0
    this.paneActEls.length = 0
    this.paneBoxes.clear()
    this.paneActions.clear()

    const byPane = new Map<number, HTMLElement>()
    const paneIds = new Map<number, string[]>()
    for (const cfg of this.configs) {
      const def = INDICATOR_BY_TYPE[cfg.type]
      const inst = this.instances.get(cfg.id)
      if (!def || !inst) continue
      if (def.place === 'overlay') {
        if (!this.collapsed) this.chipsEl.append(this.chip(cfg))
        continue
      }
      const paneIdx = inst.pane()
      let box = byPane.get(paneIdx)
      if (!box) {
        box = document.createElement('div')
        box.className = 'pane-chips'
        this.paneLayer.append(box)
        byPane.set(paneIdx, box)
        this.paneChipEls.push(box)
        this.paneBoxes.set(paneIdx, box)
        paneIds.set(paneIdx, [])
      }
      box.append(this.chip(cfg))
      paneIds.get(paneIdx)!.push(cfg.id)
    }

    const totalPanes = this.env.chart.panes().length
    for (const [paneIdx, ids] of paneIds) {
      if (paneIdx < 2) continue
      const bar = document.createElement('div')
      bar.className = 'pane-actions'
      bar.innerHTML =
        `<button type="button" class="pane-act-btn" data-p="up" title="Move pane up" ${paneIdx <= 2 ? 'disabled' : ''}>${ICON_UP}</button>` +
        `<button type="button" class="pane-act-btn" data-p="down" title="Move pane down" ${paneIdx >= totalPanes - 1 ? 'disabled' : ''}>${ICON_DOWN}</button>` +
        (this.maxed === paneIdx
          ? `<button type="button" class="pane-act-btn" data-p="max" title="Restore panes" aria-label="Restore panes">${ICON_RESTORE}</button>`
          : `<button type="button" class="pane-act-btn" data-p="max" title="Maximize pane" aria-label="Maximize pane">${ICON_MAX}</button>`) +
        `<button type="button" class="pane-act-btn" data-p="rm" title="Remove pane">${ICON_X}</button>`
      bar.addEventListener('click', (e) => {
        e.stopPropagation()
        const p = (e.target as HTMLElement).closest<HTMLElement>('[data-p]')?.dataset.p
        if (p === 'up') this.movePane(paneIdx, paneIdx - 1)
        else if (p === 'down') this.movePane(paneIdx, paneIdx + 1)
        else if (p === 'max') this.toggleMaxPane(paneIdx)
        else if (p === 'rm') {
          if (this.maxed !== null) this.toggleMaxPane(paneIdx)
          for (const id of ids) {
            this.instances.get(id)?.destroy()
            this.instances.delete(id)
          }
          const rm = new Set(ids)
          this.configs = this.configs.filter((c) => !rm.has(c.id))
          this.dropEmptyPanes()
          this.save()
        }
      })
      this.paneLayer.append(bar)
      this.paneActEls.push(bar)
      this.paneActions.set(paneIdx, bar)
    }

    this.positionPaneChips()
    if (this.lastIndex >= 0 || this.ctx) this.legend(this.lastIndex >= 0 ? this.lastIndex : (this.ctx?.c.length ?? 1) - 1)
  }

  /**
   * Pane chips and top-right actions live in our own layer over the chart
   * (lightweight-charts rebuilds its pane DOM).
   */
  positionPaneChips() {
    if (!this.paneBoxes.size && !this.paneActions.size) return
    const base = this.paneLayer.getBoundingClientRect()
    const panes = this.env.chart.panes()
    const psW = this.env.chart.priceScale('right').width() || 60
    for (const [idx, box] of this.paneBoxes) {
      const row = panes[idx]?.getHTMLElement()
      const act = this.paneActions.get(idx)
      if (!row) {
        box.hidden = true
        if (act) act.hidden = true
        continue
      }
      const r = row.getBoundingClientRect()
      const top = `${Math.round(r.top - base.top + 4)}px`
      const left = `${Math.round(r.left - base.left + 8)}px`
      if (box.hidden) box.hidden = false
      if (box.style.top !== top) box.style.top = top
      if (box.style.left !== left) box.style.left = left
      if (act) {
        const right = `${Math.round(base.right - r.right + psW + 8)}px`
        if (act.hidden) act.hidden = false
        if (act.style.top !== top) act.style.top = top
        if (act.style.right !== right) act.style.right = right
      }
    }
  }

  // ---------- add menu ----------

  buildMenu(menu: HTMLElement) {
    const groups: [string, IndicatorDef[]][] = [
      ['Presets', INDICATORS.filter((d) => d.group === 'preset')],
      ['On the chart', INDICATORS.filter((d) => d.place === 'overlay' && d.group !== 'preset')],
      ['Lower panel', INDICATORS.filter((d) => d.place === 'pane')],
    ]
    const render = () => {
      menu.replaceChildren()
      for (const [title, defs] of groups) {
        if (!defs.length) continue
        const h = document.createElement('div')
        h.className = 'menu-title'
        h.textContent = title
        menu.append(h)
        for (const def of defs) {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'menu-item'
          b.textContent = def.name
          b.disabled = !this.canAdd(def)
          if (b.disabled) b.title = 'Already on the chart'
          b.addEventListener('click', () => {
            this.add(def.type)
            render()
          })
          menu.append(b)
        }
      }
    }
    render()
    return render
  }

  // ---------- TradingView tabbed settings dialog ----------

  private openEditor(id: string) {
    const cfg = this.configs.find((c) => c.id === id)
    if (!cfg) return
    const def = INDICATOR_BY_TYPE[cfg.type]
    const d = this.dialog
    const before = structuredClone(cfg)
    const ac = new AbortController()

    const optsList = def.options ?? []
    const hasInputs = def.params.length > 0 || optsList.length > 0
    const hasStyle = def.colors.length > 0
    type TabId = 'inputs' | 'style' | 'vis'
    const tabs: { id: TabId; label: string }[] = [
      ...(hasInputs ? [{ id: 'inputs' as const, label: 'Inputs' }] : []),
      ...(hasStyle ? [{ id: 'style' as const, label: 'Style' }] : []),
      { id: 'vis' as const, label: 'Visibility' },
    ]
    let activeTab: TabId = tabs[0].id

    const renderInputsHtml = () => {
      const sections: string[] = []
      const bySec = new Map<string, { opts: OptionDef[]; params: ParamDef[] }>()
      const addSec = (s: string) => {
        if (!bySec.has(s)) {
          bySec.set(s, { opts: [], params: [] })
          sections.push(s)
        }
        return bySec.get(s)!
      }
      for (const p of def.params) addSec(p.section ?? '').params.push(p)
      for (const o of optsList) addSec(o.section ?? '').opts.push(o)

      const parts: string[] = []
      const renderOpt = (o: OptionDef) => {
        const val = cfg.options?.[o.key] ?? o.value
        if (o.kind === 'bool') {
          return `<label class="ind-check" data-opt="${esc(o.key)}">
            <input type="checkbox" name="o:${esc(o.key)}" ${val ? 'checked' : ''}>
            <span>${esc(o.label)}</span>
          </label>`
        }
        const choices = (o.choices ?? [])
          .map((ch) => `<option value="${esc(ch.value)}" ${String(val) === ch.value ? 'selected' : ''}>${esc(ch.label)}</option>`)
          .join('')
        return `<label class="ind-row" data-opt="${esc(o.key)}"><span>${esc(o.label)}</span>
          <select name="o:${esc(o.key)}">${choices}</select></label>`
      }
      const renderParam = (p: ParamDef) =>
        `<label class="ind-row" data-param="${esc(p.key)}"><span>${esc(p.label)}</span>
          <input type="number" name="p:${esc(p.key)}" value="${cfg.params[p.key]}" min="${p.min}" max="${p.max}" step="${p.step}" required></label>`

      for (const sec of sections) {
        const grp = bySec.get(sec)!
        if (sec) parts.push(`<div class="ind-section">${esc(sec)}</div>`)
        if (sec) {
          for (const o of grp.opts) parts.push(renderOpt(o))
          for (const p of grp.params) parts.push(renderParam(p))
        } else {
          for (const p of grp.params) parts.push(renderParam(p))
          for (const o of grp.opts) parts.push(renderOpt(o))
        }
      }
      return parts.join('')
    }

    const renderStyleHtml = () => {
      const rows = def.colors.map((c: ColorDef) => {
        const st = cfg.styles?.[c.key]
        const vis = st?.visible !== false
        const w = Math.round(st?.width ?? c.defaultWidth ?? 1)
        const ls = st?.style ?? c.defaultStyle ?? 'solid'
        const toggle =
          c.toggleable !== false
            ? `<input type="checkbox" name="sv:${esc(c.key)}" ${vis ? 'checked' : ''} aria-label="Show ${esc(c.label)}">`
            : `<span class="ind-vis-spacer"></span>`
        const lineCtrls =
          c.line !== false
            ? `<select name="sw:${esc(c.key)}" aria-label="Width">
                ${[1, 2, 3, 4].map((n) => `<option value="${n}" ${w === n ? 'selected' : ''}>${n}px</option>`).join('')}
              </select>
              <select name="ss:${esc(c.key)}" aria-label="Line style">
                ${(['solid', 'dashed', 'dotted'] as const).map((k) => `<option value="${k}" ${ls === k ? 'selected' : ''}>${k[0].toUpperCase() + k.slice(1)}</option>`).join('')}
              </select>`
            : ''
        return `<div class="ind-style-row ${c.line === false ? 'no-line' : ''}">
          ${toggle}
          <span class="ind-plot-lbl">${esc(c.label)}</span>
          <input type="color" name="c:${esc(c.key)}" value="${esc(cfg.colors[c.key])}">
          ${lineCtrls}
        </div>`
      })
      const pLbl = cfg.output?.priceScaleLabels ?? def.defaultPriceLabels ?? true
      const sVal = cfg.output?.statusValues !== false
      const sInp = cfg.output?.statusInputs !== false
      return (
        rows.join('') +
        `<div class="ind-section">OUTPUT VALUES</div>
         <label class="ind-check"><input type="checkbox" name="out:priceScaleLabels" ${pLbl ? 'checked' : ''}><span>Labels on price scale</span></label>
         <label class="ind-check"><input type="checkbox" name="out:statusValues" ${sVal ? 'checked' : ''}><span>Values in status line</span></label>
         <div class="ind-section">INPUT VALUES</div>
         <label class="ind-check"><input type="checkbox" name="out:statusInputs" ${sInp ? 'checked' : ''}><span>Inputs in status line</span></label>`
      )
    }

    const renderVisHtml = () => {
      const checks = TIMEFRAMES.map(
        (tf) => `<label class="ind-vis-cell">
          <input type="checkbox" name="vt:${tf}" ${isVisibleOnTf(cfg, tf) ? 'checked' : ''}>
          <span>${tf}</span>
        </label>`,
      ).join('')
      return `<div class="ind-vis-presets">
          <button type="button" data-vis="all">All</button>
          <button type="button" data-vis="intraday">Intraday (M1–H1)</button>
          <button type="button" data-vis="swing">Swing (H1–D1)</button>
        </div>
        <div class="ind-vis-grid">${checks}</div>`
    }

    d.innerHTML = `<form method="dialog" class="ind-form">
      <div class="ind-head">
        <h2>${esc(def.name)}</h2>
        <button type="button" class="ind-close" data-act="cancel" aria-label="Close">✕</button>
      </div>
      <div class="ind-tabs" role="tablist">
        ${tabs.map((t) => `<button type="button" class="ind-tab" role="tab" data-tab="${t.id}" aria-selected="${t.id === activeTab}">${t.label}</button>`).join('')}
      </div>
      <div class="ind-body">
        ${hasInputs ? `<div class="ind-panel" data-panel="inputs" ${activeTab === 'inputs' ? '' : 'hidden'}>${renderInputsHtml()}</div>` : ''}
        ${hasStyle ? `<div class="ind-panel" data-panel="style" ${activeTab === 'style' ? '' : 'hidden'}>${renderStyleHtml()}</div>` : ''}
        <div class="ind-panel" data-panel="vis" ${activeTab === 'vis' ? '' : 'hidden'}>${renderVisHtml()}</div>
      </div>
      <div class="form-actions ind-foot">
        <button type="button" data-act="reset">Defaults</button>
        <span class="spacer"></span>
        <button type="button" data-act="cancel">Cancel</button>
        <button type="submit" class="primary">Ok</button>
      </div>
    </form>`

    const form = d.querySelector('form')!

    const syncDisabled = () => {
      const opts = cfg.options ?? {}
      for (const p of def.params) {
        const el = form.elements.namedItem(`p:${p.key}`) as HTMLInputElement | null
        const off = Boolean(p.disabledWhen?.(opts))
        if (el) el.disabled = off
        form.querySelector<HTMLElement>(`[data-param="${p.key}"]`)?.classList.toggle('is-disabled', off)
      }
      for (const o of optsList) {
        const el = form.elements.namedItem(`o:${o.key}`) as HTMLInputElement | HTMLSelectElement | null
        const off = Boolean(o.disabledWhen?.(opts))
        if (el) el.disabled = off
        form.querySelector<HTMLElement>(`[data-opt="${o.key}"]`)?.classList.toggle('is-disabled', off)
      }
    }

    const syncDomFromCfg = () => {
      for (const p of def.params) {
        const el = form.elements.namedItem(`p:${p.key}`) as HTMLInputElement | null
        if (el) el.value = String(cfg.params[p.key])
      }
      for (const o of optsList) {
        const el = form.elements.namedItem(`o:${o.key}`) as HTMLInputElement | HTMLSelectElement | null
        const val = cfg.options?.[o.key] ?? o.value
        if (el instanceof HTMLInputElement) el.checked = Boolean(val)
        else if (el) el.value = String(val)
      }
      for (const c of def.colors) {
        const ce = form.elements.namedItem(`c:${c.key}`) as HTMLInputElement | null
        if (ce) ce.value = cfg.colors[c.key]
        const ve = form.elements.namedItem(`sv:${c.key}`) as HTMLInputElement | null
        if (ve) ve.checked = cfg.styles?.[c.key]?.visible !== false
        const we = form.elements.namedItem(`sw:${c.key}`) as HTMLSelectElement | null
        if (we) we.value = String(cfg.styles?.[c.key]?.width ?? c.defaultWidth ?? 1)
        const se = form.elements.namedItem(`ss:${c.key}`) as HTMLSelectElement | null
        if (se) se.value = String(cfg.styles?.[c.key]?.style ?? c.defaultStyle ?? 'solid')
      }
      const pLbl = form.elements.namedItem('out:priceScaleLabels') as HTMLInputElement | null
      if (pLbl) pLbl.checked = cfg.output?.priceScaleLabels ?? def.defaultPriceLabels ?? true
      const sVal = form.elements.namedItem('out:statusValues') as HTMLInputElement | null
      if (sVal) sVal.checked = cfg.output?.statusValues !== false
      const sInp = form.elements.namedItem('out:statusInputs') as HTMLInputElement | null
      if (sInp) sInp.checked = cfg.output?.statusInputs !== false
      for (const tf of TIMEFRAMES) {
        const ve = form.elements.namedItem(`vt:${tf}`) as HTMLInputElement | null
        if (ve) ve.checked = isVisibleOnTf(cfg, tf)
      }
      syncDisabled()
    }

    const readAndApply = (recompute: boolean) => {
      for (const p of def.params) {
        const el = form.elements.namedItem(`p:${p.key}`) as HTMLInputElement | null
        if (!el) continue
        const v = Number(el.value)
        if (Number.isFinite(v) && v >= p.min && v <= p.max) cfg.params[p.key] = v
      }
      cfg.options = cfg.options ?? {}
      for (const o of optsList) {
        const el = form.elements.namedItem(`o:${o.key}`) as HTMLInputElement | HTMLSelectElement | null
        if (!el) continue
        cfg.options[o.key] = el instanceof HTMLInputElement ? el.checked : el.value
      }
      cfg.styles = cfg.styles ?? {}
      for (const c of def.colors) {
        const ce = form.elements.namedItem(`c:${c.key}`) as HTMLInputElement | null
        if (ce) cfg.colors[c.key] = ce.value
        const prev = cfg.styles[c.key] ?? {}
        const ve = form.elements.namedItem(`sv:${c.key}`) as HTMLInputElement | null
        const we = form.elements.namedItem(`sw:${c.key}`) as HTMLSelectElement | null
        const se = form.elements.namedItem(`ss:${c.key}`) as HTMLSelectElement | null
        cfg.styles[c.key] = {
          visible: ve ? ve.checked : prev.visible ?? true,
          width: we ? Number(we.value) : prev.width ?? c.defaultWidth ?? 1,
          style: se ? (se.value as LineStyleKind) : prev.style ?? c.defaultStyle ?? 'solid',
        }
      }
      const pLbl = form.elements.namedItem('out:priceScaleLabels') as HTMLInputElement | null
      const sVal = form.elements.namedItem('out:statusValues') as HTMLInputElement | null
      const sInp = form.elements.namedItem('out:statusInputs') as HTMLInputElement | null
      if (pLbl || sVal || sInp) {
        cfg.output = {
          priceScaleLabels: pLbl ? pLbl.checked : cfg.output?.priceScaleLabels ?? true,
          statusValues: sVal ? sVal.checked : cfg.output?.statusValues ?? true,
          statusInputs: sInp ? sInp.checked : cfg.output?.statusInputs ?? true,
        }
      }
      cfg.visibility = cfg.visibility ?? {}
      for (const tf of TIMEFRAMES) {
        const ve = form.elements.namedItem(`vt:${tf}`) as HTMLInputElement | null
        if (ve) cfg.visibility[tf] = ve.checked
      }
      syncDisabled()
      this.refreshOne(cfg.id, recompute)
    }

    syncDisabled()

    const onInputOrChange = (e: Event) => {
      const name = (e.target as HTMLElement | null)?.getAttribute('name') ?? ''
      const recompute = name.startsWith('p:') || name.startsWith('o:') || (cfg.type === 'macd' && name === 'sv:upGrow')
      readAndApply(recompute)
    }
    form.addEventListener('input', onInputOrChange)
    form.addEventListener('change', onInputOrChange)

    form.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tab], [data-act], [data-vis]')
      if (!el) return
      if (el.dataset.tab) {
        activeTab = el.dataset.tab as TabId
        for (const btn of form.querySelectorAll<HTMLElement>('[data-tab]')) {
          btn.setAttribute('aria-selected', String(btn.dataset.tab === activeTab))
        }
        for (const pnl of form.querySelectorAll<HTMLElement>('[data-panel]')) {
          pnl.hidden = pnl.dataset.panel !== activeTab
        }
        return
      }
      if (el.dataset.vis) {
        const mode = el.dataset.vis
        cfg.visibility = cfg.visibility ?? {}
        for (const tf of TIMEFRAMES) {
          const on =
            mode === 'all'
              ? true
              : mode === 'intraday'
                ? tf === 'M1' || tf === 'M5' || tf === 'M15' || tf === 'M30' || tf === 'H1'
                : tf === 'H1' || tf === 'H4' || tf === 'D1'
          cfg.visibility[tf] = on
          const box = form.elements.namedItem(`vt:${tf}`) as HTMLInputElement | null
          if (box) box.checked = on
        }
        this.refreshOne(cfg.id, false)
        return
      }
      const act = el.dataset.act
      if (act === 'cancel') {
        ac.abort()
        Object.assign(cfg, structuredClone(before))
        this.refreshOne(cfg.id, true)
        d.close()
      } else if (act === 'reset') {
        const base = defaultConfig(def)
        cfg.params = structuredClone(base.params)
        cfg.colors = structuredClone(base.colors)
        cfg.options = structuredClone(base.options)
        cfg.styles = structuredClone(base.styles)
        cfg.output = structuredClone(base.output)
        cfg.visibility = structuredClone(base.visibility)
        syncDomFromCfg()
        this.refreshOne(cfg.id, true)
      }
    })

    form.addEventListener('submit', () => {
      ac.abort()
      readAndApply(true)
      this.save()
    })

    d.addEventListener(
      'cancel',
      () => {
        ac.abort()
        Object.assign(cfg, structuredClone(before))
        this.refreshOne(cfg.id, true)
      },
      { signal: ac.signal },
    )

    d.showModal()
  }

  private refreshOne(id: string, recompute = true) {
    const inst = this.instances.get(id)
    if (!inst) return
    if (recompute && this.ctx) inst.update({ ...this.ctx, incremental: false })
    inst.restyle(this.curTf)
    this.renderChips()
  }
}
