// Draws one n8n canvas for each business, from the paths in businesses/<name>/canvas.json.
// node scripts/make-flows.mjs
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const root = join(import.meta.dirname, '..'); const json = f => JSON.parse(readFileSync(f, 'utf8'))
const OWNER = "{{ $json.text || ($json.body && $json.body.text) || '' }}"
const test = (left, operation, right = '') => ({ leftValue: left, rightValue: right, operator: { type: 'string', operation, ...(operation === 'notEmpty' ? { singleValue: true } : {}) } })
const when = list => ({ options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, combinator: 'and', conditions: list.map((c, i) => ({ id: 'c' + i, ...c })) })

export function canvas (id, settings, plan) {
  const nodes = []; const connections = {}; const names = new Set()
  const add = (name, type, typeVersion, x, y, parameters, extra = {}) => { if (names.has(name)) throw new Error(`${id}: two nodes are called "${name}"`); names.add(name); nodes.push({ id: `${id}-${nodes.length}`, name, type: 'n8n-nodes-base.' + type, typeVersion, position: [x, y], parameters, ...extra }); return name }
  const link = (from, to, out = 0) => { const m = (connections[from] ??= { main: [] }).main; while (m.length <= out) m.push([]); m[out].push({ node: to, type: 'main', index: 0 }) }
  const hook = (name, entrance, y, mode, x = 0) => add(name, 'webhook', 2, x, y, { httpMethod: 'POST', path: `${id}-${entrance}`, responseMode: mode, options: {} }, { webhookId: `admeet-${id}-${entrance}` })
  const http = (name, x, y, path, body) => add(name, 'httpRequest', 4.2, x, y, { method: body ? 'POST' : 'GET', url: 'http://server:4500/internal/' + path, options: { timeout: 15000 }, sendHeaders: true, headerParameters: { parameters: [{ name: 'x-internal-key', value: '={{ $env.INTERNAL_KEY }}' }] }, ...(body ? { sendBody: true, specifyBody: 'json', jsonBody: `={{ ${body} }}` } : {}) })
  const fork = (name, x, y, value, paths, other) => add(name, 'switch', 3.2, x, y, { rules: { values: paths.map(p => ({ conditions: when([test(`={{ ${value} }}`, 'equals', p.when)]), renameOutput: true, outputKey: p.label })) }, options: { fallbackOutput: 'extra', renameFallbackOutput: other } })
  const note = (text, color, y, height, x = -60, width = 1500) => nodes.push({ id: `${id}-note-${nodes.length}`, name: 'Note ' + nodes.length, type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [x, y], parameters: { content: text, color, width, height } })
  const STEP = 130; const TOP = 120; const ends = []; let y = 0
  const section = (title, text, color, rows, draw) => { const height = TOP + Math.max(1, rows) * STEP; note(`## ${title}\n${text}`, color, y, height); draw(y + TOP, y + TOP + (Math.max(1, rows) - 1) * STEP / 2); y += height + 50 }

  section('1. A customer sends a message', plan.about, 4, plan.message.length + 1, (top, mid) => {
    const start = hook('Message arrives', 'message', mid, 'responseNode'); const think = http('Work out the reply', 220, mid, 'handle', '{ messageId: $json.body.messageId }')
    const other = 'Anything else'; const split = fork('What happened?', 440, mid, '$json.outcome', plan.message, other); link(start, think); link(think, split)
    ;[...plan.message, { label: other, send: 'Send the next question' }].forEach((p, i) => {
      const row = top + i * STEP; const body = who => `{ messageId: $json.messageId, text: $json.text${who ? `, who: '${who}'` : ''} }`
      const first = http(p.send, 800, row, 'deliver', body(p.thenOthers && 'sender')); link(split, first, i)
      if (p.thenOthers) { const second = http(p.thenOthers, 1060, row, 'deliver', body('others')); link(first, second); ends.push(second) } else ends.push(first)
    })
  })
  if (plan.due.length) section('2. Something is due', 'The server says when. Each kind of message has its own path.', 5, plan.due.length, (top, mid) => {
    const start = hook('It is time', 'due', mid, 'responseNode'); const split = fork('What is due?', 440, mid, '$json.body.kind', plan.due, 'Other'); link(start, split)
    plan.due.forEach((p, i) => { const n = http(p.send, 800, top + i * STEP, 'jobs/run', `{ biz: '${id}', kind: '${p.when}' }`); link(split, n, i); ends.push(n) })
  })
  section('3. Staff press a button', 'What the staff page sends to customers.', 6, plan.staff.length, (top, mid) => {
    const start = hook('Staff press a button', 'staff', mid, 'responseNode'); const split = fork('Which button?', 440, mid, '$json.body.action', plan.staff, 'Other'); link(start, split)
    const ids = "{ ids: $('Staff press a button').item.json.body.ids }"
    plan.staff.forEach((p, i) => { const n = http(p.send, 800, top + i * STEP, 'deliver', ids); link(split, n, i); ends.push(n) })
  })
  let alarm, sum
  section('4. Tell the owner', 'New alerts as they happen, and a summary every morning. Goes to Telegram once a bot is set up in .env.', 3, 2, top => {
    alarm = hook('Something needs the owner', 'alert', top, 'onReceived', 1060)
    const nine = add('Every day at 9 AM', 'scheduleTrigger', 1.2, 800, top + STEP, { rule: { interval: [{ field: 'cronExpression', expression: '0 9 * * *' }] } })
    sum = http("Write today's summary", 1060, top + STEP, 'summary/' + id); link(nine, sum)
  })
  const mid = Math.round(y / 2) - 100
  note('## All paths meet here\nThe server hears the work is done. If the owner should know, it goes to Telegram.', 7, mid - TOP, 270, 1500, 860)
  const done = add('Tell the server it is done', 'respondToWebhook', 1.1, 1580, mid, { respondWith: 'firstIncomingItem', options: {} })
  const filter = add('Should the owner know?', 'filter', 2.2, 1840, mid, { conditions: when([test('=' + OWNER, 'notEmpty'), test('={{ $env.TELEGRAM_BOT_TOKEN }}', 'notEmpty')]), options: {} })
  const tg = add('Send to Telegram', 'httpRequest', 4.2, 2100, mid, { method: 'POST', url: '=https://api.telegram.org/bot{{ $env.TELEGRAM_BOT_TOKEN }}/sendMessage', options: { timeout: 15000 }, sendBody: true, specifyBody: 'json', jsonBody: `={{ { chat_id: $env.TELEGRAM_CHAT_ID, text: ${OWNER.slice(3, -3)} } }}` })
  for (const e of ends) link(e, done); link(done, filter); link(alarm, filter); link(sum, filter); link(filter, tg)
  return { id, name: settings.name.replace(' (demo)', '') + ': ' + plan.title, active: false, nodes, connections, settings: { executionOrder: 'v1', timezone: settings.tz } }
}
/** The same canvas as a picture, for the README. */
export function picture (f) {
  const NOTE = { 3: '#FBE3E1', 4: '#E3F1E6', 5: '#E2ECF9', 6: '#EFE6F8', 7: '#ECECEC' }; const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); const W = 200; const H = 64
  const real = f.nodes.filter(n => !n.type.endsWith('stickyNote')); const notes = f.nodes.filter(n => n.type.endsWith('stickyNote')); const at = Object.fromEntries(real.map(n => [n.name, n.position]))
  const bottom = Math.max(...notes.map(n => n.position[1] + n.parameters.height)) + 40; const right = Math.max(...notes.map(n => n.position[0] + n.parameters.width)) + 100
  const lines = Object.entries(f.connections).flatMap(([from, c]) => c.main.flatMap(o => o.map(to => { const [a, b] = at[from]; const [x, y] = at[to.node]; const m = (a + W + x) / 2; return `<path d="M${a + W} ${b + H / 2}C${m} ${b + H / 2} ${m} ${y + H / 2} ${x} ${y + H / 2}"/>` })))
  const labels = real.filter(n => n.type.endsWith('switch')).flatMap(n => [...n.parameters.rules.values.map(v => v.outputKey), n.parameters.options.renameFallbackOutput].map((l, i) => { const to = f.connections[n.name].main[i]?.[0]; return to ? `<text class="l" x="${at[to.node][0] - 8}" y="${at[to.node][1] + 22}" text-anchor="end">${esc(l)}</text>` : '' }))
  const wrap = s => { const out = ['']; for (const w of s.split(' ')) { if ((out.at(-1) + ' ' + w).length > 25) out.push(w); else out[out.length - 1] = (out.at(-1) + ' ' + w).trim() } return out }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-90 -40 ${right + 90} ${bottom + 40}" font-family="Segoe UI,Arial,sans-serif"><title>${esc(f.name)}</title><rect x="-90" y="-40" width="${right + 90}" height="${bottom + 40}" fill="#fff"/><style>path{fill:none;stroke:#7A8791;stroke-width:2.5}.n{font-size:15px;font-weight:600;fill:#1d2730}.l{font-size:14px;fill:#33414c;paint-order:stroke;stroke:#fff;stroke-width:5px}.h{font-size:24px;font-weight:700;fill:#1d2730}.p{font-size:16px;fill:#33414c}</style>
${notes.map(n => { const [h, p] = n.parameters.content.replace('## ', '').split('\n'); return `<rect x="${n.position[0]}" y="${n.position[1]}" width="${n.parameters.width}" height="${n.parameters.height}" rx="10" fill="${NOTE[n.parameters.color]}"/><text class="h" x="${n.position[0] + 20}" y="${n.position[1] + 40}">${esc(h)}</text><text class="p" x="${n.position[0] + 20}" y="${n.position[1] + 68}">${esc(p)}</text>` }).join('\n')}
${lines.join('')}
${real.map(n => { const w = wrap(n.name); return `<rect x="${n.position[0]}" y="${n.position[1]}" width="${W}" height="${H}" rx="10" fill="#fff" stroke="#4A5963" stroke-width="2"/>${w.map((t, i) => `<text class="n" text-anchor="middle" x="${n.position[0] + W / 2}" y="${n.position[1] + H / 2 + 5 + (i - (w.length - 1) / 2) * 19}">${esc(t)}</text>`).join('')}` }).join('\n')}
${labels.join('')}</svg>\n`
}
export const all = () => readdirSync(join(root, 'businesses')).filter(b => existsSync(join(root, 'businesses', b, 'canvas.json'))).map(b => canvas(b, json(join(root, 'businesses', b, 'settings.json')), json(join(root, 'businesses', b, 'canvas.json'))))
if (process.argv[1] === import.meta.filename) for (const f of all()) { writeFileSync(join(root, 'n8n', f.id + '.json'), JSON.stringify(f, null, 1) + '\n'); writeFileSync(join(root, 'n8n/pictures', f.id + '.svg'), picture(f)); console.log(`n8n/${f.id}.json  ${f.nodes.filter(n => !n.type.endsWith('stickyNote')).length} nodes`) }
