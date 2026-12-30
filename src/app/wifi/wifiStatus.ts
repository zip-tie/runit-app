import { bundledEnumValue } from '@backend'
import type { BadgeTone } from '@ui/components'

const CONNECTING = bundledEnumValue('sys_wifi_state_e', 'SYS_WIFI_STATE_CONNECTING')
const CONNECTED = bundledEnumValue('sys_wifi_state_e', 'SYS_WIFI_STATE_CONNECTED')

/** What WIFI STATUS says of the board's station. */
export interface WifiStatus {
  /** `sys_wifi_state_e`. */
  readonly state: number
  readonly stateLabel: string
  readonly lastError: number
  readonly ip: string
  readonly ssid: string
}

/** The tone of the station's badge: red while it goes on trying after a failure. */
export const wifiTone = (st: Pick<WifiStatus, 'state' | 'lastError'> | undefined): BadgeTone => {
  if (st?.state === CONNECTED) return 'success'
  if (st?.state === CONNECTING) return st.lastError !== 0 ? 'danger' : 'warning'
  return 'neutral'
}
