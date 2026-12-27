// Clinic: take a token, follow the queue, come back for a follow-up.
import { q } from '../db.js'
import { localDay } from '../time.js'
import { later, schedule } from '../schedule.js'
import { makeChat } from '../shell.js'
import { button, t } from '../words.js'
const today = (biz, now) => localDay(now, biz.settings.tz)
const dayOf = async (biz, now, c) => (await c.query('select * from queue_days where business_id=$1 and day=$2', [biz.id, today(biz, now)])).rows[0] ?? { closed: false, late: 0 }
const line = async (biz, now, c) => (await c.query(`select t.*, k.lang from tokens t left join contacts k on k.id=t.contact_id where t.business_id=$1 and t.day=$2 and t.status in ('waiting','called') order by (t.status='called') desc, t.number`, [biz.id, today(biz, now)])).rows
const take = async (biz, now, c, contactId, name) => (await c.query(`insert into tokens (business_id,day,number,contact_id,name) select $1,$2,coalesce(max(number),0)+1,$3,$4 from tokens where business_id=$1 and day=$2 returning *`, [biz.id, today(biz, now), contactId, name])).rows[0]
const setDay = (biz, now, c, k, v) => c.query(`insert into queue_days (business_id,day,${k}) values ($1,$2,$3) on conflict (business_id,day) do update set ${k}=excluded.${k}`, [biz.id, today(biz, now), v])
const say = (biz, lang, key, vars, buttons = []) => ({ text: t(biz, lang ?? 'en', key, vars), ...(buttons.length ? { buttons: buttons.map(b => button(biz, lang ?? 'en', b, b.split(':')[0])) } : {}) })
/** Tells people near the front, each step once. */
async function nudge ({ biz, now, c, tell }) {
  const l = await line(biz, now, c); const busy = l.some(x => x.status === 'called') ? 1 : 0; const w = l.filter(x => x.status === 'waiting')
  for (const [i, x] of w.slice(0, 4 - busy).entries()) {
    const ahead = i + busy; const level = ahead <= 1 ? 2 : 1; if (x.told >= level) continue
    await c.query('update tokens set told=$2 where id=$1', [x.id, level]); tell(x.contact_id, 'queue', say(biz, x.lang, level === 2 ? 'q.next' : 'q.soon', { n: x.number, ahead }, ['status', 'leave']))
  }
}
export const handle = makeChat(async (x, { text, choice, kind }) => {
  const { biz, contact, now, c, tt, b } = x; const mine = async () => (await line(biz, now, c)).find(l => l.contact_id === contact.id)
  const tell = (contactId, purpose, reply) => x.replies.push({ contactId, purpose, reply })
  async function status (note) {
    const l = await line(biz, now, c); const me = l.find(p => p.contact_id === contact.id); const d = await dayOf(biz, now, c)
    if (!me) return x.say({ text: [note, tt(d.closed ? 'q.closed' : 'q.menu')].filter(Boolean).join('\n'), buttons: d.closed ? [b('person')] : [b('token'), b('person')] })
    if (me.status === 'called') return x.say(tt('q.turn', { n: me.number }))
    const vars = { n: me.number, at: l.find(p => p.status === 'called')?.number ?? '-', ahead: l.indexOf(me), late: d.late }
    x.say({ text: [note, tt('q.status', vars), d.late ? tt('q.lateNote', vars) : ''].filter(Boolean).join('\n'), buttons: [b('status'), b('leave'), b('person')] })
  }
  if (kind === 'leave') { const me = await mine(); if (me?.status !== 'waiting') return status(); await c.query(`update tokens set status='left' where id=$1`, [me.id]); x.event('cancelled', `Token ${me.number} left the queue: ${me.name}`); x.step = 'done'; x.say({ text: tt('q.left', { n: me.number }), buttons: [b('token')] }); return nudge({ biz, now, c, tell }) }
  if (kind === 'notnow') { x.step = 'done'; return x.say(tt('okNotNow')) }
  if (kind === 'token') { if (await mine() || (await dayOf(biz, now, c)).closed) return status(); x.step = 'name'; x.d = {}; return x.say({ text: tt('q.name'), buttons: [b('person')] }) }
  if (kind === 'consent' && x.step === 'consent' && ['both', 'visit', 'no'].includes(choice.split(':')[1])) {
    await x.consent(choice.split(':')[1]); const name = x.d.name; x.step = 'done'; x.d = {}
    if (await mine() || (await dayOf(biz, now, c)).closed) return status()
    contact.name = name; const tk = await take(biz, now, c, contact.id, name); x.event('booked', `Token ${tk.number}: ${name}`); return status(tt('q.taken', { n: tk.number, name }))
  }
  if (x.step === 'name' && text && !choice) { const n = x.name(text); if (n) { x.d = { name: n }; x.step = 'consent'; return x.say(x.askConsent()) } return x.say({ text: `${tt('tap')}\n${tt('q.name')}`, buttons: [b('person')] }) }
  if (x.step === 'consent' && !x.fresh && kind !== 'status') return x.say(x.askConsent())
  if (x.step === 'name') return x.say({ text: tt('q.name'), buttons: [b('person')] })
  return status()
})
export const actions = {
  async next (a) { const l = await line(a.biz, a.now, a.c); const cur = l.find(x => x.status === 'called'); const nx = l.find(x => x.status === 'waiting'); if (!cur && !nx) return false
    if (cur) await a.c.query(`update tokens set status='done' where id=$1`, [cur.id])
    if (nx) { await a.c.query(`update tokens set status='called' where id=$1`, [nx.id]); a.tell(nx.contact_id, 'queue', say(a.biz, nx.lang, 'q.turn', { n: nx.number })) } await nudge(a) },
  async walkin (a) { const n = String(a.value ?? '').trim().slice(0, 60); if (!n) return false; await take(a.biz, a.now, a.c, null, n) },
  async skip (a) { const r = (await a.c.query(`update tokens t set status='skipped' where id=$1 and business_id=$2 and status in ('waiting','called') returning *, (select lang from contacts where id=t.contact_id) lang`, [a.id, a.biz.id])).rows[0]; if (!r) return false; a.tell(r.contact_id, 'queue', say(a.biz, r.lang, 'q.skipped', { n: r.number }, ['token', 'person'])); await nudge(a) },
  async late (a) { const m = Math.round(Number(a.value)); if (!(m > 0 && m <= 300)) return false; await setDay(a.biz, a.now, a.c, 'late', m); for (const x of await line(a.biz, a.now, a.c)) if (x.status === 'waiting') a.tell(x.contact_id, 'queue', say(a.biz, x.lang, 'q.late', { late: m, n: x.number }, ['status', 'leave'])) },
  async close (a) { await setDay(a.biz, a.now, a.c, 'closed', true); for (const x of await line(a.biz, a.now, a.c)) if (x.status === 'waiting') { await a.c.query(`update tokens set status='left' where id=$1`, [x.id]); a.tell(x.contact_id, 'queue', say(a.biz, x.lang, 'q.dayOff', { n: x.number }, ['person'])) } },
  async open (a) { await setDay(a.biz, a.now, a.c, 'closed', false); await setDay(a.biz, a.now, a.c, 'late', 0) },
  async followup (a) { const days = Number(a.value); if (![3, 5, 7, 30].includes(days)) return false
    const r = (await a.c.query(`update tokens set followup_days=$3 where id=$1 and business_id=$2 and status='done' and followup_days is null and contact_id is not null returning *`, [a.id, a.biz.id, days])).rows[0]; if (!r) return false
    await schedule({ biz: a.biz, kind: 'followup', runAt: later(a.biz, a.now, { demoSeconds: 30, days }), payload: { tokenId: r.id }, c: a.c }) }
}
export const jobs = { async followup ({ biz, payload, c }) { const r = (await c.query('select t.*, k.lang from tokens t join contacts k on k.id=t.contact_id where t.id=$1', [payload.tokenId])).rows[0]; return r ? [{ contactId: r.contact_id, purpose: 'followup', reply: say(biz, r.lang, 'q.followup', { name: r.name }, ['token', 'notnow', 'person']) }] : [] } }
export async function view (biz, now) {
  const { rows } = await q('select * from tokens where business_id=$1 and day=$2 order by number', [biz.id, today(biz, now)]); const d = await dayOf(biz, now, { query: q })
  const cur = rows.find(r => r.status === 'called'); const waiting = rows.filter(r => r.status === 'waiting'); const how = r => r.contact_id ? 'On chat' : 'Walk-in'
  return { main: [
    { title: 'With the doctor', big: cur ? `Token ${cur.number}, ${cur.name}` : 'Nobody yet', note: d.closed ? 'Closed for today. New tokens are off.' : d.late ? `Running about ${d.late} minutes late. Everyone waiting has been told.` : '', rows: [], empty: ' ', actions: [{ do: 'next', label: 'Next patient' }] },
    { title: `Waiting (${waiting.length})`, empty: 'Nobody is waiting.', actions: [{ do: 'walkin', label: 'Add walk-in', box: 'text', hint: 'Patient name', quiet: true }], rows: waiting.map(r => ({ id: r.id, lead: `Token ${r.number}`, main: r.name, sub: how(r), actions: [{ do: 'skip', label: 'Skip', quiet: true }] })) },
    { title: 'Seen today', empty: 'Nobody yet.', rows: rows.filter(r => r.status === 'done').reverse().map(r => ({ id: r.id, lead: `Token ${r.number}`, main: r.name, sub: how(r), status: r.followup_days ? `Follow-up in ${r.followup_days} days` : 'Seen', tone: r.followup_days ? 'good' : 'plain', actions: r.contact_id && !r.followup_days ? [{ do: 'followup', label: 'Set follow-up', quiet: true, hint: 'When to come back', options: [[3, '3 days'], [5, '5 days'], [7, '7 days'], [30, '30 days']] }] : [] })) }],
  side: [{ title: 'Doctor', rows: [], empty: 'Tells everyone who is waiting.', actions: d.closed ? [{ do: 'open', label: 'Open again' }] : [{ do: 'late', label: 'Running late', box: 'number', hint: 'Minutes', value: 20, quiet: true }, { do: 'close', label: 'Close for today', quiet: true }] }] }
}
export async function summary (biz, now) { const { rows: [r] } = await q(`select count(*) filter (where status='waiting')::int w, count(*) filter (where status='done')::int d from tokens where business_id=$1 and day=$2`, [biz.id, today(biz, now)]); return `${r.w} waiting, ${r.d} seen` }
export async function seed ({ biz, seed, contact, c, now }) {
  await c.query('delete from tokens where business_id=$1', [biz.id]); await c.query('delete from queue_days where business_id=$1', [biz.id])
  for (const s of seed.tokens) { const t = await take(biz, now, c, s.address ? await contact(s.address) : null, s.name); await c.query('update tokens set status=$2, told=2 where id=$1', [t.id, s.status]) }
}
