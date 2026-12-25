import type { ChannelInput } from './panel'
import type { ChannelKind } from './widgetLibrary'
import { restOf } from './panel'

/*
 * What moves the controls, pure: the pointer, a gamepad and the keyboard, as places 0 to 1 of each channel. The pointer comes
 * before the gamepad, the gamepad before the keys. A sprung control follows what holds it and goes to its rest when nothing
 * does; one that stays is moved by keys and gamepad at a pace (`FULL_TRAVEL_MS` from end to end). A flag that stays is flipped by
 * a press.
 *
 * `out` hears every place a control takes. `release` lets everything go and sends the rest of what is sprung: the page calls it
 * when it can no longer hear the user (the window loses the focus, the drive ends).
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
}

export interface PadState {
  /** -1 to 1. */
  readonly axes: readonly number[]
  /** 0 to 1. */
  readonly buttons: readonly number[]
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))

/** An axis past its dead zone, still reaching both ends. */
export const pastDeadZone = (value: number): number => {
  const size = Math.abs(value)
  return size <= DEAD_ZONE ? 0 : Math.sign(value) * Math.min(1, (size - DEAD_ZONE) / (1 - DEAD_ZONE))
}

export class Drive {
  private channels = new Map<string, DriveChannel>()
  private readonly places = new Map<string, number>()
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
      if (channel.spring) this.move(key, restOf(channel.kind))
      this.places.delete(key)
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
    if (channel && !channel.spring && !this.held(key)) this.places.set(key, clamp(place))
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
        if (c.input.pad) this.settle(c.key)
      } else if (!this.touched.has(c.key)) {
        const direction = this.direction(c)
        if (direction !== 0) this.move(c.key, clamp((this.places.get(c.key) ?? restOf(c.kind)) + (direction * ms) / FULL_TRAVEL_MS))
      }
    }
  }

  /** Lets everything go: what is sprung goes to its rest. */
  release(): void {
    this.touched.clear()
    this.down.clear()
    this.pressed.clear()
    this.pad = undefined
    for (const c of this.channels.values()) if (c.spring && this.places.has(c.key)) this.move(c.key, restOf(c.kind))
  }

  /** The gamepad's input of a channel: -1 to 1 of an axis, 0 to 1 of a button; 0 without one. */
  private padLevel({ input: { pad } }: DriveChannel): number {
    if (!pad || !this.pad) return 0
    const raw = pad.kind === 'axis' ? pastDeadZone(this.pad.axes[pad.index] ?? 0) : this.pad.buttons[pad.index] ?? 0
    return pad.invert ? -raw : raw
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
    const rest = restOf(channel.kind)
    const direction = this.direction(channel)
    this.move(key, channel.kind === 'flag' ? (direction >= 0.5 ? 1 : 0) : clamp(rest + direction * (1 - rest)))
  }

  private move(key: string, place: number): void {
    const channel = this.channels.get(key)
    if (!channel) return
    // A sprung control nobody moved yet is at rest: going there says nothing new.
    if (place === (this.places.get(key) ?? (channel.spring ? restOf(channel.kind) : undefined))) return
    this.places.set(key, place)
    this.out(key, place)
  }
}
