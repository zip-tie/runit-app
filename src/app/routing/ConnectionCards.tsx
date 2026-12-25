import { Bluetooth, Cable, Trash2, Usb, Wifi } from 'lucide-react'
import { Badge, Button, Card, DisclosureSection, EditableField, ScreenNote } from '@ui/components'
import { hexNumber } from '@ui/hex'
import type { ProviderRegistry } from './providerRegistry'
import { CHANNEL_TEXT, CONNECTION_TEXT, connectionUse, providerPurpose } from './connections'
import { ProviderRoutes } from './ProviderRoutes'
import { OWN_PROVIDERS, PROV_TYPE } from './routing'
import type { BoardConnection, LiveProvider } from './routing'
import type { RoutingState } from './useRouting'
import './Routing.css'

/*
 * How the board is reached, on the tab of each kind (Bluetooth, Wi-Fi & MQTT, UART). A connection every board has is one card that
 * says what it is for and who is on it, its channels under Advanced; a link to another board, or a channel on the board that the
 * project does not have, is a card of its own.
 */

const CONNECTION_ICON = { cable: Usb, bluetooth: Bluetooth, mqtt: Wifi } as const

/** Who uses it now; nothing until the board is read. */
function UseBadge({ routing, providers }: { routing: RoutingState; providers: readonly LiveProvider[] }) {
  if (!routing.known) return null
  const { tone, text } = connectionUse(providers, routing.snapshot.sessions, routing.link.session?.clientId, routing.link.defs.src)
  return <Badge tone={tone}>{text}</Badge>
}

/** Why there is nothing to show of what the board has. */
const unreadNote = (routing: RoutingState): string | undefined =>
  routing.known ? undefined : !routing.connected ? 'Connect the board to see who uses it and what it carries.' : routing.busy ? 'Reading from the board…' : 'Not read from the board: press Read.'

/** One of the connections every board has. */
export function ConnectionCard({ connection, routing, registry }: { connection: BoardConnection; routing: RoutingState; registry: ProviderRegistry }) {
  const { title, text } = CONNECTION_TEXT[connection]
  const Icon = CONNECTION_ICON[connection]
  const channels = OWN_PROVIDERS.filter((p) => p.connection === connection)
  return (
    <Card title={title} icon={<Icon aria-hidden="true" />} subhead={text}
      actions={<UseBadge routing={routing} providers={routing.snapshot.providers.filter((p) => channels.some((c) => c.id === p.id))} />}>
      <DisclosureSection label="Advanced">
        <ScreenNote>{unreadNote(routing)}</ScreenNote>
        {channels.length === 1
          ? <ProviderRoutes id={channels[0]!.id} routing={routing} registry={registry} />
          : channels.map((c) => (
            <section key={c.id} className="connections-channel">
              <h4>{CHANNEL_TEXT[c.role].title}{c.uuid !== undefined && <code>{hexNumber(c.uuid, 4)}</code>}</h4>
              <ScreenNote>{CHANNEL_TEXT[c.role].text}</ScreenNote>
              <ProviderRoutes id={c.id} routing={routing} registry={registry} />
            </section>
          ))}
      </DisclosureSection>
    </Card>
  )
}

/** The providers on the board that are not its own, a card each. */
export function OtherProviders({ providers, routing, registry, onName }: {
  providers: readonly LiveProvider[]
  routing: RoutingState
  registry: ProviderRegistry
  onName: (id: number, name: string) => void
}) {
  const busy = !routing.connected || !!routing.busy
  return (
    <>
      {providers.map((p) => {
        const Icon = p.type === PROV_TYPE.ble || p.type === PROV_TYPE.bleCentral ? Bluetooth : p.type === PROV_TYPE.mqtt ? Wifi : Cable
        const name = registry.name(p.id)
        return (
          <Card key={p.id} icon={<Icon aria-hidden="true" />} subhead={providerPurpose(p.type)}
            title={<EditableField className="connections-name" value={p.name ?? ''} maxLength={32} placeholder={name} aria-label={`Name of ${name}`} onChange={(value) => onName(p.id, value)} />}
            actions={<>
              <UseBadge routing={routing} providers={[p]} />
              {!p.system && <Button size="sm" variant="danger" disabled={busy} title={`Remove ${name}`} onClick={() => void routing.removeProvider(p.id)}><Trash2 aria-hidden="true" />Remove</Button>}
            </>}>
            <DisclosureSection label="Advanced">
              <ProviderRoutes id={p.id} routing={routing} registry={registry} />
            </DisclosureSection>
          </Card>
        )
      })}
    </>
  )
}
