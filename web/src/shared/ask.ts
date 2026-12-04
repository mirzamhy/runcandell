/** In-page confirm, used instead of the browser's confirm() popup. Styles live in theme.css. */

export interface AskOptions {
  title?: string
  ok?: string
  cancel?: string
  /** red OK button for deleting things */
  danger?: boolean
}

let open: HTMLDialogElement | null = null

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** resolves true on OK, false on cancel, Esc or a click outside */
export function ask(message: string, o: AskOptions = {}): Promise<boolean> {
  open?.close()
  const d = document.createElement('dialog')
  d.className = 'ask'
  d.innerHTML = `
    <form method="dialog">
      ${o.title ? `<h3>${esc(o.title)}</h3>` : ''}
      <p>${esc(message)}</p>
      <div class="ask-acts">
        <button type="submit" value="no">${esc(o.cancel ?? 'Cancel')}</button>
        <button type="submit" value="yes" class="${o.danger ? 'danger' : 'primary'}" autofocus>${esc(o.ok ?? 'OK')}</button>
      </div>
    </form>`
  document.body.append(d)
  open = d
  return new Promise((resolve) => {
    let done = false
    // settle right away: the 'close' event is queued and can lag in a background tab
    const finish = (yes: boolean) => {
      if (done) return
      done = true
      if (open === d) open = null
      if (d.open) d.close()
      d.remove()
      resolve(yes)
    }
    d.addEventListener('click', (e) => {
      if (e.target === d) return finish(false)
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[value]')
      if (b) {
        e.preventDefault()
        finish(b.value === 'yes')
      }
    })
    d.addEventListener('cancel', (e) => {
      e.preventDefault()
      finish(false)
    })
    d.addEventListener('close', () => finish(d.returnValue === 'yes'))
    d.showModal()
  })
}

/**
 * In-page text prompt, used instead of the browser's prompt() (blocked in some in-app browsers).
 * Resolves the trimmed text, or null on cancel.
 */
export function askText(label: string, value = '', o: AskOptions & { max?: number } = {}): Promise<string | null> {
  open?.close()
  const d = document.createElement('dialog')
  d.className = 'ask'
  d.innerHTML = `
    <form method="dialog">
      ${o.title ? `<h3>${esc(o.title)}</h3>` : ''}
      <label class="ask-field"><span>${esc(label)}</span><input type="text" maxlength="${o.max ?? 80}" value="${esc(value)}" required /></label>
      <div class="ask-acts">
        <button type="submit" value="no" formnovalidate>${esc(o.cancel ?? 'Cancel')}</button>
        <button type="submit" value="yes" class="primary">${esc(o.ok ?? 'Save')}</button>
      </div>
    </form>`
  document.body.append(d)
  open = d
  const input = d.querySelector('input')!
  return new Promise((resolve) => {
    let done = false
    const finish = (v: string | null) => {
      if (done) return
      done = true
      if (open === d) open = null
      if (d.open) d.close()
      d.remove()
      resolve(v)
    }
    d.addEventListener('click', (e) => {
      if (e.target === d) return finish(null)
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[value]')
      if (!b) return
      e.preventDefault()
      if (b.value === 'no') return finish(null)
      const v = input.value.trim()
      if (v) finish(v)
      else input.focus()
    })
    d.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault()
      const v = input.value.trim()
      if (v) finish(v)
    })
    d.addEventListener('cancel', (e) => {
      e.preventDefault()
      finish(null)
    })
    d.showModal()
    input.select()
  })
}

/**
 * Date and time picker for the replay start, as in TradingView's "Select date".
 * Values are 'YYYY-MM-DD' and 'HH:MM'. Resolves the chosen pair, 'first' for the first
 * available date, or null on cancel.
 */
export function askDate(
  value: { date: string; time: string },
  o: AskOptions & { min?: string; max?: string; first?: string } = {},
): Promise<{ date: string; time: string } | 'first' | null> {
  open?.close()
  const d = document.createElement('dialog')
  d.className = 'ask ask-date'
  d.innerHTML = `
    <form method="dialog">
      <h3>${esc(o.title ?? 'Select date')}</h3>
      <div class="ask-dt">
        <label class="ask-field"><span>Date</span><input type="date" name="date" value="${esc(value.date)}" ${o.min ? `min="${esc(o.min)}"` : ''} ${o.max ? `max="${esc(o.max)}"` : ''} required /></label>
        <label class="ask-field"><span>Time</span><input type="time" name="time" step="60" value="${esc(value.time)}" required /></label>
      </div>
      <button type="button" class="ask-first" value="first">${esc(o.first ?? 'Select the first available day')}</button>
      <div class="ask-acts">
        <button type="submit" value="no" formnovalidate>${esc(o.cancel ?? 'Cancel')}</button>
        <button type="submit" value="yes" class="primary">${esc(o.ok ?? 'Select')}</button>
      </div>
    </form>`
  document.body.append(d)
  open = d
  const date = d.querySelector<HTMLInputElement>('[name=date]')!
  const time = d.querySelector<HTMLInputElement>('[name=time]')!
  return new Promise((resolve) => {
    let done = false
    const finish = (v: { date: string; time: string } | 'first' | null) => {
      if (done) return
      done = true
      if (open === d) open = null
      if (d.open) d.close()
      d.remove()
      resolve(v)
    }
    const pick = () => {
      if (!date.value) return date.focus()
      finish({ date: date.value, time: time.value || '00:00' })
    }
    d.addEventListener('click', (e) => {
      if (e.target === d) return finish(null)
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[value]')
      if (!b) return
      e.preventDefault()
      if (b.value === 'no') return finish(null)
      if (b.value === 'first') return finish('first')
      pick()
    })
    d.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault()
      pick()
    })
    d.addEventListener('cancel', (e) => {
      e.preventDefault()
      finish(null)
    })
    d.showModal()
    date.focus()
  })
}
