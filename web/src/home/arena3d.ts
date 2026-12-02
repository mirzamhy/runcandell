/**
 * The 3D mask of the landing page and the intro, with the same material and light as /art/mask.webp
 * (docs/ui/render/render.html).
 * The mask follows a DOM "slot" element so the HTML layout decides where it sits.
 */
import {
  ACESFilmicToneMapping,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  Path,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Shape,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { EYE_L, EYE_R, MASK_H, MASK_W, OUTLINE } from './mask'

/** resting pose, same angles as the render */
const REST = { x: 0.06, y: -0.32, z: 0.03 }
const ENV = 0.32
const GLOW = 0.16

export class Arena3D {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(35, 1, 0.1, 100)
  private mask = new Group()
  private maskMat = new MeshPhysicalMaterial({ color: 0xd01528, emissive: 0xff1a10, emissiveIntensity: GLOW, roughness: 0.24, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.12 })
  private target = { pos: new Vector3(), scale: 1 }
  private slot: HTMLElement | null = null
  private mouse = { x: 0, y: 0 }
  /** 0 = lost in the dark, 1 = fully lit; eased towards revealTarget */
  private reveal = 1
  private revealFrom = 1
  private revealStart = 0
  private revealMs = 0
  /** no tilt / bob / mouse follow */
  private still = false
  private eyes: MeshBasicMaterial[] = []
  private lights: { l: { intensity: number }; base: number }[] = []
  private smooth = false
  private raf = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75))
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.camera.position.set(0, 0, 9)
    const pmrem = new PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    this.build()
    addEventListener('resize', this.onResize)
    addEventListener('scroll', this.place, { passive: true })
    addEventListener('pointermove', this.onPointer)
    document.addEventListener('visibilitychange', this.onVisibility)
    this.onResize()
  }

  private build() {
    const cx = MASK_W / 2
    const cy = MASK_H / 2
    const v = ([x, y]: [number, number]) => new Vector2(x - cx, cy - y)
    const shape = new Shape(OUTLINE.map(v))
    for (const eye of [EYE_R, EYE_L]) shape.holes.push(new Path(eye.map(v)))
    const geo = new ExtrudeGeometry(shape, { depth: 16, bevelEnabled: true, bevelThickness: 7, bevelSize: 5, bevelSegments: 4, curveSegments: 6 })
    geo.translate(0, 0, -8)
    geo.scale(1 / cy, 1 / cy, 1 / cy) // 2 units tall
    // curve the face around a vertical axis and push the nose ridge forward
    const p = geo.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const y = p.getY(i)
      p.setZ(i, p.getZ(i) - x * x * 0.42 + Math.max(0, 0.18 - Math.abs(x) * 0.9) * (y < 0.5 ? 1 : 0.3))
    }
    geo.computeVertexNormals()
    this.mask.add(new Mesh(geo, this.maskMat))

    // flat white behind the eye holes
    for (const sx of [-1, 1]) {
      const back = new Mesh(new PlaneGeometry(0.46, 0.26), new MeshBasicMaterial({ color: 0xfff4f0, transparent: true, toneMapped: false }))
      back.position.set(sx * 0.25, -0.03, -0.02)
      back.rotation.y = sx * 0.35
      this.eyes.push(back.material)
      this.mask.add(back)
    }
    this.scene.add(this.mask)

    const light = (color: number, intensity: number, x: number, y: number, z: number) => {
      const l = new DirectionalLight(color, intensity)
      l.position.set(x, y, z)
      this.scene.add(l)
      this.lights.push({ l, base: intensity })
    }
    light(0xffffff, 1.5, 2.5, 4, 3)
    light(0x8a5cff, 9, -4, 2, -2)
    light(0x5f7bff, 7, 4, 1, -2)
    light(0x8a4dff, 1.1, -2, -3, 2)
    this.applyReveal()
  }

  /** Put the mask over this element (null hides it). Jumps there without easing. */
  follow(el: HTMLElement | null, glide = false) {
    this.slot = el
    this.mask.visible = !!el
    this.smooth = glide
    this.place()
    if (!glide) {
      this.mask.position.copy(this.target.pos)
      this.mask.scale.setScalar(this.target.scale)
    }
    if (this.reduced) this.frame(performance.now())
  }

  /** Hold the mask still (intro) or let it breathe and follow the mouse. */
  setStill(still: boolean) {
    this.still = still
  }

  /** Fade the scene to black now, or bring it up from black over `ms`. */
  setReveal(target: 0 | 1, ms = 0) {
    this.revealFrom = this.reveal
    this.revealStart = performance.now()
    this.revealMs = ms
    if (!ms) this.reveal = target
    this.revealTarget = target
    this.applyReveal()
    if (this.reduced) this.frame(performance.now())
  }
  private revealTarget = 1

  private applyReveal() {
    const r = this.reveal
    const body = Math.max(0, (r - 0.25) / 0.75) // eyes light up first, then the rest
    const eyes = Math.min(1, r * 2.5)
    for (const m of this.eyes) m.opacity = eyes
    for (const x of this.lights) x.l.intensity = x.base * body
    this.scene.environmentIntensity = ENV * body
    this.maskMat.emissiveIntensity = GLOW * body
  }

  private place = () => {
    const el = this.slot
    if (!el) return
    const r = el.getBoundingClientRect()
    const cam = this.camera
    cam.updateMatrixWorld()
    const dir = new Vector3(((r.left + r.width / 2) / innerWidth) * 2 - 1, -((r.top + r.height / 2) / innerHeight) * 2 + 1, 0.5)
      .unproject(cam)
      .sub(cam.position)
      .normalize()
    this.target.pos.copy(cam.position).addScaledVector(dir, -cam.position.z / dir.z)
    const worldPerPx = (2 * Math.tan(MathUtils.degToRad(cam.fov / 2)) * cam.position.z) / innerHeight
    // 0.86: the bevel and nose sit in front of z=0 and read bigger through the perspective
    this.target.scale = ((r.height * worldPerPx) / 2) * 0.86
    if (this.reduced) this.frame(performance.now())
  }

  private onResize = () => {
    this.renderer.setSize(innerWidth, innerHeight, false)
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
    this.follow(this.slot)
  }

  private onPointer = (e: PointerEvent) => {
    this.mouse.x = e.clientX / innerWidth - 0.5
    this.mouse.y = e.clientY / innerHeight - 0.5
  }

  private onVisibility = () => (document.hidden ? this.stop() : this.start())

  start() {
    if (this.raf || this.reduced) return this.frame(performance.now())
    const loop = (now: number) => {
      this.frame(now)
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }

  stop() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  private frame(now: number) {
    const t = now / 1000
    const m = this.mask
    if (this.revealMs && this.reveal !== this.revealTarget) {
      const k = Math.min(1, (now - this.revealStart) / this.revealMs)
      const e = k * k * (3 - 2 * k)
      this.reveal = this.revealFrom + (this.revealTarget - this.revealFrom) * e
      this.applyReveal()
    }
    const ease = this.reduced ? 1 : this.smooth ? 0.05 : 0.12
    m.position.lerp(this.target.pos, ease)
    const s = MathUtils.lerp(m.scale.x, this.target.scale, ease)
    m.scale.setScalar(s)
    // the intro needs it facing front, so its eyes meet the HTML eyes
    const front = this.still && !this.reduced
    const move = front || this.reduced ? 0 : 1
    // off centre the perspective shows its side: the atan2 turns it back, so the pose matches the render
    const turn = this.reduced ? 1 : 0.06
    m.rotation.x = MathUtils.lerp(m.rotation.x, front ? 0 : REST.x + Math.atan2(m.position.y, this.camera.position.z) + move * this.mouse.y * 0.3, turn)
    m.rotation.y = MathUtils.lerp(m.rotation.y, front ? 0 : REST.y - Math.atan2(m.position.x, this.camera.position.z) + move * (this.mouse.x * 0.5 + Math.sin(t * 0.5) * 0.05), turn)
    m.rotation.z = MathUtils.lerp(m.rotation.z, front ? 0 : REST.z, turn)
    this.renderer.render(this.scene, this.camera)
  }
}
