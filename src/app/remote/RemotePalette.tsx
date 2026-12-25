import { useMemo } from 'react'
import { FieldError } from '@ui/components'
import { REMOTE_WIDGET_DRAG } from './RemoteGrid'
import type { ChannelState, RemotePanelState } from './useRemote'
import type { WidgetDef } from './widgetLibrary'
import { WidgetView } from './WidgetView'
import './Remote.css'

/** A cell of a sample, px, and the room a tile has for it. */
const SAMPLE_CELL = 30
const SAMPLE = { w: 88, h: 74 }

/** A wave, for a chart without a program. */
const wave = (turn: number) => () => {
  const now = performance.now()
  return Array.from({ length: 60 }, (_, i) => { const at = now - 10_000 + i * 170; return { at, value: 50 + 40 * Math.sin(at / 1100 + turn) } })
}

const sampleOf = (def: WidgetDef): Record<string, ChannelState> => Object.fromEntries(def.channels.map((c, i) =>
  [c.id, { place: c.kind === 'axis' ? 0.68 : 0.65, on: true, held: false, text: c.kind === 'axis' ? '36' : '65', from: '0', to: '100', ...(c.kind === 'line' && i < 2 ? { line: { name: 'ab'[i]!, history: wave(i * 2) } } : {}) }]))

/** A widget as it is on the panel, shrunk into its tile. */
function Sample({ def }: { def: WidgetDef }) {
  const state = useMemo(() => sampleOf(def), [def])
  const { w, h } = { w: def.size.w * SAMPLE_CELL, h: def.size.h * SAMPLE_CELL }
  const zoom = Math.min(1, SAMPLE.w / w, SAMPLE.h / h)
  return (
    <span className="remote-sample" style={{ width: SAMPLE.w, height: SAMPLE.h }}>
      <span style={{ width: w, height: h, transform: `translate(-50%, -50%) scale(${zoom})` }}><WidgetView widget={{ id: 0, type: def.id, x: 0, y: 0, w: def.size.w, h: def.size.h, props: {}, bind: {}, input: {} }} def={def} state={state} /></span>
    </span>
  )
}

/** The Remote view's left panel: the widget library as tiles, each drawn as it looks. A click puts a widget at the first free place, a drag where it is let go. */
export function RemotePalette({ state }: { state: RemotePanelState }) {
  return (
    <div className="remote-palette-panel">
      <div className="remote-palette" aria-label="Widgets">
        {[...state.library.widgets.values()].map((def) => (
            <button // ui-raw: a tile of the palette's grid, dragged onto the panel; no shared part draws one
              key={def.id} type="button" className="remote-tile" draggable disabled={state.driving} title={`${def.label}: ${def.help}`}
              onDragStart={(event) => { event.dataTransfer.setData(REMOTE_WIDGET_DRAG, def.id); event.dataTransfer.effectAllowed = 'copy' }}
              onClick={() => state.add(def)}>
              <Sample def={def} />
              <span>{def.label}</span>
            </button>
        ))}
      </div>
      {state.library.problems.map((problem) => <FieldError key={problem}>{problem}</FieldError>)}
    </div>
  )
}
