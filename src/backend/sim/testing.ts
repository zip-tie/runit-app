import { vi } from 'vitest'
import type { SimBridge, SimLine } from '../transport/simPlatform'

/** A simulated board's bridge for tests: `says` is what the board sends, `written` what it got, `ends` its end. */
export const fakeSim = () => {
  const data = new Set<(line: SimLine, bytes: Uint8Array) => void>()
  const closed = new Set<(reason: string) => void>()
  const got: { line: SimLine; bytes: Uint8Array }[] = []
  const on = <T>(set: Set<T>, handler: T) => {
    set.add(handler)
    return () => set.delete(handler)
  }
  const bridge = {
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    write: vi.fn(async (line: SimLine, bytes: Uint8Array) => { got.push({ line, bytes }) }),
    onData: (handler: (line: SimLine, bytes: Uint8Array) => void) => on(data, handler),
    onClosed: (handler: (reason: string) => void) => on(closed, handler),
  } satisfies SimBridge
  return {
    bridge,
    got,
    says: (line: SimLine, bytes: Uint8Array | string) => data.forEach((h) => h(line, typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes)),
    ends: (reason: string) => closed.forEach((h) => h(reason)),
    written: (line: SimLine) => got.filter((g) => g.line === line).map((g) => new TextDecoder().decode(g.bytes)).join(''),
  }
}
