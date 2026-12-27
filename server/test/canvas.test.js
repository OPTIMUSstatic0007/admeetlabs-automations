import test from 'node:test'; import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { all } = await import('../../scripts/make-flows.mjs'); const flows = all()
for (const f of flows) {
  const real = f.nodes.filter(n => !n.type.endsWith('stickyNote'))
  test(`${f.id}: the saved canvas is up to date`, () => assert.deepEqual(JSON.parse(readFileSync(new URL(`../../n8n/${f.id}.json`, import.meta.url), 'utf8')), JSON.parse(JSON.stringify(f))))
  test(`${f.id}: every node is joined into one picture`, () => {
    const near = Object.fromEntries(real.map(n => [n.name, []])); for (const [from, c] of Object.entries(f.connections)) for (const out of c.main) for (const to of out) { assert.ok(near[from] && near[to.node], `${from} > ${to.node}`); near[from].push(to.node); near[to.node].push(from) }
    const seen = new Set([real[0].name]); for (const n of seen) for (const m of near[n]) seen.add(m); assert.equal(seen.size, real.length)
  })
  test(`${f.id}: four entrances the server calls, and one line per choice`, () => {
    assert.deepEqual(real.filter(n => n.type.endsWith('webhook')).map(n => n.parameters.path).sort(), ['alert', 'due', 'message', 'staff'].map(e => `${f.id}-${e}`))
    for (const n of real.filter(n => n.type.endsWith('switch'))) assert.ok(f.connections[n.name].main.length >= n.parameters.rules.values.length)
  })
}
test('the staff buttons that send something each have a path', async () => {
  const { partsOf } = await import('../src/flows/index.js'); const silent = new Set(['walkin', 'open', 'followup', 'paid', 'seat', 'noshow', 'left', 'create', 'due', 'accept', 'decline'])
  for (const f of flows) { const plan = JSON.parse(readFileSync(new URL(`../../businesses/${f.id}/canvas.json`, import.meta.url), 'utf8')); const settings = JSON.parse(readFileSync(new URL(`../../businesses/${f.id}/settings.json`, import.meta.url), 'utf8')); const has = plan.staff.map(p => p.when)
    for (const p of partsOf({ settings })) for (const a of Object.keys(p.actions ?? {})) if (!silent.has(a)) assert.ok(has.includes(a), `${f.id}: ${a}`) }
})
