import { useCallback, useMemo } from 'react'
import type { RefObject } from 'react'
import type { Point, Viewport } from '@ui/canvas/geometry'
import { bundledServiceCatalog } from '@backend'
import { boardHardware } from '../devices/boardDescriptor'
import type { RemoteBoardContext } from '../devices/devices'
import { storedHardware } from '../devices/useBoardProfile'
import type { ProjectState } from '../project/useProject'
import { deskPlaces, linksOn, minus, rectsOf, settledBoard } from './desk'
import type { DeskBoard, LinkLine } from './desk'
import { bundledParts } from './partLibrary'
import { EMPTY_WIRING } from './projectWiring'
import { sceneOf } from './scene'
import type { WiringState } from './useWiring'

/** The other boards round the one that is worked on, in its measure. */
export interface Desk {
  readonly own: { readonly name: string; readonly place: Point }
  readonly others: readonly (DeskBoard & { readonly at: Point })[]
  readonly links: readonly LinkLine[]
  /** Another board was let go at `to`. */
  readonly move: (board: number, to: Point) => void
  /** Works on another board from here on, with a device of it selected. */
  readonly open: (board: number, device?: number) => void
  /** Where the view is, over the whole desk and in the window: the canvas of each board goes on from there. */
  readonly view: RefObject<Viewport | undefined>
}

/** `on`: the desk is shown, and board `id` is worked on. */
export function useDesk({ on, id, whole, wiring, others, view, open }: {
  on: boolean
  id: number
  whole: ProjectState
  wiring: WiringState
  others: readonly RemoteBoardContext[]
  view: Desk['view']
  open: Desk['open']
}): Desk | undefined {
  const { project, edit } = whole
  const { boards, links, desk: kept } = project
  const { parts, places, wires, loose, cables, ctx } = wiring
  const catalog = bundledServiceCatalog()
  // By its part: an edit of the board that is worked on makes none of the others anew.
  const scenes = useMemo(() => new Map(on ? others.flatMap(({ boardId, board, devices }) => {
    const part = boards.find((b) => b.id === boardId)?.part
    if (!part) return []
    const kind = storedHardware(part.profile, catalog)
    const { models, feeds } = part.wiring ?? EMPTY_WIRING
    return [[boardId, { board, scene: sceneOf({ catalog, board, kind, hardware: boardHardware(kind), devices, parts: bundledParts(), models, feeds }, part.wiring ?? EMPTY_WIRING) }] as const]
  }) : []), [on, others, catalog]) // eslint-disable-line react-hooks/exhaustive-deps -- `others` is made of the boards' parts
  const all = useMemo(() => (on ? boards.flatMap((b): DeskBoard[] => {
    if (b.id === id) return [{ id, name: b.name, board: ctx.board, scene: { parts, places, wires, loose, cables } }]
    const made = scenes.get(b.id)
    return made ? [{ id: b.id, name: b.name, ...made }] : []
  }) : []), [on, boards, id, scenes, ctx.board, parts, places, wires, loose, cables])
  const stand = useMemo(() => deskPlaces(all, kept), [all, kept])
  const move = useCallback((board: number, to: Point) => {
    const own = stand.get(id)!
    const moved = all.find((b) => b.id === board)!
    const taken = all.filter((b) => b.id !== board).flatMap((b) => rectsOf(b.scene, stand.get(b.id)))
    const settled = settledBoard(moved.scene, { x: own.x + to.x, y: own.y + to.y }, taken)
    // Those nobody has moved stay where they were put by themselves.
    edit((p) => ({ ...p, desk: [...stand].map(([b, place]) => ({ board: b, ...(b === board ? settled : place) })) }), 'desk')
  }, [all, stand, id, edit])
  return useMemo(() => {
    const own = all.find((b) => b.id === id)
    if (!own) return undefined
    const place = stand.get(id)!
    const near = new Map([...stand].map(([b, p]) => [b, minus(p, place)]))
    return {
      own: { name: own.name, place }, others: all.filter((b) => b.id !== id).map((b) => ({ ...b, at: near.get(b.id)! })),
      links: linksOn(all, near, links), move, open, view,
    }
  }, [all, stand, id, links, move, open, view])
}
