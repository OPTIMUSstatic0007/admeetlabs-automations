import { pool } from './db.js'
import { at, addDays, localDay, weekday } from './time.js'
const ACTIVE = `('offered','booked','confirmed','done')`
export function daySlots ({ settings: s }, day) {
  const out = []
  for (const [from, to] of s.hours[weekday(day)] ?? []) {
    for (let t = at(day, from, s.tz); t < at(day, to, s.tz); t = new Date(+t + s.slotMinutes * 6e4)) out.push(t)
  }
  return out
}
// With a "capacity" in the settings, a time is full when its guests reach it. Without one, one booking fills it.
async function freeByDay (biz, days, now, c, guests = 1) {
  const { rows } = await c.query(`select slot_at, sum(coalesce((details->>'guests')::int, 1))::int n from bookings where business_id=$1 and status in ${ACTIVE} and slot_at >= $2 group by slot_at`, [biz.id, now])
  const taken = new Map(rows.map(r => [+r.slot_at, r.n])); const cap = biz.settings.capacity
  return days.map(day => [day, daySlots(biz, day).filter(t => t > now && (cap ? (taken.get(+t) ?? 0) + guests <= cap : !taken.has(+t)))])
}
export async function openSlots (biz, day, now, c = pool, guests = 1) { return (await freeByDay(biz, [day], now, c, guests))[0][1] }
/** The next 6 days that still have a free slot, within two weeks. */
export async function openDays (biz, now, c = pool, guests = 1) {
  const today = localDay(now, biz.settings.tz)
  const all = await freeByDay(biz, Array.from({ length: 14 }, (_, i) => addDays(today, i)), now, c, guests)
  return all.filter(([, s]) => s.length).slice(0, 6).map(([d]) => d)
}
export async function book ({ biz, slotAt, contactId, name, details = {}, now, status = 'booked', refillOf = null, c = pool }) {
  if (slotAt <= now) return { ok: false, why: 'past' }
  if (!daySlots(biz, localDay(slotAt, biz.settings.tz)).some(t => +t === +slotAt)) return { ok: false, why: 'closed' }
  if (biz.settings.capacity && !(await openSlots(biz, localDay(slotAt, biz.settings.tz), now, c, Number(details.guests) || 1)).some(t => +t === +slotAt)) return { ok: false, why: 'taken' }
  const { rows } = await c.query(`insert into bookings (business_id,slot_at,contact_id,name,details,status,refill_of) values ($1,$2,$3,$4,$5,$6,$7)
    on conflict do nothing returning *`, [biz.id, slotAt, contactId, name, details, status, refillOf])
  return rows[0] ? { ok: true, booking: rows[0] } : { ok: false, why: 'taken' }
}
async function move (id, contactId, from, to, c) {
  const { rows } = await c.query('update bookings set status=$4 where id=$1 and contact_id=$2 and status = any($3) returning *', [id, contactId, from, to])
  return rows[0] ? { ok: true, booking: rows[0] } : { ok: false }
}
export const confirm = (id, contactId, c = pool) => move(id, contactId, ['booked', 'confirmed'], 'confirmed', c)
export const cancel = (id, contactId, c = pool) => move(id, contactId, ['booked', 'confirmed'], 'cancelled', c)
export const acceptOffer = (id, contactId, c = pool) => move(id, contactId, ['offered'], 'booked', c)
export const dropOffer = (id, contactId, c = pool) => move(id, contactId, ['offered'], 'expired', c)
export const joinWaitlist = ({ biz, contactId, name, details = {}, day = null, replacing = null, c = pool }) => c.query(`insert into waitlist (business_id,contact_id,name,details,day,replacing) values ($1,$2,$3,$4,$5,$6)
  on conflict (business_id, contact_id) where status <> 'done' do update set day=excluded.day, name=excluded.name, details=excluded.details, replacing=excluded.replacing`, [biz.id, contactId, name, details, day, replacing])
