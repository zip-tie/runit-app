import { useMemo } from 'react'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { bundledLinkDefinitions, MQTT_TOPIC_WIRE_SIZE } from '@backend'
import { ActionRow, Button, Card, CardStack, DisclosureSection, FormGrid, FormRow, PanelHeader, ScreenNote, Switch, TextField } from '@ui/components'
import type { MqttChannel } from '../project/projectFile'
import type { ProviderRegistry } from '../routing/providerRegistry'
import { ProviderRoutes } from '../routing/ProviderRoutes'
import { standardModulePorts } from '../routing/routing'
import type { RoutingState } from '../routing/useRouting'
import { ChannelCarries, ChannelForwards } from './ChannelRouting'
import { FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER } from './gatt'
import { mqttChannelLabel, newMqttChannel } from './mqttChannels'
import { READ_REPLACES, SourceBar } from './SettingsScreen'
import type { BoardSettingsState } from './useBoardSettings'
import { NEEDS_BOARD } from '../connection/needsBoard'

/*
 * The project's own MQTT channels, on Project -> Wi-Fi & MQTT: each channel creates a `SYS_DATA_PROVIDER_TYPE_MQTT` provider
 * (backed by `sys_mqtt_link_open` / `sys_mqtt_link_close`) with a publish topic and/or subscribe topic filter.
 * The `MQTT send` / `MQTT receive` VM blocks pick them; what else one carries is under its Advanced.
 */

const TOPIC_MAX_CHARS = MQTT_TOPIC_WIRE_SIZE - 1

export function MqttChannelsSection({ state, registry, routing }: {
  state: BoardSettingsState
  registry: ProviderRegistry
  /** The board's providers, read again after Apply. */
  routing: RoutingState
}) {
  const channels = state.mqttChannels()
  const live = state.live.mqttChannels ?? []
  const busy = state.busy !== undefined
  const modules = useMemo(() => standardModulePorts(bundledLinkDefinitions()), [])
  const set = (next: readonly MqttChannel[]) => state.changeMqttChannels(next)
  const update = (i: number, change: (ch: MqttChannel) => MqttChannel) =>
    set(channels.map((c, j) => (j === i ? change(c) : c)))

  const addChannel = () => set([...channels, newMqttChannel(channels, registry.freeFrom(FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER) ?? FIRST_WAY_PROVIDER)])

  return (
    <>
      <PanelHeader className="ui-page-section-head" title="Your own MQTT channels">
        <Button size="sm" disabled={!state.connected || busy} title={state.connected ? READ_REPLACES : NEEDS_BOARD} onClick={() => state.readMqttChannels()}>
          <RefreshCw aria-hidden="true" />Read
        </Button>
      </PanelHeader>
      <CardStack>
        <Card
          title="Channels for your topics"
          subhead="For sending and receiving messages on topics you choose, with the MQTT send and MQTT receive blocks. The runIT app needs none."
          help="Apply makes the channels on the board at once, and so does Run when the program uses one; the toolbar's Write keeps them across restarts."
          actions={<SourceBar source={state.mqttChannelsSource()} differs={state.mqttChannelsDiffers()} connected={state.connected} busy={busy}
            onApply={() => state.applyMqttChannels(routing.refresh)} onDrop={() => state.dropMqttChannels()} />}
        >
          <ActionRow inline>
            <Button size="sm" onClick={addChannel}>
              <Plus aria-hidden="true" />Add channel
            </Button>
          </ActionRow>
        </Card>

        {channels.length === 0 && live.length > 0 && (
          <Card title="On board" help="Custom MQTT channels currently active on the board.">
            <ul className="settings-list">
              {live.map((c) => (
                <li key={c.provider}>
                  {registry.name(c.provider)}
                  {c.pubTopic ? <> · TX <code>{c.pubTopic}</code></> : null}
                  {c.subTopic ? <> · RX <code>{c.subTopic}</code></> : null}
                </li>
              ))}
            </ul>
          </Card>
        )}

        {channels.map((ch, i) => (
          <Card
            key={`${i}:${ch.provider}`}
            title={mqttChannelLabel(ch, { [String(ch.provider)]: state.providerName(ch.provider) })}
            actions={<Button size="sm" variant="danger" title="Remove this MQTT channel" onClick={() => set(channels.filter((_, j) => j !== i))}><Trash2 aria-hidden="true" />Remove</Button>}
          >
            <FormGrid>
              <FormRow label="Channel name" note="How the MQTT send and MQTT receive blocks show it.">
                <TextField
                  aria-label="Channel name"
                  maxLength={32}
                  value={state.providerName(ch.provider)}
                  placeholder={registry.name(ch.provider)}
                  onChange={(event) => state.setProviderName(ch.provider, event.target.value)}
                />
              </FormRow>
              <FormRow label="Publish topic" note="MQTT topic this channel publishes to (leave empty for receive-only). Trailing /+ is allowed.">
                <TextField
                  aria-label="Publish topic"
                  maxLength={TOPIC_MAX_CHARS}
                  value={ch.pubTopic}
                  placeholder="e.g. sensors/temp"
                  onChange={(event) => update(i, (o) => ({ ...o, pubTopic: event.target.value }))}
                />
              </FormRow>
              <FormRow label="Subscribe topic" note="MQTT topic filter this channel subscribes to (leave empty for send-only). Supports + and # wildcards.">
                <TextField
                  aria-label="Subscribe topic"
                  maxLength={TOPIC_MAX_CHARS}
                  value={ch.subTopic}
                  placeholder="e.g. commands/+"
                  onChange={(event) => update(i, (o) => ({ ...o, subTopic: event.target.value }))}
                />
              </FormRow>
            </FormGrid>
            <DisclosureSection label="Advanced">
              <FormGrid>
                <FormRow label="Framing" note="Off: plain text or bytes, as the blocks need it. On: whole runIT frames, needed for a session.">
                  <Switch label={ch.framed ? 'On' : 'Off'} checked={ch.framed} onChange={(framed) => update(i, (o) => ({ ...o, framed }))} />
                </FormRow>
              </FormGrid>
              <ChannelCarries routes={ch} modules={modules} onChange={(routes) => update(i, (o) => ({ ...o, ...routes }))} />
              <ScreenNote>The MQTT send and MQTT receive blocks need none of these.</ScreenNote>
              <ChannelForwards provider={ch.provider} routes={ch} targets={state.forwardTargets()} registry={registry} onChange={(routes) => update(i, (o) => ({ ...o, ...routes }))} />
              <ProviderRoutes id={ch.provider} routing={routing} registry={registry} sessionOnly />
            </DisclosureSection>
          </Card>
        ))}
      </CardStack>
    </>
  )
}
