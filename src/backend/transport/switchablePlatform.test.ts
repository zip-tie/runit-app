import { describe, expect, it } from 'vitest'
import { SwitchablePlatform } from './switchablePlatform'
import type { BlePlatform } from './types'

describe('SwitchablePlatform', () => {
  it('is what the transport chosen now is', () => {
    const real = { available: false } as BlePlatform
    const platform = new SwitchablePlatform({ ble: real, mqtt: real, sim: { available: true, simulated: true } as BlePlatform })
    expect([platform.available, platform.simulated]).toEqual([false, false])
    platform.setMode('sim')
    expect([platform.available, platform.simulated]).toEqual([true, true])
  })
})
