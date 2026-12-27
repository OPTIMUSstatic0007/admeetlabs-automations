import { migrate, q } from './db.js'
import { syncBusinesses } from './business.js'
import { buildApp } from './app.js'
import { dueNow, runDue, sweep } from './jobs.js'
import { call } from './n8n.js'
import { resetDemo } from './staff.js'
for (const k of ['DATABASE_URL', 'INTERNAL_KEY', 'SESSION_SECRET', 'STAFF_PASSWORD']) if (!process.env[k]) { console.error(`Missing ${k}. Run: node scripts/setup-env.mjs`); process.exit(1) }
await migrate(); await syncBusinesses()
for (const { id } of (await q(`select id from businesses b where settings->>'demo'='true' and not exists (select 1 from contacts where business_id=b.id)`)).rows) await resetDemo(id)
const app = await buildApp({}); const port = Number(process.env.PORT || 4500)
await app.listen({ host: process.env.HOST || '127.0.0.1', port }); console.log(`Demo ready: http://127.0.0.1:${port}`)
// Looks every 3 seconds for reminders, offers and follow-ups that are due, and hands each to the business's n8n canvas.
// runDue afterwards does nothing if n8n has done it, and does the work if n8n is away.
let busy = false
setInterval(async () => {
  if (busy) return; busy = true
  try { for (const d of await dueNow(new Date())) { await call(d.business_id, 'due', { kind: d.kind }, 8000); await runDue(new Date(), { biz: d.business_id, kind: d.kind }) } await sweep(new Date()) } catch (e) { console.error('jobs:', e.message) } finally { busy = false }
}, 3000)
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await app.close(); process.exit(0) })
