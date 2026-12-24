import type { SimBridge } from '../transport/simPlatform'

/*
 * The simulated hardware of the board in QEMU: what a user sets on its inputs and sees on its outputs. The board describes every
 * control itself, one JSON object a line (runit-esp/tests/qemu/README.md "The hardware's line"), so nothing here knows a chip; how a device's
 * controls are grouped is its descriptor's (simDevices.ts).
 *
 * What the user set stays here and is given to the board again when it starts: a sensor goes on seeing its 10 V.
 */

export type SimControlKind = 'input' | 'switch' | 'output' | 'serial'

export interface SimControl {
  readonly id: string
  /** The device it belongs to, by its id on the board. */
  readonly device: number
  /** Its device's type number. */
  readonly type: number
  readonly name: string
  readonly kind: SimControlKind
  readonly unit: string
  /** `value`, `min` and `max` are in 1/scale of the unit. */
  readonly scale: number
  readonly min: number
  readonly max: number
  readonly value: number
  /** Another chip drives it (an alert line): not the user's to set. */
  readonly driven: boolean
}

/** The characters kept of what a serial line sent. */
const SENT_MAX = 4000

/** In the devices' order, and a device's controls in the order the board made them. */
const inOrder = (controls: Iterable<SimControl>): readonly SimControl[] => [...controls].sort((a, b) => a.device - b.device)

const hex = (data: Uint8Array): string => Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('')
const unhex = (text: string): Uint8Array => Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16))

export class SimHardware {
  private readonly table = new Map<string, SimControl>()
  private readonly wanted = new Map<string, number>()
  private readonly texts = new Map<string, string>()
  private readonly handlers = new Set<() => void>()
  private rest = ''
  private list: readonly SimControl[] = []

  constructor(private readonly bridge: SimBridge) {
    const decoder = new TextDecoder()
    bridge.onData((line, data) => {
      if (line === 'hardware') this.take(decoder.decode(data, { stream: true }))
    })
    bridge.onClosed(() => this.off())
  }

  /** The controls the board has now. The same array until one changes. */
  get controls(): readonly SimControl[] {
    return this.list
  }

  /** What a serial line of the board sent, its last part. */
  sent(id: string): string {
    return this.texts.get(id) ?? ''
  }

  subscribe(handler: () => void): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  /** Asks for every control: for a board that was on before this page was opened. */
  refresh(): Promise<void> {
    return this.say('list')
  }

  /** The user sets an input, in 1/scale of its unit. */
  set(id: string, value: number): Promise<void> {
    this.wanted.set(id, value)
    const control = this.table.get(id)
    if (control) {
      this.table.set(id, { ...control, value })
      this.tell()
    }
    return this.say(`set ${id} ${value}`)
  }

  /** The user types into a serial line of the board. */
  send(id: string, text: string): Promise<void> {
    return this.say(`send ${id} ${hex(new TextEncoder().encode(text))}`)
  }

  /** The board is off: it has no controls. What the user set is kept for its next start. */
  off(): void {
    this.table.clear()
    this.texts.clear()
    this.rest = ''
    this.tell()
  }

  private say(line: string): Promise<void> {
    return this.bridge.write('hardware', new TextEncoder().encode(`${line}\n`))
  }

  private take(text: string): void {
    const lines = (this.rest + text).split('\n')
    this.rest = lines.pop()!
    let changed = false
    for (const line of lines) {
      const told = parse(line)
      if (told) {
        this.apply(told)
        changed = true
      }
    }
    if (changed) this.tell()
  }

  private apply(told: Told): void {
    if (told.boot) {
      this.table.clear()
      this.texts.clear()
      for (const [id, value] of this.wanted) void this.say(`set ${id} ${value}`).catch(() => undefined)
      return
    }
    const { id, tx, gone, boot: _boot, ...change } = told
    if (id === undefined) return
    if (tx !== undefined) this.texts.set(id, (this.sent(id) + new TextDecoder().decode(unhex(tx))).slice(-SENT_MAX))
    else if (gone) this.table.delete(id)
    else if (this.table.has(id) || change.kind) this.table.set(id, { ...this.table.get(id), ...change, id } as SimControl)
  }

  private tell(): void {
    this.list = inOrder(this.table.values())
    this.handlers.forEach((handler) => handler())
  }
}

/** A line of the board: its start, a control's description, its new value, its end, or bytes of a serial line in hex. */
type Told = Partial<SimControl> & { readonly boot?: number; readonly gone?: boolean; readonly tx?: string }

/** A line cut by the board's restart is no JSON: undefined. */
const parse = (line: string): Told | undefined => {
  if (!line.startsWith('{')) return undefined
  try {
    return JSON.parse(line) as Told
  } catch {
    return undefined
  }
}
