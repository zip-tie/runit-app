import { bundledEnumValue, createProviderCall, MQTT_TOPIC_WIRE_SIZE, requestFrame } from '@backend'
import type { LinkDefinitions, ServiceCall, ServiceCatalog } from '@backend'
import type { BlockInstance, Catalog } from '@engine'
import type { MqttChannel } from '../project/projectFile'
import { removeProviders } from './customProviders'
import { FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER } from './gatt'

/*
 * What the project adds to the board's MQTT: custom pub/sub channels, each a provider of type `mqtt`
 * (`provider_mqtt.json`, `SYS_DATA_PROVIDER_TYPE_MQTT`), created via `PROVIDER CREATE` -> `sys_mqtt_link_open`.
 *
 *   record   stored under `SYS_ACTIONS_ID_MQTT_CHANNELS` in the project's boot list (run before VM starts)
 *   apply    removes existing custom MQTT providers on the board that are being replaced/dropped, then creates all channels;
 *            Run does it too when a block of the program uses one (`mqttChannelsKey`)
 */

const textEncoder = new TextEncoder()

/** `SYS_ACTIONS_ID_MQTT_CHANNELS`: the settings record storing the project's custom MQTT channels. */
export const mqttChannelsRecordId = (): number => bundledEnumValue('settings_record', 'SYS_ACTIONS_ID_MQTT_CHANNELS')

/** `PROVIDER_MQTT_FRAMED` flag bit from `enums.json`. */
const providerMqttFramed = (): number => bundledEnumValue('provider_mqtt_flag_e', 'PROVIDER_MQTT_FRAMED')

/** Live custom MQTT channel read back from the board (`PROVIDER LIST` + own-ops `pub_topic` / `sub_topic`). */
export interface LiveMqttChannel {
  readonly provider: number
  readonly pubTopic: string
  readonly subTopic: string
  readonly framed: boolean
}

const pubTopicValid = (topic: string): boolean => {
  if (topic.length === 0) return true
  if (topic.includes('#')) return false
  const plus = topic.indexOf('+')
  if (plus < 0) return true
  // Only trailing "/+" (or bare "+") is allowed on a publish topic (sys_mqtt_topic_pub_ok).
  return topic === '+' || (plus === topic.length - 1 && topic[plus - 1] === '/')
}

const subTopicValid = (filter: string): boolean => {
  if (filter.length === 0) return true
  const levels = filter.split('/')
  for (let i = 0; i < levels.length; i++) {
    const seg = levels[i]!
    if (seg.includes('#') && (seg !== '#' || i !== levels.length - 1)) return false
    if (seg.includes('+') && seg !== '+') return false
  }
  return true
}

/** Validates custom MQTT channels before Apply or Write. */
export const mqttChannelProblems = (channels: readonly MqttChannel[], nameOf?: (id: number) => string): string[] => {
  const hex = (n: number) => `0x${n.toString(16)}`
  return channels.flatMap((ch, i) => {
    const label = `MQTT channel "${nameOf?.(ch.provider)?.trim() || ch.pubTopic || ch.subTopic || hex(ch.provider)}"`
    if (!Number.isInteger(ch.provider) || ch.provider < FIRST_WAY_PROVIDER || ch.provider > MAX_WAY_PROVIDER) {
      return [`${label}: provider ${ch.provider} must be between ${FIRST_WAY_PROVIDER} and ${MAX_WAY_PROVIDER}.`]
    }
    if (channels.findIndex((o) => o.provider === ch.provider) !== i) {
      return [`${label}: duplicate provider ID ${ch.provider}.`]
    }
    const pub = ch.pubTopic.trim()
    const sub = ch.subTopic.trim()
    if (!pub && !sub) {
      return [`${label}: set at least a publish topic or a subscribe topic.`]
    }
    if (textEncoder.encode(pub).length >= MQTT_TOPIC_WIRE_SIZE) {
      return [`${label}: publish topic must be shorter than ${MQTT_TOPIC_WIRE_SIZE} bytes.`]
    }
    if (textEncoder.encode(sub).length >= MQTT_TOPIC_WIRE_SIZE) {
      return [`${label}: subscribe topic must be shorter than ${MQTT_TOPIC_WIRE_SIZE} bytes.`]
    }
    if (!pubTopicValid(pub)) {
      return [`${label}: publish topic "${pub}" contains an invalid wildcard (only trailing "/+" is allowed).`]
    }
    if (!subTopicValid(sub)) {
      return [`${label}: subscribe topic "${sub}" is not a valid MQTT filter.`]
    }
    return []
  })
}

/** `PROVIDER CREATE` call for one custom MQTT channel. */
export const mqttChannelCall = (defs: LinkDefinitions, catalog: ServiceCatalog, ch: MqttChannel): ServiceCall =>
  createProviderCall(catalog, ch.provider, 'mqtt', {
    pub_topic: ch.pubTopic.trim(),
    sub_topic: ch.subTopic.trim(),
    flags: ch.framed ? providerMqttFramed() : 0,
    rx_flags: defs.ble.sendNoWait,
  })

/** A new channel on `provider`, its topics numbered with the first number no topic of `channels` has. */
export const newMqttChannel = (channels: readonly MqttChannel[], provider: number): MqttChannel => {
  const topics = new Set(channels.flatMap((c) => [c.pubTopic.trim(), c.subTopic.trim()]))
  const of = (n: number) => ({ pubTopic: `runit/custom/ch${n}/tx`, subTopic: `runit/custom/ch${n}/rx` })
  let n = 1
  while (topics.has(of(n).pubTopic) || topics.has(of(n).subTopic)) n++
  return { provider, ...of(n), framed: false }
}

/** Stored frames for `SYS_ACTIONS_ID_MQTT_CHANNELS`: one `PROVIDER CREATE` per channel. */
export const mqttChannelRecord = (defs: LinkDefinitions, catalog: ServiceCatalog, channels: readonly MqttChannel[]): Uint8Array[] =>
  channels.map((ch) => requestFrame(mqttChannelCall(defs, catalog, ch).request))

/** Commands that bring the board to `channels`: remove existing custom MQTT providers, then create each configured channel. */
export const mqttChannelApply = (defs: LinkDefinitions, catalog: ServiceCatalog, have: readonly number[], channels: readonly MqttChannel[]): ServiceCall[] => [
  ...removeProviders(catalog, have),
  ...channels.map((ch) => mqttChannelCall(defs, catalog, ch)),
]

const normChannels = (channels: readonly MqttChannel[]): string =>
  JSON.stringify(
    [...channels]
      .sort((a, b) => a.provider - b.provider)
      .map((c) => [c.provider, c.pubTopic.trim(), c.subTopic.trim(), c.framed]),
  )

/** Whether the board's live custom MQTT channels match the project's configured ones. */
export const sameMqttChannels = (project: readonly MqttChannel[], live: readonly LiveMqttChannel[]): boolean =>
  normChannels(project) === normChannels(live)

/** The channels, with `topic` as what channel `provider` publishes on (`pub`) or hears (`sub`). */
export const withMqttTopic = (channels: readonly MqttChannel[], provider: number, direction: 'pub' | 'sub', topic: string): MqttChannel[] =>
  channels.map((c) => (c.provider === provider ? { ...c, [direction === 'pub' ? 'pubTopic' : 'subTopic']: topic.trim() } : c))

/** The blocks that name an MQTT channel; `provider`: that one. */
export const mqttBlocks = (catalog: Catalog, blocks: readonly BlockInstance[], provider?: number): BlockInstance[] =>
  blocks.filter((b) => catalog.get(b.type)?.fields.some((f) => {
    const named = f.type === 'mqtt_channel' ? b.values?.[f.id] : undefined
    return typeof named === 'number' && (provider === undefined || named === provider)
  }))

/** The project's channels as a program that uses one needs them on the board; '' when it uses none. */
export const mqttChannelsKey = (catalog: Catalog, blocks: readonly BlockInstance[], channels: readonly MqttChannel[]): string =>
  (channels.length > 0 && mqttBlocks(catalog, blocks).length > 0 ? JSON.stringify(channels) : '')

/** Display label of a channel: its project name, else its topic(s). */
export const mqttChannelLabel = (ch: MqttChannel, names?: Readonly<Record<string, string>>): string =>
  names?.[String(ch.provider)]?.trim() || ch.pubTopic.trim() || ch.subTopic.trim() || `MQTT channel`

/** Validates a single publish or subscribe topic string; returns an error message or undefined when valid. */
export const mqttTopicError = (topic: string, direction: 'pub' | 'sub'): string | undefined => {
  const t = topic.trim()
  if (!t) return direction === 'pub' ? 'Enter a publish topic.' : 'Enter a subscribe topic.'
  if (textEncoder.encode(t).length >= MQTT_TOPIC_WIRE_SIZE) {
    return `Topic must be shorter than ${MQTT_TOPIC_WIRE_SIZE} bytes.`
  }
  if (direction === 'pub' && !pubTopicValid(t)) {
    return 'Invalid publish wildcard (only trailing "/+" is allowed).'
  }
  if (direction === 'sub' && !subTopicValid(t)) {
    return 'Invalid MQTT subscribe filter ("+" must be a whole level, "#" only at the end).'
  }
  return undefined
}

export interface MqttChannelLookup {
  /** Existing channel already serving this exact topic in the requested direction. */
  readonly exact?: MqttChannel
  /** Existing channel using this exact topic in the opposite direction, with the requested direction still empty. */
  readonly opposite?: MqttChannel
  /** Other existing channels whose name or topics match the query substring. */
  readonly matches: readonly MqttChannel[]
}

/** Searches existing project MQTT channels by topic or name for inline selection/deduplication inside VM blocks. */
export const findMqttChannelsByTopic = (
  channels: readonly MqttChannel[],
  query: string,
  direction: 'pub' | 'sub',
  names?: Readonly<Record<string, string>>,
): MqttChannelLookup => {
  const q = query.trim()
  if (!q) return { matches: [] }
  const qLower = q.toLowerCase()
  const exact = channels.find((c) => (direction === 'pub' ? c.pubTopic.trim() : c.subTopic.trim()) === q)
  const opposite = exact
    ? undefined
    : channels.find((c) =>
        direction === 'pub'
          ? c.subTopic.trim() === q && c.pubTopic.trim() === ''
          : c.pubTopic.trim() === q && c.subTopic.trim() === '',
      )
  const matches = channels.filter((c) => {
    if (c === exact || c === opposite) return false
    const label = mqttChannelLabel(c, names).toLowerCase()
    return label.includes(qLower) || c.pubTopic.toLowerCase().includes(qLower) || c.subTopic.toLowerCase().includes(qLower)
  })
  return { exact, opposite, matches }
}
