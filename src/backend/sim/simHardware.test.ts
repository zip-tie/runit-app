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
