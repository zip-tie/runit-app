import type { FieldRecord } from '../catalog/codec'
import type { LeadAnswer } from '../protocol/calls'
import { serviceCall } from '../protocol/calls'
import { bundledEnumValue } from '../definitions'
import type { PackageFile, PackageImage } from '../library/packageFile'
import type { CommandOptions } from './commands'
import type { RunitLink } from './link'
import { sendParts } from './parts'
import { Services } from './services'

/*
 * The packages in the board's flash (package.md): a number of places, each with the image of one package, a driver's or, on the
 * simulated board, its chips' models. An image is sent in order; the board checks it whole and has its device types from then on,
 * with no restart.
 */

export const PACKAGE_COMMANDS = {
  service: 'PACKAGE',
  list: 'LIST', begin: 'BEGIN', write: 'WRITE', end: 'END', remove: 'REMOVE',
  field: { from: 'from', slot: 'slot', offset: 'offset', data: 'data' },
} as const

const C = PACKAGE_COMMANDS
const F = C.field

export type PackageRole = 'driver' | 'simulation'

export interface PackageSlot {
  readonly slot: number
  /** `refused`: the board does not take what is there (another firmware, damaged). */
  readonly state: 'empty' | 'writing' | 'loaded' | 'refused'
  readonly size: number
  readonly crc: number
  /** author/name */
  readonly name: string
  readonly version: string
  readonly role: PackageRole
}

const call = (link: RunitLink, command: string, args?: Record<string, number | Uint8Array>, options?: CommandOptions) =>
  new Services(link).call(C.service, command, args, { timeoutMs: 10_000, ...options })

const enumNumber = (group: string, value: unknown): number => (typeof value === 'string' ? bundledEnumValue(group, value) : Number(value))

const STATES = (): ReadonlyMap<number, PackageSlot['state']> => new Map([
  [bundledEnumValue('package_state_e', 'PACKAGE_STATE_EMPTY'), 'empty'],
  [bundledEnumValue('package_state_e', 'PACKAGE_STATE_WRITING'), 'writing'],
  [bundledEnumValue('package_state_e', 'PACKAGE_STATE_LOADED'), 'loaded'],
  [bundledEnumValue('package_state_e', 'PACKAGE_STATE_REFUSED'), 'refused'],
])

const slotOf = (row: FieldRecord, states: ReturnType<typeof STATES>): PackageSlot => ({
  slot: Number(row.slot),
  state: states.get(enumNumber('package_state_e', row.state)) ?? 'refused',
  size: Number(row.size),
  crc: Number(row.crc) >>> 0,
  name: String(row.name),
  version: `${Number(row.major)}.${Number(row.minor)}.${Number(row.patch)}`,
  role: enumNumber('package_role_e', row.role) === bundledEnumValue('package_role_e', 'PACKAGE_ROLE_SIMULATION') ? 'simulation' : 'driver',
})

/** Every place for a package; none on a firmware that takes no packages. */
export const listPackages = async (link: RunitLink): Promise<PackageSlot[]> => {
  const states = STATES()
  const slots: PackageSlot[] = []
  for (;;) {
    const { lead, rows } = (await call(link, C.list, { [F.from]: slots.length })).value as unknown as LeadAnswer
    slots.push(...(rows as readonly FieldRecord[]).map((row) => slotOf(row, states)))
    if (rows.length === 0 || slots.length >= Number(lead)) return slots
  }
}

export interface InstallOptions {
  readonly onProgress?: (sent: number, total: number) => void
  /** Ends it while it is sent: the place is then empty. */
  readonly signal?: AbortSignal
}

/** Puts an image into a place. What was there is gone; a place whose device types are in use is refused by the board. */
export const installImage = async (link: RunitLink, slot: number, image: PackageImage, { onProgress, signal }: InstallOptions = {}): Promise<void> => {
  const empty = serviceCall(link.catalog, C.service, C.write, { [F.slot]: slot, [F.offset]: 0, [F.data]: new Uint8Array(0) }).request.body.length
  const chunk = (link.defs.frameMax - link.defs.frameHead - empty) & ~3
  // The board writes over no package it runs: that one goes first, and is refused here while devices are made of it.
  await call(link, C.remove, { [F.slot]: slot })
  await call(link, C.begin, { [F.slot]: slot })
  onProgress?.(0, image.bytes.length)
  try {
    await sendParts(link, {
      bytes: image.bytes,
      chunk,
      write: (at, part) => call(link, C.write, { [F.slot]: slot, [F.offset]: at, [F.data]: part }),
      // The board does not say how much of an image it has: after a break the image starts anew.
      taken: async () => { await call(link, C.begin, { [F.slot]: slot }); return 0 },
      onProgress: (sent) => onProgress?.(sent, image.bytes.length),
      ...(signal ? { signal } : {}),
    })
    await call(link, C.end, { [F.slot]: slot })
  } catch (error) {
    await call(link, C.remove, { [F.slot]: slot }, { timeoutMs: 1000 }).catch(() => undefined)
    throw error
  }
}

export const removePackage = async (link: RunitLink, slot: number): Promise<void> => { await call(link, C.remove, { [F.slot]: slot }) }

export interface InstallTarget {
  readonly chip: string
  readonly simulated?: boolean
  readonly keep?: ReadonlySet<string>
}

/** One image to send, and where to. */
export interface InstallStep {
  readonly slot: number
  readonly image: PackageImage
  readonly name: string
  readonly role: PackageRole
}

/**
 * What has to be sent so that the board has these packages in just these builds: each image goes where the same package is, else into
 * a free place, else into one the board does not take. `chip`: the board's; `simulated`: it is the simulated one, which takes the
 * chips' models too; `keep`: the names of packages whose build on the board stays, whichever it is (devices are using it). Throws when a package is not built for the chip or the places are not enough.
 */
export const installPlan = (slots: readonly PackageSlot[], packages: readonly PackageFile[], { chip, simulated = false, keep }: InstallTarget): InstallStep[] => {
  const used = new Set<number>()
  const steps: InstallStep[] = []
  const wanted = packages.flatMap((file) => {
    const [driver, model] = [file.drivers[chip], simulated ? file.models[chip] : undefined]
    if (!driver) throw new Error(`${file.about.name} is not built for this board's chip (${chip}).`)
    return [
      { name: file.about.name, role: 'driver' as const, image: driver },
      ...(model ? [{ name: file.about.name, role: 'simulation' as const, image: model }] : []),
    ]
  })
  const same = (s: PackageSlot, w: (typeof wanted)[number]) => s.name === w.name && s.role === w.role && s.state !== 'empty'
  const missing = wanted.filter((w) => {
    const there = slots.find((s) => same(s, w) && s.state === 'loaded' && (s.crc === w.image.crc || keep?.has(w.name) === true))
    if (there) used.add(there.slot)
    return !there
  })
  // The places of a package that stays are not free for another one.
  const kept = new Set(slots.filter((s) => s.state === 'loaded').map((s) => s.slot))
  for (const w of missing) {
    const free = (s: PackageSlot) => !used.has(s.slot)
    const place = slots.find((s) => free(s) && same(s, w)) ?? slots.find((s) => free(s) && s.state === 'empty') ?? slots.find((s) => free(s) && !kept.has(s.slot))
    if (!place) throw new Error(`The board has no place left for ${w.name}: remove a package you no longer need in the Library.`)
    used.add(place.slot)
    steps.push({ slot: place.slot, image: w.image, name: w.name, role: w.role })
  }
  return steps
}
