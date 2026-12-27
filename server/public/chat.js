import { live } from './live.js'
const { biz, name } = document.body.dataset; const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n }
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('')
const key = 'chat-' + biz; let mine; try { mine = localStorage.getItem(key) } catch {} if (!mine) { mine = 'web-' + uid().slice(0, 30); try { localStorage.setItem(key, mine) } catch {} }
let connected = false
const lang = new URLSearchParams(location.search).get('lang')
function phone (address, who, hint) {
  const box = el('section', 'phone'); box.setAttribute('aria-label', who); const head = el('header'); head.append(el('b', '', name), el('span', '', who)); const log = el('div', 'log'); log.setAttribute('role', 'log'); log.tabIndex = 0
  const form = el('form'); const input = el('input'); input.placeholder = 'Type a message'; input.setAttribute('aria-label', 'Message, ' + who); input.maxLength = 500; const go = el('button', '', 'Send'); form.append(input, go); box.append(head, log, form); document.getElementById('phones').append(box)
  let seen = new Set(); let busy = false
  const down = () => { log.scrollTop = log.scrollHeight }
  function show (m) { if (m.id && seen.has(m.id)) return; if (m.id) seen.add(m.id); log.querySelector('.hint')?.remove(); if (m.from === 'clinic') log.querySelector('.typing')?.remove()
    const row = el('div', 'msg ' + m.from); row.append(el('p', '', m.text)); if (m.link) { const a = el('a', 'golink', m.link.title); a.href = m.link.url; row.append(a) } const opts = m.buttons ?? m.list
    if (opts?.length) { const o = el('div', m.list ? 'opts list' : 'opts'); for (const b of opts) { const x = el('button', '', b.title); x.type = 'button'; x.onclick = () => send({ choice: b.id, text: b.title }); o.append(x) } row.append(o) } log.append(row); down() }
  async function send (body) { if (busy) return; busy = true; show({ from: 'patient', text: body.text }); log.append(el('div', 'typing', 'Typing')); down()
    try { const r = await fetch('/in/practice/' + biz, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, externalId: uid(), ...body }) }); if (!r.ok) throw new Error((await r.json()).error) } catch (e) { show({ from: 'note', text: e.message === 'Failed to fetch' ? 'Not sent. Is the demo still running?' : e.message }) }
    log.querySelector('.typing')?.remove(); busy = false; if (!connected) await load().catch(() => {}) } // no live line yet: fetch the reply
  form.onsubmit = e => { e.preventDefault(); const v = input.value.trim(); if (v && !busy) { input.value = ''; send({ text: v }) } }
  function empty () { log.replaceChildren(); seen = new Set(); const h = el('div', 'hint'); h.append(el('p', '', hint)); if (address === mine) { const s = el('button', '', 'Say hello'); s.type = 'button'; s.onclick = () => send({ text: 'Hi' }); h.append(s) } log.append(h) }
  async function load () { const list = await (await fetch(`/chat/${biz}/${address}/history`)).json(); if (list.length) { log.replaceChildren(); seen = new Set(); list.forEach(show) } else empty(); return list.length }
  return { address, load, send, empty, show, idle: () => !busy }
}
const first = phone(mine, 'Customer', 'This is the customer’s phone.')
const phones = [first]
const second = JSON.parse(document.body.dataset.second)
if (second && matchMedia('(min-width:820px)').matches) { const next = phone(second.address, second.who, second.hint); phones.push(next); next.load() }
// one live connection for the whole page: browsers allow only six per site
const message = e => { const m = JSON.parse(e.data); if (m.reset) phones.forEach(p => p.empty()); else phones.find(p => p.address === m.to)?.show(m) }
live(`/events/chat/${biz}?who=${phones.map(p => p.address)}`, { message, open: () => { connected = true; phones.forEach(p => { if (p.idle()) p.load() }) }, lost: () => { connected = false } }) // coming back: catch up
first.load().then(n => { if (!n && ['en', 'hi', 'mr'].includes(lang)) first.send({ choice: 'lang:' + lang, text: { en: 'English', hi: 'हिंदी', mr: 'मराठी' }[lang] }) })
