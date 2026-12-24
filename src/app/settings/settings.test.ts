import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog } from '@backend'
import { settingSections } from './settings'

describe('the settings of the services', () => {
  const problems: string[] = []
  const sections = settingSections(bundledServiceCatalog(), problems)
  const settings = sections.flatMap((s) => [...s.groups, ...s.tables])

  it('are read and written with the same fields, each in a record of its own', () => {
    expect(problems).toEqual([])
    expect(settings.length).toBeGreaterThan(0)
    expect(new Set(settings.map((s) => s.recordId)).size).toBe(settings.length)
  })

  it('leave out what the board keeps itself: its session ID has no record', () => {
    const id = bundledServiceCatalog().service('SESSION')?.commands.get('ID')
    expect(id?.read && id.write).toBeDefined()
    expect(settings.map((s) => s.key)).not.toContain('SESSION.ID')
  })
})
