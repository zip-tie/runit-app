import { describe, expect, it } from 'vitest'
import { seen, servo, withDevices, pinOf, role } from '../../test/wiringScene'
import { placesOf } from './placement'
import { choicesOn, connectorsOf, drawingOf, fitting, lineOf, lineView, linkView, namesOf, partAt, pinNear, pinTitle, shareOf, turnOf } from './view'
import { supplyOf } from './supply'
import { BOARD_PART, pinFit } from './wiring'
import { dotSize } from './WireView'

const strip = (count: number) => withDevices({ id: 20, type: 'led_strip', name: 'Strip', config: { count } })

describe('the line of a supply', () => {
  const plugged = withDevices(servo({ pwm_pin: { device: 3, pin: 0 } }))

  it('is its wires with their pins and what they feed, not the signals beside them nor the board', () => {
    const { ctx, parts, wires } = seen('pcb', plugged)
    const { nets, hints } = supplyOf(ctx, plugged, parts, wires, 'run')
    const line = lineOf(nets[0]!, wires)
    const [load] = wires.filter((w) => w.from.role.kind === 'load')
    expect([...line.wires]).toEqual([load!.key])
    expect([...line.pins]).toEqual([load!.from.key, load!.to.key])
    expect([...line.parts]).toEqual(['d20'])
    expect(hints[0]!.net).toBe(nets[0]!.id)
    // The view holds the part, and the pin on the board, not the whole board.
    const places = placesOf(parts, wires, [])
    expect(lineView(parts, places, line)).toHaveLength(2)
  })

  it('of a cable is its pins and the board it feeds', () => {
    const { parts } = seen('pcb', plugged)
    const pins = parts[0]!.pins.filter((p) => p.shape === 'xt60')
    const line = lineOf({ wires: [], cable: { key: 'c', pin: pins[0]!, ground: pins[1]!, feed: { to: { pin: pins[0]!.id }, kind: 'battery' } } }, [])
    expect([...line.pins]).toEqual(pins.slice(0, 2).map((p) => p.key))
    expect([...line.parts]).toEqual([BOARD_PART])
  })
})

describe('a drawing', () => {
  it('repeats the piece of a strip for every LED, inside its size', () => {
    for (const count of [7, 60]) {
      const part = seen('devkit', strip(count)).parts[1]!
      const at = [...drawingOf(part).matchAll(/<g transform="translate\(([\d.]+) (\d+)\)"><rect/g)].map((m) => [Number(m[1]), Number(m[2])] as const)
      expect(drawingOf(part).split('part-lamp').length - 1).toBe(count)
      expect(at).toHaveLength(count)
      expect(Math.max(...at.map(([x]) => x)) + part.def.repeat!.width).toBeCloseTo(part.w, 6)
      expect(Math.max(...at.map(([, y]) => y)) + part.def.size.h).toBe(part.h)
    }
  })

  it('turns by what the part reads, half way while it reads nothing', () => {
    const part = seen('devkit', withDevices(servo())).parts[1]!
    const config = { min_us: 500, max_us: 2500 }
    expect([500, 1000, 2500, 9000, 0, undefined].map((us) => shareOf(part, config, us))).toEqual([0, 0.25, 1, 1, 0.5, 0.5])
    expect(turnOf('22.6 14.1 -90 90', 0.25)).toBe('translate(22.6px, 14.1px) rotate(-45deg) translate(-22.6px, -14.1px)')
  })
})

describe('the names', () => {
  const names = (kind: string) => namesOf(seen(kind, withDevices(servo())).parts[0]!)

  it('stand beside the pins, inside the board', () => {
    const [first] = names('devkit')
    expect(first).toMatchObject({ text: '3V3', anchor: 'start', turned: false })
    expect(names('devkit').find((n) => n.key.startsWith('board:j3'))!.anchor).toBe('end')
  })

  it('give a row that runs into the board its connector\'s name, once', () => {
    expect(names('pcb').filter((n) => n.text === 'PWM 3')).toHaveLength(1)
    expect(names('pcb').some((n) => n.text === 'SIG')).toBe(false)
  })

  it('stand on the outer sides of a double header', () => {
    const anchor = (connector: string) => names('wrover_kit').find((n) => n.key.startsWith(`board:${connector}.`))!.anchor
    expect([anchor('jp1a'), anchor('jp1b')]).toEqual(['end', 'start'])
  })

  it('are as printed on the part, and on the body of a terminal', () => {
    expect(names('devkit').filter((n) => n.key.startsWith('board:j3')).slice(0, 4).map((n) => n.text)).toEqual(['G', 'TX', 'RX', '1'])
    expect(names('pcb').find((n) => n.text === 'OUT1')).toMatchObject({ anchor: 'middle', turned: false })
    const pwm = namesOf(seen('pcb', withDevices({ id: 20, type: 'pca9685', name: 'PWM', config: {} })).parts[1]!)
    expect(pwm.filter((n) => /^d20:ch\d/.test(n.key)).map((n) => n.text)).toEqual(Array.from({ length: 16 }, (_, i) => String(i)))
  })

  it('tell two supplies of one terminal block apart by their rails', () => {
    const rails = connectorsOf(seen('pcb', withDevices()).parts[0]!).find((c) => c.id === 'rails')!
    expect(rails.pins.map((p) => p.label)).toEqual(['GND', 'Rail A', 'GND', 'Rail B'])
  })
})

describe('what is under a finger', () => {
  const { ctx, parts, wires } = seen('pcb', withDevices(servo()))
  const places = placesOf(parts, wires, [{ device: 20, x: 1000, y: 0 }])
  const signal = pinOf(parts, 'd20', role('use'))
  const fits = fitting(parts, signal, (a, b) => pinFit(ctx, parts, a, b))
  const board = parts[0]!

  it('is the nearest pin in reach, of those asked for', () => {
    const pwm3 = pinOf(parts, BOARD_PART, (p) => p.connector === 'pwm3' && p.label === 'SIG')
    const at = { x: pwm3.x * 8 + 4, y: pwm3.y * 8 - 3 }
    expect(pinNear(parts, places, at, 10)).toBe(pwm3)
    expect(pinNear(parts, places, at, 2)).toBeUndefined()
    expect(pinNear(parts, places, at, 60, (p) => p.role.kind === 'ground')?.label).toBe('GND')
  })

  it('is the part, with its name', () => {
    expect(partAt(parts, places, { x: 1010, y: -10 })?.key).toBe('d20')
    expect(partAt(parts, places, { x: 5000, y: 0 })).toBeUndefined()
  })

  it('offers the pins that fit, of a kind only the nearest', () => {
    expect(choicesOn(board, { x: 0, y: 0 }, { x: 0, y: 0 }, fits).every((p) => fits.has(p.key))).toBe(true)
    const ground = pinOf(parts, 'd20', role('ground'))
    const grounds = fitting(parts, ground, (a, b) => pinFit(ctx, parts, a, b))
    expect(grounds.size).toBeGreaterThan(5)
    const near = choicesOn(board, { x: 0, y: 0 }, { x: 10, y: 115 * 8 }, grounds)
    expect(near.map((p) => p.connector)).toEqual(['pwm0'])
  })

  it('is shown with the nearest pin it may go to', () => {
    const [own, to] = linkView(parts, places, signal, fits)
    const middle = (r: typeof own) => ({ x: r!.x + r!.width / 2, y: r!.y + r!.height / 2 })
    expect(middle(own)).toEqual({ x: 1000 + signal.x * 8, y: signal.y * 8 })
    expect(fits.has(pinNear(parts, places, middle(to), 0.1)!.key)).toBe(true)
    expect(linkView(parts, places, signal, new Set())).toHaveLength(1)
  })

  it('has a dot as big as its neighbours let it, far away too', () => {
    expect([2, 1, 0.25].map((zoom) => dotSize('wiring-pin is-fit', zoom))).toEqual([6.4, 7, 8.6])
    expect([1, 0.25].map((zoom) => dotSize('wiring-pin is-off', zoom))).toEqual([5, 5])
    // Two pins of a header are 2.54 mm apart.
    expect(2 * dotSize('is-over', 0.1)).toBeLessThan(2.54 * 8)
  })

  it('is called by its connector where that says more', () => {
    expect(pinTitle(board, pinOf(parts, BOARD_PART, (p) => p.connector === 'pwm3' && p.label === 'VCC'))).toBe('runIT PCB r1: PWM 3, VCC')
    expect(pinTitle(parts[1]!, signal)).toBe('Arm: PWM pin')
  })
})
