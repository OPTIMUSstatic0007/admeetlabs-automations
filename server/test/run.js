// Starts a small temporary Postgres 17, runs the tests, removes it again.
import EmbeddedPostgres from 'embedded-postgres'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'admeet-pg-'))
const port = await new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)) }) }) // a free one, so two runs can go side by side
const db = new EmbeddedPostgres({ databaseDir: join(dir, 'd'), user: 'postgres', password: 'test', port, persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C', '--no-sync'],
  postgresFlags: ['-c', 'shared_buffers=16MB', '-c', 'fsync=off', '-c', 'max_connections=60', '-c', 'listen_addresses=127.0.0.1'],
  onLog () {}, onError (m) { if (/FATAL|PANIC/.test(String(m))) console.error(String(m)) } })
await db.initialise(); await db.start()
const want = process.argv.slice(2)
const files = readdirSync(import.meta.dirname).filter(f => f.endsWith('.test.js') && (!want.length || want.some(w => f.startsWith(w)))).map(f => join(import.meta.dirname, f))
const code = await new Promise(res => spawn(process.execPath, ['--test', '--test-concurrency=2', '--test-timeout=30000', '--test-reporter=' + new URL('./report.js', import.meta.url).href, '--test-reporter-destination=stdout', ...files],
  { stdio: 'inherit', env: { ...process.env, TEST_PG: `postgres://postgres:test@127.0.0.1:${port}/` } }).on('exit', res))
await db.stop(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
process.exit(code ?? 1)
