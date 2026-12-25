import { describe, expect, it } from 'vitest'
import { bundledEnums } from '@backend'
import { createEngine } from '@engine'
import type { Project } from '@engine'
import { canPause, compileChecked, isEdited, isStale, SafeStops, statusRuns } from './useVm'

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

  it('compiles a program with every enable output, and refuses one with a mistake of its own or of the project', () => {
    const engine = createEngine()
    const program: Project = { variables: [], blocks: [] }
    expect(compileChecked(engine, program).ok).toBe(true)
    const warning = { severity: 'warning', code: 'w', message: 'Only a warning.', where: { kind: 'program' } } as const
    expect(compileChecked(engine, program, [warning]).ok).toBe(true)
    const mistake = { severity: 'error', code: 'e', message: 'This channel is gone.', where: { kind: 'program' } } as const
    expect(() => compileChecked(engine, program, [warning, mistake])).toThrow('The program has 1 mistake, fix it first: This channel is gone.')
  })

  it('ends what is under way with a safe stop, and nothing begun after it', () => {
    const stops = new SafeStops()
    const load = stops.begin()
    expect(load.proceed).not.toThrow()
    stops.stop()
    expect(load.stopped()).toBe(true)
    expect(load.proceed).toThrow()
    expect(stops.begin().proceed).not.toThrow()
  })

  it('pauses only a program that runs on its own: a stepped one waits by itself', () => {
    expect([canPause('continuous'), canPause('loop'), canPause('step'), canPause(undefined)]).toEqual([true, false, false, false])
  })

  it('tells the program on the board from the one of the project', () => {
    const [before, after]: Project[] = [{ variables: [], blocks: [] }, { variables: [], blocks: [] }]
    const now = { program: after!, bindingsKey: 'a' }
    expect(isStale(now, now, before)).toBe(false)
    expect(isStale(now, { program: before!, bindingsKey: 'a' }, after)).toBe(true)
    expect(isStale(now, { program: after!, bindingsKey: 'b' }, after)).toBe(true)
    // Nothing loaded by this session (the board restarted): it runs what was written to it.
    expect(isStale(now, undefined, after)).toBe(false)
    expect(isStale(now, undefined, before)).toBe(true)
    expect(isStale(now, undefined, undefined)).toBe(false)
  })

  it('tells an edit of the program that was loaded, not of the screens it sets', () => {
    const [before, after]: Project[] = [{ variables: [], blocks: [] }, { variables: [], blocks: [] }]
    expect(isEdited(before!, { program: before! })).toBe(false)
    expect(isEdited(after!, { program: before! })).toBe(true)
    // Nothing is loaded, or it is on its way.
    expect(isEdited(after!, undefined)).toBe(false)
  })
})
