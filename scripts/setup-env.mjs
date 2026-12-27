// Creates .env with fresh random secrets. Never overwrites an existing one.
import { existsSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
const f = join(import.meta.dirname, '../.env'); const r = n => randomBytes(n).toString('hex')
if (existsSync(f)) console.log('.env is already there. Nothing changed.')
else { writeFileSync(f, `POSTGRES_PASSWORD=${r(16)}\nINTERNAL_KEY=${r(24)}\nSESSION_SECRET=${r(24)}\nN8N_ENCRYPTION_KEY=${r(24)}\nSTAFF_PASSWORD=${r(5)}\nTELEGRAM_BOT_TOKEN=\nTELEGRAM_CHAT_ID=\nWHATSAPP_NUMBER=\n`); console.log('Made .env. The staff password is in it, next to STAFF_PASSWORD.') }
