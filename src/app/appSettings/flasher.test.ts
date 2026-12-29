import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flashFirmware } from './flasher'
import type { FirmwareManifest } from './flasher'

/** The connected chip as esptool-js tells it: `main()` answers a description, `chip.CHIP_NAME` is the name. */
const board = vi.hoisted(() => ({ name: '', description: '', writeFlash: vi.fn(), after: vi.fn(), line: vi.fn(), disconnect: vi.fn() }))

vi.mock('esptool-js', () => ({
  Transport: class {
    disconnect = board.disconnect
    setDTR = async (on: boolean) => board.line('DTR', on)
    setRTS = async (on: boolean) => board.line('RTS', on)
  },
  ESPLoader: class {
    chip = { CHIP_NAME: board.name }
    main = async () => board.description
    writeFlash = board.writeFlash
    after = board.after
  },
}))

const image = (id: string, chip: string) => ({
  id, chip, label: chip, flashMode: 'dio', flashFreq: '80m', flashSize: '4MB', totalBytes: 1,
  parts: [{ address: 0x10000, file: `${id}/runIT.bin`, name: 'runIT.bin', size: 1 }],
})
const manifest: FirmwareManifest = { images: [image('esp32s3', 'ESP32-S3'), image('esp32', 'ESP32')] }

const flash = (target: string) =>
  flashFirmware({ target, manifest, baudrate: 460800, eraseAll: false, onLog: () => {}, onProgress: () => {} })

describe('flashFirmware', () => {
  let fetched: string[]

  beforeEach(() => {
    fetched = []
    vi.stubGlobal('navigator', { serial: { requestPort: async () => ({}) } })
    vi.stubGlobal('fetch', async (path: string) => {
      fetched.push(path)
      return new Response(new Uint8Array([1]))
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it.each([
    ['ESP32-S3', 'ESP32-S3 (QFN56) (revision v0.2)', 'auto', 'esp32s3'],
    ['ESP32', 'ESP32-D0WD-V3 (revision 3)', 'auto', 'esp32'],
    ['ESP32-S3', 'ESP32-S3 (QFN56) (revision v0.2)', 'esp32s3', 'esp32s3'],
  ])('writes the image of the %s, described as "%s", for the target %s', async (name, description, target, id) => {
    Object.assign(board, { name, description })

    const done = await flash(target)

    expect(fetched).toEqual([`./firmware/${id}/runIT.bin`])
    expect(board.writeFlash).toHaveBeenCalledOnce()
    expect(done.chip).toBe(name)
    expect(board.after).toHaveBeenCalledExactlyOnceWith('hard_reset')
    // The boot pin let go of and the reset held, before the loader lets go of that.
    expect(board.line.mock.calls).toEqual([['DTR', false], ['RTS', true]])
    expect(board.line.mock.invocationCallOrder[1]!).toBeLessThan(board.after.mock.invocationCallOrder[0]!)
  })

  it('refuses the image of another chip, and starts the board again', async () => {
    Object.assign(board, { name: 'ESP32-S3', description: 'ESP32-S3 (QFN56) (revision v0.2)' })

    await expect(flash('esp32')).rejects.toThrow('Chip mismatch: connected board is ESP32-S3')

    expect(board.writeFlash).not.toHaveBeenCalled()
    expect(board.after).toHaveBeenCalledExactlyOnceWith('hard_reset')
    expect(board.line.mock.calls).toEqual([['DTR', false], ['RTS', true]])
    expect(board.disconnect).toHaveBeenCalledOnce()
  })
})
