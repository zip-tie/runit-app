import { describe, expect, it, vi } from 'vitest'
import type { RemoteTarget } from '@backend'
import { FakeBoard } from '../../test/fakeBoard'
import { PROJECT_TAG_RECORD_ID, readProjectTag } from '../devices/boardSync'
import type { ProjectTag } from '../devices/boardSync'
import { emptyPart, emptyProject, renumberBoard } from '../project/projectFile'
import type { BoardLink, BoardPart, ProjectBoard, ProjectFile } from '../project/projectFile'
import { linkKey } from '../linkedBoards/linkedBoards'
import { withLinkEnd } from './boards'
import { meetLinked, meetOwn } from './meet'
import type { LinkedPlace, MeetContext } from './meet'
import { projectFromTag, viewOnFound } from './useConnectedBoard'

const B = 'AA:00:00:00:00:02'
const board = (id: number, name: string, more: Partial<Omit<ProjectBoard, 'id' | 'name'>> = {}): ProjectBoard => ({ id, name, part: emptyPart(), ...more })
const uart: RemoteTarget & { kind: 'uart' } = { kind: 'uart', wire: { uart: 1, tx: 17, rx: 18, baud: 115200 } }
const radio: RemoteTarget & { kind: 'ble' } = { kind: 'ble', link: { addr: B, addrType: 1 } }
const met = { knownDevices: [{ id: 1, type: 'gpio', name: 'GPIO' }] }

const tagged = (fake: FakeBoard, tag: ProjectTag): FakeBoard => {
  fake.keep(PROJECT_TAG_RECORD_ID, [new TextEncoder().encode(JSON.stringify(tag))])
  return fake
}

/** The app with project `p1` open, holding `boards`. */
const app = (boards: readonly ProjectBoard[], links: readonly BoardLink[] = [], more: Partial<MeetContext> = {}) => {
  const state = { project: { ...emptyProject('Rover'), boards, links } as ProjectFile, current: 'p1' }
  const ask = vi.fn(async () => true)
  const ctx: MeetContext = {
    catalog: new FakeBoard(0, '').catalog,
    now: () => ({ ...state, editReported: (change) => { state.project = change(state.project) } }),
    renumber: (from, to) => { state.project = renumberBoard(state.project, from, to) },
    ask,
    readProject: () => undefined,
    given: new Map(),
    ...more,
  }
  return { state, ctx, ask, names: () => state.project.boards.map((b) => `${b.id} ${b.name}`) }
}
const own = (fake: FakeBoard, id: number, more: object = {}) => ({ link: fake.link, board: id, linked: false, refused: false, ...more })
const at = (fake: FakeBoard, target: RemoteTarget = uart, present: readonly number[] = [1]): LinkedPlace => ({
  key: target.kind === 'peer' ? `${target.board}/uart:1` : linkKey({ ...target, from: 1 }), target, link: fake.link, present: () => new Set(present),
})

describe('the board the app is connected to', () => {
  it('brings its id, name, address and devices into the project the first time', async () => {
    const fake = new FakeBoard(7, 'pump')
    fake.devices = [{ id: 40, type_id: 0xffff }]
    const { state, ctx, names } = app([board(1, 'Board 1')])
    await meetOwn(ctx, own(fake, 1, { address: B }))
    expect(names()).toEqual(['7 pump'])
    expect(state.project.boards[0]!.ble).toEqual({ addr: B, addrType: 0, name: 'pump' })
    expect(fake.writes).toEqual([])
  })

  it("is given the project's id and name once it is a board the app has met", async () => {
    const fake = new FakeBoard(7, 'runit')
    const { ctx, names } = app([board(3, 'pump', met)])
    await meetOwn(ctx, own(fake, 3))
    expect([fake.id, fake.name]).toEqual([3, 'pump'])
    expect(names()).toEqual(['3 pump'])
  })

  it('is asked about first while its program runs and other boards are linked with it, once', async () => {
    const fake = new FakeBoard(7, 'pump')
    fake.running = true
    const { ctx, ask } = app([board(3, 'pump', met)])
    ask.mockResolvedValue(false)
    await meetOwn(ctx, own(fake, 3, { linked: true }))
    await meetOwn(ctx, own(fake, 3, { linked: true }))
    expect(ask).toHaveBeenCalledTimes(1)
    expect(fake.id).toBe(7)
  })

  it('takes another id when it refuses a linked board that says the same one, and its tag follows', async () => {
    const fake = tagged(new FakeBoard(1, 'pump'), { project: 'p1', name: 'Rover', board: 1 })
    const { ctx, names } = app([board(1, 'pump', met), board(2, 'arm', met)])
    await meetOwn(ctx, own(fake, 1, { refused: true, tag: { project: 'p1', name: 'Rover', board: 1 } }))
    expect(fake.id).toBe(3)
    expect(names()).toEqual(['3 pump', '2 arm'])
    expect(await readProjectTag(fake.link, ctx.catalog)).toEqual({ project: 'p1', name: 'Rover', board: 3 })
  })

  it("holds another project's devices when it runs one: they are not remembered", async () => {
    const { catalog } = new FakeBoard(0, '')
    const type = [...catalog.devices.values()].find((d) => d.id === 'pca9685')!
    const list = async (tag: ProjectTag | undefined) => {
      const fake = new FakeBoard(1, 'pump')
      fake.devices = [{ id: 40, type_id: type.typeId! }]
      const { state, ctx } = app([board(1, 'pump')])
      await meetOwn(ctx, own(fake, 1, tag ? { tag } : {}))
      return state.project.boards[0]!.knownDevices?.map((d) => d.id)
    }
    expect(await list(undefined)).toEqual([40])
    expect(await list({ project: 'other', name: 'Other', board: 1 })).toBeUndefined()
  })
})

describe('a board on a link', () => {
  const link: BoardLink = { ...uart, from: 1 }

  it('the project does not have is added, under the id it says', async () => {
    const fake = new FakeBoard(9, 'arm')
    const { ctx, names, state } = app([board(1, 'pump', met)], [link])
    const read = await meetLinked(ctx, at(fake))
    expect(read?.id).toBe(9)
    expect(names()).toEqual(['1 pump', '9 arm'])
    state.project = withLinkEnd(state.project, linkKey(link), read!.id)
    expect(state.project.links[0]!.to).toBe(9)
  })

  it('that says a taken id is given a free one, and met again when its link opens again', async () => {
    const fake = new FakeBoard(1, 'arm')
    const { ctx, names } = app([board(1, 'pump', met)], [link])
    expect(await meetLinked(ctx, at(fake))).toBeUndefined()
    expect(fake.id).toBe(2)
    expect((await meetLinked(ctx, at(fake)))?.id).toBe(2)
    expect(names()).toEqual(['1 pump', '2 arm'])
  })

  it('is the one its tag names, whatever id it says', async () => {
    const fake = tagged(new FakeBoard(8, 'arm'), { project: 'p1', name: 'Rover', board: 3 })
    const { ctx, names } = app([board(1, 'pump', met), board(2, 'leg', met), board(3, 'arm', met)], [link])
    await meetLinked(ctx, at(fake))
    expect(fake.id).toBe(3)
    expect(names()).toEqual(['1 pump', '2 leg', '3 arm'])
  })

  it('is none of the boards the app reaches already', async () => {
    const fake = new FakeBoard(0, 'leg')
    const { ctx } = app([board(1, 'pump', met), board(2, 'Board 2'), board(3, 'Board 3')], [link])
    expect(await meetLinked(ctx, at(fake, uart, [1, 2]))).toBeUndefined()
    expect(fake.id).toBe(3)
  })

  it('keeps the address it was reached at', async () => {
    const { state, ctx } = app([board(1, 'pump', met)], [{ ...radio, from: 1 }])
    await meetLinked(ctx, at(new FakeBoard(2, 'arm'), radio))
    expect(state.project.boards[1]!.ble).toEqual({ addr: B, addrType: 1, name: 'arm' })
  })

  it('that makes the link itself is the board whose session it is', async () => {
    const { ctx, names } = app([board(1, 'pump', met), board(2, 'arm')], [{ ...uart, from: 2, to: 1 }])
    expect((await meetLinked(ctx, at(new FakeBoard(2, 'arm'), { kind: 'peer', board: 2 })))?.id).toBe(2)
    expect(names()).toEqual(['1 pump', '2 arm'])
  })

  it('brings what it runs of another project while its own part holds nothing', async () => {
    const part: BoardPart = { ...emptyPart(), actions: [{ id: 1, name: 'Go', steps: [] }] }
    const fake = tagged(new FakeBoard(2, 'arm'), { project: 'p2', name: 'Other', board: 5 })
    const { state, ctx } = app([board(1, 'pump', met), board(2, 'arm')], [link], { readProject: (id) => (id === 'p2' ? { ...emptyProject('Other'), boards: [board(5, 'x', { part })] } : undefined) })
    await meetLinked(ctx, at(fake))
    expect(state.project.boards[1]!.part.actions.map((a) => a.name)).toEqual(['Go'])
  })

  it('that drops while it is read changes nothing', async () => {
    const fake = new FakeBoard(9, 'arm')
    const { ctx, names } = app([board(1, 'pump', met)], [link])
    const read = meetLinked(ctx, at(fake))
    fake.drop()
    expect(await read).toBeUndefined()
    expect(names()).toEqual(['1 pump'])
  })
})

describe('the view shown once the connected board is known', () => {
  const link: BoardLink = { ...uart, from: 1, to: 2 }
  it('is its own, but one of a board linked with it stays', () => {
    expect(viewOnFound(3, 1, undefined, false, [link])).toBe(1)
    expect(viewOnFound(2, 1, undefined, false, [link])).toBe(2)
    expect(viewOnFound(1, 2, undefined, false, [link])).toBe(1)
  })
  it('stays when the same board comes back', () => {
    expect(viewOnFound(3, 1, 1, false, [])).toBe(3)
  })
  it('is its own in a project opened for it', () => {
    expect(viewOnFound(2, 1, 1, true, [link])).toBe(1)
  })
})

describe('the project of a tag this app does not have', () => {
  it('has the board under the id the tag names, on the profile it holds', () => {
    const project = projectFromTag({ project: 'p9', name: 'Lamp', board: 4 }, 'own:1')
    expect(project.name).toBe('Lamp')
    expect(project.boards.map((b) => [b.id, b.part.profile])).toEqual([[4, 'own:1']])
  })
})
