import { useMemo } from 'react'
import { pinValueKey, usePinValues } from '../devices/PinLive'
import type { PinValue } from '../devices/PinLive'
import type { DevicesState } from '../devices/useDevices'
import type { PowerReading } from '../power/powerDisplay'
import { usePowerLive } from '../power/usePowerLive'
import type { WiringState } from './useWiring'
import type { CanvasPin } from './wiring'

export interface WiringLive {
  /** What a pin of a device or of the board is at now; undefined: it cannot be read. */
  readonly pin: (pin: CanvasPin) => PinValue | undefined
  /** What a part reads of itself for its drawing (`PartLive`). */
  readonly part: (key: string) => unknown
}

/** What the board says of the canvas, followed while it is shown (`on`): the pins that can be read, and what moves in the drawings. */
export function useWiringLive(state: WiringState, devices: DevicesState, on: boolean): WiringLive {
  const { parts } = state
  const pins = useMemo(() => parts.flatMap((p) => p.pins).flatMap((pin) => (pin.role.kind === 'pin' ? [pin.role.at] : [])), [parts])
  const values = usePinValues(pins, devices, on && devices.connected)
  // As text: an edit that changes none of the readings keeps their watches.
  const wanted = JSON.stringify(parts.flatMap(({ key, device, def }) => (device?.type && def?.live ? [{ key, device: device.id, contract: device.type.id, command: def.live.command }] : [])))
  const moving = useMemo(() => JSON.parse(wanted) as readonly { readonly key: string; readonly device: number; readonly contract: string; readonly command: string }[], [wanted])
  const readings = useMemo(() => moving.map(({ key, device, contract, command }): PowerReading => ({ name: key, read: { kind: 'device', device, contract, command }, main: true })), [moving])
  const present = useMemo(() => new Set([...devices.live].filter(([, d]) => d.state === 'present').map(([id]) => id)), [devices.live])
  const read = usePowerLive(devices.services, readings, on && devices.connected && readings.length > 0, false, devices.devices, present)
  return {
    pin: ({ role }) => (role.kind === 'pin' ? values.get(pinValueKey(role.at.device, role.at.pin)) : undefined),
    part: (key) => read[moving.findIndex((m) => m.key === key)],
  }
}
