// Restaurant: running late, seated, no-show and the host list. Booking itself is the shared booking chat.
import { q } from '../db.js'
import { at, addDays, localDay, showDay, showTime } from '../time.js'
import { later, schedule } from '../schedule.js'
import { esc, page } from '../pages.js'
import { t } from '../words.js'
export const buttons = {
  async late ({ rest, now, mine, closed, say, tt, b }) { const k = await mine(rest[0]); if (!k || k.slot_at <= now || !['booked', 'confirmed'].includes(k.status)) return closed(); say({ text: tt('lateAsk'), buttons: [15, 30].map(m => b(`lateby:${k.id}:${m}`, 'late' + m)) }) },
  async lateby ({ rest, now, mine, closed, say, tt, c, event, biz }) { const k = await mine(rest[0]); const m = Number(rest[1]); if (!k || k.slot_at <= now || !['booked', 'confirmed'].includes(k.status) || ![15, 30].includes(m)) return closed()
    await c.query(`update bookings set late_min=$2, status='confirmed' where id=$1`, [k.id, m]); event('late', `${k.name} is running ${m} minutes late`); say(tt('lateOk', { mins: m, hold: showTime(new Date(+k.slot_at + (m + biz.settings.holdMinutes) * 6e4), 'en', biz.settings.tz) })) }
}
const own = async a => (await a.c.query('select * from bookings where id=$1 and business_id=$2 for update', [a.id, a.biz.id])).rows[0]
export const actions = {
  async seat (a) { const b = await own(a); if (!b || b.seated || !['booked', 'confirmed'].includes(b.status)) return false; await a.c.query(`update bookings set seated=true, status='confirmed' where id=$1`, [b.id]) },
  async noshow (a) { const b = await own(a); if (!b || b.seated || !['booked', 'confirmed'].includes(b.status)) return false; await a.c.query(`update bookings set status='noshow' where id=$1`, [b.id]) },
  async left (a) { const b = await own(a); if (!b?.seated || b.status !== 'confirmed') return false; await a.c.query(`update bookings set status='done' where id=$1`, [b.id]); await schedule({ biz: a.biz, kind: 'feedback', runAt: later(a.biz, a.now, { demoSeconds: 30, hours: 1 }), payload: { bookingId: b.id, contactId: b.contact_id }, c: a.c }) }
}
export async function view (biz, now) {
  const tz = biz.settings.tz; const d = localDay(now, tz); const { rows } = await q(`select * from bookings where business_id=$1 and slot_at>=$2 and slot_at<$3 and status<>'expired' order by slot_at, id`, [biz.id, at(d, '00:00', tz), at(addDays(d, 3), '00:00', tz)])
  const look = b => b.status === 'cancelled' ? ['Cancelled', 'bad'] : b.status === 'noshow' ? ['No-show', 'bad'] : b.status === 'offered' ? ['Offered', 'new'] : b.status === 'done' ? ['Left', 'plain'] : b.seated ? ['Seated', 'go'] : b.late_min ? [`Late ${b.late_min} min`, 'new'] : b.status === 'confirmed' ? ['Coming', 'good'] : ['Booked', 'plain']
  return { main: [...new Set([d, ...rows.map(b => localDay(b.slot_at, tz))])].map(day => { const list = rows.filter(b => localDay(b.slot_at, tz) === day); const live = list.filter(b => ['booked', 'confirmed'].includes(b.status))
    return { title: `${day === d ? 'Tonight' : showDay(day, 'en')}`, note: `${live.reduce((s, b) => s + (Number(b.details.guests) || 1), 0)} guests in ${live.length} bookings. Up to ${biz.settings.capacity} guests at each time.`, empty: 'No bookings yet.',
      rows: list.map(b => { const [status, tone] = look(b); return { id: b.id, lead: showTime(b.slot_at, 'en', tz), main: b.name, sub: [t(biz, 'en', 'opt.guests.' + b.details.guests), b.details.occasion && b.details.occasion !== 'none' ? t(biz, 'en', 'opt.occasion.' + b.details.occasion) : '', b.feedback ? `Rated ${b.feedback} of 5` : ''].filter(Boolean).join(', '), status, tone, actions: !['booked', 'confirmed'].includes(b.status) ? [] : b.seated ? [{ do: 'left', label: 'Guests left' }] : [{ do: 'seat', label: 'Seated' }, { do: 'noshow', label: 'No-show', quiet: true }] } }) } }) }
}
export async function summary (biz, now) { const tz = biz.settings.tz; const d = localDay(now, tz); const { rows } = await q(`select * from bookings where business_id=$1 and slot_at>=$2 and slot_at<$3 and status in ('booked','confirmed') order by slot_at`, [biz.id, at(d, '00:00', tz), at(addDays(d, 1), '00:00', tz)]); return [`${rows.length} tables booked`, ...rows.map(b => `${showTime(b.slot_at, 'en', tz)}  ${b.name}, ${t(biz, 'en', 'opt.guests.' + b.details.guests)}`)].join('\n') }
export function routes (app, { html, business }) {
  app.get('/savings/:biz', { preHandler: business }, async (req, r) => req.biz.settings.capacity ? html(r, page('Savings calculator', `<main class="login calc"><h1>What do app orders cost you?</h1><p>Put in your own numbers. Nothing is saved or sent.</p><form id="calc"><label for="sales">Your app sales in a month (₹)</label><input id="sales" type="number" min="0" inputmode="numeric"><label for="cut">Commission you pay (%)</label><input id="cut" type="number" min="0" max="100" step="0.1"><label for="move">Share of those orders you could take direct (%)</label><input id="move" type="number" min="0" max="100"></form><p class="big" id="answer" role="status">Fill in all three</p><p class="note">This counts commission only. Your own delivery and payment costs still apply.</p></main>`, { js: 'savings.js', biz: req.biz })) : r.code(404).send({ error: 'Not found' }))
}
