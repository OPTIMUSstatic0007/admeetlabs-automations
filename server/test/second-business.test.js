import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import { join } from 'node:path'
import { db, MON, phone } from './help.js'
const { syncBusinesses, loadBusiness } = await import('../src/business.js'); after(() => db.close())
test('a restaurant with its own steps works, and stays separate from the clinic', async () => {
  await syncBusinesses(); process.env.BUSINESSES_DIR = join(import.meta.dirname, 'fixtures'); await syncBusinesses(); const clock = { now: MON }
  const p = await phone(await loadBusiness('tamarind-mini'), 'same-phone', clock); await p.say('hi'); assert.match(p.last.text, /Tamarind/); await p.tap('lang:en'); assert.match(p.last.text, /How many guests/)
  await p.tap('ans:guests:4'); await p.tap(p.ids().find(i => i.startsWith('day:'))); await p.tap(p.ids().find(i => i.startsWith('slot:'))); await p.say('Kabir S'); assert.match(p.last.text, /Table for Kabir S/)
  const { rows } = await db.q('select business_id, details from bookings'); assert.deepEqual(rows, [{ business_id: 'tamarind-mini', details: { guests: '4' } }])
  const g = await phone(await loadBusiness('gulmohar'), 'same-phone', clock); await g.say('hi'); assert.match(g.last.text, /Gulmohar/); assert.notEqual(g.contactId, p.contactId) })
