import test, { after, before } from 'node:test'; import assert from 'node:assert/strict'
import { db, T, MON, phone } from './help.js'
const { loadBusiness, syncBusinesses } = await import('../src/business.js')
let biz; const clock = { now: MON }; before(async () => { await syncBusinesses(); biz = await loadBusiness('gulmohar') }); after(() => db.close())
const count = async (sql, p) => +(await db.q(`select count(*) n from ${sql}`, p)).rows[0].n
for (const lang of ['en', 'hi', 'mr']) test('full booking in ' + lang, async () => {
  const p = await phone(biz, 'full-' + lang, clock); const b = await p.book({ lang })
  assert.equal(b.status, 'booked'); assert.deepEqual(b.details, { reason: 'checkup' }); assert.deepEqual(p.events.map(e => e.type), ['booked'])
  assert.match(p.last.text, /Sara K\./); assert.match(p.last.text, /28|29/); assert.match(p.last.text, /\d+:\d\d/)
  assert.equal(await count('consents where contact_id=$1', [p.contactId]), 2) })
test('the first message says it is a demo', async () => { const p = await phone(biz, 'first', clock); const [t] = await p.say('hello'); assert.match(t, /demo/) })
test('pain offers the clinic straight away', async () => { const p = await phone(biz, 'pain', clock); await p.say('hi'); await p.tap('lang:en'); await p.tap('ans:reason:pain')
  assert.equal(p.ids()[0], 'person'); assert.ok(p.ids().some(i => i.startsWith('day:'))); assert.match(p.last.text, /talk to the clinic now/); assert.doesNotMatch(p.last.text, /medicine|tablet|rinse|take /i) })
test('no consent still books', async () => { const p = await phone(biz, 'nocon', clock); assert.equal((await p.book({ consent: 'no' })).status, 'booked'); assert.equal(await count('consents where contact_id=$1', [p.contactId]), 0); assert.equal(await count(`jobs where (payload->>'contactId')::int=$1`, [p.contactId]), 0) })
test('slot taken while deciding', async () => {
  const a = await phone(biz, 'race-a', clock); const b = await phone(biz, 'race-b', clock); const slot = 'slot:' + T('2026-12-30T10:00:00').toISOString()
  for (const p of [a, b]) { await p.say('hi'); await p.tap('lang:en'); await p.tap('ans:reason:checkup'); await p.tap('day:2026-12-30'); await p.tap(slot); await p.say('Asha R') }
  await a.tap('consent:no'); const t = await b.tap('consent:no'); assert.match(t.join(' '), /just gone/); assert.ok(b.ids().some(i => i.startsWith('slot:'))); assert.ok(!b.ids().includes(slot))
  await b.tap(b.ids().find(i => i.startsWith('slot:'))); assert.match(b.last.text, /Booked for Asha R/) })
test('a full day from an old list offers the waiting list', async () => {
  const B = await import('../src/booking.js'); const f = await phone(biz, 'filler', clock); await f.say('hi')
  const p = await phone(biz, 'late', clock); await p.say('hi'); await p.tap('lang:en'); await p.tap('ans:reason:checkup')
  for (const s of await B.openSlots(biz, '2027-01-01', MON)) await B.book({ biz, slotAt: s, contactId: f.contactId, name: 'x', now: MON })
  await p.tap('day:2027-01-01'); assert.match(p.last.text, /full/); await p.tap('wl:2027-01-01'); await p.say('Ravi T'); await p.tap('consent:no'); assert.match(p.last.text, /waiting list/)
  assert.equal(await count(`waitlist where contact_id=$1 and status='waiting'`, [p.contactId]), 1) })
test('more times shows the evening slots', async () => { const p = await phone(biz, 'more', clock); await p.say('hi'); await p.tap('lang:en'); await p.tap('ans:reason:checkup'); await p.tap('day:2027-01-02')
  assert.equal(p.ids().length, 10); assert.ok(p.ids().includes('person')); await p.tap(p.ids().find(i => i.startsWith('more:'))); assert.equal(p.ids().filter(i => i.startsWith('slot:')).length, 4) })
for (const input of [{ kind: 'text', text: 'asdf' }, { kind: 'audio' }, { kind: 'text', text: '👍' }]) test('wrong input: ' + (input.text ?? input.kind), async () => {
  const p = await phone(biz, 'bad-' + (input.text ? input.text.codePointAt(0) : 'a'), clock); await p.say('hi'); await p.tap('lang:en'); await p.in(input)
  assert.ok(p.ids().includes('person')); assert.ok(p.ids().includes('ans:reason:pain')); assert.equal(p.events.length, 0); await p.in(input); assert.deepEqual(p.events.map(e => e.type), ['person']) })
test('a typed answer that matches a button works', async () => { const p = await phone(biz, 'typed', clock); await p.say('hi'); await p.say('english'); await p.say('cleaning'); assert.ok(p.ids().some(i => i.startsWith('day:'))) })
test('an emoji is not a name', async () => { const p = await phone(biz, 'nm', clock); await p.say('hi'); await p.tap('lang:en'); await p.tap('ans:reason:other'); await p.tap(p.ids().find(i => i.startsWith('day:'))); await p.tap(p.ids().find(i => i.startsWith('slot:'))); await p.say('😀'); assert.match(p.last.text, /name/) })
for (const w of ['STOP', 'stop', 'बंद', 'थांबा']) test('stop word ' + w, async () => { const p = await phone(biz, 'stop' + w.length + w.codePointAt(0), clock); await p.say('hi'); await p.tap('lang:en'); await p.say(w)
  assert.equal(await count('contacts where id=$1 and opted_out_at is not null', [p.contactId]), 1); await p.say('hi'); assert.match(p.last.text, /START/); await p.say('START'); assert.equal(await count('contacts where id=$1 and opted_out_at is null', [p.contactId]), 1) })
test('help works at every step', async () => { const p = await phone(biz, 'help', clock); await p.say('hi'); await p.say('help'); assert.deepEqual(p.events.map(e => e.type), ['person']); await p.tap('resume'); assert.ok(p.ids().includes('lang:en')) })
test('texts: same keys, short titles, no em dash', async () => {
  const { en, hi, mr } = biz.texts; assert.deepEqual(Object.keys(hi).sort(), Object.keys(en).sort()); assert.deepEqual(Object.keys(mr).sort(), Object.keys(en).sort())
  for (const [l, t] of Object.entries(biz.texts)) for (const [k, v] of Object.entries(t)) { assert.ok(!v.includes('—'), `${l} ${k}`); for (const m of en[k].match(/\{\w+\}/g) ?? []) assert.ok(v.includes(m), `${l} ${k} ${m}`) } })
test('every message sent fits the WhatsApp limits', async () => {
  const { rows } = await db.q(`select body from messages where direction='out'`); assert.ok(rows.length > 50)
  for (const { body } of rows) { assert.ok((body.buttons ?? []).length <= 3); assert.ok((body.list ?? []).length <= 10); for (const b of body.buttons ?? []) assert.ok(b.title.length <= 20, b.title); for (const b of body.list ?? []) assert.ok(b.title.length <= 24, b.title); assert.doesNotMatch(body.text, /undefined|\{\w+\}/) } })
