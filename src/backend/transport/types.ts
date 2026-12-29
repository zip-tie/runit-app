/*
 * What a platform gives the link, and nothing more: choose a board, open a service on it with the characteristics the link
 * names (one written, the others heard), write frames, hear frames, and say when the link is gone. A frame is whole on both
 * sides; how it travels is the platform's business: in pieces of a BLE packet (webBluetooth.ts), as an MQTT message
 * (mqttPlatform.ts), among the text of a console (simPlatform.ts), inside a request of another board's link (session/bridge.ts).
 */

export interface BleDeviceRef {
  readonly id: string
  readonly name?: string
}

/** What to open on the board: 16-bit UUIDs, all in one service. */
export interface OpenSpec {
  readonly service: number
  /** The characteristic frames are written to. */
  readonly write: number
  /** Characteristics whose notifications come to `onFrame`; the board must have them. */
  readonly notify: readonly number[]
  /** Characteristics heard when the board has them. */
  readonly optional?: readonly number[]
}

export interface BleChannel {
  /** One frame to the written characteristic, after those already on their way; resolves when the platform took all of it. */
  write(frame: Uint8Array): Promise<void>
  /** Drops the link on purpose: `onClosed` is not called for it. */
  close(): Promise<void>
}

export interface OpenHandlers {
  /** A frame: the 16-bit UUID of the characteristic it came from, and its bytes. */
  onFrame(characteristic: number, frame: Uint8Array): void
  /** A frame that did not arrive whole, and why. */
  onDropped(characteristic: number, reason: string): void
  /** The link dropped by itself (out of range, the board restarted, the OS dropped it). Not called after `close()`. */
  onClosed(reason: string): void
}

export interface BlePlatform {
  readonly available: boolean
  /** The board is a program: it takes the packages' models of their chips too. */
  readonly simulated?: boolean
  /**
   * The operating system holds the board's GATT table and drops every handle when the board changes it: the link has to be
   * opened again then (`RunitLink.changeTable`).
   */
  readonly holdsTable?: boolean
  /** The platform's chooser (a user gesture is needed); only boards that advertise the runIT service are offered. */
  requestDevice(): Promise<BleDeviceRef>
  /** Boards this app was allowed to use before: they can be opened again with no chooser. */
  knownDevices(): Promise<readonly BleDeviceRef[]>
  /** Connects, finds the service, subscribes to its notify characteristics and returns the channel. All of it or none: a failure leaves nothing open. */
  open(device: BleDeviceRef, spec: OpenSpec, handlers: OpenHandlers): Promise<BleChannel>
}
