const { biz, lang } = document.body.dataset; const $ = id => document.getElementById(id); const form = $('cart'); const cart = {}
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('')
const key = 'chat-' + biz; const who = new URLSearchParams(location.search).get('who'); let me; try { me = localStorage.getItem(key) } catch {} me = /^[a-z0-9-]{1,40}$/.test(who ?? '') ? who : me || 'web-' + uid(); if (!who) try { localStorage.setItem(key, me) } catch {}
if (who) for (const a of document.querySelectorAll('[data-lang][href]')) a.href += '&who=' + who
function draw () { let total = 0; const lines = []; for (const li of document.querySelectorAll('[data-id]')) { const n = cart[li.dataset.id] ?? 0; li.querySelector('output').textContent = n; li.classList.toggle('in', n > 0); li.querySelector('[data-by="-1"]').disabled = !n; if (n) { total += n * li.dataset.price; lines.push(`${n} x ${li.querySelector('b').textContent}`) } }
  $('lines').textContent = lines.join('\n') || $('lines').dataset.empty; $('total').textContent = '₹' + total.toLocaleString('en-IN'); form.querySelector('button').disabled = !lines.length }
for (const b of document.querySelectorAll('[data-by]')) b.onclick = () => { const id = b.closest('[data-id]').dataset.id; cart[id] = Math.min(50, Math.max(0, (cart[id] ?? 0) + Number(b.dataset.by))); draw() }
form.onsubmit = async e => { e.preventDefault(); const f = new FormData(form); const b = form.querySelector('button'); b.disabled = true; $('said').className = ''
  try { const r = await fetch(`/shop/${biz}/order`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: me, lang, name: f.get('name'), mode: f.get('mode'), updates: f.has('updates'), items: cart }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); $('said').textContent = $('said').dataset.ok.replace('#', d.number); $('follow').hidden = false; for (const k in cart) delete cart[k] } catch (x) { $('said').className = 'error'; $('said').textContent = x.message === 'Failed to fetch' ? form.dataset.fail : x.message }
  draw() }
draw()
