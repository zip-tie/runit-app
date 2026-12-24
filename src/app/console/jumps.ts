import type { Ref } from '@backend'
import { findVariable } from '@engine'
import type { Variable } from '@engine'
import { pathOf } from '../code/variables'
import type { DeviceInfo } from '../devices/devices'
import type { DeviceSelection } from '../devices/useDevices'
import { PROJECT_TAB, sectionTab } from '../project/ProjectTabs'
import type { SettingSection } from '../settings/settings'
import type { ConsoleJumps } from './useConsole'

/** What the references of an error record lead to: the shown board's things by their names, and how each is opened. */
export interface JumpTargets {
  /** The variable or the block of the program an object on the board is. */
  readonly found: (ref: Ref) => unknown
  readonly tree: readonly Variable[]
  readonly blocks: readonly { readonly id: string }[]
  readonly blockName: (id: string) => string
  readonly devices: readonly DeviceInfo[]
  readonly pinName: (device: number, pin: number) => string
  readonly boardName: (board: number) => string | undefined
  /** A device of another board: its name, and its alias on this one. */
  readonly remoteDevice: (board: number, device: number) => { readonly name: string; readonly alias?: DeviceInfo | undefined } | undefined
  readonly remoteDevices: (board: number) => readonly DeviceInfo[] | undefined
  readonly projectKey: number | undefined
  readonly sections: readonly SettingSection[]
  readonly openVariable: (id: string) => void
  readonly openBlock: (id: string) => void
  readonly openDevice: (selection: DeviceSelection) => void
  /** Opens the device in its own board's view; false when the project has no such board. */
  readonly openRemoteDevice: (board: number, device: number) => boolean
  readonly openPin: (device: number, pin: number) => void
  readonly openTab: (tab: string) => void
}

/** Where the references of the console's errors lead in the app. */
export const consoleJumps = (at: JumpTargets): ConsoleJumps => {
  return {
    target: (ref) => {
      // An object of the program on the board that is a variable of the project: the Code view, with it selected.
      const found = at.found(ref) as { kind?: string; variable?: string } | undefined
      if (found?.kind === 'variable' && found.variable !== undefined && findVariable(at.tree, found.variable)) {
        const id = found.variable
        return { kind: 'other', name: pathOf(at.tree, id) ?? id, open: () => at.openVariable(id) }
      }
      // A block of the program: the Code view, with it selected.
      const block = found as { kind?: string; block?: string } | undefined
      if (block?.kind === 'block' && block.block !== undefined && at.blocks.some((b) => b.id === block.block)) {
        const id = block.block
        return { kind: 'other', name: at.blockName(id), open: () => at.openBlock(id) }
      }
      const remoteTarget = (boardId: number, devId: number) => {
        const boardLabel = at.boardName(boardId) ?? `Board ${boardId}`
        const found = at.remoteDevice(boardId, devId)
        const remoteDev = at.remoteDevices(boardId)?.find((d) => d.id === devId)
        const alias = found?.alias
        const devLabel = found?.name ?? `Device ${devId}`
        const name = devLabel.startsWith(boardLabel) ? devLabel : `${boardLabel}: ${devLabel}`
        const open = () => {
          if (at.openRemoteDevice(boardId, devId)) return
          if (alias) at.openDevice({ kind: 'device', id: alias.id })
        }
        return { name, remoteDev, alias, open }
      }
      const device = (id: number) => at.devices.find((d) => d.id === id)
      if (ref.kind === 'device') {
        if (ref.scope?.kind === 'board') {
          const { name, open } = remoteTarget(ref.scope.id, ref.id)
          return { kind: 'device', name, open }
        }
        const d = device(ref.id)
        return d && { kind: 'device', name: d.name, open: () => at.openDevice({ kind: 'device', id: d.id }) }
      }
      if ((ref.kind === 'pin' || ref.kind === 'channel') && ref.scope?.kind === 'device') {
        if (ref.scope.scope?.kind === 'board') {
          const { name, remoteDev, alias, open } = remoteTarget(ref.scope.scope.id, ref.scope.id)
          const pinAlias = remoteDev?.pinAliases.get(ref.id) ?? alias?.pinAliases.get(ref.id)
          return ref.kind === 'pin'
            ? { kind: 'device', name, detail: pinAlias ? `#${ref.id} ${pinAlias}` : `#${ref.id}`, open }
            : { kind: 'device', name, detail: `Channel ${ref.id}`, open }
        }
        const d = device(ref.scope.id)
        if (!d) return undefined
        return ref.kind === 'pin'
          ? { kind: 'device', name: d.name, detail: at.pinName(d.id, ref.id), open: () => at.openPin(d.id, ref.id) }
          : { kind: 'device', name: d.name, detail: `Channel ${ref.id}`, open: () => at.openDevice({ kind: 'device', id: d.id }) }
      }
      if (ref.kind === 'router_key') {
        if (ref.id === at.projectKey) return { kind: 'settings', name: 'Project', open: () => at.openTab(PROJECT_TAB) }
        const s = at.sections.find((t) => t.service.key === ref.id)
        return s && { kind: 'settings', name: s.title, open: () => at.openTab(sectionTab(s)) }
      }
      return undefined
    },
  }
}
