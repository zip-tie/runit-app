import { EVENT_LAYOUT, bundledLinkDefinitions, bundledServiceCatalog, crc32, deviceCall, frameImage, lifecycleOf } from '@backend'
import type { DeviceRoute, LinkStatus, RunitLink, ServiceCatalog } from '@backend'
import { DEVICE_COMMANDS } from '../app/devices/devices'

/*
 * A board as the app's side of a link sees it: its id and name, its stored records, its device list and whether its
 * program runs. It answers the requests the app makes when it meets a board (app/boards/meet.ts); any other is refused.
 */

interface Field { readonly id: string; readonly offset?: number; readonly size?: number }
type Shape = { readonly layout: { readonly fixed: number; readonly fields: readonly Field[] } }

const shapeOf = (returns: unknown): Shape['layout'] => (returns as Shape).layout

/** A struct's bytes with `values` in it, numbers little endian. */
const pack = (layout: Shape['layout'], values: Readonly<Record<string, number | string>>): Uint8Array => {
  const bytes = new Uint8Array(layout.fixed)
  for (const field of layout.fields) {
    const value = values[field.id]
    if (value === undefined) continue
    if (typeof value === 'string') bytes.set(new TextEncoder().encode(value), field.offset)
    else for (let i = 0; i < (field.size ?? 0); i++) bytes[(field.offset ?? 0) + i] = Math.floor(value / 2 ** (8 * i)) & 0xff
  }
  return bytes
}

export interface FakeDevice {
  readonly id: number
  readonly type_id: number
  readonly remote?: number
  readonly suspended?: number
}

export class FakeBoard {
  readonly defs = bundledLinkDefinitions()
  readonly catalog: ServiceCatalog = bundledServiceCatalog()
  readonly records = new Map<number, Uint8Array>()
  devices: readonly FakeDevice[] = []
  running = false
  state: LinkStatus['state'] = 'connected'
  /** Every write, by its command: `ID 3 pump`, `COMMIT`. */
  readonly writes: string[] = []
  /** Where the app asks for a device of this board's view (`RunitLink.deviceRoute`). */
  deviceRoute?: (device: number) => DeviceRoute | undefined
  private readonly listeners = new Set<(status: LinkStatus) => void>()
  private readonly streams = new Set<{ readonly stream: string; readonly hear: (data: Uint8Array, frame: { readonly src: number }) => void }>()
  private store = { id: 0, bytes: new Uint8Array(0) }

  constructor(public id: number, public name: string) {}

  /** The link the app has to it. */
  get link(): RunitLink { return this as unknown as RunitLink }
  get session() { return this.state === 'connected' ? { boardId: this.id } : undefined }

  /** Keeps `frames` as record `id`, as a Write of the app did before. */
  keep(id: number, frames: readonly Uint8Array[]): void { this.records.set(id, frameImage(frames)) }

  onStatus(listener: (status: LinkStatus) => void): () => void {
    this.listeners.add(listener)
    listener({ state: this.state })
    return () => { this.listeners.delete(listener) }
  }

  on(stream: string, hear: (data: Uint8Array, frame: { readonly src: number }) => void): () => void {
    const entry = { stream, hear }
    this.streams.add(entry)
    return () => { this.streams.delete(entry) }
  }

  /** Publishes event `id` of the device contract about device `source`; `src`: the board it comes from. */
  publish(id: string, source: number, src = this.id): void {
    const tag = [...lifecycleOf(this.catalog).events, ...this.catalog.service('SYS').events].find((e) => e.id === id)!.code
    const layout = this.catalog.contracts.get(EVENT_LAYOUT.contract)!.commands.get(EVENT_LAYOUT.command)!.write!.args
    const data = pack(layout as unknown as Shape['layout'], { source, tag: tag! })
    for (const { stream, hear } of [...this.streams]) if (stream === 'events') hear(data, { src })
  }

  drop(): void {
    this.state = 'reconnecting'
    for (const listener of [...this.listeners]) listener({ state: this.state })
  }

  async request({ key, body }: { readonly key: number; readonly body: Uint8Array }): Promise<Uint8Array> {
    if (this.state !== 'connected') throw new Error('not connected')
    const { catalog } = this
    const service = (id: string, command: string) => {
      const s = catalog.service(id)
      const c = catalog.command(s, command)
      return s.key === key && c.op === body[1] ? c : undefined
    }
    const write = body[0] === this.defs.dir.write
    const args = body.subarray(2)
    const u32 = (at: number) => new DataView(args.buffer, args.byteOffset).getUint32(at, true)
    const u16 = (at: number) => new DataView(args.buffer, args.byteOffset).getUint16(at, true)

    const identity = service('SESSION', 'ID')
    if (identity) {
      if (!write) return pack(shapeOf(identity.read!.returns), { board_id: this.id, name: this.name })
      this.id = args[0]!
      this.name = new TextDecoder().decode(args.subarray(1)).replace(/\0.*$/s, '')
      this.writes.push(`ID ${this.id} ${this.name}`)
      return new Uint8Array(0)
    }
    const status = service('VM', 'STATUS')
    if (status) return pack(shapeOf(status.read!.returns), { mode: this.running ? 1 : 0 })
    if (service('ACTIONS', 'LIST')) {
      const ids = [...this.records.keys()].sort((a, b) => a - b)
      const answer = new DataView(new ArrayBuffer(2 + 4 * ids.length))
      answer.setUint16(0, ids.length, true)
      ids.forEach((id, i) => answer.setUint32(2 + 4 * i, id, true))
      return new Uint8Array(answer.buffer)
    }
    const info = service('ACTIONS', 'INFO')
    if (info) {
      const image = this.records.get(u32(0))
      if (!image) throw new Error('no such record')
      return pack(shapeOf(info.read!.returns), { bytes: image.length, count: 1, crc32: crc32(image) })
    }
    if (service('ACTIONS', 'READ')) return this.records.get(u32(0))!.slice(u16(4))
    if (service('ACTIONS', 'BEGIN')) { this.store = { id: u32(0), bytes: new Uint8Array(0) }; return new Uint8Array(0) }
    if (service('ACTIONS', 'WRITE')) { this.store.bytes = Uint8Array.of(...this.store.bytes, ...args.subarray(2)); return new Uint8Array(0) }
    if (service('ACTIONS', 'COMMIT')) { this.records.set(this.store.id, this.store.bytes); this.writes.push('COMMIT'); return new Uint8Array(0) }
    const json = service('BOARD', 'JSON_INFO')
    if (json) return new Uint8Array(shapeOf(json.read!.returns).fixed)
    const listed = deviceCall(catalog, catalog.allDevices!, lifecycleOf(catalog).id, DEVICE_COMMANDS.list, undefined, 'read').request
    const list = catalog.command(lifecycleOf(catalog), DEVICE_COMMANDS.list)
    if (listed.key === key && listed.body.join() === body.join()) {
      const rows = this.devices.map((d) => pack(shapeOf(list.read!.returns), { ...d }))
      return Uint8Array.of(...rows.flatMap((r) => [...r]))
    }
    throw new Error(`a fake board does not know ${key}:${body.join(',')}`)
  }
}
