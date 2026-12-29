import { useCallback, useEffect, useState } from 'react'
import {
  errorText,
  MqttClient,
  MqttPlatform,
  mqttDeviceAddress,
  RunitLink,
  Services,
  SIM_BOARD,
  SimHardware,
  SimPlatform,
  SwitchablePlatform,
  tcpMqttStream,
  WebBluetoothPlatform,
  wsMqttStream,
  bundledLinkDefinitions,
} from '@backend'
import type { LinkState, MqttBrokerStatus, TransportKind } from '@backend'
import { readStored, writeStored } from '@ui/hooks/useStorage'
import { desktop } from '../desktop'
import type { ScanResult } from '../desktop'
import type { ProjectMqtt } from '../project/projectFile'
import { parseRemembered } from './board'
import type { RememberedBoard } from './board'
import { BoardConnection } from './connection'
import type { BoardStore, ConnectionState } from './connection'
import { browserFinder, desktopFinder, SCAN_MS } from './finders'
import { DesktopScanner } from './scanner'

/*
 * The connection for the screens (connection.ts does the work): the link's state, the user's board, Connect / Disconnect / Switch board,
 * the desktop app's list of boards nearby while the user picks one, and switching between Bluetooth, MQTT and the simulated board
 * over one persistent `RunitLink` (`SwitchablePlatform`). The broker, with its login, is the project's (`MqttSettings`); the board an MQTT
 * session opens is the one whose address the project remembers.
 */

const BOARD_KEY = 'runit.board'
const TRANSPORT_KEY = 'runit.transport'

/** What the connection takes from the project for MQTT, and how the screens change it: the broker, and the board's address and name. */
export interface MqttSettings {
  readonly broker: ProjectMqtt
  /** The board's Bluetooth address, which names its topics; undefined while the project has none. */
  readonly address: string | undefined
  readonly name: string
  readonly setBroker: (patch: Partial<ProjectMqtt>) => void
  readonly setAddress: (address: string) => void
}

const parseTransport = (raw: string): TransportKind => (raw === 'mqtt' || raw === 'sim' ? raw : 'ble')

const store: BoardStore = {
  read: () => readStored(BOARD_KEY, parseRemembered, undefined),
  write: (board) => {
    if (board) writeStored(BOARD_KEY, JSON.stringify(board))
    else {
      try { localStorage.removeItem(BOARD_KEY) } catch { /* a preference only */ }
    }
  },
}

/** One attempt to open: a scan for the board (`SCAN_MS`) and its connection fit in it. */
const OPEN_TIMEOUT_MS = SCAN_MS + 12_000

/**
 * One connection for the page's life, kept outside the components: a hot reload or a screen mounted anew would otherwise make a
 * second one beside the first, whose scans cancel each other (each then taken for Bluetooth being off).
 */
interface Held {
  readonly connection: BoardConnection
  readonly scanner: DesktopScanner | undefined
  readonly bleAvailable: boolean
  readonly platform: SwitchablePlatform
  readonly mqttClient: MqttClient
  readonly hasTcp: boolean
  /** The simulated board's hardware; undefined outside the desktop app. */
  readonly hardware: SimHardware | undefined
  transport: TransportKind
  /** The chip of the project's board, which the simulated one gets (`simulateChip`). */
  simChip: string | undefined
  /** The project's, set at each render of `useLink`. */
  settings: MqttSettings
  /** Why the last Connect over MQTT, or to the simulated board, did not work. */
  error?: string
  readonly listeners: Set<() => void>
  notify(): void
  connectBroker(): Promise<void>
  disconnectBroker(): Promise<void>
  setTransport(next: TransportKind): Promise<void>
  connectMqttSession(): Promise<void>
  /** Switches the simulated board on and connects to it. */
  connectSim(): Promise<void>
  /** Ends the connection; a simulated board goes off with it. */
  disconnect(): Promise<void>
  disconnectAll(): Promise<void>
}

const make = (settings: MqttSettings): Held => {
  let connection!: BoardConnection
  const bridge = desktop
  const defs = bundledLinkDefinitions()
  const blePlatform = new WebBluetoothPlatform(defs, undefined, bridge ? { find: () => connection.findAgain() } : {})
  const scanner = bridge && new DesktopScanner(bridge, blePlatform)
  const mqttClient = new MqttClient()
  const hasTcp = Boolean(bridge?.mqtt)

  let held!: Held

  const mqttPlatform = new MqttPlatform(mqttClient, defs, {
    ensureConnected: () => held.connectBroker(),
    getBoard: () => ({ address: held.settings.address, name: held.settings.name }),
  })
  const sim = bridge?.sim
  const hardware = sim && new SimHardware(sim)
  const platform = new SwitchablePlatform({ ble: blePlatform, mqtt: mqttPlatform, sim: new SimPlatform(sim, defs) })
  const initialTransport = readStored(TRANSPORT_KEY, parseTransport, 'ble')
  platform.setMode(initialTransport)

  const link = new RunitLink(platform, { reconnect: { openTimeoutMs: OPEN_TIMEOUT_MS } })
  connection = new BoardConnection(link, scanner ? desktopFinder(scanner) : browserFinder(blePlatform), store)

  held = {
    connection,
    scanner,
    bleAvailable: blePlatform.available,
    platform,
    mqttClient,
    hasTcp,
    hardware,
    transport: initialTransport,
    simChip: undefined,
    settings,
    listeners: new Set(),
    notify() {
      this.listeners.forEach((fn) => fn())
    },
    async connectBroker() {
      const cfg = this.settings.broker
      const mqttBridge = bridge?.mqtt
      const useTcp = Boolean(mqttBridge)
      const label = useTcp ? `${cfg.host.trim()}:${cfg.port}` : cfg.wsUrl.trim()
      const openStream = useTcp
        ? () => tcpMqttStream(mqttBridge!, cfg.host.trim(), cfg.port)
        : () => wsMqttStream(cfg.wsUrl.trim())
      await mqttClient.connect(openStream, {
        username: cfg.username,
        password: cfg.password,
        keepAliveSec: 30,
        label,
      })
    },
    async disconnectBroker() {
      if (this.transport === 'mqtt' && link.state !== 'idle') {
        await connection.disconnect()
      }
      await mqttClient.disconnect()
    },
    async setTransport(next) {
      if (this.transport === next) return
      if (link.state !== 'idle' || connection.current.searching || connection.current.choosing || this.transport === 'sim') await this.disconnect()
      this.transport = next
      this.error = undefined
      platform.setMode(next)
      writeStored(TRANSPORT_KEY, next)
      this.notify()
    },
    async connectMqttSession() {
      if (this.transport !== 'mqtt') {
        await this.setTransport('mqtt')
      } else if (link.state !== 'idle') {
        await connection.disconnect()
      }
      this.error = undefined
      this.notify()
      try {
        if (!mqttClient.connected) await this.connectBroker()
        await link.connect(await mqttPlatform.requestDevice(), { retry: true })
      } catch (error) {
        this.error = errorText(error)
        this.notify()
        throw error
      }
    },
    async connectSim() {
      this.error = undefined
      this.notify()
      try {
        await sim?.start(this.simChip)
      } catch (error) {
        this.error = errorText(error)
        this.notify()
        return
      }
      // A board that was on before this page was opened has told its controls already.
      void hardware?.refresh().catch(() => undefined)
      await link.connect(SIM_BOARD, { retry: true })
    },
    async disconnect() {
      this.error = undefined
      this.notify()
      await connection.disconnect()
      if (this.transport === 'sim') {
        await sim?.stop()
        hardware?.off()
      }
    },
    async disconnectAll() {
      await this.disconnect()
      if (mqttClient.connected) await mqttClient.disconnect()
    },
  }

  return held
}

const page = globalThis as { __runitConnection?: Held }

export function useLink(auto: boolean, settings: MqttSettings) {
  const held = (page.__runitConnection ??= make(settings))
  held.settings = settings
  const { connection, scanner, bleAvailable, mqttClient, hasTcp } = held
  const [state, setState] = useState<ConnectionState>(connection.current)
  const [mqttStatus, setMqttStatus] = useState<MqttBrokerStatus>(mqttClient.status)
  const [, setTick] = useState(0)
  const [scan, setScan] = useState<readonly ScanResult[]>([])

  useEffect(() => connection.subscribe(setState), [connection])
  useEffect(() => mqttClient.onStatus(setMqttStatus), [mqttClient])
  useEffect(() => {
    const bump = () => setTick((n) => n + 1)
    held.listeners.add(bump)
    return () => { held.listeners.delete(bump) }
  }, [held])
  useEffect(() => desktop?.onDevices(setScan), [])
  useEffect(() => { if (!state.choosing) setScan([]) }, [state.choosing])

  const transport = held.transport
  const available = transport === 'ble' ? bleAvailable : transport === 'sim' ? held.hardware !== undefined : true

  // Connect automatically: at load, and when the switch is turned on (Bluetooth only — MQTT needs explicit broker target).
  useEffect(() => { if (auto && transport === 'ble' && bleAvailable) connection.auto() }, [auto, transport, bleAvailable, connection])

  // The desktop app's window closing: a proper goodbye (SYS BYE, the link dropped, broker closed) before it goes.
  useEffect(() => desktop?.onLeaving(() => held.disconnectAll()), [held])
  // A browser's tab closing says goodbye as far as the page still can, so its silence is not taken for a lost link.
  useEffect(() => {
    const leaving = () => {
      if (connection.link.state === 'connected') void new Services(connection.link).call('SYS', 'BYE', undefined, { timeoutMs: 800, label: 'SYS BYE' }).catch(() => undefined)
    }
    window.addEventListener('pagehide', leaving)
    return () => window.removeEventListener('pagehide', leaving)
  }, [connection])

  const choose = useCallback((id: string) => scanner?.select(id), [scanner])
  const setTransport = useCallback((next: TransportKind) => held.setTransport(next), [held])
  const connect = useCallback(() => {
    if (held.transport === 'mqtt') return held.connectMqttSession().catch(() => undefined)
    if (held.transport === 'sim') return held.connectSim().catch(() => undefined)
    return connection.connect()
  }, [held, connection])
  const disconnect = useCallback(() => held.disconnect(), [held])
  const simulateChip = useCallback((chip: string | undefined) => { held.simChip = chip }, [held])

  // While the board is looked for the link has no state of its own yet: the screens show it as connecting.
  const linkState: LinkState = state.searching || state.choosing ? 'connecting' : state.link
  const reason = transport === 'ble' ? state.reason : state.reason ?? held.error
  return {
    link: connection.link,
    state: linkState,
    reason,
    board: state.board as RememberedBoard | undefined,
    /**
     * The BLE address of the board on the link: over MQTT the one its topics are named by, whichever board is shown
     * since. The simulated board has none.
     */
    address: transport === 'mqtt' ? mqttDeviceAddress(connection.link.device) : transport === 'ble' ? state.board?.address : undefined,
    searching: transport === 'ble' ? state.searching : false,
    /** The computer's Bluetooth is off while the board is looked for. */
    bluetoothOff: transport === 'ble' ? state.bluetoothOff : false,
    /** The desktop app's boards nearby while the user picks one; undefined otherwise. */
    scan: desktop && transport === 'ble' && state.choosing ? scan : undefined,
    available,
    bleAvailable,
    /** The simulated board's hardware, while the app is on that board. */
    hardware: transport === 'sim' ? held.hardware : undefined,
    /** Which chip the simulated board gets when it is switched on: a project's board has one. */
    simulateChip,
    transport,
    setTransport,
    choose,
    cancelScan: () => connection.cancelChoice(),
    connect,
    disconnect,
    switchBoard: () => connection.switchBoard(),
    mqtt: {
      client: mqttClient,
      status: mqttStatus,
      /** The project's broker, and the board's address and name. */
      settings,
      hasTcp,
      connectBroker: () => held.connectBroker(),
      disconnectBroker: () => held.disconnectBroker(),
      connectSession: () => held.connectMqttSession(),
    },
  }
}
