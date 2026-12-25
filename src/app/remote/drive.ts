import type { ChannelInput, PadInput } from './panel'
import type { ChannelKind } from './widgetLibrary'
import { restOf } from './panel'

/*
 * What moves the controls, pure: the pointer, a gamepad and the keyboard, as places 0 to 1 of each channel. The pointer comes
 * before the gamepad, the gamepad before the keys. A sprung control follows what holds it and goes to its rest when nothing
 * does; one that stays is moved by keys and gamepad at a pace (`FULL_TRAVEL_MS` from end to end, unless it is tuned). A flag that
 * stays is flipped by a press.
 *
 * `out` hears every place a control takes; one with steps (`snap`) takes only theirs, so a move within a step says nothing. `releaseHands` lets go of what the page hears only with the focus, the pointer and the
 * keys; the gamepad goes on. `begin` takes every control with a default there, when the drive begins. `release` lets everything go, when the drive ends. What is sprung and held by nothing goes to rest.
 */

/** From one end to the other with a key held, ms. */
export const FULL_TRAVEL_MS = 1000
/** An axis this near its middle is in it: no stick comes back exactly. */
export const DEAD_ZONE = 0.12

export interface DriveChannel {
  readonly key: string
  readonly kind: ChannelKind
  readonly spring: boolean
  readonly input: ChannelInput
  /** The nearest place the control may take, and how far apart they are; absent: any. */
  readonly snap?: (place: number) => number
  readonly step?: number
  /** The place of its default; absent: its rest is its kind's, and it begins where it is. */
  readonly rest?: number
}

export interface PadState {
  /** -1 to 1. */
  readonly axes: readonly number[]
  /** 0 to 1. */
  readonly buttons: readonly number[]
}

const restPlace = (c: DriveChannel): number => c.rest ?? restOf(c.kind)
const clamp = (n: number) => Math.min(1, Math.max(0, n))

/** An axis past its dead zone, still reaching both ends. */
export const pastDeadZone = (value: number, zone = DEAD_ZONE): number => {
  const size = Math.abs(value)
  return size <= zone ? 0 : Math.sign(value) * Math.min(1, (size - zone) / (1 - zone))
}

/** A level -1 to 1 made finer near 0 by `expo` (0: as it is), its ends where they were. */
export const curved = (level: number, expo = 0): number => (1 - expo) * level + expo * level ** 3

export class Drive {
  private channels = new Map<string, DriveChannel>()
  /** Where each control is, and between two steps where the user moved it to. */
  private readonly places = new Map<string, number>()
  private readonly moved = new Map<string, number>()
  private readonly touched = new Set<string>()
  private readonly down = new Set<string>()
  private pad: PadState | undefined
  /** The gamepad buttons that were down at the last look, by channel: a flag flips once a press. */
  private readonly pressed = new Set<string>()

  constructor(private readonly out: (key: string, place: number) => void) {}

  /** The panel's controls; one that is gone is let go of. */
  configure(channels: readonly DriveChannel[]): void {
    const next = new Map(channels.map((c) => [c.key, c]))
    for (const [key, channel] of this.channels) {
      if (next.has(key)) continue
      if (channel.spring) this.move(key, restPlace(channel))
      this.places.delete(key)
      this.moved.delete(key)
      this.touched.delete(key)
      this.pressed.delete(key)
    }
    this.channels = next
  }

  /** Where a control is; undefined until something moved it. */
  place(key: string): number | undefined {
    return this.places.get(key)
  }

  /** Whether the user has hold of a control: what the board says does not move it then. */
  held(key: string): boolean {
    const channel = this.channels.get(key)
    return channel !== undefined && (this.touched.has(key) || this.direction(channel) !== 0)
  }

  /** The board's value of a control nobody holds: where a flip or a key goes on from. */
  follow(key: string, place: number): void {
    const channel = this.channels.get(key)
    if (!channel || channel.spring || this.held(key)) return
    // The board has what was sent, as near as its float is.
    if (Math.abs(place - (this.places.get(key) ?? NaN)) < 1e-6) return
    this.places.set(key, clamp(place))
    this.moved.set(key, clamp(place))
  }

  touch(key: string, place: number): void {
    if (!this.channels.has(key)) return
    this.touched.add(key)
    this.move(key, clamp(place))
  }

  letGo(key: string): void {
    if (!this.touched.delete(key)) return
    this.settle(key)
  }

  flip(key: string): void {
    this.move(key, (this.places.get(key) ?? 0) >= 0.5 ? 0 : 1)
  }

  /** A key went down; true when it moves something (the page then keeps the key from doing anything else). */
  keyDown(code: string): boolean {
    const own = [...this.channels.values()].filter((c) => c.input.plus === code || c.input.minus === code)
    if (own.length === 0) return false
    if (this.down.has(code)) return true
    this.down.add(code)
    for (const c of own) {
      if (c.kind === 'flag' && !c.spring) this.flip(c.key)
      else if (c.spring) this.settle(c.key)
      // A short press moves a control by a step, however wide that is.
      else if (c.step && !this.touched.has(c.key)) this.moveBy(c, this.direction(c) * c.step)
    }
    return true
  }

  keyUp(code: string): void {
    if (!this.down.delete(code)) return
    for (const c of this.channels.values()) if (c.spring && (c.input.plus === code || c.input.minus === code)) this.settle(c.key)
  }

  /** `ms` went by; `pad` as it is now (undefined: none, so what it held is let go). */
  tick(ms: number, pad: PadState | undefined): void {
    this.pad = pad
    for (const c of this.channels.values()) {
      if (c.kind === 'flag' && !c.spring) {
        const on = this.padLevel(c) >= 0.5
        if (on && !this.pressed.has(c.key)) this.flip(c.key)
        if (on) this.pressed.add(c.key)
        else this.pressed.delete(c.key)
      } else if (c.spring) {
        if (c.input.pad || c.input.padMinus) this.settle(c.key)
      } else if (!this.touched.has(c.key)) {
        const direction = this.direction(c)
        if (direction !== 0) this.moveBy(c, (direction * ms) / (c.input.tune?.travelMs ?? FULL_TRAVEL_MS))
      }
    }
  }

  /** Lets go of the pointer and the keys: what is sprung goes where the gamepad has it, or to its rest. */
  releaseHands(): void {
    this.touched.clear()
    this.down.clear()
    for (const c of this.channels.values()) if (this.places.has(c.key)) this.settle(c.key)
  }

  /** The drive begins: a control with a default goes there, whatever the board has. */
  begin(): void {
    for (const { key, rest } of this.channels.values()) {
      if (rest === undefined) continue
      this.moved.set(key, rest)
      this.places.set(key, rest)
      this.out(key, rest)
    }
  }

  /** Lets everything go: what is sprung goes to its rest. */
  release(): void {
    this.touched.clear()
    this.down.clear()
    this.pressed.clear()
    this.pad = undefined
    for (const c of this.channels.values()) if (c.spring && this.places.has(c.key)) this.move(c.key, restPlace(c))
  }

  /** The gamepad's inputs of a channel, the one that pushes it back taken off the other: -1 to 1; 0 without one. */
  private padLevel({ input: { pad, padMinus, tune } }: DriveChannel): number {
    const level = this.padInput(pad, tune?.deadZone) - this.padInput(padMinus, tune?.deadZone)
    return curved(Math.min(1, Math.max(-1, level)), tune?.expo)
  }

  /** One input: -1 to 1 of an axis, 0 to 1 of a button. */
  private padInput(input: PadInput | undefined, deadZone: number | undefined): number {
    if (!input || !this.pad) return 0
    const raw = input.kind === 'axis' ? pastDeadZone(this.pad.axes[input.index] ?? 0, deadZone) : this.pad.buttons[input.index] ?? 0
    return input.invert ? -raw : raw
  }

  /** Which way the gamepad or the keys push a channel, -1 to 1. */
  private direction(channel: DriveChannel): number {
    const pad = this.padLevel(channel)
    if (pad !== 0) return pad
    const { plus, minus } = channel.input
    return (plus !== undefined && this.down.has(plus) ? 1 : 0) - (minus !== undefined && this.down.has(minus) ? 1 : 0)
  }

  /** A sprung control where what holds it puts it, or at rest. */
  private settle(key: string): void {
    const channel = this.channels.get(key)
    if (!channel?.spring || this.touched.has(key)) return
    const rest = restPlace(channel)
    const direction = this.direction(channel)
    this.move(key, channel.kind === 'flag' ? (direction >= 0.5 ? 1 : 0) : clamp(rest + direction * (direction > 0 ? 1 - rest : rest)))
  }

  private moveBy(channel: DriveChannel, way: number): void {
    this.move(channel.key, clamp((this.moved.get(channel.key) ?? restPlace(channel)) + way))
  }

  private move(key: string, to: number): void {
    const channel = this.channels.get(key)
    if (!channel) return
    this.moved.set(key, to)
    const place = channel.snap?.(to) ?? to
    // A sprung control nobody moved yet is at rest: going there says nothing new.
    if (place === (this.places.get(key) ?? (channel.spring ? restPlace(channel) : undefined))) return
    this.places.set(key, place)
    this.out(key, place)
  }
}
