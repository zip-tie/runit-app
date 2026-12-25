import { describe, expect, it, vi } from 'vitest'
import { SimHardware } from './simHardware'
import { fakeSim } from './testing'

const VOLTAGE = { id: '21.voltage_1', device: 21, type: 0x44, name: 'Voltage 1', kind: 'input', unit: 'V', scale: 1000, min: 0, max: 26000, driven: false, value: 0 }
const LEVEL = { ...VOLTAGE, id: '0.level_4', device: 0, type: 0x40, name: 'GPIO 4', kind: 'switch', unit: '', scale: 1, max: 1 }

const board = () => {
  const sim = fakeSim()
  const hardware = new SimHardware(sim.bridge)
  return { ...sim, hardware, tells: (...lines: object[]) => sim.says('hardware', lines.map((l) => `${JSON.stringify(l)}\n`).join('')) }
}

describe('SimHardware', () => {
  it('has the controls the board tells of, by device, and their new values', () => {
    const { hardware, tells } = board()

    tells(VOLTAGE, LEVEL)
    tells({ id: LEVEL.id, value: 1 })

    expect(hardware.controls).toEqual([{ ...LEVEL, value: 1 }, VOLTAGE])
  })

  it('takes a line in pieces, and none that is no JSON', () => {
    const { hardware, says } = board()
    const line = `${JSON.stringify(VOLTAGE)}\n`

    says('hardware', 'noise\n{"id":"21.vol\n')
    says('hardware', line.slice(0, 30))
    says('hardware', line.slice(30))

    expect(hardware.controls).toEqual([VOLTAGE])
  })

  it('tells once for all that came together', () => {
    const { hardware, tells } = board()
    const heard = vi.fn()
    hardware.subscribe(heard)

    tells(VOLTAGE, LEVEL)

    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('sets a value on the board, shows it at once, and sets it again when the board starts', async () => {
    const { hardware, tells, written } = board()
    tells(VOLTAGE)

    await hardware.set(VOLTAGE.id, 10000)
    expect(hardware.controls[0]!.value).toBe(10000)
    tells({ boot: 1 })

    expect(hardware.controls).toEqual([])
    expect(written('hardware')).toBe('set 21.voltage_1 10000\nset 21.voltage_1 10000\n')
  })

  it('drops the control of a device that is gone', () => {
    const { hardware, tells } = board()

    tells(VOLTAGE, LEVEL, { id: VOLTAGE.id, gone: true })

    expect(hardware.controls).toEqual([LEVEL])
  })

  it('keeps what a serial line sent and gives it what the user types', async () => {
    const { hardware, tells, written } = board()

    tells({ id: '30.line', tx: '6869' }, { id: '30.line', tx: '0a' })
    await hardware.send('30.line', 'ok')

    expect(hardware.sent('30.line')).toBe('hi\n')
    expect(written('hardware')).toBe('send 30.line 6f6b\n')
  })

  it('has no controls when the board goes off', () => {
    const { hardware, tells, ends } = board()
    tells(VOLTAGE)

    ends('QEMU ended')

    expect(hardware.controls).toEqual([])
  })
})

describe('the picture of a simulated display', () => {
  const PICTURE = { id: '21.picture', device: 21, type: 0x50, name: 'Picture', kind: 'display', unit: '%', scale: 10, min: 0, max: 1000, driven: false, value: 1000, width: 3, height: 2 }
  const WHOLE = { id: PICTURE.id, shown: true }
  const BLACK = [0, 0, 0, 255]
  const pixels = (hardware: SimHardware) => {
    const { width, pixels: all } = hardware.picture(PICTURE.id)!
    return Array.from({ length: all.length / 4 / width }, (_, y) => Array.from({ length: width }, (_, x) => [...all.slice((y * width + x) * 4, (y * width + x + 1) * 4)]))
  }

  it('draws the rows the board sends, black until then', () => {
    const { hardware, tells } = board()

    tells(PICTURE, { id: PICTURE.id, row: 1, runs: '02f80001001f' }, WHOLE)

    expect(pixels(hardware)).toEqual([[BLACK, BLACK, BLACK], [[255, 0, 0, 255], [255, 0, 0, 255], [0, 0, 255, 255]]])
  })

  it('shows the next picture once it is whole: no part of it before', () => {
    const { hardware, tells } = board()
    tells(PICTURE)
    const before = hardware.picture(PICTURE.id)
    tells({ id: PICTURE.id, row: 0, runs: '03ffff' })
    const half = hardware.picture(PICTURE.id)
    expect([half === before, half!.pixels[0]]).toEqual([true, 0])

    tells({ id: PICTURE.id, row: 1, runs: '03ffff' }, WHOLE)
    expect([hardware.picture(PICTURE.id)!.pixels[0], hardware.picture(PICTURE.id)!.pixels[12]]).toEqual([255, 255])
  })

  it('keeps to its size: a row or a run past it draws nothing there', () => {
    const { hardware, tells } = board()

    tells(PICTURE, { id: PICTURE.id, row: 0, runs: 'ffffff' }, { id: PICTURE.id, row: 2, runs: '03ffff' }, WHOLE)

    expect(pixels(hardware)).toEqual([[[255, 255, 255, 255], [255, 255, 255, 255], [255, 255, 255, 255]], [BLACK, BLACK, BLACK]])
  })

  it('tells of new rows as a new picture, and leaves the controls as they are', () => {
    const { hardware, tells } = board()
    tells(PICTURE)
    const before = { picture: hardware.picture(PICTURE.id), controls: hardware.controls }
    const heard = { picture: vi.fn(), controls: vi.fn() }
    hardware.subscribePictures(heard.picture)
    hardware.subscribe(heard.controls)

    tells({ id: PICTURE.id, row: 0, runs: '03ffff' }, { id: PICTURE.id, row: 1, runs: '03ffff' }, WHOLE)

    expect([heard.picture.mock.calls.length, heard.controls.mock.calls.length]).toEqual([1, 0])
    expect(hardware.picture(PICTURE.id)).not.toBe(before.picture)
    expect(hardware.controls).toBe(before.controls)
  })

  it('starts afresh when the display is turned, and ends with its device and with the board', () => {
    const { hardware, tells, ends } = board()
    tells(PICTURE, { id: PICTURE.id, row: 0, runs: '03ffff' }, WHOLE)

    tells({ ...PICTURE, width: 2, height: 3 })
    expect(pixels(hardware)).toEqual([[BLACK, BLACK], [BLACK, BLACK], [BLACK, BLACK]])

    tells({ id: PICTURE.id, gone: true })
    expect(hardware.picture(PICTURE.id)).toBeUndefined()

    tells(PICTURE)
    ends('QEMU ended')
    expect(hardware.picture(PICTURE.id)).toBeUndefined()
  })
})
