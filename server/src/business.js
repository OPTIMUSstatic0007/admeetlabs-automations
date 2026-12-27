import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { q } from './db.js'
const root = () => process.env.BUSINESSES_DIR || join(import.meta.dirname, '../../businesses')
const json = (id, f) => JSON.parse(readFileSync(join(root(), id, f), 'utf8'))
// words shared by all businesses, then the business's own on top
function textsOf (id) {
  const own = json(id, 'texts.json'); const shared = existsSync(join(root(), '_shared/texts.json')) ? json('_shared', 'texts.json') : {}
  return Object.fromEntries(Object.keys(own).map(l => [l, { ...shared[l], ...own[l] }]))
}
/** Copies every folder in businesses/ into the database. */
export async function syncBusinesses () {
  for (const id of readdirSync(root()).filter(d => !d.startsWith('_') && existsSync(join(root(), d, 'settings.json')))) {
    await q('insert into businesses values ($1,$2,$3) on conflict (id) do update set settings=excluded.settings, texts=excluded.texts', [id, json(id, 'settings.json'), textsOf(id)])
  }
}
export const loadSeed = id => existsSync(join(root(), id, 'seed.json')) ? json(id, 'seed.json') : { waitlist: [], bookings: [] }
export async function loadBusiness (id, c = { query: q }) {
  return (await c.query('select id, settings, texts from businesses where id=$1', [id])).rows[0] ?? null
}
