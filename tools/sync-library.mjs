// Puts the packages that runit-esp built (tools/package/package.py library, into dist/library) into public/library/ with their
// index, so the app has them with no network: src/app/library/libraryStore.ts. Beside them drivers.json: the C of the drivers in
// the firmware, which the library shows as it does a package's.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const same = (a, b) => existsSync(b) && readFileSync(a).equals(readFileSync(b))

/** The C of a driver in the firmware by device type, from the files of components/devices/ by path: the driver first, its headers after. */
export const driversOf = (files) => {
  const paths = Object.keys(files)
  const drivers = {}
  for (const path of paths.filter((p) => /(^|\/)device_[^/]+\.json$/.test(p))) {
    const folder = dirname(path)
    const main = `${basename(folder)}.c`
    const own = paths.filter((p) => p.startsWith(`${folder}/`) && /\.[ch]$/.test(p) && !p.startsWith(`${folder}/host_test/`)).map((p) => p.slice(folder.length + 1))
    const rank = (name) => (name === main ? 0 : name.includes('/') ? 2 : 1)
    own.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    drivers[JSON.parse(files[path]).id] = Object.fromEntries(own.map((name) => [name, files[`${folder}/${name}`]]))
  }
  return drivers
}

const driversIn = (espDir) => {
  const from = join(espDir, 'components', 'devices')
  const names = readdirSync(from, { recursive: true }).map((name) => name.replaceAll('\\', '/')).filter((name) => /\.[ch]$|(^|\/)device_[^/]+\.json$/.test(name))
  return driversOf(Object.fromEntries(names.map((name) => [name, readFileSync(join(from, name), 'utf8').replaceAll('\r\n', '\n')])))
}

const put = (target, text) => { if (!existsSync(target) || readFileSync(target, 'utf8') !== text) writeFileSync(target, text) }

export function syncLibrary(appDir, espDir) {
  const from = join(espDir, 'dist', 'library')
  const to = join(appDir, 'public', 'library')
  const index = join(from, 'library.json')
  mkdirSync(to, { recursive: true })
  const packages = existsSync(index) ? JSON.parse(readFileSync(index, 'utf8')).packages : []
  const kept = new Set(['library.json', 'drivers.json'])
  for (const { file } of packages) {
    kept.add(file)
    if (!same(join(from, file), join(to, file))) copyFileSync(join(from, file), join(to, file))
  }
  for (const name of readdirSync(to)) if (!kept.has(name)) rmSync(join(to, name))
  put(join(to, 'library.json'), `${JSON.stringify({ packages }, null, 2)}\n`)
  put(join(to, 'drivers.json'), JSON.stringify(driversIn(espDir)))
  console.log(`library: ${packages.length > 0 ? `${packages.length} packages` : 'none built yet'}`)
}
