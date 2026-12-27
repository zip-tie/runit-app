import enumsJson from '@generated/common/enums.json'
import errorsJson from '@generated/common/errors.json'
import guidesJson from '@generated/common/guides.json'
import limitsJson from '@generated/common/limits.json'
import packagesJson from '@generated/common/packages.json'
import { getFirmware, setEngineBundle } from '@engine/generated'
import type { EnumTables, FirmwareSpec, GeneratedLimits, VmContract } from '@engine/generated'
import type { GeneratedInput } from '@engine/catalog/fromGenerated'
import type { DescriptorFile } from './catalog/services'

/*
 * Central runtime descriptor bundle for `runit-app`.
 *
 * By default every descriptor (enums, limits, firmware, errors, services, contracts, devices, providers, blocks, simulation, boards)
 * comes synchronously from Vite's `@generated/` bundle. Calling `setRuntimeBundle()` — or `initRuntimeBundle()` before
 * React mounts — swaps in an external `descriptors/` folder (e.g. via Electron IPC `descriptors:load` when
 * `RUNIT_DESCRIPTORS_DIR` or a sibling `descriptors/` folder is present) so descriptors can be updated without rebuilding.
 */

/** A package as its author describes it (runit-package.json), with the device types it brings. */
export interface PackageAbout {
  readonly name: string
  readonly version: string
  readonly license: string
  readonly summary?: string
  readonly tags?: readonly string[]
  readonly url?: string
  readonly devices: readonly string[]
}

export interface RuntimeBundlePayload {
  readonly source: string
  readonly enums?: { readonly enums: EnumTables }
  readonly limits?: GeneratedLimits
  readonly firmware?: FirmwareSpec
  readonly errors?: unknown
  readonly services?: readonly DescriptorFile[]
  readonly contracts?: readonly DescriptorFile[]
  readonly devices?: readonly DescriptorFile[]
  readonly providers?: readonly DescriptorFile[]
  readonly blocks?: readonly DescriptorFile[]
  readonly simulation?: readonly DescriptorFile[]
  readonly parts?: readonly DescriptorFile[]
  readonly guides?: Readonly<Record<string, string>>
  readonly packages?: readonly PackageAbout[]
  readonly boards?: Readonly<Record<string, unknown>>
}

export interface ActiveBundle {
  readonly source: string
  readonly enums: EnumTables
  readonly limits: GeneratedLimits
  readonly firmware: FirmwareSpec
  readonly errors: unknown
  readonly services: readonly DescriptorFile[]
  readonly contracts: readonly DescriptorFile[]
  readonly devices: readonly DescriptorFile[]
  readonly providers: readonly DescriptorFile[]
  readonly blocks: readonly DescriptorFile[]
  /** How the simulated board's hardware is shown (sim/simDevices.ts). */
  readonly simulation: readonly DescriptorFile[]
  /** How a device type looks on the canvas (app/wiring/partLibrary.ts). */
  readonly parts: readonly DescriptorFile[]
  /** The page of a device type, by its id: HTML that is shown only cleaned. */
  readonly guides: Readonly<Record<string, string>>
  /** The device types that are not in the firmware: each package puts its own on the board. */
  readonly packages: readonly PackageAbout[]
  readonly boards: Readonly<Record<string, unknown>>
}

const descriptorFiles = (modules: Record<string, unknown>): DescriptorFile[] =>
  Object.keys(modules)
    .sort()
    .map((path) => ({ source: path.replace(/^.*\/generated\//, 'generated/'), json: modules[path] }))

const boardFiles = (modules: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const [path, json] of Object.entries(modules)) {
    const file = path.split('/').pop() ?? path
    out[file] = json
  }
  return out
}

const listeners = new Set<() => void>()

let activeBundle: ActiveBundle = {
  source: 'bundled',
  enums: (enumsJson as unknown as { enums: EnumTables }).enums,
  limits: limitsJson as unknown as GeneratedLimits,
  firmware: getFirmware(),
  errors: errorsJson,
  services: descriptorFiles(import.meta.glob('@generated/services/contract_*.json', { eager: true, import: 'default' })),
  contracts: descriptorFiles(import.meta.glob('@generated/contracts/contract_*.json', { eager: true, import: 'default' })),
  devices: descriptorFiles(import.meta.glob('@generated/devices/device_*.json', { eager: true, import: 'default' })),
  providers: descriptorFiles(import.meta.glob('@generated/providers/provider_*.json', { eager: true, import: 'default' })),
  blocks: descriptorFiles(import.meta.glob('@generated/blocks/block_*.json', { eager: true, import: 'default' })),
  simulation: descriptorFiles(import.meta.glob('@generated/simulation/sim_*.json', { eager: true, import: 'default' })),
  parts: descriptorFiles(import.meta.glob('@generated/parts/part_*.json', { eager: true, import: 'default' })),
  guides: guidesJson.guides,
  packages: packagesJson.packages,
  boards: boardFiles(import.meta.glob('@generated/common/board*.json', { eager: true, import: 'default' })),
}

/** The active descriptor bundle (bundled `@generated/` by default, or the runtime override). */
export const getRuntimeBundle = (): ActiveBundle => activeBundle

/** Subscribes to bundle swaps (used by `definitions.ts` to invalidate cached catalogs). */
export const onRuntimeBundleChange = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Replaces the active descriptor bundle at runtime and updates the engine bundle in lockstep. */
export const setRuntimeBundle = (payload: RuntimeBundlePayload): void => {
  const enums = payload.enums?.enums ?? activeBundle.enums
  const limits = payload.limits ?? activeBundle.limits
  const firmware = payload.firmware ?? activeBundle.firmware
  const services = payload.services ?? activeBundle.services
  const contracts = payload.contracts ?? activeBundle.contracts
  const devices = payload.devices ?? activeBundle.devices
  const providers = payload.providers ?? activeBundle.providers
  const blocks = payload.blocks ?? activeBundle.blocks
  const simulation = payload.simulation ?? activeBundle.simulation
  const parts = payload.parts ?? activeBundle.parts
  const guides = payload.guides ?? activeBundle.guides
  const packages = payload.packages ?? activeBundle.packages
  const boards = payload.boards ?? activeBundle.boards
  const errors = payload.errors ?? activeBundle.errors

  activeBundle = { source: payload.source, enums, limits, firmware, errors, services, contracts, devices, providers, blocks, simulation, parts, guides, packages, boards }

  const vmService = services.find((s) => s.source.endsWith('contract_vm.json'))
  setEngineBundle({
    enums,
    limits,
    firmware,
    ...(vmService ? { vmContract: vmService.json as VmContract } : {}),
    blocks: blocks.map((b) => b.json as GeneratedInput['blocks'][number]),
    contracts: contracts.map((c) => c.json as GeneratedInput['contracts'][number]),
    devices: devices.map((d) => d.json as GeneratedInput['devices'][number]),
  })

  for (const listener of listeners) listener()
}

/**
 * Loads an external descriptor bundle if the host environment provides one (Electron `window.runitDesktop.descriptors.load()`).
 * Safe to call unconditionally before mounting React: returns false and keeps the bundled JSONs when no override exists.
 */
export const initRuntimeBundle = async (): Promise<boolean> => {
  const loader = (globalThis as { runitDesktop?: { descriptors?: { load(): Promise<RuntimeBundlePayload | null> } } }).runitDesktop?.descriptors
  if (!loader) return false
  try {
    const external = await loader.load()
    if (!external) return false
    setRuntimeBundle(external)
    return true
  } catch (err) {
    console.warn('Failed to load external descriptor bundle, falling back to bundled descriptors:', err)
    return false
  }
}

const streamTransform = async (bytes: Uint8Array, transform: CompressionStream | DecompressionStream): Promise<Uint8Array> => {
  const writer = transform.writable.getWriter()
  const writeAll = (async () => {
    try {
      await writer.write(bytes as unknown as BufferSource)
      await writer.close()
    } catch (err) {
      await writer.abort(err).catch(() => undefined)
      throw err
    }
  })()
  const readAll = (async () => {
    const chunks: Uint8Array[] = []
    const reader = transform.readable.getReader()
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      total += value.byteLength
    }
    const out = new Uint8Array(total)
    let off = 0
    for (const c of chunks) { out.set(c, off); off += c.byteLength }
    return out
  })()
  const [, out] = await Promise.all([writeAll, readAll])
  return out
}

const stripSchema = (doc: unknown): unknown => {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return doc
  const copy = { ...(doc as Record<string, unknown>) }
  delete copy.$schema
  return copy
}

/**
 * Serializes the active app-side descriptor bundle into one compact gzip blob (~100 KB) for sharing or hot-reloading
 * without rebuilding the app. Project files stored on the board (1.5–2 MB budget) hold only compact settings/data — never
 * these descriptors — and the app reconstructs the full UI from them on load.
 */
export const packRuntimeBundle = async (bundle: ActiveBundle = activeBundle): Promise<Uint8Array> => {
  const docs: Record<string, unknown> = {
    'common/enums.json': { enums: bundle.enums },
    'common/limits.json': stripSchema(bundle.limits),
    'common/firmware.json': stripSchema(bundle.firmware),
    'common/errors.json': stripSchema(bundle.errors),
    'common/guides.json': { guides: bundle.guides },
    'common/packages.json': { packages: bundle.packages },
  }
  for (const [name, json] of Object.entries(bundle.boards)) docs[`common/${name}`] = stripSchema(json)
  const addList = (folder: string, list: readonly DescriptorFile[]) => {
    for (const item of list) {
      const file = item.source.split('/').pop() ?? item.source
      docs[`${folder}/${file}`] = stripSchema(item.json)
    }
  }
  addList('services', bundle.services)
  addList('contracts', bundle.contracts)
  addList('devices', bundle.devices)
  addList('providers', bundle.providers)
  addList('blocks', bundle.blocks)
  addList('simulation', bundle.simulation)
  addList('parts', bundle.parts)
  const raw = new TextEncoder().encode(JSON.stringify(docs))
  return streamTransform(raw, new CompressionStream('gzip'))
}

/**
 * Unpacks a compact `bundle.pack.json.gz` blob (from board storage or file) into a `RuntimeBundlePayload`.
 * Pass the result to `setRuntimeBundle()` to reconstruct the entire UI and catalog in place.
 */
export const unpackRuntimeBundle = async (gzipBytes: Uint8Array, source = 'packed-bundle'): Promise<RuntimeBundlePayload> => {
  const raw = await streamTransform(gzipBytes, new DecompressionStream('gzip'))
  const docs = JSON.parse(new TextDecoder().decode(raw)) as Record<string, unknown>
  const pickFolder = (prefix: string): DescriptorFile[] =>
    Object.keys(docs)
      .filter((k) => k.startsWith(prefix) && k.endsWith('.json'))
      .sort()
      .map((k) => ({ source: `${source}/${k}`, json: docs[k] }))
  // The pack a board stores has none: the active ones stay.
  const simulation = pickFolder('simulation/')
  const parts = pickFolder('parts/')
  const boards: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(docs)) {
    if (k.startsWith('common/board') && k.endsWith('.json')) boards[k.slice('common/'.length)] = v
  }
  return {
    source,
    ...(docs['common/enums.json'] ? { enums: docs['common/enums.json'] as { readonly enums: EnumTables } } : {}),
    ...(docs['common/limits.json'] ? { limits: docs['common/limits.json'] as GeneratedLimits } : {}),
    ...(docs['common/firmware.json'] ? { firmware: docs['common/firmware.json'] as FirmwareSpec } : {}),
    ...(docs['common/errors.json'] ? { errors: docs['common/errors.json'] } : {}),
    services: pickFolder('services/'),
    contracts: pickFolder('contracts/'),
    devices: pickFolder('devices/'),
    providers: pickFolder('providers/'),
    blocks: pickFolder('blocks/'),
    ...(simulation.length > 0 ? { simulation } : {}),
    ...(parts.length > 0 ? { parts } : {}),
    ...(docs['common/guides.json'] ? docs['common/guides.json'] as { readonly guides: Record<string, string> } : {}),
    ...(docs['common/packages.json'] ? docs['common/packages.json'] as { readonly packages: readonly PackageAbout[] } : {}),
    ...(Object.keys(boards).length > 0 ? { boards } : {}),
  }
}
