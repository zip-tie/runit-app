import { describe, expect, it } from 'vitest'
import { overlaps } from '@ui/canvas/geometry'
import { seen, servo, withDevices } from '../../test/wiringScene'
import { asTurned, endPaths, facing, freePlace, outsidePath, partRect, placesOf, PX, stubPath, turned, turnedOnce, wireEnd, wirePath } from './placement'
import { BOARD_PART } from './wiring'

const strip = (id: number, pin: number) => ({ id, type: 'led_strip', name: `Strip ${id}`, config: { count: 21, pin: { device: 0, pin } } })

describe('where the parts stand', () => {
  it('puts every part beside the board, on the side it is wired to, never one on another', () => {
    const { parts, wires } = seen('pcb', withDevices(strip(20, 17), strip(21, 18), servo(), { id: 22, type: 'dc_motor', name: 'Track', config: { bridge: 5, channel: 0 } }))
    const places = placesOf(parts, wires, [])
    const rects = parts.map((p) => partRect(p, places.get(p.key)!))
    rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(overlaps(a, b)).toBe(false)))
    expect(places.get(BOARD_PART)).toEqual({ x: 0, y: 0 })
    expect(places.get('d20')!.x).toBeLessThan(0)
    expect(places.get('d22')!.x).toBeGreaterThan(parts[0]!.w * PX)
  })

  it('keeps a part where the user put it', () => {
    const { parts, wires } = seen('pcb', withDevices(servo()))
    expect(placesOf(parts, wires, [{ device: 20, x: 900, y: -40 }]).get('d20')).toEqual({ x: 900, y: -40 })
  })

  it('moves a part let go on another beside it', () => {
    const { parts } = seen('pcb', withDevices(servo()))
    const board = partRect(parts[0]!, { x: 0, y: 0 })
    expect(overlaps(partRect(parts[1]!, freePlace(parts[1]!, { x: 100, y: 100 }, [board])), board)).toBe(false)
  })
})

describe('how a part faces', () => {
  it('turns a part left of the board round, so its pins face the board, and leaves one on its right', () => {
    const { parts } = seen('pcb', withDevices(strip(20, 17)))
    const at = (x: number) => facing(parts, new Map([[BOARD_PART, { x: 0, y: 0 }], ['d20', { x, y: 0 }]]), [])[1]!
    const [left, right] = [at(-2000), at(2000)]
    const [as, pin] = [parts[1]!, parts[1]!.pins[0]!]
    expect(left).toMatchObject({ turn: 2, w: as.w, h: as.h })
    expect(left.pins[0]).toMatchObject({ side: 'right', x: as.w - pin.x, y: as.h - pin.y })
    expect(right).toBe(as)
  })

  it('leaves a part as the user turned it', () => {
    const { parts } = seen('pcb', withDevices(strip(20, 17)))
    const kept = [{ device: 20, x: -2000, y: 0, turn: 0 as const }]
    expect(facing(asTurned(parts, kept), new Map([[BOARD_PART, { x: 0, y: 0 }], ['d20', { x: -2000, y: 0 }]]), kept)[1]!.turn).toBe(0)
    expect(asTurned(parts, [{ ...kept[0]!, turn: 3 }])[1]).toMatchObject({ turn: 3, w: parts[1]!.h, h: parts[1]!.w })
  })

  it('turns by quarters with its pins, and is as before after four', () => {
    const part = seen('pcb', withDevices(servo())).parts[1]!
    const [pin, once] = [part.pins[0]!, turned(part, 1)]
    expect(once).toMatchObject({ w: part.h, h: part.w, turn: 1 })
    expect(once.pins[0]).toMatchObject({ x: part.h - pin.y, y: pin.x, side: 'top' })
    const round = turned(part, 4)
    expect(round).toMatchObject({ w: part.w, h: part.h, turn: 0 })
    round.pins.forEach((p, i) => { expect(p.side).toBe(part.pins[i]!.side); expect(p.x).toBeCloseTo(part.pins[i]!.x, 9); expect(p.y).toBeCloseTo(part.pins[i]!.y, 9) })
  })

  it('keeps its middle where it is when it is turned', () => {
    const part = seen('pcb', withDevices(servo())).parts[1]!
    const { part: next, at } = turnedOnce(part, { x: 100, y: 50 })
    expect([at.x + (next.w * PX) / 2, at.y + (next.h * PX) / 2]).toEqual([100 + (part.w * PX) / 2, 50 + (part.h * PX) / 2])
  })

})

describe('a wire', () => {
  const { parts } = seen('pcb', withDevices(strip(20, 17)))
  const [board, led] = [parts[0]!, parts[1]!]
  const ends = (path: string) => { const at = path.match(/-?[\d.]+(e-?\d+)?/g)!.map(Number); return [at.slice(0, 2), at.slice(-2)] }

  it('starts at its pin and comes out to the side its connector faces', () => {
    const { pin, exit, side } = wireEnd(led, led.pins[1]!, { x: 100, y: 200 })
    expect(pin).toEqual({ x: 100 + 2.4 * PX, y: 200 + 5 * PX })
    expect(side).toBe('left')
    expect(exit.x).toBeLessThan(pin.x)
    expect(exit.y).toBe(pin.y)
  })

  it('comes out beside the others of its row, past all their pins', () => {
    const row = board.pins.filter((p) => p.connector === 'pwm3').map((p) => wireEnd(board, p, { x: 0, y: 0 }).exit)
    expect(new Set(row.map((p) => p.x.toFixed(3))).size).toBe(1)
    expect(row[0]!.x).toBeLessThan(0)
    expect(new Set(row.map((p) => p.y.toFixed(3))).size).toBe(3)
    const next = board.pins.filter((p) => p.connector === 'pwm2').map((p) => wireEnd(board, p, { x: 0, y: 0 }).exit.y)
    expect(Math.min(...next)).toBeGreaterThan(Math.max(...row.map((p) => p.y)))
  })

  it('comes out over the edge of the board, from a pin farther in too, between the pins in its way', () => {
    const endOn = (connector: string) => wireEnd(board, board.pins.find((p) => p.connector === connector)!, { x: 0, y: 0 })
    expect(Math.abs(endOn('i2c').exit.x - endOn('i2c').pin.x) / PX).toBeCloseTo(2.8, 6)
    const { pin, exit, between } = endOn('io')
    expect(exit.x).toBeLessThan(0)
    expect(between!.y).toBe(exit.y)
    const passed = board.pins.filter((p) => p.x * PX < pin.x && p.x * PX > exit.x).map((p) => Math.abs(p.y * PX - exit.y))
    expect(Math.min(...passed)).toBeCloseTo(1.27 * PX, 6)
    expect(endOn('i2c').between).toBeUndefined()
  })

  it('goes from pin to pin, its first piece the one on the connector; one being drawn ends at the pointer', () => {
    const [a, b] = [wireEnd(led, led.pins[1]!, { x: 900, y: 0 }), wireEnd(board, board.pins[0]!, { x: 0, y: 0 })]
    expect(ends(wirePath(a, b))).toEqual([[a.pin.x, a.pin.y], [b.pin.x, b.pin.y]])
    expect(wirePath(a, b).startsWith(stubPath(a))).toBe(true)
    expect(ends(wirePath(a, { x: 5, y: 7 }))[1]).toEqual([5, 7])
  })

  it('has on the part ends that hide each other: the edge\'s under the colour, the light\'s where the colour\'s is', () => {
    const at = wireEnd(board, board.pins[0]!, { x: 0, y: 0 })
    for (const [side, x, y] of [['left', -1, 0], ['right', 1, 0], ['top', 0, -1], ['bottom', 0, 1]] as const) {
      const { edge, line, light } = endPaths({ ...at, side })
      const out = (d: string) => (ends(d)[1]![0]! - at.exit.x) * x + (ends(d)[1]![1]! - at.exit.y) * y
      expect(out(line)).toBeGreaterThan(out(edge))
      // The light is drawn 0.8 to the left and up of its path.
      expect(out(light) - 0.8 * (x + y)).toBeCloseTo(out(line))
    }
  })

  it('from outside comes from far beyond the screen, on the side of its connector', () => {
    const usb = board.pins.find((p) => p.connector === 'usb')!
    const [from, to] = ends(outsidePath(wireEnd(board, usb, { x: 0, y: 0 })))
    expect(to![0]).toBe(from![0])
    expect(to![1]! - from![1]!).toBeGreaterThan(10_000)
    // A device's comes from its other side, beside its pin.
    const [pin, far] = ends(outsidePath(wireEnd(led, led.pins[0]!, { x: 0, y: 0 }), 12))
    expect(far![0]! - pin![0]!).toBeGreaterThan(10_000)
    expect(far![1]).toBe(pin![1]! + 12)
  })
})
