import pg from 'pg'
import { basename } from 'node:path'
const name = 't_' + basename(process.argv[1]).replace(/\W/g, '_')
const root = new pg.Client(process.env.TEST_PG + 'postgres'); await root.connect()
await root.query(`drop database if exists ${name}`); await root.query(`create database ${name}`); await root.end()
process.env.DATABASE_URL = process.env.TEST_PG + name
process.env.INTERNAL_KEY = 'k'; process.env.SESSION_SECRET = 'x'.repeat(32); process.env.STAFF_PASSWORD = 'let-me-in'
export const db = await import('../src/db.js')
await db.migrate()
export const T = s => new Date(s + '+05:30') // clinic time
export const MON = T('2026-12-28T09:00:00') // a Monday morning
/** A pretend phone. say() and tap() return the texts sent back; .last is the latest message. */
export async function phone (biz, address, clock) {
  const S = await import('../src/send.js'); let n = 0
  const p = { last: null, contactId: null,
    async in (input) { const r = await S.receive({ biz, channel: 'practice', address, input, externalId: `${address}-${++n}-${Math.random()}`, now: clock.now })
      p.contactId = r.contactId; const h = await S.handleMessage(r.messageId, clock.now); p.events = h.events; await S.deliver({ messageId: r.messageId }, clock.now); return p.seen(r.messageId) },
    say: text => p.in({ kind: 'text', text }), tap: choice => p.in({ kind: 'choice', choice }),
    async seen (after = 0) { const { rows } = await db.q(`select id, body, purpose, booking_id from messages where contact_id=$1 and direction='out' and status='sent' and id>$2 order by id`, [p.contactId, after]); if (rows.length) p.last = rows.at(-1).body; p.lastRow = rows.at(-1); return rows.map(r => r.body.text) },
    ids: () => [...(p.last.buttons ?? []), ...(p.last.list ?? [])].map(b => b.id),
    async book ({ lang = 'en', slot = null, name = 'Sara K.', consent = 'both' } = {}) {
      await p.say('hi'); if (p.ids().includes('lang:' + lang)) await p.tap('lang:' + lang); else await p.tap('book')
      await p.tap('ans:reason:checkup'); await p.tap(slot ? 'day:' + slot.slice(0, 10) : p.ids().find(i => i.startsWith('day:')))
      await p.tap(slot ? 'slot:' + T(slot).toISOString() : p.ids().find(i => i.startsWith('slot:'))); await p.say(name)
      if (p.ids().includes('consent:' + consent)) await p.tap('consent:' + consent)
      return (await db.q('select * from bookings where contact_id=$1 order by id desc limit 1', [p.contactId])).rows[0] } }
  return p
}
