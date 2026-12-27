// Every file in this folder is a part a business can use. Its settings.json lists them in "parts".
import { readdirSync } from 'node:fs'
const parts = {}
for (const f of readdirSync(import.meta.dirname).filter(f => f.endsWith('.js') && f !== 'index.js')) parts[f.slice(0, -3)] = await import('./' + f)
export const partsOf = biz => (biz.settings.parts ?? []).map(p => parts[p]).filter(Boolean)
/** The part that answers the chat, or null for the booking chat. */
export const chatOf = biz => parts[biz.settings.chat]?.handle ?? null
export const allParts = () => Object.values(parts)
