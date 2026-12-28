import { afterEach, describe, expect, it } from 'vitest'
import { bundledServiceCatalog, getRuntimeBundle, setRuntimeBundle } from '@backend'
import type { ActiveBundle } from '@backend'
import { packageOf } from '../../backend/library/testPackage'
import { bundledProfiles } from '../devices/profileLibrary'
import { libraryStore } from './libraryStore'
import type { OwnFiles } from './ownFiles'
// @ts-expect-error: a plain module of the build tools, without types
import { driversOf } from '../../../tools/sync-library.mjs'

const before: ActiveBundle = getRuntimeBundle()
const utf8 = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

const memory = (kept = new Map<string, Uint8Array>()): OwnFiles & { readonly kept: Map<string, Uint8Array> } => ({
  kept,
  all: async () => [...kept.values()],
  put: async (name, file) => { kept.set(name, file) },
  remove: async (name) => { kept.delete(name) },
})
const nothing = async () => { throw new Error('nothing') }
const known = () => bundledServiceCatalog().devices.has('fan')

describe('the library', () => {
  afterEach(() => { setRuntimeBundle({ ...before, enums: { enums: before.enums } }) })

  it('makes the device types of an added file known, and forgets them with it', async () => {
    const files = memory()
    const store = libraryStore(files, nothing)
    let told = 0
    store.subscribe(() => { told++ })
    await store.add(packageOf())
    expect([known(), [...store.state().own.keys()], [...files.kept.keys()], told]).toEqual([true, ['anna/fan'], ['anna/fan'], 1])
    await store.remove('anna/fan')
    expect([known(), store.state().own.size, files.kept.size]).toEqual([false, 0, 0])
  })

  it('has the added files again after a start, and says which it left out', async () => {
    const files = memory(new Map([['anna/fan', packageOf()], ['bad', new Uint8Array(40)]]))
    const store = libraryStore(files, nothing)
    await store.start()
    expect(known()).toBe(true)
    expect(store.state().problems).toEqual([expect.stringContaining('not a ZIP')])
  })

  it("keeps the board's own devices when their package is the user's file", async () => {
    const devices = () => bundledProfiles(bundledServiceCatalog()).map((p) => p.project.devices.map((d) => d.type))
    const shipped = devices()
    const ina = before.devices.find((d) => (d.json as { id: string }).id === 'ina3221')!
    await libraryStore(memory(), nothing).add(packageOf({ name: 'runit/ina3221', version: '9.0.0', device: 'ina3221', files: { 'device_ina3221.json': JSON.stringify(ina.json) } }))
    expect(getRuntimeBundle().packages.find((p) => p.name === 'runit/ina3221')?.version).toBe('9.0.0')
    expect(devices()).toEqual(shipped)
  })

  it('refuses a second owner of a device type and keeps what it had', async () => {
    const files = memory()
    const store = libraryStore(files, nothing)
    await store.add(packageOf())
    await expect(store.add(packageOf({ name: 'bob/fan' }))).rejects.toThrow('anna/fan')
    await expect(store.add(packageOf({ name: 'bob/servo', device: 'servo' }))).rejects.toThrow('firmware')
    expect([...files.kept.keys()]).toEqual(['anna/fan'])
  })

  it('gives the package the app came with, and the own one of the same name before it', async () => {
    const load = async (path: string) => (path === 'library.json' ? utf8({ packages: [{ name: 'anna/fan', file: 'fan.runitpkg' }] }) : packageOf())
    const store = libraryStore(memory(), load)
    expect((await store.file('anna/fan')).about.version).toBe('1.2.3')
    await store.add(packageOf({ version: '2.0.0' }))
    expect((await store.file('anna/fan')).about.version).toBe('2.0.0')
    await expect(store.file('bob/pump')).rejects.toThrow('add its file')
  })

  it("has the C of the firmware's drivers, read once, and none of a type it does not know", async () => {
    let reads = 0
    const store = libraryStore(memory(), async () => { reads++; return utf8({ servo: { 'device_servo.c': 'int x;' } }) })
    expect(await store.driver('servo')).toEqual({ 'device_servo.c': 'int x;' })
    expect(await store.driver('fan')).toEqual({})
    expect(reads).toBe(1)
  })
})

describe('the C of the drivers put together', () => {
  it('is that of each type: the driver first, then its headers, then what is deeper, without the tests', () => {
    const files = {
      'soc/device_led/device_led.json': '{"id":"led"}', 'soc/device_led/device_led_ops.h': 'ops', 'soc/device_led/a.c': 'a', 'soc/device_led/device_led.c': 'main',
      'soc/device_led/effects/e.h': 'e', 'soc/device_led/host_test/test_led.c': 't', 'soc/device_ledger/device_ledger.c': 'other',
    }
    expect(driversOf(files)).toEqual({ led: { 'device_led.c': 'main', 'a.c': 'a', 'device_led_ops.h': 'ops', 'effects/e.h': 'e' } })
    expect(Object.keys(driversOf(files).led)[0]).toBe('device_led.c')
  })
})
