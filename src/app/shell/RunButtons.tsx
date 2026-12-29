import { ArrowDown, ArrowUp, Bug, Cpu, Eye, HardDriveUpload, Pause, Play } from 'lucide-react'
import { NEEDS_BOARD } from '../connection/needsBoard'
import type { DevicesState } from '../devices/useDevices'
import { canPause } from '../useVm'
import type { useVm } from '../useVm'
import { ToolbarButton } from './ToolbarButton'
import type { ViewName } from './ViewTabs'

/**
 * Run (Pause while the program runs), in the Code view the eye and the bug, and Write, which sends the project to the board from
 * every view. In the board profile mode there is no program: Read takes the board's profile, Write sends the shown one.
 */
export function RunButtons({ vm, ed, view, profileMode, connected, debugShown, onDebug }: {
  vm: ReturnType<typeof useVm>
  /** The devices Read and Write act on: the project's, in the board profile mode the profile's. */
  ed: DevicesState
  view: ViewName
  profileMode: boolean
  connected: boolean
  /** The bug's panel is on the screen. */
  debugShown: boolean
  onDebug: () => void
}) {
  return (
    <>
      {profileMode ? null : vm.running ? (
        <ToolbarButton className="status-lost" label="Pause" help="Pauses the program on the board; Run goes on from where it paused." disabled={!vm.canStop}
          title={!canPause(vm.stepping) ? 'The program is stepped: it waits for each step by itself (Debug, Continuous runs it on)' : vm.stale ? 'Pause the program: it changed, Run then loads the new one' : vm.real ? 'Pause the program on the board' : 'Pause (a simulation)'} onClick={() => void vm.stop()}>
          <Pause aria-hidden="true" />
        </ToolbarButton>
      ) : (
        <ToolbarButton className={vm.canRun ? 'status-ok' : ''} label="Run" help="Loads the program into the board and runs it; while it runs, this is Pause." disabled={!vm.canRun}
          title={!connected ? NEEDS_BOARD : vm.busy ? 'Wait for the last command to end' : 'Load the program into the board and run it'} onClick={() => void vm.run('run')}>
          <Play aria-hidden="true" />
        </ToolbarButton>
      )}
      {view === 'Code' && !profileMode && (<>
      <ToolbarButton selected={vm.live.mode === 'live'} label="Live view" pressed={vm.live.mode === 'live'} help="Shows which blocks act and what the variables and the outputs hold, as it happens. On a running program it only starts watching it." disabled={!vm.canWatch}
        title={vm.live.mode === 'live' ? 'Watching the program live: a value you change in a block goes to the board at once (press to stop watching; it keeps running)' : !connected ? NEEDS_BOARD : vm.busy ? 'Wait for the last command to end' : vm.running && !vm.stale ? 'Watch the running program live' : 'Run the program and watch it live'} onClick={() => void vm.watchLive()}>
        <Eye aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton selected={vm.live.mode === 'debug' || debugShown} label="Debug" pressed={debugShown} help="Debug: step by step or loop by loop, in slow motion, with every block's output."
        title="Debug: stepping, slow motion and every block's output" onClick={onDebug}>
        <Bug aria-hidden="true" />
      </ToolbarButton>
      </>)}
      {profileMode && (view === 'Devices' || view === 'Project') && (
        <ToolbarButton label="Read the board profile" help="Reads the profile the board holds into the board profile mode, chosen in the profile list." title={!connected ? NEEDS_BOARD : 'Read the profile the board holds (chosen in the profile list)'}
          className="profile-io" disabled={!connected || ed.busy !== undefined} onClick={ed.read}>
          <span className="profile-io-icon" aria-hidden="true"><Cpu /><ArrowDown /></span>
        </ToolbarButton>
      )}
      <ToolbarButton label={profileMode ? 'Write the board profile' : 'Write to the board'} help="Writes the project to the board: the settings it keeps, its devices, their start commands, the program and the actions. In the board profile mode: the board's profile, and the board restarts." title={!connected ? NEEDS_BOARD : profileMode ? 'Write the board profile to the board (it restarts to create its devices)' : ed.problems.length > 0 ? `Write is refused until ${ed.problems.length === 1 ? 'a mistake' : `${ed.problems.length} mistakes`} of the project ${ed.problems.length === 1 ? 'is' : 'are'} fixed: the Project page lists ${ed.problems.length === 1 ? 'it' : 'them'}` : ed.pending ? 'Write to the board: there are changes to write (the devices, their start commands, the program and the actions)' : 'Write to the board: the devices, their start commands, the program and the actions (the stored project)'}
        className={profileMode ? 'profile-io' : ed.pending ? 'toolbar-pending' : undefined} disabled={!connected || ed.busy !== undefined} onClick={ed.write}>
        {profileMode ? <span className="profile-io-icon" aria-hidden="true"><Cpu /><ArrowUp /></span> : <HardDriveUpload aria-hidden="true" />}
      </ToolbarButton>
    </>
  )
}
