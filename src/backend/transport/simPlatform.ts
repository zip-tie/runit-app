import type { LinkDefinitions } from '../definitions'
import { FrameStream, wrapFrame } from './streamFraming'
import type { BleChannel, BleDeviceRef, BlePlatform, OpenHandlers, OpenSpec } from './types'

/**
 * The simulated board: the firmware in QEMU (runit-esp/tests/qemu/README.md), started by the desktop app (electron/simBoard.mjs).
 * It has two serial lines: the console, which carries a session as a board's USB does, and the simulated hardware's
 * (sim/simHardware.ts).
 */
export interface SimBridge {
  /**
   * Switches the board on with a `chip` (a `platform` of the descriptors; absent: the one it had last); at once when it is on. One
   * that is on with another chip is switched off first. Rejects when it cannot run here, and says why.
   */
  start(chip?: string): Promise<void>
  /** Switches it off; what it stored stays. */
  stop(): Promise<void>
  write(line: SimLine, data: Uint8Array): Promise<void>
  onData(handler: (line: SimLine, data: Uint8Array) => void): () => void
  /** The board went off by itself. Not called after `stop()`. */
  onClosed(handler: (reason: string) => void): () => void
}

export type SimLine = 'console' | 'hardware'

export const SIM_BOARD: BleDeviceRef = { id: 'sim', name: 'Simulated board' }

/**
 * `BlePlatform` over the simulated board's console. Closing the channel leaves the board on, as a cable pulled out does: a link
 * that opens again finds the program still running.
 */
export class SimPlatform implements BlePlatform {
  constructor(
    private readonly bridge: SimBridge | undefined,
    private readonly defs: LinkDefinitions,
  ) {}

  readonly simulated = true

  get available(): boolean {
    return this.bridge !== undefined
  }

  async requestDevice(): Promise<BleDeviceRef> {
    return SIM_BOARD
  }

  async knownDevices(): Promise<readonly BleDeviceRef[]> {
    return [SIM_BOARD]
  }

  /** Every frame comes as the session's: the console has no line of its own for the logs or the telemetry. */
  async open(_device: BleDeviceRef, spec: OpenSpec, handlers: OpenHandlers): Promise<BleChannel> {
    const { bridge } = this
    if (!bridge) throw new Error('The simulated board runs in the desktop app only.')
    const stream = new FrameStream(this.defs)
    const offs = [
      bridge.onData((line, data) => {
        if (line === 'console') stream.push(data).forEach((frame) => handlers.onFrame(spec.write, frame))
      }),
      bridge.onClosed((reason) => {
        release()
        handlers.onClosed(reason)
      }),
    ]
    const release = () => offs.splice(0).forEach((off) => off())
    try {
      await bridge.start()
    } catch (error) {
      release()
      throw error
    }
    return {
      write: (frame) => (offs.length > 0 ? bridge.write('console', wrapFrame(frame)) : Promise.reject(new Error('The simulated board is off.'))),
      close: async () => release(),
    }
  }
}
