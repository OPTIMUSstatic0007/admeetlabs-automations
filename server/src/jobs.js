import { only, q, tx } from './db.js'
import { schedule } from './schedule.js'
import { partsOf } from './flows/index.js'
import { at, localDay } from './time.js'
import { loadBusiness } from './business.js'
import { dropOffer } from './booking.js'
import { outgoing, when } from './words.js'
import { alert, announce, deliver, handleMessage, queue } from './send.js'
const plus = (d, ms) => new Date(+d + ms)
export { schedule }

/** Sets the reminder for a booking. Skipped when the day-before moment has passed. */
export async function scheduleReminder ({ biz, booking, now, c }) {
  const s = biz.settings
  const runAt = s.demo ? plus(now, s.demoTiming.reminderAfterSeconds * 1000) : plus(booking.slot_at, -s.timing.reminderBeforeHours * 36e5)
  if (runAt > now) await schedule({ biz, kind: 'reminder', runAt, payload: { bookingId: booking.id, contactId: booking.contact_id }, c })
}

/** Offers a freed slot to the next person waiting. Returns the messages to send. */
export async function offerNext ({ biz, slotAt, refillOf, now, c }) {
  if (slotAt <= now) return []
  const cap = biz.settings.capacity; const used = cap ? (await c.query(`select coalesce(sum(coalesce((details->>'guests')::int,1)),0)::int n from bookings where business_id=$1 and slot_at=$2 and status in ('offered','booked','confirmed','done')`, [biz.id, slotAt])).rows[0].n : 0
  const w = (await c.query(`select w.*, k.lang from waitlist w join contacts k on k.id=w.contact_id
    where w.business_id=$1 and w.status='waiting' and (w.day is null or w.day=$2::date) and k.opted_out_at is null
      and not exists (select 1 from bookings b where b.contact_id=w.contact_id and b.business_id=$1 and b.slot_at=$3)
      and coalesce((w.details->>'guests')::int, 1) <= $4
    order by w.created_at, w.id limit 1 for update of w skip locked`, [biz.id, localDay(slotAt, biz.settings.tz), slotAt, cap ? cap - used : 1e6])).rows[0]
  if (!w) return []
  const b = (await c.query(`insert into bookings (business_id,slot_at,contact_id,name,details,status,refill_of) values ($1,$2,$3,$4,$5,'offered',$6)
    on conflict do nothing returning *`, [biz.id, slotAt, w.contact_id, w.name, w.details, refillOf])).rows[0]
  if (!b) return []
  await c.query(`update waitlist set status='offered' where id=$1`, [w.id])
  const s = biz.settings; const ms = s.demo ? s.demoTiming.offerSeconds * 1000 : s.timing.offerMinutes * 6e4
  await schedule({ biz, kind: 'offer_expiry', runAt: plus(now, ms), payload: { bookingId: b.id, contactId: b.contact_id }, c })
  return [{ contactId: b.contact_id, purpose: 'offer', bookingId: b.id, reply: outgoing.offer(biz, w.lang ?? 'en', b, Math.max(1, Math.round(ms / 6e4))) }]
}
/** Closes an offer that was declined or ran out, and moves to the next person. */
export async function passOffer ({ biz, booking, now, c }) {
  if (!(await dropOffer(booking.id, booking.contact_id, c)).ok) return null
  await c.query(`update waitlist set status='waiting' where contact_id=$1 and status='offered'`, [booking.contact_id])
  return offerNext({ biz, slotAt: booking.slot_at, refillOf: booking.refill_of, now, c })
}

async function work (job, now, c) {
  await only(c, job.business_id)
  if (!(await c.query(`select 1 from jobs where id=$1 and status='running' and attempts=$2 for update`, [job.id, job.attempts])).rows[0]) return [] // another run has it
  const biz = await loadBusiness(job.business_id, c)
  const part = partsOf(biz).map(p => p.jobs?.[job.kind]).find(Boolean)
  if (part) return queue(c, biz, await part({ biz, payload: job.payload, now, c }) ?? [], { now })
  const b = (await c.query('select b.*, k.lang from bookings b join contacts k on k.id=b.contact_id where b.id=$1 for update of b', [job.payload.bookingId])).rows[0]
  if (!b) return []
  const one = purpose => queue(c, biz, [{ contactId: b.contact_id, purpose, bookingId: b.id, reply: outgoing[purpose](biz, b.lang ?? 'en', b) }], { now })
  if (job.kind === 'reminder' && ['booked', 'confirmed'].includes(b.status) && b.slot_at > now) return one('reminder')
  if (job.kind === 'offer_expiry' && b.status === 'offered') return queue(c, biz, await passOffer({ biz, booking: b, now, c }) ?? [], { now })
  if (job.kind === 'feedback' && b.status === 'done' && !b.feedback) return one('feedback')
  if (job.kind === 'recall') {
    const has = (await c.query(`select 1 from bookings where contact_id=$1 and status in ('booked','confirmed') and slot_at>$2`, [b.contact_id, now])).rows[0]
    return has ? [] : one('recall')
  }
  return []
}

/** Runs everything that is due. Safe to call from two places at once. */
export async function runDue (now = new Date(), { biz = null, kind = null, limit = 20 } = {}) {
  const { rows } = await q(`update jobs set status='running', attempts=attempts+1, locked_until=$1::timestamptz + interval '60 seconds'
    where id in (select id from jobs where (status='pending' or (status='running' and locked_until<$1)) and run_at<=$1 and ($3::text is null or business_id=$3) and ($4::text is null or kind=$4) order by run_at, id limit $2 for update skip locked) returning *`, [now, limit, biz, kind])
  const touched = new Set()
  for (const job of rows.sort((a, b) => a.run_at - b.run_at || a.id - b.id)) {
    try {
      const ids = await tx(async c => { const r = await work(job, now, c); await c.query(`update jobs set status='done' where id=$1 and attempts=$2`, [job.id, job.attempts]); return r })
      touched.add(job.business_id)
      await deliver({ ids }, now).catch(e => console.error(`sending for job ${job.id}:`, e.message)) // the job itself is done; never run it twice
    } catch (e) {
      console.error(`job ${job.id} ${job.kind}:`, e.message)
      const dead = job.attempts >= 3
      await q(`update jobs set status=$2, run_at=$3 where id=$1 and status='running' and attempts=$4`, [job.id, dead ? 'failed' : 'pending', plus(now, 30000), job.attempts])
      if (dead) announce(job.business_id, [await alert({ id: job.business_id }, 'send_failed', `A ${job.kind} could not be sent. Please check the day page.`)])
    }
  }
  await sweep(now)
  for (const id of touched) announce(id)
  return rows.length
}
/** What is due now, as [{ business_id, kind }]. */
export const dueNow = async now => (await q(`select distinct business_id, kind from jobs where (status='pending' or (status='running' and locked_until<$1)) and run_at<=$1`, [now])).rows

/** Puts right whatever a crash left behind. */
export async function sweep (now) {
  // replies that were saved but never sent, for example after a crash
  const late = (await q(`select id from messages where direction='out' and status='pending' and created_at < $1::timestamptz - interval '15 seconds' and created_at > $1::timestamptz - interval '1 hour' order by id limit 50`, [now])).rows.map(r => r.id)
  if (late.length) await deliver({ ids: late }, now)
  // stuck halfway, or too old to send now: tell the clinic instead of staying silent
  const lost = (await q(`update messages m set status='failed', why='not_sent_in_time' from contacts k where k.id=m.contact_id and m.direction='out' and
    ((m.status='sending' and coalesce(m.sending_at, m.created_at) < $1::timestamptz - interval '2 minutes') or (m.status='pending' and m.created_at <= $1::timestamptz - interval '1 hour')) returning m.business_id, k.address`, [now])).rows
  for (const m of lost) announce(m.business_id, [await alert({ id: m.business_id }, 'send_failed', `A message to ${m.address} may not have arrived. Please check with them.`)])
  // incoming messages that were saved but never answered
  const unread = (await q(`update messages set attempts=attempts+1, status=case when attempts>=3 then 'failed' else status end where direction='in' and status='new' and created_at < $1::timestamptz - interval '15 seconds' returning id, status, business_id`, [now])).rows
  for (const m of unread) {
    if (m.status === 'failed') { announce(m.business_id, [await alert({ id: m.business_id }, 'person', 'A message could not be answered. Please open the chat.')]); continue }
    try { await handleMessage(m.id, now); await deliver({ messageId: m.id }, now) } catch (e) { console.error(`message ${m.id}:`, e.message) }
  }
}

export async function summary (biz, now, c = { query: q }) {
  const own = []; for (const p of partsOf(biz)) if (p.summary) own.push(await p.summary(biz, now))
  if (own.length) return `${biz.settings.name}, today\n${own.join('\n')}`
  const day = localDay(now, biz.settings.tz); const from = at(day, '00:00', biz.settings.tz)
  const { rows } = await c.query(`select * from bookings where business_id=$1 and slot_at>=$2 and slot_at<$3 and status in ('booked','confirmed','done') order by slot_at`, [biz.id, from, plus(from, 864e5)])
  const lines = rows.map(b => `${when(biz, 'en', b.slot_at).time}  ${b.name}${b.status === 'confirmed' ? ' (confirmed)' : ''}`)
  return `${biz.settings.name}, today: ${rows.length} booked\n${lines.join('\n')}`.trim()
}
