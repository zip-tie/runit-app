import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog, PROVIDER_COMMANDS, requestFrame } from '@backend'
import type { GattService } from '../project/projectFile'
import { gattFromRecord } from '../../test/storedFrames'
import { channelsOf, FIRST_WAY_PROVIDER, gattApply, gattProblems, gattRecord, MAX_WAY_PROVIDER, newGattChannel, ownGattService, sameGatt, servicesOf } from './gatt'

describe('gatt', () => {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()

  it('validates provider ids (range, integer, NaN, duplicates)', () => {
    const valid: GattService[] = [
      { uuid: 0x1234, characteristics: [{ provider: FIRST_WAY_PROVIDER, chr: 0x0001, framed: true, name: 'Ctrl' }] },
    ]
    expect(gattProblems(valid)).toEqual([])

    const invalid: GattService[] = [
      {
        uuid: 0x1234,
        characteristics: [
          { provider: FIRST_WAY_PROVIDER - 1, chr: 1, framed: false, name: 'Low' },
          { provider: MAX_WAY_PROVIDER + 1, chr: 2, framed: false, name: 'High' },
          { provider: Number.NaN, chr: 3, framed: false, name: 'NaN' },
          { provider: FIRST_WAY_PROVIDER + 0.5, chr: 4, framed: false, name: 'Frac' },
          { provider: FIRST_WAY_PROVIDER, chr: 5, framed: false, name: 'Dup1' },
          { provider: FIRST_WAY_PROVIDER, chr: 6, framed: false, name: 'Dup2' },
        ],
      },
    ]
    expect(gattProblems(invalid)).toHaveLength(5)
  })

  it('round-trips gattRecord and gattFromRecord', () => {
    const services: GattService[] = [
      {
        uuid: 0x180f,
        characteristics: [
          { provider: FIRST_WAY_PROVIDER, chr: 0x2a19, framed: false, name: 'Battery' },
          { provider: FIRST_WAY_PROVIDER + 1, chr: 0x2a1a, framed: true, name: 'Data' },
        ],
      },
    ]
    const frames = gattRecord(defs, catalog, services)
    expect(frames).toHaveLength(2)
    expect(gattFromRecord(defs, catalog, frames)).toEqual(services)
  })

  it('takes off the board what the project no longer has, before it makes its own', () => {
    const services: GattService[] = [{ uuid: 0x180f, characteristics: [{ provider: 0x11, chr: 0x2a19, framed: false, name: 'Battery' }] }]
    const calls = gattApply(defs, catalog, [0x10, 0x11], services)
    expect(calls.map((c) => c.command.id)).toEqual([PROVIDER_COMMANDS.remove, PROVIDER_COMMANDS.remove, PROVIDER_COMMANDS.create])
    expect(gattFromRecord(defs, catalog, calls.map((c) => requestFrame(c.request)))).toEqual(services)
    expect(gattApply(defs, catalog, [0x10], []).map((c) => c.command.id)).toEqual([PROVIDER_COMMANDS.remove])
  })

  it('compares GATT tables ignoring locked services and ordering, and exposes ownGattService()', () => {
    const project: GattService[] = [
      { uuid: 0x2000, characteristics: [{ provider: 0x10, chr: 0x2002, framed: false, name: 'B' }, { provider: 0x11, chr: 0x2001, framed: false, name: 'A' }] },
    ]
    const live = [
      { uuid: 0xee00, primary: true, locked: true, characteristics: [{ uuid: 0xee01, name: 'S', write: true, indicate: false, notify: true, framed: true }] },
      { uuid: 0x2000, primary: true, locked: false, characteristics: [{ uuid: 0x2001, name: 'A', write: false, indicate: false, notify: true, framed: false }, { uuid: 0x2002, name: 'B', write: false, indicate: false, notify: true, framed: false }] },
    ]
    expect(sameGatt(project, live)).toBe(true)
    const changed = (part: { framed?: boolean; name?: string }) => [{ ...project[0]!, characteristics: project[0]!.characteristics.map((c, i) => (i === 0 ? { ...c, ...part } : c)) }]
    expect(sameGatt(changed({ framed: true }), live)).toBe(false)
    expect(sameGatt(changed({ name: 'C' }), live)).toBe(false)
    expect(ownGattService()?.locked).toBe(true)
  })

  it('shows the services as channels and makes them of the channels again, a moved one keeping its place', () => {
    const chr = (provider: number, uuid: number) => ({ provider, chr: uuid, framed: false, name: '' })
    const services: GattService[] = [{ uuid: 0xee00, characteristics: [chr(16, 0xee01), chr(18, 0xee03)] }, { uuid: 0xef00, characteristics: [chr(17, 0xef01)] }]
    const channels = channelsOf(services)
    expect(channels.map((c) => c.provider)).toEqual([16, 17, 18])
    expect(sameGatt(servicesOf(channels), [])).toBe(false)
    expect(channelsOf(servicesOf(channels))).toEqual(channels)

    const moved = servicesOf(channels.map((c) => (c.provider === 16 ? { ...c, service: 0xef00 } : c)))
    expect(moved.find((s) => s.uuid === 0xef00)?.characteristics.map((c) => c.provider)).toEqual([16, 17])
    expect(channelsOf(moved).map((c) => c.provider)).toEqual([16, 17, 18])
  })

  it("puts a new channel on UUIDs nothing has, in the service of the project's others", () => {
    const board = [{ uuid: 0xee00, primary: true, locked: false, characteristics: [] }]
    const first = newGattChannel([], board, 16)
    expect(first).toMatchObject({ service: 0xee01, chr: 0xee02, provider: 16 })
    expect(newGattChannel([first], board, 17)).toMatchObject({ service: 0xee01, chr: 0xee03, provider: 17 })
  })
})
