import { ESPLoader, Transport } from 'esptool-js'
import type { FlashFreqValues, FlashModeValues, FlashSizeValues, IEspLoaderTerminal } from 'esptool-js'

/*
 * First flash: flashes bundled runIT firmware images (or a user-picked .bin) to an ESP32 / ESP32-S3 over USB using
 * Web Serial + esptool-js. Works in Chromium browsers and in the Electron desktop app (via main.mjs's serial chooser).
 */

export interface FirmwarePart {
  readonly address: number
  readonly file: string
  readonly name: string
  readonly size: number
}

export interface FirmwareImage {
  readonly id: string
  readonly chip: string
  readonly label: string
  readonly builtAt?: string
  readonly gitRev?: string
  readonly flashMode: string
  readonly flashFreq: string
  readonly flashSize: string
  readonly totalBytes: number
  /** The file of `parts` that is the firmware itself: what an update over the link sends. */
  readonly app?: string
  readonly parts: readonly FirmwarePart[]
}

export interface FirmwareManifest {
  readonly images: readonly FirmwareImage[]
}

export interface FlashProgress {
  readonly stage: string
  /** Overall progress 0..1. */
  readonly fraction: number
}

export interface CustomBinary {
  readonly name: string
  readonly address: number
  readonly data: Uint8Array
}

export interface FlashRequest {
  /** 'auto' matches the connected chip against `manifest.images`; otherwise an image id or 'custom'. */
  readonly target: 'auto' | 'custom' | string
  readonly manifest: FirmwareManifest
  readonly custom?: CustomBinary
  readonly baudrate: number
  readonly eraseAll: boolean
  readonly onLog: (line: string) => void
  readonly onProgress: (p: FlashProgress) => void
}

export interface FlashResult {
  readonly chip: string
  readonly imageLabel: string
}

interface WebSerialPort {
  open(options: { baudRate: number }): Promise<void>
  close(): Promise<void>
  getInfo(): { usbVendorId?: number; usbProductId?: number }
  readable: ReadableStream<Uint8Array> | null
  writable: WritableStream<Uint8Array> | null
  setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>
}

interface WebSerialNavigator {
  serial?: {
    requestPort(): Promise<WebSerialPort>
  }
}

export const webSerialSupported = (): boolean => typeof navigator !== 'undefined' && 'serial' in navigator

const normalizeChip = (chip: string): string => chip.trim().toLowerCase().replace(/[^a-z0-9]/g, '')

const matchImageForChip = (images: readonly FirmwareImage[], detectedChip: string): FirmwareImage | undefined => {
  const norm = normalizeChip(detectedChip)
  return images.find((im) => normalizeChip(im.id) === norm || normalizeChip(im.chip) === norm)
}

/** Loads `./firmware/manifest.json` bundled in `public/firmware/` (copied from `runit-esp` by `npm run sync`). */
export async function loadFirmwareManifest(): Promise<FirmwareManifest> {
  try {
    const res = await fetch('./firmware/manifest.json', { cache: 'no-store' })
    if (!res.ok) return { images: [] }
    const raw = (await res.json()) as { images?: FirmwareImage[] }
    return { images: Array.isArray(raw.images) ? raw.images : [] }
  } catch {
    return { images: [] }
  }
}

/** A file of `public/firmware/`. */
export async function fetchBinary(relPath: string): Promise<Uint8Array> {
  const res = await fetch(`./firmware/${relPath}`, { cache: 'no-store' })
  if (!res.ok) throw new Error(`Could not load firmware part ${relPath} (${res.status})`)
  return new Uint8Array(await res.arrayBuffer())
}

/**
 * Starts the board from its flash. The hard reset of esptool-js 0.7.1 only lets go of RTS (the chip's reset), which nothing holds down
 * any more, and sets DTR (its boot pin) as it last was, held down: the board would stay in the flasher. So DTR is let go of and RTS
 * held first.
 */
const restart = async (transport: Transport, loader: ESPLoader): Promise<void> => {
  await transport.setDTR(false)
  await transport.setRTS(true)
  await loader.after('hard_reset')
}

/** Connects over Web Serial, detects the ESP chip, writes the selected firmware image, and hard-resets the board. */
export async function flashFirmware(req: FlashRequest): Promise<FlashResult> {
  const nav = navigator as unknown as WebSerialNavigator
  if (!nav.serial) throw new Error('Web Serial API is not available in this browser. Use the desktop app, Chrome, or Edge.')

  if (req.target === 'custom' && !req.custom) {
    throw new Error('Choose a .bin file first.')
  }

  req.onProgress({ stage: 'Select a USB serial port…', fraction: 0 })
  const port = await nav.serial.requestPort()
  const transport = new Transport(port as unknown as ConstructorParameters<typeof Transport>[0], true)

  let lineBuf = ''
  const terminal: IEspLoaderTerminal = {
    clean: () => { lineBuf = '' },
    writeLine: (data: string) => {
      if (lineBuf) {
        req.onLog(lineBuf)
        lineBuf = ''
      }
      req.onLog(data)
    },
    write: (data: string) => {
      lineBuf += data
      const lines = lineBuf.split(/\r?\n/)
      lineBuf = lines.pop() ?? ''
      for (const l of lines) if (l.length > 0) req.onLog(l)
    },
  }

  let loader: ESPLoader | undefined
  try {
    req.onProgress({ stage: 'Connecting to ESP bootloader…', fraction: 0.04 })
    loader = new ESPLoader({
      transport,
      baudrate: req.baudrate,
      romBaudrate: 115200,
      terminal,
    })

    await loader.main() // its answer describes the chip, with the package and the revision
    const detectedChip = loader.chip.CHIP_NAME
    req.onLog(`Detected chip: ${detectedChip}`)

    let fileArray: { data: Uint8Array; address: number; name: string }[] = []
    let flashMode: FlashModeValues = 'keep'
    let flashFreq: FlashFreqValues = 'keep'
    let flashSize: FlashSizeValues = 'keep'
    let imageLabel = ''

    if (req.target === 'custom') {
      const c = req.custom!
      fileArray = [{ data: c.data, address: c.address, name: c.name }]
      imageLabel = `${c.name} @ 0x${c.address.toString(16)}`
    } else {
      const selected = req.target === 'auto'
        ? matchImageForChip(req.manifest.images, detectedChip)
        : req.manifest.images.find((im) => im.id === req.target)

      if (!selected) {
        throw new Error(
          req.target === 'auto'
            ? `Connected chip is ${detectedChip}, but no bundled firmware image for it was found.`
            : `Selected firmware image "${req.target}" is not available.`,
        )
      }

      if (normalizeChip(selected.chip) !== normalizeChip(detectedChip)) {
        throw new Error(`Chip mismatch: connected board is ${detectedChip}, but selected image is built for ${selected.chip}.`)
      }

      imageLabel = `${selected.chip}${selected.gitRev ? ` (${selected.gitRev})` : ''}`
      req.onProgress({ stage: `Loading ${selected.chip} firmware image…`, fraction: 0.08 })
      for (const part of selected.parts) {
        const data = await fetchBinary(part.file)
        fileArray.push({ data, address: part.address, name: part.name })
      }
      flashMode = (selected.flashMode || 'keep') as FlashModeValues
      flashFreq = (selected.flashFreq || 'keep') as FlashFreqValues
      flashSize = (selected.flashSize || 'keep') as FlashSizeValues
    }

    const totalAll = fileArray.reduce((sum, f) => sum + f.data.length, 0) || 1
    const offsets: number[] = []
    let acc = 0
    for (const f of fileArray) {
      offsets.push(acc)
      acc += f.data.length
    }

    req.onProgress({
      stage: req.eraseAll ? 'Erasing flash memory…' : `Flashing ${fileArray[0]?.name ?? 'firmware'}…`,
      fraction: 0.1,
    })

    await loader.writeFlash({
      fileArray: fileArray.map(({ data, address }) => ({ data, address })),
      flashSize,
      flashMode,
      flashFreq,
      eraseAll: req.eraseAll,
      compress: true,
      reportProgress: (fileIndex, written, total) => {
        const fileName = fileArray[fileIndex]?.name ?? `part ${fileIndex + 1}`
        const pct = total > 0 ? Math.round((written / total) * 100) : 0
        const overallBytes = (offsets[fileIndex] ?? 0) + written
        const fraction = Math.min(0.98, 0.1 + 0.88 * (overallBytes / totalAll))
        req.onProgress({ stage: `Writing ${fileName} (${pct} %)…`, fraction })
      },
    })

    req.onProgress({ stage: 'Resetting board…', fraction: 0.99 })
    await restart(transport, loader)
    if (lineBuf) {
      req.onLog(lineBuf)
      lineBuf = ''
    }
    req.onLog('Flash complete — board restarted.')
    req.onProgress({ stage: `Flashed ${imageLabel} successfully.`, fraction: 1 })
    return { chip: detectedChip, imageLabel }
  } catch (err) {
    try {
      if (loader) await restart(transport, loader) // else the board stays in the bootloader
    } catch {
      // The board is unplugged.
    }
    throw err
  } finally {
    try {
      await transport.disconnect()
    } catch {
      // Port may already be closed after hard reset or cancel.
    }
  }
}
