import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Bluetooth, Cable, Link2, Terminal, Trash2, Wifi } from 'lucide-react'
import { errorText, isBoardPeer } from '@backend'
import type { RunitLink, SessionPeer } from '@backend'
import { ActionRow, Button, Card, CardStack, DisclosureSection, EditableField, PageShell, PanelHeader, ScreenNote, ToggleChip, useErrorToast } from '@ui/components'
import { JsonLayoutRenderer } from '@ui/framework'
import type { LayoutNode } from '@ui/framework'
import workspaceSpec from '../ui-specs/workspace.json'
import { ErrorsCard } from '../console/ErrorView'
import { buildProviderRegistry } from './providerRegistry'
import type { ProviderRegistry } from './providerRegistry'
import type { BoardPart } from '../project/projectFile'
import type { DeviceInfo } from '../devices/devices'
import { chipLinks, chipState, sessionChipState } from './connections'
import type { Endpoint } from './connections'
import { DeadmanFields } from './DeadmanFields'
import { PROV_TYPE, providerPort, standardModulePorts, takesSession, uartProviderNames } from './routing'
import type { LiveProvider, MatrixLink, ModulePortSpec } from './routing'
import { useRouting } from './useRouting'
import type { RoutingState } from './useRouting'
import './Routing.css'

/*
 * The Connections screen: the board's data matrix, its providers and their sessions in one place.
 * Each provider is a card with toggle chips for routed modules and optional session settings folded away.
 * Action errors go to the top ErrorToast so cards never jump when clicked.
 */

const providerIcon = (type: number) =>
  type === PROV_TYPE.ble ? Bluetooth : type === PROV_TYPE.console ? Terminal : type === PROV_TYPE.mqtt ? Wifi : Cable

/** Who is on the other end of a session, as its hello says. */
const peerText = (session: SessionPeer | undefined, board: boolean, own: boolean): string => {
  if (!session) return 'No active session'
  if (!session.open) return 'Waiting for a board or an app'
  if (own) return 'This app'
  return `${board ? 'Another board' : 'Another app'} (${session.peerId === undefined ? 'no ID yet' : `ID ${session.peerId}`})`
}

/** A provider's session: status summary and folded session configuration. */
function SessionBlock({ provider, session, routing, modules, board, own }: {
  provider: LiveProvider
  session?: SessionPeer
  routing: RoutingState
  modules: readonly ModulePortSpec[]
  board: boolean
  own: boolean
}) {
  const { showError } = useErrorToast()
  const [deadman, setDeadman] = useState<number>(session?.deadmanMs ?? 3000)
  const [safety, setSafety] = useState<boolean>(session?.safety ?? true)
  const [picked, setPicked] = useState<readonly number[]>([routing.link.defs.keys.router!])
  const busy = !routing.connected || !!routing.busy
  const changed = session !== undefined && (deadman !== session.deadmanMs || safety !== session.safety)

  if (!takesSession(provider)) return null

  const start = async () => {
    await routing.attachSession(provider.id, deadman, safety, picked)
  }
  const ownDeadman = async (ms: number) => {
    try {
      await routing.link.setDeadman(ms)
      await routing.refresh()
    } catch (failure) {
      showError(errorText(failure))
    }
  }

  return (
    <div className="connections-session">
      <p className="connections-status">
        Session: {peerText(session, board, own)}{session?.safety ? ' · safe state on timeout' : ''}
      </p>
      <DisclosureSection label="Session settings">
        {!session ? (
          <>
            <div className="connections-label">Modules for an app</div>
            <div className="connections-chips">
              {modules.map((m) => (
                <ToggleChip key={m.moduleId} selected={picked.includes(m.moduleId)}
                  onClick={() => setPicked(picked.includes(m.moduleId) ? picked.filter((x) => x !== m.moduleId) : [...picked, m.moduleId])}>{m.name}</ToggleChip>
              ))}
            </div>
            <ScreenNote>Another board needs none: every session carries what boards share.</ScreenNote>
            <div className="connections-deadman">
              <DeadmanFields deadmanMs={deadman} safety={safety} onDeadman={setDeadman} onSafety={setSafety} />
            </div>
            <ActionRow>
              <Button variant="primary" disabled={busy} onClick={() => void start()}>
                <Link2 aria-hidden="true" />Start session
              </Button>
            </ActionRow>
          </>
        ) : (
          <>
            <div className="connections-deadman">
              <DeadmanFields
                deadmanMs={own ? session.deadmanMs : deadman}
                safety={own ? session.safety : safety}
                safetyEditable={!own}
                disabled={busy}
                onDeadman={(ms) => (own ? void ownDeadman(ms) : setDeadman(ms))}
                onSafety={setSafety}
              />
            </div>
            {own ? (
              <ScreenNote>The board enters safe state if this app link goes silent past the dead-man timeout.</ScreenNote>
            ) : (
              <ActionRow>
                <Button variant={changed ? 'primary' : 'default'} disabled={busy || !changed}
                  onClick={() => void routing.restartSession(provider.id, deadman, safety, session.modules)}>
                  Apply
                </Button>
                <Button variant="danger" disabled={busy} onClick={() => void routing.detachSession(provider.id)}>
                  End session
                </Button>
              </ActionRow>
            )}
          </>
        )}
      </DisclosureSection>
    </div>
  )
}

function ProviderCard({ registry, provider, session, others, links, modules, routing, own, onName }: {
  registry: ProviderRegistry
  provider: LiveProvider
  session?: SessionPeer
  others: readonly LiveProvider[]
  links: readonly MatrixLink[]
  modules: readonly ModulePortSpec[]
  routing: RoutingState
  own: boolean
  onName: (id: number, name: string) => void
}) {
  const { showError } = useErrorToast()
  const Icon = providerIcon(provider.type)
  const busy = !routing.connected || !!routing.busy
  const endpoint: Endpoint = session ? { kind: 'session', provider: provider.id } : { kind: 'provider', provider: provider.id }
  const board = session !== undefined && isBoardPeer(session, routing.link.defs.src)

  /** Takes the links of a chip away when it is on, else makes the ones it lacks. */
  const toggle = async (expected: readonly MatrixLink[], on: boolean) => {
    for (const l of expected) {
      const there = links.some((x) => x.from === l.from && x.to === l.to)
      if (on && there && !(await routing.disconnectPorts(l.from, l.to))) return
      if (!on && !there && !(await routing.connectPorts(l.from, l.to))) return
    }
  }
  const toggleModule = async (spec: ModulePortSpec) => {
    const expected = chipLinks(spec, endpoint)
    const on = (session ? sessionChipState(links, spec, session) : chipState(links, expected)) === 'on'
    if (session && !session.modules.includes(spec.moduleId)) {
      if (own) return showError("This app's session modules are fixed by the board.")
      if (!(await routing.restartSession(provider.id, session.deadmanMs, session.safety, [...session.modules, spec.moduleId]))) return
    }
    await toggle(expected, on)
  }

  return (
    <Card
      title={<EditableField className="connections-name" value={provider.name ?? ''} maxLength={32} placeholder={registry.name(provider.id)} aria-label={`Name of ${registry.name(provider.id)}`} onChange={(name) => onName(provider.id, name)} />}
      icon={<Icon aria-hidden="true" />}
      {...(provider.up || !routing.known ? {} : { subhead: 'Down' })}
      actions={!provider.system
        ? <Button size="sm" variant="danger" disabled={busy} title={`Remove ${registry.name(provider.id)}`} onClick={() => void routing.removeProvider(provider.id)}><Trash2 aria-hidden="true" />Remove</Button>
        : undefined}
    >
      {routing.known && (
        <>
          <div className="connections-label">{session ? 'Routes (session)' : 'Routes'}</div>
          {board ? (
            <ScreenNote>Commands, errors, events, values and remote devices go between the two boards by themselves.</ScreenNote>
          ) : (
            <div className="connections-chips">
              {modules.map((m) => {
                const state = session ? sessionChipState(links, m, session) : chipState(links, chipLinks(m, endpoint))
                return (
                  <ToggleChip key={m.moduleId} selected={state === 'on'} {...(state === 'partial' ? { className: 'is-partial' } : {})} disabled={busy} title={m.description} onClick={() => void toggleModule(m)}>{m.name}</ToggleChip>
                )
              })}
            </div>
          )}

          {!session && others.length > 0 && (
            <>
              <div className="connections-label">Forwards to</div>
              <div className="connections-chips">
                {others.map((o) => {
                  const expected = [{ from: providerPort(provider.id), to: providerPort(o.id) }]
                  const on = chipState(links, expected) === 'on'
                  return <ToggleChip key={o.id} selected={on} disabled={busy} onClick={() => void toggle(expected, on)}>{registry.name(o.id)}</ToggleChip>
                })}
              </div>
            </>
          )}

          <SessionBlock key={`${provider.id}:${session ? 'on' : 'off'}`} provider={provider} {...(session ? { session } : {})} routing={routing} modules={modules} board={board} own={own} />
        </>
      )}
    </Card>
  )
}

/** One board's providers: a card per provider. */
function BoardProviders({ routing, registry, onName }: { routing: RoutingState; registry: ProviderRegistry; onName: (id: number, name: string) => void }) {
  const modules = useMemo(() => standardModulePorts(routing.link.defs), [routing.link.defs])
  const { providers, sessions, links } = routing.snapshot
  const ownId = routing.link.session?.clientId
  return (
    <CardStack>
      <ErrorsCard about={`router_key:${routing.link.defs.keys.provider}`} />
      {!routing.known && <ScreenNote>{!routing.connected ? 'Connect the board to see and change what each one carries.' : routing.busy ? 'Reading from the board…' : 'Not read from the board: press Read.'}</ScreenNote>}
      {providers.map((p) => {
        const session = sessions.find((s) => s.provider === p.id)
        return (
          <ProviderCard key={p.id} registry={registry} provider={p} {...(session ? { session } : {})} others={providers.filter((o) => o.id !== p.id)} links={links} modules={modules} routing={routing}
            own={session?.open === true && session.peerId === ownId} onName={onName} />
        )
      })}
    </CardStack>
  )
}

/** Another board linked to this one, as the Connections window shows it: its name, its link, its part of the project and its devices. */
export interface WiredConnections {
  readonly id: number
  readonly name: string
  readonly link: RunitLink
  readonly connected: boolean
  readonly project: BoardPart
  readonly devices: readonly DeviceInfo[]
  readonly onName: (id: number, name: string) => void
}

/** That board's providers over its own link: read when it connects and at each Read (`refresh`). */
function WiredProviders({ board, refresh }: { board: WiredConnections; refresh: number }) {
  const { showError } = useErrorToast()
  const names = useMemo(() => ({ ...uartProviderNames(board.devices), ...board.project.providerNames }), [board.devices, board.project.providerNames])
  const routing = useRouting(board.link, board.connected, names, showError)
  const registry = useMemo(() => buildProviderRegistry({ live: routing.snapshot.providers, project: board.project, devices: board.devices }), [routing.snapshot.providers, board.project, board.devices])
  const { refresh: read } = routing
  useEffect(() => { if (refresh > 0) void read() }, [refresh, read])
  if (!routing.connected) return null
  return (
    <>
      <PanelHeader className="ui-page-section-head" title={board.name} />
      <BoardProviders routing={routing} registry={registry} onName={board.onName} />
    </>
  )
}

export function ConnectionsScreen({ routing, registry, onName, wired = [], settings, refresh = 0 }: {
  registry: ProviderRegistry
  routing: RoutingState
  onName: (id: number, name: string) => void
  /** The other boards linked to this one (each shown while it is connected). */
  wired?: readonly WiredConnections[]
  /** This board's Bluetooth settings, under its providers (the Project view's Connections tab). */
  settings?: ReactNode
  /** Counts the top bar's Read: the other boards' providers are read again at each. */
  refresh?: number
}) {
  return (
    <PageShell className="connections">
      <JsonLayoutRenderer
        nodes={workspaceSpec.screens.connections as unknown as readonly LayoutNode[]}
        slots={{
          'board-providers': () => <BoardProviders routing={routing} registry={registry} onName={onName} />,
          settings: () => settings ?? null,
          'wired-providers': () => <>{wired.map((board) => <WiredProviders key={board.id} board={board} refresh={refresh} />)}</>,
        }}
      />
    </PageShell>
  )
}
