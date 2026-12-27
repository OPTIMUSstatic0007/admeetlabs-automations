import { live } from './live.js'
// The staff page for every business built from parts. The server says what to show; nothing here is specific to one business.
const { biz } = document.body.dataset; const $ = id => document.getElementById(id); const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text || text === 0) n.textContent = text; return n }
let notice = ''; let clear; let seen = new Map()
const tell = text => { notice = text; $('flow').textContent = text; clearTimeout(clear); clear = setTimeout(() => { notice = ''; load() }, 6000) }
const post = async (what, body = {}) => { const r = await fetch(`/staff/${biz}/${what}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (r.status === 401) location.reload(); return r.json() }
function button (a, id) { // an action, with an optional choice or box beside it
  const wrap = el('span', 'do'); let field = null; const key = `${a.do}:${id ?? ''}`
  if (a.options) { field = el('select'); for (const [v, n] of a.options) field.append(new Option(n, v)) } else if (a.box) { field = el('input'); field.type = a.box; field.placeholder = a.hint ?? ''; field.value = a.value ?? ''; if (a.box === 'number') field.min = 0 }
  if (field) { field.setAttribute('aria-label', a.hint ?? a.label); field.dataset.key = key; wrap.append(field) }
  const b = el('button', a.quiet ? 'quiet' : '', a.label); b.onclick = async () => { b.disabled = true; try { const r = await post('act', { do: a.do, id, value: field?.value ?? a.value ?? null }); if (r.ok && field?.tagName === 'INPUT') field.value = ''; tell(r.ok ? r.say : 'That did not work. Please check and try again.') } catch { tell('No answer. Is the demo still running?') } load() }
  if (field?.tagName === 'INPUT') field.onkeydown = e => { if (e.key === 'Enter') b.click() }
  wrap.append(b); return wrap
}
function section (s) { const box = el('section'); const head = el('div', 'head'); head.append(el('h2', '', s.title)); for (const a of s.actions ?? []) head.append(button(a)); box.append(head); if (s.big) box.append(el('p', 'big', s.big)); if (s.note) box.append(el('p', 'note', s.note))
  if (!s.rows.length && !s.empty?.trim() && s.empty) return box
  const list = el('ul', 'rows'); for (const r of s.rows) { const li = el('li'); const sig = `${r.main}|${r.status ?? ''}`; const k = `${s.title}:${r.id ?? r.main}`; if (seen.size && seen.get(k) !== sig) li.classList.add('new'); now.set(k, sig)
    if (r.lead) li.append(el('span', 'time', r.lead)); const w = el('div', 'who'); w.append(el('b', '', r.main)); if (r.sub) w.append(el('small', '', r.sub)); li.append(w); if (r.status) li.append(el('span', 'status t-' + (r.tone ?? 'plain'), r.status)); const acts = el('div', 'act'); for (const a of r.actions ?? []) acts.append(button(a, r.id)); li.append(acts); list.append(li) }
  if (!s.rows.length) list.append(el('li', 'none', s.empty ?? 'Nothing yet.')); box.append(list); return box }
let now = new Map()
async function load () { const r = await fetch(`/staff/${biz}/view`); if (r.status === 401) return location.reload(); const d = await r.json(); $('flow').textContent = notice || { away: 'n8n offline, backup running', on: 'n8n running', off: 'Light mode' }[d.n8n] || ''
  const kept = new Map([...document.querySelectorAll('[data-key]')].map(x => [x.dataset.key, x.value])); const focus = document.activeElement?.dataset?.key; now = new Map()
  $('main').replaceChildren(...d.main.map(section)); $('side').replaceChildren(...d.side.map(section)); seen = now
  for (const x of document.querySelectorAll('[data-key]')) { if (kept.has(x.dataset.key)) x.value = kept.get(x.dataset.key); if (x.dataset.key === focus) x.focus() }
  $('alerts').replaceChildren(...(d.alerts.length ? d.alerts.map(a => { const li = el('li', 'a-' + a.type); li.append(el('time', '', a.at), el('span', '', a.text)); return li }) : [el('li', 'none', 'Anything that needs you shows here.')])) }
$('reset')?.addEventListener('click', async e => { e.target.disabled = true; if (!(await post('reset')).ok) tell('Reset did not work. Please try again.'); seen = new Map(); await load(); e.target.disabled = false })
load(); let timer; live('/events/staff/' + biz, { message: () => { clearTimeout(timer); timer = setTimeout(load, 120) }, open: load, lost: () => { $('flow').textContent = 'Reconnecting' } })
