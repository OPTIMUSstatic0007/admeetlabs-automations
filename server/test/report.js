// Short summary: failures in full, then one line of totals.
export default async function * (src) {
  let ok = 0; let bad = 0
  for await (const e of src) {
    if (e.data?.details?.type === 'suite' ) continue
    const file = (e.data?.name || '').endsWith('.test.js')
    if (e.type === 'test:pass' && !file) ok++
    if (e.type === 'test:fail') { bad++; const c = e.data.details.error.cause ?? e.data.details.error; yield `\nFAIL ${e.data.name}\n  ${String(c?.stack ?? c).split('\n').slice(0, 9).join('\n  ')}\n` }
  }
  yield `\n${ok} passed, ${bad} failed\n`
}
