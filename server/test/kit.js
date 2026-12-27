// Shared set-up for one business: phones, staff buttons and the clock.
import { db, MON, phone } from './help.js'
const { loadBusiness, syncBusinesses } = await import('../src/business.js'); const { act, staffView } = await import('../src/act.js'); const J = await import('../src/jobs.js'); const { resetDemo } = await import('../src/staff.js')
export { db, MON }
export async function kit (id) {
  await syncBusinesses(); const biz = await loadBusiness(id); const clock = { now: MON }
  return { biz, clock, rows: async (s, a) => (await db.q(s, a)).rows, reset: async () => { clock.now = MON; await resetDemo(id, MON) }, wait: s => { clock.now = new Date(+clock.now + s * 1000) }, due: () => J.runDue(clock.now), summary: () => J.summary(biz, clock.now),
    phone: a => phone(biz, a, clock), staff: (d, i, value) => act(biz, { do: d, id: i, value }, clock.now), view: () => staffView(biz, clock.now) }
}
/** All texts of a business stay inside WhatsApp's limits, in every language. */
export async function limits (assert, rows) { for (const { body: b } of await rows(`select body from messages where direction='out'`)) { assert.ok((b.buttons ?? []).length <= 3); assert.ok((b.list ?? []).length <= 10); for (const x of b.buttons ?? []) assert.ok(x.title.length <= 20, x.title); for (const x of b.list ?? []) assert.ok(x.title.length <= 24, x.title); assert.doesNotMatch(b.text, /undefined|\{\w+\}|null/) } }
