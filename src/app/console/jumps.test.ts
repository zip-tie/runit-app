import { describe, expect, it, vi } from 'vitest'
import type { DeviceInfo } from '../devices/devices'
import { PROJECT_TAB } from '../project/ProjectTabs'
import { consoleJumps } from './jumps'
import type { JumpTargets } from './jumps'

const device = (id: number, name: string, pins: readonly (readonly [number, string])[] = []) => ({ id, name, pinAliases: new Map(pins) }) as unknown as DeviceInfo

const targets = (change: Partial<JumpTargets> = {}): JumpTargets => ({
  found: () => undefined, tree: [], blocks: [{ id: 'b1' }], blockName: () => 'Counter 1',
  devices: [device(4, 'Relay')], pinName: (_, pin) => `Coil ${pin}`,
  boardName: (board) => (board === 2 ? 'Arm' : undefined), remoteDevice: () => undefined, remoteDevices: () => undefined,
  projectKey: 9, sections: [],
  openVariable: vi.fn(), openBlock: vi.fn(), openDevice: vi.fn(), openRemoteDevice: vi.fn(() => true), openPin: vi.fn(), openTab: vi.fn(),
  ...change,
})

describe('where the console leads', () => {
  it('opens a device, and a pin of it, by the names the project gives them', () => {
    const at = targets()
    const { target } = consoleJumps(at)
    const found = target({ kind: 'device', id: 4 })
    expect(found).toMatchObject({ kind: 'device', name: 'Relay' })
    found?.open?.()
    expect(at.openDevice).toHaveBeenCalledWith({ kind: 'device', id: 4 })
    const pin = target({ kind: 'pin', id: 2, scope: { kind: 'device', id: 4 } })
    expect(pin).toMatchObject({ name: 'Relay', detail: 'Coil 2' })
    pin?.open?.()
    expect(at.openPin).toHaveBeenCalledWith(4, 2)
    expect(target({ kind: 'device', id: 5 })).toBeUndefined()
  })

  it("opens another board's device on that board, else its alias on this one", () => {
    const alias = device(40, 'Arm: Servo')
    const ref = { kind: 'device', id: 7, scope: { kind: 'board', id: 2 } } as const
    const there = targets({ remoteDevice: () => ({ name: 'Servo', alias }) })
    const found = consoleJumps(there).target(ref)
    expect(found?.name).toBe('Arm: Servo')
    found?.open?.()
    expect(there.openRemoteDevice).toHaveBeenCalledWith(2, 7)
    expect(there.openDevice).not.toHaveBeenCalled()
    const gone = targets({ remoteDevice: () => ({ name: 'Servo', alias }), openRemoteDevice: () => false })
    consoleJumps(gone).target(ref)?.open?.()
    expect(gone.openDevice).toHaveBeenCalledWith({ kind: 'device', id: 40 })
  })

  it('opens the block of the program and the project page, and leaves what is gone as text', () => {
    const at = targets({ found: () => ({ kind: 'block', block: 'b1' }) })
    const block = consoleJumps(at).target({ kind: 'object', id: 1 })
    expect(block?.name).toBe('Counter 1')
    block?.open?.()
    expect(at.openBlock).toHaveBeenCalledWith('b1')
    expect(consoleJumps(targets({ found: () => ({ kind: 'block', block: 'b2' }) })).target({ kind: 'object', id: 1 })).toBeUndefined()
    const page = targets()
    consoleJumps(page).target({ kind: 'router_key', id: 9 })?.open?.()
    expect(page.openTab).toHaveBeenCalledWith(PROJECT_TAB)
  })
})
