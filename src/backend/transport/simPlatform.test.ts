import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions } from '../definitions'
import { fakeSim } from '../sim/testing'
import { SIM_BOARD, SimPlatform } from './simPlatform'
import { wrapFrame } from './streamFraming'

const defs = bundledLinkDefinitions()
const { service, session } = defs.gatt
const FRAME = Uint8Array.from({ length: defs.frameHead + 3 }, (_, i) => i)

const open = async (sim = fakeSim()) => {
  const frames: { characteristic: number; frame: Uint8Array }[] = []
  const closed: string[] = []
  const channel = await new SimPlatform(sim.bridge, defs).open(SIM_BOARD, { service, write: session, notify: [session] }, {
    onFrame: (characteristic, frame) => frames.push({ characteristic, frame }), onDropped: () => undefined, onClosed: (reason) => closed.push(reason),
  })
  return { ...sim, channel, frames, closed }
}

describe('SimPlatform', () => {
  it('switches the board on and carries frames over its console, both ways', async () => {
    const { bridge, channel, frames, got, says } = await open()

    says('console', 'I (5) boot\n')
    says('console', wrapFrame(FRAME))
    says('hardware', wrapFrame(FRAME))
    await channel.write(FRAME)

    expect(bridge.start).toHaveBeenCalledOnce()
    expect(frames).toEqual([{ characteristic: session, frame: FRAME }])
    expect(got).toEqual([{ line: 'console', bytes: wrapFrame(FRAME) }])
  })

  it('says why when the board cannot start', async () => {
    const sim = fakeSim()
    sim.bridge.start.mockRejectedValueOnce(new Error('not built'))

    await expect(open(sim)).rejects.toThrow('not built')
  })

  it('tells that the board went off, and takes no frame after that', async () => {
    const { channel, closed, ends } = await open()

    ends('QEMU ended')

    expect(closed).toEqual(['QEMU ended'])
    await expect(channel.write(FRAME)).rejects.toThrow()
  })

  it('leaves the board on when the channel closes, and hears it no more', async () => {
    const { bridge, channel, closed, frames, says, ends } = await open()

    await channel.close()
    says('console', wrapFrame(FRAME))
    ends('QEMU ended')

    expect(bridge.stop).not.toHaveBeenCalled()
    expect([frames, closed]).toEqual([[], []])
  })

  it('is not there without the desktop app', async () => {
    const platform = new SimPlatform(undefined, defs)

    expect(platform.available).toBe(false)
  })
})
