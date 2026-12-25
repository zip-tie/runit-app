import { describe, expect, it } from 'vitest'
import { newBlock } from '@engine'
import { emptyPart, emptySettings } from '../project/projectFile'
import type { BoardPart } from '../project/projectFile'
import { buildProviderRegistry } from './providerRegistry'
import { OWN_PROVIDERS, PROV_TYPE } from './routing'

describe('the id of a new channel', () => {
  const channel = (provider: number) => ({ provider, pubTopic: 'a', subTopic: '', framed: false })
  const registry = (change: Partial<BoardPart>) =>
    buildProviderRegistry({ live: [], devices: [], project: { ...emptyPart(), settings: { ...emptySettings(), mqttChannels: [channel(128)] }, ...change } })

  it('is the lowest nothing holds', () => {
    expect(registry({}).freeFrom(128, 200)).toBe(129)
  })

  it('is not that of a removed one another channel still forwards to', () => {
    const settings = { ...emptySettings(), mqttChannels: [{ ...channel(128), forwards: [129] }] }
    expect(registry({ settings }).freeFrom(128, 200)).toBe(130)
  })

  it('is not that of a removed one a block still sends on, nor one whose name is left', () => {
    const program = { variables: [], blocks: [newBlock('m', 'mqtt_send', { values: { channel: 129 } })] }
    expect(registry({ program, providerNames: { 130: 'Pump' } }).freeFrom(128, 200)).toBe(131)
  })
})

describe('the name of a provider', () => {
  const live = (id: number, type: number) => ({ id, type, typeLabel: '', state: 0, system: false, wired: false, up: true, framed: true })
  const registry = (providers: Parameters<typeof live>[], providerNames: Record<string, string> = {}) =>
    buildProviderRegistry({ live: providers.map((p) => live(...p)), devices: [], project: { ...emptyPart(), providerNames } })

  it("is what it carries for each of the board's own, whatever the project calls it", () => {
    const own = OWN_PROVIDERS.map((p): [number, number] => [p.id, p.type])
    const { name } = registry(own, { [OWN_PROVIDERS[1]!.id]: 'Mine' })
    expect(OWN_PROVIDERS.map((p) => name(p.id))).toEqual([
      'USB cable',
      'Bluetooth: Session', 'Bluetooth: Logs', 'Bluetooth: Telemetry', 'Bluetooth: Bridge',
      'MQTT: Session', 'MQTT: Logs', 'MQTT: Telemetry', 'MQTT: Bridge',
    ])
  })

  it("is the user's for a channel of the project, else what it is with a number", () => {
    const { name } = registry([[16, PROV_TYPE.ble], [17, PROV_TYPE.ble], [18, PROV_TYPE.ble]], { 17: ' Phone ' })
    expect([16, 17, 18].map(name)).toEqual(['Bluetooth channel 1', 'Phone', 'Bluetooth channel 2'])
  })
})
