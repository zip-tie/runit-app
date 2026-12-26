import { describe, expect, it } from 'vitest'
import { overlaps } from '@ui/canvas/geometry'
import { seen, servo, withDevices } from '../../test/wiringScene'
import { asTurned, facing, freePlace, partRect, pinPoint, placesOf, PX, turned, turnedOnce, wirePath } from './placement'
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

  it('starts a wire at its pin, to the side its connector faces', () => {
    const { parts } = seen('pcb', withDevices(strip(20, 17)))
    const from = pinPoint(parts[1]!.pins[1]!, { x: 100, y: 200 })
    expect(from).toEqual({ x: 100 + 2.4 * PX, y: 200 + 5 * PX })
    expect(wirePath({ x: 0, y: 0 }, 'left', { x: 100, y: 0 })).toBe('M 0 0 C -40 0, 100 0, 100 0')
  })
})
