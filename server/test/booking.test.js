import test, { after, before } from 'node:test'; import assert from 'node:assert/strict'
import { db, T, MON } from './help.js'
const B = await import('../src/booking.js'); const { loadBusiness, syncBusinesses } = await import('../src/business.js')
let biz; const ids = []
before(async () => { await syncBusinesses(); biz = await loadBusiness('gulmohar')
  for (let i = 0; i < 20; i++) ids.push((await db.q(`insert into contacts (business_id,channel,address) values ('gulmohar','practice',$1) returning id`, ['c' + i])).rows[0].id) })
after(() => db.close())
const mk = (slot, i = 0, now = MON) => B.book({ biz, slotAt: T(slot), contactId: ids[i], name: 'P' + i, details: {}, now })
test('20 people, one slot, one winner', async () => {
  const r = await Promise.all(ids.map((_, i) => mk('2026-12-29T10:00:00', i)))
  assert.equal(r.filter(x => x.ok).length, 1); assert.equal(r.filter(x => x.why === 'taken').length, 19)
})
test('stored in UTC', async () => {
  const { rows } = await db.q(`select to_char(slot_at at time zone 'UTC','HH24:MI') h from bookings`); assert.equal(rows[0].h, '04:30') })
test('closed, lunch and past slots are refused', async () => {
  assert.equal((await mk('2027-01-03T10:00:00')).why, 'closed') // Sunday
  assert.equal((await mk('2026-12-29T13:00:00')).why, 'closed')
  assert.equal((await mk('2026-12-29T10:10:00')).why, 'closed')
  assert.equal((await mk('2026-12-28T10:00:00', 0, T('2026-12-28T12:00:00'))).why, 'past') })
test('open days skip Sunday, a finished day and a full day', async () => {
  const sat = await B.openDays(biz, T('2027-01-02T21:00:00')); assert.equal(sat[0], '2027-01-04'); assert.ok(!sat.includes('2027-01-03')); assert.equal(sat.length, 6)
  for (const s of await B.openSlots(biz, '2026-12-30', MON)) await B.book({ biz, slotAt: s, contactId: ids[1], name: 'x', details: {}, now: MON })
  assert.deepEqual(await B.openSlots(biz, '2026-12-30', MON), []); assert.ok(!(await B.openDays(biz, MON)).includes('2026-12-30')) })
test('a normal day has 12 slots', async () => assert.equal((await B.openSlots(biz, '2026-12-31', MON)).length, 12))
test('only the owner can cancel, and only once', async () => {
  const b = (await mk('2027-01-01T10:00:00', 3)).booking
  assert.equal((await B.cancel(b.id, ids[4])).ok, false); assert.equal((await B.cancel(b.id, ids[3])).ok, true); assert.equal((await B.cancel(b.id, ids[3])).ok, false)
  assert.equal((await mk('2027-01-01T10:00:00', 4)).ok, true) })
