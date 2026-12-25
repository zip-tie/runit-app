import { isBoardPeer } from '@backend'
import type { SessionPeer } from '@backend'
import { modulePort, ownProvider, parsePort, PROV_TYPE, providerPort, providerTypeLabel, sessionPort } from './routing'
import type { BoardConnection, ChannelRole, LiveProvider, MatrixLink, ModulePortSpec } from './routing'

/*
 * The model of the board's connections (pure). A connection every board has is one card (`CONNECTION_TEXT`), its channels under
 * Advanced (`CHANNEL_TEXT`); a provider the user or a link made is a card of its own.
 *
 * What a provider carries is a set of chips, one per module. A chip is
 * the links the module and the provider's data path need: the module's out to it, and its in from it, where the module has them
 * (`standardModulePorts`). On a provider with a session the data path is the session's sub-port of that module.
 */

/** What the app calls the connections every board has, and what each is for. */
export const CONNECTION_TEXT: Readonly<Record<BoardConnection, { readonly title: string; readonly text: string }>> = {
  cable: { title: 'USB cable', text: 'The cable to a computer. Works with no setup.' },
  bluetooth: { title: 'Bluetooth', text: 'How this app, or another board, reaches the board without a cable. Works with no setup.' },
  mqtt: { title: 'MQTT', text: 'How this app, or another board, reaches the board over the network, once its Wi-Fi and the broker are on.' },
}

/** The channels of a connection: what each carries. */
export const CHANNEL_TEXT: Readonly<Record<ChannelRole, { readonly title: string; readonly text: string }>> = {
  session: { title: 'Session', text: 'Everything the app and the board tell each other: commands, answers, values and errors.' },
  logs: { title: 'Logs', text: "The board's log lines alone, for a program that only listens." },
  telemetry: { title: 'Telemetry', text: 'Watched values alone, for a program that only listens.' },
  bridge: { title: 'Bridge', text: 'The way through this board to another one linked with it.' },
}

/** What a provider with no name of its own is called; the board's own are always called so. */
export const providerTitle = (id: number, type: number): string => {
  const own = ownProvider(id)
  if (own) return own.connection === 'cable' ? CONNECTION_TEXT.cable.title : `${CONNECTION_TEXT[own.connection].title}: ${CHANNEL_TEXT[own.role].title}`
  return type === PROV_TYPE.ble ? 'Bluetooth channel' : type === PROV_TYPE.mqtt ? 'MQTT channel' : providerTypeLabel(type)
}

/** What a provider that is not the board's own is for. */
export const providerPurpose = (type: number): string =>
  type === PROV_TYPE.uart ? 'A wired link, for example to another board.'
    : type === PROV_TYPE.bleCentral ? 'The Bluetooth link this board makes to another board.'
      : 'On the board, but not in this project.'

export interface ConnectionUse {
  readonly tone: 'success' | 'info' | 'neutral'
  readonly text: string
}

/** Who uses a connection now: this app first, then another board, then another app; else a client with no session. */
export const connectionUse = (providers: readonly LiveProvider[], sessions: readonly SessionPeer[], ownId: number | undefined, src: Parameters<typeof isBoardPeer>[1]): ConnectionUse => {
  const open = sessions.filter((s) => s.open && providers.some((p) => p.id === s.provider))
  if (open.some((s) => ownId !== undefined && s.peerId === ownId)) return { tone: 'success', text: 'This app is connected' }
  if (open.some((s) => isBoardPeer(s, src))) return { tone: 'info', text: 'Another board is connected' }
  if (open.length > 0) return { tone: 'info', text: 'Another app is connected' }
  return { tone: 'neutral', text: 'Not in use' }
}

/** Which side of a link: the endpoint a chip links its module to. */
export type Endpoint = { readonly kind: 'provider'; readonly provider: number } | { readonly kind: 'session'; readonly provider: number }

const endpointPort = (module: number, endpoint: Endpoint): number =>
  endpoint.kind === 'session' ? sessionPort(endpoint.provider, module) : providerPort(endpoint.provider)

/** The links a module chip stands for: the module's out to the endpoint and the endpoint's out to the module's in. */
export const chipLinks = (spec: ModulePortSpec, endpoint: Endpoint): MatrixLink[] => {
  const port = endpointPort(spec.moduleId, endpoint)
  return [
    ...(spec.canOut ? [{ from: modulePort(spec.moduleId), to: port }] : []),
    ...(spec.canIn ? [{ from: port, to: modulePort(spec.moduleId) }] : []),
  ]
}

export type ChipState = 'on' | 'partial' | 'off'

const hasLink = (links: readonly MatrixLink[], l: MatrixLink): boolean => links.some((x) => x.from === l.from && x.to === l.to)

/** A chip is on when every link it stands for is there, partial when some are. */
export const chipState = (links: readonly MatrixLink[], expected: readonly MatrixLink[]): ChipState => {
  const have = expected.filter((l) => hasLink(links, l)).length
  return have === 0 ? 'off' : have === expected.length ? 'on' : 'partial'
}

/**
 * A module's chip on a session for an app: off when the session does not list the module for it (PEERS), whatever is linked.
 * Every session also has the links of the modules another board has.
 */
export const sessionChipState = (links: readonly MatrixLink[], spec: ModulePortSpec, session: { readonly provider: number; readonly modules: readonly number[] }): ChipState =>
  session.modules.includes(spec.moduleId) ? chipState(links, chipLinks(spec, { kind: 'session', provider: session.provider })) : 'off'

/** The links that end or start at a sub-port of the provider's session: what a restart of the session must make again. */
export const subPortLinks = (links: readonly MatrixLink[], provider: number): MatrixLink[] =>
  links.filter((l) => [l.from, l.to].some((port) => {
    const p = parsePort(port)
    return p.kind === 'session' && p.providerId === provider && p.moduleId !== 0
  }))

/** The dead-man's choices, in ms (0: off); the session's own value is added when it is none of them. */
const DEADMAN_CHOICES = [0, 1000, 3000, 10000, 30000, 60000] as const

export const deadmanLabel = (ms: number): string => (ms === 0 ? 'Off' : ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`)

export const deadmanChoices = (current: number): number[] => (DEADMAN_CHOICES.includes(current as never) ? [...DEADMAN_CHOICES] : [...DEADMAN_CHOICES, current].sort((a, b) => a - b))
