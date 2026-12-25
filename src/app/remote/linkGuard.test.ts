import { describe, expect, it } from 'vitest'
import { LINK_LOSS_MS, LinkGuard } from './linkGuard'

const linkWith = (deadmanMs: number, safety: boolean) => {
  const sent: number[] = []
  const link = {
    session: { deadmanMs, safety } as { deadmanMs: number; safety: boolean } | undefined,
    setDeadman: async (ms: number) => { sent.push(ms); link.session = { deadmanMs: ms, safety: ms > 0 } },
  }
  return { link, sent, guard: new LinkGuard(link) }
}

describe('the board stops when the app falls silent', () => {
  it('while the user drives, and as it was before after it', async () => {
    const own = linkWith(10_000, true)
    await own.guard.on()
    await own.guard.off()
    expect(own.sent).toEqual([LINK_LOSS_MS, 10_000])
  })

  it('and a dead-man that only ends the session is off after it: a stop for silence is not left on', async () => {
    const soft = linkWith(5000, false)
    await soft.guard.on()
    await soft.guard.off()
    expect(soft.sent).toEqual([LINK_LOSS_MS, 0])
  })

  it('and a shorter one of the user stays', async () => {
    const short = linkWith(500, true)
    await short.guard.on()
    await short.guard.off()
    expect(short.sent).toEqual([])
  })

  it('and a drive that starts again at once has it', async () => {
    const { guard, sent } = linkWith(0, false)
    void guard.on()
    void guard.off()
    await guard.on()
    expect(sent).toEqual([LINK_LOSS_MS, 0, LINK_LOSS_MS])
  })

  it('and says when the board refuses, and does nothing for a session that is gone', async () => {
    const { link, guard } = linkWith(0, false)
    await expect(new LinkGuard({ ...link, setDeadman: () => Promise.reject(new Error('refused')) }).on()).rejects.toThrow('refused')
    await guard.on()
    link.session = undefined
    link.setDeadman = () => Promise.reject(new Error('closed'))
    await expect(guard.off()).resolves.toBeUndefined()
  })
})
