import { ScreenNote, ToggleChip } from '@ui/components'
import type { ChannelRoutes } from '../project/projectFile'
import type { ProviderRegistry } from '../routing/providerRegistry'
import type { ModulePortSpec } from '../routing/routing'

/*
 * What one of the project's own channels carries, chosen on its card: kept in the project, with or without a board. Apply sends it.
 */

const toggled = (list: readonly number[] = [], id: number): number[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

/** Which of the board's data go over the channel. */
export function ChannelCarries({ routes, modules, onChange }: { routes: ChannelRoutes; modules: readonly ModulePortSpec[]; onChange: (routes: ChannelRoutes) => void }) {
  return (
    <>
      <div className="connections-label">Carries</div>
      <div className="connections-chips">
        {modules.map((m) => (
          <ToggleChip key={m.moduleId} selected={routes.carries?.includes(m.moduleId) === true} title={m.description} onClick={() => onChange({ carries: toggled(routes.carries, m.moduleId) })}>{m.name}</ToggleChip>
        ))}
      </div>
    </>
  )
}

/** The other ways what comes in on the channel goes out on, unchanged. */
export function ChannelForwards({ provider, routes, targets, registry, onChange }: {
  provider: number; routes: ChannelRoutes; targets: readonly number[]; registry: ProviderRegistry; onChange: (routes: ChannelRoutes) => void
}) {
  return (
    <>
      <div className="connections-label">Forwards to</div>
      <div className="connections-chips">
        {targets.filter((id) => id !== provider).map((id) => (
          <ToggleChip key={id} selected={routes.forwards?.includes(id) === true} onClick={() => onChange({ forwards: toggled(routes.forwards, id) })}>{registry.name(id)}</ToggleChip>
        ))}
      </div>
      <ScreenNote>What comes in on this channel goes out there, unchanged.</ScreenNote>
    </>
  )
}
