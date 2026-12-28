// `npm run sync` (and before dev, build, typecheck and the app scripts): the firmware's descriptor tools
// (runit-esp/tools/descriptors) build their bundle into generated/, with the board profiles of boards/. The bundle is made
// here, never kept in git. runit-esp is the sibling checkout (the runit-project superproject), or RUNIT_ESP.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { syncDocs } from './sync-docs.mjs'
import { syncFirmware } from './sync-firmware.mjs'
import { syncLibrary } from './sync-library.mjs'

const app = fileURLToPath(new URL('..', import.meta.url))
const esp = resolve(process.env.RUNIT_ESP ?? join(app, '..', 'runit-esp'))
const tools = join(esp, 'tools', 'descriptors')
if (!existsSync(join(tools, 'sync.py'))) {
  console.error(`sync: ${tools} not found. Check out runit-esp next to runit-app, or set RUNIT_ESP to its folder.`)
  process.exit(1)
}

// The firmware's runners pick its Python (PYTHON, its .venv, the active virtualenv, the first one with jsonschema).
const options = ['--out', join(app, 'generated'), '--boards', join(app, 'boards'), ...process.argv.slice(2)]
const run = process.platform === 'win32'
  ? spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(tools, 'sync.ps1'), ...options], { stdio: 'inherit' })
  : spawnSync('sh', [join(tools, 'sync.sh'), ...options], { stdio: 'inherit' })
if (run.error) console.error(`sync: ${run.error.message}`)
if ((run.status ?? 1) !== 0) process.exit(run.status ?? 1)
syncFirmware(app, esp)
syncLibrary(app, esp)
syncDocs(app)
process.exit(0)
