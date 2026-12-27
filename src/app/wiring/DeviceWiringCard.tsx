import { ActionRow, Button, Card, ChoiceField, FormGrid, FormRow, NumberField, Slider } from '@ui/components'
import type { DeviceInfo } from '../devices/devices'
import { usualWork } from './loads'
import type { DeviceModel } from './projectWiring'
import { amps, currentOf, volts } from './supply'
import type { WiringState } from './useWiring'
import { modelOf } from './voltage'
import { partKey } from './wiring'

/** Stands in the list of models for the user's own currents. */
const OWN = 'own'

/**
 * What the device canvas knows of a device, in the device's panel: which model it is and how hard it works (what the supply is worked
 * out from), and the blocks that use it.
 */
export function DeviceWiringCard({ state, device, blocks, onOpenBlock, onOpenSettings }: {
  state: WiringState
  device: DeviceInfo
  /** The blocks of the program that use it, under their names. */
  blocks: readonly { readonly id: string; readonly name: string }[]
  onOpenBlock: (id: string) => void
  /** Absent: its settings are on the screen already. */
  onOpenSettings?: () => void
}) {
  const part = state.parts.find((p) => p.key === partKey(device.id))
  if (!part) return null
  const model = modelOf(state.ctx.models, part)
  const kept = state.part.wiring?.models.find((m) => m.device === device.id)
  // A field set to undefined goes: the project keeps only what the user chose.
  const set = (change: Partial<DeviceModel>) => state.setModel({ device: device.id, ...Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined)) })
  // At the voltage of its supply once it is wired; else at the highest its figures are of.
  const mV = state.supply.nets.find((n) => n.loads.some((l) => l.device.id === device.id))?.set_mV
  const [run, peak] = (['run', 'peak'] as const).map((activity) => currentOf(state.part, part, activity, mV))
  const own = !model || kept?.run_mA !== undefined || kept?.peak_mA !== undefined
  const usual = model && usualWork(model.load, mV)
  const draws = run === undefined ? 'Its current is not known.' : `Draws ${amps(run)}${peak !== undefined && peak > run ? `, up to ${amps(peak)}` : ''}.`
  return (
    <Card title="Model and supply" subhead={`${draws}${model?.mV ? ` Takes ${volts(model.mV.min)} to ${volts(model.mV.max)}.` : ''}`}>
      {model && (
        <FormRow label="Model">
          <ChoiceField<string> aria-label="Model" value={own ? OWN : model.id} choices={[...part.def.models.map((m) => ({ value: m.id, label: m.label })), { value: OWN, label: 'Other' }]}
            onChange={(id) => set(id === OWN ? { model: model.id, run_mA: Math.round(run ?? 0), peak_mA: Math.round(peak ?? 0) } : { model: id })} />
        </FormRow>
      )}
      {usual !== undefined && !own && (
        <FormRow label="Load">
          <Slider label="Load" value={kept?.load_pct ?? Math.round(usual * 20) * 5} min={0} max={100} step={5} format={(v) => (v === 0 ? 'Free' : v === 100 ? 'Stalled' : `${v} %`)} onChange={(load_pct) => set({ model: model!.id, load_pct })} />
        </FormRow>
      )}
      {own && (
        <FormGrid>
          <FormRow label="Current, mA"><NumberField value={kept?.run_mA} min={0} max={100_000} step={10} aria-label="Current, mA" onCommit={(run_mA) => set({ ...kept, run_mA })} /></FormRow>
          <FormRow label="Highest, mA"><NumberField value={kept?.peak_mA} min={0} max={100_000} step={10} aria-label="Highest current, mA" onCommit={(peak_mA) => set({ ...kept, peak_mA })} /></FormRow>
        </FormGrid>
      )}
      {(blocks.length > 0 || onOpenSettings) && (
        <ActionRow>
          {onOpenSettings && <Button size="sm" onClick={onOpenSettings}>Settings</Button>}
          {blocks.map((b) => <Button key={b.id} size="sm" title="Show the block that uses it" onClick={() => onOpenBlock(b.id)}>{b.name}</Button>)}
        </ActionRow>
      )}
    </Card>
  )
}
