import { firmwareConst } from '@engine/generated/firmware'
import { decodeStruct, structSize } from '../catalog/structCodec'
import type { Services } from './services'

/*
 * BLE central board-discovery (`BLE SCAN` / `BLE SCAN_RESULTS`).
 */

/** The provider id of the master's outgoing BLE central link to a slave board (`RUNIT_PROVIDER_BLE_BRIDGE + 1`, reserved slot `0x07`). */
export const BRIDGE_BLE_PROVIDER = firmwareConst('RUNIT_PROVIDER_BLE_BRIDGE') + 1

/** The master's outgoing BLE central link to a slave board. */
export interface BleBoardLink {
  /** Peer BLE MAC address as `AA:BB:CC:DD:EE:FF` (human MSB-first order). */
  readonly addr: string
  /** NimBLE address type (0 = public, 1 = random). */
  readonly addrType: number
  /** Advertising name seen during scan, optional. */
  readonly name?: string
  /** The slave session's dead-man (`deadman_ms`, sys_session.md); absent or 0: none. */
  readonly deadmanMs?: number
  /** Its end is a safety event (`SYS_SESSION_SAFETY`). */
  readonly safety?: boolean
}

/** One runIT board discovered by the master's BLE central scanner (`BLE SCAN_RESULTS`). */
export interface ScannedBleBoard {
  readonly addr: string
  readonly addrType: number
  readonly rssi: number
  readonly name: string
}

/** Formats 6 little-endian NimBLE MAC bytes as human-readable `AA:BB:CC:DD:EE:FF`. */
export const formatBleAddr = (le: Uint8Array): string => {
  if (le.length !== 6) throw new RangeError(`BLE address needs 6 bytes, got ${le.length}`)
  const parts: string[] = []
  for (let i = 5; i >= 0; i--) parts.push(le[i]!.toString(16).toUpperCase().padStart(2, '0'))
  return parts.join(':')
}

/** Parses `AA:BB:CC:DD:EE:FF` into 6 little-endian NimBLE MAC bytes. */
export const parseBleAddr = (mac: string): Uint8Array => {
  const parts = mac.trim().split(/[:-]/)
  if (parts.length !== 6 || parts.some((p) => !/^[0-9a-fA-F]{2}$/.test(p))) {
    throw new RangeError(`Invalid BLE address: ${mac}`)
  }
  const out = new Uint8Array(6)
  for (let i = 0; i < 6; i++) out[5 - i] = parseInt(parts[i]!, 16)
  return out
}

/** Decodes `BLE SCAN_RESULTS`: `sys_ble_scan_hdr` + `count * sys_ble_scan_row_t` (layouts from `firmware.json`). */
export const decodeBleScan = (data: Uint8Array): { readonly scanning: boolean; readonly devices: readonly ScannedBleBoard[] } => {
  const hdr = decodeStruct('sys_ble_scan_hdr', data, 0)
  if (!hdr) return { scanning: false, devices: [] }
  const scanning = Number(hdr.scanning) !== 0
  const count = Number(hdr.count)
  const hdrSize = structSize('sys_ble_scan_hdr')
  const rowSize = structSize('sys_ble_scan_row_t')
  const devices: ScannedBleBoard[] = []
  for (let i = 0; i < count && hdrSize + (i + 1) * rowSize <= data.length; i++) {
    const row = decodeStruct('sys_ble_scan_row_t', data, hdrSize + i * rowSize)
    if (!row) break
    const addrType = row.addr_type as number
    const addr = formatBleAddr(row.addr as Uint8Array)
    const rssi = row.rssi as number
    const name = String(row.name ?? '').trim()
    devices.push({ addr, addrType, rssi, name: name || 'runit' })
  }
  devices.sort((a, b) => b.rssi - a.rssi)
  return { scanning, devices }
}

/** Starts a non-blocking BLE scan on the board for nearby runIT boards. */
export const bleScanStart = async (services: Services, durationMs = 3000): Promise<void> => {
  await services.call('BLE', 'SCAN', { duration_ms: durationMs }, { side: 'write', label: 'BLE SCAN' })
}

/** Reads the current BLE scan state and discovered runIT boards. */
export const bleScanRead = async (services: Services): Promise<{ readonly scanning: boolean; readonly devices: readonly ScannedBleBoard[] }> => {
  const { data } = await services.call('BLE', 'SCAN_RESULTS', undefined, { side: 'read', label: 'BLE SCAN_RESULTS' })
  return decodeBleScan(data)
}
