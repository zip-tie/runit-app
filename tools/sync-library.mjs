// Puts the packages that runit-esp built (tools/package/package.py library, into dist/library) into public/library/ with their
// index, so the app has them with no network: src/app/library/libraryStore.ts.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const same = (a, b) => existsSync(b) && readFileSync(a).equals(readFileSync(b))

export function syncLibrary(appDir, espDir) {
  const from = join(espDir, 'dist', 'library')
  const to = join(appDir, 'public', 'library')
  const index = join(from, 'library.json')
  mkdirSync(to, { recursive: true })
  const packages = existsSync(index) ? JSON.parse(readFileSync(index, 'utf8')).packages : []
  const kept = new Set(['library.json'])
  for (const { file } of packages) {
    kept.add(file)
    if (!same(join(from, file), join(to, file))) copyFileSync(join(from, file), join(to, file))
  }
  for (const name of readdirSync(to)) if (!kept.has(name)) rmSync(join(to, name))
  const text = `${JSON.stringify({ packages }, null, 2)}\n`
  const target = join(to, 'library.json')
  if (!existsSync(target) || readFileSync(target, 'utf8') !== text) writeFileSync(target, text)
  console.log(`library: ${packages.length > 0 ? `${packages.length} packages` : 'none built yet'}`)
}
