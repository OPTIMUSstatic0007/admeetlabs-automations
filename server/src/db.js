import pg from 'pg'
import { readFileSync, readdirSync } from 'node:fs'
pg.types.setTypeParser(1082, v => v) // keep dates as YYYY-MM-DD text
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 12 })
pool.on('error', e => console.error('database:', e.message))
export const q = (text, params) => pool.query(text, params)
export const close = () => pool.end()
export async function tx (fn) {
  const c = await pool.connect()
  try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r } catch (e) { await c.query('rollback').catch(() => {}); throw e } finally { c.release() }
}
/** One change at a time per business, so a tap, a timed job and a reset can never lock each other out. */
export const only = (c, businessId) => c.query('select pg_advisory_xact_lock(4502, hashtext($1))', [businessId])
const sql = name => readFileSync(new URL('../sql/' + name, import.meta.url), 'utf8')
export const migrate = () => tx(async c => {
  await c.query('select pg_advisory_xact_lock(4500)')
  if (!(await c.query(`select to_regclass('public.businesses') t`)).rows[0].t) await c.query(sql('001_init.sql'))
  for (const f of readdirSync(new URL('../sql/', import.meta.url)).filter(f => f.endsWith('.sql') && f > '002').sort()) await c.query(sql(f)) // safe to repeat
})
