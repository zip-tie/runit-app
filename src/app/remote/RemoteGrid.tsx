import { useLayoutEffect, useState } from 'react'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import { ScreenNote } from '@ui/components'
import { COLUMNS, placeWidget, rowsOf } from './panel'
import type { Place, RemoteWidget } from './panel'
import type { Fullscreen } from './useFullscreen'
import type { RemoteDriveState, RemotePanelState } from './useRemote'
import { WidgetView } from './WidgetView'
import './Remote.css'

/** Data type of a widget dragged from the palette onto the panel: its id in the library. */
export const REMOTE_WIDGET_DRAG = 'application/x-runit-remote-widget'

/** A cell is no smaller than this, px; the panel scrolls then. Driven, a finger must still find the controls. */
const LEAST_CELL = { driven: 26, edited: 16 }
/** The cell the widgets are designed for, px: on a larger or smaller one the whole widget is scaled, text included. */
const DESIGN_CELL = 36
/** The room round the panel, px. */
const MARGIN = 32

interface Drag { readonly id: number; readonly mode: 'move' | 'size'; readonly startX: number; readonly startY: number; readonly from: Place; readonly place: Place }

/** The size of a cell that fits the whole panel on the stage. */
const useCell = (rows: number, least: number) => {
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [room, setRoom] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    if (!stage) return
    const observer = new ResizeObserver(() => setRoom({ w: stage.clientWidth, h: stage.clientHeight }))
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])
  return { setStage, cell: Math.max(least, Math.floor(Math.min((room.w - MARGIN) / COLUMNS, (room.h - MARGIN) / rows))) }
}

/**
 * The Remote view's centre: the panel's widgets on their cells. While the user drives, the widgets take the pointer; else they are
 * edited: a drag moves one, its corner resizes it, the arrow keys move the selected one (with Shift: resize), Delete removes it. A
 * place another widget has is refused: the widget stays at the last free one. On the full screen it has `bar` above it.
 */
export function RemoteGrid({ state, drive, screen, bar, onOpenDetails }: { state: RemotePanelState; drive: RemoteDriveState; screen: Fullscreen; bar: ReactNode; onOpenDetails: () => void }) {
  const { panel, library, driving } = state
  const rows = rowsOf(panel)
  const { setStage, cell } = useCell(rows, driving ? LEAST_CELL.driven : LEAST_CELL.edited)
  const [drag, setDrag] = useState<Drag>()

  const put = (widget: RemoteWidget, place: Place, key?: string) => state.edit((p) => placeWidget(p, widget.id, place), key)
  const sized = (widget: RemoteWidget, place: Place): Place => {
    const least = library.widgets.get(widget.type)?.size
    return { ...place, w: Math.max(least?.minW ?? 1, place.w), h: Math.max(least?.minH ?? 1, place.h) }
  }
  const start = (event: ReactPointerEvent<HTMLElement>, widget: RemoteWidget, mode: Drag['mode']) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    state.select(widget.id)
    const { x, y, w, h } = widget
    setDrag({ id: widget.id, mode, startX: event.clientX, startY: event.clientY, from: { x, y, w, h }, place: { x, y, w, h } })
  }
  const move = (event: ReactPointerEvent, widget: RemoteWidget) => {
    if (drag?.id !== widget.id) return
    const dx = Math.round((event.clientX - drag.startX) / cell)
    const dy = Math.round((event.clientY - drag.startY) / cell)
    const { from } = drag
    const wanted = drag.mode === 'move' ? { ...from, x: from.x + dx, y: from.y + dy } : sized(widget, { ...from, w: from.w + dx, h: from.h + dy })
    if (placeWidget(panel, widget.id, wanted) !== panel) setDrag({ ...drag, place: wanted })
  }
  const end = (widget: RemoteWidget) => {
    if (drag?.id !== widget.id) return
    if (JSON.stringify(drag.place) !== JSON.stringify(drag.from)) put(widget, drag.place)
    setDrag(undefined)
  }
  const onKey = (event: KeyboardEvent, widget: RemoteWidget) => {
    if (event.key === 'Delete') return state.remove(widget.id)
    const [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Readonly<Record<string, readonly [number, number]>>)[event.key] ?? [0, 0]
    if (dx === 0 && dy === 0) return
    event.preventDefault()
    const { x, y, w, h } = widget
    put(widget, event.shiftKey ? sized(widget, { x, y, w: w + dx, h: h + dy }) : { x: x + dx, y: y + dy, w, h }, `remote-place:${widget.id}`)
  }

  return (
    <div className="remote-screen" ref={screen.ref}>
      {screen.on && <div className="remote-bar">{bar}</div>}
      <div className={`remote-stage ${driving ? 'is-driving' : ''}`} ref={setStage} onPointerDown={() => { if (!driving) state.select(undefined) }}>
        <div className="remote-panel" style={{ width: COLUMNS * cell, height: rows * cell, '--cell': `${cell}px` } as React.CSSProperties}
          onDragOver={(event) => { if (!driving && event.dataTransfer.types.includes(REMOTE_WIDGET_DRAG)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } }}
          onDrop={(event) => {
            const def = library.widgets.get(event.dataTransfer.getData(REMOTE_WIDGET_DRAG))
            if (!def || driving) return
            event.preventDefault()
            const box = event.currentTarget.getBoundingClientRect()
            state.add(def, { x: Math.floor((event.clientX - box.left) / cell), y: Math.floor((event.clientY - box.top) / cell) })
          }}>
          {panel.widgets.length === 0 && <ScreenNote className="remote-empty">The panel is empty: click a widget on the left, or drag it here.</ScreenNote>}
          {panel.widgets.map((widget) => {
            const def = library.widgets.get(widget.type)
            const { x, y, w, h } = drag?.id === widget.id ? drag.place : widget
            const selected = !driving && state.selectedId === widget.id
            return (
              <div key={widget.id} className={`remote-widget ${selected ? 'is-selected' : ''}`} style={{ left: x * cell, top: y * cell, width: w * cell, height: h * cell }}>
                {def
                  ? <div className="remote-face" style={{ zoom: cell / DESIGN_CELL }}><WidgetView widget={widget} def={def} state={drive.shown(widget, def)} {...(driving ? { hands: drive.hands } : {})} /></div>
                  : <div className="remote-unknown" title={`The app has no widget "${widget.type}": put its file into the remote-widgets folder`}><CircleAlert aria-hidden="true" />{widget.type}</div>}
                {!driving && (
                  <div className="remote-grip" role="button" tabIndex={0} aria-label={`${def?.label ?? widget.type}: move`} aria-pressed={selected}
                    onPointerDown={(event) => start(event, widget, 'move')} onPointerMove={(event) => move(event, widget)} onPointerUp={() => end(widget)} onPointerCancel={() => setDrag(undefined)}
                    onFocus={() => state.select(widget.id)} onDoubleClick={onOpenDetails} onKeyDown={(event) => onKey(event, widget)}>
                    {selected && <span className="remote-corner" aria-hidden="true" onPointerDown={(event) => start(event, widget, 'size')} onPointerMove={(event) => { event.stopPropagation(); move(event, widget) }} onPointerUp={(event) => { event.stopPropagation(); end(widget) }} />}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
