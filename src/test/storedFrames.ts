import { BLE_WAYS, deviceOp, PayloadError, PROVIDER_COMMANDS, readAddressed } from '@backend'
import type { BleWay, CatalogEntry, CommandDef, FieldRecord, LinkDefinitions, ServiceCatalog, Side } from '@backend'
import { decodeFields } from '@backend/catalog/codec'
import type { GattCharacteristic, GattService } from '../app/project/projectFile'

/* The frames the app writes, read back: how a test says what a stored frame is. The app itself never reads them. */

/** A provider's CREATE frame read back: its id, its type and its config. */
export interface ProviderFrame {
  readonly id: number
  readonly type: CatalogEntry
  readonly config: FieldRecord
}

/** A stored frame `[key][dir][id][op u16][type][flags][cfg]` read as a PROVIDER CREATE; undefined for any other frame. */
export const readProviderFrame = (catalog: ServiceCatalog, frame: Uint8Array): ProviderFrame | undefined => {
  const entry = catalog.services.get(PROVIDER_COMMANDS.service)
  const create = entry?.commands.get(PROVIDER_COMMANDS.create)
  const args = create?.write?.args
  const stored = readAddressed(frame)
  if (!entry || !create || !args || !stored || stored.key !== entry.key || stored.dir !== catalog.dirs.write || stored.op !== deviceOp(catalog, entry, create)) return undefined
  try {
    const head = decodeFields(args, stored.args)
    const type = catalog.byProviderType.get(Number(head[args.fields[0]!.id]))
    if (!type?.config) return undefined
    return { id: stored.target, type, config: decodeFields(type.config, head[args.fields[2]!.id] as Uint8Array) }
  } catch (error) {
    if (error instanceof PayloadError) return undefined
    throw error
  }
}

/** A device frame read back: the device, the command, its side and its arguments; a CREATE also gives the type, whether it is the board's own and its config. */
export interface DeviceFrame {
  readonly device: number
  readonly entry: CatalogEntry
  readonly command: CommandDef
  readonly side: Side
  readonly args?: FieldRecord
  readonly create?: { readonly type: CatalogEntry; readonly system: boolean; readonly config?: FieldRecord }
}

/**
 * A stored frame (`[key][dir][device u8][op u16][args]`) back into the device command it is: the mirror of `deviceCall` /
 * `createDeviceCall`. A device type's own op is read with the type `typeOf` gives for the device (the op alone does not say whose
 * it is). Undefined for a frame that is not a device command the catalog describes, or whose arguments do not fit its layout.
 */
export const readDeviceFrame = (catalog: ServiceCatalog, frame: Uint8Array, typeOf: (device: number) => CatalogEntry | undefined = () => undefined): DeviceFrame | undefined => {
  const lifecycle = catalog.lifecycle
  const stored = readAddressed(frame)
  if (!lifecycle || !stored || stored.key !== lifecycle.key) return undefined
  const { target: device, op, args: payload } = stored
  const side = catalog.sideOfDir(stored.dir)
  const contract = op >> 8
  const entry = contract === catalog.ownContractId ? typeOf(device) : catalog.byContractId.get(contract)
  const command = entry?.byOp.get(op & 0xff)
  if (!side || !entry || !command || !command[side]) return undefined
  const args = command[side]!.args
  try {
    if (entry === lifecycle && command.id === 'CREATE' && args) {
      const head = decodeFields(args, payload)
      const type = catalog.typeOf(Number(head[args.fields[0]!.id]))
      if (!type) return undefined
      const body = head[args.fields[2]!.id] as Uint8Array
      const system = (Number(head[args.fields[1]!.id]) & catalog.createFlags.system) !== 0
      return { device, entry, command, side, create: { type, system, ...(type.config ? { config: decodeFields(type.config, body) } : {}) } }
    }
    return { device, entry, command, side, ...(args ? { args: decodeFields(args, payload) } : {}) }
  } catch (error) {
    if (error instanceof PayloadError) return undefined
    throw error
  }
}

/** The way a stored PROVIDER CREATE frame makes; undefined for any other frame, a provider of another type included. */
export const readBleWay = (defs: LinkDefinitions, catalog: ServiceCatalog, frame: Uint8Array): BleWay | undefined => {
  const read = readProviderFrame(catalog, frame)
  if (!read || read.type.id !== BLE_WAYS.provider) return undefined
  const c: FieldRecord = read.config
  return {
    provider: read.id,
    service: Number(c[BLE_WAYS.service]),
    chr: Number(c[BLE_WAYS.chr]),
    framed: (Number(c[BLE_WAYS.flags]) & defs.ble.providerFramed) !== 0,
    name: String(c[BLE_WAYS.name] ?? ''),
  }
}

/** The services a stored BLE record builds (its PROVIDER CREATE frames of the BLE type). */
export const gattFromRecord = (defs: LinkDefinitions, catalog: ServiceCatalog, frames: readonly Uint8Array[]): GattService[] => {
  const services: GattService[] = []
  for (const frame of frames) {
    const way = readBleWay(defs, catalog, frame)
    if (!way) continue
    const c: GattCharacteristic = { provider: way.provider, chr: way.chr, framed: way.framed, name: way.name }
    const at = services.findIndex((s) => s.uuid === way.service)
    if (at < 0) services.push({ uuid: way.service, characteristics: [c] })
    else services[at] = { ...services[at]!, characteristics: [...services[at]!.characteristics, c] }
  }
  return services
}
