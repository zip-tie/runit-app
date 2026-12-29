import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readPackage } from '../library/packageFile'
import type { PackageFile } from '../library/packageFile'
import { imageOf, packageOf } from '../library/testPackage'
import { installImage, installPlan, listPackages, removePackage } from './packages'
import type { PackageSlot } from './packages'
import { PackageBoard, STATE } from './testPackageBoard'

describe("the board's packages", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) })
  afterEach(() => { vi.useRealTimers() })

  it('are listed over as many answers as they take', async () => {
    const board = new PackageBoard()
    Object.assign(board.places[4]!, { state: STATE('PACKAGE_STATE_LOADED'), bytes: [...imageOf(0xdeadbeef)], name: 'anna/fan', role: 1 })
    const slots = await listPackages(board.link)
    expect(slots.map((s) => s.state)).toEqual(['empty', 'empty', 'empty', 'empty', 'loaded', 'empty', 'empty', 'empty'])
    expect(slots[4]).toEqual({ slot: 4, state: 'loaded', size: 64, crc: 0xdeadbeef, name: 'anna/fan', version: '1.0.7', role: 'simulation' })
  })

  it('go in whole and in order', async () => {
    const board = new PackageBoard()
    const image = { bytes: imageOf(7, 5000), crc: 7 }
    const seen: number[] = []
    await installImage(board.link, 2, image, { onProgress: (sent) => seen.push(sent) })
    expect(board.order).toEqual(['REMOVE 2', 'BEGIN 2', 'END 2'])
    expect(Uint8Array.from(board.places[2]!.bytes)).toEqual(image.bytes)
    expect([seen[0], seen.at(-1)]).toEqual([0, 5000])
  })

  it('take the place of the one that is there', async () => {
    const board = new PackageBoard()
    await installImage(board.link, 2, { bytes: imageOf(7), crc: 7 })
    await installImage(board.link, 2, { bytes: imageOf(8), crc: 8 })
    expect((await listPackages(board.link))[2]).toMatchObject({ state: 'loaded', crc: 8 })
  })

  it('start anew when the link breaks on the way', async () => {
    const board = new PackageBoard()
    board.breakAt = 2000
    const work = installImage(board.link, 2, { bytes: imageOf(7, 5000), crc: 7 })
    await vi.advanceTimersByTimeAsync(2000)
    await work
    expect(board.order).toEqual(['REMOVE 2', 'BEGIN 2', 'BEGIN 2', 'END 2'])
    expect(board.places[2]!.bytes.length).toBe(5000)
  })

  it('leave the place empty when the board refuses the image', async () => {
    const board = new PackageBoard()
    board.refuse = true
    await expect(installImage(board.link, 2, { bytes: imageOf(7), crc: 7 })).rejects.toThrow('refused')
    expect(board.places[2]!.state).toBe(STATE('PACKAGE_STATE_EMPTY'))
  })

  it('can be removed', async () => {
    const board = new PackageBoard()
    await removePackage(board.link, 3)
    expect(board.order).toEqual(['REMOVE 3'])
  })
})

describe('installPlan', () => {
  const slot = (n: number, over: Partial<PackageSlot> = {}): PackageSlot => ({ slot: n, state: 'empty', size: 0, crc: 0, name: '', version: '0.0.0', role: 'driver', ...over })
  const loaded = (n: number, name: string, crc: number, over: Partial<PackageSlot> = {}) => slot(n, { state: 'loaded', name, crc, size: 64, ...over })
  const file = (name: string, driver: number, model?: number): Promise<PackageFile> => readPackage(packageOf({
    name, files: { 'bin/esp32s3.bin': imageOf(driver), ...(model !== undefined ? { 'bin/simulated-esp32s3.bin': imageOf(model) } : {}) },
  }))
  const places = (steps: ReturnType<typeof installPlan>) => steps.map((s) => [s.slot, s.name, s.role, s.image.crc])

  it('sends only what the board does not have in just this build', async () => {
    const [fan, pump] = [await file('anna/fan', 1), await file('anna/pump', 2)]
    expect(places(installPlan([loaded(0, 'anna/fan', 1), slot(1)], [fan, pump], { chip: 'esp32s3' }))).toEqual([[1, 'anna/pump', 'driver', 2]])
  })

  it('puts another build where the old one is', async () => {
    expect(places(installPlan([slot(0), loaded(1, 'anna/fan', 9)], [await file('anna/fan', 1)], { chip: 'esp32s3' }))).toEqual([[1, 'anna/fan', 'driver', 1]])
  })

  it('leaves a build that devices are using', async () => {
    expect(installPlan([slot(0), loaded(1, 'anna/fan', 9)], [await file('anna/fan', 1)], { chip: 'esp32s3', keep: new Set(['anna/fan']) })).toEqual([])
  })

  it('takes the models only to the simulated board', async () => {
    const fan = await file('anna/fan', 1, 5)
    expect(places(installPlan([slot(0), slot(1)], [fan], { chip: 'esp32s3', simulated: true }))).toEqual([[0, 'anna/fan', 'driver', 1], [1, 'anna/fan', 'simulation', 5]])
    expect(places(installPlan([slot(0), slot(1)], [fan], { chip: 'esp32s3' }))).toHaveLength(1)
  })

  it("takes the driver and the model of the board's chip", async () => {
    const fan = await readPackage(packageOf({ files: {
      'bin/esp32s3.bin': imageOf(1), 'bin/simulated-esp32s3.bin': imageOf(5), 'bin/esp32.bin': imageOf(2), 'bin/simulated-esp32.bin': imageOf(6),
    } }))
    expect(places(installPlan([slot(0), slot(1)], [fan], { chip: 'esp32', simulated: true }))).toEqual([[0, 'anna/fan', 'driver', 2], [1, 'anna/fan', 'simulation', 6]])
  })

  it('takes the place of a package the board refuses, never that of a good one', async () => {
    const fan = await file('anna/fan', 1)
    expect(places(installPlan([loaded(0, 'bob/lamp', 3), loaded(1, 'bob/old', 4, { state: 'refused' })], [fan], { chip: 'esp32s3' }))).toEqual([[1, 'anna/fan', 'driver', 1]])
    expect(() => installPlan([loaded(0, 'bob/lamp', 3)], [fan], { chip: 'esp32s3' })).toThrow('no place left')
  })

  it('says when a package is not built for the chip', async () => {
    const fan = await file('anna/fan', 1)
    expect(() => installPlan([slot(0)], [fan], { chip: 'esp32' })).toThrow('not built')
  })
})
