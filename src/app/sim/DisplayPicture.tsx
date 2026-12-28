import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { SimControl, SimHardware, SimPicture } from '@backend'
import { simDisplay, simText } from './simView'

/** How far the eye's scale is from the light's: a backlight at a tenth of its duty still looks a third as bright. */
const GAMMA = 2.2

const noChange = () => () => undefined

/** The picture of a device of the simulated board that is a display; undefined when it is none, or not on the board. */
export const useSimDisplay = (hardware: SimHardware | undefined, device: number | undefined): SimControl | undefined => {
  const now = () => (hardware && device !== undefined ? simDisplay(hardware.controls, device) : undefined)
  return useSyncExternalStore(useCallback((changed: () => void) => hardware?.subscribe(changed) ?? noChange(), [hardware]), now, now)
}

/** What a display shows now; a new object for each change. */
export const useSimPicture = (hardware: SimHardware | undefined, control: SimControl | undefined): SimPicture | undefined => {
  const now = () => (control ? hardware?.picture(control.id) : undefined)
  return useSyncExternalStore(useCallback((changed: () => void) => hardware?.subscribePictures(changed) ?? noChange(), [hardware]), now, now)
}

/** What a simulated display shows: the pixels the board sent, as bright as its backlight. One pixel high it is an LED strip: a pixel an LED. */
export function DisplayPicture({ hardware, control }: { hardware: SimHardware; control: SimControl }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const picture = useSimPicture(hardware, control)
  useEffect(() => {
    if (picture) canvas.current?.getContext('2d')?.putImageData(new ImageData(picture.pixels, picture.width, picture.height), 0, 0)
  }, [picture])
  if (!picture) return null
  const light = (control.value / control.max) ** (1 / GAMMA)
  return (
    <canvas ref={canvas} className={`sim-picture ${picture.height === 1 ? 'is-strip' : ''}`.trim()} width={picture.width} height={picture.height} role="img"
      aria-label={`What the display shows, ${picture.width} × ${picture.height} px, brightness ${simText(control)}`} style={{ filter: `brightness(${light})` }} />
  )
}
