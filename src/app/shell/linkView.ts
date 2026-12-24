import { Bluetooth, BluetoothConnected, BluetoothOff, FlaskConical, Wifi, WifiOff } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { LinkState } from '@backend'
import type { useLink } from '../connection/useLink'

interface LinkView {
  /** Its colour (styles/status.css). */
  readonly tone: string
  readonly Icon: LucideIcon
  readonly title: string
}

const LINK_VIEW: Record<LinkState, LinkView> = {
  connected: { tone: 'status-ok', Icon: BluetoothConnected, title: 'Bluetooth: connected' },
  reconnecting: { tone: 'status-lost', Icon: BluetoothOff, title: 'Bluetooth: connection lost, reconnecting…' },
  connecting: { tone: 'status-warn', Icon: Bluetooth, title: 'Bluetooth: connecting…' },
  idle: { tone: 'status-warn', Icon: Bluetooth, title: 'Bluetooth: not connected' },
  closed: { tone: 'status-warn', Icon: BluetoothOff, title: 'Bluetooth: closed' },
}

const SIM_LINK_VIEW: Record<LinkState, LinkView> = {
  connected: { tone: 'status-ok', Icon: FlaskConical, title: 'Simulated board: connected' },
  reconnecting: { tone: 'status-lost', Icon: FlaskConical, title: 'Simulated board: connection lost, reconnecting…' },
  connecting: { tone: 'status-warn', Icon: FlaskConical, title: 'Simulated board: starting…' },
  idle: { tone: 'status-warn', Icon: FlaskConical, title: 'Simulated board: off' },
  closed: { tone: 'status-warn', Icon: FlaskConical, title: 'Simulated board: closed' },
}

const MQTT_LINK_VIEW: Record<LinkState, LinkView> = {
  connected: { tone: 'status-ok', Icon: Wifi, title: 'MQTT: session connected' },
  reconnecting: { tone: 'status-lost', Icon: WifiOff, title: 'MQTT: connection lost, reconnecting…' },
  connecting: { tone: 'status-warn', Icon: Wifi, title: 'MQTT: connecting…' },
  idle: { tone: 'status-warn', Icon: WifiOff, title: 'MQTT: not connected' },
  closed: { tone: 'status-warn', Icon: WifiOff, title: 'MQTT: closed' },
}

/** How the connection button looks: by the way to the board (Bluetooth, MQTT, the simulated board) and the state of the link. */
export const linkView = (main: Pick<ReturnType<typeof useLink>, 'transport' | 'state' | 'available' | 'bluetoothOff'>): LinkView => {
  return main.transport === 'mqtt'
    ? MQTT_LINK_VIEW[main.state]
    : main.transport === 'sim' ? SIM_LINK_VIEW[main.state]
    : !main.available ? { tone: 'status-warn', Icon: BluetoothOff, title: 'This browser has no Web Bluetooth' }
    : main.bluetoothOff ? { tone: 'status-lost', Icon: BluetoothOff, title: "Bluetooth is off on this computer: turn it on (the board is looked for until then)" }
    : LINK_VIEW[main.state]
}
