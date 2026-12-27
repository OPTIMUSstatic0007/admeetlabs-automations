import test, { after } from 'node:test'; import assert from 'node:assert/strict'
import { db } from './help.js'
const { buildApp } = await import('../src/app.js')
const app = await buildApp({}); after(async () => { await app.close(); await db.close() })
test('health', async () => { const r = await app.inject('/health'); assert.equal(r.statusCode, 200); assert.deepEqual(r.json(), { ok: true }) })
test('migrate twice is safe', async () => { await Promise.all([db.migrate(), db.migrate()]) })
test('the database itself refuses two active bookings in one slot', async () => {
  await db.q(`insert into businesses values ('b','{}','{}')`)
  const c = (await db.q(`insert into contacts (business_id,channel,address) values ('b','practice','a') returning id`)).rows[0].id
  const add = s => db.q(`insert into bookings (business_id,slot_at,contact_id,name,status) values ('b','2026-12-29T04:30Z',$1,'A',$2)`, [c, s])
  await add('cancelled'); await add('booked')
  await assert.rejects(add('offered'), { code: '23505' })
})
