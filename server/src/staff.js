import { only, q, tx } from './db.js'
import { at, localDay, showDay, showTime } from './time.js'
import { loadBusiness, loadSeed } from './business.js'
import { daySlots, openDays } from './booking.js'
import { schedule } from './jobs.js'
import { outgoing, t } from './words.js'
import { announce, queue } from './send.js'
import { send } from './act.js'
import { partsOf } from './flows/index.js'
const plus = (d, ms) => new Date(+d + ms)
/** Marks a visit done, sends the clinic's own after-care message, and sets the later messages. */
export async function finishVisit ({ biz, bookingId, aftercare = null, now }) {
  if (aftercare !== null && !biz.settings.aftercare.includes(aftercare)) return { ok: false }
  const ids = await tx(async c => {
    await only(c, biz.id)
    const b = (await c.query(`update bookings set status='done' where id=$1 and business_id=$2 and status in ('booked','confirmed') returning *, (select lang from contacts where id=contact_id) lang`, [bookingId, biz.id])).rows[0]
    if (!b) return null
    const s = biz.settings; const payload = { bookingId: b.id, contactId: b.contact_id }
    await schedule({ biz, kind: 'feedback', runAt: plus(now, s.demo ? s.demoTiming.feedbackAfterSeconds * 1000 : s.timing.feedbackAfterMinutes * 6e4), payload, c })
    if (!s.demo) await schedule({ biz, kind: 'recall', runAt: plus(now, s.timing.recallDays * 864e5), payload, c })
    return aftercare ? queue(c, biz, [{ contactId: b.contact_id, purpose: 'aftercare', bookingId: b.id, reply: outgoing.aftercare(biz, b.lang ?? 'en', b, aftercare) }], { now }) : []
  })
  if (!ids) return { ok: false }
  const [r] = await send(biz, 'visit', ids, now); announce(biz.id)
  return !r ? { ok: true } : r.sent ? { ok: true, sent: true } : { ok: true, sent: false, why: r.why }
}
/** Demo button: send the check-up message now instead of in six months. */
export async function recallNow ({ biz, bookingId, now }) {
  const b = (await q(`select b.*, k.lang from bookings b join contacts k on k.id=b.contact_id where b.id=$1 and b.business_id=$2 and b.status='done'`, [bookingId, biz.id])).rows[0]
  if (!b || !biz.settings.demo) return { ok: false }
  const ids = await queue({ query: q }, biz, [{ contactId: b.contact_id, purpose: 'recall', bookingId: b.id, reply: outgoing.recall(biz, b.lang ?? 'en', b) }], { now })
  const [r] = await send(biz, 'recall', ids, now); return { ok: r.sent, why: r.why }
}
/** Puts a demo business back to its starting state. Refuses anything that is not a demo. */
export async function resetDemo (id, now = new Date()) {
  const biz = await loadBusiness(id); if (biz?.settings.demo !== true) return { ok: false }
  const seed = loadSeed(id); const tz = biz.settings.tz
  await tx(async c => {
    await only(c, id)
    for (const table of ['jobs', 'alerts', 'contacts']) await c.query(`delete from ${table} where business_id=$1`, [id])
    const contact = async (address, lang) => { const k = (await c.query(`insert into contacts (business_id,channel,address,lang,step) values ($1,'practice',$2,$3,'done') on conflict (business_id,channel,address) do update set lang=excluded.lang returning id`, [id, address, lang ?? 'en'])).rows[0].id
      await c.query(`insert into consents (contact_id,business_id,kind,granted_at) values ($1,$2,'visit',$3) on conflict do nothing`, [k, id, now]); return k } // sample patients have agreed to messages
    const days = (await openDays(biz, now, c)).filter(d => d > localDay(now, tz)) // from tomorrow, so no sample visit is already over
    for (const b of seed.bookings ?? []) await c.query('insert into bookings (business_id,slot_at,contact_id,name,details,status) values ($1,$2,$3,$4,$5,$6)', [id, at(days[b.openDay], b.time, tz), await contact(b.address), b.name, b.details, b.status])
    for (const [i, w] of (seed.waitlist ?? []).entries()) await c.query('insert into waitlist (business_id,contact_id,name,created_at) values ($1,$2,$3,$4)', [id, await contact(w.address, w.lang), w.name, plus(now, i)])
    for (const p of partsOf(biz)) await p.seed?.({ biz, seed, contact, c, now })
  })
  announce(id); return { ok: true }
}
const WORDS = { offered: 'Offered', booked: 'Booked', confirmed: 'Confirmed', cancelled: 'Cancelled', done: 'Visit done' }
/** Everything the day page shows. With no day given: the first day that has bookings. */
export async function dayView (biz, day, days, now) {
  const tz = biz.settings.tz
  const booked = (await q(`select distinct slot_at from bookings where business_id=$1 and status in ('offered','booked','confirmed','done') and slot_at >= $2 order by slot_at`, [biz.id, at(localDay(now, tz), '00:00', tz)])).rows.map(r => localDay(r.slot_at, tz))
  const all = [...new Set([...booked, ...days])].sort().slice(0, 8); day ??= booked[0] ?? days[0] ?? localDay(now, tz)
  const from = at(day, '00:00', tz)
  const { rows } = await q(`select distinct on (slot_at) * from bookings where business_id=$1 and slot_at>=$2 and slot_at<$3 and status<>'expired' order by slot_at, (status in ('offered','booked','confirmed','done')) desc, id desc`, [biz.id, from, plus(from, 864e5)])
  const by = new Map(rows.map(b => [+b.slot_at, b]))
  const slots = daySlots(biz, day).map(s => { const b = by.get(+s); return { time: showTime(s, 'en', tz), id: b?.id ?? null, name: b?.name ?? '', about: b ? Object.entries(b.details).map(([k, v]) => t(biz, 'en', `opt.${k}.${v}`)).join(', ') : '', status: !b ? 'Free' : b.refill_of && b.status === 'booked' ? 'Refilled' : WORDS[b.status], feedback: b?.feedback ? t(biz, 'en', 'fb.' + b.feedback) : '' } })
  const alerts = (await q('select id, type, text, created_at from alerts where business_id=$1 order by id desc limit 12', [biz.id])).rows.map(a => ({ ...a, at: showTime(a.created_at, 'en', tz) }))
  const waiting = (await q(`select name, status from waitlist where business_id=$1 and status<>'done' order by created_at, id`, [biz.id])).rows
  return { day, title: showDay(day, 'en'), days: all.map(d => ({ day: d, title: showDay(d, 'en') })), slots, alerts, waiting }
}
