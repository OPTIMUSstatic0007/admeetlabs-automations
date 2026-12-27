// What every chat has: language, STOP, START, and a person on request. The part itself only writes `main`.
import { HELP, LANGS, START, STOP, STOP_WORDS, isName, typed } from './understand.js'
import { button, t } from './words.js'
export const makeChat = main => async function handle ({ biz, contact, input, now, c }) {
  const replies = []; const events = []; let done = false
  const x = { biz, contact, now, c, lang: contact.lang ?? 'en', step: contact.step, d: contact.step_data ?? {}, replies, events,
    tt: (k, v) => t(biz, x.lang, k, v), b: (id, k) => button(biz, x.lang, id, k ?? id),
    say: (reply, purpose = 'reply') => replies.push({ contactId: contact.id, purpose, reply: typeof reply === 'string' ? { text: reply } : reply }),
    event: (type, text) => events.push({ type, contactId: contact.id, text }),
    agreed: async kind => !!(await c.query('select 1 from consents where contact_id=$1 and kind=$2 and revoked_at is null', [contact.id, kind])).rows[0],
    askConsent: () => ({ text: x.tt('ask.consent'), buttons: ['both', 'visit', 'no'].map(k => x.b('consent:' + k, 'consent.' + k)) }),
    async consent (k) { if (k === 'no') await c.query('update consents set revoked_at=$2 where contact_id=$1', [contact.id, now])
      for (const kind of { both: ['visit', 'recall'], visit: ['visit'] }[k] ?? []) await grant(c, biz.id, contact.id, kind, now) },
    name: s => { const n = s.replace(/\s+/g, ' ').trim(); return isName(n) ? n : null } }
  const text = input.kind === 'text' ? String(input.text ?? '').trim().slice(0, 500) : ''; let choice = input.kind === 'choice' ? String(input.choice ?? '') : ''
  const hello = () => ({ text: t(biz, 'en', 'hello'), buttons: LANGS.map(([id, title]) => ({ id: 'lang:' + id, title })) })
  const person = () => { x.event('person', `${contact.name ?? 'Someone'} wants to talk to a person (${contact.channel} ${contact.address})`); x.say({ text: x.tt('personDone'), buttons: contact.lang ? [x.b('resume')] : LANGS.map(([id, title]) => ({ id: 'lang:' + id, title })) }) }
  if (text) choice = (await typed(c, contact.id, text)).choice
  const [kind, ...rest] = choice.split(':')
  if (!choice && (STOP.test(text) || STOP_WORDS.test(text))) { await c.query('update contacts set opted_out_at=$2 where id=$1', [contact.id, now]); x.step = null; x.d = {}; x.say(x.tt('stopped'), 'system'); done = true } else if (contact.opted_out_at) {
    if (choice === 'person' || HELP.test(text)) { person(); replies.at(-1).purpose = 'system' } else if (START.test(text)) { await c.query('update contacts set opted_out_at=null where id=$1', [contact.id]); x.say({ text: x.tt('started'), buttons: [x.b('resume')] }) } else x.say(x.tt('startHint'), 'system')
    done = true
  } else if (choice === 'person' || HELP.test(text)) { person(); done = true } else if (kind === 'lang' && LANGS.some(([l]) => l === rest[0])) { x.lang = contact.lang = rest[0]; x.fresh = true } else if (!contact.lang) { x.say(hello()); done = true }
  if (!done) await main(x, { text, choice, kind, rest })
  await c.query('update contacts set lang=$2, step=$3, step_data=$4, last_in_at=$5, name=$6 where id=$1', [contact.id, contact.lang, x.step, x.d, now, contact.name])
  return { replies, events }
}
export const grant = (c, businessId, contactId, kind, now) => c.query('insert into consents (contact_id,business_id,kind,granted_at) values ($1,$2,$3,$4) on conflict (contact_id,kind) do update set granted_at=excluded.granted_at, revoked_at=null', [contactId, businessId, kind, now])
