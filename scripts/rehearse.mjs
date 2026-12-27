// Plays every story against the running demo, all at the same time. Resets each demo before and after.
// node --env-file=.env scripts/rehearse.mjs            all of them
// node --env-file=.env scripts/rehearse.mjs kairi      just one
import { existsSync } from 'node:fs'
import { join } from 'node:path'
const BASE = process.env.BASE || 'http://127.0.0.1:4500'
const need = (ok, what) => { if (!ok) throw new Error(what) }
const ids = m => [...(m?.buttons ?? []), ...(m?.list ?? [])].map(b => b.id)
const has = (m, start) => ids(m).find(i => i.startsWith(start))
function demo (B) {
  const t0 = Date.now(); let cookie = ''
  const x = { step: s => console.log(`${B.padEnd(9)} ${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s  ${s}`),
    async post (u, b) { const r = await fetch(BASE + u, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(b) }); if (r.status >= 400) throw new Error(`${u} answered ${r.status}`); return r },
    async last (a) { return (await (await fetch(`${BASE}/chat/${B}/${a}/history`)).json()).filter(m => m.from === 'clinic').at(-1) ?? { text: '' } },
    async send (a, b) { await x.post('/in/practice/' + B, { address: a, externalId: crypto.randomUUID(), ...b }); return x.last(a) },
    tap: (a, choice) => { need(choice, 'A button was missing'); return x.send(a, { choice }) }, say: (a, text) => x.send(a, { text }),
    async until (what, secs, fn) { const end = Date.now() + secs * 1000; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('Waited too long for: ' + what); await new Promise(r => setTimeout(r, 500)) } },
    sees: (a, what, secs, ok) => x.until(what, secs, async () => { const m = await x.last(a); return ok(m) && m }),
    get: async u => (await fetch(`${BASE}/staff/${B}/${u}`, { headers: { cookie } })).json(),
    act: async (d, id, value) => { const r = await (await x.post(`/staff/${B}/act`, { do: d, id, value })).json(); need(r.ok, `Staff button "${d}" did not work`); return r },
    row: async name => (await x.get('view')).main.flatMap(s => s.rows).find(r => r.main === name),
    async login () { cookie = (await x.post(`/staff/${B}/login`, { password: process.env.STAFF_PASSWORD })).headers.get('set-cookie').split(';')[0]; await x.reset() },
    reset: () => x.post(`/staff/${B}/reset`, {}), secs: () => Math.round((Date.now() - t0) / 1000) }
  return x
}
const P = 'web-rehearsal'
const stories = {
  async gulmohar (x) {
    await x.say(P, 'Hi'); await x.tap(P, 'lang:mr'); let m = await x.tap(P, 'ans:reason:checkup'); const d = ids(m).filter(i => i.startsWith('day:'))[1]
    m = await x.tap(P, d); await x.tap(P, has(m, 'slot:')); await x.say(P, 'Sara K.'); m = await x.tap(P, 'consent:both'); need(m.text.includes('Sara K.'), 'Booking was not confirmed'); x.step('Booked in Marathi')
    m = await x.sees(P, 'the reminder', 80, m => has(m, 'cancel:')); x.step('Reminder arrived'); await x.tap(P, has(m, 'cancel:'))
    const offer = await x.sees('next', 'the offer', 10, m => has(m, 'offer_yes:')); x.step('Cancelled, and Anita was offered the time'); m = await x.tap('next', has(offer, 'offer_yes:')); need(m.text.includes('Anita'), 'Refill was not confirmed')
    const row = (await x.get('day?d=' + d.slice(4))).slots.find(s => s.name === 'Anita D.'); need(row?.status === 'Refilled', 'Day page does not show Refilled')
    const v = await (await x.post('/staff/gulmohar/visit', { bookingId: row.id, aftercare: 'cleaning' })).json(); need(v.ok && v.sent, 'After-care message was not sent'); x.step('Visit done, after-care sent')
    await x.sees('next', 'the feedback question', 50, m => has(m, 'fb:')); await x.say('next', 'Not good'); need((await x.get('day?d=' + d.slice(4))).alerts.some(a => a.type === 'unhappy'), 'No alert for unhappy feedback'); x.step('Unhappy feedback reached the clinic')
  },
  async parijat (x) {
    await x.say(P, 'Hi'); await x.tap(P, 'lang:hi'); await x.tap(P, 'token'); await x.say(P, 'Sara K.'); let m = await x.tap(P, 'consent:both'); need(m.text.includes('7'), 'No token'); x.step('Token 7 taken in Hindi')
    await x.act('late', null, 20); await x.sees(P, 'the late message', 10, m => m.text.includes('20')); x.step('Doctor late, patient told')
    for (let i = 0; i < 4; i++) await x.act('next'); m = await x.sees(P, 'the turn', 10, m => !ids(m).length); x.step('Your turn arrived')
    await x.act('next'); await x.act('followup', (await x.row('Sara K.')).id, 5); await x.sees(P, 'the follow-up', 50, m => ids(m).includes('token')); x.step('Follow-up arrived')
  },
  async champa (x) {
    await x.say(P, 'Hi'); await x.tap(P, 'lang:en'); await x.tap(P, 'consent:both'); await x.say(P, 'Sara K.')
    const create = (await x.get('view')).main[0].actions.find(a => a.do === 'create').options.find(o => o[1] === 'Sara K., delivery'); await x.act('create', null, create[0]); const id = (await x.row('Sara K.')).id
    for (const [d, words] of [['ready', 'packed'], ['out', 'on its way'], ['done', 'complete']]) { await x.act(d, id); await x.sees(P, words, 10, m => m.text.includes(words)); x.step('Customer told: ' + words) }
    await x.sees(P, 'the monthly reminder', 50, m => m.text.includes('monthly')); x.step('Monthly visit reminder arrived')
  },
  async kairi (x) {
    await x.say(P, 'Hi'); await x.tap(P, 'lang:en'); await x.tap(P, 'consent:both'); const r = await (await x.post('/shop/kairi/order', { address: P, lang: 'en', name: 'Sara K.', mode: 'pickup', updates: true, items: { rice: 1, tea: 2 } })).json(); need(r.ok, 'Order was not taken'); await x.sees(P, 'the order message', 10, m => m.text.includes('₹910')); x.step('Ordered on the web page')
    const id = (await x.row('Sara K.')).id; await x.act('accept', id, 895); await x.sees(P, 'the total', 10, m => m.text.includes('₹895')); await x.act('ready', id); await x.act('done', id); x.step('Accepted, packed, collected')
    const m = await x.sees(P, 'the repeat question', 50, m => has(m, 'repeat:')); await x.tap(P, has(m, 'repeat:')); need((await x.row('Sara K.')).status === 'New', 'Repeat order is missing'); x.step('Same again, in one tap')
  },
  async tamarind (x) {
    await x.say(P, 'Hi'); await x.tap(P, 'lang:en'); let m = await x.tap(P, 'ans:guests:4'); m = await x.tap(P, ids(m).filter(i => i.startsWith('day:'))[1]); await x.tap(P, has(m, 'slot:')); await x.tap(P, 'ans:occasion:birthday'); await x.say(P, 'Sara K.'); m = await x.tap(P, 'consent:both'); need(m.text.includes('Sara K.'), 'Table was not booked'); x.step('Table booked')
    const r = await (await x.post('/shop/tamarind/order', { address: 'web-food', lang: 'en', name: 'Om P.', mode: 'delivery', updates: true, items: { biryani: 1 } })).json(); need(r.ok, 'Food order was not taken'); x.step('Food ordered direct')
    m = await x.sees(P, 'the reminder', 80, m => has(m, 'late:')); m = await x.tap(P, has(m, 'late:')); await x.tap(P, ids(m)[0]); const row = await x.row('Sara K.'); need(row.status === 'Late 15 min', 'Host list does not show late'); x.step('Reminder answered: 15 minutes late')
    await x.act('seat', row.id); await x.act('left', row.id); m = await x.sees(P, 'the rating question', 50, m => has(m, 'fb:')); await x.tap(P, ids(m).at(-2)); await x.say(P, 'Food was cold'); need((await x.get('view')).alerts.some(a => a.text.includes('Food was cold')), 'Manager was not told'); x.step('Low rating and reason reached the manager')
  }
}
const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(stories).filter(b => existsSync(join(import.meta.dirname, '../businesses', b)))
const done = await Promise.all(want.map(async b => { const x = demo(b); try { need(stories[b], 'There is no story for ' + b); await x.login(); await stories[b](x); const s = x.secs(); await x.reset(); return `PASS ${b} in ${s} seconds` } catch (e) { process.exitCode = 1; return `FAIL ${b}: ${e.message}` } }))
console.log('\n' + done.join('\n'))
