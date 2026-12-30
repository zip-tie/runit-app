import { bundledEnumValue, decodeAnswer, PROVIDER_COMMANDS, serviceCall } from '@backend'
import type { FieldRecord, LeadAnswer, ServiceCall, ServiceCatalog } from '@backend'

/*
 * The providers a project adds to the board (Bluetooth characteristics, MQTT channels), as PROVIDER LIST tells them from the
 * board's own, which it marks as system ones and never removes.
 */

export interface CustomProvider {
  readonly provider: number
  readonly framed: boolean
}

/** The board's providers of type `type` (`provider_<type>.json`) that are not its own, from PROVIDER LIST's answer. */
export const customProviders = (catalog: ServiceCatalog, data: Uint8Array, type: 'ble' | 'mqtt'): CustomProvider[] => {
  const call = serviceCall(catalog, PROVIDER_COMMANDS.service, PROVIDER_COMMANDS.list)
  const { providerType } = catalog.provider(type)
  const system = bundledEnumValue('sys_data_provider_state_e', 'SYS_DATA_PROVIDER_STATE_SYSTEM')
  const framed = bundledEnumValue('sys_data_provider_state_e', 'SYS_DATA_PROVIDER_STATE_FRAMED')
  return ((decodeAnswer(call, data) as LeadAnswer).rows as readonly FieldRecord[])
    .filter((r) => Number(r.type) === providerType && (Number(r.state) & system) === 0)
    .map((r) => ({ provider: Number(r.provider), framed: (Number(r.state) & framed) !== 0 }))
}

/**
 * Removes the providers `have`: all that are there, not only those the project still has, so one it dropped goes too, and
 * none stands in the way of a CREATE (`ERR_PROV_EXISTS`).
 */
export const removeProviders = (catalog: ServiceCatalog, have: readonly number[]): ServiceCall[] =>
  have.map((id) => serviceCall(catalog, PROVIDER_COMMANDS.service, PROVIDER_COMMANDS.remove, undefined, 'write', id))
