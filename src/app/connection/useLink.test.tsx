import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROJECT_MQTT } from '../project/projectFile'
import { useLink } from './useLink'

const start = vi.hoisted(() => vi.fn<(chip?: string) => Promise<void>>())
vi.mock('../desktop', () => ({
  desktop: { sim: { start, stop: async () => undefined, write: async () => undefined, onData: () => () => undefined, onClosed: () => () => undefined } },
}))

const settings = { broker: DEFAULT_PROJECT_MQTT, address: undefined, name: 'runit', setBroker: () => undefined, setAddress: () => undefined }

/** The connection as the app has it while a board with `chip` is shown. */
const shown = (chip: string) => {
  let main!: ReturnType<typeof useLink>
  const App = () => { main = useLink(false, settings, () => chip); return null }
  renderToStaticMarkup(<App />)
  return main
}

describe('the simulated board', () => {
  afterEach(() => { delete (globalThis as { __runitConnection?: unknown }).__runitConnection })

  it('is switched on with the chip of the board shown then', async () => {
    start.mockRejectedValue(new Error('not here'))
    await shown('esp32s3').setTransport('sim')
    await shown('esp32').connect()
    await shown('esp32s3').connect()
    expect(start.mock.calls).toEqual([['esp32'], ['esp32s3']])
  })
})
