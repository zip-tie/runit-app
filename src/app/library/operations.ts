import { sidesOf } from '@backend'
import type { CatalogEntry, CommandDef, Layout, Returns, ServiceCatalog, Side } from '@backend'
import { commandGroups, sideLabel } from '../devices/devices'
import { lineOfOperation } from './cSource'

/* The operations a device type answers, as its descriptor says them (runit-esp checks it against the driver), and where its C does. */

export interface Operation {
  readonly key: string
  /** The contract it is of, or the type's own name. */
  readonly group: string
  /** The id of either. */
  readonly of: string
  readonly name: string
  readonly side: Side
  readonly description?: string
  /** What it is given and what it answers, by name. */
  readonly takes: string
  readonly gives: string
  /** Where the driver does it; absent: the firmware does it for the driver. */
  readonly at?: { readonly file: string; readonly line: number }
}

const fieldsOf = (layout: Layout | undefined): string => (layout?.fields ?? []).map((f) => (f.unit ? `${f.label} (${f.unit})` : f.label)).join(', ')

const answerOf = (returns: Returns | undefined): string => {
  if (!returns) return ''
  if (returns.kind === 'struct') return returns.label ?? fieldsOf(returns.layout)
  const name = returns.label ?? 'Value'
  return returns.unit ? `${name} (${returns.unit})` : name
}

export const operationsOf = (catalog: ServiceCatalog, type: CatalogEntry, sources: Readonly<Record<string, string>>): Operation[] => {
  // What only some wiring takes away the driver has.
  const whole: CatalogEntry = { ...type, lacks: (type.lacks ?? []).filter((l) => !l.unwired) }
  const place = (symbol: string | undefined, side: Side): Operation['at'] => {
    if (symbol === undefined) return undefined
    for (const [file, source] of Object.entries(sources)) {
      const line = lineOfOperation(source, symbol, side)
      if (line !== undefined) return { file, line }
    }
    return undefined
  }
  const groups = commandGroups(catalog, { id: 0, type: whole, config: {} })
  const operation = (entry: CatalogEntry, command: CommandDef, side: Side): Operation => {
    const { description = command.description, args, returns } = command[side]!
    const at = place(command.symbol, side)
    return {
      key: `${entry.id} ${command.id} ${side}`, group: entry.label, of: entry.id, name: sideLabel({ command, side }), side, takes: fieldsOf(args), gives: answerOf(returns),
      ...(description ? { description } : {}),
      ...(at ? { at } : {}),
    }
  }
  const { lifecycle } = catalog
  // Of what every device has only what this driver does itself, last.
  const own = [...(lifecycle?.commands.values() ?? [])].flatMap((command) => sidesOf(command).map((side) => operation(lifecycle!, command, side))).filter((o) => o.at)
  return [...groups.filter((g) => g.entry !== lifecycle).flatMap(({ entry, commands }) => commands.map(({ command, side }) => operation(entry, command, side))), ...own]
}
