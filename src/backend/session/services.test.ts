import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog } from '../definitions'
import { readDeviceFrame } from '../../test/storedFrames'
import { requestFrame } from '../protocol/frame'
import type { Request } from '../protocol/frame'
import type { RunitLink } from './link'
import { DEVICE_AWAY, Services } from './services'

const ALIAS = 20
const AWAY = 21
const REAL = 4

describe('a command to a device', () => {
  const catalog = bundledServiceCatalog()

  /** A board that answers nothing and keeps which device each command was for. */
  const makeBoard = () => {
    const asked: number[] = []
    const link = {
      state: 'connected',
      defs: bundledLinkDefinitions(),
      catalog,
      request: async (request: Request) => {
        asked.push(readDeviceFrame(catalog, requestFrame(request))!.device)
        return new Uint8Array(0)
      },
    } as unknown as RunitLink
    return { link, asked }
  }

  it("goes to the board the device is on, an alias's too, and never over an alias of a board out of reach", async () => {
    const here = makeBoard()
    const there = makeBoard()
    here.link.deviceRoute = (device) => (device === ALIAS ? { link: there.link, device: REAL } : device === AWAY ? undefined : { link: here.link, device })
    const services = new Services(here.link)

    await services.device(3, 'DEVICE', 'SUSPEND')
    await services.device(ALIAS, 'DEVICE', 'SUSPEND')
    await expect(services.device(AWAY, 'DEVICE', 'SUSPEND')).rejects.toThrow(DEVICE_AWAY)
    expect([here.asked, there.asked]).toEqual([[3], [REAL]])

    await services.deviceHere(ALIAS, 'DEVICE', 'REMOVE') // the alias itself
    expect(here.asked).toEqual([3, ALIAS])
  })

  it('stays on the board while the app says nothing of other boards', async () => {
    const { link, asked } = makeBoard()
    await new Services(link).device(ALIAS, 'DEVICE', 'SUSPEND')
    expect(asked).toEqual([ALIAS])
  })
})
