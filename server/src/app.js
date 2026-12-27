import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import form from '@fastify/formbody'
import files from '@fastify/static'
import { join } from 'node:path'
import { timingSafeEqual, createHash } from 'node:crypto'
import { q } from './db.js'
import { bus } from './bus.js'
import { call, reset, status } from './n8n.js'
import { act, staffView } from './act.js'
import { allParts } from './flows/index.js'
import { loadBusiness } from './business.js'
import { openDays } from './booking.js'
import { runDue, summary } from './jobs.js'
import { deliver, handleMessage, receive } from './send.js'
import { finishVisit, recallNow, resetDemo, dayView } from './staff.js'
import { chatPage, homePage, loginPage, sitePage, staffPage, partsPage } from './pages.js'
const same = (a, b) => timingSafeEqual(createHash('sha256').update(String(a)).digest(), createHash('sha256').update(String(b)).digest())
function limiter (max, ms) { // simple per-key limit, kept in memory
  const seen = new Map()
  const ok = key => { const t = Date.now(); if (seen.size > 5000) seen.clear(); const s = seen.get(key); if (!s || t - s.t > ms) { seen.set(key, { t, n: 1 }); return true } return ++s.n <= max }
  ok.forget = key => seen.delete(key); return ok
}
export async function buildApp ({ now = () => new Date() } = {}) {
  const app = Fastify({ bodyLimit: 256 * 1024 })
  await app.register(cookie, { secret: process.env.SESSION_SECRET }); await app.register(form)
  await app.register(files, { root: join(import.meta.dirname, '../public'), prefix: '/a/' })
  reset()
  app.setErrorHandler((e, req, r) => { const code = e.statusCode ?? 500; if (code >= 500) console.error(req.method, req.url.split('?')[0], e.message); r.code(code).send({ error: code >= 500 ? 'Something went wrong. Please try again.' : e.message }) })
  app.addHook('onSend', async (req, r) => { r.header('x-content-type-options', 'nosniff').header('x-frame-options', 'DENY').header('referrer-policy', 'no-referrer') })
  const html = (r, body) => r.header('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'").type('text/html; charset=utf-8').send(body)
  const business = async (req, r) => { req.biz = await loadBusiness(req.params.biz); if (!req.biz) return r.code(404).send({ error: 'Not found' }) }
  const signedIn = req => { const own = req.cookies['staff-' + req.params.biz]; const c = own && req.unsignCookie(own); return !!c && c.valid && c.value === req.params.biz }
  const staff = async (req, r) => { if (!signedIn(req)) return r.code(401).send({ error: 'Please sign in' }) }
  const internal = async (req, r) => { if (!process.env.INTERNAL_KEY || !same(req.headers['x-internal-key'] ?? '', process.env.INTERNAL_KEY)) return r.code(401).send({ error: 'Key needed' }) }
  const isAddress = a => /^[a-z0-9-]{1,40}$/.test(a ?? '')
  function stream (req, r, topics) { // server-sent events
    r.hijack(); const w = r.raw; w.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' }); w.write(': hello\n\n')
    const on = e => w.write(`data: ${JSON.stringify(e)}\n\n`); for (const t of topics) bus.on(t, on)
    const beat = setInterval(() => w.write(': beat\n\n'), 20000)
    req.raw.on('close', () => { clearInterval(beat); for (const t of topics) bus.off(t, on) })
  }
  app.addHook('preClose', async () => app.server.closeAllConnections())

  app.get('/health', async () => ({ ok: true }))
  app.get('/', async (req, r) => html(r, homePage((await q('select id, settings, texts from businesses order by id')).rows)))
  app.get('/s/:biz', { preHandler: business }, async (req, r) => req.biz.settings.catalog ? r.redirect(`/shop/${req.biz.id}?lang=${encodeURIComponent(req.query.lang ?? 'en')}`) : html(r, sitePage(req.biz, req.query.lang)))
  app.get('/chat/:biz', { preHandler: business }, async (req, r) => html(r, chatPage(req.biz)))

  /* messages in */
  const talk = limiter(40, 60000)
  async function runFlow (biz, messageId) { // n8n first; the server itself if n8n is slow or away
    await call(biz.id, 'message', { messageId }, 2000)
    await handleMessage(messageId, now()); await deliver({ messageId }, now()) // both do nothing if n8n has done it
  }
  app.post('/in/practice/:biz', { preHandler: business }, async (req, r) => {
    const { address, externalId, text, choice, kind } = req.body ?? {}
    if (!isAddress(address) || !/^[\w-]{1,80}$/.test(externalId ?? '') || (text ?? choice ?? kind) === undefined) return r.code(400).send({ error: 'Message not understood' })
    if (!talk(`${req.params.biz}:${address}`)) return r.code(429).send({ error: 'Too many messages. Please wait a minute.' })
    const input = choice !== undefined ? { kind: 'choice', choice: String(choice).slice(0, 100), text: String(text ?? '').slice(0, 60) } : text !== undefined ? { kind: 'text', text: String(text).slice(0, 500) } : { kind: String(kind).slice(0, 20) }
    const m = await receive({ biz: req.biz, channel: 'practice', address, input, externalId, now: now() })
    await runFlow(req.biz, m.messageId); return { ok: true }
  })
  app.get('/chat/:biz/:address/history', { preHandler: business }, async (req, r) => {
    if (!isAddress(req.params.address)) return r.code(400).send({ error: 'Unknown chat' })
    const { rows } = await q(`select m.id, m.direction, m.body from messages m join contacts c on c.id=m.contact_id where c.business_id=$1 and c.channel='practice' and c.address=$2 and (m.direction='in' or m.status='sent') order by m.id desc limit 60`, [req.biz.id, req.params.address])
    return rows.reverse().map(m => m.direction === 'in' ? { id: m.id, from: 'patient', text: m.body.text || m.body.choice || '' } : { id: m.id, from: 'clinic', ...m.body })
  })
  app.get('/events/chat/:biz', { preHandler: business }, async (req, r) => {
    const who = String(req.query.who ?? '').split(','); if (who.length > 2 || !who.every(isAddress)) return r.code(400).send({ error: 'Unknown chat' })
    stream(req, r, [...new Set(who)].map(a => `chat:${req.biz.id}:${a}`).concat('chat-reset:' + req.biz.id))
  })

  /* for n8n only */
  app.post('/internal/handle', { preHandler: internal }, async req => handleMessage(req.body.messageId, now(), { fromN8n: true }))
  app.post('/internal/deliver', { preHandler: internal }, async req => ({ messageId: req.body.messageId ?? null, text: String(req.body.text ?? ''), sent: await deliver({ messageId: Number(req.body.messageId) || null, ids: Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null, who: ['sender', 'others'].includes(req.body.who) ? req.body.who : null }, now()) }))
  app.post('/internal/jobs/run', { preHandler: internal }, async req => ({ ran: await runDue(now(), { biz: req.body?.biz ?? null, kind: req.body?.kind ?? null }) }))
  app.get('/internal/summary/:biz', { preHandler: [internal, business] }, async req => ({ text: await summary(req.biz, now()) }))

  /* clinic pages */
  const tries = limiter(5, 60000)
  app.get('/staff/:biz', { preHandler: business }, async (req, r) => html(r, signedIn(req) ? (req.biz.settings.parts?.length ? partsPage(req.biz) : staffPage(req.biz)) : loginPage(req.biz)))
  app.post('/staff/:biz/login', { preHandler: business }, async (req, r) => {
    if (!tries(req.ip)) return html(r.code(429), loginPage(req.biz, 'Too many tries. Please wait a minute.'))
    if (!process.env.STAFF_PASSWORD || !same(req.body?.password ?? '', process.env.STAFF_PASSWORD)) return html(r.code(401), loginPage(req.biz, 'That password is not right.'))
    tries.forget(req.ip); return r.setCookie('staff-' + req.biz.id, req.biz.id, { path: '/', httpOnly: true, sameSite: 'strict', signed: true, maxAge: 43200 }).redirect('/staff/' + req.biz.id, 303)
  })
  const guarded = { preHandler: [business, staff] }
  app.get('/staff/:biz/day', guarded, async req => {
    const days = await openDays(req.biz, now()); const d = /^\d{4}-\d\d-\d\d$/.test(req.query.d ?? '') && !isNaN(Date.parse(req.query.d)) ? req.query.d : null
    return { ...await dayView(req.biz, d, days, now()), n8n: status() }
  })
  app.get('/events/staff/:biz', guarded, async (req, r) => stream(req, r, ['staff:' + req.biz.id]))
  app.get('/staff/:biz/view', guarded, async req => ({ ...await staffView(req.biz, now()), alerts: (await dayView(req.biz, null, [], now())).alerts, n8n: status() }))
  app.post('/staff/:biz/act', guarded, async req => act(req.biz, req.body ?? {}, now()))
  for (const p of allParts()) p.routes?.(app, { html, business, now, isAddress, talk, runFlow })
  app.post('/staff/:biz/visit', guarded, async req => finishVisit({ biz: req.biz, bookingId: Number(req.body?.bookingId) || 0, aftercare: req.body?.aftercare || null, now: now() }))
  app.post('/staff/:biz/recall', guarded, async req => recallNow({ biz: req.biz, bookingId: Number(req.body?.bookingId) || 0, now: now() }))
  app.post('/staff/:biz/reset', guarded, async req => { const r = await resetDemo(req.biz.id, now()); if (r.ok) bus.emit('chat-reset:' + req.biz.id, { reset: true }); return r })
  return app
}
