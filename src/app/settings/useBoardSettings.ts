import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorText, bleTableCall, decodeBleTable, decodeMqttTopic, mqttProviderTopicRequest, PROVIDER_COMMANDS, serviceCall, Services } from '@backend'
import type { FieldValues, LiveGattService, RunitLink, ServiceCall } from '@backend'
import type { DeviceInfo } from '../devices/devices'
import type { GattService, MqttChannel, ProjectSettings, SettingsRow } from '../project/projectFile'
import type { BoardProject } from '../project/useProject'
import { decodeMatrixLinks, providerPort } from '../routing/routing'
import type { MatrixLink } from '../routing/routing'
import { bluetoothChannels, channelLinks, forwardTargets, routeCalls, sameRoutes } from './channelRoutes'
import type { RoutedChannel } from './channelRoutes'
import { customProviders } from './customProviders'
import { gattApply, gattProblems, sameGatt } from './gatt'
import { mqttChannelApply, mqttChannelProblems, sameMqttChannels } from './mqttChannels'
import type { LiveMqttChannel } from './mqttChannels'
import { boardSettingSections, groupDefaults, groupValues, sameRows, sameValues, tableArgs, tableRows } from './settings'
import type { BoardPowerSettings, SettingGroup, SettingSection, SettingTable } from './settings'

/*
 * The board's settings: what the board has now (read when the link comes up, and again on demand) and what the project keeps.
 *
 *   a setting with a record   the project's: a change goes into the project (undo, saved with it, written as its record at the
 *                             toolbar's Write, so it is applied at every start). Until the project changes it, the form shows
 *                             the board's. Apply sends it to the board at once; Revert drops it from the project.
 *   a setting without         the board's own (it keeps it itself): changed in the form, then written at once (Apply).
 *
 * Only the settings the board has are read and shown (`boardSettingSections`: no power manager's while its profile turns it off,
 * no USB-PD request without a USB-PD sink); Write leaves the others out too (devices/boardSync.ts). The power manager's are read
 * only while the board runs one (`powerRuns`).
 */

/** What the board has now. */
export interface LiveSettings {
  readonly values: Readonly<Record<string, FieldValues>>
  readonly tables: Readonly<Record<string, readonly SettingsRow[]>>
  readonly gatt?: readonly LiveGattService[]
  /** The ids of the board's non-system providers of type BLE. */
  readonly bleProviders?: readonly number[]
  /** The ids of the board's non-system providers of type MQTT. */
  readonly mqttProviders?: readonly number[]
  /** Live custom MQTT channels read back from the board. */
  readonly mqttChannels?: readonly LiveMqttChannel[]
  /** The links of its data matrix. */
  readonly links?: readonly MatrixLink[]
}

const MQTT_CHANNELS_KEY = 'MQTT_CHANNELS'

/** Where a setting's values come from: the project, the board (the project keeps none), or nowhere yet. */
export type SettingSource = 'project' | 'board' | 'none'

export function useBoardSettings(link: RunitLink, connected: boolean, project: BoardProject, power: BoardPowerSettings, devices: readonly DeviceInfo[], onError?: (text: string) => void, powerRuns = true) {
  const services = useMemo(() => new Services(link), [link])
  const sections: readonly SettingSection[] = useMemo(() => boardSettingSections(services.catalog, power), [services, power.manager, power.usbPd])
  const [live, setLive] = useState<LiveSettings>({ values: {}, tables: {} })
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({})
  const [busy, setBusy] = useState<string | undefined>()
  const settings = project.project.settings
  const setError = (key: string, text: string | undefined) => setErrors(({ [key]: _, ...rest }) => (text ? { ...rest, [key]: text } : rest))

  // What the board can be asked: its power manager's settings only while it runs one.
  const readable = useMemo(() => sections.filter((s) => powerRuns || s.service.id !== 'POWER_MANAGER'), [sections, powerRuns])

  /** Reads one section from the board: its forms, its tables, and its record's table (GATT LIST). */
  const readSection = useCallback(async (section: SettingSection, userAction = false): Promise<boolean> => {
    let ok = true
    let firstError: string | undefined
    for (const g of section.groups) {
      try {
        const { value } = await services.call(g.service, g.command.id, undefined, { side: 'read' })
        setLive((l) => ({ ...l, values: { ...l.values, [g.key]: groupValues(g, value) } }))
        setError(g.key, undefined)
      } catch (failure) {
        ok = false
        const msg = `Reading: ${errorText(failure)}`
        setError(g.key, msg)
        firstError ??= msg
      }
    }
    for (const t of section.tables) {
      try {
        const { value } = await services.call(t.service, t.command.id, undefined, { side: 'read' })
        setLive((l) => ({ ...l, tables: { ...l.tables, [t.key]: tableRows(t, value) } }))
        setError(t.key, undefined)
      } catch (failure) {
        ok = false
        const msg = `Reading: ${errorText(failure)}`
        setError(t.key, msg)
        firstError ??= msg
      }
    }
    if (section.record) {
      const key = section.service.id
      try {
        const table = await services.send(bleTableCall(services.catalog))
        const providers = await services.call(PROVIDER_COMMANDS.service, PROVIDER_COMMANDS.list)
        const links = decodeMatrixLinks((await services.call('DATA_MATRIX', 'LIST')).data)
        setLive((l) => ({ ...l, links, gatt: decodeBleTable(link.defs, table.data), bleProviders: customProviders(services.catalog, providers.data, 'ble').map((r) => r.provider) }))
        setError(key, undefined)
      } catch (failure) {
        ok = false
        const msg = `Reading: ${errorText(failure)}`
        setError(key, msg)
        firstError ??= msg
      }
    }
    if (userAction && firstError) onError?.(firstError)
    return ok
  }, [services, link.defs, onError])

  /** The board's custom (non-system) MQTT providers with their pub/sub topics, and the links of its data matrix. */
  const fetchMqttChannels = useCallback(async () => {
    const providers = await services.call(PROVIDER_COMMANDS.service, PROVIDER_COMMANDS.list)
    const rows = customProviders(services.catalog, providers.data, 'mqtt')
    const channels: LiveMqttChannel[] = []
    for (const row of rows) {
      const pubRaw = await link.request(mqttProviderTopicRequest(services.catalog, row.provider, 'pub', 'read'))
      const subRaw = await link.request(mqttProviderTopicRequest(services.catalog, row.provider, 'sub', 'read'))
      channels.push({
        provider: row.provider,
        pubTopic: decodeMqttTopic(pubRaw),
        subTopic: decodeMqttTopic(subRaw),
        framed: row.framed,
      })
    }
    const links = decodeMatrixLinks((await services.call('DATA_MATRIX', 'LIST')).data)
    return {
      links, mqttChannels: channels,
      mqttProviders: rows.map((r) => r.provider),
      bleProviders: customProviders(services.catalog, providers.data, 'ble').map((r) => r.provider),
    }
  }, [services, link])

  const readMqttChannels = useCallback(async (userAction = false): Promise<boolean> => {
    try {
      const read = await fetchMqttChannels()
      setLive((l) => ({ ...l, ...read }))
      setError(MQTT_CHANNELS_KEY, undefined)
      return true
    } catch (failure) {
      const msg = `Reading MQTT channels: ${errorText(failure)}`
      setError(MQTT_CHANNELS_KEY, msg)
      if (userAction) onError?.(msg)
      return false
    }
  }, [fetchMqttChannels, onError])

  const read = useCallback(async (section?: SettingSection, userAction = false) => {
    let ok = true
    for (const s of section ? [section] : readable) ok = (await readSection(s, userAction)) && ok
    if (!section) ok = (await readMqttChannels(userAction)) && ok
    return ok
  }, [readable, readSection, readMqttChannels])

  // Read as soon as the link is up; what was shown of another board is dropped. A board that has just powered up may not answer
  // every section yet (its services still start), so the sections that failed are read again a few times.
  useEffect(() => {
    setLive({ values: {}, tables: {} })
    setErrors({})
    if (!connected) return
    let alive = true
    void (async () => {
      let pending = readable
      let needMqtt = true
      for (let attempt = 0; alive && (pending.length > 0 || needMqtt) && attempt < 5; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 1500))
        if (!alive) return
        const failed: SettingSection[] = []
        for (const s of pending) if (!(await readSection(s, false))) failed.push(s)
        pending = failed
        if (needMqtt && await readMqttChannels(false)) needMqtt = false
      }
    })()
    return () => { alive = false }
  }, [connected, readable, readSection, readMqttChannels])

  const editSettings = useCallback((change: (s: ProjectSettings) => ProjectSettings, key?: string) =>
    project.edit((p) => ({ ...p, settings: change(p.settings) }), key), [project])

  /** Sends commands in order, `table` first (they change the Bluetooth services); the section is read back after, so the forms show what the board took. */
  const send = useCallback(async (key: string, calls: readonly ServiceCall[], section: SettingSection, table: readonly ServiceCall[] = []) => {
    setBusy(key)
    try {
      if (table.length > 0) await link.changeTable(() => Promise.all(table.map((c) => services.send(c))))
      for (const c of calls) await services.send(c)
      setError(key, undefined)
    } catch (failure) {
      const msg = `Writing: ${errorText(failure)}`
      setError(key, msg)
      onError?.(msg)
    } finally {
      setBusy(undefined)
    }
    await readSection(section, false)
  }, [link, services, readSection, onError])

  /** What the project's channels need of the data matrix, those not on the board (`at`, with `made` just created) left out. */
  const wantedLinks = (channels: readonly RoutedChannel[], made: readonly RoutedChannel[], at = live): MatrixLink[] => {
    const there = new Set([...(at.bleProviders ?? []), ...(at.mqttProviders ?? []), ...made.map((c) => c.provider)])
    const mine = new Set([...bluetoothChannels(settings), ...(settings.mqttChannels ?? [])].map((c) => c.provider))
    return channelLinks(link.defs, channels.filter((c) => there.has(c.provider)), forwardTargets(settings, devices).filter((id) => !mine.has(id) || there.has(id)))
  }
  const routesDiffer = (channels: readonly RoutedChannel[]): boolean =>
    live.links !== undefined && !sameRoutes(wantedLinks(channels, []), live.links, channels)
  /**
   * The links of `channels` after they were made again (`gone`: the providers removed for it, their links went with them), with
   * those the project's other channels had to them.
   */
  const routesApply = (channels: readonly RoutedChannel[], others: readonly RoutedChannel[], gone?: readonly number[], at = live): ServiceCall[] => {
    const lost = new Set((gone ?? []).map(providerPort))
    const have = (at.links ?? []).filter((l) => !lost.has(l.from) && !lost.has(l.to))
    const ports = new Set(channels.map((c) => providerPort(c.provider)))
    const made = gone ? channels : []
    const wanted = [...wantedLinks(channels, made, at), ...(gone ? wantedLinks(others, made, at).filter((l) => ports.has(l.to)) : [])]
    return routeCalls(services.catalog, wanted, have, channels)
  }

  /**
   * Puts the project's MQTT channels on the board, compared with what it has now; nothing is sent when it has them. They last until a
   * restart (Write keeps them). Throws what stands in the way: a mistake in a channel, the board's refusal, the link's error.
   */
  const putMqttChannels = async (): Promise<void> => {
    const channels = settings.mqttChannels ?? []
    const problem = mqttChannelProblems(channels, (id) => project.project.providerNames?.[id] ?? '')[0]
    if (problem) throw new Error(problem)
    const at = { ...live, ...(await fetchMqttChannels()) }
    const again = !sameMqttChannels(channels, at.mqttChannels)
    const calls = [
      ...(again ? mqttChannelApply(link.defs, services.catalog, at.mqttProviders, channels) : []),
      ...routesApply(channels, bluetoothChannels(settings), again ? at.mqttProviders : undefined, at),
    ]
    for (const c of calls) await services.send(c)
    if (calls.length > 0) await readMqttChannels(false)
    else setLive((l) => ({ ...l, links: at.links, bleProviders: at.bleProviders, mqttProviders: at.mqttProviders, mqttChannels: at.mqttChannels }))
  }

  const sectionOf = (key: string) => sections.find((s) => s.groups.some((g) => g.key === key) || s.tables.some((t) => t.key === key) || s.service.id === key)!

  return {
    sections, connected, busy, live,
    error: (key: string) => errors[key],

    /* ---- forms ---- */
    formSource: (g: SettingGroup): SettingSource => (settings.values[g.key] ? 'project' : live.values[g.key] ? 'board' : 'none'),
    /** What the form shows: the descriptor's defaults, under what the project or the board has (so a change carries every field). */
    formValues: (g: SettingGroup): FieldValues => ({
      ...groupDefaults(g),
      ...(settings.values[g.key] ?? live.values[g.key]),
    }),
    /** The form says something the board does not have. */
    formDiffers: (g: SettingGroup): boolean => {
      const [mine, board] = [settings.values[g.key], live.values[g.key]]
      return board !== undefined && mine !== undefined && !sameValues(g.layout, mine, board)
    },
    changeForm: (g: SettingGroup, values: FieldValues) => editSettings((s) => ({ ...s, values: { ...s.values, [g.key]: values } }), `setting:${g.key}`),
    /** Sends the form's values to the board now. */
    applyForm: (g: SettingGroup) => {
      const values = settings.values[g.key]
      if (values) void send(g.key, [formCall(services, g, values)], sectionOf(g.key))
    },
    /** The project keeps none: its values are dropped, the board's stay. */
    dropForm: (g: SettingGroup) => editSettings(({ values: { [g.key]: _, ...values }, ...s }) => ({ ...s, values })),

    /* ---- tables ---- */
    tableSource: (t: SettingTable): SettingSource => (settings.tables[t.key] ? 'project' : live.tables[t.key] ? 'board' : 'none'),
    tableRowsOf: (t: SettingTable): readonly SettingsRow[] => settings.tables[t.key] ?? live.tables[t.key] ?? [],
    tableDiffers: (t: SettingTable): boolean => {
      const [mine, board] = [settings.tables[t.key], live.tables[t.key]]
      return mine !== undefined && board !== undefined && !sameRows(mine, board)
    },
    changeTable: (t: SettingTable, rows: readonly SettingsRow[]) => editSettings((s) => ({ ...s, tables: { ...s.tables, [t.key]: rows } }), `setting:${t.key}`),
    applyTable: (t: SettingTable) => {
      const rows = settings.tables[t.key]
      if (rows) void send(t.key, [tableCall(services, t, rows)], sectionOf(t.key))
    },
    dropTable: (t: SettingTable) => editSettings(({ tables: { [t.key]: _, ...tables }, ...s }) => ({ ...s, tables })),

    /* ---- GATT ---- */
    /** The providers a channel of the project may forward to. */
    forwardTargets: (): readonly number[] => forwardTargets(settings, devices),
    /** The project's name of a provider ('' none), and setting it. */
    providerName: (id: number): string => project.project.providerNames?.[id] ?? '',
    setProviderName: (id: number, name: string) => setProviderName(project, id, name),
    gattSource: (): SettingSource => (settings.gatt ? 'project' : 'none'),
    gattServices: (): readonly GattService[] => settings.gatt ?? [],
    gattDiffers: (): boolean => settings.gatt !== undefined && live.gatt !== undefined && (!sameGatt(settings.gatt, live.gatt) || routesDiffer(bluetoothChannels(settings))),
    changeGatt: (services: readonly GattService[]) => editSettings((s) => ({ ...s, gatt: services }), 'setting:gatt'),
    applyGatt: (section: SettingSection, onAfter?: () => Promise<void> | void) => {
      if (!settings.gatt || !live.bleProviders) return
      const problems = gattProblems(settings.gatt)
      if (problems.length > 0) {
        setError(section.service.id, problems[0])
        onError?.(problems[0]!)
        return
      }
      // Making the channels again opens the Bluetooth link again: not for a change of what they carry alone.
      const again = !live.gatt || !sameGatt(settings.gatt, live.gatt)
      const table = again ? gattApply(link.defs, services.catalog, live.bleProviders, settings.gatt) : []
      const routes = routesApply(bluetoothChannels(settings), settings.mqttChannels ?? [], again ? live.bleProviders : undefined)
      void send(section.service.id, routes, section, table).then(() => onAfter?.())
    },
    dropGatt: () => editSettings(({ gatt: _, ...s }) => s),

    /* ---- custom MQTT channels ---- */
    mqttChannelsSource: (): SettingSource => (settings.mqttChannels ? 'project' : 'none'),
    mqttChannels: (): readonly MqttChannel[] => settings.mqttChannels ?? [],
    mqttChannelsDiffers: (): boolean => settings.mqttChannels !== undefined && live.mqttChannels !== undefined && (!sameMqttChannels(settings.mqttChannels, live.mqttChannels) || routesDiffer(settings.mqttChannels)),
    changeMqttChannels: (channels: readonly MqttChannel[]) => editSettings((s) => ({ ...s, mqttChannels: channels }), 'setting:mqttChannels'),
    putMqttChannels,
    applyMqttChannels: (onAfter?: () => Promise<void> | void) => {
      if (settings.mqttChannels === undefined) return
      void (async () => {
        setBusy(MQTT_CHANNELS_KEY)
        try {
          await putMqttChannels()
          setError(MQTT_CHANNELS_KEY, undefined)
        } catch (failure) {
          const msg = `Writing MQTT channels: ${errorText(failure)}`
          await readMqttChannels(false)
          setError(MQTT_CHANNELS_KEY, msg)
          onError?.(msg)
        } finally {
          setBusy(undefined)
        }
        await onAfter?.()
      })()
    },
    dropMqttChannels: () => editSettings(({ mqttChannels: _, ...s }) => s),
    refreshMqttChannels: () => readMqttChannels(false),
    readMqttChannels: () => {
      void readMqttChannels(true).then((ok) => {
        if (ok) editSettings(({ mqttChannels: _, ...s }) => s)
      })
    },

    /** Re-reads what is currently on the board into `live` without dropping project overrides (e.g. after toolbar Write). */
    refresh: () => read(undefined, false),

    /**
     * Reads a section from the board and shows what it has: the project's values for it are dropped (Undo brings them back),
     * so the forms are the board's. (The first read, when the link comes up, leaves the project's alone.)
     */
    read: (section?: SettingSection) => {
      void read(section, true).then((ok) => {
        if (!ok) return
        const mine = (s: SettingSection) => ({
          keys: [...s.groups, ...s.tables].map((x) => x.key), gatt: s.record?.editor === 'ble',
        })
        const parts = (section ? [section] : sections).map(mine)
        editSettings((s) => {
          const values = { ...s.values }
          const tables = { ...s.tables }
          for (const p of parts) for (const k of p.keys) { delete values[k]; delete tables[k] }
          const { gatt, ...rest } = s
          return { ...rest, values, tables, ...(parts.some((p) => p.gatt) ? {} : gatt ? { gatt } : {}) }
        })
      })
    },
  }
}

/** Gives a provider its name in the project; an empty name takes it out. */
export const setProviderName = (project: Pick<BoardProject, 'edit'>, id: number, name: string): void =>
  project.edit((p) => {
    const { [String(id)]: _, ...rest } = p.providerNames ?? {}
    return { ...p, providerNames: name.trim() ? { ...rest, [String(id)]: name } : rest }
  }, `provider-name:${id}`)

/** The write of a form: the fields the write takes (a read may answer more). */
const formCall = (services: Services, g: SettingGroup, values: FieldValues): ServiceCall => {
  const known = new Set(g.layout.fields.map((f) => f.id))
  return serviceCall(services.catalog, g.service, g.command.id, Object.fromEntries(Object.entries(values).filter(([id]) => known.has(id))), 'write')
}

/** The write of a table: every row, its target and its cells. */
const tableCall = (services: Services, t: SettingTable, rows: readonly SettingsRow[]): ServiceCall => serviceCall(services.catalog, t.service, t.command.id, tableArgs(t, rows), 'write')

export type BoardSettingsState = ReturnType<typeof useBoardSettings>
