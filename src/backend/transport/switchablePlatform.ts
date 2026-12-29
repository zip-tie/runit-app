import type { BleChannel, BleDeviceRef, BlePlatform, OpenHandlers, OpenSpec } from './types'

export type TransportKind = 'ble' | 'mqtt' | 'sim'

/**
 * Delegates `BlePlatform` calls to whichever transport is currently selected (Bluetooth, MQTT or the simulated board),
 * keeping one stable `RunitLink` instance across the whole app.
 */
export class SwitchablePlatform implements BlePlatform {
  private _mode: TransportKind = 'ble'

  constructor(private readonly platforms: Readonly<Record<TransportKind, BlePlatform>>) {}

  get mode(): TransportKind {
    return this._mode
  }

  setMode(mode: TransportKind): void {
    this._mode = mode
  }

  private get active(): BlePlatform {
    return this.platforms[this._mode]
  }

  get available(): boolean {
    return this.active.available
  }

  get simulated(): boolean {
    return this.active.simulated === true
  }

  get holdsTable(): boolean {
    return this.active.holdsTable === true
  }

  requestDevice(): Promise<BleDeviceRef> {
    return this.active.requestDevice()
  }

  knownDevices(): Promise<readonly BleDeviceRef[]> {
    return this.active.knownDevices()
  }

  open(device: BleDeviceRef, spec: OpenSpec, handlers: OpenHandlers): Promise<BleChannel> {
    return this.active.open(device, spec, handlers)
  }
}
