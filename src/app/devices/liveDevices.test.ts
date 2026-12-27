import { describe, expect, it } from 'vitest'
import { Services } from '@backend'
import type { DeviceRoute } from '@backend'
import { FakeBoard } from '../../test/fakeBoard'
import { boardView, emptyPart, emptyProject, withPart } from '../project/projectFile'
import type { ProjectDevice, Step } from '../project/projectFile'
import { DEVICE_EVENTS } from './devices'
import { missingAliases, onStarted, onSuspended, readDevices } from './liveDevices'
import type { SuspendedChange } from './liveDevices'

/**
 * Boards A and B, B's view with the ids 1 (its own device), 40 (an alias of device 7 of A) and 41 (of a board out of
 * reach).
 */
const boards = () => {
  const a = new FakeBoard(1, 'a')
  const b = new FakeBoard(2, 'b')
  a.devices = [{ id: 7, type_id: 0x11, suspended: 1 }]
  b.devices = [{ id: 1, type_id: 0x22 }]
  b.deviceRoute = (id): DeviceRoute | undefined => (id === 40 ? { link: a.link, device: 7 } : id === 41 ? undefined : { link: b.link, device: id })
  return { a, b, services: new Services(b.link, b.catalog) }
}

describe('the devices of a view', () => {
  it('are read from the board each is on: an alias needs no alias installed', async () => {
    const { services } = boards()
    const { here, live } = await readDevices(services, [1, 2, 40, 41])
    expect(live.get(1)).toEqual({ state: 'present', typeId: 0x22, suspended: false })
    expect(live.get(2)).toEqual({ state: 'missing' })
    expect(live.get(40)).toEqual({ state: 'present', typeId: 0x11, suspended: true })
    expect(live.get(41)).toEqual({ state: 'away' })
    expect([...here.keys()]).toEqual([1])
  })

  it('are away while their board does not answer, the others read all the same', async () => {
    const { a, services } = boards()
    a.drop()
    const { live } = await readDevices(services, [1, 40])
    expect(live.get(1)?.state).toBe('present')
    expect(live.get(40)).toEqual({ state: 'away' })
  })

  it('are not read at all when this board does not answer', async () => {
    const { b, services } = boards()
    b.drop()
    await expect(readDevices(services, [1])).rejects.toThrow()
  })
})

describe('a device suspended or resumed', () => {
  const follow = () => {
    const at = boards()
    const heard: SuspendedChange[] = []
    const off = onSuspended(at.services, [1, 40, 41], (change) => heard.push(change))
    return { ...at, heard, off }
  }

  it('is heard from its own board, under its id in the view', () => {
    const { a, b, heard } = follow()
    a.publish(DEVICE_EVENTS.suspended, 7)
    b.publish(DEVICE_EVENTS.resumed, 1)
    expect(heard).toEqual([
      { suspended: true, here: false, all: false, ids: [40], source: 7 },
      { suspended: false, here: true, all: false, ids: [1], source: 1 },
    ])
  })

  it("is not one of the view when another board's device has the same id", () => {
    const { a, heard } = follow()
    a.publish(DEVICE_EVENTS.suspended, 1)
    expect(heard.map((c) => c.ids)).toEqual([[]])
  })

  it('is every device of its board in a sweep', () => {
    const { b, heard } = follow()
    b.publish(DEVICE_EVENTS.suspended, b.catalog.allDevices!)
    expect(heard).toMatchObject([{ here: true, all: true }])
  })

  it('is not heard from a third board, nor once nobody follows', () => {
    const { a, heard, off } = follow()
    a.publish(DEVICE_EVENTS.suspended, 7, 9)
    off()
    a.publish(DEVICE_EVENTS.suspended, 7)
    expect(heard).toEqual([])
  })
})

describe('a board that has started', () => {
  it('is heard when it is this one', () => {
    const { a, b, services } = boards()
    let times = 0
    const off = onStarted(services, () => { times++ })
    a.publish('STARTED', a.catalog.allDevices!)
    b.publish('STARTED', b.catalog.allDevices!, 9)
    b.publish(DEVICE_EVENTS.resumed, 1)
    expect(times).toBe(0)
    b.publish('STARTED', b.catalog.allDevices!)
    off()
    b.publish('STARTED', b.catalog.allDevices!)
    expect(times).toBe(1)
  })
})

describe('the aliases a board lacks', () => {
  const alias = (id: number, board: number): ProjectDevice => ({ id, type: 'pca9685', name: `PWM ${id}`, board, remoteId: 5 })
  const step = (device: number): Step => ({ kind: 'device', device, contract: 'IO', command: 'LEVEL', args: { pin: 0, level: 1 } })
  const project = {
    ...withPart(emptyProject(), 1, (part) => ({
      ...part,
      devices: [alias(40, 2), alias(41, 2), alias(42, 2), alias(43, 9)],
      actions: [{ id: 1, name: 'Act', steps: [step(40), step(41), step(43)] }],
    })),
  }
  const view = boardView({ ...project, boards: [...project.boards, { id: 2, name: 'Two', part: emptyPart() }] }, 1)

  it('are those its part uses, of a board of the project, that are not there', () => {
    expect(missingAliases(view, new Map([[40, true]])).map((d) => d.id)).toEqual([41])
  })
})
