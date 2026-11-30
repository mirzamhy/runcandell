/**
 * Drawing UI around DrawingLayer: TradingView-style left toolbar, flyouts with Favorites stars,
 * draggable Favorites floating bar, inline chart text editor, style bar, and 4-tab settings modal.
 */
import { EXTRA_PT_NAMES } from './drawextra'
import {
  CAN,
  DEFAULT_STYLE,
  TOOL_LABEL,
  type Dash,
  type Drawing,
  type DrawingLayer,
  type DrawKind,
  type DrawStyle,
  type Magnet,
  type Tool,
} from './drawings'
import { ask } from './shared/ask'
import { px as fmtPx, pxStep } from './current'

export const askClear = () => ask('You can undo it with Ctrl+Z.', { title: 'Delete all drawings?', ok: 'Delete all', danger: true })

type IconKey =
  | Tool
  | 'magnet'
  | 'delete'
  | 'clear'
  | 'copy'
  | 'undo'
  | 'redo'
  | 'eye'
  | 'eyeoff'
  | 'lock'
  | 'unlock'
  | 'lockall'
  | 'list'
  | 'gear'
  | 'star'
  | 'starfill'
  | 'stay'

const ICON: Record<IconKey, string> = {
  undo: '<path d="M7 5L3 9l4 4"/><path d="M3 9h9a5 5 0 0 1 0 10H9"/>',
  redo: '<path d="M13 5l4 4-4 4"/><path d="M17 9H8a5 5 0 0 0 0 10h3"/>',
  eye: '<path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z"/><circle cx="10" cy="10" r="2.5"/>',
  eyeoff: '<path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z"/><path d="M3 3l14 14"/>',
  lock: '<rect x="4.5" y="9" width="11" height="8" rx="1"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>',
  unlock: '<rect x="4.5" y="9" width="11" height="8" rx="1"/><path d="M7 9V6.5a3 3 0 0 1 5.8-1"/>',
  lockall: '<rect x="4.5" y="9" width="11" height="8" rx="1"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/><circle cx="10" cy="13" r="1"/>',
  list: '<path d="M7 5h10M7 10h10M7 15h10"/><circle cx="3.5" cy="5" r="1"/><circle cx="3.5" cy="10" r="1"/><circle cx="3.5" cy="15" r="1"/>',
  gear: '<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.6 1.6M13.7 13.7l1.6 1.6M4.7 15.3l1.6-1.6M13.7 6.3l1.6-1.6"/>',
  star: '<path d="M10 2.5l2.3 4.7 5.2.8-3.7 3.6.9 5.2L10 14.3 5.3 16.8l.9-5.2L2.5 8l5.2-.8z"/>',
  starfill: '<path class="solid" d="M10 2.5l2.3 4.7 5.2.8-3.7 3.6.9 5.2L10 14.3 5.3 16.8l.9-5.2L2.5 8l5.2-.8z"/>',
  stay: '<path d="M4 15l9-9 2 2-9 9H4z"/><path d="M11 6l3-3 3 3-3 3"/><circle cx="14.5" cy="14.5" r="2.5"/>',
  cursor: '<path class="solid" d="M5 3l10 6-4.5 1.2L13 15l-1.8.9-2.4-4.8L5 14z"/>',
  trend: '<path d="M4 16L16 4"/><circle cx="4" cy="16" r="1.8"/><circle cx="16" cy="4" r="1.8"/>',
  ray: '<path d="M4 16L18 2"/><circle cx="4" cy="16" r="1.8"/><circle cx="10" cy="10" r="1.8"/>',
  infoline: '<path d="M4 15L14 5"/><rect x="11" y="11" width="6.5" height="5" rx="1"/><circle cx="4" cy="15" r="1.5"/>',
  extline: '<path d="M1 19L19 1"/><circle cx="7" cy="13" r="1.8"/><circle cx="13" cy="7" r="1.8"/>',
  trendangle: '<path d="M4 15L15 5M4 15h11"/><path d="M10 15a6 6 0 0 0-2.2-4.6"/>',
  hline: '<path d="M2 10h16"/><circle cx="10" cy="10" r="1.8"/>',
  hray: '<path d="M6 10h12"/><circle cx="6" cy="10" r="1.8"/>',
  vline: '<path d="M10 2v16"/><circle cx="10" cy="10" r="1.8"/>',
  cross: '<path d="M2 10h16M10 2v16"/><circle cx="10" cy="10" r="1.8"/>',
  channel: '<path d="M3 12L12 3M8 17L17 8"/><path d="M5.5 14.5l9-9" stroke-dasharray="2 2"/>',
  regtrend: '<path d="M3 14L17 6M3 10L17 2"/><path d="M3 12L17 4" stroke-dasharray="2 2"/>',
  flatchannel: '<path d="M3 11L17 4M3 16h14"/>',
  disjoint: '<path d="M3 12L17 5M3 15L17 17"/>',
  pitchfork: '<path d="M4 16L16 4M3 11l8-8M9 17l8-8"/>',
  schiff: '<path d="M4 16V10l12-6M4 7l9-4M8 17l9-4"/>',
  modschiff: '<path d="M4 16L8 10l8-6M5 6l9-3M8 17l9-4"/>',
  insidefork: '<path d="M4 16L15 5M6 11l6-6M9 14l6-6"/>',
  fib: '<path d="M3 4h14M3 8h14M3 12h14M3 16h14"/>',
  fibext: '<path d="M3 17l4-9 3 5 2-4"/><path d="M12 5h6M12 9h6M12 13h6M12 17h6"/>',
  fibchannel: '<path d="M3 10L12 3M5 14L14 7M7 18L16 11"/>',
  fibtime: '<path d="M4 3v14M7 3v14M11 3v14M17 3v14"/>',
  fibfan: '<path d="M3 16L17 4M3 16L17 9M3 16L17 14"/>',
  fibtrendtime: '<path d="M3 14l4-5M10 3v14M13 3v14M17 3v14"/>',
  fibcircle: '<circle cx="10" cy="10" r="3"/><circle cx="10" cy="10" r="6"/><circle cx="10" cy="10" r="8.5"/>',
  fibspiral: '<path d="M10 10a2 2 0 1 1 2 2a4 4 0 1 1-4-4a6.5 6.5 0 0 1 6.5 6.5"/>',
  fibarc: '<path d="M4 15a8 8 0 0 1 12 0M6.5 15a5 5 0 0 1 7 0"/>',
  fibwedge: '<path d="M4 16L16 4M4 16h13M10 16a6 6 0 0 0-1.8-4.2M14 16a10 10 0 0 0-3-7"/>',
  pitchfan: '<path d="M4 16L15 5M4 16L17 10M4 16L10 3M10 3L17 10"/>',
  gannbox: '<rect x="3.5" y="4" width="13" height="12"/><path d="M3.5 10h13M10 4v12M3.5 4l13 12M3.5 16l13-12"/>',
  gannsqfix: '<rect x="4" y="4" width="12" height="12"/><circle cx="10" cy="10" r="6"/><path d="M4 4l12 12M4 16L16 4"/>',
  gannsq: '<rect x="3.5" y="4" width="13" height="12"/><ellipse cx="10" cy="10" rx="6.5" ry="6"/><path d="M3.5 4l13 12"/>',
  gannfan: '<path d="M4 16L16 4M4 16L11 4M4 16L16 11M4 16h13"/>',
  xabcd: '<path d="M2.5 14L6 5l4 8 3.5-9L17.5 12"/><circle cx="6" cy="5" r="1.2"/><circle cx="10" cy="13" r="1.2"/><circle cx="13.5" cy="4" r="1.2"/>',
  cypher: '<path d="M2.5 14L6 4l4 8 4-9L17.5 10"/><path d="M2.5 14L14 3" stroke-dasharray="2 2"/>',
  hns: '<path d="M2 15l3-5 2.5 2L10 4l2.5 8 2.5-2 3 5"/><path d="M4 13h12" stroke-dasharray="2 2"/>',
  abcd: '<path d="M3 14L7.5 5 12 13 16.5 4"/>',
  tripat: '<path d="M3 5l14 4-14 6z"/>',
  threedrives: '<path d="M2 15l3-6 2 3 3-6 2 3 3-5 3 5"/>',
  elliott: '<path d="M2.5 15L5.5 8l3 4 4-8 2.5 5 2.5-6"/>',
  elliottabc: '<path d="M3 13l5-7 4 6 5-7"/>',
  elliotttri: '<path d="M3 5l4 9 3-7 3 5 3-4 2 2"/>',
  elliottwxy: '<path d="M3 6l4 8 3-5 3 5 4-8"/>',
  elliottwxyz: '<path d="M2 13l3-6 3 5 3-6 3 6 3-5"/>',
  cyclic: '<path d="M4 3v14M8 3v14M12 3v14M16 3v14"/>',
  timecycles: '<path d="M2 14a4 4 0 0 1 8 0a4 4 0 0 1 8 0"/>',
  sineline: '<path d="M2 10c2-6 4-6 6 0s4 6 6 0 4-6 6 0"/>',
  long: '<path d="M4 3h12v7H4zM4 10h12v7H4z"/><path d="M10 14V6M7.5 8.5L10 6l2.5 2.5"/>',
  short: '<path d="M4 3h12v7H4zM4 10h12v7H4z"/><path d="M10 6v8M7.5 11.5L10 14l2.5-2.5"/>',
  forecast: '<rect x="3.5" y="4.5" width="13" height="11"/><path d="M5 14L14 6M14 6h-4M14 6v4"/>',
  barspattern: '<path d="M4 7v6M7 5v8M11 8v6M14 6v7M17 9v6"/>',
  ghostfeed: '<path d="M4 12v4M7 9v5M11 10v4M14 7v5M17 5v5" stroke-dasharray="2 1.5"/>',
  sector: '<path d="M5 15L11 4a9 9 0 0 1 6 11z"/>',
  avwap: '<path d="M3 14c4-1 7-6 14-8"/><circle cx="5" cy="13.5" r="2"/><path d="M3 7v10M9 4v12"/>',
  frvp: '<path d="M4 3v14M16 3v14M4 5h6M4 8h9M4 11h11M4 14h5"/>',
  avp: '<path d="M4 3v14M4 5h7M4 8h11M4 11h9M4 14h5"/>',
  pricerange: '<path d="M4 4h12M4 16h12M10 5v10M8 7l2-2 2 2M8 13l2 2 2-2"/>',
  daterange: '<path d="M4 4v12M16 4v12M5 10h10M7 8l-2 2 2 2M13 8l2 2-2 2"/>',
  range: '<rect x="3.5" y="3.5" width="13" height="13"/><path d="M10 6v8M8 8l2-2 2 2M8 12l2 2 2-2"/>',
  brush: '<path d="M14 3l3 3-8 8c-1.5 1.5-4 1.5-5 1 1-1.5.5-3 2-4.5z"/>',
  highlighter: '<path d="M12 3l5 5-7 7H5v-5z"/><path d="M3 17h7"/>',
  arrowmarker: '<path d="M4 16L14 6M15 5l-5 1 4 4z"/>',
  arrow: '<path d="M4 16L15 5M15 5H9M15 5v6"/>',
  arrowup: '<path d="M10 4l5 6h-3v6H8v-6H5z"/>',
  arrowdown: '<path d="M10 16l5-6h-3V4H8v6H5z"/>',
  rect: '<rect x="3.5" y="5.5" width="13" height="9"/>',
  rotrect: '<path d="M5 11l6-6 5 5-6 6z"/>',
  path: '<path d="M3 15l4-7 4 4 5-7"/><path d="M13 5h3v3"/><circle cx="3" cy="15" r="1.4"/><circle cx="7" cy="8" r="1.4"/><circle cx="11" cy="12" r="1.4"/>',
  circle: '<circle cx="10" cy="10" r="6.5"/><circle cx="10" cy="10" r="1.2"/>',
  ellipse: '<ellipse cx="10" cy="10" rx="7" ry="5"/>',
  polyline: '<path d="M4 14l4-8 6 2 2 7-7-2z"/>',
  triangle: '<path d="M10 4L17 16H3z"/>',
  arc: '<path d="M4 14a8 8 0 0 1 12 0"/><circle cx="4" cy="14" r="1.2"/><circle cx="10" cy="10" r="1.2"/><circle cx="16" cy="14" r="1.2"/>',
  curve: '<path d="M4 15C6 4 14 4 16 15"/><circle cx="4" cy="15" r="1.5"/><circle cx="10" cy="6" r="1.5"/><circle cx="16" cy="15" r="1.5"/>',
  dblcurve: '<path d="M3 14C6 4 14 16 17 6"/><circle cx="3" cy="14" r="1.2"/><circle cx="17" cy="6" r="1.2"/>',
  text: '<path d="M5 5h10M10 5v11M8 16h4"/>',
  magnet: '<path d="M5 3v7a5 5 0 0 0 10 0V3h-3.5v7a1.5 1.5 0 0 1-3 0V3z"/><path d="M5 6.5h3.5M11.5 6.5H15"/>',
  delete: '<path d="M5 6h10M8 6V4h4v2M6.5 6l.8 10h5.4l.8-10"/>',
  clear: '<path d="M4 4l12 12M16 4L4 16"/>',
  copy: '<rect x="7" y="7" width="10" height="10" rx="1"/><path d="M13 7V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h3"/>',
}

const svg = (k: IconKey) => `<svg viewBox="0 0 20 20" aria-hidden="true">${ICON[k]}</svg>`

interface ToolGroup {
  name: string
  tools: Tool[]
  sections?: { title: string; tools: Tool[] }[]
}

const GROUPS: ToolGroup[] = [
  { name: 'Cursor', tools: ['cursor'] },
  {
    name: 'Lines',
    tools: [
      'trend', 'ray', 'infoline', 'extline', 'trendangle', 'hline', 'hray', 'vline', 'cross',
      'channel', 'regtrend', 'flatchannel', 'disjoint',
      'pitchfork', 'schiff', 'modschiff', 'insidefork',
    ],
    sections: [
      { title: 'Lines', tools: ['trend', 'ray', 'infoline', 'extline', 'trendangle', 'hline', 'hray', 'vline', 'cross'] },
      { title: 'Channels', tools: ['channel', 'regtrend', 'flatchannel', 'disjoint'] },
      { title: 'Pitchforks', tools: ['pitchfork', 'schiff', 'modschiff', 'insidefork'] },
    ],
  },
  {
    name: 'Fibonacci',
    tools: [
      'fib', 'fibext', 'fibchannel', 'fibtime', 'fibfan', 'fibtrendtime', 'fibcircle', 'fibspiral', 'fibarc', 'fibwedge', 'pitchfan',
      'gannbox', 'gannsqfix', 'gannsq', 'gannfan',
    ],
    sections: [
      { title: 'Fibonacci', tools: ['fib', 'fibext', 'fibchannel', 'fibtime', 'fibfan', 'fibtrendtime', 'fibcircle', 'fibspiral', 'fibarc', 'fibwedge', 'pitchfan'] },
      { title: 'Gann', tools: ['gannbox', 'gannsqfix', 'gannsq', 'gannfan'] },
    ],
  },
  {
    name: 'Patterns',
    tools: [
      'xabcd', 'cypher', 'hns', 'abcd', 'tripat', 'threedrives',
      'elliott', 'elliottabc', 'elliotttri', 'elliottwxy', 'elliottwxyz',
      'cyclic', 'timecycles', 'sineline',
    ],
    sections: [
      { title: 'Chart patterns', tools: ['xabcd', 'cypher', 'hns', 'abcd', 'tripat', 'threedrives'] },
      { title: 'Elliott waves', tools: ['elliott', 'elliottabc', 'elliotttri', 'elliottwxy', 'elliottwxyz'] },
      { title: 'Cycles', tools: ['cyclic', 'timecycles', 'sineline'] },
    ],
  },
  {
    name: 'Forecast & Volume',
    tools: [
      'long', 'short', 'forecast', 'barspattern', 'ghostfeed', 'sector',
      'avwap', 'frvp', 'avp',
      'pricerange', 'daterange', 'range',
    ],
    sections: [
      { title: 'Forecasting', tools: ['long', 'short', 'forecast', 'barspattern', 'ghostfeed', 'sector'] },
      { title: 'Volume-based', tools: ['avwap', 'frvp', 'avp'] },
      { title: 'Measurers', tools: ['pricerange', 'daterange', 'range'] },
    ],
  },
  {
    name: 'Brushes & Shapes',
    tools: [
      'brush', 'highlighter',
      'arrowmarker', 'arrow', 'arrowup', 'arrowdown',
      'rect', 'rotrect', 'path', 'circle', 'ellipse', 'polyline', 'triangle', 'arc', 'curve', 'dblcurve',
    ],
    sections: [
      { title: 'Brushes', tools: ['brush', 'highlighter'] },
      { title: 'Arrows', tools: ['arrowmarker', 'arrow', 'arrowup', 'arrowdown'] },
      { title: 'Shapes', tools: ['rect', 'rotrect', 'path', 'circle', 'ellipse', 'polyline', 'triangle', 'arc', 'curve', 'dblcurve'] },
    ],
  },
  { name: 'Text', tools: ['text'] },
]

const HOTKEY: Partial<Record<Tool, string>> = {
  trend: 'Alt+T',
  hline: 'Alt+H',
  hray: 'Alt+J',
  vline: 'Alt+V',
  cross: 'Alt+C',
  fib: 'Alt+F',
  rect: 'Alt+Shift+R',
}

const DEFAULT_FAVS: Tool[] = [
  'hray',
  'channel',
  'fib',
  'long',
  'short',
  'avwap',
  'frvp',
  'pricerange',
  'daterange',
  'range',
  'brush',
  'rect',
  'path',
  'circle',
  'ellipse',
  'curve',
]

const MAGNET_NEXT: Record<Magnet, Magnet> = { off: 'weak', weak: 'strong', strong: 'off' }
const MAGNET_LABEL: Record<Magnet, string> = { off: 'Magnet off', weak: 'Weak magnet', strong: 'Strong magnet' }
const COLORS = ['#4c8dff', '#2ec4b6', '#26a69a', '#f5a524', '#ef5350', '#a78bfa', '#e6e9ef', '#9aa4b2']
const KEY = {
  magnet: 'rc.v1.magnet',
  styles: 'rc.v1.drawStyles',
  groups: 'rc.v1.toolGroups',
  hideAll: 'rc.v1.drawHideAll',
  stay: 'rc.v1.drawStay',
  favs: 'rc.v1.favTools',
  favOpen: 'rc.v1.favOpen',
  favPos: 'rc.v1.favPos',
}
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const PT_NAMES: Partial<Record<DrawKind, string[]>> = {
  ...EXTRA_PT_NAMES,
  long: ['Entry', 'Target', 'Stop'],
  short: ['Entry', 'Target', 'Stop'],
  channel: ['Start', 'End', 'Width'],
  fibext: ['Point 1', 'Point 2', 'Point 3'],
  curve: ['Start', 'End', 'Control'],
  circle: ['Center', 'Radius edge'],
  xabcd: ['X', 'A', 'B', 'C', 'D'],
  elliott: ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'],
}

export interface DrawToolsOptions {
  /** UTC seconds to a datetime-local value in the chart's zone, and back */
  toInput: (t: number) => string
  fromInput: (v: string) => number | null
  timeframes: readonly string[]
}

function read<T>(k: string, fallback: T): T {
  try {
    const v = localStorage.getItem(k)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}

function write(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* storage full or blocked */
  }
}

export const magnetLabel = (m: Magnet) => MAGNET_LABEL[m]

export class DrawTools {
  private readonly nav: HTMLElement
  private readonly chartWrap: HTMLElement
  private readonly layer: DrawingLayer
  private readonly bar: HTMLElement
  private readonly fly: HTMLElement
  private readonly favBar: HTMLElement
  private current: Record<string, Tool>
  private favs: Tool[]
  private favOpen: boolean
  private favPos: { x: number; y: number } | null
  private stayBtn!: HTMLButtonElement
  private magnetBtn!: HTMLButtonElement
  private lockAllBtn!: HTMLButtonElement
  private undoBtn!: HTMLButtonElement
  private redoBtn!: HTMLButtonElement
  private eyeBtn!: HTMLButtonElement
  private listBtn!: HTMLButtonElement
  private favBtn!: HTMLButtonElement
  private readonly tree: HTMLElement
  private readonly dlg: HTMLDialogElement
  private dlgBefore: Drawing | null = null
  private inlineEd: HTMLTextAreaElement | null = null

  constructor(
    nav: HTMLElement,
    chartWrap: HTMLElement,
    layer: DrawingLayer,
    private readonly opts: DrawToolsOptions,
  ) {
    this.nav = nav
    this.chartWrap = chartWrap
    this.layer = layer
    layer.hideAll = read<boolean>(KEY.hideAll, false)
    layer.magnet = read<Magnet>(KEY.magnet, 'off')
    layer.stayInMode = read<boolean>(KEY.stay, false)
    layer.styles = read<Partial<Record<DrawKind, DrawStyle>>>(KEY.styles, {})
    this.current = { ...Object.fromEntries(GROUPS.map((g) => [g.name, g.tools[0]])), ...read<Record<string, Tool>>(KEY.groups, {}) }
    this.favs = read<Tool[]>(KEY.favs, DEFAULT_FAVS).filter((t) => t in TOOL_LABEL && t !== 'cursor')
    this.favOpen = read<boolean>(KEY.favOpen, true)
    this.favPos = read<{ x: number; y: number } | null>(KEY.favPos, null)

    this.fly = document.createElement('div')
    this.fly.className = 'tool-fly'
    this.fly.hidden = true
    this.fly.setAttribute('role', 'menu')
    document.body.append(this.fly)

    this.bar = document.createElement('div')
    this.bar.className = 'draw-bar'
    this.bar.hidden = true
    this.bar.setAttribute('role', 'toolbar')
    this.bar.setAttribute('aria-label', 'Drawing style')
    chartWrap.append(this.bar)

    this.favBar = document.createElement('div')
    this.favBar.className = 'fav-bar'
    this.favBar.setAttribute('role', 'toolbar')
    this.favBar.setAttribute('aria-label', 'Favorite drawing tools')
    chartWrap.append(this.favBar)
    this.bindFavDrag()

    this.tree = document.createElement('aside')
    this.tree.className = 'obj-tree'
    this.tree.hidden = true
    this.tree.setAttribute('aria-label', 'Drawing list')
    chartWrap.append(this.tree)
    this.tree.addEventListener('click', (e) => this.onTreeClick(e))

    this.dlg = document.createElement('dialog')
    this.dlg.className = 'cs-dialog dd-dialog'
    document.body.append(this.dlg)
    this.dlg.addEventListener('input', (e) => this.onDlgInput(e))
    this.dlg.addEventListener('change', (e) => this.onDlgInput(e))
    this.dlg.addEventListener('click', (e) => this.onDlgClick(e))
    this.dlg.addEventListener('cancel', () => this.dlgRestore())
    layer.onOpen = (d) => this.openSettings(d.id)
    layer.onInlineText = (d, pos, isNew) => this.openInlineText(d, pos, isNew)

    this.buildNav()
    this.renderFavBar()
    layer.onToolChange = () => this.syncNav()
    layer.onSelect = (d) => {
      this.renderBar(d ? d.id : null)
      this.renderTree()
    }
    const prevChange = layer.onChange
    layer.onChange = () => {
      prevChange()
      this.afterChange()
    }
    this.syncNav()

    // capture phase: the chart stops pointer events from bubbling
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.fly.hidden && !this.fly.contains(e.target as Node) && !(e.target as HTMLElement).closest('.tool-caret, [data-group]')) {
          this.fly.hidden = true
        }
      },
      true,
    )
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.fly.hidden = true
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || document.querySelector('dialog[open]')) return
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const k = e.key.toLowerCase()
        const map: Record<string, Tool> = e.shiftKey
          ? { r: 'rect' }
          : { t: 'trend', h: 'hline', j: 'hray', v: 'vline', c: 'cross', f: 'fib' }
        const t = map[k]
        if (t) {
          e.preventDefault()
          this.fly.hidden = true
          this.layer.setTool(t)
        }
      }
    })
  }

  /** onChange is reassigned by duel mode: keep style saving attached */
  rebindChange(fn: () => void) {
    this.layer.onChange = () => {
      fn()
      this.afterChange()
    }
  }

  private afterChange() {
    write(KEY.styles, this.layer.styles)
    this.syncNav()
    this.renderTree()
    if (this.layer.selected && !this.bar.contains(document.activeElement)) this.renderBar(this.layer.selected)
  }

  cycleMagnet() {
    this.setMagnet(MAGNET_NEXT[this.layer.magnet])
  }

  private setMagnet(m: Magnet) {
    this.layer.magnet = m
    write(KEY.magnet, m)
    this.syncNav()
  }

  // ---------- toolbar ----------

  private buildNav() {
    const n = this.nav
    n.innerHTML = ''
    for (const g of GROUPS) {
      const wrap = document.createElement('div')
      wrap.className = 'tool-group'
      const b = document.createElement('button')
      b.type = 'button'
      b.dataset.group = g.name
      b.addEventListener('click', () => {
        const t = this.current[g.name]
        if (this.layer.tool === t && g.tools.length > 1) return this.openFly(g, wrap)
        this.layer.setTool(t)
      })
      wrap.append(b)
      if (g.tools.length > 1) {
        const c = document.createElement('button')
        c.type = 'button'
        c.className = 'tool-caret'
        c.title = `Choose a ${g.name.toLowerCase()} tool`
        c.setAttribute('aria-label', c.title)
        c.addEventListener('click', () => (this.fly.hidden || this.fly.dataset.group !== g.name ? this.openFly(g, wrap) : (this.fly.hidden = true)))
        wrap.append(c)
      }
      n.append(wrap)
    }
    const sep = () => Object.assign(document.createElement('div'), { className: 'tools-sep' })
    n.append(sep())
    this.magnetBtn = this.button('magnet', '', () => this.cycleMagnet())
    this.magnetBtn.classList.add('magnet')
    this.stayBtn = this.button('stay', 'Stay in drawing mode', () => {
      this.layer.setStayInMode(!this.layer.stayInMode)
      write(KEY.stay, this.layer.stayInMode)
      this.syncNav()
    })
    this.lockAllBtn = this.button('lockall', 'Lock / unlock all drawings', () => {
      const lock = this.layer.drawings.some((d) => !d.locked)
      for (const d of this.layer.drawings) this.layer.patch(d.id, (x) => (x.locked = lock || undefined))
    })
    n.append(this.magnetBtn, this.stayBtn, sep())
    this.undoBtn = this.button('undo', 'Undo (Ctrl+Z)', () => this.layer.undo())
    this.redoBtn = this.button('redo', 'Redo (Ctrl+Y)', () => this.layer.redo())
    this.eyeBtn = this.button('eye', '', () => {
      this.layer.hideAll = !this.layer.hideAll
      write(KEY.hideAll, this.layer.hideAll)
      if (this.layer.hideAll) this.layer.select(null)
      this.layer.refresh()
      this.syncNav()
      this.renderTree()
    })
    this.listBtn = this.button('list', 'Drawing list: hide, lock or delete one by one', () => {
      this.tree.hidden = !this.tree.hidden
      this.renderTree()
      this.syncNav()
    })
    this.favBtn = this.button('star', 'Show / hide Favorites drawing bar', () => {
      this.favOpen = !this.favOpen
      write(KEY.favOpen, this.favOpen)
      this.renderFavBar()
      this.syncNav()
    })
    n.append(
      this.undoBtn,
      this.redoBtn,
      sep(),
      this.lockAllBtn,
      this.listBtn,
      this.eyeBtn,
      this.button('delete', 'Delete the selected drawing (Delete)', () => this.layer.removeSelected()),
      this.button('clear', 'Delete all drawings', () => {
        if (this.layer.drawings.length) void askClear().then((ok) => ok && this.layer.clear())
      }),
      sep(),
      this.favBtn,
    )
  }

  private button(icon: IconKey, title: string, onClick: () => void) {
    const b = document.createElement('button')
    b.type = 'button'
    b.innerHTML = svg(icon)
    if (title) {
      b.title = title
      b.setAttribute('aria-label', title)
    }
    b.addEventListener('click', onClick)
    return b
  }

  private openFly(g: ToolGroup, anchor: HTMLElement) {
    const r = anchor.getBoundingClientRect()
    this.fly.dataset.group = g.name
    const renderSec = (title: string | null, tools: Tool[]) =>
      (title ? `<p class="tf-sec">${esc(title)}</p>` : '') +
      tools
        .map((t) => {
          const fav = this.favs.includes(t)
          const hk = HOTKEY[t]
          return `<div class="tf-row">
            <button type="button" role="menuitem" class="tf-pick" data-tool="${t}" aria-pressed="${this.layer.tool === t}">
              ${svg(t)}<span class="tf-lbl">${TOOL_LABEL[t]}</span>${hk ? `<kbd class="tf-hint">${hk}</kbd>` : ''}
            </button>
            <button type="button" class="tf-star ${fav ? 'on' : ''}" data-fav="${t}" title="${fav ? 'Remove from favorites' : 'Add to favorites'}" aria-pressed="${fav}">
              ${svg(fav ? 'starfill' : 'star')}
            </button>
          </div>`
        })
        .join('')

    this.fly.innerHTML = g.sections
      ? g.sections.map((s) => renderSec(s.title, s.tools)).join('')
      : renderSec(g.name, g.tools)

    this.fly.hidden = false
    const h = this.fly.offsetHeight
    this.fly.style.left = `${r.right + 6}px`
    this.fly.style.top = `${Math.max(8, Math.min(r.top, innerHeight - h - 8))}px`

    for (const b of this.fly.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      b.addEventListener('click', () => {
        const t = b.dataset.tool as Tool
        this.current[g.name] = t
        write(KEY.groups, this.current)
        this.fly.hidden = true
        this.layer.setTool(t)
      })
    }
    for (const sBtn of this.fly.querySelectorAll<HTMLButtonElement>('[data-fav]')) {
      sBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        const t = sBtn.dataset.fav as Tool
        const on = !this.favs.includes(t)
        this.favs = on ? [...this.favs, t] : this.favs.filter((x) => x !== t)
        write(KEY.favs, this.favs)
        sBtn.classList.toggle('on', on)
        sBtn.setAttribute('aria-pressed', String(on))
        sBtn.innerHTML = svg(on ? 'starfill' : 'star')
        this.renderFavBar()
      })
    }
  }

  private renderFavBar() {
    this.favBar.hidden = !this.favOpen || !this.favs.length
    if (this.favBar.hidden) return
    this.favBar.innerHTML =
      `<span class="fav-grip" title="Drag favorites bar">⋮⋮</span>` +
      this.favs
        .map(
          (t) =>
            `<button type="button" class="fav-btn" data-ftool="${t}" title="${TOOL_LABEL[t]}${HOTKEY[t] ? ` (${HOTKEY[t]})` : ''}" aria-pressed="${this.layer.tool === t}">${svg(t)}</button>`,
        )
        .join('')
    if (this.favPos) {
      this.favBar.style.left = `${this.favPos.x}px`
      this.favBar.style.top = `${this.favPos.y}px`
      this.favBar.style.bottom = 'auto'
    }
    for (const b of this.favBar.querySelectorAll<HTMLButtonElement>('[data-ftool]')) {
      b.addEventListener('click', () => {
        const t = b.dataset.ftool as Tool
        this.layer.setTool(this.layer.tool === t ? 'cursor' : t)
      })
    }
  }

  private bindFavDrag() {
    let drag: { sx: number; sy: number; ox: number; oy: number } | null = null
    this.favBar.addEventListener('pointerdown', (e) => {
      const grip = (e.target as HTMLElement).closest('.fav-grip')
      if (!grip) return
      e.preventDefault()
      e.stopPropagation()
      const r = this.favBar.getBoundingClientRect()
      const pr = this.chartWrap.getBoundingClientRect()
      drag = { sx: e.clientX, sy: e.clientY, ox: r.left - pr.left, oy: r.top - pr.top }
      this.favBar.setPointerCapture(e.pointerId)
    })
    this.favBar.addEventListener('pointermove', (e) => {
      if (!drag) return
      const pr = this.chartWrap.getBoundingClientRect()
      const maxX = Math.max(8, pr.width - this.favBar.offsetWidth - 8)
      const maxY = Math.max(8, pr.height - this.favBar.offsetHeight - 8)
      const x = Math.max(8, Math.min(maxX, drag.ox + (e.clientX - drag.sx)))
      const y = Math.max(8, Math.min(maxY, drag.oy + (e.clientY - drag.sy)))
      this.favBar.style.left = `${x}px`
      this.favBar.style.top = `${y}px`
      this.favBar.style.bottom = 'auto'
      this.favPos = { x, y }
    })
    this.favBar.addEventListener('pointerup', (e) => {
      if (!drag) return
      drag = null
      if (this.favBar.hasPointerCapture(e.pointerId)) this.favBar.releasePointerCapture(e.pointerId)
      if (this.favPos) write(KEY.favPos, this.favPos)
    })
  }

  private syncNav() {
    const tool = this.layer.tool
    for (const g of GROUPS) {
      if (g.tools.includes(tool)) this.current[g.name] = tool
      const b = this.nav.querySelector<HTMLButtonElement>(`[data-group="${g.name}"]`)!
      const t = this.current[g.name]
      b.innerHTML = svg(t)
      const hk = HOTKEY[t] ? ` (${HOTKEY[t]})` : t === 'cursor' ? ' (Esc)' : ''
      b.title = TOOL_LABEL[t] + hk
      b.setAttribute('aria-label', b.title)
      b.setAttribute('aria-pressed', String(tool === t))
    }
    const m = this.layer.magnet
    this.magnetBtn.setAttribute('aria-pressed', String(m !== 'off'))
    this.magnetBtn.dataset.mode = m
    this.magnetBtn.title = `${MAGNET_LABEL[m]} (click to switch; hold Ctrl while drawing to flip it)`
    this.magnetBtn.setAttribute('aria-label', MAGNET_LABEL[m])
    this.stayBtn.setAttribute('aria-pressed', String(this.layer.stayInMode))
    const allLocked = this.layer.drawings.length > 0 && this.layer.drawings.every((d) => d.locked)
    this.lockAllBtn.setAttribute('aria-pressed', String(allLocked))
    this.undoBtn.disabled = !this.layer.canUndo
    this.redoBtn.disabled = !this.layer.canRedo
    const hid = this.layer.hideAll
    this.eyeBtn.innerHTML = svg(hid ? 'eyeoff' : 'eye')
    this.eyeBtn.title = hid ? 'Show all drawings' : 'Hide all drawings'
    this.eyeBtn.setAttribute('aria-label', this.eyeBtn.title)
    this.eyeBtn.setAttribute('aria-pressed', String(hid))
    this.listBtn.setAttribute('aria-pressed', String(!this.tree.hidden))
    this.favBtn.innerHTML = svg(this.favOpen ? 'starfill' : 'star')
    this.favBtn.setAttribute('aria-pressed', String(this.favOpen))
    for (const b of this.favBar.querySelectorAll<HTMLButtonElement>('[data-ftool]')) {
      b.setAttribute('aria-pressed', String(b.dataset.ftool === tool))
    }
  }

  // ---------- inline text editor ----------

  openInlineText(d: Drawing, pos: { x: number; y: number }, isNew = false) {
    this.inlineEd?.remove()
    this.inlineEd = null
    const st = this.layer.styleOf(d)
    const size = st.fontSize ?? 14
    const beforeText = st.text ?? 'Text'
    const ta = document.createElement('textarea')
    ta.className = 'inline-text-edit'
    ta.placeholder = 'Add text'
    ta.rows = 1
    ta.value = isNew && beforeText === DEFAULT_STYLE.text.text ? '' : beforeText
    ta.style.color = st.color
    ta.style.fontSize = `${size}px`
    const wrapW = this.chartWrap.clientWidth || 800
    const wrapH = this.chartWrap.clientHeight || 400
    ta.style.left = `${Math.max(8, Math.min(wrapW - 180, Math.round(pos.x)))}px`
    ta.style.top = `${Math.max(8, Math.min(wrapH - 50, Math.round(pos.y - size - 6)))}px`
    this.chartWrap.append(ta)
    this.inlineEd = ta

    let finished = false
    const resize = () => {
      ta.style.height = 'auto'
      ta.style.height = `${Math.max(28, ta.scrollHeight)}px`
      ta.style.width = `${Math.max(140, Math.min(360, ...ta.value.split('\n').map((l) => l.length * size * 0.68 + 24)))}px`
    }
    const done = (keep: boolean) => {
      if (finished) return
      finished = true
      ta.remove()
      if (this.inlineEd === ta) this.inlineEd = null
      if (!keep) {
        if (isNew && !ta.value.trim()) {
          this.layer.select(d.id)
          this.layer.removeSelected()
        } else {
          this.layer.patch(d.id, (x) => {
            x.style = { ...this.layer.styleOf(x), text: beforeText }
          })
        }
        return
      }
      const nextText = ta.value.trim() ? ta.value : isNew ? 'Text' : beforeText
      this.layer.patch(d.id, (x) => {
        x.style = { ...this.layer.styleOf(x), text: nextText }
      })
    }

    ta.addEventListener('pointerdown', (e) => e.stopPropagation())
    ta.addEventListener('input', () => {
      resize()
      d.style = { ...this.layer.styleOf(d), text: ta.value || ' ' }
      this.layer.refresh()
    })
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        done(false)
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        done(true)
      }
    })
    ta.addEventListener('blur', () => done(true))
    resize()
    ta.focus()
    if (!isNew) ta.select()
  }

  // ---------- object list ----------

  private describe(d: Drawing): string {
    const px = (p: number) => fmtPx(p)
    const st = this.layer.styleOf(d)
    if (d.kind === 'text') return st.text || 'Text'
    if (st.text) return st.text
    if (d.kind === 'vline') return this.opts.toInput(d.pts[0].t).replace('T', ' ')
    if (d.pts.length === 1) return px(d.pts[0].p)
    if (isFreehandKind(d.kind)) return `${d.pts.length} pts`
    return `${px(d.pts[0].p)} → ${px(d.pts[1].p)}`
  }

  private renderTree() {
    if (this.tree.hidden) return
    const list = [...this.layer.drawings].reverse()
    const row = (d: Drawing) => {
      const tfNote = d.tfs ? ` <small>(${d.tfs.length} TF)</small>` : ''
      return `<li class="${d.id === this.layer.selected ? 'sel' : ''}${d.hidden ? ' off' : ''}" data-id="${d.id}">
        <i style="color:${this.layer.styleOf(d).color}">${svg(d.kind)}</i>
        <button type="button" class="ot-name" data-ot="select">${TOOL_LABEL[d.kind]}<small>${esc(this.describe(d))}</small>${tfNote}</button>
        <button type="button" data-ot="hide" title="${d.hidden ? 'Show' : 'Hide'}" aria-label="${d.hidden ? 'Show' : 'Hide'}">${svg(d.hidden ? 'eyeoff' : 'eye')}</button>
        <button type="button" data-ot="lock" title="${d.locked ? 'Unlock' : 'Lock'}" aria-label="${d.locked ? 'Unlock' : 'Lock'}" aria-pressed="${!!d.locked}">${svg(d.locked ? 'lock' : 'unlock')}</button>
        <button type="button" data-ot="delete" title="Delete" aria-label="Delete">${svg('delete')}</button>
      </li>`
    }
    this.tree.innerHTML = `
      <header><b>Drawings (${list.length})</b>
        <button type="button" data-ot="lockall" title="Lock / unlock all">${svg('lock')}</button>
        <button type="button" data-ot="close" aria-label="Close list">✕</button></header>
      ${this.layer.hideAll ? '<p class="ot-note">All drawings are hidden (eye icon in the toolbar).</p>' : ''}
      ${list.length ? `<ul>${list.map(row).join('')}</ul>` : '<p class="ot-note">No drawings yet. Pick a tool in the left toolbar.</p>'}
      <p class="ot-note">Double-click a drawing on the chart for settings: Style, Text, Coordinates, Visibility.</p>`
  }

  private onTreeClick(e: Event) {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ot]')
    if (!b) return
    const a = b.dataset.ot
    if (a === 'close') {
      this.tree.hidden = true
      return this.syncNav()
    }
    if (a === 'lockall') {
      const lock = this.layer.drawings.some((d) => !d.locked)
      for (const d of this.layer.drawings) this.layer.patch(d.id, (x) => (x.locked = lock || undefined))
      return
    }
    const id = b.closest<HTMLElement>('[data-id]')?.dataset.id
    if (!id) return
    if (a === 'select') {
      const d = this.layer.drawings.find((x) => x.id === id)
      if (d && this.layer.isVisible(d)) this.layer.select(id)
      return
    }
    if (a === 'hide') return this.layer.patch(id, (d) => (d.hidden = !d.hidden || undefined))
    if (a === 'lock') return this.layer.patch(id, (d) => (d.locked = !d.locked || undefined))
    if (a === 'delete') {
      this.layer.select(id)
      this.layer.removeSelected()
    }
  }

  // ---------- 4-tab settings dialog (Style | Text | Coordinates | Visibility) ----------

  openSettings(id: string) {
    const d = this.layer.drawings.find((x) => x.id === id)
    if (!d) return
    this.dlgBefore = structuredClone(d)
    this.dlg.dataset.id = id
    this.renderDlg(d)
    this.dlg.showModal()
  }

  private renderDlg(d: Drawing) {
    const st = this.layer.styleOf(d)
    const k = d.kind
    const names = PT_NAMES[k] ?? d.pts.map((_, i) => `Point ${i + 1}`)
    const sel = (key: string, cur: string | number, opts: [string | number, string][], attr = 'data-st') =>
      `<select ${attr}="${key}">${opts.map(([v, l]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${l}</option>`).join('')}</select>`
    const row = (label: string, ctl: string) => `<div class="cs-row"><span>${label}</span><div class="cs-ctl">${ctl}</div></div>`

    const extVal = st.extendL && st.extendR ? 'both' : st.extendL ? 'left' : st.extendR ? 'right' : 'none'
    const styleRows = [
      CAN.extend(k)
        ? row('Extend', sel('extMode', extVal, [['none', "Don't extend"], ['left', 'Extend left'], ['right', 'Extend right'], ['both', 'Extend both']], 'data-ext'))
        : '',
      row(
        k === 'text' ? 'Text colour' : CAN.fill(k) ? 'Border' : 'Line',
        `<input type="color" data-st="color" value="${st.color}">` +
          (k === 'text' ? '' : sel('width', st.width, [1, 2, 3, 4].map((w) => [w, `${w}px`]))) +
          (k === 'text' ? '' : sel('dash', st.dash, [['solid', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted']])),
      ),
      CAN.midLine(k)
        ? row(
            'Middle line',
            `<input type="checkbox" data-st="midLine"${st.midLine ? ' checked' : ''} aria-label="Middle line">` +
              `<input type="color" data-st="midColor" value="${st.midColor ?? st.color}">` +
              sel('midDash', st.midDash ?? 'dash', [['solid', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted']]),
          )
        : '',
      CAN.fill(k)
        ? row(
            'Background',
            `<input type="checkbox" data-st="showFill"${st.showFill !== false ? ' checked' : ''} aria-label="Background fill">` +
              `<input type="color" data-st="fill" value="${st.fill ?? st.color}">` +
              `<input type="range" min="0" max="80" data-st="fillAlpha" value="${st.fillAlpha ?? 15}" aria-label="Fill opacity"><output>${st.fillAlpha ?? 15}%</output>`,
          )
        : '',
      k === 'highlighter'
        ? row('Opacity', `<input type="range" min="10" max="70" data-st="fillAlpha" value="${st.fillAlpha ?? 35}"><output>${st.fillAlpha ?? 35}%</output>`)
        : '',
      k === 'avwap'
        ? row('Bands', `<label class="cs-null"><input type="checkbox" data-st="avwapBands"${st.avwapBands ? ' checked' : ''}> Show ±1σ std dev bands</label>`)
        : '',
      k === 'frvp' || k === 'avp'
        ? row('Row count', sel('frvpBins', st.frvpBins ?? 32, [[16, '16 rows'], [24, '24 rows'], [32, '32 rows'], [48, '48 rows'], [64, '64 rows']]))
        : '',
    ].join('')

    const hasTextTab = k === 'text' || CAN.label(k)
    const textPanel = hasTextTab
      ? k === 'text'
        ? `<textarea data-st="text" rows="3" placeholder="Add text">${esc(st.text ?? '')}</textarea>${row('Text size', sel('fontSize', st.fontSize ?? 14, [10, 12, 14, 16, 20, 24, 32].map((v) => [v, `${v}px`])))}`
        : `<input type="text" data-st="text" maxlength="80" placeholder="e.g. Strong support, Supply zone" value="${esc(st.text ?? '')}">${row('Label size', sel('fontSize', st.fontSize ?? 12, [10, 12, 14, 16, 20].map((v) => [v, `${v}px`])))}`
      : ''

    const coords =
      (isFreehandKind(k) || k === 'polyline') && d.pts.length > 10
        ? `<p class="ot-note">${TOOL_LABEL[k]} with ${d.pts.length} points.</p>`
        : d.pts
            .map(
              (p, i) => `<div class="dd-pt"><b>${names[i] ?? `Point ${i + 1}`}</b>
                ${k === 'vline' || k === 'daterange' || k === 'fibtime' || k === 'fibtrendtime' || k === 'cyclic' ? '' : `<label>Price <input type="number" step="${pxStep()}" data-pt="${i}" data-f="p" value="${fmtPx(p.p)}"></label>`}
                ${k === 'hline' || k === 'pricerange' ? '' : `<label>Time <input type="datetime-local" data-pt="${i}" data-f="t" value="${this.opts.toInput(p.t)}"></label>`}</div>`,
            )
            .join('')

    const all = !d.tfs
    const tfs = this.opts.timeframes
      .map((tf) => `<label class="cs-null"><input type="checkbox" data-tf="${tf}"${all || d.tfs!.includes(tf) ? ' checked' : ''}> ${tf}</label>`)
      .join('')

    const tabList: [string, string][] = [
      ['style', 'Style'],
      ...(hasTextTab ? [['text', 'Text'] as [string, string]] : []),
      ['coords', 'Coordinates'],
      ['vis', 'Visibility'],
    ]

    this.dlg.innerHTML = `
      <header class="cs-head"><b>${TOOL_LABEL[k]}</b><button type="button" data-dd="cancel" aria-label="Close">✕</button></header>
      <div class="dd-tabs" role="tablist">
        ${tabList.map(([id, lbl], idx) => `<button type="button" class="dd-tab" role="tab" data-dtab="${id}" aria-selected="${idx === 0}">${lbl}</button>`).join('')}
      </div>
      <div class="dd-body">
        <div class="dd-panel" data-dpanel="style">${styleRows}</div>
        ${hasTextTab ? `<div class="dd-panel" data-dpanel="text" hidden>${textPanel}</div>` : ''}
        <div class="dd-panel" data-dpanel="coords" hidden>${coords}</div>
        <div class="dd-panel" data-dpanel="vis" hidden>
          <div class="ind-vis-presets" style="margin-bottom:8px">
            <button type="button" data-dtvis="all">All</button>
            <button type="button" data-dtvis="intraday">Intraday (M1–H1)</button>
            <button type="button" data-dtvis="swing">Swing (H1–D1)</button>
          </div>
          <div class="dd-tfs">${tfs}</div>
          <label class="cs-null" style="margin-top:8px"><input type="checkbox" data-st="locked"${d.locked ? ' checked' : ''}> Lock in place (cannot be moved)</label>
        </div>
      </div>
      <footer class="cs-foot"><button type="button" data-dd="delete" class="danger">Delete</button><span></span>
        <button type="button" data-dd="cancel">Cancel</button><button type="button" class="primary" data-dd="ok">Ok</button></footer>`
  }

  private dlgRestore() {
    const b = this.dlgBefore
    if (!b) return
    this.layer.patch(b.id, (d) => Object.assign(d, structuredClone(b), { locked: b.locked, hidden: b.hidden, tfs: b.tfs }))
    this.dlgBefore = null
  }

  private onDlgClick(e: Event) {
    const tab = (e.target as HTMLElement).closest<HTMLElement>('[data-dtab]')
    if (tab) {
      const target = tab.dataset.dtab!
      for (const b of this.dlg.querySelectorAll<HTMLElement>('[data-dtab]')) b.setAttribute('aria-selected', String(b.dataset.dtab === target))
      for (const p of this.dlg.querySelectorAll<HTMLElement>('[data-dpanel]')) p.hidden = p.dataset.dpanel !== target
      return
    }
    const vis = (e.target as HTMLElement).closest<HTMLElement>('[data-dtvis]')
    if (vis) {
      const mode = vis.dataset.dtvis!
      const id = this.dlg.dataset.id!
      const boxes = [...this.dlg.querySelectorAll<HTMLInputElement>('[data-tf]')]
      const picked: string[] = []
      for (const c of boxes) {
        const tf = c.dataset.tf!
        c.checked =
          mode === 'all'
            ? true
            : mode === 'intraday'
              ? tf === 'M1' || tf === 'M5' || tf === 'M15' || tf === 'M30' || tf === 'H1'
              : tf === 'H1' || tf === 'H4' || tf === 'D1'
        if (c.checked) picked.push(tf)
      }
      this.layer.patch(id, (d) => (d.tfs = picked.length === this.opts.timeframes.length ? undefined : picked))
      return
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-dd]')
    if (!b) return
    const a = b.dataset.dd
    if (a === 'cancel') this.dlgRestore()
    if (a === 'delete') {
      this.layer.select(this.dlg.dataset.id!)
      this.layer.removeSelected()
    }
    this.dlgBefore = null
    this.dlg.close()
  }

  private onDlgInput(e: Event) {
    const el = e.target as HTMLInputElement
    const id = this.dlg.dataset.id!
    if (el.dataset.ext) {
      const v = el.value
      this.layer.select(id)
      this.layer.setStyle({ extendL: v === 'left' || v === 'both', extendR: v === 'right' || v === 'both' })
      return
    }
    if (el.dataset.pt) {
      const i = +el.dataset.pt
      if (el.dataset.f === 'p') {
        const v = parseFloat(el.value)
        if (Number.isFinite(v)) this.layer.patch(id, (d) => (d.pts[i] = { ...d.pts[i], p: v }))
      } else if (e.type === 'change') {
        const t = this.opts.fromInput(el.value)
        if (t !== null) this.layer.patch(id, (d) => (d.pts[i] = { ...d.pts[i], t }))
      }
      return
    }
    if (el.dataset.tf) {
      const on = [...this.dlg.querySelectorAll<HTMLInputElement>('[data-tf]')].filter((c) => c.checked).map((c) => c.dataset.tf!)
      this.layer.patch(id, (d) => (d.tfs = on.length === this.opts.timeframes.length ? undefined : on))
      return
    }
    const key = el.dataset.st
    if (!key) return
    if (key === 'locked') return this.layer.patch(id, (d) => (d.locked = el.checked || undefined))
    let v: string | number | boolean = el.value
    if (el.type === 'checkbox') v = el.checked
    else if (key === 'width' || key === 'fontSize' || key === 'fillAlpha' || key === 'frvpBins') v = Number(el.value)
    if (key === 'fillAlpha') {
      const out = el.nextElementSibling
      if (out) out.textContent = `${v}%`
    }
    this.layer.select(id)
    this.layer.setStyle({ [key]: v } as Partial<DrawStyle>)
  }

  // ---------- style bar ----------

  private renderBar(id: string | null) {
    const d = id ? this.layer.drawings.find((x) => x.id === id) : null
    if (!d) {
      this.bar.hidden = true
      return
    }
    const st = this.layer.styleOf(d)
    const dash = (v: Dash, label: string, pattern: string) =>
      `<button type="button" data-dash="${v}" aria-pressed="${st.dash === v}" title="${label}"><svg viewBox="0 0 24 8"><path d="M1 4h22" stroke-dasharray="${pattern}"/></svg></button>`
    const fillPicker = CAN.fill(d.kind)
      ? `<label class="sw fill" style="--f:${st.fill ?? st.color}" title="Background fill colour"><input type="color" data-fill="1" value="${st.fill ?? st.color}" aria-label="Background colour"></label>`
      : ''
    const midToggle = CAN.midLine(d.kind)
      ? `<button type="button" class="db-mid" data-act="mid" aria-pressed="${!!st.midLine}" title="Toggle middle line">Mid</button>`
      : ''
    const fontSelect =
      d.kind === 'text'
        ? `<select class="db-size" aria-label="Font size">${[10, 12, 14, 16, 20, 24, 32].map((s) => `<option value="${s}"${(st.fontSize ?? 14) === s ? ' selected' : ''}>${s}</option>`).join('')}</select>`
        : ''

    this.bar.innerHTML = `
      <span class="db-name">${TOOL_LABEL[d.kind]}</span>
      <span class="db-colors">${COLORS.map((c) => `<button type="button" class="sw" data-color="${c}" style="--c:${c}" aria-pressed="${st.color.toLowerCase() === c}" aria-label="Colour ${c}"></button>`).join('')}
        <label class="sw custom" title="Other colour"><input type="color" value="${st.color}" aria-label="Other colour"></label>${fillPicker}</span>
      <span class="db-sep"></span>
      ${d.kind === 'text' ? fontSelect : `<span class="db-widths">${[1, 2, 3, 4].map((w) => `<button type="button" data-width="${w}" aria-pressed="${st.width === w}" title="Width ${w}px"><i style="height:${w}px"></i></button>`).join('')}</span>
      <span class="db-sep"></span>
      <span class="db-dash">${dash('solid', 'Solid', '')}${dash('dash', 'Dashed', '5 3')}${dash('dot', 'Dotted', '1.5 2.5')}</span>${midToggle}`}
      ${d.kind === 'text' ? `<span class="db-sep"></span><input class="db-text" type="text" maxlength="120" value="${esc(st.text ?? '')}" aria-label="Text">` : ''}
      ${CAN.label(d.kind) ? `<span class="db-sep"></span><input class="db-text db-label" type="text" maxlength="80" placeholder="+ label" value="${esc(st.text ?? '')}" aria-label="Label">` : ''}
      <span class="db-sep"></span>
      <button type="button" data-act="lock" title="${d.locked ? 'Unlock' : 'Lock in place'}" aria-label="Lock" aria-pressed="${!!d.locked}">${svg(d.locked ? 'lock' : 'unlock')}</button>
      <button type="button" data-act="settings" title="Full settings (double-click drawing)" aria-label="Settings">${svg('gear')}</button>
      <button type="button" data-act="copy" title="Duplicate (Ctrl+D)" aria-label="Duplicate">${svg('copy')}</button>
      <button type="button" data-act="delete" title="Delete (Delete)" aria-label="Delete">${svg('delete')}</button>`
    this.bar.hidden = false
    this.bar.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button')
      if (!b) return
      if (b.dataset.color) this.apply({ color: b.dataset.color })
      else if (b.dataset.width) this.apply({ width: Number(b.dataset.width) })
      else if (b.dataset.dash) this.apply({ dash: b.dataset.dash as Dash })
      else if (b.dataset.act === 'mid') this.apply({ midLine: !st.midLine })
      else if (b.dataset.act === 'copy') this.layer.duplicate()
      else if (b.dataset.act === 'lock') this.layer.patch(d.id, (x) => (x.locked = !x.locked || undefined))
      else if (b.dataset.act === 'settings') this.openSettings(d.id)
      else if (b.dataset.act === 'delete') this.layer.removeSelected()
    }
    this.bar.querySelector<HTMLInputElement>('input[type=color]:not([data-fill])')!.oninput = (e) =>
      this.apply({ color: (e.target as HTMLInputElement).value }, false)
    const fillIn = this.bar.querySelector<HTMLInputElement>('input[data-fill]')
    if (fillIn) fillIn.oninput = () => this.apply({ fill: fillIn.value, showFill: true }, false)
    const sizeSel = this.bar.querySelector<HTMLSelectElement>('.db-size')
    if (sizeSel) sizeSel.onchange = () => this.apply({ fontSize: Number(sizeSel.value) })
    const text = this.bar.querySelector<HTMLInputElement>('.db-text')
    if (text) {
      text.oninput = () => this.layer.setStyle({ text: text.value })
    }
  }

  private apply(patch: Partial<DrawStyle>, rerender = true) {
    this.layer.setStyle(patch)
    if (rerender) this.renderBar(this.layer.selected)
  }
}

function isFreehandKind(k: DrawKind): boolean {
  return k === 'brush' || k === 'highlighter'
}
