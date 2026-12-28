import type { ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Cable, Cast, CheckCheck, CircuitBoard, ClipboardPaste, Copy, Gamepad2, Maximize, Minimize, MonitorCheck, MonitorPlay, Pencil, RotateCw, SquareDashedMousePointer, Trash2, Zap } from 'lucide-react'
import { Switch, ToggleChip } from '@ui/components'
import type { BlocksState } from '../code/useBlocks'
import { NEEDS_BOARD } from '../connection/needsBoard'
import type { consoleShown } from '../console/ConsoleScreen'
import type { ConsoleState } from '../console/useConsole'
import type { DocsState } from '../docs/useDocs'
import { rotationLabel, screensOf } from '../screens/screens'
import type { ScreensState } from '../screens/useScreens'
import { LINK_LOSS_MS } from '../remote/linkGuard'
import { withStopOnLoss } from '../remote/panel'
import type { Fullscreen } from '../remote/useFullscreen'
import type { RemoteDriveState, RemotePanelState } from '../remote/useRemote'
import type { WiringState } from '../wiring/useWiring'
import type { CanvasPart } from '../wiring/wiring'
import { ToolbarButton } from './ToolbarButton'

/* The top bar's buttons of one view: what they do is to what is selected in it. */

/** The right panel's details of the selection: whether there are any, whether they are on the screen. */
export interface Details {
  readonly any: boolean
  readonly shown: boolean
  readonly toggle: () => void
}

export function CodeTools({ blocks, canvas, details }: { blocks: BlocksState; canvas: boolean; details: Details }) {
  return (
    <>
      {canvas && (
        <ToolbarButton label="Select" help="The select tool: a drag on the canvas draws a box round blocks, as with Shift, instead of moving the canvas. Click again to move the canvas." title={blocks.selecting ? 'Select: drag a box round blocks (click to move the canvas again)' : 'Select: drag a box round blocks (or hold Shift)'}
          selected={blocks.selecting} pressed={blocks.selecting} onClick={() => blocks.setSelecting(!blocks.selecting)}>
          <SquareDashedMousePointer aria-hidden="true" />
        </ToolbarButton>
      )}
      <ToolbarButton label="Copy the selected blocks" help="Copies the selected blocks (Ctrl+C on the canvas does the same)." title="Copy the selected blocks (Ctrl+C)"
        disabled={blocks.selectedIds.length === 0} onClick={blocks.copy}>
        <Copy aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Paste the copied blocks" help="Pastes the copied blocks, a little further down and right each time (Ctrl+V on the canvas does the same)." title="Paste the copied blocks (Ctrl+V)"
        disabled={!blocks.canPaste} onClick={blocks.paste}>
        <ClipboardPaste aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Edit the selected block" help="Opens the details of the selected block (or variable) in the right panel, or hides them; a double-click on a block does the same." title="Edit: show or hide the details of the selection (double-click a block)"
        selected={details.shown} pressed={details.shown} disabled={!details.any} onClick={details.toggle}>
        <Pencil aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton className="toolbar-danger" label="Remove the selection" help="Removes the selected blocks from the program, or the selected wire or variable from its pin (Delete on the canvas does the same)." title="Remove the selection (Delete)"
        disabled={!blocks.canRemove} onClick={blocks.removeSelected}>
        <Trash2 aria-hidden="true" />
      </ToolbarButton>
    </>
  )
}

/** The way back and on through the pages of the docs. */
export function DocsTools({ docs }: { docs: DocsState }) {
  return (
    <>
      <ToolbarButton label="Back in the docs" title="Back" disabled={!docs.back} onClick={docs.back}><ArrowLeft aria-hidden="true" /></ToolbarButton>
      <ToolbarButton label="Forward in the docs" title="Forward" disabled={!docs.forward} onClick={docs.forward}><ArrowRight aria-hidden="true" /></ToolbarButton>
    </>
  )
}

/** The device canvas's tools. */
export function WiringTools({ wiring, desk, connected, details, selected }: { wiring: WiringState; /** All the boards on one canvas. */ desk: { readonly on: boolean; readonly toggle: () => void; /** The project has more than one. */ readonly any: boolean }; connected: boolean; details: Details; /** The device selected on the canvas. */ selected: CanvasPart | undefined }) {
  const { missing } = wiring
  // The selected device, while it misses a wire; else every one that does.
  const only = selected && missing.includes(selected.key) ? selected : undefined
  return (
    <>
      <ToolbarButton label="All boards on one canvas" help="Shows every board of the project on one canvas, with its devices and the links between the boards. A click on another board goes on with that one, a drag moves it."
        title={!desk.any ? 'The project has one board: add another in Project, Boards' : desk.on ? 'Show this board alone' : 'Show all the boards on one canvas'} selected={desk.on && desk.any} pressed={desk.on && desk.any} disabled={!desk.any} onClick={desk.toggle}>
        <CircuitBoard aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Auto connect" help="Wires what the selected device still misses, or every device when none is selected: its pins, its bus and its supply, each where it is best. What is wired already stays, and one Undo takes it all off."
        title={missing.length === 0 ? 'Every device is connected' : `Auto connect ${only ? only.label : 'all devices'}`} disabled={missing.length === 0} onClick={() => wiring.autoConnect(only?.key)}>
        <Cable aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Turn the selected device" help="Turns the selected device a quarter to the right; the R key does the same." title="Turn by 90° (R)" disabled={!selected} onClick={() => selected && wiring.turn(selected)}>
        <RotateCw aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Try each wire on the board" help="While it is on, a device wired on the canvas is put on the connected board at once with its new pin, and the bar says whether the board took it. Nothing is stored: Write does that." title={connected ? 'Try each wire on the board as it is made' : NEEDS_BOARD}
        selected={wiring.trying} pressed={wiring.trying} disabled={!connected} onClick={() => wiring.setTrying(!wiring.trying)}>
        <Zap aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Show the selected device" help="Opens the details of the selected device in the right panel, or hides them; a double-click on a device does the same." title="Show or hide the details of the selected device"
        selected={details.shown} pressed={details.shown} disabled={!details.any} onClick={details.toggle}>
        <Pencil aria-hidden="true" />
      </ToolbarButton>
    </>
  )
}

export function ConsoleTools({ state, shown, onClear }: { state: ConsoleState; shown: ReturnType<typeof consoleShown>; onClear: () => void }) {
  return (
    <>
      <ToolbarButton label="Mark all as read" help="Marks every error the console shows as read, so nothing blinks for them; they stay in the list." title="Mark the errors shown as read"
        disabled={!shown.entries.some((e) => !e.read)} onClick={() => state.markRead({ ids: shown.entries.map((e) => e.id) })}>
        <CheckCheck aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton className="toolbar-danger" label="Clear the console" help="Removes what the console shows: its errors and log lines." title="Clear: remove what is shown"
        disabled={shown.entries.length === 0 && shown.lines.length === 0} onClick={onClear}>
        <Trash2 aria-hidden="true" />
      </ToolbarButton>
    </>
  )
}

/** The simulated board's own picture of its display on the canvas: whether it is shown. */
export interface RealPicture {
  readonly on: boolean
  readonly toggle: () => void
  /** Why there is no picture to show. */
  readonly none?: string
}

export function ScreensTools({ screens, connected, details, real }: { screens: ScreensState; connected: boolean; details: Details; real?: RealPicture }) {
  return (
    <>
      <ToolbarButton label="Rotate display" help="Rotates the display by 90° clockwise for this project (0°, 90°, 180°, 270°). Saved with the project and applied on Write and Live."
        title={!screens.display ? 'Turn the screen on in Project, Display first' : `Rotate display 90° (now ${rotationLabel(screens.rotation)})`} disabled={!screens.display} onClick={screens.rotate}>
        <RotateCw aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton selected={screens.live} label="Live on the board" pressed={screens.live} help="Shows the design on the board's display as it is edited: the screen started afresh once, then only what changes. Write stores it to show at start."
        title={!screens.canLive ? (!connected ? NEEDS_BOARD : 'Turn the screen on in Project, Display first') : screens.live ? 'Live on the board (press to stop sending)' : 'Show the design on the board live'} disabled={!screens.canLive && !screens.live} onClick={screens.toggleLive}>
        <Cast aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton selected={screens.twin} label="Mirror the board's display" pressed={screens.twin} help="Shows what the board's display shows, read only: the screen the board has on it and the program's values in its widgets (asked for only while this view is open). Live, which sends the design to the board, turns it off."
        title={!screens.canLive && !screens.twin ? (!connected ? NEEDS_BOARD : 'Turn the screen on in Project, Display first') : screens.twin ? "Mirroring the board's display (press to edit the design again)" : "Mirror the board's display: its screen and the program's values"} disabled={!screens.canLive && !screens.twin} onClick={screens.toggleTwin}>
        <MonitorPlay aria-hidden="true" />
      </ToolbarButton>
      {real && (
        <ToolbarButton selected={real.on} label="Real picture" pressed={real.on} help="Shows the pixels the simulated board's firmware sends to its display, instead of the app's drawing of the design, with the left panel collapsed. Read only; Live and Write still change what the board draws."
          title={real.none ?? (real.on ? "The simulated board's real picture (press for the design again)" : "Show the simulated board's real picture")} disabled={real.none !== undefined} onClick={real.toggle}>
          <MonitorCheck aria-hidden="true" />
        </ToolbarButton>
      )}
      <ToolbarButton label="Edit the selected object" help="Opens the details of the selected screen or widget in the right panel, or hides them; a double-click on it does the same." title="Edit: show or hide the details of the selection (double-click it)"
        selected={details.shown} pressed={details.shown} disabled={!details.any} onClick={details.toggle}>
        <Pencil aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton className="toolbar-danger" label="Remove the selected object" help="Removes the selected screen or widget with everything inside it (Delete on the canvas does the same)." title="Remove the selection (Delete)"
        disabled={screens.selected === undefined} onClick={() => screens.selected && screens.remove(screens.selected.id)}>
        <Trash2 aria-hidden="true" />
      </ToolbarButton>
      <span className="screens-tabs" role="tablist" aria-label="Screens" data-help="The project's screens: a click shows one on the canvas.">
        {screensOf(screens.screens).map((s) => (
          <ToggleChip key={s.id} role="tab" aria-selected={screens.shown?.id === s.id} selected={screens.shown?.id === s.id} disabled={screens.twinOn} title={screens.twinOn ? 'The board picks the screen while its display is mirrored' : `Show ${s.name}`} onClick={() => screens.select(s.id)}>{s.name}</ToggleChip>
        ))}
      </span>
    </>
  )
}

function DriveButton({ state, drive }: { state: RemotePanelState; drive: RemoteDriveState }) {
  const { driving } = state
  return (
    <ToolbarButton selected={driving} label="Control" pressed={driving} help="Switches the panel from editing to controlling: the widgets, the keys and the gamepad write the variables they are bound to. The project's program is loaded and run first when it is not the one that runs. Off, sticks and buttons go back to rest; when the window loses the focus, all but the gamepad's do."
      title={driving ? 'Controlling (press to edit the panel)' : drive.starting ? 'Loading the program…' : drive.why ?? 'Control: the panel, the keys and the gamepad write the variables'} disabled={!driving && (drive.why !== undefined || drive.starting)} onClick={drive.toggle}>
      <Gamepad2 aria-hidden="true" />
    </ToolbarButton>
  )
}

export function RemoteTools({ state, drive, screen, details }: { state: RemotePanelState; drive: RemoteDriveState; screen: Fullscreen; details: Details }) {
  const { driving, selectedId } = state
  return (
    <>
      <DriveButton state={state} drive={drive} />
      <ToolbarButton label="Full screen" help="Shows the panel alone on the whole screen, with Control and Safe stop above it. Esc leaves it." title="Full screen (Esc leaves it)" onClick={screen.toggle}>
        <Maximize aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Edit the selected widget" help="Opens the details of the selected widget in the right panel, or hides them; a double-click on it does the same." title="Edit: show or hide the details of the selection (double-click it)"
        selected={details.shown} pressed={details.shown} disabled={!details.any} onClick={details.toggle}>
        <Pencil aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton className="toolbar-danger" label="Remove the selected widget" help="Removes the selected widget from the panel (Delete on it does the same)." title="Remove the selection (Delete)"
        disabled={driving || selectedId === undefined} onClick={() => selectedId !== undefined && state.remove(selectedId)}>
        <Trash2 aria-hidden="true" />
      </ToolbarButton>
      <span className="remote-guard" title={`In control, the board goes to its safe state when it hears nothing of the app for ${LINK_LOSS_MS / 1000} s`}
        data-help="While you are in control, the board stops the program and switches off everything when it hears nothing of the app: the link broke, or the app ended. Boards linked with it stop too. Off, a control keeps the value it had last.">
        <Switch label="Stop on link loss" checked={state.panel.stopOnLoss !== false} onChange={(on) => state.edit((panel) => withStopOnLoss(panel, on))} />
      </span>
    </>
  )
}

/** The bar of the panel's full screen: Control, what it has to say, Safe stop (`stop`) and the way out. */
export function RemoteBar({ state, drive, screen, safe, stop }: { state: RemotePanelState; drive: RemoteDriveState; screen: Fullscreen; safe: boolean; stop: ReactNode }) {
  const note = drive.problem ?? (safe ? 'The board is in its safe state: leave the full screen to go on.' : undefined)
  return (
    <>
      <DriveButton state={state} drive={drive} />
      <span className="toolbar-spacer" />
      {(note ?? drive.pad) && <span className={`bar-note ${note ? 'is-error' : ''}`.trim()} role="status">{note ?? drive.pad}</span>}
      <span className="toolbar-spacer" />
      {stop}
      <ToolbarButton label="Leave the full screen" title="Leave the full screen (Esc)" onClick={screen.toggle}>
        <Minimize aria-hidden="true" />
      </ToolbarButton>
    </>
  )
}
