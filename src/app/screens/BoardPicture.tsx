import { ScreenNote, PageShell } from '@ui/components'
import type { SimControl, SimHardware } from '@backend'
import { DisplayPicture } from '../sim/DisplayPicture'
import { simText } from '../sim/simView'
import { useStage } from './useStage'
import './Screens.css'

/**
 * The Screens view's centre with the simulated board's own picture: the pixels its firmware drew and sent to the display, not the
 * app's drawing of the design (ScreenCanvas.tsx). Read only; the design is still edited in the panels, and Live shows it here.
 */
export function BoardPicture({ hardware, control, name }: { hardware: SimHardware; control: SimControl | undefined; name: string }) {
  const size = control?.width && control.height ? { w: control.width, h: control.height } : undefined
  const { takeStage, zoom } = useStage(size)
  if (!control || !size) {
    return <PageShell><ScreenNote>The simulated board has no display yet: Write or Live puts it there.</ScreenNote></PageShell>
  }
  return (
    <div className="screens-stage" ref={takeStage}>
      <div className="screens-frame" style={{ width: size.w * zoom, height: size.h * zoom }}>
        <DisplayPicture hardware={hardware} control={control} />
      </div>
      <div className="screens-caption">Drawn by the board · {name} · {size.w} × {size.h} px · {control.value === 0 ? 'dark' : `backlight ${simText(control)}`}</div>
    </div>
  )
}
