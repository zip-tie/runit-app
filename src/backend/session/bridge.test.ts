import { expect, it } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog } from '../definitions'
import type { Request } from '../protocol/frame'
import { bridgeUartProvider, ProxyPlatform, REMOTE_BOARD } from './bridge'
import type { CommandOptions } from './commands'
import { RunitLink } from './link'

const SLAVE = 2
const WIRE = { uart: 1, tx: 17, rx: 18, baud: 115200 }

it("takes the longest answer of the other board, longer than the longest frame that can be forwarded to it", async () => {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const sessionKey = catalog.service('SESSION').key
  const forwardOp = catalog.command(catalog.service('SESSION'), 'FORWARD').op
  const longest = new Uint8Array(defs.frameMax - defs.frameHead).fill(7)
  // PEERS of the main board, and of the one behind it: [count] and a row, [provider][open][peer][safety][build u32][deadman u16][role]
  const peers = Uint8Array.of(1, bridgeUartProvider(WIRE.uart), 1, SLAVE, 0, 4, 3, 2, 1, 0, 0, 1)
  const master = {
    state: 'connected',
    defs,
    catalog,
    session: { bootId: 1 },
    onStatus: () => () => undefined,
    onStream: () => () => undefined,
    request: async ({ key, body }: Request, _options?: CommandOptions) => {
      // FORWARD: [dir][op][board][the request: key ...]
      const forwarded = key === sessionKey && body[1] === forwardOp ? body[3] : undefined
      return forwarded === undefined || forwarded === sessionKey ? peers : longest
    },
  } as unknown as RunitLink
  const link = new RunitLink(new ProxyPlatform(master, () => ({ kind: 'uart', wire: WIRE })), {
    defs: { ...defs, frameMax: defs.frameMax - 4 }, // as useRemotes: room for FORWARD's head
    reconnect: false,
    timeoutMs: 100,
  })
  await link.connect(REMOTE_BOARD)

  const answer = await link.request({ key: 99, body: Uint8Array.of(0) })

  expect(answer).toEqual(longest)
  await link.disconnect()
})
