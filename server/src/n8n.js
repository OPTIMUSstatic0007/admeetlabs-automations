// n8n runs each business from one canvas. It has a few seconds to answer; if it does not, the server does the work itself.
import { q } from './db.js'
export const state = { n8n: 'unknown', skipUntil: 0 }
export const status = () => process.env.N8N_URL ? state.n8n : 'off'
/** Calls one entrance of the business canvas: message, due, staff or alert. */
export async function call (businessId, entrance, body, ms = 3000) {
  if (!process.env.N8N_URL || Date.now() < state.skipUntil) return false
  try {
    const r = await fetch(`${process.env.N8N_URL}/webhook/${businessId}-${entrance}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': process.env.INTERNAL_KEY }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
    if (!r.ok) throw new Error('n8n said ' + r.status)
    state.n8n = 'on'; return true
  } catch { state.n8n = 'away'; state.skipUntil = Date.now() + 10000; return false }
}
export const reset = () => { state.n8n = 'unknown'; state.skipUntil = 0 }
/** What happened to saved messages, whoever sent them. */
export const results = async ids => (await q('select status, why from messages where id = any($1) order by id', [ids])).rows.map(m => ({ sent: m.status === 'sent', why: m.why ?? undefined }))
