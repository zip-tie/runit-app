import type { PackageAbout } from '@backend'
import type { BoardPart, PackageUse } from '../project/projectFile'

/*
 * The project remembers the packages its devices come from, so that it says what is missing where the app does not have one.
 */

/** The part with its packages as its devices say now; the same part while nothing changed. `packages`: those the app has. */
export const withPackagesUsed = <T extends BoardPart>(part: T, packages: readonly PackageAbout[]): T => {
  const types = [...new Set(part.devices.map((d) => d.type))].sort()
  const uses = new Map<string, PackageUse>()
  for (const type of types) {
    // A type of a package the app does not have keeps what the project said of it.
    const from = packages.find((p) => p.devices.includes(type)) ?? part.packages?.find((p) => p.devices.includes(type))
    if (!from) continue
    uses.set(from.name, { name: from.name, version: from.version, devices: [...(uses.get(from.name)?.devices ?? []), type] })
  }
  const next = [...uses.values()].sort((a, b) => a.name.localeCompare(b.name))
  if (JSON.stringify(next) === JSON.stringify(part.packages ?? [])) return part
  const { packages: _packages, ...rest } = part
  return (next.length > 0 ? { ...rest, packages: next } : rest) as T
}
