// A button pressed on a staff page: change, save the messages, send them.
import { only, tx } from './db.js'
import { partsOf } from './flows/index.js'
import { alert, announce, deliver, queue } from './send.js'
import { call, results } from './n8n.js'
export async function send (biz, action, ids, now) {
  if (ids.length) { await call(biz.id, 'staff', { action, ids }); await deliver({ ids }, now) }
  return results(ids)
}
export async function act (biz, { do: action, id = null, value = null }, now) {
  const run = partsOf(biz).map(p => p.actions?.[action]).find(Boolean); if (!run) return { ok: false }
  const r = await tx(async c => {
    await only(c, biz.id)
    const replies = []; const events = []
    const ok = await run({ biz, c, now, id: Number(id) || 0, value, tell: (contactId, purpose, reply) => contactId && replies.push({ contactId, purpose, reply: typeof reply === 'string' ? { text: reply } : reply }), event: (type, text) => events.push({ type, text }) })
    if (ok === false) return null
    const alerts = []; for (const e of events) alerts.push(await alert(biz, e.type, e.text, c))
    return { ids: await queue(c, biz, replies, { now }), alerts }
  })
  if (!r) return { ok: false }
  const sent = await send(biz, action, r.ids, now); announce(biz.id, r.alerts)
  const missed = sent.filter(s => !s.sent).length
  return { ok: true, say: !sent.length ? 'Saved.' : missed ? `Saved. ${missed} of ${sent.length} messages not sent${sent.some(s => s.why === 'no_consent') ? ': no consent' : ''}.` : sent.length === 1 ? 'Saved. Message sent.' : `Saved. ${sent.length} messages sent.` }
}
/** Everything the staff page shows, from the parts this business uses. */
export async function staffView (biz, now) {
  const main = []; const side = []
  for (const p of partsOf(biz)) if (p.view) { const v = await p.view(biz, now); main.push(...(v.main ?? [])); side.push(...(v.side ?? [])) }
  return { main, side }
}
