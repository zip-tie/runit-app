import { Crosshair, Minus, Plus } from 'lucide-react'
import type { PanZoom } from './usePanZoom'

/** The zoom buttons in a canvas's corner; `showAll` names what the last one brings into view. */
export function ZoomBar({ view, showAll }: { view: PanZoom; showAll: string }) {
  return (
    <div className="canvas-zoom" role="toolbar" aria-label="Zoom">
      <button type="button" aria-label="Zoom out" title="Zoom out" onClick={view.zoomOut}><Minus aria-hidden="true" /></button>
      <button type="button" className="canvas-zoom-value" title="Back to 100 %" onClick={view.actualSize}>{`${Math.round(view.viewport.zoom * 100)}%`}</button>
      <button type="button" aria-label="Zoom in" title="Zoom in" onClick={view.zoomIn}><Plus aria-hidden="true" /></button>
      <button type="button" aria-label={showAll} title={`${showAll}, at 100 % at most`} onClick={view.fit}><Crosshair aria-hidden="true" /></button>
    </div>
  )
}
