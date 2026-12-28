import type { SimBridge } from '@backend'
import type { RestAnswer } from './remote/restAnswers'
import type { RemoteValue } from './remote/remoteApi'

/**
 * The desktop app's board chooser (electron/main.mjs, electron/preload.cjs); `undefined` in a browser. A scan result's `id` is
 * the one the chooser knows, not the `BluetoothDevice.id` the page sees: it is what is remembered to pick the board again.
 */
export interface ScanResult {
  readonly id: string
  readonly name: string
}

export interface SerialPortChoice {
  readonly portId: string
  readonly portName: string
  readonly displayName: string
  readonly vendorId?: string
  readonly productId?: string
}

export interface DesktopSerialBridge {
  select(portId: string): void
  onPorts(handler: (ports: readonly SerialPortChoice[]) => void): () => void
}

export interface DesktopMqttBridge {
  connect(host: string, port: number): Promise<number>
  write(id: number, data: Uint8Array): Promise<void>
  close(id: number): void
  onData(handler: (id: number, data: Uint8Array) => void): () => void
  onClosed(handler: (id: number) => void): () => void
  onError(handler: (id: number, message: string) => void): () => void
}

export interface DesktopRestBridge {
  /** Listens on `port` of this computer; the port it got. */
  start(port: number): Promise<number>
  stop(): void
  /** Values that changed, by name, for those who listen to `events`. */
  changed(values: Readonly<Record<string, RemoteValue>>): void
  onAsk(handler: (op: string, args: unknown) => Promise<RestAnswer>): () => void
}

export interface DesktopPagesBridge {
  /** Opens the address in the computer's own browser. */
  outside(url: string): void
  /** A page in a tab opens another one. */
  onOpen(handler: (url: string) => void): () => void
  /** Ctrl+W in a page. */
  onClose(handler: () => void): () => void
}

export interface DesktopWindowBridge {
  isMaximized(): Promise<boolean>
  minimize(): void
  /** To the whole screen, and back. */
  maximize(): void
  close(): void
  onMaximized(handler: (maximized: boolean) => void): () => void
}

export interface Desktop {
  /** The board to pick as soon as the scan sees it; `null`: the scan goes to `onDevices` for the user to choose. */
  want(id: string | null): void
  /** Answers the open chooser; '' cancels it (`requestDevice()` then rejects). */
  select(id: string): void
  /** Runs `globalThis.__runitGesture` with a user gesture. */
  gesture(): Promise<void>
  /** The window's scale (1 = 100 %). */
  getZoom(): Promise<number>
  setZoom(factor: number): void
  /** The scale changed from the keyboard (Ctrl + / Ctrl − / Ctrl 0) or by `setZoom`. */
  onZoom(handler: (factor: number) => void): () => void
  onDevices(handler: (devices: readonly ScanResult[]) => void): () => void
  /** The window is closing: `handler` runs first (the window waits for it, a short while at most). */
  onLeaving(handler: () => Promise<void>): () => void
  /** Raw TCP socket bridge for MQTT brokers in the desktop app. */
  readonly mqtt?: DesktopMqttBridge
  /** The simulated board, the firmware in QEMU on this computer. */
  readonly sim?: SimBridge
  /** External descriptor bundle loader (`RUNIT_DESCRIPTORS_DIR` or `<app>/descriptors/`). */
  readonly descriptors?: { load(): Promise<unknown> }
  /** The user's own widgets of the Remote view: the files `widget_*.json` in `<userData>/remote-widgets/`. */
  readonly remoteWidgets?: { load(): Promise<readonly { readonly source: string; readonly json: unknown }[]> }
  /** The REST API (electron/restApi.mjs): the desktop app serves it, the page answers. */
  readonly rest?: DesktopRestBridge
  /** Pages of the web in the app's tabs (electron/pages.mjs). */
  readonly pages?: DesktopPagesBridge
  /** The window's own buttons: it has no title bar. */
  readonly window?: DesktopWindowBridge
  /** USB serial port chooser bridge for Web Serial (`First flash`). */
  readonly serial?: DesktopSerialBridge
}

const scope = globalThis as { runitDesktop?: Desktop; __runitGesture?: () => void }

export const desktop: Desktop | undefined = scope.runitDesktop

/** Runs `start` with a user gesture, so it may call `requestDevice()` with no click. It must call it before its first await. */
export function withGesture<T>(bridge: Desktop, start: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    scope.__runitGesture = () => {
      scope.__runitGesture = undefined
      start().then(resolve, reject)
    }
    bridge.gesture().catch(reject)
  })
}
