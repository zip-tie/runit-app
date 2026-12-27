import { useCallback, useEffect, useRef, useState } from 'react'
import { errorText, readFirmware, updateFirmware, updateInfo } from '@backend'
import type { LinkState, RunitLink, UpdateInfo, UpdateProgress } from '@backend'
import { fetchBinary, loadFirmwareManifest } from '../appSettings/flasher'
import type { FirmwareImage } from '../appSettings/flasher'

/*
 * The firmware of the board this view shows: what runs, what the app brings along, and putting one on the board over the link.
 * The update goes on whichever page is open.
 */

/** A firmware there is to put on the board. */
export interface FirmwareChoice {
  readonly name: string
  readonly bytes: Uint8Array
  readonly build: number
  readonly builtAt?: string
}

/** A firmware read from a file; undefined when the file is none, or for another chip than `chip` (`esp_chip_id_t`). */
export const firmwareChoice = (name: string, bytes: Uint8Array, builtAt?: string): FirmwareChoice | undefined => {
  const file = readFirmware(bytes)
  return file && { name, bytes, build: file.build, ...(builtAt ? { builtAt } : {}) }
}

const bundledChoice = async (image: FirmwareImage): Promise<FirmwareChoice | undefined> =>
  image.app ? firmwareChoice(image.label, await fetchBinary(image.app), image.builtAt) : undefined

export interface FirmwareState {
  readonly info?: UpdateInfo
  /** The firmware the app has for this board; undefined when none was built. */
  readonly bundled?: FirmwareChoice
  /** The update under way. */
  readonly progress?: UpdateProgress
  /** How the last update ended. */
  readonly result?: { readonly ok: boolean; readonly text: string }
  readonly update: (choice: FirmwareChoice) => Promise<void>
  readonly stop: () => void
}

/** `platform`: the board's chip, as its profile names it. */
export function useFirmware(link: RunitLink, state: LinkState, platform: string): FirmwareState {
  const [info, setInfo] = useState<UpdateInfo>()
  const [bundled, setBundled] = useState<FirmwareChoice>()
  const [progress, setProgress] = useState<UpdateProgress>()
  const [result, setResult] = useState<FirmwareState['result']>()
  const stopper = useRef<AbortController | undefined>(undefined)

  useEffect(() => {
    let active = true
    void loadFirmwareManifest()
      .then(({ images }) => images.find((image) => image.id === platform))
      .then((image) => image && bundledChoice(image))
      .catch(() => undefined)
      .then((choice) => { if (active) setBundled(choice) })
    return () => { active = false }
  }, [platform])

  const refresh = useCallback(async () => {
    setInfo(await updateInfo(link).catch(() => undefined)) // a firmware with no update commands: nothing to show
  }, [link])

  useEffect(() => {
    if (state === 'connected') void refresh()
    else if (state === 'idle') setInfo(undefined)
  }, [state, refresh])

  const update = async (choice: FirmwareChoice): Promise<void> => {
    const stop = new AbortController()
    stopper.current = stop
    setResult(undefined)
    setProgress({ step: 'packing', sent: 0, total: 0 })
    try {
      await updateFirmware(link, choice.bytes, { onProgress: setProgress, signal: stop.signal })
      setResult({ ok: true, text: 'The board runs the new firmware.' })
    } catch (error) {
      setResult({ ok: false, text: stop.signal.aborted ? 'Stopped. The board keeps the firmware it has.' : errorText(error) })
    } finally {
      stopper.current = undefined
      setProgress(undefined)
      if (link.state === 'connected') void refresh()
    }
  }

  return {
    ...(info ? { info } : {}),
    ...(bundled ? { bundled } : {}),
    ...(progress ? { progress } : {}),
    ...(result ? { result } : {}),
    update,
    stop: () => stopper.current?.abort(),
  }
}
