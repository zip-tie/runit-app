import { describe, expect, it } from 'vitest'
import { getRuntimeBundle } from '../bundle'
import type { ActiveBundle } from '../bundle'
import { conflictOf, withPackages } from './merge'
import { readPackage } from './packageFile'
import { packageOf } from './testPackage'

const doc = (json: object) => ({ source: 'x.json', json })
const base: ActiveBundle = {
  ...getRuntimeBundle(),
  devices: [doc({ id: 'servo', type: { id: 72 } }), doc({ id: 'fan', type_id: 20000, alias: 'Old fan' })],
  blocks: [doc({ id: 'expr' }), doc({ id: 'fan', device: { device_type: 'fan' } })],
  parts: [doc({ id: 'fan', device: 'fan' })],
  simulation: [doc({ id: 'fan' })],
  guides: { servo: '<h1>Servo</h1>', fan: '<h1>Old</h1>' },
  packages: [{ name: 'anna/fan', version: '1.0.0', license: 'MIT', devices: ['fan'] }],
}
const ids = (files: readonly { json: unknown }[]) => files.map((f) => (f.json as { id: string }).id)

describe('withPackages', () => {
  it('adds what a package brings', async () => {
    const pump = await readPackage(packageOf({ name: 'bob/pump', device: 'pump', files: { 'guide.html': '<h1>Pump</h1>', 'part_pump.json': '{"id":"pump","device":"pump"}' } }))
    const merged = withPackages(base, [pump])
    expect(ids(merged.devices)).toEqual(['servo', 'fan', 'pump'])
    expect(ids(merged.parts)).toEqual(['fan', 'pump'])
    expect(Object.keys(merged.guides)).toEqual(['servo', 'fan', 'pump'])
    expect(merged.packages.map((p) => p.name)).toEqual(['anna/fan', 'bob/pump'])
  })

  it('replaces the package of the same name whole', async () => {
    const merged = withPackages(base, [await readPackage(packageOf({ version: '2.0.0' }))])
    expect(merged.devices.map((d) => (d.json as { alias?: string }).alias)).toEqual([undefined, 'Fan'])
    expect([ids(merged.blocks), ids(merged.parts), ids(merged.simulation)]).toEqual([['expr'], [], []])
    expect(Object.keys(merged.guides)).toEqual(['servo'])
    expect(merged.packages.map((p) => p.version)).toEqual(['2.0.0'])
  })
})

describe('conflictOf', () => {
  it('lets a new type and a new version in, not a second owner of a type', async () => {
    expect(conflictOf(base, await readPackage(packageOf()))).toBeUndefined()
    expect(conflictOf(base, await readPackage(packageOf({ name: 'bob/fan' })))).toContain('from the package anna/fan')
    expect(conflictOf(base, await readPackage(packageOf({ name: 'bob/servo', device: 'servo' })))).toContain("from the board's firmware")
  })
})
