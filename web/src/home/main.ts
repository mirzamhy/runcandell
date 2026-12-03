/** Home: landing with sign-up, then the dashboard (dash.ts). */
import { ApiError, api, type User } from '../api'
import { mountLogos } from '../shared/brand'
import { mountGoogleButton } from '../shared/google'
import { appBar } from '../shared/page'
import '../shared/theme.css'
import '../shared/app.css'
import './home.css'

// old share links pointed at "/?duel=CODE": duels have their own page now
const params = new URLSearchParams(location.search)
if (params.get('duel')) location.replace(`/duel.html?code=${encodeURIComponent(params.get('duel')!)}`)

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

mountLogos()

let landing = false
function showLanding() {
  document.body.dataset.view = 'login'
  if (!landing) void import('./landing').then((m) => m.startLanding())
  landing = true
  // links such as /#join come from other pages, while the landing was still hidden
  const target = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null
  if (target) target.scrollIntoView({ behavior: 'instant' as ScrollBehavior })
  else scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
}

// ---------- login ----------

type Pane = 'login' | 'register' | 'guest' | 'recover' | 'gnick' | 'code'
const form = (id: string) => $<HTMLFormElement>(id)
const panes: Record<Pane, HTMLElement> = {
  login: form('login-form'),
  register: form('register-form'),
  guest: form('guest-form'),
  recover: form('recover-form'),
  gnick: form('gnick-form'),
  code: $('code-box'),
}
const loginErr = $('login-err')
const gLogin = $('g-login')
const tabs = $('auth-tabs')
let googleOn = false
const HAS_ACCOUNT = 'rc.v1.hasAccount'
const field = (f: HTMLFormElement, name: string) => (f.elements.namedItem(name) as HTMLInputElement).value.trim()

function loginPane(p: Pane, focus = true) {
  for (const [k, el] of Object.entries(panes)) el.hidden = k !== p
  // tabs + Google only on the two main panes
  const main = p === 'login' || p === 'register'
  tabs.hidden = !main
  for (const t of tabs.querySelectorAll<HTMLButtonElement>('[data-to]')) t.setAttribute('aria-selected', String(t.dataset.to === p))
  gLogin.hidden = !googleOn || !main
  loginErr.hidden = true
  if (focus) panes[p].querySelector('input')?.focus()
}
for (const b of document.querySelectorAll<HTMLButtonElement>('#join [data-to]')) b.addEventListener('click', () => loginPane(b.dataset.to as Pane))
// also links the landing adds later ("Duel a friend" after the third round)
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-pane]')
  if (a) loginPane(a.dataset.pane as Pane, false)
})

// returning visitors see "Sign in" first, new ones "Create account"
const knownDevice = () => {
  try {
    return localStorage.getItem(HAS_ACCOUNT) === '1'
  } catch {
    return false
  }
}
const firstPane = (): Pane => (knownDevice() ? 'login' : 'register')
loginPane(firstPane(), false)

// show / hide password
for (const eye of document.querySelectorAll<HTMLButtonElement>('#join .eye')) {
  eye.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>'
  eye.addEventListener('click', () => {
    const input = eye.parentElement!.querySelector('input')!
    const show = input.type === 'password'
    input.type = show ? 'text' : 'password'
    eye.setAttribute('aria-pressed', String(show))
    eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password')
    input.focus()
  })
}

const showErr = (e: unknown) => {
  loginErr.textContent = e instanceof ApiError ? e.message : 'Something went wrong. Try again.'
  loginErr.hidden = false
}

async function submit(f: HTMLFormElement, run: () => Promise<void>) {
  const btn = f.querySelector<HTMLButtonElement>('button[type=submit]')!
  btn.disabled = true
  loginErr.hidden = true
  try {
    await run()
  } catch (e) {
    showErr(e)
  } finally {
    btn.disabled = false
  }
}
const on = (p: Pane, run: (f: HTMLFormElement) => Promise<void>) => {
  const f = panes[p] as HTMLFormElement
  f.addEventListener('submit', (e) => {
    e.preventDefault()
    void submit(f, () => run(f))
  })
}

on('login', async (f) => {
  const r = await api.login(field(f, 'login'), (f.elements.namedItem('password') as HTMLInputElement).value)
  void enter(r.user)
})
on('register', async (f) => {
  const r = await api.register({ nickname: field(f, 'nickname'), email: field(f, 'email'), password: (f.elements.namedItem('password') as HTMLInputElement).value })
  void enter(r.user)
})
on('recover', async (f) => void enter((await api.recover(field(f, 'code'))).user))

// guest: signed in at once, but first the recovery code (or link Google instead)
let pending: User | null = null
on('guest', async (f) => {
  const r = await api.guest(field(f, 'nickname'))
  pending = r.user
  $('code-value').textContent = r.recoveryCode
  loginPane('code')
  const box = $('g-link-box')
  box.hidden = false // laid out before Google measures the button
  void mountGoogleButton($('g-link'), (credential) => {
    void api.google(credential).then(() => {
      box.innerHTML = '<p class="ok">Google linked. The code above still works as a backup.</p>'
    }, showErr)
  }).then((ok) => (box.hidden = !ok))
})
$('code-copy').addEventListener('click', () => {
  void navigator.clipboard.writeText($('code-value').textContent ?? '').then(
    () => ($('code-copy').textContent = 'Copied'),
    () => ($('code-copy').textContent = 'Copy it by hand (select the text)'),
  )
})
$('code-done').addEventListener('click', () => {
  if (pending) void enter(pending)
})

// Google: known account -> straight in; new account -> pick a nickname first
let gCredential = ''
async function onGoogle(credential: string) {
  loginErr.hidden = true
  try {
    const r = await api.google(credential)
    if ('needNickname' in r) {
      gCredential = credential
      ;(panes.gnick.querySelector('input') as HTMLInputElement).value = r.suggestion
      loginPane('gnick')
    } else void enter(r.user)
  } catch (e) {
    showErr(e)
  }
}
on('gnick', async (f) => {
  const r = await api.google(gCredential, field(f, 'nickname'))
  if ('user' in r) void enter(r.user)
})
// the button needs a laid-out box to size itself: show the slot, hide it again if Google is off
gLogin.hidden = false
void mountGoogleButton($('g-btn'), (c) => void onGoogle(c)).then((ok) => {
  googleOn = ok
  gLogin.hidden = !ok || tabs.hidden
})

function resetLogin() {
  for (const el of Object.values(panes)) if (el instanceof HTMLFormElement) el.reset()
  loginPane(firstPane(), false)
}

// ---------- dashboard ----------

function signedOut() {
  resetLogin()
  history.replaceState(null, '', location.pathname)
  showLanding()
}

async function enter(user: User) {
  try {
    localStorage.setItem(HAS_ACCOUNT, '1')
  } catch {
    /* private mode */
  }
  // signed in from another page (e.g. a duel link): go back there
  const next = sessionStorage.getItem('rc.next')
  if (next && next.startsWith('/')) {
    sessionStorage.removeItem('rc.next')
    location.href = next
    return
  }
  const { renderDash } = await import('./dash')
  document.body.dataset.view = 'dash'
  scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  appBar($('appbar'), 'home', user, signedOut)
  renderDash($('dash'), user)
}

async function boot() {
  let user: User
  try {
    user = (await api.me()).user
  } catch {
    return showLanding() // 401, or the account server is down: the landing still lets you skip to the chart
  }
  await enter(user)
}
void boot()
