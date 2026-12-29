import { describe, expect, it } from 'vitest'
import { MQTT_TOPIC_WIRE_SIZE } from '@backend'
import { FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER } from './gatt'
import { createEngine, newBlock } from '@engine'
import { findMqttChannelsByTopic, mqttBlocks, mqttChannelProblems, mqttChannelsKey, mqttTopicError, newMqttChannel, sameMqttChannels, withMqttTopic } from './mqttChannels'

describe('mqttChannels', () => {
  it('validates MQTT publish and subscribe topic rules', () => {
    expect(mqttTopicError('', 'pub')).toBeDefined()
    expect(mqttTopicError('runit/sensor/temp', 'pub')).toBeUndefined()
    expect(mqttTopicError('runit/sensor/+', 'pub')).toBeUndefined()
    expect(mqttTopicError('runit/+/temp', 'pub')).toBeDefined()
    expect(mqttTopicError('runit/#', 'pub')).toBeDefined()

    expect(mqttTopicError('runit/+/temp', 'sub')).toBeUndefined()
    expect(mqttTopicError('runit/#', 'sub')).toBeUndefined()
    expect(mqttTopicError('runit/#/extra', 'sub')).toBeDefined()
    expect(mqttTopicError('runit/foo+bar', 'sub')).toBeDefined()

    expect(mqttTopicError('a'.repeat(MQTT_TOPIC_WIRE_SIZE), 'pub')).toBeDefined()
  })

  it('catches invalid, non-integer, NaN, duplicate and empty MQTT channel definitions', () => {
    expect(mqttChannelProblems([
      { provider: FIRST_WAY_PROVIDER, pubTopic: 'a/b', subTopic: '', framed: false },
    ])).toEqual([])

    expect(mqttChannelProblems([
      { provider: FIRST_WAY_PROVIDER - 1, pubTopic: 'a', subTopic: '', framed: false },
      { provider: MAX_WAY_PROVIDER + 1, pubTopic: 'a', subTopic: '', framed: false },
      { provider: Number.NaN, pubTopic: 'a', subTopic: '', framed: false },
      { provider: FIRST_WAY_PROVIDER + 0.5, pubTopic: 'a', subTopic: '', framed: false },
      { provider: FIRST_WAY_PROVIDER, pubTopic: 'a', subTopic: '', framed: false },
      { provider: FIRST_WAY_PROVIDER, pubTopic: 'b', subTopic: '', framed: false },
      { provider: FIRST_WAY_PROVIDER + 1, pubTopic: '  ', subTopic: '  ', framed: false },
    ])).toHaveLength(6)
  })

  it('gives a new channel topics no other has', () => {
    const [a, b] = [newMqttChannel([], 16), newMqttChannel([newMqttChannel([], 16)], 17)]
    expect(b.pubTopic).not.toBe(a.pubTopic)
    const third = newMqttChannel([b], 16)
    expect([third.pubTopic, third.subTopic]).toEqual([a.pubTopic, a.subTopic])
    expect(newMqttChannel([{ ...a, pubTopic: '' }], 16).subTopic).toBe(b.subTopic)
  })

  it('compares channels order-insensitively and finds exact/opposite/substring matches', () => {
    const a = { provider: FIRST_WAY_PROVIDER, pubTopic: ' runit/out ', subTopic: '', framed: false }
    const b = { provider: FIRST_WAY_PROVIDER + 1, pubTopic: '', subTopic: 'runit/in', framed: true }
    expect(sameMqttChannels([a, b], [{ ...b, pubTopic: '' }, { ...a, pubTopic: 'runit/out' }])).toBe(true)

    const hitExact = findMqttChannelsByTopic([a, b], 'runit/out', 'pub')
    expect(hitExact.exact).toBe(a)
    expect(hitExact.opposite).toBeUndefined()

    const hitOpposite = findMqttChannelsByTopic([a, b], 'runit/out', 'sub')
    expect(hitOpposite.exact).toBeUndefined()
    expect(hitOpposite.opposite).toBe(a)

    const hitSub = findMqttChannelsByTopic([a, b], 'runit/', 'pub')
    expect(hitSub.matches).toEqual([a, b])
  })

  it('changes the topic of one channel in one direction, and makes no other channel', () => {
    const a = { provider: FIRST_WAY_PROVIDER, pubTopic: 'a/out', subTopic: 'a/in', framed: false }
    const b = { ...a, provider: FIRST_WAY_PROVIDER + 1 }
    expect(withMqttTopic([a, b], b.provider, 'pub', ' b/out ')).toEqual([a, { ...b, pubTopic: 'b/out' }])
    expect(withMqttTopic([a, b], a.provider, 'sub', 'x/#')).toEqual([{ ...a, subTopic: 'x/#' }, b])
  })

  it('has a program need the channels only when a block of it names one, and tells a changed topic', () => {
    const { catalog } = createEngine()
    const channels = [{ provider: FIRST_WAY_PROVIDER, pubTopic: 'a', subTopic: '', framed: false }]
    const send = newBlock('m', 'mqtt_send', { values: { channel: FIRST_WAY_PROVIDER } })
    const unset = newBlock('n', 'mqtt_send')
    const key = mqttChannelsKey(catalog, [send], channels)
    expect(key).not.toBe('')
    expect(mqttChannelsKey(catalog, [send], withMqttTopic(channels, FIRST_WAY_PROVIDER, 'pub', 'b'))).not.toBe(key)
    expect([mqttChannelsKey(catalog, [unset], channels), mqttChannelsKey(catalog, [], channels), mqttChannelsKey(catalog, [send], [])]).toEqual(['', '', ''])
    expect(mqttBlocks(catalog, [send, unset], FIRST_WAY_PROVIDER)).toEqual([send])
    expect(mqttBlocks(catalog, [send], FIRST_WAY_PROVIDER + 1)).toEqual([])
  })
})
