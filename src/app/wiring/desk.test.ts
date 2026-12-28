import { describe, expect, it } from 'vitest'
import { overlaps } from '@ui/canvas/geometry'
import { seen, servo, withDevices } from '../../test/wiringScene'
import { bundledBoard, BOARD_KINDS } from '../devices/boardDescriptor'
import { emptyPart } from '../project/projectFile'
import type { BoardLink, BoardPart } from '../project/projectFile'
import { consolePins, deskPlaces, linksOn, rectsOf, settledBoard } from './desk'
import type { DeskBoard } from './desk'
import { pinPoint } from './placement'
import type { WireEndAt } from './placement'
import { EMPTY_WIRING } from './projectWiring'
import { sceneOf } from './scene'
import { BOARD_PART } from './wiring'

const board = (id: number, kind: string, part: BoardPart = emptyPart()): DeskBoard => {
  const { ctx } = seen(kind, part)
  return { id, name: `Board ${id}`, board: ctx.board, scene: sceneOf(ctx, part.wiring ?? EMPTY_WIRING) }
}
const rover = board(1, 'pcb', withDevices(servo({ pwm_pin: { device: 3, pin: 0 } })))
const sensors = board(2, 'devkit', withDevices(servo({ pwm_pin: { device: 0, pin: 6 } })))
const panel = board(3, 'wrover_kit')
const all = [rover, sensors, panel]

const clear = (places: ReadonlyMap<number, { x: number; y: number }>) => {
  const rects = all.map((b) => rectsOf(b.scene, places.get(b.id)))
  return rects.every((a, i) => rects.slice(i + 1).every((b) => !a.some((x) => b.some((y) => overlaps(x, y)))))
}

describe('the boards on one canvas', () => {
  it('stand beside each other with their devices, none on another', () => {
    const places = deskPlaces(all)
    expect(places.get(1)).toEqual({ x: 0, y: 0 })
    expect(clear(places)).toBe(true)
    expect(places.get(2)!.x).toBeLessThan(places.get(3)!.x)
  })

  it('stay where the user put them, the others beside them', () => {
    const places = deskPlaces(all, [{ board: 2, x: -3000, y: 40 }, { board: 9, x: 0, y: 0 }])
    expect(places.get(2)).toEqual({ x: -3000, y: 40 })
    expect(places.size).toBe(3)
    expect(clear(places)).toBe(true)
  })

  it('let go on another, one goes beside it; let go in a free place, it stays there', () => {
    const taken = rectsOf(rover.scene, { x: 0, y: 0 })
    const beside = settledBoard(sensors.scene, { x: 100, y: 100 }, taken)
    expect(rectsOf(sensors.scene, beside).some((a) => taken.some((b) => overlaps(a, b)))).toBe(false)
    expect(settledBoard(sensors.scene, { x: 9001, y: 7 }, taken)).toEqual({ x: 9001, y: 7 })
  })
})

describe('the links between the boards', () => {
  const wire = { uart: 1, tx: 18, rx: 17, baud: 921600 }
  const uart: BoardLink = { kind: 'uart', wire, from: 1, to: 2 }
  const places = deskPlaces(all)

  it('come in on the console, which every bundled board names', () => {
    for (const kind of BOARD_KINDS) expect(Object.keys(consolePins(bundledBoard(kind))), kind).toEqual(['tx', 'rx'])
  })

  it('over a wire go from what one sends to what the other hears, and back', () => {
    const lines = linksOn(all, places, [uart])
    const on = (b: DeskBoard, pin: number) => {
      const part = b.scene.parts.find((p) => p.key === BOARD_PART)!
      return pinPoint(part.pins.find((p) => p.role.kind === 'pin' && p.role.at.device === 0 && p.role.at.pin === pin)!, places.get(b.id)!)
    }
    const { tx, rx } = consolePins(sensors.board)
    expect(lines.map((l) => [(l.from as WireEndAt).pin, (l.to as WireEndAt).pin])).toEqual([[on(rover, 18), on(sensors, rx!)], [on(rover, 17), on(sensors, tx!)]])
  })

  it('are one line where there is no pin to show: over the air, or a pin on no connector', () => {
    const ble: BoardLink = { kind: 'ble', link: { addr: 'AA:00:00:00:00:03', addrType: 0 }, from: 2, to: 3 }
    const [air, ...more] = linksOn(all, places, [ble])
    expect([air!.name, air!.pins, more]).toEqual(['Bluetooth', undefined, []])
    expect(linksOn(all, places, [{ ...uart, wire: { ...wire, tx: 26 } }])).toHaveLength(1)
  })

  it('with an end that is not known are not drawn', () => {
    const { to: _to, ...open } = uart
    expect(linksOn(all, places, [open])).toEqual([])
  })
})
