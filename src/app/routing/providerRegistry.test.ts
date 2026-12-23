import { describe, expect, it } from 'vitest'
import { newBlock } from '@engine'
import { emptyPart, emptySettings } from '../project/projectFile'
import type { BoardPart } from '../project/projectFile'
import { buildProviderRegistry } from './providerRegistry'

describe('the id of a new channel', () => {
  const channel = (provider: number) => ({ provider, pubTopic: 'a', subTopic: '', framed: false })
  const registry = (change: Partial<BoardPart>) =>
    buildProviderRegistry({ live: [], devices: [], project: { ...emptyPart(), settings: { ...emptySettings(), mqttChannels: [channel(128)] }, ...change } })

  it('is the lowest nothing holds', () => {
    expect(registry({}).freeFrom(128, 200)).toBe(129)
  })

  it('is not that of a removed one a block still sends on, nor one whose name is left', () => {
    const program = { variables: [], blocks: [newBlock('m', 'mqtt_send', { values: { channel: 129 } })] }
    expect(registry({ program, providerNames: { 130: 'Pump' } }).freeFrom(128, 200)).toBe(131)
  })
})
