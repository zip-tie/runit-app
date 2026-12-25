import { bleWayCall, bundledEnums, requestFrame } from '@backend'
import type { LinkDefinitions, LiveGattService, ServiceCall, ServiceCatalog } from '@backend'
import type { GattCharacteristic, GattService } from '../project/projectFile'
import { removeProviders } from './customProviders'

/*
 * What the project adds to the board's Bluetooth: its ways, each a provider of the BLE type (the backend's `protocol/gatt.ts`:
 * `bleWayCall` from `provider_ble.json`, `decodeBleTable`), grouped by the service they are in; the service is
 * only the UUID they share.
 *
 *   record   the frames of the settings record: one PROVIDER CREATE per way (the table is built again from it)
 *   apply    what changes the board now: every way added to it removed, then the project's created; the board drops the
 *            Bluetooth link for a moment when a client is connected
 *   table    BLE LIST: the table as the board has it, to show it and to compare it with the project
 */

/** The first provider id a way may have: below it are the board's own providers (the console, the runIT Bluetooth pair), which its CREATE would find. */
export const FIRST_WAY_PROVIDER = 0x10

/** The last provider id a way may have. */
export const MAX_WAY_PROVIDER = 254

/** One of the project's ways with the service it is in: what the app calls a Bluetooth channel. */
export interface GattChannel extends GattCharacteristic {
  readonly service: number
}

/** The project's channels in the order of their providers, so moving one to another service leaves its place. */
export const channelsOf = (services: readonly GattService[]): GattChannel[] =>
  services.flatMap((s) => s.characteristics.map((c) => ({ ...c, service: s.uuid }))).sort((a, b) => a.provider - b.provider)

/** The services the channels make: one per service UUID. */
export const servicesOf = (channels: readonly GattChannel[]): GattService[] => {
  const services = new Map<number, GattCharacteristic[]>()
  for (const { service, ...c } of channels) services.set(service, [...(services.get(service) ?? []), c])
  return [...services].map(([uuid, characteristics]) => ({ uuid, characteristics }))
}

/** A new channel on UUIDs nothing uses (`board`: the board's table): in the service of the project's first channel, else in one of its own from `from` on. */
export const newGattChannel = (channels: readonly GattChannel[], board: readonly LiveGattService[], provider: number, from: number): GattChannel => {
  const taken = new Set([...board.flatMap((s) => [s.uuid, ...s.characteristics.map((c) => c.uuid)]), ...channels.flatMap((c) => [c.service, c.chr])])
  const free = (start: number) => { let n = start; while (taken.has(n)) n++; return n }
  const service = channels[0]?.service ?? free(from)
  return { service, provider, chr: free(service + 1), framed: false, name: '' }
}

/** What is wrong with the ways before they go to the board: a provider id of the board's own, one twice. */
export const gattProblems = (services: readonly GattService[]): string[] => {
  const ways = services.flatMap((s) => s.characteristics.map((c) => ({ ...c, service: s.uuid })))
  const hex = (n: number) => `0x${n.toString(16)}`
  return ways.flatMap((w, i) => {
    const label = `Bluetooth characteristic ${w.name || hex(w.chr)}`
    if (!Number.isInteger(w.provider) || w.provider < FIRST_WAY_PROVIDER || w.provider > MAX_WAY_PROVIDER) {
      return [`${label}: provider ${w.provider} must be an integer between ${FIRST_WAY_PROVIDER} and ${MAX_WAY_PROVIDER}.`]
    }
    if (ways.findIndex((o) => o.provider === w.provider) !== i) return [`${label}: provider ${w.provider} is the provider of another one.`]
    return []
  })
}

const wayOf = (service: number, c: GattCharacteristic) => ({ provider: c.provider, service, chr: c.chr, framed: c.framed, name: c.name })

const build = (defs: LinkDefinitions, catalog: ServiceCatalog, services: readonly GattService[]): ServiceCall[] =>
  services.flatMap((s) => s.characteristics.map((c) => bleWayCall(defs, catalog, wayOf(s.uuid, c))))

/** The frames of the BLE record: the project's ways created. None when the project adds none. */
export const gattRecord = (defs: LinkDefinitions, catalog: ServiceCatalog, services: readonly GattService[]): Uint8Array[] =>
  build(defs, catalog, services).map((c) => requestFrame(c.request))

/** The commands that bring the board to the project's ways: the ones added to it (`have`) removed, then every one created. */
export const gattApply = (defs: LinkDefinitions, catalog: ServiceCatalog, have: readonly number[], services: readonly GattService[]): ServiceCall[] => [
  ...removeProviders(catalog, have),
  ...build(defs, catalog, services),
]

/**
 * The board's own service as the firmware makes it (the group `ble_runit_uuid`: the service first, then its characteristics),
 * shown while the board's table is not read: it is always there, and locked.
 */
export const ownGattService = (): LiveGattService | undefined => {
  const [service, ...characteristics] = bundledEnums().ble_runit_uuid?.members ?? []
  if (!service) return undefined
  return {
    uuid: service.value, primary: true, locked: true,
    characteristics: characteristics.map((c) => ({ uuid: c.value, name: c.alias ?? c.name, write: false, indicate: false, notify: false, framed: false })),
  }
}

/** The characteristic UUIDs of each service, as a comparable text: what the project's ways make and what the board's table has. */
const uuids = (services: readonly { readonly uuid: number; readonly chars: readonly number[] }[]): string =>
  JSON.stringify(services.map((s) => [s.uuid, [...s.chars].sort((a, b) => a - b)]).sort((a, b) => (a[0] as number) - (b[0] as number)))

/** Whether the board's table has what the project's ways make (services and their characteristics by UUID). */
export const sameGatt = (project: readonly GattService[], live: readonly LiveGattService[]): boolean =>
  uuids(project.map((s) => ({ uuid: s.uuid, chars: s.characteristics.map((c) => c.chr) })))
  === uuids(live.filter((s) => !s.locked).map((s) => ({ uuid: s.uuid, chars: s.characteristics.map((c) => c.uuid) })))
