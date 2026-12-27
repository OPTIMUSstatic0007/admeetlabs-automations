import test, { after } from 'node:test'; import assert from 'node:assert/strict'
import { db, MON, phone } from './help.js'
const { loadBusiness, syncBusinesses } = await import('../src/business.js'); const J = await import('../src/jobs.js'); const { finishVisit, recallNow } = await import('../src/staff.js')
await syncBusinesses(); const biz = await loadBusiness('gulmohar'); const clock = { now: MON }; after(() => db.close())
const run = s => J.runDue(new Date(+MON + s * 1000)); const alerts = async t => (await db.q('select * from alerts where type=$1', [t])).rows
for (const mood of ['good', 'okay', 'bad']) test('feedback ' + mood, async () => {
  const before = (await alerts('unhappy')).length; const p = await phone(biz, mood, clock); const b = await p.book()
  assert.equal((await finishVisit({ biz, bookingId: b.id, aftercare: 'filling', now: MON })).ok, true); await p.seen(); assert.equal(p.last.text, biz.texts.en['care.filling'])
  assert.equal((await finishVisit({ biz, bookingId: b.id, aftercare: 'filling', now: MON })).ok, false)
  await run(31); await p.seen(); assert.deepEqual(p.ids(), ['good', 'okay', 'bad'].map(m => `fb:${b.id}:${m}`)); const t = (await p.tap(`fb:${b.id}:${mood}`)).join('\n')
  assert.ok(t.includes(biz.settings.reviewLink)); assert.doesNotMatch(t, /discount|offer/i); assert.equal((await alerts('unhappy')).length - before, mood === 'bad' ? 1 : 0)
  await p.tap(`fb:${b.id}:bad`); assert.match(p.last.text, /already/); assert.equal((await alerts('unhappy')).length - before, mood === 'bad' ? 1 : 0) })
test('no consent or STOP: no after-care, no feedback', async () => { const a = await phone(biz, 'nc', clock); const x = await a.book({ consent: 'no' }); const s = await phone(biz, 'st', clock); const y = await s.book(); await s.say('STOP')
  for (const b of [x, y]) await finishVisit({ biz, bookingId: b.id, aftercare: 'general', now: MON }); await run(40)
  assert.equal((await db.q(`select * from messages where purpose in ('aftercare','feedback') and status='sent' and contact_id = any($1)`, [[a.contactId, s.contactId]])).rows.length, 0) })
test('recall needs its own yes', async () => { const a = await phone(biz, 'rv', clock); const x = await a.book({ consent: 'visit' }); const r = await phone(biz, 'rb', clock); const y = await r.book()
  for (const b of [x, y]) { await finishVisit({ biz, bookingId: b.id, aftercare: null, now: MON }); await recallNow({ biz, bookingId: b.id, now: MON }) }
  await a.seen(); assert.equal(a.lastRow.purpose, 'reply'); await r.seen(); assert.equal(r.lastRow.purpose, 'recall'); assert.ok(r.ids().includes('book')) })
