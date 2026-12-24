import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { LucideIcon } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { bundledEnums, bundledServiceCatalog, createDeviceCall, deviceCall, encodeFields } from '@backend'
import { createEngine } from '@engine'
import { bundledBoard } from '../app/devices/boardDescriptor'
import { bundledProfiles } from '../app/devices/profileLibrary'
import { asProfile, parseProfile } from '../app/project/projectFile'
import { WIDGET_KINDS } from '../app/screens/screens'
import widgetsJson from '../app/ui-specs/widgets.json'
import workspaceJson from '../app/ui-specs/workspace.json'
import expressionSyntaxJson from '../engine/expression/expression_syntax.json'
import { resolveIcon } from '../ui/framework/iconRegistry'

const APP_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const PROFILES_DIR = join(APP_ROOT, 'profiles')

const MISSING_ICON = (() => null) as unknown as LucideIcon
const assertIcon = (name: string | undefined, where: string) => {
  expect(name, `${where}: missing icon name`).toBeTruthy()
  expect(resolveIcon(name, MISSING_ICON), `${where}: unknown icon '${name}'`).not.toBe(MISSING_ICON)
}

const VALID_LAYOUT_KINDS = new Set([
  'stack',
  'grid',
  'section',
  'card',
  'disclosure',
  'note',
  'kv',
  'form',
  'slot',
])

const CONTAINER_KINDS = new Set(['stack', 'grid', 'section', 'card', 'disclosure'])

describe('JSON integrity', () => {
  const catalog = bundledServiceCatalog()
  const enums = bundledEnums()
  const engine = createEngine()

  describe('profiles/*.runit-board.json', () => {
    const profileFiles = readdirSync(PROFILES_DIR)
      .filter((name) => name.endsWith('.runit-board.json'))
      .sort()

    it('contains at least one board profile', () => {
      expect(profileFiles.length).toBeGreaterThan(0)
    })

    for (const file of profileFiles) {
      it(`${file} matches the profile format, profile purity and firmware descriptors`, () => {
        const raw = readFileSync(join(PROFILES_DIR, file), 'utf8')
        const parsed = parseProfile(raw)
        expect(parsed.ok, parsed.ok ? '' : `${file}: ${parsed.error}`).toBe(true)
        if (!parsed.ok) return

        expect(parsed.problems, `${file}: profile problems`).toEqual([])
        const { profile } = parsed
        expect(asProfile(profile), `${file}: contains non-profile runtime fields`).toBe(profile)

        const deviceIds = new Set<number>()
        for (const d of profile.devices) {
          expect(Number.isInteger(d.id) && d.id >= 0 && d.id <= 255, `${file}: invalid device id ${d.id}`).toBe(true)
          expect(deviceIds.has(d.id), `${file}: duplicate device id ${d.id}`).toBe(false)
          deviceIds.add(d.id)

          const deviceType = catalog.device(d.type)
          expect(deviceType, `${file}: unknown device type '${d.type}'`).toBeDefined()

          if (!deviceType.builtin) {
            expect(
              () => createDeviceCall(catalog, d.id, d.type, d.config),
              `${file}: device ${d.id} (${d.type}) config failed encoding`,
            ).not.toThrow()
          } else if (deviceType.config && d.config && Object.keys(d.config).length > 0) {
            expect(
              () => encodeFields(deviceType.config!, d.config),
              `${file}: builtin device ${d.id} (${d.type}) config failed encoding`,
            ).not.toThrow()
          }

          for (const [i, step] of (d.defaults ?? []).entries()) {
            if (step.kind !== 'device') continue
            const entry = catalog.contracts.get(step.contract) ?? catalog.devices.get(step.contract)
            expect(entry, `${file}: device ${d.id} default[${i}] unknown contract '${step.contract}'`).toBeDefined()
            const def = catalog.command(entry!, step.command)
            const side = def.read && def.write ? 'write' : undefined
            expect(
              () => deviceCall(catalog, step.device, step.contract, step.command, step.args, side),
              `${file}: device ${d.id} default[${i}] (${step.contract} ${step.command}) failed validation`,
            ).not.toThrow()
          }
        }

        for (const alias of profile.pinAliases) {
          expect(deviceIds.has(alias.device), `${file}: pinAlias references missing device ${alias.device}`).toBe(true)
        }
        for (const reserved of profile.reservedPins ?? []) {
          expect(deviceIds.has(reserved.device), `${file}: reservedPin references missing device ${reserved.device}`).toBe(true)
        }
      })
    }

    // The ESP32-S3 firmware needs octal PSRAM: GPIO 26..32 are the flash's and the memory's bus, 33..37 the octal memory's other lines.
    // 43 and 44 are the console's UART0, which the firmware reserves.
    it.each([
      ['runit-board-r1.runit-board.json', 'pcb'],
      ['esp32s3-devkit.runit-board.json', 'devkit'],
    ])('%s reserves the pins of the flash, the octal PSRAM and the console', (file, kind) => {
      const parsed = parseProfile(readFileSync(join(PROFILES_DIR, file), 'utf8'))
      if (!parsed.ok) throw new Error(parsed.error)
      const firmwarePins = [26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 43, 44]

      const inProfile = (parsed.profile.reservedPins ?? []).filter((r) => r.device === 0).map((r) => r.pin)
      const inBoard = bundledBoard(kind).reservedPins.filter((r) => r.device === 0).map((r) => r.pin)

      expect(inProfile).toEqual(expect.arrayContaining(firmwarePins))
      expect(inBoard).toEqual(expect.arrayContaining(firmwarePins))
    })

    it('runIT PCB r1 leaves the pins of its SPI header free, and SPI2 has them as a preset', () => {
      const parsed = parseProfile(readFileSync(join(PROFILES_DIR, 'runit-board-r1.runit-board.json'), 'utf8'))
      if (!parsed.ok) throw new Error(parsed.error)

      const buses = [...parsed.profile.devices.map((d) => d.type), ...bundledBoard('pcb').devices.map((d) => d.descriptor)].filter((type) => type.endsWith('_spi'))
      const preset = catalog.device('esp32s3_spi').presets?.find((p) => p.values.host === 2)

      expect(buses).toEqual([])
      expect(preset?.values).toMatchObject({ sclk: { device: 0, pin: 12 }, mosi: { device: 0, pin: 11 }, miso: { device: 0, pin: 13 } })
    })
  })

  describe('src/app/ui-specs/widgets.json', () => {
    it('matches WIDGET_KINDS and firmware screen enums', () => {
      expect(widgetsJson.schemaVersion).toBe(1)
      expect(widgetsJson.kind).toBe('ui-widgets')
      expect(widgetsJson.maxLevels).toBeGreaterThanOrEqual(1)
      expect(widgetsJson.defaultRange.min).toBeLessThan(widgetsJson.defaultRange.max)

      const typeMembers = new Set(enums.sys_screen_type_e!.members.map((m) => m.name))
      const propMembers = new Set(enums.sys_screen_prop_e!.members.map((m) => m.name))

      const widgetKeys = Object.keys(widgetsJson.widgets)
      expect([...widgetKeys].sort()).toEqual([...WIDGET_KINDS].sort())
      for (const key of widgetKeys) {
        expect(typeMembers.has(`SYS_SCREEN_TYPE_${key.toUpperCase()}`), `missing enum for widget '${key}'`).toBe(true)
      }

      const validKinds = new Set(['screen', ...widgetKeys])
      for (const [lookKey, spec] of Object.entries(widgetsJson.look)) {
        expect(propMembers.has(`SYS_SCREEN_PROP_${spec.prop}`), `look.${lookKey}: unknown prop ${spec.prop}`).toBe(true)
        for (const kind of spec.kinds) {
          expect(validKinds.has(kind), `look.${lookKey}: unknown kind '${kind}'`).toBe(true)
        }
      }

      for (const [shapeKey, prop] of Object.entries(widgetsJson.shape)) {
        expect(propMembers.has(`SYS_SCREEN_PROP_${prop}`), `shape.${shapeKey}: unknown prop ${prop}`).toBe(true)
      }

      for (const [bindKey, prop] of Object.entries(widgetsJson.bindProps)) {
        expect(propMembers.has(`SYS_SCREEN_PROP_${prop}`), `bindProps.${bindKey}: unknown prop ${prop}`).toBe(true)
      }
    })
  })

  describe('src/app/ui-specs/workspace.json', () => {
    it('has valid views, unique tabs, known icons and valid layout trees', () => {
      expect(workspaceJson.schemaVersion).toBe(1)
      expect(workspaceJson.kind).toBe('ui-workspace')

      const viewNames = new Set<string>()
      for (const view of workspaceJson.views) {
        expect(view.name.trim().length).toBeGreaterThan(0)
        expect(viewNames.has(view.name), `duplicate view '${view.name}'`).toBe(false)
        viewNames.add(view.name)
        assertIcon(view.icon, `view.${view.name}`)
      }

      const tabIds = new Set<string>()
      for (const [group, tabs] of Object.entries(workspaceJson.projectTabs)) {
        for (const tab of tabs) {
          expect(tab.id.trim().length).toBeGreaterThan(0)
          expect(tabIds.has(tab.id), `duplicate tab id '${tab.id}' in ${group}`).toBe(false)
          tabIds.add(tab.id)
          assertIcon(tab.icon, `projectTabs.${group}.${tab.id}`)
        }
      }

      const walkNode = (node: Record<string, unknown>, path: string) => {
        const kind = node.kind
        expect(typeof kind === 'string' && VALID_LAYOUT_KINDS.has(kind), `${path}: invalid node kind '${String(kind)}'`).toBe(true)

        if (node.icon !== undefined) {
          assertIcon(node.icon as string, `${path}.icon`)
        }
        if (CONTAINER_KINDS.has(kind as string)) {
          expect(Array.isArray(node.children), `${path}: '${String(kind)}' requires children array`).toBe(true)
          for (const [idx, child] of (node.children as Record<string, unknown>[]).entries()) {
            walkNode(child, `${path}.children[${idx}]`)
          }
        } else if (kind === 'note') {
          expect(typeof node.text, `${path}: note requires string text`).toBe('string')
        } else if (kind === 'slot') {
          expect(typeof node.id === 'string' && node.id.length > 0, `${path}: slot requires non-empty id`).toBe(true)
        } else if (kind === 'kv') {
          expect(Array.isArray(node.rows), `${path}: kv requires rows array`).toBe(true)
        } else if (kind === 'form') {
          expect(Array.isArray(node.fields), `${path}: form requires fields array`).toBe(true)
        }
      }

      const walkScreen = (entry: unknown, path: string) => {
        if (Array.isArray(entry)) {
          for (const [idx, node] of entry.entries()) {
            walkNode(node as Record<string, unknown>, `${path}[${idx}]`)
          }
        } else if (entry && typeof entry === 'object') {
          for (const [subKey, subVal] of Object.entries(entry)) {
            walkScreen(subVal, `${path}.${subKey}`)
          }
        } else {
          expect.fail(`${path} must be a layout node array or nested screen map`)
        }
      }

      for (const [screenName, entry] of Object.entries(workspaceJson.screens)) {
        walkScreen(entry, `screens.${screenName}`)
      }
    })
  })

  describe('src/engine/expression/expression_syntax.json', () => {
    it('references only valid firmware opcodes and orders symbols so longer prefixes match first', () => {
      expect(expressionSyntaxJson.schemaVersion).toBe(1)
      expect(expressionSyntaxJson.kind).toBe('expression-syntax')

      const floatOpcodes = engine.expression('expr')!.context.opcodes
      const bitOpcodes = engine.expression('expr_bit')!.context.opcodes

      for (const op of expressionSyntaxJson.plumbing) {
        expect(floatOpcodes.has(op), `plumbing opcode '${op}' missing from expr`).toBe(true)
        expect(bitOpcodes.has(op), `plumbing opcode '${op}' missing from expr_bit`).toBe(true)
      }

      const flavors = [
        ['float', expressionSyntaxJson.flavors.float, floatOpcodes] as const,
        ['bit', expressionSyntaxJson.flavors.bit, bitOpcodes] as const,
      ]
      for (const [name, flavor, opcodes] of flavors) {
        for (const level of flavor.binary) {
          for (const [symbol, op] of level) {
            expect(symbol && symbol.length > 0).toBeTruthy()
            expect(op !== undefined && opcodes.has(op), `flavors.${name}.binary '${String(symbol)}' -> unknown opcode '${String(op)}'`).toBe(true)
          }
        }
        for (const [symbol, op] of Object.entries(flavor.unary)) {
          expect(opcodes.has(op), `flavors.${name}.unary '${symbol}' -> unknown opcode '${op}'`).toBe(true)
        }
        if ('power' in flavor && flavor.power) {
          const [symbol, op] = flavor.power
          expect(symbol && symbol.length > 0).toBeTruthy()
          expect(op !== undefined && opcodes.has(op), `flavors.${name}.power -> unknown opcode '${String(op)}'`).toBe(true)
        }
        for (const [fnName, op] of Object.entries(flavor.names)) {
          expect(opcodes.has(op), `flavors.${name}.names '${fnName}' -> unknown opcode '${op}'`).toBe(true)
        }
      }

      const symbols = expressionSyntaxJson.symbols
      for (let i = 0; i < symbols.length; i++) {
        const s = symbols[i]!
        expect(s.length, `symbols[${i}] is empty`).toBeGreaterThan(0)
        for (let j = i + 1; j < symbols.length; j++) {
          const later = symbols[j]!
          expect(
            later.startsWith(s) && later.length > s.length,
            `symbols[${i}] ('${s}') shadows longer symbol[${j}] ('${later}')`,
          ).toBe(false)
        }
      }
    })
  })

  describe('bundled board profiles', () => {
    it('loads every boards/board*.json profile cleanly with valid device types', () => {
      const profiles = bundledProfiles(catalog)
      expect(profiles.length).toBeGreaterThan(0)

      for (const entry of profiles) {
        expect(asProfile(entry.project), `${entry.id}: not a pure profile`).toBe(entry.project)
        for (const d of entry.project.devices) {
          expect(catalog.device(d.type), `${entry.id}: unknown device type '${d.type}'`).toBeDefined()
        }
      }
    })
  })
})
