import { acceptOffer, book, cancel, confirm, joinWaitlist, openDays, openSlots } from './booking.js'
import { offerNext, passOffer, scheduleReminder } from './jobs.js'
import { localDay, showDay, showTime } from './time.js'
import { button, t, when } from './words.js'
import { HELP, LANGS, NO, START, STOP, STOP_WORDS, YES, isName, typed } from './understand.js'
import { partsOf } from './flows/index.js'
const PAGE = 8 // slots per list, leaving room for "More times" and "Talk to a person"
const isId = s => /^\d{1,9}$/.test(s ?? '')
const isDay = s => /^\d{4}-\d\d-\d\d$/.test(s ?? '') && !isNaN(Date.parse(s))

/** One message in, replies out. All changes go through `c`, one transaction. */
export async function handle ({ biz, contact, input, now, c }) {
  const replies = []; const events = []
  let lang = contact.lang ?? 'en'; let step = contact.step; let d = contact.step_data ?? {}
  const steps = biz.settings.steps; const tt = (k, v) => t(biz, lang, k, v); const b = (id, k) => button(biz, lang, id, k)
  const say = (reply, purpose = 'reply') => replies.push({ contactId: contact.id, purpose, reply: typeof reply === 'string' ? { text: reply } : reply })
  const event = (type, text, bookingId) => events.push({ type, bookingId, contactId: contact.id, text })
  const label = bk => { const w = when(biz, 'en', bk.slot_at); return `${bk.name}, ${w.day} ${w.time}` }
  const mine = async id => isId(id) ? (await c.query('select * from bookings where id=$1 and contact_id=$2 for update', [id, contact.id])).rows[0] : null
  const save = () => c.query('update contacts set lang=$2, step=$3, step_data=$4, last_in_at=$5 where id=$1', [contact.id, contact.lang, step, d, now])
  const next = () => steps.find(s => d.a[s.id] === undefined && !(s.type === 'slot' && d.wl) && !(s.type === 'day' && d.wl))
  const def = () => steps.find(s => s.id === step)
  const party = () => Number(d.a?.guests) || 1
  const extra = kind => partsOf(biz).map(p => p.buttons?.[kind]).find(Boolean)

  async function question (note) { // the current step, as a message
    const put = (text, extra) => ({ text: note ? `${note}\n${text}` : text, ...extra })
    if (step === 'lang') return { text: note ? `${note}\n${t(biz, 'en', 'hello').split('\n').at(-1)}` : t(biz, 'en', 'hello'), buttons: LANGS.map(([id, title]) => ({ id: 'lang:' + id, title })) }
    const s = def()
    if (s.type === 'choice') return put(tt('ask.' + s.id), { list: [...s.options.map(o => b(`ans:${s.id}:${o}`, `opt.${s.id}.${o}`)), b('person', 'person')] })
    if (s.type === 'day') {
      const days = await openDays(biz, now, c, party())
      if (!days.length) return put(tt('noDays'), { buttons: [b('wl:any', 'waitRow'), b('person', 'person')] })
      const urgent = steps.some(x => x.personFirst?.includes(d.a[x.id]))
      const list = [...days.map(x => ({ id: 'day:' + x, title: showDay(x, lang) })), b('wl:any', 'waitRow')]
      return urgent ? put(`${tt('urgent')}\n${tt('ask.day')}`, { list: [b('person', 'personNow'), ...list] }) : put(tt('ask.day'), { list: [...list, b('person', 'person')] })
    }
    if (s.type === 'slot') {
      const day = d.a[steps.find(x => x.type === 'day').id]; const all = await openSlots(biz, day, now, c, party()); const from = (d.from ?? 0) < all.length ? d.from ?? 0 : 0
      if (!all.length) return put(tt('fullDay', { day: showDay(day, lang) }), { buttons: [b('wl:' + day, 'waitRow'), b('days', 'days'), b('person', 'person')] })
      const list = all.slice(from, from + PAGE).map(x => ({ id: 'slot:' + x.toISOString(), title: showTime(x, lang, biz.settings.tz) }))
      if (from + PAGE < all.length) list.push(b(`more:${from + PAGE}`, 'more')); else if (from) list.push(b('days', 'days'))
      return put(tt('ask.slot', { day: showDay(day, lang) }), { list: [...list, b('person', 'person')] })
    }
    if (s.type === 'name') return put(tt('ask.name'), { buttons: [b('person', 'person')] })
    return put(tt('ask.consent'), { buttons: ['both', 'visit', 'no'].map(k => b('consent:' + k, 'consent.' + k)) })
  }
  async function menu (note) {
    step = 'done'; d = {}
    const up = (await c.query(`select * from bookings where contact_id=$1 and status in ('booked','confirmed') and slot_at>$2 order by slot_at limit 1`, [contact.id, now])).rows[0]
    const text = up ? tt('menuHas', when(biz, lang, up.slot_at)) : tt('menuNone')
    say({ text: note ? `${note}\n${text}` : text, buttons: up ? [b('change:' + up.id, 'change'), b('cancel:' + up.id, 'cancel'), b('person', 'person')] : (biz.settings.menu ?? ['book', 'person']).map(k => b(k, k)) })
  }
  const begin = async (data = {}) => { d = { a: {}, bad: 0, ...data }
    const cs = steps.find(s => s.type === 'consent')
    if (cs && (await c.query('select 1 from consents where contact_id=$1 and kind=$2 and revoked_at is null', [contact.id, 'recall'])).rows[0]) d.a[cs.id] ??= 'kept'
    step = next().id }
  const proceed = async note => { d.bad = 0; const s = next(); if (s) { step = s.id; say(await question(note)) } else await finish() }
  const ofType = type => steps.find(s => s.type === type)?.id

  async function finish () {
    const name = d.a[ofType('name')]; const agreed = d.a[ofType('consent')]
    const details = Object.fromEntries(steps.filter(s => s.type === 'choice').map(s => [s.id, d.a[s.id]]))
    let booking = null
    if (!d.wl) {
      const r = await book({ biz, slotAt: new Date(d.a[ofType('slot')]), contactId: contact.id, name, details, now, c })
      if (!r.ok) { // someone was faster
        delete d.a[ofType('slot')]; delete d.from; step = ofType('slot'); return say(await question(tt('taken')))
      }
      booking = r.booking
    }
    for (const kind of { both: ['visit', 'recall'], visit: ['visit'] }[agreed] ?? []) {
      await c.query('insert into consents (contact_id,business_id,kind,granted_at) values ($1,$2,$3,$4) on conflict (contact_id,kind) do update set granted_at=excluded.granted_at, revoked_at=null', [contact.id, biz.id, kind, now])
    }
    if (agreed === 'no') await c.query('update consents set revoked_at=$2 where contact_id=$1 and revoked_at is null', [contact.id, now])
    const replacing = d.replacing; const day = d.wl; step = 'done'; d = {}
    if (!booking) { await joinWaitlist({ biz, contactId: contact.id, name, details, day: day === 'any' ? null : day, replacing: replacing ?? null, c }); return say(tt('waitJoined', { name })) }
    const reminds = (await c.query(`select 1 from consents where contact_id=$1 and kind='visit' and revoked_at is null`, [contact.id])).rows[0]
    if (reminds) await scheduleReminder({ biz, booking, now, c })
    say(tt('booked', { name, ...when(biz, lang, booking.slot_at) }) + (reminds ? '\n' + tt('bookedReminder') : ''))
    event('booked', `${replacing ? 'Moved' : 'New booking'}: ${label(booking)}`, booking.id)
    if (replacing) { const old = await cancel(replacing, contact.id, c); if (old.ok) replies.push(...await offerNext({ biz, slotAt: old.booking.slot_at, refillOf: old.booking.id, now, c })) }
  }
  async function wrong () {
    d.bad = (d.bad ?? 0) + 1
    if (d.bad < 2) { const r = await question(step === 'lang' ? t(biz, 'en', 'tap') : tt('tap')); return say(r) }
    d.bad = 0; await person()
  }
  async function person () {
    const n = (await c.query('select name from bookings where contact_id=$1 order by id desc limit 1', [contact.id])).rows[0]?.name
    event('person', `${n ?? 'Someone'} wants to talk to a person (${contact.channel} ${contact.address})`)
    say({ text: tt('personDone'), buttons: [b('resume', 'resume')] })
  }
  const closed = async () => { if (step && step !== 'done' && step !== 'lang') say(await question(tt('notOpen'))); else await menu(tt('notOpen')) }

  async function record (kind, id, extra) { // buttons that belong to one booking
    const bk = await mine(id); const live = bk && bk.slot_at > now
    if (kind === 'fb') {
      if (!bk || bk.status !== 'done' || !(biz.settings.ratings ?? ['good', 'okay', 'bad']).includes(extra)) return closed()
      const sad = (biz.settings.unhappy ?? ['bad']).includes(extra); if (sad && !bk.feedback && biz.settings.askWhy) { step = 'why'; d = { name: bk.name } }
      if (bk.feedback) return say(tt('fbAlready'))
      await c.query('update bookings set feedback=$2 where id=$1', [bk.id, extra])
      say(`${tt(sad ? 'fbSorry' : 'fbThanks')}\n${tt('review', { link: biz.settings.reviewLink })}`)
      return event(sad ? 'unhappy' : 'feedback', sad ? `${bk.name} was not happy with the visit. Please call.` : `${bk.name} rated the visit: ${t(biz, 'en', 'fb.' + extra)}`, bk.id)
    }
    if (kind === 'confirm') { if (!live || !(await confirm(bk.id, contact.id, c)).ok) return closed(); event('confirmed', `Confirmed: ${label(bk)}`, bk.id); return say(tt('confirmed', when(biz, lang, bk.slot_at))) }
    if (kind === 'cancel') {
      if (!live || !(await cancel(bk.id, contact.id, c)).ok) return closed()
      if (d.replacing === bk.id) { step = 'done'; d = {} }
      event('cancelled', `Cancelled: ${label(bk)}`, bk.id); say({ text: tt('cancelled', when(biz, lang, bk.slot_at)), buttons: [b('book', 'book')] })
      return replies.push(...await offerNext({ biz, slotAt: bk.slot_at, refillOf: bk.id, now, c }))
    }
    if (kind === 'change') {
      if (!live || !['booked', 'confirmed'].includes(bk.status)) return closed()
      const a = { ...bk.details, [ofType('name')]: bk.name }; const cs = ofType('consent'); if (cs) a[cs] = 'kept'
      await begin({ a, replacing: bk.id }); return say(await question(tt('changing', when(biz, lang, bk.slot_at))))
    }
    if (kind === 'offer_yes') {
      if (!live || !(await acceptOffer(bk.id, contact.id, c)).ok) return closed()
      const old = (await c.query(`update waitlist set status='done' where contact_id=$1 and status='offered' returning replacing`, [contact.id])).rows[0]?.replacing
      const reminds = (await c.query(`select 1 from consents where contact_id=$1 and kind='visit' and revoked_at is null`, [contact.id])).rows[0]
      if (reminds) await scheduleReminder({ biz, booking: bk, now, c })
      say(tt('booked', { name: bk.name, ...when(biz, lang, bk.slot_at) }) + (reminds ? '\n' + tt('bookedReminder') : ''))
      event('refilled', `Refilled from the waiting list: ${label(bk)}`, bk.id)
      const freed = old && await cancel(old, contact.id, c) // they were waiting to move this one
      if (freed?.ok) replies.push(...await offerNext({ biz, slotAt: freed.booking.slot_at, refillOf: freed.booking.id, now, c }))
      return
    }
    const more = bk && await passOffer({ biz, booking: bk, now, c }) // offer_no
    if (!more) return closed()
    say(tt('offerNo')); replies.push(...more)
  }

  async function answer (kind, rest) { // a choice inside the booking
    const s = def(); const at = i => steps.findIndex(x => x.id === i); const here = at(step)
    const asked = steps[at(rest[0])]; if (kind === 'ans' && asked?.type === 'choice' && at(asked.id) <= here && asked.options.includes(rest[1])) { if (asked.toStaff?.includes(rest[1])) { event('person', `Large group: ${tt(`opt.${asked.id}.${rest[1]}`)}. Please message them (${contact.channel} ${contact.address})`); step = 'done'; d = {}; return say(tt('large')) }
      d.a[asked.id] = rest[1]; return proceed() } // also corrects an earlier answer
    const day = ofType('day'); const slot = ofType('slot')
    if (['day', 'days', 'wl'].includes(kind) && here >= at(day)) {
      if (kind === 'day' && !isDay(rest[0])) return wrong()
      delete d.a[day]; delete d.a[slot]; delete d.from; delete d.wl
      if (kind === 'day') { if (rest[0] < localDay(now, biz.settings.tz)) return proceed(tt('notOpen')); d.a[day] = rest[0] }
      if (kind === 'wl') { if (rest[0] !== 'any' && !isDay(rest[0])) return wrong(); d.wl = rest[0] }
      return proceed()
    }
    if (kind === 'more' && s.type === 'slot' && isId(rest[0])) { d.from = +rest[0]; return say(await question()) }
    if (kind === 'slot' && d.a[day] && here >= at(slot)) {
      const time = new Date(rest.join(':')); if (isNaN(time)) return wrong()
      if (!(await openSlots(biz, localDay(time, biz.settings.tz), now, c, party())).some(x => +x === +time)) { delete d.a[slot]; delete d.from; step = slot; return say(await question(tt('taken'))) }
      d.a[day] = localDay(time, biz.settings.tz); d.a[slot] = time.toISOString(); return proceed()
    }
    if (kind === 'consent' && s.type === 'consent' && ['both', 'visit', 'no'].includes(rest[0])) { d.a[s.id] = rest[0]; return proceed() }
    return wrong()
  }

  async function run () {
    const text = input.kind === 'text' ? String(input.text ?? '').trim().slice(0, 500) : ''
    let choice = input.kind === 'choice' ? String(input.choice ?? '') : ''
    if (text) { // typing the words on the last message's buttons works too
      const m = await typed(c, contact.id, text); const last = m.last; choice = m.choice
      if (!choice && (YES.test(text) || NO.test(text))) {
        const o = (await c.query(`select id from bookings where contact_id=$1 and status='offered' order by id desc limit 1`, [contact.id])).rows[0]
        if (o) choice = (YES.test(text) ? 'offer_yes:' : 'offer_no:') + o.id
        else if (last?.purpose === 'reminder' && YES.test(text)) choice = 'confirm:' + last.booking_id
      }
    }
    if (!choice && (STOP.test(text) || STOP_WORDS.test(text))) {
      await c.query('update contacts set opted_out_at=$2 where id=$1', [contact.id, now])
      const w = (await c.query(`select * from bookings where contact_id=$1 and status='offered'`, [contact.id])).rows
      for (const o of w) replies.push(...await passOffer({ biz, booking: o, now, c }) ?? [])
      step = contact.lang ? 'done' : null; d = {}; return say(tt('stopped'), 'system')
    }
    if (contact.opted_out_at) {
      if (choice === 'person' || HELP.test(text) || choice.startsWith('cancel:')) { // a person, and cancelling, always work
        if (choice.startsWith('cancel:')) await record('cancel', choice.split(':')[1]); else await person()
        for (const r of replies) if (r.contactId === contact.id) r.purpose = 'system'
        return
      }
      if (!START.test(text)) return say(tt('startHint'), 'system')
      await c.query('update contacts set opted_out_at=null where id=$1', [contact.id])
      if (contact.lang) return menu(tt('started'))
      step = 'lang'; return say(await question())
    }
    if (step && step !== 'done' && contact.last_in_at && now - contact.last_in_at > 6 * 36e5) { step = contact.lang ? 'done' : null; d = {} } // left halfway, hours ago
    if (choice === 'person' || HELP.test(text)) { if (!step) step = 'lang'; return person() }
    if (text && !choice && step && !['done', 'why'].includes(step)) { // typing the words on a button works too
      const r = await question(); choice = [...(r.buttons ?? []), ...(r.list ?? [])].find(x => x.title.toLowerCase() === text.toLowerCase())?.id ?? ''
      if (choice === 'person') return person()
    }
    if (step === 'why') { const who = d.name; step = 'done'; d = {}; if (text && !choice) { event('unhappy', `${who} says: ${text.slice(0, 300)}`); return say(tt('whyThanks')) } }
    const [kind, ...rest] = choice.split(':')
    if (kind === 'lang' && LANGS.some(([l]) => l === rest[0])) {
      const first = !step; lang = contact.lang = rest[0]
      if (!step || step === 'lang') await begin()
      else if (step === 'done') return menu()
      return say(await question(first ? tt('hello').split('\n\n')[0] : undefined))
    }
    if (!contact.lang) { if (step === 'lang' && kind !== 'resume') return wrong(); step = 'lang'; d = {}; return say(await question()) }
    if (extra(kind)) { const r = await extra(kind)({ biz, contact, c, now, rest, lang, say, event, tt, b, mine, closed }); if (r?.step) { step = r.step; d = r.d ?? {} } return }
    if (['confirm', 'change', 'cancel', 'offer_yes', 'offer_no', 'fb'].includes(kind)) return record(kind, rest[0], rest[1])
    if (kind === 'book') { await begin(); return say(await question()) }
    if (kind === 'notnow') { step = 'done'; d = {}; return say(tt('okNotNow')) }
    if (kind === 'resume') return step === 'done' ? menu() : say(await question())
    if (!step || step === 'done') return choice ? menu(tt('notOpen')) : menu()
    if (choice) return answer(kind, rest)
    if (def().type === 'name') {
      const name = text.replace(/\s+/g, ' ')
      if (isName(name)) { d.a[def().id] = name; return proceed() }
    }
    return wrong()
  }
  await run(); await save()
  return { replies, events }
}
