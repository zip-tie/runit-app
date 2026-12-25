import type { SimBridge } from '../transport/simPlatform'

/*
 * The simulated hardware of the board in QEMU: what a user sets on its inputs and sees on its outputs. The board describes every
 * control itself, one JSON object a line (runit-esp/tests/qemu/README.md "The hardware's line"), so nothing here knows a chip; how a device's
 * controls are grouped is its descriptor's (simDevices.ts).
 *
 * What the user set stays here and is given to the board again when it starts: a sensor goes on seeing its 10 V.
 */

export type SimControlKind = 'input' | 'switch' | 'output' | 'serial' | 'display'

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
  /** Of a display: the size of its picture, px, as it is turned now. Its value is its brightness. */
  readonly width?: number
  readonly height?: number
}

/** What a display shows, `pixels` as a canvas takes them (RGBA). A new object for each change; its pixels are the same array while the size is. */
export interface SimPicture {
  readonly width: number
  readonly height: number
  readonly pixels: Uint8ClampedArray<ArrayBuffer>
}

/** The characters kept of what a serial line sent. */
const SENT_MAX = 4000

/** In the devices' order, and a device's controls in the order the board made them. */
const inOrder = (controls: Iterable<SimControl>): readonly SimControl[] => [...controls].sort((a, b) => a.device - b.device)

const hex = (data: Uint8Array): string => Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('')
const unhex = (text: string): Uint8Array => Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16))

const blank = (width: number, height: number): SimPicture => {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let alpha = 3; alpha < pixels.length; alpha += 4) pixels[alpha] = 255
  return { width, height, pixels }
}

/** Draws a row as the board sends it: runs of one colour, 3 bytes each (how many pixels, then RGB565, high byte first). */
const drawRow = ({ width, height, pixels }: SimPicture, row: number, runs: Uint8Array): void => {
  if (row >= height) return
  const end = (row + 1) * width * 4
  let at = row * width * 4
  for (let i = 0; i + 2 < runs.length; i += 3) {
    const colour = (runs[i + 1]! << 8) | runs[i + 2]!
    const r = colour >> 11
    const g = (colour >> 5) & 0x3f
    const b = colour & 0x1f
    for (const stop = Math.min(end, at + runs[i]! * 4); at < stop; at += 4) {
      pixels[at] = (r << 3) | (r >> 2)
      pixels[at + 1] = (g << 2) | (g >> 4)
      pixels[at + 2] = (b << 3) | (b >> 2)
    }
  }
}

export class SimHardware {
  private readonly table = new Map<string, SimControl>()
  private readonly wanted = new Map<string, number>()
  private readonly texts = new Map<string, string>()
  private readonly pictures = new Map<string, SimPicture>()
  /** The rows of a display's next picture, until the board says that it is whole. */
  private readonly rows = new Map<string, Told[]>()
  private readonly handlers = new Set<() => void>()
  private readonly pictureHandlers = new Set<() => void>()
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

  /** What a display shows now. */
  picture(id: string): SimPicture | undefined {
    return this.pictures.get(id)
  }

  /** The controls changed; a display's picture tells by itself (`subscribePictures`). */
  subscribe(handler: () => void): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  subscribePictures(handler: () => void): () => void {
    this.pictureHandlers.add(handler)
    return () => this.pictureHandlers.delete(handler)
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
    this.clear()
    this.rest = ''
    this.tell()
    this.tellPictures()
  }

  private clear(): void {
    this.table.clear()
    this.texts.clear()
    this.pictures.clear()
    this.rows.clear()
  }

  private say(line: string): Promise<void> {
    return this.bridge.write('hardware', new TextEncoder().encode(`${line}\n`))
  }

  private take(text: string): void {
    const lines = (this.rest + text).split('\n')
    this.rest = lines.pop()!
    let changed = false
    let drawn = false
    for (const line of lines) {
      const told = parse(line)
      if (told?.id !== undefined && told.row !== undefined) {
        const rows = this.rows.get(told.id)
        if (rows) rows.push(told)
        else this.rows.set(told.id, [told])
      } else if (told?.id !== undefined && told.shown) {
        this.draw(told.id)
        drawn = true
      } else if (told) {
        this.apply(told)
        changed = true
      }
    }
    if (changed) this.tell()
    if (changed || drawn) this.tellPictures()
  }

  /** Every row at once: a picture never shows with a part of the next one. */
  private draw(id: string): void {
    const picture = this.pictures.get(id)
    if (picture) {
      for (const { row, runs } of this.rows.get(id) ?? []) drawRow(picture, row!, unhex(runs ?? ''))
      this.pictures.set(id, { ...picture })
    }
    this.rows.delete(id)
  }

  private apply(told: Told): void {
    if (told.boot) {
      this.clear()
      for (const [id, value] of this.wanted) void this.say(`set ${id} ${value}`).catch(() => undefined)
      return
    }
    const { id, tx, gone, boot: _boot, ...change } = told
    if (id === undefined) return
    if (tx !== undefined) this.texts.set(id, (this.sent(id) + new TextDecoder().decode(unhex(tx))).slice(-SENT_MAX))
    else if (gone) {
      this.table.delete(id)
      this.pictures.delete(id)
    } else if (this.table.has(id) || change.kind) {
      this.table.set(id, { ...this.table.get(id), ...change, id } as SimControl)
      const { width, height } = change
      const now = this.pictures.get(id)
      if (width !== undefined && height !== undefined && (now?.width !== width || now.height !== height)) this.pictures.set(id, blank(width, height))
    }
  }

  private tellPictures(): void {
    this.pictureHandlers.forEach((handler) => handler())
  }

  private tell(): void {
    this.list = inOrder(this.table.values())
    this.handlers.forEach((handler) => handler())
  }
}

/** A line of the board: its start, a control's description, its new value, its end, bytes of a serial line in hex, a row of a display's next picture, or that this one is whole. */
type Told = Partial<SimControl> & { readonly boot?: number; readonly gone?: boolean; readonly tx?: string; readonly row?: number; readonly runs?: string; readonly shown?: boolean }

/** A line cut by the board's restart is no JSON: undefined. */
const parse = (line: string): Told | undefined => {
  if (!line.startsWith('{')) return undefined
  try {
    return JSON.parse(line) as Told
  } catch {
    return undefined
  }
}
