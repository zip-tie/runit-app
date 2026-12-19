import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = fileURLToPath(new URL('..', import.meta.url))
const THEME_FILE = 'ui/styles/theme.css'

const COLOR_RE = /(#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\()/
const FONT_SIZE_RE = /\bfont-size\s*:\s*\d+(?:\.\d+)?(px|rem|em)\b|\bfont\s*:\s*\d+(?:\.\d+)?(px|rem|em)\b/
const THEME_SEL_RE = /\.theme-(light|dark)\b/

const walkFiles = (dir: string, out: string[] = []): string[] => {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name)
    if (ent.isDirectory()) walkFiles(full, out)
    else out.push(full)
  }
  return out
}

describe('theme tokens and CSS integrity', () => {
  const allFiles = walkFiles(SRC_ROOT)
  const cssFiles = allFiles.filter((f) => f.endsWith('.css'))
  const sourceFiles = allFiles.filter((f) => /\.(css|ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f))

  it('has no hardcoded colors, literal font-sizes, or .theme-* selectors outside theme.css', () => {
    const violations: string[] = []

    for (const file of cssFiles) {
      const rel = relative(SRC_ROOT, file).replaceAll('\\', '/')
      if (rel === THEME_FILE) continue
      const lines = readFileSync(file, 'utf8').split(/\r?\n/)
      lines.forEach((line, idx) => {
        if (line.includes('theme-raw')) return
        const code = line.replace(/\/\*.*?\*\//g, '')
        if (COLOR_RE.test(code)) violations.push(`${rel}:${idx + 1}: hardcoded color: ${line.trim()}`)
        if (FONT_SIZE_RE.test(code)) violations.push(`${rel}:${idx + 1}: literal font-size: ${line.trim()}`)
        if (THEME_SEL_RE.test(code)) violations.push(`${rel}:${idx + 1}: .theme-* outside theme.css: ${line.trim()}`)
      })
    }

    expect(violations).toEqual([])
  })

  it('defines every CSS custom property referenced without a fallback', () => {
    const defined = new Set<string>()
    for (const file of sourceFiles) {
      const text = readFileSync(file, 'utf8')
      for (const m of text.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) defined.add(m[1]!)
      for (const m of text.matchAll(/['"](--[a-zA-Z0-9-]+)['"](?:\s+as\s+string)?\s*\]?\s*:/g)) defined.add(m[1]!)
      for (const m of text.matchAll(/setProperty\(\s*['"](--[a-zA-Z0-9-]+)['"]/g)) defined.add(m[1]!)
    }

    const undefinedUses: string[] = []
    for (const file of cssFiles) {
      const rel = relative(SRC_ROOT, file).replaceAll('\\', '/')
      const lines = readFileSync(file, 'utf8').split(/\r?\n/)
      lines.forEach((line, idx) => {
        const code = line.replace(/\/\*.*?\*\//g, '')
        for (const m of code.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)\s*([,)])/g)) {
          if (m[2] === ')' && !defined.has(m[1]!)) {
            undefinedUses.push(`${rel}:${idx + 1}: undefined var(${m[1]})`)
          }
        }
      })
    }

    expect(undefinedUses).toEqual([])
  })
})
