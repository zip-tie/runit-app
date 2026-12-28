import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Badge, DeviceTile, PaletteSectionHeader, TreeSlab } from '@ui/components'
import { resolveIcon } from '@ui/framework'
import workspaceSpec from '../ui-specs/workspace.json'
import type { SettingSection } from '../settings/settings'
import type { BoardSettingsState } from '../settings/useBoardSettings'
import { useErrors } from '../console/useConsole'
import type { ControllerKind } from '../interfaces/interfaces'

/*
 * The tabs of the Project view's left panel, driven declaratively by `ui-specs/workspace.json` and each service
 * descriptor's optional `ui` metadata (`ui.tab`, `ui.hidden`, `ui.icon`).
 */

export const PROJECT_TAB = 'project'
export const BOARDS_TAB = 'boards'
export const BLUETOOTH_TAB = 'bluetooth'
export const WIFI_MQTT_TAB = 'wifi-mqtt'
export const UART_TAB = 'interfaces:uart'
export const I2C_TAB = 'interfaces:i2c'
export const SPI_TAB = 'interfaces:spi'
/** The tab a controller of `kind` is set on. */
export const interfaceTab = (kind: ControllerKind): string => (kind === 'uart' ? UART_TAB : kind === 'i2c' ? I2C_TAB : SPI_TAB)
export const POWER_TAB = 'power'
export const DISPLAY_TAB = 'display'
export const FIRMWARE_TAB = 'firmware'
export const APP_TAB = 'app-settings'

/** The tab a settings section is on: its descriptor's `ui.tab`, else its own `settings:<id>`. */
export const sectionTab = (section: SettingSection): string => section.service.ui?.tab ?? `settings:${section.service.id}`

/** The sections with settings the project shows (excluding the project router and any service marked `ui.hidden`). */
export const projectSections = (sections: readonly SettingSection[], projectKey: number | undefined): SettingSection[] =>
  sections.filter((s) => s.service.key !== projectKey && s.service.ui?.hidden !== true)

/** The sections tab `tab` shows. */
export const sectionsOn = (sections: readonly SettingSection[], tab: string): SettingSection[] => sections.filter((s) => sectionTab(s) === tab)

/** The section's settings say something the board does not have. */
const differs = (section: SettingSection, state: BoardSettingsState): boolean =>
  section.groups.some((g) => state.formDiffers(g)) || section.tables.some((t) => state.tableDiffers(t))
  || (section.record?.editor === 'ble' && state.gattDiffers())

/** How many controllers of a kind are free, of how many (the tabs show the used ones). */
export interface FreeCount { readonly free: number; readonly total: number }

type InterfaceKey = 'uart' | 'i2c' | 'spi'

/** The Interfaces group: driven by `ui-specs/workspace.json` (`projectTabs.interfaces`). */
function InterfaceTabs({ tab, onTab, free }: { tab: string | undefined; onTab: (tab: string) => void; free: Readonly<Record<InterfaceKey, FreeCount>> }) {
  const [open, setOpen] = useState(true)
  const items = workspaceSpec.projectTabs.interfaces
  return (
    <>
      <PaletteSectionHeader label="Interfaces" count={items.length} open={open} onToggle={() => setOpen(!open)} />
      {open && items.map((item) => {
        const count = free[item.kind as InterfaceKey]
        const Icon = resolveIcon(item.icon)
        return (
          <TreeSlab
            key={item.id}
            icon={<DeviceTile size="small" icon={Icon} />}
            label={item.label}
            title={item.title}
            selected={tab === item.id}
            badges={count && <Badge tone="count" size="compact" title={`${count.total - count.free} of ${count.total} used`}>{count.total - count.free}/{count.total}</Badge>}
            onClick={() => onTab(item.id)}
          />
        )
      })}
    </>
  )
}

export interface ProjectTab {
  readonly id: string
  readonly label: string
  readonly title: string
  /** The services whose settings are on it. */
  readonly tags: string
}

/** Every page of the Project view but the landing one, in the order of the tabs. */
export const projectTabs = (sections: readonly SettingSection[]): ProjectTab[] => {
  const { board, interfaces, app } = workspaceSpec.projectTabs
  const tab = ({ id, label, title }: { id: string; label: string; title: string }): ProjectTab => ({ id, label, title, tags: sectionsOn(sections, id).map((s) => `${s.service.id} ${s.title}`).join(' ') })
  return [...board.map(tab), ...sections.filter((s) => !s.service.ui?.tab).map((s) => tab({ id: sectionTab(s), label: s.title, title: s.service.description ?? '' })), ...interfaces.map(tab), ...app.map(tab)]
}

export function ProjectTabs({ tab, onTab, sections, state, free, profile = false }: {
  tab: string; onTab: (tab: string) => void; sections: readonly SettingSection[]; state: BoardSettingsState
  free: Readonly<Record<InterfaceKey, FreeCount>>
  /** The board profile mode: the board's tabs alone. */
  profile?: boolean
}) {
  const [boardOpen, setBoardOpen] = useState(true)
  const [appOpen, setAppOpen] = useState(true)
  const errors = useErrors()
  const own = sections.filter((s) => !s.service.ui?.tab)
  const boardTabs = workspaceSpec.projectTabs.board.filter((t) => !profile || t.profile)
  const appTabs = workspaceSpec.projectTabs.app

  const slab = (id: string, Icon: LucideIcon, label: string, title?: string, count?: FreeCount) => {
    const on = sectionsOn(sections, id)
    const unread = on.reduce((n, s) => n + (s.service.key === undefined || !errors ? 0 : errors.console.unread(`router_key:${s.service.key}`)), 0)
    const changed = on.some((s) => differs(s, state)) || (id === WIFI_MQTT_TAB && state.mqttChannelsDiffers())
    return (
      <TreeSlab key={id} icon={<DeviceTile size="small" icon={Icon} />} label={label} {...(title ? { title } : {})} selected={tab === id} isError={unread > 0}
        badges={<>
          {count && <Badge tone="count" size="compact" title={`${count.total - count.free} of ${count.total} used`}>{count.total - count.free}/{count.total}</Badge>}
          {changed && <Badge tone="warning" size="compact" title="Not on the board yet">changed</Badge>}
          {unread > 0 && <Badge tone="danger" size="compact" title={`${unread} errors not read (Console)`}>{unread}</Badge>}
        </>}
        onClick={() => onTab(id)} />
    )
  }

  return (
    <div className="settings-tabs">
      <PaletteSectionHeader label="Board" count={boardTabs.length + (profile ? 0 : own.length)} open={boardOpen} onToggle={() => setBoardOpen(!boardOpen)} />
      {boardOpen && (
        <>
          {boardTabs.map((t) => slab(t.id, resolveIcon(t.icon), t.label, t.title))}
          {!profile && own.map((s) => slab(sectionTab(s), resolveIcon(s.service.ui?.icon, SlidersHorizontal), s.title, s.service.description))}
        </>
      )}
      <InterfaceTabs tab={tab} onTab={onTab} free={free} />
      {!profile && <PaletteSectionHeader label="App" count={appTabs.length} open={appOpen} onToggle={() => setAppOpen(!appOpen)} />}
      {!profile && appOpen && appTabs.map((t) => slab(t.id, resolveIcon(t.icon), t.label, t.title))}
    </div>
  )
}
