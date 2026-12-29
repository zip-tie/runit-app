import { bleWayCall, bundledEnums, requestFrame } from '@backend'
import type { LinkDefinitions, LiveGattService, ServiceCall, ServiceCatalog } from '@backend'
import type { GattCharacteristic, GattService } from '../project/projectFile'
import { removeProviders } from './customProviders'
import workspaceSpec from '../ui-specs/workspace.json'

/*
 * What the project adds to the board's Bluetooth: its ways, each a provider of the BLE type (the backend's `protocol/gatt.ts`:
 * `bleWayCall` from `provider_ble.json`, `decodeBleTable`), grouped by the service they are in; the service is
 * only the UUID they share.
 *
 *   record   the frames of the settings record: one PROVIDER CREATE per way (the table is built again from it)
 *   apply    what changes the board now: every way added to it removed, then the project's created, all in one
 *            go (`RunitLink.changeTable`: over Bluetooth the link is opened again after it)
 *   table    BLE LIST: the table as the board has it, to show it and to compare it with the project
 */

/** The first provider id a way may have: below it are the board's own providers (the console, the runIT Bluetooth pair), which its CREATE would find. */
export const FIRST_WAY_PROVIDER = 0x10

/** The last provider id a way may have. */
export const MAX_WAY_PROVIDER = 254

/** The service of a project's first channel, or the next free UUID. */
const DEFAULT_SERVICE_UUID = parseInt(workspaceSpec.gatt.defaultServiceUuid, 16)

/** One of the project's ways with the service it is in: what the app calls a Bluetooth channel. */
export interface GattChannel extends GattCharacteristic {
  readonly service: number
}

/** The project's channels in the order of their providers, so moving one to another service leaves its place. */
export const channelsOf = (services: readonly GattService[]): GattChannel[] =>
  services.flatMap((s) => s.characteristics.map((c) => ({ ...c, service: s.uuid }))).sort((a, b) => a.provider - b.provider)

/** The channels the program's blocks can use: raw ones, where a message is one notification or one write. */
export const messageChannels = (services: readonly GattService[]): GattChannel[] => channelsOf(services).filter((c) => !c.framed)

/** The services the channels make: one per service UUID. */
export const servicesOf = (channels: readonly GattChannel[]): GattService[] => {
  const services = new Map<number, GattCharacteristic[]>()
  for (const { service, ...c } of channels) services.set(service, [...(services.get(service) ?? []), c])
  return [...services].map(([uuid, characteristics]) => ({ uuid, characteristics }))
}

/** A new channel on UUIDs nothing uses (`board`: the board's table): in the service of the project's first channel, else in one of its own. */
export const newGattChannel = (channels: readonly GattChannel[], board: readonly LiveGattService[], provider: number): GattChannel => {
  const taken = new Set([...board.flatMap((s) => [s.uuid, ...s.characteristics.map((c) => c.uuid)]), ...channels.flatMap((c) => [c.service, c.chr])])
  const free = (start: number) => { let n = start; while (taken.has(n)) n++; return n }
  const service = channels[0]?.service ?? free(DEFAULT_SERVICE_UUID)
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

/** What another program sees of the services, as a comparable text: their UUIDs, and the UUID, framing and name of each characteristic. */
const tableText = (services: readonly { readonly uuid: number; readonly chars: readonly { readonly uuid: number; readonly framed: boolean; readonly name: string }[] }[]): string =>
  JSON.stringify([...services].sort((a, b) => a.uuid - b.uuid).map((s) => [s.uuid, [...s.chars].sort((a, b) => a.uuid - b.uuid).map((c) => [c.uuid, c.framed, c.name])]))

/** Whether the board's table has what the project's ways make. */
export const sameGatt = (project: readonly GattService[], live: readonly LiveGattService[]): boolean =>
  tableText(project.map((s) => ({ uuid: s.uuid, chars: s.characteristics.map((c) => ({ uuid: c.chr, framed: c.framed, name: c.name })) })))
  === tableText(live.filter((s) => !s.locked).map((s) => ({ uuid: s.uuid, chars: s.characteristics })))
