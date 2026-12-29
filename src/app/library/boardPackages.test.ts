import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog, readPackage } from '@backend'
import type { PackageFile, PackageSlot, RunitLink } from '@backend'
import { imageOf, packageOf } from '../../backend/library/testPackage'
import { PackageBoard } from '../../backend/session/testPackageBoard'
import { packagesOf, packageWork } from './boardPackages'
import { replacePackages } from './replacePackages'
import { packagesOn } from './useBoardPackages'
import { stateOf } from './useLibrary'

const fan = (crc: number, size = 64): Promise<PackageFile> => readPackage(packageOf({ files: { 'bin/esp32s3.bin': imageOf(crc, size), 'bin/simulated-esp32s3.bin': imageOf(crc + 1, size) } }))
const slot = (n: number, over: Partial<PackageSlot> = {}): PackageSlot => ({ slot: n, state: 'loaded', size: 100, crc: 1, name: 'anna/fan', version: '1.2.3', role: 'driver', ...over })

describe('the packages of device types', () => {
  it('are those of the types that are not in the firmware, each once', () => {
    expect(packagesOf(['servo', 'ina3221', 'bme280', 'ina3221']).sort()).toEqual(['runit/bme280', 'runit/ina3221'])
    expect(packagesOf(['servo'])).toEqual([])
  })
})

describe('packageWork', () => {
  const needs = (crc: number, size?: number) => ({ names: ['anna/fan'], chip: 'esp32s3', file: () => fan(crc, size) })

  it('puts a package the board lacks on it, and says how far it is', async () => {
    const board = new PackageBoard()
    const shares: number[] = []
    const work = (await packageWork(board.link, needs(7, 2000)))!
    expect(board.order).toEqual([])
    await work.run((share) => shares.push(share))
    expect(board.order).toEqual(['REMOVE 0', 'BEGIN 0', 'END 0'])
    expect([shares[0], shares.at(-1)]).toEqual([0, 1])
  })

  it('has nothing to do when the board has just this build, or when any will do', async () => {
    const board = new PackageBoard()
    await (await packageWork(board.link, needs(7)))!.run()
    expect(await packageWork(board.link, needs(7))).toBeUndefined()
    expect(await packageWork(board.link, { ...needs(8), keep: 'all' })).toBeUndefined()
    expect((await packageWork(board.link, needs(8)))!.steps.map((s) => s.slot)).toEqual([0])
  })

  it("brings the chip's model to the simulated board, the driver first", async () => {
    const board = new PackageBoard()
    board.simulated = true
    await (await packageWork(board.link, needs(7)))!.run()
    expect(board.order).toEqual(['REMOVE 0', 'BEGIN 0', 'END 0', 'REMOVE 1', 'BEGIN 1', 'END 1'])
  })

  it('asks the board for nothing when no package is needed', async () => {
    expect(await packageWork({} as RunitLink, { names: [], chip: 'esp32s3' })).toBeUndefined()
  })
})

describe("the board's packages in the library", () => {
  it('are one each, the driver to go before the model', () => {
    const slots = [slot(0, { role: 'simulation', size: 30 }), slot(3), slot(4, { state: 'empty', name: '' }), slot(5, { name: 'anna/apple', state: 'refused' })]
    expect(packagesOn(slots)).toEqual([
      { name: 'anna/apple', version: '1.2.3', bytes: 100, refused: true, slots: [5] },
      { name: 'anna/fan', version: '1.2.3', bytes: 130, refused: false, slots: [3, 0] },
    ])
  })

  it('say how an element stands on the board', () => {
    const pack = { name: 'anna/fan', version: '1.10.0' } as never
    const on = (over: Partial<PackageSlot> = {}) => new Map(packagesOn([slot(0, over)]).map((p) => [p.name, p]))
    expect(stateOf({}, on())).toBe('built-in')
    expect(stateOf({ pack }, undefined)).toBe('unknown')
    expect(stateOf({ pack }, new Map())).toBe('absent')
    expect(stateOf({ pack }, on({ version: '1.9.0' }))).toBe('update')
    expect(stateOf({ pack }, on({ version: '1.10.0' }))).toBe('installed')
    expect(stateOf({ pack }, on({ state: 'refused' }))).toBe('refused')
  })
})

describe('replacePackages', () => {
  /** A board that starts anew at once, and what was asked of it. */
  const running = () => {
    const did: string[] = []
    const catalog = bundledServiceCatalog()
    const link = {
      state: 'connected', session: { bootId: 1 }, defs: new PackageBoard().defs, catalog,
      onStatus: () => () => undefined,
      request: (_request: unknown, options?: { label?: string }) => {
        const label = options?.label ?? ''
        if (/RESTART/.test(label)) { link.session = { bootId: link.session.bootId + 1 }; did.push('restart') }
        if (/sweep/.test(label)) did.push('sweep')
        return Promise.resolve(new Uint8Array(0))
      },
    }
    const step = (name: string) => () => { did.push(name); return Promise.resolve() }
    return { did, link: link as unknown as RunitLink, catalog, step }
  }

  it("removes the project's devices, installs and restarts", async () => {
    const { did, link, catalog, step } = running()
    await replacePackages(link, catalog, { work: async () => ({ steps: [], run: step('install') }) })
    expect(did).toEqual(['sweep', 'install', 'restart'])
  })

  it("starts the board without its profile while the board's own devices use the package", async () => {
    const { did, link, catalog, step } = running()
    await replacePackages(link, catalog, { work: async () => ({ steps: [], run: step('install') }), profile: { erase: step('erase'), write: step('write') } })
    expect(did).toEqual(['erase', 'restart', 'sweep', 'install', 'write', 'restart'])
  })

  it('puts the profile back when the packages could not be sent', async () => {
    const { did, link, catalog, step } = running()
    const work = () => Promise.reject(new Error('no file'))
    await expect(replacePackages(link, catalog, { work, profile: { erase: step('erase'), write: step('write') } })).rejects.toThrow('no file')
    expect(did.slice(-2)).toEqual(['write', 'restart'])
  })
})
