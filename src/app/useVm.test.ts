import { describe, expect, it } from 'vitest'
import { bundledEnums } from '@backend'
import { statusRuns } from './useVm'

describe('useVm helpers', () => {
  it('classifies VM run modes via statusRuns() from published enums', () => {
    const members = bundledEnums().vm_run_mode_e?.members ?? []
    expect(members.length).toBeGreaterThan(0)

    const runningNames = new Set(['VM_RUN_RUNNING', 'VM_RUN_SCAN', 'VM_RUN_STEP', 'VM_RUN_BLOCK', 'VM_RUN_BLOCK_STEP'])
    for (const m of members) {
      expect(statusRuns({ mode: m.value }), m.name).toBe(runningNames.has(m.name))
    }
    expect(statusRuns(undefined)).toBe(false)
    expect(statusRuns({ mode: 9999 })).toBe(false)
  })
})
