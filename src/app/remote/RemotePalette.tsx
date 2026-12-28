import { useMemo } from 'react'
import { DisclosureSection, FieldError, ScreenNote } from '@ui/components'
import { InputFields } from './InputFields'
import type { InputRow } from './InputFields'
import { withStop } from './panel'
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
  [c.id, { place: c.kind === 'axis' ? 0.68 : 0.65, on: true, held: false, text: c.kind === 'axis' ? '36' : c.kind === 'text' && c.dir === 'control' ? '50' : '65', from: '0', to: '100', ...(c.kind === 'line' && i < 2 ? { line: { name: 'ab'[i]!, history: wave(i * 2) } } : {}) }]))

/** A widget as it is on the panel, shrunk to the room of a tile. */
export function WidgetInTile({ def }: { def: WidgetDef }) {
  const state = useMemo(() => sampleOf(def), [def])
  const { w, h } = { w: def.size.w * SAMPLE_CELL, h: def.size.h * SAMPLE_CELL }
  const zoom = Math.min(1, SAMPLE.w / w, SAMPLE.h / h)
  return (
    <span style={{ width: w, height: h, transform: `translate(-50%, -50%) scale(${zoom})` }}><WidgetView widget={{ id: 0, type: def.id, x: 0, y: 0, w: def.size.w, h: def.size.h, props: {}, bind: {}, input: {} }} def={def} state={state} /></span>
  )
}

const STOP_ROWS: readonly InputRow[] = [{ part: 'plus', label: 'Key', ask: 'Press a key…' }, { part: 'pad', label: 'Gamepad', ask: 'Press a button…' }]

/**
 * The Remote view's left panel: the widget library as tiles, each drawn as it looks, and what stops the board while the user drives. A
 * click puts a widget at the first free place, a drag where it is let go.
 */
export function RemotePalette({ state }: { state: RemotePanelState }) {
  return (
    <div className="remote-palette-panel">
      <div className="remote-palette" aria-label="Widgets">
        {[...state.library.widgets.values()].map((def) => (
            <button // ui-raw: a tile of the palette's grid, dragged onto the panel; no shared part draws one
              key={def.id} type="button" className="remote-tile" draggable disabled={state.driving} title={`${def.label}: ${def.help}`}
              onDragStart={(event) => { event.dataTransfer.setData(REMOTE_WIDGET_DRAG, def.id); event.dataTransfer.effectAllowed = 'copy' }}
              onClick={() => state.add(def)}>
              <span className="remote-sample" data-widget={def.id} style={{ width: SAMPLE.w, height: SAMPLE.h }}><WidgetInTile def={def} /></span>
              <span>{def.label}</span>
            </button>
        ))}
      </div>
      <DisclosureSection label="Safe stop while in control" defaultOpen={state.panel.stop !== undefined}>
        <ScreenNote>A key or a gamepad button that does what the STOP button does: the program ends, the devices switch off.</ScreenNote>
        <InputFields rows={STOP_ROWS} input={state.panel.stop ?? {}} onChange={(stop) => state.edit((panel) => withStop(panel, stop))} />
      </DisclosureSection>
      {state.library.problems.map((problem) => <FieldError key={problem}>{problem}</FieldError>)}
    </div>
  )
}
