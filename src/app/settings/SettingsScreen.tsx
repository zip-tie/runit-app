import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { Bluetooth, Download, Plus, RefreshCw, Send, Trash2 } from 'lucide-react'
import { bundledEnums, bundledLinkDefinitions } from '@backend'
import type { FieldValues, WireField } from '@backend'
import { ActionRow, Badge, Button, Card, CardStack, ChoiceField, DisclosureSection, EditableField, FormGrid, FormRow, HexField, PageShell, PanelHeader, ScreenNote, Switch, TextField } from '@ui/components'
import { JsonLayoutRenderer } from '@ui/framework'
import type { LayoutNode, SlotRegistry } from '@ui/framework'
import { ErrorsCard } from '../console/ErrorView'
import type { Choice } from '@ui/components'
import { FieldsForm } from '../devices/FieldsForm'
import type { PinContext } from '../devices/FieldsForm'
import { channelsOf, FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER, newGattChannel, ownGattService, servicesOf } from './gatt'
import type { GattChannel } from './gatt'
import { settingTitle } from './settings'
import type { SettingGroup, SettingSection, SettingTable } from './settings'
import type { ProviderRegistry } from '../routing/providerRegistry'
import { ProviderRoutes } from '../routing/ProviderRoutes'
import { standardModulePorts } from '../routing/routing'
import { ChannelCarries, ChannelForwards } from './ChannelRouting'
import type { RoutingState } from '../routing/useRouting'
import type { BoardSettingsState, SettingSource } from './useBoardSettings'
import workspaceSpec from '../ui-specs/workspace.json'
import { NEEDS_BOARD } from '../connection/needsBoard'

const DEFAULT_GATT_SVC_UUID = parseInt(workspaceSpec.gatt.defaultServiceUuid, 16)

/*
 * A settings tab of the Project view: the settings of one service descriptor. Every label, unit, choice and help text is the
 * descriptor's (the write command's fields); the values are the project's, or the board's while the project keeps none.
 * Action buttons stay in fixed positions (disabled when inapplicable) to avoid layout shifts.
 */

/** What Read does to the project's own values, for every Read of settings. */
export const READ_REPLACES = "Read the board's values: they take the place of the project's own (Undo brings those back)"

/** Source badge plus fixed-position Apply and Revert buttons (never shifting when values change). */
export function SourceBar({ source, differs, connected, busy, onApply, onDrop }: {
  source: SettingSource; differs: boolean; connected: boolean; busy: boolean; onApply: () => void; onDrop: () => void
}) {
  const canApply = connected && differs
  const canRevert = source === 'project'
  return (
    <span className="settings-actions">
      {source === 'project' && (differs
        ? <Badge tone="warning" title="Project values differ from what is currently on the board">not on board</Badge>
        : <Badge tone="success" title="Saved in project and applied at boot after Write">in project</Badge>)}
      {source === 'board' && <Badge tone="info" title="Showing values read from the board">from board</Badge>}
      <Button
        size="sm"
        variant={canApply ? 'primary' : 'default'}
        disabled={busy || !canApply}
        title={!connected ? NEEDS_BOARD : canApply ? 'Send these values to the board now (use toolbar Write to persist across restarts)' : 'Board already has these values'}
        onClick={onApply}
      >
        <Send aria-hidden="true" />Apply
      </Button>
      <Button
        size="sm"
        disabled={busy || !canRevert}
        title={canRevert ? 'Drop project override and use board values' : 'No project override to revert'}
        onClick={onDrop}
      >
        <Download aria-hidden="true" />Revert
      </Button>
    </span>
  )
}

function FormCard({ group, state, context }: { group: SettingGroup; state: BoardSettingsState; context: PinContext }) {
  return (
    <Card title={settingTitle(group.command)} help={group.command.write?.description ?? group.command.description}
      actions={<SourceBar source={state.formSource(group)} differs={state.formDiffers(group)} connected={state.connected} busy={state.busy !== undefined}
        onApply={() => state.applyForm(group)} onDrop={() => state.dropForm(group)} />}>
      <FieldsForm layout={group.layout} values={state.formValues(group)} context={context}
        onChange={(values: FieldValues) => state.changeForm(group, values)} />
    </Card>
  )
}

/** The members of the enum a column index names, the `…_NONE` one (no event) left out. */
const columnsOf = (field: WireField): { readonly index: number; readonly label: string; readonly description?: string }[] =>
  (bundledEnums()[field.indexEnum ?? '']?.members ?? [])
    .filter((m) => !m.name.endsWith('_NONE'))
    .map((m) => ({ index: m.value, label: m.alias ?? m.name, ...(m.description ? { description: m.description } : {}) }))

/** A settings table, one column per target and one row per event kind: each cell a choice of the enum the cells take. */
function TableCard({ table, state, nameOf }: { table: SettingTable; state: BoardSettingsState; nameOf: (device: number) => string }) {
  const rows = state.tableRowsOf(table)
  const columns = columnsOf(table.cells)
  const choices: Choice<number>[] = (table.cells.choices ?? []).map((c) => ({ value: Number(c.value), label: c.label, ...(c.description ? { description: c.description } : {}) }))
  const set = (row: number, index: number, value: number) =>
    state.changeTable(table, rows.map((r, i) => (i === row ? { ...r, cells: r.cells.map((c, j) => (j === index ? value : c)) } : r)))
  return (
    <Card title={settingTitle(table.command)} help={table.command.write?.description ?? table.command.description}
      actions={<SourceBar source={state.tableSource(table)} differs={state.tableDiffers(table)} connected={state.connected} busy={state.busy !== undefined}
        onApply={() => state.applyTable(table)} onDrop={() => state.dropTable(table)} />}>
      {rows.length === 0
        ? <ScreenNote>{state.connected ? 'Reading board rails…' : 'Connect the board to view power rail responses.'}</ScreenNote>
        : (
          <table className="settings-table">
            <thead><tr><th />{rows.map((r) => <th key={r.target}>{nameOf(r.target)}</th>)}</tr></thead>
            <tbody>
              {columns.map((col) => (
                <tr key={col.index} data-help={col.description}>
                  <th>{col.label}</th>
                  {rows.map((r, i) => (
                    <td key={r.target}>
                      <ChoiceField<number> aria-label={`${col.label}: ${nameOf(r.target)}`} value={r.cells[col.index]} choices={choices} onChange={(v) => v !== undefined && set(i, col.index, v)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </Card>
  )
}

/** The project's own Bluetooth channels, a card each: its name and what it carries; the UUIDs and the rest under Advanced. */
function GattEditor({ section, state, registry, routing }: { section: SettingSection; state: BoardSettingsState; registry: ProviderRegistry; routing?: RoutingState }) {
  const channels = channelsOf(state.gattServices())
  const own = ownGattService()
  const board = state.live.gatt ?? (own ? [own] : [])
  const modules = useMemo(() => standardModulePorts(bundledLinkDefinitions()), [])
  const set = (next: readonly GattChannel[]) => state.changeGatt(servicesOf(next))
  const change = (provider: number, part: Partial<GattChannel>) => set(channels.map((c) => (c.provider === provider ? { ...c, ...part } : c)))
  const add = () => set([...channels, newGattChannel(channels, board, registry.freeFrom(FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER) ?? FIRST_WAY_PROVIDER, DEFAULT_GATT_SVC_UUID)])
  return (
    <>
      <Card
        title="Channels for other apps"
        subhead="For exchanging data with another program, for example an app on a phone. The runIT app needs none."
        help="Each channel is a Bluetooth characteristic a phone or another program can write to and listen on. Apply makes them on the board at once (the Bluetooth connection drops for a moment); the toolbar's Write keeps them across restarts."
        actions={<SourceBar source={state.gattSource()} differs={state.gattDiffers()} connected={state.connected} busy={state.busy !== undefined}
          onApply={() => state.applyGatt(section, routing?.refresh)} onDrop={() => state.dropGatt()} />}
      >
        <ActionRow inline>
          <Button size="sm" onClick={add}><Plus aria-hidden="true" />Add channel</Button>
        </ActionRow>
      </Card>
      {channels.map((c) => {
        const name = registry.name(c.provider)
        return (
          <Card key={c.provider} icon={<Bluetooth aria-hidden="true" />}
            title={<EditableField className="connections-name" value={state.providerName(c.provider)} maxLength={32} placeholder={name} aria-label={`Name of ${name}`} onChange={(value) => state.setProviderName(c.provider, value)} />}
            actions={<Button size="sm" variant="danger" title={`Remove ${name}`} onClick={() => set(channels.filter((o) => o.provider !== c.provider))}><Trash2 aria-hidden="true" />Remove</Button>}>
            <ChannelCarries routes={c} modules={modules} onChange={(routes) => change(c.provider, routes)} />
            <ScreenNote>With nothing chosen, no data goes over it.</ScreenNote>
            <DisclosureSection label="Advanced">
              <FormGrid>
                <FormRow label="Characteristic UUID" note="What the other program looks for: it writes to it and listens on it."><HexField aria-label="Characteristic UUID" min={1} max={0xffff} digits={4} value={c.chr} onCommit={(chr) => change(c.provider, { chr })} /></FormRow>
                <FormRow label="Service UUID" note="Channels with the same one are one Bluetooth service."><HexField aria-label="Service UUID" min={1} max={0xffff} digits={4} value={c.service} onCommit={(service) => change(c.provider, { service })} /></FormRow>
                <FormRow label="Description" note="The name other programs see (max 15 characters).">
                  <TextField aria-label="Characteristic description" maxLength={15} value={c.name} onChange={(event) => change(c.provider, { name: event.target.value })} />
                </FormRow>
                <FormRow label="Framing" note="Off: raw bytes. On: whole runIT frames, needed for a session.">
                  <Switch label={c.framed ? 'On' : 'Off'} checked={c.framed} onChange={(framed) => change(c.provider, { framed })} />
                </FormRow>
              </FormGrid>
              <ChannelForwards provider={c.provider} routes={c} targets={state.forwardTargets()} registry={registry} onChange={(routes) => change(c.provider, routes)} />
              {routing && <ProviderRoutes id={c.provider} routing={routing} registry={registry} sessionOnly />}
            </DisclosureSection>
          </Card>
        )
      })}
    </>
  )
}

type SectionProps = { section: SettingSection; state: BoardSettingsState; context: PinContext; nameOf: (device: number) => string; registry: ProviderRegistry; routing?: RoutingState }

/** The forms of a section's settings (uses `service.ui.layout` when declared in JSON, else stacks every group/table/editor). */
function SettingsCards({ section, state, context, nameOf, registry, routing }: SectionProps): ReactNode {
  const customLayout = section.service.ui?.layout
  if (customLayout && customLayout.length > 0) {
    const slots: Record<string, () => ReactNode> = {
      errors: () => (section.service.key !== undefined ? <ErrorsCard about={`router_key:${section.service.key}`} /> : null),
      gatt: () => (section.record?.editor === 'ble' ? <GattEditor section={section} state={state} registry={registry} {...(routing ? { routing } : {})} /> : null),
    }
    for (const g of section.groups) slots[`form:${g.command.id}`] = () => <FormCard key={g.key} group={g} state={state} context={context} />
    for (const t of section.tables) slots[`table:${t.command.id}`] = () => <TableCard key={t.key} table={t} state={state} nameOf={nameOf} />
    return <JsonLayoutRenderer nodes={customLayout as unknown as readonly LayoutNode[]} slots={slots as SlotRegistry} />
  }
  return (
    <>
      {section.groups.map((g) => <FormCard key={g.key} group={g} state={state} context={context} />)}
      {section.tables.map((t) => <TableCard key={t.key} table={t} state={state} nameOf={nameOf} />)}
      {section.record?.editor === 'ble' && <GattEditor section={section} state={state} registry={registry} {...(routing ? { routing } : {})} />}
    </>
  )
}

/** A section's settings: header with fixed Read button, board errors card, and setting cards. */
export function SettingsSection({ title, first = false, ...props }: SectionProps & { title?: string; first?: boolean }) {
  const { section, state } = props
  const hasCustomLayout = (section.service.ui?.layout?.length ?? 0) > 0
  return (
    <>
      {title && (
        <PanelHeader className={first ? undefined : 'ui-page-section-head'} title={title}>
          <Button size="sm" disabled={!state.connected || state.busy !== undefined} title={state.connected ? READ_REPLACES : NEEDS_BOARD} onClick={() => state.read(section)}>
            <RefreshCw aria-hidden="true" />Read
          </Button>
        </PanelHeader>
      )}
      {hasCustomLayout ? (
        <SettingsCards {...props} />
      ) : (
        <CardStack>
          {section.service.key !== undefined && <ErrorsCard about={`router_key:${section.service.key}`} />}
          <SettingsCards {...props} />
        </CardStack>
      )}
    </>
  )
}

/** A standalone settings tab; its Read is in the top bar. */
export function SettingsScreen(props: SectionProps) {
  return (
    <PageShell>
      <SettingsSection {...props} />
    </PageShell>
  )
}
