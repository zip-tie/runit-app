import { describe, expect, it } from 'vitest'
import {
  connackErrorText,
  encodeConnect,
  encodeDisconnect,
  encodePingreq,
  encodePublish,
  encodeSubscribe,
  encodeUnsubscribe,
  MQTT_PACKET,
  MqttPacketDecoder,
} from './mqttCodec'

describe('mqttCodec', () => {
  it('encodes CONNECT with and without credentials (password ignored without username)', () => {
    const anon = encodeConnect('client-1', 60)
    expect(anon[0]).toBe(MQTT_PACKET.CONNECT << 4)
    expect(anon[9]).toBe(0x02) // CleanSession only

    const passOnly = encodeConnect('client-1', 60, { password: 'secret' })
    expect(passOnly).toEqual(anon)

    const withAuth = encodeConnect('client-1', 60, { username: 'alice', password: 'secret' })
    expect(withAuth[9]).toBe(0x02 | 0x80 | 0x40)
    expect(withAuth.length).toBeGreaterThan(anon.length)
  })

  it('encodes PUBLISH, SUBSCRIBE, UNSUBSCRIBE, PINGREQ and DISCONNECT headers', () => {
    const pub = encodePublish('runit/test', new Uint8Array([1, 2, 3]))
    expect(pub[0]).toBe(MQTT_PACKET.PUBLISH << 4)

    const sub = encodeSubscribe(0x0102, 'runit/#')
    expect(sub[0]).toBe((MQTT_PACKET.SUBSCRIBE << 4) | 0x02)
    expect(sub[2]).toBe(0x01)
    expect(sub[3]).toBe(0x02)

    const unsub = encodeUnsubscribe(0x0304, 'runit/#')
    expect(unsub[0]).toBe((MQTT_PACKET.UNSUBSCRIBE << 4) | 0x02)
    expect(unsub[2]).toBe(0x03)
    expect(unsub[3]).toBe(0x04)

    expect(encodePingreq()).toEqual(Uint8Array.of(MQTT_PACKET.PINGREQ << 4, 0))
    expect(encodeDisconnect()).toEqual(Uint8Array.of(MQTT_PACKET.DISCONNECT << 4, 0))
  })

  it('decodes all supported packet types across byte-by-byte chunks and concatenated buffers', () => {
    const connack = Uint8Array.of(MQTT_PACKET.CONNACK << 4, 2, 0x01, 0x00)
    const pub = encodePublish('a/b', new Uint8Array([9, 8, 7]))
    const puback = Uint8Array.of(MQTT_PACKET.PUBACK << 4, 2, 0x00, 0x11)
    const suback = Uint8Array.of(MQTT_PACKET.SUBACK << 4, 3, 0x00, 0x22, 0x00)
    const unsuback = Uint8Array.of(MQTT_PACKET.UNSUBACK << 4, 2, 0x00, 0x33)
    const pingresp = Uint8Array.of(MQTT_PACKET.PINGRESP << 4, 0)

    const all = Uint8Array.of(...connack, ...pub, ...puback, ...suback, ...unsuback, ...pingresp)

    // All concatenated in one push
    const whole = new MqttPacketDecoder().push(all)
    expect(whole).toEqual([
      { kind: 'connack', sessionPresent: true, returnCode: 0 },
      { kind: 'publish', topic: 'a/b', payload: new Uint8Array([9, 8, 7]), qos: 0 },
      { kind: 'puback', packetId: 0x11 },
      { kind: 'suback', packetId: 0x22, returnCodes: [0] },
      { kind: 'unsuback', packetId: 0x33 },
      { kind: 'pingresp' },
    ])

    // Fed 1 byte at a time
    const streamed = new MqttPacketDecoder()
    const packets = []
    for (let i = 0; i < all.length; i++) {
      packets.push(...streamed.push(all.subarray(i, i + 1)))
    }
    expect(packets).toEqual(whole)
  })

  it('handles multi-byte remaining length for payloads > 127 bytes', () => {
    const payload = Uint8Array.from({ length: 300 }, (_, i) => i & 0xff)
    const encoded = encodePublish('runit/big', payload)
    const decoder = new MqttPacketDecoder()

    expect(decoder.push(encoded.subarray(0, 100))).toEqual([])
    const decoded = decoder.push(encoded.subarray(100))
    expect(decoded).toEqual([{ kind: 'publish', topic: 'runit/big', payload, qos: 0 }])
  })

  it('maps known and unknown CONNACK return codes to human messages', () => {
    for (let code = 1; code <= 5; code++) {
      expect(connackErrorText(code)).not.toContain(`code ${code}`)
    }
    expect(connackErrorText(99)).toContain('99')
  })
})
