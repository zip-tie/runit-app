import { bundledEnumValue } from '@backend'
import type { BadgeTone } from '@ui/components'

/** The client states on the way to the broker: a session not made yet, or made and not online yet. */
const ON_THE_WAY = [bundledEnumValue('sys_mqtt_client_state_e', 'SYS_MQTT_STATE_CONNECTING'), bundledEnumValue('sys_mqtt_client_state_e', 'SYS_MQTT_STATE_CONNECTED')]

/** What MQTT STATUS says of the board's client: whether it is wanted (`enabled`), online, and its client state. */
export interface MqttBoardState {
  readonly enabled: boolean
  readonly online: boolean
  /** `sys_mqtt_client_state_e`. */
  readonly clientState: number
  readonly clientStateLabel: string
}

/** The badge of the board's MQTT client: off until enabled, then its way to the broker. */
export const mqttBadge = (st: MqttBoardState | undefined): { tone: BadgeTone; text: string } => {
  if (!st) return { tone: 'neutral', text: 'unknown' }
  if (!st.enabled) return { tone: 'neutral', text: 'off' }
  if (st.online) return { tone: 'success', text: 'board online' }
  return { tone: 'warning', text: ON_THE_WAY.includes(st.clientState) ? st.clientStateLabel : 'waiting for Wi-Fi or the broker' }
}

/** The board's MQTT commands to send: the broker always, CONNECT only when the client is to be on. */
export const mqttBoardOps = (enabled: boolean): readonly ('CONFIG' | 'CONNECT')[] => (enabled ? ['CONFIG', 'CONNECT'] : ['CONFIG'])
