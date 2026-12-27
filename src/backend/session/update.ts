import type { FieldRecord } from '../catalog/codec'
import { bundledEnumValue } from '../definitions'
import { serviceCall } from '../protocol/calls'
import type { CommandOptions } from './commands'
import type { RunitLink } from './link'
import { sendParts, whenLink } from './parts'
import { Services } from './services'

/*
 * A new firmware over the link (sys_update.md): the firmware goes packed into the slot of the board's flash that does not run,
 * the board checks it whole, a restart starts it, and once the app reaches the board again it says that the new one stays.
 * One that never answers is taken back by the board's next restart.
 */

export const UPDATE_COMMANDS = {
  service: 'UPDATE',
  info: 'INFO', begin: 'BEGIN', write: 'WRITE', end: 'END', abort: 'ABORT', confirm: 'CONFIRM',
  field: { state: 'state', confirmed: 'confirmed', room: 'room', taken: 'taken', build: 'build', size: 'size', packed: 'packed', offset: 'offset', data: 'data' },
} as const

const C = UPDATE_COMMANDS
const F = C.field

export interface UpdateInfo {
  readonly state: 'none' | 'writing' | 'ready' | 'taken-back'
  /** This firmware stays. Else it is new, and a restart now brings the one before back. */
  readonly confirmed: boolean
  /** The largest firmware the board takes; 0: only USB updates it. */
  readonly room: number
  /** Bytes the board has of the packed firmware that comes in. */
  readonly taken: number
  /** Which firmware runs (`firmwareBuild` of its file). */
  readonly build: number
}

/** What an ESP-IDF application file says of itself; undefined for a file that is none. */
export interface FirmwareFile {
  /** `esp_chip_id_t`: 0 is the ESP32, 9 the ESP32-S3. */
  readonly chip: number
  /** The first 4 bytes of its ELF's SHA-256, as the board tells its own (`UpdateInfo.build`). */
  readonly build: number
}

const IMAGE_MAGIC = 0xe9 // esp_image_header_t, esp_app_format.h
const APP_MAGIC = 0xabcd5432 // esp_app_desc_t, the first bytes of the first segment
const CHIP_AT = 12
const APP_AT = 24 + 8 // after the image's header and its first segment's
const ELF_SHA_AT = APP_AT + 144

export const readFirmware = (file: Uint8Array): FirmwareFile | undefined => {
  if (file.length < ELF_SHA_AT + 32 || file[0] !== IMAGE_MAGIC) return undefined
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  if (view.getUint32(APP_AT, true) !== APP_MAGIC) return undefined
  return { chip: view.getUint16(CHIP_AT, true), build: view.getUint32(ELF_SHA_AT, true) }
}

/** The bytes as one zlib stream (RFC 1950), as the board unpacks them. */
export const zlibPack = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const packed = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(packed).arrayBuffer())
}

const call = (link: RunitLink, command: string, args?: Record<string, number | Uint8Array>, options?: CommandOptions) =>
  new Services(link).call(C.service, command, args, { timeoutMs: 10_000, ...options })

const STATES = (): ReadonlyMap<number, UpdateInfo['state']> => new Map([
  [bundledEnumValue('sys_update_state_e', 'SYS_UPDATE_IDLE'), 'none'],
  [bundledEnumValue('sys_update_state_e', 'SYS_UPDATE_WRITING'), 'writing'],
  [bundledEnumValue('sys_update_state_e', 'SYS_UPDATE_READY'), 'ready'],
  [bundledEnumValue('sys_update_state_e', 'SYS_UPDATE_TAKEN_BACK'), 'taken-back'],
])

export const updateInfo = async (link: RunitLink): Promise<UpdateInfo> => {
  const got = (await call(link, C.info)).value as FieldRecord
  const state = typeof got[F.state] === 'string' ? bundledEnumValue('sys_update_state_e', got[F.state] as string) : Number(got[F.state])
  return { state: STATES().get(state) ?? 'none', confirmed: Number(got[F.confirmed]) !== 0, room: Number(got[F.room]), taken: Number(got[F.taken]), build: Number(got[F.build]) }
}

export type UpdateStep = 'packing' | 'sending' | 'checking' | 'restarting' | 'confirming'

export interface UpdateProgress {
  readonly step: UpdateStep
  /** Of the packed firmware, while it is sent. */
  readonly sent: number
  readonly total: number
}

export interface UpdateOptions {
  readonly onProgress?: (progress: UpdateProgress) => void
  /** Ends the update while it is sent; what the board runs stays. */
  readonly signal?: AbortSignal
}

const RESTART_MS = 90_000 // the start, and finding the board again over BLE
const CHECK_MS = 30_000

/** Puts the firmware on the board and starts it. Resolves once the board runs it and keeps it. */
export const updateFirmware = async (link: RunitLink, firmware: Uint8Array, { onProgress, signal }: UpdateOptions = {}): Promise<void> => {
  const file = readFirmware(firmware)
  if (!file) throw new Error('This file is no firmware.')
  const before = await updateInfo(link)
  if (before.room === 0) throw new Error('This board takes a new firmware over USB only.')
  if (!before.confirmed) await call(link, C.confirm)

  const tell = (step: UpdateStep, sent: number, total: number) => onProgress?.({ step, sent, total })
  tell('packing', 0, 0)
  const packed = await zlibPack(firmware)
  const total = packed.length
  const empty = serviceCall(link.catalog, C.service, C.write, { [F.offset]: 0, [F.data]: new Uint8Array(0) }).request.body.length
  await call(link, C.begin, { [F.size]: firmware.length, [F.packed]: total })
  tell('sending', 0, total)
  try {
    await sendParts(link, {
      bytes: packed,
      chunk: link.defs.frameMax - link.defs.frameHead - empty,
      write: (at, part) => call(link, C.write, { [F.offset]: at, [F.data]: part }),
      taken: async () => {
        const now = await updateInfo(link)
        return now.state === 'writing' ? now.taken : undefined
      },
      onProgress: (sent) => tell('sending', sent, total),
      ...(signal ? { signal } : {}),
    })
  } catch (error) {
    await call(link, C.abort, undefined, { timeoutMs: 1000 }).catch(() => undefined)
    throw error
  }
  tell('checking', total, total)
  await call(link, C.end, undefined, { timeoutMs: CHECK_MS })

  tell('restarting', total, total)
  const boot = link.session?.bootId
  await new Services(link).call('SYS', 'RESTART')
  await whenLink(link, () => link.session !== undefined && link.session.bootId !== boot, RESTART_MS,
    'The board did not come back with its new firmware. Switch it off and on: it then starts the one it had.')
  tell('confirming', total, total)
  const now = await updateInfo(link)
  if (now.build !== file.build) throw new Error('The new firmware did not start: the board runs the one it had.')
  if (!now.confirmed) await call(link, C.confirm)
}
