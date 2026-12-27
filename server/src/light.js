// Runs the whole demo without Docker or n8n: a small local Postgres plus the server.
import EmbeddedPostgres from 'embedded-postgres'
import pg_ from 'pg'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
const { Client } = pg_
const dir = join(import.meta.dirname, '../../.pgdata'); const port = 5434; const password = process.env.POSTGRES_PASSWORD
if (!password) { console.error('Missing .env. Run: node scripts/setup-env.mjs'); process.exit(1) }
const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password, port, persistent: true, authMethod: 'scram-sha-256', initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'shared_buffers=16MB', '-c', 'listen_addresses=127.0.0.1'], onLog () {}, onError (m) { if (/FATAL|PANIC/.test(String(m))) console.error(String(m)) } })
process.env.DATABASE_URL = `postgres://postgres:${encodeURIComponent(password)}@127.0.0.1:${port}/postgres`; delete process.env.N8N_URL
// Closing the window can leave our database running, or still shutting down. Use it if it answers; if not, start it; try for 15 seconds.
async function answers () {
  const c = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 2000 }); c.on('error', () => {})
  try { await c.connect(); await c.query('select 1'); return true } catch { return false } finally { c.connection.stream.destroy() } // end() can wait forever if it never connected
}
// (Windows gives no program path for a dying process, so the command line is checked.)
// A hard stop can leave one helper of our own database behind, holding the port. Close only those: same program file, parent gone.
function clearOrphans () {
  if (process.platform !== 'win32') return
  const exe = join(import.meta.dirname, '../node_modules/@embedded-postgres/windows-x64/native/bin/postgres.exe').replace(/'/g, "''")
  const find = `$all=Get-CimInstance Win32_Process; $ids=@($all.ProcessId); $all | Where-Object { $_.Name -eq 'postgres.exe' -and $_.CommandLine -and $_.CommandLine.Replace('/','\\').Contains('${exe}') -and $_.CommandLine -match '--forkchild' -and $ids -notcontains $_.ParentProcessId } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`
  try { execFileSync('powershell', ['-NoProfile', '-Command', find], { stdio: 'ignore', timeout: 15000 }) } catch {}
}
if (!(await answers())) clearOrphans()
if (!existsSync(join(dir, 'PG_VERSION'))) await pg.initialise()
for (let i = 0; !(await answers()); i++) {
  if (i === 15) { console.error('The database did not start. Close other demo windows and try again.'); process.exit(1) }
  await pg.start().catch(() => new Promise(resolve => setTimeout(resolve, 1000)))
}
await import('./index.js')
