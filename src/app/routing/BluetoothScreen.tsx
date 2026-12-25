import type { ReactNode } from 'react'
import { CardStack, PageShell } from '@ui/components'
import { JsonLayoutRenderer } from '@ui/framework'
import type { LayoutNode } from '@ui/framework'
import workspaceSpec from '../ui-specs/workspace.json'
import { ErrorsCard } from '../console/ErrorView'
import { ConnectionCard, OtherProviders } from './ConnectionCards'
import type { ProviderRegistry } from './providerRegistry'
import { ownProvider, PROV_TYPE } from './routing'
import type { RoutingState } from './useRouting'

/** The Bluetooth tab: the board's own connection, its link to another board, and the project's own channels (`channels`). */
export function BluetoothScreen({ routing, registry, inProject, onName, channels }: {
  registry: ProviderRegistry
  routing: RoutingState
  /** The providers of the project's channels: edited in `channels`, so they have no card of the board's. */
  inProject: ReadonlySet<number>
  onName: (id: number, name: string) => void
  channels: ReactNode
}) {
  const others = routing.snapshot.providers.filter((p) => (p.type === PROV_TYPE.ble || p.type === PROV_TYPE.bleCentral) && !ownProvider(p.id) && !inProject.has(p.id))
  return (
    <PageShell>
      <JsonLayoutRenderer
        nodes={workspaceSpec.screens.bluetooth as unknown as readonly LayoutNode[]}
        slots={{
          connections: () => (
            <CardStack>
              <ErrorsCard about={`router_key:${routing.link.defs.keys.provider}`} />
              <ConnectionCard connection="bluetooth" routing={routing} registry={registry} />
              <OtherProviders providers={others} routing={routing} registry={registry} onName={onName} />
            </CardStack>
          ),
          channels: () => channels,
        }}
      />
    </PageShell>
  )
}
