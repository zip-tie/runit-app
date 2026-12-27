import type { ActiveBundle } from '../bundle'
import type { DescriptorFile } from '../catalog/services'
import type { PackageFile } from './packageFile'

/*
 * A package from a file joins the descriptors the app came with: its device types, blocks, drawings, simulations and guide are then
 * found where everything else looks for them. A package of the same name takes the place of the one there.
 */

const idOf = (file: DescriptorFile): unknown => (file.json as { id?: unknown } | null)?.id
const typeIdOf = (file: DescriptorFile): unknown => {
  const { type_id, type } = file.json as { type_id?: unknown; type?: unknown }
  return type_id ?? (type as { id?: unknown } | undefined)?.id
}

/** Why the package cannot join `base`, in words for the user; undefined when it can. */
export const conflictOf = (base: ActiveBundle, { about, devices }: PackageFile): string | undefined => {
  const replaced = new Set(base.packages.find((p) => p.name === about.name)?.devices)
  for (const device of devices) {
    const taken = base.devices.find((d) => !replaced.has(String(idOf(d))) && (idOf(d) === idOf(device) || typeIdOf(d) === typeIdOf(device)))
    if (!taken) continue
    const owner = base.packages.find((p) => p.devices.includes(String(idOf(taken))))
    return `The device type ${String(idOf(device))} is there already, from ${owner ? `the package ${owner.name}` : "the board's firmware"}.`
  }
  return undefined
}

export const withPackages = (base: ActiveBundle, files: readonly PackageFile[]): Pick<ActiveBundle, 'source' | 'devices' | 'blocks' | 'parts' | 'simulation' | 'guides' | 'packages'> => {
  const names = new Set(files.map((f) => f.about.name))
  const gone = new Set(base.packages.filter((p) => names.has(p.name)).flatMap((p) => p.devices))
  const devices = [...base.devices.filter((d) => !gone.has(String(idOf(d)))), ...files.flatMap((f) => f.devices)]
  const join = (kept: readonly DescriptorFile[], ownerOf: (file: DescriptorFile) => unknown, pick: (f: PackageFile) => readonly DescriptorFile[]) =>
    [...kept.filter((d) => !gone.has(String(ownerOf(d)))), ...files.flatMap(pick)]
  return {
    source: base.source,
    devices,
    blocks: join(base.blocks, (b) => (b.json as { device?: { device_type?: unknown } }).device?.device_type, (f) => f.blocks),
    parts: join(base.parts, (p) => (p.json as { device?: unknown }).device, (f) => f.parts),
    simulation: join(base.simulation, idOf, (f) => f.simulations),
    guides: {
      ...Object.fromEntries(Object.entries(base.guides).filter(([id]) => !gone.has(id))),
      ...Object.fromEntries(files.flatMap((f) => (f.guide === undefined ? [] : f.about.devices.map((id) => [id, f.guide!] as const)))),
    },
    packages: [...base.packages.filter((p) => !names.has(p.name)), ...files.map((f) => f.about)],
  }
}
