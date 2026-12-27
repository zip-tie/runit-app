import { bundledEnumValue, bundledLinkDefinitions, bundledServiceCatalog } from '../definitions'
import type { Request } from '../protocol/frame'
import { CommandError } from './commands'
import type { LinkState, RunitLink } from './link'
import { PACKAGE_COMMANDS } from './packages'

export const STATE = (symbol: string) => bundledEnumValue('package_state_e', symbol)
const ROWS_A_FRAME = 3

interface Place { state: number; bytes: number[]; name: string; role: number }

/** A board's package commands as package.md says them, behind a link that a test can break. */
export class PackageBoard {
  state: LinkState = 'connected'
  readonly places: Place[] = Array.from({ length: 8 }, () => ({ state: STATE('PACKAGE_STATE_EMPTY'), bytes: [], name: '', role: 0 }))
  readonly order: string[] = []
  /** The byte whose answer is lost with the link. */
  breakAt: number | undefined
  refuse = false
  /** What the images that are sent are called: the real board reads it from their heads. */
  sends = 'anna/fan'
  simulated = false
  private readonly handlers = new Set<() => void>()
  readonly defs = bundledLinkDefinitions()
  readonly catalog = bundledServiceCatalog()

  get link(): RunitLink { return this as unknown as RunitLink }

  onStatus(handler: () => void): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  private change(state: LinkState): void {
    this.state = state
    for (const handler of [...this.handlers]) handler()
  }

  async request({ body }: Request): Promise<Uint8Array> {
    const command = [...this.catalog.service(PACKAGE_COMMANDS.service).commands.values()].find((c) => (c as { op?: number }).op === body[1] || (c as { code?: number }).code === body[1])!
    if (command.id !== 'WRITE' && command.id !== 'LIST') this.order.push(`${command.id} ${body[2]}`)
    const place = this.places[body[2]!]!
    switch (command.id) {
      case 'LIST': {
        const rows = this.places.slice(body[2], body[2]! + ROWS_A_FRAME).map((p, i) => {
          const row = new Uint8Array(49)
          const view = new DataView(row.buffer)
          row[0] = body[2]! + i
          row[1] = p.state
          view.setUint32(2, p.bytes.length, true)
          if (p.bytes.length) view.setUint32(6, new DataView(Uint8Array.from(p.bytes).buffer).getUint32(60, true), true)
          row.set(new TextEncoder().encode(p.name), 10)
          view.setUint16(42, 1, true)
          view.setUint16(46, 7, true)
          row[48] = p.role
          return row
        })
        return Uint8Array.from([this.places.length, ...rows.flatMap((r) => [...r])])
      }
      case 'BEGIN':
        if (place.state === STATE('PACKAGE_STATE_LOADED')) throw new CommandError('a package is there', 'device-error')
        Object.assign(place, { state: STATE('PACKAGE_STATE_WRITING'), bytes: [], name: '' })
        break
      case 'WRITE': {
        const at = new DataView(body.buffer, body.byteOffset).getUint32(3, true)
        const data = body.subarray(7)
        if (at !== place.bytes.length || data.length % 4 !== 0) throw new CommandError('order', 'device-error')
        place.bytes.push(...data)
        if (this.breakAt !== undefined && place.bytes.length > this.breakAt) {
          this.breakAt = undefined
          setTimeout(() => this.change('connected'), 1000) // first-ok: the fake timers'
          this.change('reconnecting')
          throw new CommandError('gone', 'link-lost')
        }
        break
      }
      case 'END':
        if (this.refuse) throw new CommandError('refused', 'device-error')
        Object.assign(place, { state: STATE('PACKAGE_STATE_LOADED'), name: this.sends })
        break
      case 'REMOVE':
        Object.assign(place, { state: STATE('PACKAGE_STATE_EMPTY'), bytes: [], name: '' })
        break
    }
    return new Uint8Array(0)
  }
}
