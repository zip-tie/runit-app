import { describe, expect, it } from 'vitest'
import { asProfile, emptyProject, parseProject, projectFileName, serializeProject } from './projectFile'

describe('projectFile', () => {
  it('round-trips emptyProject through serializeProject and parseProject', () => {
    const empty = emptyProject('Demo')
    const parsed = parseProject(serializeProject(empty))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.problems).toEqual([])
    expect(parsed.project.name).toBe('Demo')
    expect(parsed.project.devices).toEqual([])
    expect(parsed.project.program).toEqual({ variables: [], blocks: [] })
  })

  it('returns ok: false for malformed JSON or non-runIT objects without throwing', () => {
    expect(parseProject('{not json').ok).toBe(false)
    expect(parseProject(JSON.stringify({ format: 'other', name: 'x' })).ok).toBe(false)
    expect(parseProject('[]').ok).toBe(false)
  })

  it('keeps only static hardware config in asProfile and preserves reference when already clean', () => {
    const full = {
      ...emptyProject('Board'),
      platform: 'esp32s3',
      devices: [{ id: 1, type: 'device_pca9685', name: 'PWM' }],
      pinAliases: [{ device: 0, pin: 2, name: 'LED' }],
      reservedPins: [{ device: 0, pin: 0, label: 'BOOT' }],
      program: { variables: [{ id: 'v1', kind: 'value' as const, name: 'x', type: 'u32' as const, count: 1 }], blocks: [] },
      actions: [{ id: 1, name: 'Test', steps: [] }],
      settings: { values: { system: { foo: 1 } }, tables: {} },
      wifi: { ssid: 'net', password: 'secret' },
      mqtt: { host: '127.0.0.1', port: 1883, wsUrl: 'ws://localhost:9001', username: '', password: '' },
      links: [{ kind: 'uart' as const, wire: { uart: 1, tx: 17, rx: 18, baud: 115200 } }],
      autorun: false,
    }

    const profile = asProfile(full)
    expect(profile.platform).toBe('esp32s3')
    expect(profile.devices).toEqual(full.devices)
    expect(profile.pinAliases).toEqual(full.pinAliases)
    expect(profile.reservedPins).toEqual(full.reservedPins)
    expect(profile.program).toEqual({ variables: [], blocks: [] })
    expect(profile.actions).toEqual([])
    expect(profile.settings).toEqual({ values: {}, tables: {} })
    expect(profile.wifi).toBeUndefined()
    expect(profile.mqtt).toBeUndefined()
    expect(profile.links).toBeUndefined()
    expect(profile.autorun).toBeUndefined()

    expect(asProfile(profile)).toBe(profile)
  })

  it('sanitizes forbidden filename characters in projectFileName', () => {
    expect(projectFileName('My: Bad / Project*?')).toBe('My- Bad - Project-.runit.json')
    expect(projectFileName('   ')).toBe('project.runit.json')
  })
})
