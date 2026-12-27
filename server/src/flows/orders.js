// Orders: placed on the shop page or by staff, then followed on chat. Used by medical, retail and restaurant.
import { only, q, tx } from '../db.js'
import { loadBusiness } from '../business.js'
import { addDays, localDay, showDay } from '../time.js'
import { later, schedule } from '../schedule.js'
import { grant, makeChat } from '../shell.js'
import { button, t } from '../words.js'
import { esc, page } from '../pages.js'
import { isName } from '../understand.js'
const rupees = n => '₹' + n.toLocaleString('en-IN')
const priceOf = (biz, id) => biz.settings.catalog?.find(i => i.id === id)?.price
const listOf = (biz, lang, items) => items.map(i => `${i.qty} x ${t(biz, lang, 'item.' + i.id)}`).join(', ')
const link = (biz, lang, contact) => ({ url: `/shop/${biz.id}?lang=${lang}&who=${contact.address}`, title: t(biz, lang, 'openShop') })
const get = async (c, biz, id) => (await c.query('select o.*, k.lang from orders o join contacts k on k.id=o.contact_id where o.id=$1 and o.business_id=$2 for update of o', [id, biz.id])).rows[0]
const about = (biz, o) => ({ n: o.number, name: o.name, items: listOf(biz, o.lang ?? 'en', o.items), total: o.total == null ? '' : rupees(o.total) })
/** Saves an order. Prices always come from the settings, never from the page. */
export async function place ({ biz, c, contactId, name, items, mode, now }) {
  const total = items.length ? items.reduce((s, i) => s + priceOf(biz, i.id) * i.qty, 0) : null
  return (await c.query(`insert into orders (business_id,number,contact_id,name,items,mode,total,created_at) select $1,coalesce(max(number),100)+1,$2,$3,$4,$5,$6,$7 from orders where business_id=$1 returning *`, [biz.id, contactId, name, JSON.stringify(items), mode, total, now])).rows[0]
}
const lastOrder = async (c, contactId, where = '') => (await c.query(`select * from orders where contact_id=$1 ${where} order by id desc limit 1`, [contactId])).rows[0]
export const handle = makeChat(async (x, { text, choice, kind, rest }) => {
  const { biz, contact, c, now, tt, b } = x; const o = biz.settings.orders
  const menu = async note => { x.step = 'done'; const live = await lastOrder(c, contact.id, `and status not in ('done','declined')`); const old = o.repeat && await lastOrder(c, contact.id, `and status='done'`)
    const buttons = [...(live ? [b('where')] : []), ...(o.shop ? [b('shop')] : []), ...(old && !live ? [b(`repeat:${old.id}`, 'repeat')] : []), b('person')].slice(0, 3)
    x.say({ text: [note, tt(live ? 'o.menuLive' : 'o.menu', live ? { n: live.number } : {})].filter(Boolean).join('\n'), buttons }) }
  if (kind === 'consent' && ['both', 'visit', 'no'].includes(rest[0])) { await x.consent(rest[0]); x.d = {}; if (o.askName && !contact.name) { x.step = 'name'; return x.say({ text: tt('o.name'), buttons: [b('person')] }) } return menu(tt(rest[0] === 'no' ? 'o.quiet' : 'o.thanks')) }
  if (kind === 'where') { const live = await lastOrder(c, contact.id); return live ? x.say({ text: tt('o.is', { n: live.number, status: tt('o.s.' + live.status) }), buttons: [b('person')] }) : menu() }
  if (kind === 'shop') return x.say({ text: tt('o.shop'), link: link(biz, x.lang, contact) })
  if (kind === 'notnow') { x.step = 'done'; return x.say(tt('okNotNow')) }
  if (kind === 'repeat') {
    const old = (await c.query(`select * from orders where id=$1 and contact_id=$2 and status='done'`, [/^\d{1,9}$/.test(rest[0]) ? rest[0] : 0, contact.id])).rows[0]; const items = old?.items.filter(i => priceOf(biz, i.id)) ?? []
    if (!items.length || await lastOrder(c, contact.id, `and status not in ('done','declined')`)) return menu(tt('notOpen'))
    const n = await place({ biz, c, contactId: contact.id, name: old.name, items, mode: old.mode, now }); x.event('booked', `Order ${n.number} (same as last time): ${n.name}`); x.step = 'done'; return x.say(tt('o.got', about(biz, { ...n, lang: x.lang })))
  }
  if (x.step === 'name' && text && !choice) { const n = x.name(text); if (n) { contact.name = n; return menu(tt('o.named', { name: n })) } return x.say({ text: `${tt('tap')}\n${tt('o.name')}`, buttons: [b('person')] }) }
  if (x.step === 'name' && !contact.name) return x.say({ text: tt('o.name'), buttons: [b('person')] })
  if (x.step === null || x.step === 'consent') { if (await x.agreed('visit')) return menu(); x.step = 'consent'; return x.say(x.askConsent()) }
  return menu()
})
/** Buttons the booking chat hands over, for a restaurant that also takes orders. */
export const buttons = { shop: ({ biz, contact, lang, say, tt }) => say({ text: tt('o.shop'), link: link(biz, lang, contact) }), where: async ({ biz, contact, c, say, tt, b, closed }) => { const o = await lastOrder(c, contact.id); return o ? say({ text: tt('o.is', { n: o.number, status: tt('o.s.' + o.status) }), buttons: [b('person', 'person')] }) : closed() } }
const move = (from, to, key) => async a => {
  const o = await get(a.c, a.biz, a.id); if (!o || !from.includes(o.status) || (to === 'out' && o.mode !== 'delivery') || (key === 'collected' && o.mode === 'delivery' && o.status !== 'out')) return false
  if (to === 'accepted' && o.total != null) { const n = Math.round(Number(a.value)); if (!(n > 0 && n < 1e6)) return false; o.total = n }
  await a.c.query('update orders set status=$2, total=$3 where id=$1', [o.id, to, o.total]); a.tell(o.contact_id, 'order', { text: t(a.biz, o.lang ?? 'en', to === 'ready' && o.mode === 'delivery' ? 'o.packed' : 'o.' + to, about(a.biz, o)) })
  const s = a.biz.settings.orders; if (to === 'done' && s.againDays) await schedule({ biz: a.biz, kind: 'again', runAt: later(a.biz, a.now, { demoSeconds: 30, days: s.againDays }), payload: { orderId: o.id }, c: a.c })
}
export const actions = { accept: move(['new'], 'accepted'), decline: move(['new'], 'declined'), ready: move(['accepted'], 'ready'), out: move(['ready'], 'out'), done: move(['ready', 'out'], 'done', 'collected'),
  async create (a) { const [contactId, mode] = String(a.value).split(':'); const k = (await a.c.query('select * from contacts where id=$1 and business_id=$2 and name is not null', [Number(contactId) || 0, a.biz.id])).rows[0]; if (!k || a.biz.settings.orders.shop || !['pickup', 'delivery'].includes(mode)) return false
    const o = await place({ biz: a.biz, c: a.c, contactId: k.id, name: k.name, items: [], mode, now: a.now }); await a.c.query(`update orders set status='accepted' where id=$1`, [o.id]); a.tell(k.id, 'order', { text: t(a.biz, k.lang ?? 'en', 'o.accepted', about(a.biz, { ...o, lang: k.lang })) }) },
  async due (a) { const d = (await a.c.query(`update dues set status='asked' where id=$1 and business_id=$2 and status='open' returning *, (select lang from contacts where id=contact_id) lang`, [a.id, a.biz.id])).rows[0]; if (!d) return false; a.tell(d.contact_id, 'due', { text: t(a.biz, d.lang ?? 'en', 'o.due', { name: d.name, total: rupees(d.amount) }), buttons: [button(a.biz, d.lang ?? 'en', 'person', 'person')] }) },
  async paid (a) { return (await a.c.query(`update dues set status='paid' where id=$1 and business_id=$2 and status<>'paid'`, [a.id, a.biz.id])).rowCount > 0 } }
export const jobs = { async again ({ biz, payload, c }) {
  const o = (await c.query('select o.*, k.lang from orders o join contacts k on k.id=o.contact_id where o.id=$1', [payload.orderId])).rows[0]; if (!o || await lastOrder(c, o.contact_id, `and status not in ('done','declined')`)) return []
  const l = o.lang ?? 'en'; return [{ contactId: o.contact_id, purpose: 'again', reply: { text: t(biz, l, 'o.again', about(biz, o)), buttons: biz.settings.orders.repeat ? [button(biz, l, `repeat:${o.id}`, 'repeat'), button(biz, l, 'notnow', 'notnow'), button(biz, l, 'person', 'person')] : [button(biz, l, 'notnow', 'notnow'), button(biz, l, 'person', 'person')] } }]
} }
const stock = (biz, seed, now) => (seed.stock ?? []).map(s => ({ ...s, day: addDays(localDay(now, biz.settings.tz), s.expiresInDays) })).filter(s => s.expiresInDays <= 60 || s.left <= s.low).sort((a, b) => a.expiresInDays - b.expiresInDays)
const stockOf = async (biz, now) => stock(biz, (await import('../business.js')).loadSeed(biz.id), now)
export async function view (biz, now) {
  const s = biz.settings.orders; const { rows } = await q(`select * from orders where business_id=$1 order by (status in ('done','declined')), id desc limit 30`, [biz.id])
  const S = { new: ['New', 'new'], accepted: [s.shop ? 'Accepted' : 'Being packed', 'good'], ready: ['Ready', 'go'], out: ['Out for delivery', 'go'], done: ['Done', 'plain'], declined: ['Declined', 'bad'] }
  const acts = o => ({ new: [{ do: 'accept', label: 'Accept', box: 'number', hint: 'Total in rupees', value: o.total }, { do: 'decline', label: 'Decline', quiet: true }], accepted: [{ do: 'ready', label: s.readyLabel ?? 'Ready' }], ready: o.mode === 'delivery' ? [{ do: 'out', label: 'Out for delivery' }] : [{ do: 'done', label: 'Collected' }], out: [{ do: 'done', label: 'Delivered' }] })[o.status] ?? []
  const people = s.shop ? [] : (await q('select id, name from contacts where business_id=$1 and name is not null order by last_in_at desc nulls last, id limit 30', [biz.id])).rows
  const main = [{ title: 'Orders', empty: s.shop ? 'New orders show here.' : 'No orders yet.', note: s.note, actions: people.length ? [{ do: 'create', label: 'New order', hint: 'Customer', options: people.flatMap(p => [[`${p.id}:pickup`, `${p.name}, pickup`], [`${p.id}:delivery`, `${p.name}, delivery`]]) }] : [],
    rows: rows.map(o => ({ id: o.id, lead: `No. ${o.number}`, main: o.name, sub: [listOf(biz, 'en', o.items), o.mode === 'delivery' ? 'Delivery' : 'Pickup', o.total == null ? '' : rupees(o.total)].filter(Boolean).join(', '), status: S[o.status][0], tone: S[o.status][1], actions: acts(o) })) }]
  const side = []
  if (s.dues) side.push({ title: 'Money due', empty: 'Nothing is due.', note: 'Each reminder goes out only when you press Send.', rows: (await q(`select * from dues where business_id=$1 order by (status='paid'), id`, [biz.id])).rows.map(d => ({ id: d.id, main: d.name, sub: rupees(d.amount), status: { open: '', asked: 'Reminded', paid: 'Paid' }[d.status], tone: d.status === 'paid' ? 'good' : 'new', actions: d.status === 'paid' ? [] : [...(d.status === 'open' ? [{ do: 'due', label: 'Send reminder', quiet: true }] : []), { do: 'paid', label: 'Paid', quiet: true }] })) })
  const st = await stockOf(biz, now); if (st.length) side.push({ title: 'Check this stock', note: 'Only you see this.', rows: st.map(i => ({ main: i.name, sub: `${i.left} left, expires ${showDay(i.day, 'en')}`, status: i.expiresInDays <= 60 ? 'Near expiry' : 'Low', tone: i.expiresInDays <= 60 ? 'bad' : 'new' })) })
  return { main, side }
}
export async function summary (biz, now) { const n = (await q(`select count(*)::int n from orders where business_id=$1 and status not in ('done','declined')`, [biz.id])).rows[0].n; const st = await stockOf(biz, now); return [`${n} open orders`, ...st.map(i => `Stock: ${i.name}, ${i.left} left, expires ${showDay(i.day, 'en')}`)].join('\n') }
export async function seed ({ biz, seed, contact, c, now }) {
  await c.query('delete from orders where business_id=$1', [biz.id])
  for (const o of seed.orders ?? []) { const id = await contact(o.address); await c.query('update contacts set name=$2 where id=$1', [id, o.name]); const r = await place({ biz, c, contactId: id, name: o.name, items: o.items ?? [], mode: o.mode, now }); await c.query('update orders set status=$2 where id=$1', [r.id, o.status]) }
  for (const d of seed.dues ?? []) await c.query('insert into dues (business_id,contact_id,name,amount) values ($1,$2,$3,$4)', [biz.id, await contact(d.address), d.name, d.amount])
}
export function routes (app, { html, business, now, isAddress, talk }) {
  const shop = { preHandler: [business, async (req, r) => { if (!req.biz.settings.catalog) return r.code(404).send({ error: 'Not found' }) }] }
  app.get('/shop/:biz', shop, async (req, r) => html(r, shopPage(req.biz, req.query.lang)))
  app.post('/shop/:biz/order', shop, async (req, r) => {
    const { address, lang, name, mode, items, updates } = req.body ?? {}; const biz = req.biz; const n = String(name ?? '').replace(/\s+/g, ' ').trim()
    const list = Object.entries(items && typeof items === 'object' ? items : {}).map(([id, qty]) => ({ id, qty: Number(qty) })).filter(i => i.qty !== 0)
    if (!isAddress(address) || !isName(n) || !['pickup', 'delivery'].includes(mode) || !list.length || list.some(i => !priceOf(biz, i.id) || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 50)) return r.code(400).send({ error: 'Please check the order and the name.' })
    if (!talk(`${biz.id}:${address}`)) return r.code(429).send({ error: 'Too many orders. Please wait a minute.' })
    const l = Object.hasOwn(biz.texts, lang ?? '') ? lang : 'en'
    const { queue, alert, announce } = await import('../send.js'); const { send } = await import('../act.js')
    const out = await tx(async c => { await only(c, biz.id)
      const k = (await c.query(`insert into contacts (business_id,channel,address,lang,step,name) values ($1,'practice',$2,$3,'done',$4) on conflict (business_id,channel,address) do update set name=excluded.name, lang=coalesce(contacts.lang, excluded.lang), step=coalesce(contacts.step,'done') returning *`, [biz.id, address, l, n])).rows[0]
      if ((await c.query(`select count(*)::int n from orders where contact_id=$1 and status='new'`, [k.id])).rows[0].n >= 3) return null
      if (updates === true) await grant(c, biz.id, k.id, 'visit', now())
      const o = await place({ biz, c, contactId: k.id, name: n, items: list, mode, now: now() }); const a = await alert(biz, 'booked', `Order ${o.number}: ${n}, ${listOf(biz, 'en', list)}`, c)
      return { o, a, ids: updates === true ? await queue(c, biz, [{ contactId: k.id, purpose: 'order', reply: { text: t(biz, k.lang ?? l, 'o.got', about(biz, { ...o, lang: k.lang ?? l })) } }], { now: now() }) : [] } })
    if (!out) return r.code(429).send({ error: 'Please wait until your last orders are answered.' })
    announce(biz.id, [out.a]); await send(biz, 'ordered', out.ids, now()); return { ok: true, number: out.o.number }
  })
}
function shopPage (biz, want) {
  const lang = Object.hasOwn(biz.texts, want ?? '') ? want : 'en'; const w = (k, v) => esc(t(biz, lang, k, v)); const s = biz.settings; const groups = [...new Set(s.catalog.map(i => i.group))]
  const names = [['en', 'English'], ['hi', 'हिंदी'], ['mr', 'मराठी']]
  return page(s.name, `<header class="bar"><strong>${esc(s.name)}</strong><nav aria-label="Language">${names.map(([l, n]) => `<a lang="${l}" data-lang="${l}" href="?lang=${l}" ${l === lang ? 'aria-current="true"' : ''}>${n}</a>`).join('')}</nav></header>
<main class="shop"><section class="menu"><h1>${w('site.title')}</h1><p class="lead">${w('site.sub')}</p><p><a class="book" href="/chat/${biz.id}?lang=${lang}">${w('site.book')}</a></p>
${groups.map(g => `<h2>${w('group.' + g)}</h2><ul>${s.catalog.filter(i => i.group === g).map(i => `<li data-id="${i.id}" data-price="${i.price}"><div><b>${w('item.' + i.id)}</b>${biz.texts[lang]['about.' + i.id] ? `<small>${w('about.' + i.id)}</small>` : ''}</div><span>₹${i.price.toLocaleString('en-IN')}</span><div class="qty"><button type="button" data-by="-1" aria-label="${w('less')} ${w('item.' + i.id)}">−</button><output>0</output><button type="button" data-by="1" aria-label="${w('add')} ${w('item.' + i.id)}">+</button></div></li>`).join('')}</ul>`).join('')}
${s.licence ? `<p class="licence">${w('licence')}</p>` : ''}</section>
<form class="cart" id="cart" data-fail="${w('cart.fail')}"><h2>${w('cart.title')}</h2><p id="lines" data-empty="${w('cart.empty')}">${w('cart.empty')}</p><p class="total"><span>${w('cart.total')}</span><b id="total">₹0</b></p><p class="small">${w('cart.note')}</p>
<fieldset><legend>${w('cart.how')}</legend><label><input type="radio" name="mode" value="pickup" checked> ${w('cart.pickup')}</label><label><input type="radio" name="mode" value="delivery"> ${w('cart.delivery')}</label></fieldset>
<label for="name">${w('cart.name')}</label><input id="name" name="name" maxlength="60" autocomplete="name" required><label class="check"><input type="checkbox" name="updates"> ${w('cart.updates')}</label><button>${w('cart.send')}</button><p id="said" role="status" data-ok="${w('cart.sent')}"></p><p id="follow" hidden><a href="/chat/${biz.id}">${w('cart.follow')}</a></p></form></main>`, { lang, cls: 'site', data: `data-biz="${biz.id}" data-lang="${lang}"`, js: 'shop.js', biz })
}
