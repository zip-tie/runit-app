// Syncs built ESP-IDF firmware images from runit-esp (build/ for esp32s3, build_esp32/ for esp32) into
// public/firmware/ with a manifest.json so the app's First flash screen can flash boards directly over USB.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const TARGETS = [
  { id: 'esp32s3', dir: 'build', chip: 'ESP32-S3', label: 'ESP32-S3 (runIT board / DevKit S3)' },
  { id: 'esp32', dir: 'build_esp32', chip: 'ESP32', label: 'ESP32 (WROVER-KIT v4.1 / DevKit)' },
]

function gitShortRev(cwd) {
  try {
    return execFileSync('git', ['-C', cwd, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return undefined
  }
}

function sameFile(src, dst) {
  if (!existsSync(dst)) return false
  const a = statSync(src)
  const b = statSync(dst)
  if (a.size !== b.size) return false
  return readFileSync(src).equals(readFileSync(dst))
}

export function syncFirmware(appDir, espDir) {
  const outRoot = join(appDir, 'public', 'firmware')
  mkdirSync(outRoot, { recursive: true })

  const gitRev = gitShortRev(espDir)
  const images = []
  const keptDirs = new Set()

  for (const target of TARGETS) {
    const buildDir = join(espDir, target.dir)
    const argsPath = join(buildDir, 'flasher_args.json')
    if (!existsSync(argsPath)) continue

    let args
    try {
      args = JSON.parse(readFileSync(argsPath, 'utf8'))
    } catch {
      continue
    }
    const flashFiles = args.flash_files ?? {}
    const entries = Object.entries(flashFiles)
      .map(([offsetStr, relPath]) => ({ address: Number.parseInt(offsetStr, 16), relPath: String(relPath) }))
      .filter((e) => Number.isFinite(e.address))
      .sort((a, b) => a.address - b.address)

    if (entries.length === 0) continue
    if (!entries.every((e) => existsSync(join(buildDir, e.relPath)))) continue

    const targetDir = join(outRoot, target.id)
    mkdirSync(targetDir, { recursive: true })
    keptDirs.add(target.id)

    const parts = []
    let totalBytes = 0
    let newestMs = 0
    for (const entry of entries) {
      const src = join(buildDir, entry.relPath)
      const fileName = basename(entry.relPath)
      const dst = join(targetDir, fileName)
      if (!sameFile(src, dst)) copyFileSync(src, dst)
      const st = statSync(src)
      totalBytes += st.size
      if (st.mtimeMs > newestMs) newestMs = st.mtimeMs
      parts.push({
        address: entry.address,
        file: `${target.id}/${fileName}`,
        name: fileName,
        size: st.size,
      })
    }

    const fsSettings = args.flash_settings ?? {}
    // The firmware itself, which an update over the link sends (src/backend/session/update.ts).
    const appPart = parts.find((p) => p.address === Number.parseInt(args.app?.offset ?? '', 16))
    images.push({
      id: target.id,
      chip: target.chip,
      label: target.label,
      builtAt: newestMs > 0 ? new Date(newestMs).toISOString() : undefined,
      ...(gitRev ? { gitRev } : {}),
      flashMode: fsSettings.flash_mode ?? 'dio',
      flashFreq: fsSettings.flash_freq ?? '80m',
      flashSize: fsSettings.flash_size ?? 'keep',
      totalBytes,
      ...(appPart ? { app: appPart.file } : {}),
      parts,
    })
  }

  for (const target of TARGETS) {
    const targetDir = join(outRoot, target.id)
    if (!keptDirs.has(target.id) && existsSync(targetDir)) {
      rmSync(targetDir, { recursive: true, force: true })
    }
  }

  const manifest = { images }
  const manifestPath = join(outRoot, 'manifest.json')
  const nextJson = JSON.stringify(manifest, null, 2) + '\n'
  if (!existsSync(manifestPath) || readFileSync(manifestPath, 'utf8') !== nextJson) {
    writeFileSync(manifestPath, nextJson, 'utf8')
  }
  const summary = images.length > 0
    ? images.map((im) => `${im.id} (${(im.totalBytes / 1024).toFixed(0)} KB)`).join(', ')
    : 'none built yet'
  console.log(`firmware images: ${summary}`)
}
