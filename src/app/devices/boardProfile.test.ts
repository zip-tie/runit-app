import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog, CommandError } from '@backend'
import type { RunitLink } from '@backend'
import { emptyProfile } from '../project/projectFile'
import { bundledBoard } from './boardDescriptor'
import { boardRunsProfile, chipProblem, readPlatform } from './boardProfile'
import { pinList } from './devices'

describe('the chip of a board', () => {
  const catalog = bundledServiceCatalog()
  const board = bundledBoard()
  const pinsOf = (platform: string) => pinList([...catalog.devices.values()].find((d) => d.builtin && d.platform === platform)!.pins)
  /** A board that answers its GPIO's AVAILABLE with `pins`, and nothing else. */
  const link = (pins: readonly number[]): RunitLink => {
    const answer = new DataView(new ArrayBuffer(8))
    answer.setBigUint64(0, pins.reduce((mask, pin) => mask | (1n << BigInt(pin)), 0n), true)
    return { defs: bundledLinkDefinitions(), state: 'connected', request: async () => new Uint8Array(answer.buffer) } as unknown as RunitLink
  }
  const profile = (platform?: string) => ({ ...emptyProfile('Kit'), ...(platform ? { platform } : {}) })

  it.each(['esp32', 'esp32s3'])('is told by the pins its GPIO has: %s', async (platform) => {
    expect(await readPlatform(link(pinsOf(platform)), catalog, board)).toBe(platform)
  })

  it('keeps a profile for another chip off the board, by the names of both', async () => {
    const problem = await chipProblem(link(pinsOf('esp32s3')), catalog, board, profile('esp32'))
    expect(problem).toMatch(/has an ESP32-S3.*\(Kit\) is for an ESP32: nothing was written/)
  })

  it('says nothing of the same chip, of a chip or a profile it does not know', async () => {
    expect(await chipProblem(link(pinsOf('esp32')), catalog, board, profile('esp32'))).toBeUndefined()
    expect(await chipProblem(link([0, 1, 2]), catalog, board, profile('esp32'))).toBeUndefined()
    expect(await chipProblem(link(pinsOf('esp32')), catalog, board, profile())).toBeUndefined()
  })
})

describe('the profile a board holds', () => {
  const link = (request: () => Promise<Uint8Array>): RunitLink => ({ defs: bundledLinkDefinitions(), state: 'connected', request }) as unknown as RunitLink
  /** INFO's answer: bytes, count, crc32, runs. */
  const info = (runs: number) => async () => new Uint8Array([40, 0, 2, 0, 1, 2, 3, 4, runs])
  const catalog = bundledServiceCatalog()

  it('runs unless another version of the firmware stored it', async () => {
    expect(await boardRunsProfile(link(info(1)), catalog)).toBe(true)
    expect(await boardRunsProfile(link(info(0)), catalog)).toBe(false)
  })

  it('has nothing to run without a record: one that makes no devices', async () => {
    expect(await boardRunsProfile(link(async () => { throw new CommandError('not found', 'device-error') }), catalog)).toBe(true)
  })
})
