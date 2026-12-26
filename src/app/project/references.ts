import { bundledServiceCatalog } from '@backend'
import type { FieldValues } from '@backend'
import { createEngine, variantOf } from '@engine'
import type { BlockInstance, Catalog } from '@engine'
import type { BoardPart, BoardView, Step } from './projectFile'

/*
 * Where a board's part names a thing by its id: a device, an action, a screen or an element of one, an MQTT or Bluetooth channel (the board knows them by
 * a number), a variable, a block (the project's own ids). The one list of these places:
 *
 *   moveNamed   a thing has another id: every mention follows
 *   namedIds    what is mentioned, whether it is still there or not
 *   freshId     an id for a new thing: one still mentioned is not given to it, or what named the removed thing would
 *               quietly mean the new one (a mention of nothing is a mistake the user is told of)
 */

/** The kinds of things a part names by a number (each is a block field's type too). */
export type Named = 'device' | 'action' | 'screen' | 'screen_element' | 'mqtt_channel' | 'ble_channel'

type Move = (id: number) => number

/**
 * A device's error policy is the POLICY service's (SYS_DEVICE_POLICY): the device is an argument of it, not the header's. A step of it
 * names the service as its contract, the device as its `device`, and `importance` and `actions` as its args.
 */
export const POLICY = { service: 'POLICY', command: 'POLICY' } as const

/** The actions a step's error policy runs, one per severity (0: none); undefined for any other step. */
export const policyActions = (step: Step): readonly number[] | undefined =>
  step.kind === 'device' && step.contract === POLICY.service && step.command === POLICY.command && Array.isArray(step.args?.actions)
    ? (step.args.actions as readonly number[])
    : undefined

/** The parts of a board's part that name a device under a key `device` (a pin of a config, a step's, a block's, a pin's name). */
const DEVICE_PARTS = ['program', 'actions', 'boardDefaults', 'devices', 'settings', 'screens', 'pinAliases', 'powerDisplay', 'reservedPins', 'power', 'wiring'] as const satisfies readonly (keyof BoardPart)[]

let catalog: Catalog | undefined
const blockCatalog = (): Catalog => (catalog ??= createEngine().catalog)

/** `value` with the number of every `device` key moved. */
const underDeviceKeys = (value: unknown, move: Move): unknown => {
  if (Array.isArray(value)) return value.map((v) => underDeviceKeys(v, move))
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, key === 'device' && typeof v === 'number' ? move(v) : underDeviceKeys(v, move)]))
}

/** `values` with the fields of type `named` moved, one that says "any" as it is; the same object when none is. */
const inFields = <T extends Readonly<Record<string, unknown>> | undefined>(values: T, fields: readonly { readonly id: string; readonly type: string; readonly any?: number }[], named: Named, move: Move): T => {
  const own = fields.filter((f) => f.type === named && typeof values?.[f.id] === 'number' && values[f.id] !== f.any)
  return own.length === 0 ? values : { ...values, ...Object.fromEntries(own.map((f) => [f.id, move(values![f.id] as number)])) }
}

const inBlock = (block: BlockInstance, named: Named, move: Move): BlockInstance => {
  const type = blockCatalog().get(block.type)
  const values = inFields(block.values, [...(type?.fields ?? []), ...((type && variantOf(type, block.variant)?.fields) ?? [])], named, move)
  return values === block.values ? block : { ...block, values: values! }
}

const inSteps = (part: BoardPart, change: (step: Step) => Step): BoardPart => ({
  ...part,
  actions: part.actions.map((a) => ({ ...a, steps: a.steps.map(change) })),
  boardDefaults: part.boardDefaults.map((b) => ({ ...b, steps: b.steps.map(change) })),
  devices: part.devices.map((d) => (d.defaults ? { ...d, defaults: d.defaults.map(change) } : d)),
})

const inPolicy = (step: Step, move: Move): Step => {
  const actions = policyActions(step)
  return actions && step.kind === 'device' ? { ...step, args: { ...step.args, actions: actions.map((id) => (id === 0 ? id : move(id))) } } : step
}

/** The part with every mention of a thing of kind `named` moved; the things themselves keep their ids. */
export const moveNamed = <T extends BoardPart>(part: T, named: Named, move: Move): T => {
  const moved: T = { ...part, program: { ...part.program, blocks: part.program.blocks.map((b) => inBlock(b, named, move)) } }
  if (named === 'action') return { ...moved, ...inSteps(moved, (step) => inPolicy(step, move)) }
  if (named !== 'device') return moved
  const keyed: T = { ...moved, ...Object.fromEntries(DEVICE_PARTS.filter((key) => moved[key] !== undefined).map((key) => [key, underDeviceKeys(moved[key], move)])) }
  const types = bundledServiceCatalog().devices
  return {
    ...keyed,
    devices: keyed.devices.map((d) => {
      const config = inFields<FieldValues | undefined>(d.config, types.get(d.type)?.config?.fields ?? [], 'device', move)
      return config === d.config ? d : { ...d, config: config! }
    }),
    settings: { ...keyed.settings, tables: Object.fromEntries(Object.entries(keyed.settings.tables).map(([key, rows]) => [key, rows.map((r) => ({ ...r, target: move(r.target) }))])) },
  }
}

/** The ids of kind `named` the part mentions. */
export const namedIds = (part: BoardPart, named: Named): ReadonlySet<number> => {
  const ids = new Set<number>()
  moveNamed(part, named, (id) => { ids.add(id); return id })
  return ids
}

/**
 * An id of `from`..`to` for a new thing: the first that nothing has (`taken`) nor still names (`named`); with none left,
 * the first that nothing has.
 */
export const freshId = (from: number, to: number, taken: ReadonlySet<number>, named: ReadonlySet<number>): number | undefined => {
  let spare: number | undefined
  for (let id = from; id <= to; id++) {
    if (taken.has(id)) continue
    if (!named.has(id)) return id
    spare ??= id
  }
  return spare
}

/**
 * Whether something names a variable or a block by its id: a block, a chip on the canvas, a widget of the remote, a
 * value on a screen of this board or of another one.
 */
export const mentions = (view: Pick<BoardView, 'program' | 'canvas' | 'screens' | 'remote' | 'boards'>): ((id: string) => boolean) => {
  const text = JSON.stringify([view.program, view.canvas, view.screens, view.remote, view.boards.map((b) => b.part.screens)])
  return (id) => text.includes(JSON.stringify(id))
}
