/**
 * Shared result cards. X (and most apps) cannot take an image from a post link, but they show the
 * og:image of a page the post links to. The browser uploads the card it drew; /s/:id is a small
 * public page with that card as its banner, which sends people on to the home page.
 */
import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Env } from './app.ts'
import { HttpError } from './http.ts'

const MAX_CARD = 1024 * 1024
/** cards one player may share per day */
const PER_DAY = 30
const ID = /^[A-Za-z0-9_-]{10}$/

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

function mimeOf(data: Uint8Array): string | null {
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png'
  return null
}

/** The public parts: the page and its image (no session needed, crawlers fetch them). */
export function mountSharePublic(app: Hono<Env>, db: DatabaseSync) {
  const card = (id: string) => {
    if (!ID.test(id)) throw new HttpError(404, 'Not found.')
    const row = db.prepare('SELECT id, title, mime, data FROM shares WHERE id = ?').get(id) as { id: string; title: string; mime: string; data: Uint8Array } | undefined
    if (!row) throw new HttpError(404, 'Not found.')
    return row
  }

  app.get('/api/shares/:file', (c) => {
    const m = /^(.+)\.(jpg|png)$/.exec(c.req.param('file'))
    const row = card(m ? m[1] : '')
    return c.body(new Uint8Array(row.data), 200, { 'Content-Type': row.mime, 'Cache-Control': 'public, max-age=31536000, immutable' })
  })

  app.get('/s/:id', (c) => {
    let row: ReturnType<typeof card>
    try {
      row = card(c.req.param('id'))
    } catch {
      return c.redirect('/', 302)
    }
    const proto = c.req.header('x-forwarded-proto') ?? new URL(c.req.url).protocol.replace(':', '')
    const origin = `${proto}://${c.req.header('host') ?? new URL(c.req.url).host}`
    const img = `${origin}/api/shares/${row.id}.${row.mime === 'image/png' ? 'png' : 'jpg'}`
    const title = esc(row.title)
    const desc = 'One chart, one decision, beat the opponent. Play and duel free at duelcandle.'
    c.header('Cache-Control', 'public, max-age=3600')
    return c.html(`<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} | duelcandle</title>
<meta name="description" content="${esc(desc)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="duelcandle" />
<meta property="og:url" content="${esc(`${origin}/s/${row.id}`)}" />
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:image" content="${esc(img)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${title}" />
<meta name="twitter:description" content="${esc(desc)}" />
<meta name="twitter:image" content="${esc(img)}" />
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0914;color:#e6e3f0;font:16px/1.5 system-ui,sans-serif;text-align:center}img{max-width:min(720px,92vw);border-radius:12px;display:block;margin:0 auto 20px}a{color:#b9a6ff}</style>
</head><body><main><img src="${esc(img)}" alt="${title}" /><p>${title}</p><p><a href="/">Play and duel at ${esc(new URL(origin).host)}</a></p></main>
<script>setTimeout(function(){location.replace('/')},1500)</script>
</body></html>`)
  })
}

/** Upload (signed in): body = the card image, ?title= the post text. Answers the page URL path. */
export function mountShareUpload(app: Hono<Env>, db: DatabaseSync, now: () => number) {
  app.post(
    '/api/shares',
    bodyLimit({ maxSize: MAX_CARD, onError: () => { throw new HttpError(413, 'The card is limited to 1 MB.') } }),
    async (c) => {
      const user = c.get('user')
      const title = (c.req.query('title') ?? '').trim().slice(0, 200) || 'A duelcandle result'
      const data = new Uint8Array(await c.req.arrayBuffer())
      const mime = mimeOf(data)
      if (!mime) throw new HttpError(400, 'The card must be a JPEG or PNG image.')
      const recent = db.prepare('SELECT COUNT(*) AS n FROM shares WHERE user_id = ? AND created_at > ?').get(user.id, now() - 86400) as { n: number }
      if (recent.n >= PER_DAY) throw new HttpError(429, 'Too many shared cards today. Save the image instead.')
      const id = randomBytes(8).toString('base64url').slice(0, 10)
      db.prepare('INSERT INTO shares (id, user_id, created_at, title, mime, data) VALUES (?, ?, ?, ?, ?, ?)').run(id, user.id, now(), title, mime, data)
      return c.json({ id, path: `/s/${id}` }, 201)
    },
  )
}
