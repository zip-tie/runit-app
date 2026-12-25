import { useMemo, useState } from 'react'
import { Link2 } from 'lucide-react'
import { errorText, isBoardPeer } from '@backend'
import type { SessionPeer } from '@backend'
import { ActionRow, Button, DisclosureSection, ScreenNote, ToggleChip, useErrorToast } from '@ui/components'
import type { ProviderRegistry } from './providerRegistry'
import { chipLinks, chipState, sessionChipState } from './connections'
import type { Endpoint } from './connections'
import { DeadmanFields } from './DeadmanFields'
import { providerPort, standardModulePorts, takesSession } from './routing'
import type { LiveProvider, MatrixLink, ModulePortSpec } from './routing'
import type { RoutingState } from './useRouting'
import './Routing.css'

/*
 * What one provider of the board carries and who is on it: its module chips, the providers it forwards to and its session. Nothing
 * is drawn for a provider the board does not have (not read yet, or not applied).
 * Action errors go to the top ErrorToast so cards never jump when clicked.
 */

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
            <div className="connections-label">What an app on it gets</div>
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

/** `sessionOnly`: its session alone, for a channel whose routes are the project's (settings/ChannelRouting.tsx). */
export function ProviderRoutes({ id, routing, registry, sessionOnly = false }: { id: number; routing: RoutingState; registry: ProviderRegistry; sessionOnly?: boolean }) {
  const { showError } = useErrorToast()
  const modules = useMemo(() => standardModulePorts(routing.link.defs), [routing.link.defs])
  const { providers, sessions, links } = routing.snapshot
  const provider = providers.find((p) => p.id === id)
  if (!routing.known || !provider) return null

  const session = sessions.find((s) => s.provider === id)
  const others = providers.filter((o) => o.id !== id)
  const own = session?.open === true && session.peerId === routing.link.session?.clientId
  const busy = !routing.connected || !!routing.busy
  const endpoint: Endpoint = session ? { kind: 'session', provider: id } : { kind: 'provider', provider: id }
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
      if (!(await routing.restartSession(id, session.deadmanMs, session.safety, [...session.modules, spec.moduleId]))) return
    }
    await toggle(expected, on)
  }

  const carries = (
    <>
      <div className="connections-label">Carries</div>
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
    </>
  )

  return (
    <>
      {(session || !sessionOnly) && carries}

      {!session && !sessionOnly && others.length > 0 && (
        <>
          <div className="connections-label">Forwards to</div>
          <div className="connections-chips">
            {others.map((o) => {
              const expected = [{ from: providerPort(id), to: providerPort(o.id) }]
              const on = chipState(links, expected) === 'on'
              return <ToggleChip key={o.id} selected={on} disabled={busy} onClick={() => void toggle(expected, on)}>{registry.name(o.id)}</ToggleChip>
            })}
          </div>
        </>
      )}

      <SessionBlock key={`${id}:${session ? 'on' : 'off'}`} provider={provider} {...(session ? { session } : {})} routing={routing} modules={modules} board={board} own={own} />
    </>
  )
}
