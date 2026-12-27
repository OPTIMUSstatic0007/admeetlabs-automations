const parts = (d, tz) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map(p => [p.type, p.value]))
/** The local calendar day, YYYY-MM-DD. */
export const localDay = (d, tz) => { const p = parts(d, tz); return `${p.year}-${p.month}-${p.day}` }
/** A local day and HH:MM as a real moment. */
export function at (day, hhmm, tz) {
  const guess = new Date(`${day}T${hhmm}:00Z`); const p = parts(guess, tz)
  return new Date(2 * guess - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`))
}
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10)
export const weekday = day => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(day + 'T00:00Z').getUTCDay()]
const loc = l => ({ hi: 'hi-IN', mr: 'mr-IN' }[l] || 'en-IN') + '-u-nu-latn'
export const showDay = (day, l) => new Intl.DateTimeFormat(loc(l), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(day + 'T00:00Z'))
export const showTime = (d, l, tz) => new Intl.DateTimeFormat(loc(l), { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(d)
