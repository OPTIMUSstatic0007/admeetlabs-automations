import test, { after, beforeEach } from 'node:test'; import assert from 'node:assert/strict'
import { db, T, MON, phone } from './help.js'
const { loadBusiness, syncBusinesses } = await import('../src/business.js'); const J = await import('../src/jobs.js'); const { resetDemo } = await import('../src/staff.js')
await syncBusinesses(); const biz = await loadBusiness('gulmohar'); const clock = { now: MON }; const later = s => { clock.now = new Date(+clock.now + s * 1000) }
beforeEach(async () => { clock.now = MON; await resetDemo('gulmohar', MON); await db.q(`delete from contacts`) }); after(() => db.close())
const status = async id => (await db.q('select status from bookings where id=$1', [id])).rows[0].status
const SLOT = '2026-12-29T10:00:00'
async function waiter (name) { const p = await phone(biz, name, clock); await p.say('hi'); await p.tap('lang:en'); await p.tap('ans:reason:checkup'); await p.tap('wl:any'); await p.say(name); await p.tap('consent:visit'); return p }
const fresh = async p => { const before = p.lastRow?.id ?? 0; await p.seen(); return p.lastRow.id > before }
test('reminder: once, right buttons, no treatment named', async () => {
  const p = await phone(biz, 'a', clock); const b = await p.book({ slot: SLOT }); later(61)
  await Promise.all([J.runDue(clock.now), J.runDue(clock.now)]); await J.runDue(clock.now)
  assert.equal((await db.q(`select * from messages where purpose='reminder' and contact_id=$1`, [p.contactId])).rows.length, 1); await p.seen()
  assert.deepEqual(p.ids(), ['confirm:' + b.id, 'change:' + b.id, 'cancel:' + b.id]); await p.tap('confirm:' + b.id); assert.equal(await status(b.id), 'confirmed')
  for (const l of ['en', 'hi', 'mr']) for (const o of ['checkup', 'cleaning', 'pain']) assert.ok(!biz.texts[l].reminder.includes(biz.texts[l]['opt.reason.' + o])) })
test('no reminder without consent, after cancel, after STOP, or for a visit already over', async () => {
  const p = await phone(biz, 'n1', clock); await p.book({ consent: 'no', slot: '2026-12-30T10:00:00' }); const c = await phone(biz, 'n2', clock); const b = await c.book({ slot: '2026-12-30T10:30:00' }); await c.tap('cancel:' + b.id)
  const s = await phone(biz, 'n3', clock); await s.book({ slot: '2026-12-30T11:00:00' }); await s.say('STOP'); const o = await phone(biz, 'n4', clock); await o.book({ slot: '2026-12-28T10:00:00' }); clock.now = T('2026-12-28T15:00:00'); await J.runDue(clock.now)
  assert.equal((await db.q(`select * from messages where purpose='reminder' and status='sent'`)).rows.length, 0) })
test('laptop asleep past the due time: still one reminder', async () => { const p = await phone(biz, 'z', clock); await p.book({ slot: SLOT }); later(6 * 3600); await J.runDue(clock.now); await J.runDue(clock.now); assert.equal((await db.q(`select * from messages where purpose='reminder' and status='sent'`)).rows.length, 1) })
test('a crashed job is picked up again', async () => { const p = await phone(biz, 'cr', clock); await p.book({ slot: SLOT }); later(61); await db.q(`update jobs set status='running', locked_until=$1`, [new Date(+clock.now + 60000)]); assert.equal(await J.runDue(clock.now), 0); later(61); assert.equal(await J.runDue(clock.now), 1) })
test('real timing: the day before, and none if booked later than that', async () => {
  const real = { ...biz, settings: { ...biz.settings, demo: false } }; const p = await phone(real, 'r', clock); await db.q(`update businesses set settings=settings||'{"demo":false}'`)
  await p.book({ slot: '2026-12-30T10:00:00' }); assert.equal(+(await db.q(`select run_at from jobs where kind='reminder'`)).rows[0].run_at, +T('2026-12-29T10:00:00'))
  const p2 = await phone(real, 'r2', clock); await p2.book({ slot: '2026-12-28T17:00:00' }); assert.equal((await db.q(`select * from jobs where kind='reminder'`)).rows.length, 1); await syncBusinesses() })
test('cancel, first person silent, second says yes', async () => {
  const p = await phone(biz, 'p', clock); const b = await p.book({ slot: SLOT }); const w1 = await waiter('Anita'); const w2 = await waiter('Vikram'); const other = await phone(biz, 'x', clock)
  await p.tap('cancel:' + b.id); assert.ok(await fresh(w1)); const offer1 = w1.lastRow.booking_id; assert.equal(await status(offer1), 'offered'); assert.equal(await fresh(w2), false)
  await other.say('hi'); await other.tap('lang:en'); await other.tap('ans:reason:checkup'); await other.tap('day:2026-12-29'); assert.ok(!other.ids().includes('slot:' + T(SLOT).toISOString()))
  later(61); await J.runDue(clock.now); assert.ok(await fresh(w2)); assert.equal(await status(offer1), 'expired')
  await w1.tap('offer_yes:' + offer1); assert.match(w1.last.text, /no longer open/)
  const offer2 = w2.lastRow.booking_id; await w2.tap('offer_yes:' + offer2); assert.deepEqual(w2.events.map(e => e.type), ['refilled'])
  const r = (await db.q('select * from bookings where id=$1', [offer2])).rows[0]; assert.equal(r.status, 'booked'); assert.equal(r.refill_of, b.id)
  later(120); await J.runDue(clock.now); assert.equal(await status(offer2), 'booked') })
test('everyone declines: the slot is free again', async () => { const p = await phone(biz, 'p', clock); const b = await p.book({ slot: SLOT }); const w = await waiter('Anita'); await p.tap('cancel:' + b.id); await fresh(w); await w.tap('offer_no:' + w.lastRow.booking_id)
  const { openSlots } = await import('../src/booking.js'); assert.ok((await openSlots(biz, '2026-12-29', clock.now)).some(s => +s === +T(SLOT))) })
test('old buttons change nothing', async () => { const p = await phone(biz, 'o', clock); const b = await p.book({ slot: SLOT }); await p.tap('cancel:' + b.id); for (const k of ['cancel', 'confirm', 'change']) { await p.tap(`${k}:${b.id}`); assert.match(p.last.text, /no longer open/) } assert.equal(await status(b.id), 'cancelled')
  const q = await phone(biz, 'thief', clock); const c = await p.book({ slot: SLOT }); await q.say('hi'); await q.tap('lang:en'); await q.tap('cancel:' + c.id); assert.equal(await status(c.id), 'booked') })
test('junk ids do no harm', async () => { const p = await phone(biz, 'j', clock); await p.say('hi'); await p.tap('lang:en'); for (const c of ['cancel:abc', 'cancel:99999999999999', 'slot:nope', 'day:nope', 'day:2020-01-01', 'more:-5', 'lang:xx', 'fb:1:meh', '::', 'ans:day:x']) { await p.tap(c); assert.ok(p.last.text) } })
test('change keeps the old booking until the new one is saved', async () => { const p = await phone(biz, 'c', clock); const b = await p.book({ slot: SLOT }); const w = await waiter('Anita'); await p.tap('change:' + b.id); await p.tap('day:2026-12-30'); assert.equal(await status(b.id), 'booked')
  await p.tap('slot:' + T('2026-12-30T11:00:00').toISOString()); assert.match(p.last.text, /Booked for Sara K/); assert.equal(await status(b.id), 'cancelled'); assert.ok(await fresh(w)); assert.equal(w.lastRow.purpose, 'offer') })
test('a paused chat starts fresh the next day', async () => { const p = await phone(biz, 'd', clock); await p.say('hi'); await p.tap('lang:en'); await p.tap('ans:reason:checkup'); later(86400); await p.say('hi'); assert.ok(p.ids().includes('book')) })
