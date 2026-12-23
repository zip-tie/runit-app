import { describe, expect, it } from 'vitest'
import { encodeStruct } from '../catalog/structCodec'
import { decodeBleScan, formatBleAddr, parseBleAddr } from './bleScan'

describe('bleScan', () => {
  it('round-trips BLE MAC addresses between human format and little-endian bytes', () => {
    const bytes = parseBleAddr('aa:bb-cc:dd:ee:ff')
    expect(bytes).toEqual(new Uint8Array([0xff, 0xee, 0xdd, 0xcc, 0xbb, 0xaa]))
    expect(formatBleAddr(bytes)).toBe('AA:BB:CC:DD:EE:FF')

    expect(() => formatBleAddr(new Uint8Array(5))).toThrow(RangeError)
    expect(() => parseBleAddr('not-a-mac')).toThrow(RangeError)
    expect(() => parseBleAddr('AA:BB:CC:DD:EE:GG')).toThrow(RangeError)
  })

  it('decodes BLE scan results sorted by RSSI descending and handles empty/truncated payloads', () => {
    const hdr = encodeStruct('sys_ble_scan_hdr', { scanning: 1, count: 2 })
    const weak = encodeStruct('sys_ble_scan_row_t', {
      addr_type: 0,
      addr: parseBleAddr('11:22:33:44:55:66'),
      rssi: -80,
      name: '',
    })
    const strong = encodeStruct('sys_ble_scan_row_t', {
      addr_type: 1,
      addr: parseBleAddr('AA:BB:CC:DD:EE:FF'),
      rssi: -45,
      name: 'runIT-node',
    })
    const payload = new Uint8Array(hdr.length + weak.length + strong.length)
    payload.set(hdr, 0)
    payload.set(weak, hdr.length)
    payload.set(strong, hdr.length + weak.length)

    expect(decodeBleScan(payload)).toEqual({
      scanning: true,
      devices: [
        { addr: 'AA:BB:CC:DD:EE:FF', addrType: 1, rssi: -45, name: 'runIT-node' },
        { addr: '11:22:33:44:55:66', addrType: 0, rssi: -80, name: 'runit' },
      ],
    })

    expect(decodeBleScan(new Uint8Array(0))).toEqual({ scanning: false, devices: [] })
  })
})
