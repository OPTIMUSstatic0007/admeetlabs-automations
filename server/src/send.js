import { only, q, tx } from './db.js'
import { bus } from './bus.js'
import { loadBusiness } from './business.js'
import { handle } from './steps.js'
import { call } from './n8n.js'
import { chatOf } from './flows/index.js'
import { practice } from './channels/practice.js'
export const channels = { practice }

/** Saves an incoming message. The same external id is saved once. */
export const receive = ({ biz, channel, address, input, externalId, now }) => tx(async db => { // together, so a reset cannot slip in between
  const q = (text, params) => db.query(text, params)
  const c = (await q(`insert into contacts (business_id,channel,address) values ($1,$2,$3) on conflict (business_id,channel,address) do update set address=excluded.address returning id`, [biz.id, channel, address])).rows[0]
  const ext = `${channel}:${address}:${externalId}`
  const m = (await q(`insert into messages (business_id,contact_id,direction,external_id,body,status,created_at) values ($1,$2,'in',$3,$4,'new',$5) on conflict (business_id,external_id) where external_id is not null do nothing returning id`, [biz.id, c.id, ext, input, now])).rows[0]
  if (m) return { messageId: m.id, contactId: c.id, repeat: false }
  return { messageId: (await q('select id from messages where business_id=$1 and external_id=$2', [biz.id, ext])).rows[0].id, contactId: c.id, repeat: true }
})

/** Saves replies to be sent. Nothing leaves until deliver(). */
export async function queue (c, biz, items, { replyTo = null, now }) {
  const ids = []
  for (const o of items) ids.push((await c.query(`insert into messages (business_id,contact_id,direction,reply_to,purpose,booking_id,body,status,created_at) values ($1,$2,'out',$3,$4,$5,$6,'pending',$7) returning id`, [biz.id, o.contactId, replyTo, o.purpose, o.bookingId ?? null, o.reply, now])).rows[0].id)
  return ids
}

/** Tells the clinic something. */
export async function alert (biz, type, text, c = { query: q }) {
  const a = (await c.query('insert into alerts (business_id,type,text) values ($1,$2,$3) returning *', [biz.id, type, text])).rows[0]
  return a
}
export function announce (businessId, alerts = []) {
  bus.emit('staff:' + businessId, { type: 'changed' })
  for (const a of alerts) call(businessId, 'alert', { type: a.type, text: a.text })
}

/** Works out the replies for one saved message. A second call does nothing. With fromN8n, the canvas passes the alert on itself. */
export async function handleMessage (messageId, now, { fromN8n = false } = {}) {
  const r = await tx(async c => {
    const owner = (await c.query('select business_id from messages where id=$1', [messageId])).rows[0]
    if (owner) await only(c, owner.business_id)
    const m = (await c.query('select * from messages where id=$1 and direction=$2 for update', [messageId, 'in'])).rows[0]
    if (!m || m.status !== 'new') return { events: [], contactId: m?.contact_id ?? null, repeat: true }
    const biz = await loadBusiness(m.business_id, c)
    const contact = (await c.query('select * from contacts where id=$1 for update', [m.contact_id])).rows[0]
    const { replies, events } = await (chatOf(biz) ?? handle)({ biz, contact, input: m.body, now, c })
    await queue(c, biz, replies, { replyTo: m.id, now })
    const alerts = []
    for (const e of events) alerts.push(await alert(biz, e.type, e.text, c))
    await c.query(`update messages set status='handled' where id=$1`, [m.id])
    return { events: events.map(({ text, ...e }) => e), contactId: contact.id, businessId: biz.id, alerts }
  })
  if (r.businessId) announce(r.businessId, fromN8n ? [] : r.alerts)
  const kinds = r.events.map(e => e.type)
  return { messageId, events: r.events, contactId: r.contactId, repeat: !!r.repeat, text: (r.alerts ?? []).map(a => a.text).join('\n'), outcome: kinds.includes('person') ? 'person' : kinds[0] ?? 'question' } // outcome picks the path on the n8n canvas
}

const NEEDS = { reminder: 'visit', aftercare: 'visit', feedback: 'visit', recall: 'recall', order: 'visit', due: 'visit', again: 'recall', queue: 'visit', followup: 'visit' }
/** The last check before anything leaves. */
async function blocked (m, now) {
  const { rows: [s] } = await q(`select c.opted_out_at, b.status, b.slot_at,
      exists (select 1 from consents k where k.contact_id=c.id and k.kind=$2 and k.revoked_at is null) agreed
    from contacts c left join bookings b on b.id=$3 where c.id=$1`, [m.contact_id, NEEDS[m.purpose] ?? '', m.booking_id])
  if (!s) return 'gone' // the demo was reset meanwhile
  if (s.opted_out_at && m.purpose !== 'system') return 'opted_out'
  if (NEEDS[m.purpose] && !s.agreed) return 'no_consent'
  if (m.purpose === 'reminder' && !(['booked', 'confirmed'].includes(s.status) && s.slot_at > now)) return 'booking_closed'
  if (m.purpose === 'offer' && s.status !== 'offered') return 'booking_closed'
  return null
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Sends saved replies, in order: those for one incoming message, or a list of ids. */
export async function deliver ({ messageId = null, ids = null, who = null }, now = new Date()) {
  const { rows } = await q(`select id from messages where direction='out' and status='pending' and (reply_to=$1 or id = any($2))
    and ($3::text is null or ($3='sender') = (contact_id = (select contact_id from messages x where x.id=$1))) order by id`, [messageId, ids, who])
  const out = []
  for (const { id } of rows) {
    const m = (await q(`update messages set status='sending', sending_at=$2 where id=$1 and status='pending' returning *`, [id, now])).rows[0]
    if (!m) continue // someone else is sending it
    const why = await blocked(m, now)
    if (why) { await q(`update messages set status='blocked', why=$2 where id=$1`, [id, why]); out.push({ id, sent: false, why }); continue }
    const contact = (await q('select * from contacts where id=$1', [m.contact_id])).rows[0]
    if (!contact) continue
    let error = null
    for (let i = 1; i <= 3; i++) {
      try { await channels[contact.channel].send(contact, m.body, m); error = null } catch (e) { error = e }
      await q('update messages set attempts=$2 where id=$1', [id, i])
      if (!error) break
      if (i < 3) await wait(150 * i)
    }
    await q('update messages set status=$2, why=$3 where id=$1', [id, error ? 'failed' : 'sent', error ? 'send_failed' : null])
    if (error) { const a = await alert({ id: m.business_id }, 'send_failed', 'A message could not be sent after 3 tries. Please contact the person yourself.'); announce(m.business_id, [a]) }
    out.push(error ? { id, sent: false, why: 'send_failed' } : { id, sent: true })
  }
  return out
}
