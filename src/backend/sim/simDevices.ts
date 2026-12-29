import { bundledServiceCatalog } from '../definitions'
import { getRuntimeBundle } from '../bundle'
import type { CatalogEntry } from '../catalog/serviceTypes'

/*
 * How the simulated hardware of each device type is shown: its controls in titled groups, as the simulation's descriptors say
 * (runit-esp/tests/qemu/components/sim_hw/descriptors/sim_<type>.json, schema `sim-device`). What a control is, the board says
 * (simHardware.ts).
 */

/** Which of the controls of one key: the ones the user sets, the inputs another chip drives, what the board drives. */
export type SimSide = 'set' | 'driven' | 'output'

export interface SimControlSpec {
  /** A control's id without its device; `{n}` in it stands for the number of a channel, `{pin}` for the one of the device's pin. */
  readonly key: string
  readonly side?: SimSide
  readonly label?: string
  readonly control?: 'slider'
}

export interface SimGroupSpec {
  /** With `{n}` in it there is one group for each number. */
  readonly title: string
  readonly help?: string
  readonly controls: readonly SimControlSpec[]
}

export interface SimDeviceSpec {
  /** The device type it is of. */
  readonly id: string
  /** The controls whose values stand beside the device's name in a list. */
  readonly summary?: readonly string[]
  readonly groups: readonly SimGroupSpec[]
}

export interface SimDeviceType {
  readonly type?: CatalogEntry
  readonly spec?: SimDeviceSpec
}

/** The device type of number `typeId`, and how its simulated hardware is shown. Types of several chips share a number, and one descriptor is for all of them. */
export const simDeviceType = (typeId: number): SimDeviceType => {
  const types = bundledServiceCatalog().byTypeIdAll.get(typeId) ?? []
  const specs = getRuntimeBundle().simulation.map((file) => file.json as SimDeviceSpec)
  for (const type of types) {
    const spec = specs.find((s) => s.id === type.id)
    if (spec) return { type, spec }
  }
  return types[0] ? { type: types[0] } : {}
}
