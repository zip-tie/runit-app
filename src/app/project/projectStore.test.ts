import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, serializeProject } from './projectFile'
import { openStored, readIndex, readProjectText, writeIndex, writeProjectText } from './projectStore'

/** The browser's storage, with room for `room` characters. */
class FakeStorage {
  readonly items = new Map<string, string>()
  room = Infinity
  get length() { return this.items.size }
  key(i: number) { return [...this.items.keys()][i] ?? null }
  getItem(key: string) { return this.items.get(key) ?? null }
  setItem(key: string, text: string) {
    const others = [...this.items].reduce((sum, [k, v]) => sum + (k === key ? 0 : v.length), 0)
    if (others + text.length > this.room) throw new Error('QuotaExceededError')
    this.items.set(key, text)
  }
  removeItem(key: string) { this.items.delete(key) }
}

describe('projectStore', () => {
  let storage: FakeStorage
  beforeEach(() => {
    storage = new FakeStorage()
    vi.stubGlobal('localStorage', storage)
  })
  const keep = (id: string, changed: number) => {
    writeProjectText(id, serializeProject(emptyProject(`Project ${id}`)))
    return { id, name: `Project ${id}`, changed }
  }

  it('starts with an empty project, and with the open one after that', () => {
    const first = openStored(5)
    expect(first.problem).toBeUndefined()
    expect(first.index.entries).toEqual([{ id: first.index.current, name: 'Untitled', changed: 5 }])
    expect(openStored(9)).toEqual(first)
  })

  it('opens another project when the open one cannot be read, drops none and says so', () => {
    const entries = [keep('a', 1), keep('b', 3), keep('c', 9), keep('d', 2)]
    storage.setItem('runit.project.c', '{ broken')
    storage.setItem('runit.project.d', '{}')
    writeIndex({ current: 'c', entries })
    const start = openStored(10)
    expect(start.project.name).toBe('Project b')
    expect(start.index).toEqual({ current: 'b', entries })
    expect(start.problem).toContain('"Project c"')
    expect(storage.getItem('runit.project.c')).toBe('{ broken')
  })

  it('makes an empty project beside the ones it cannot read when none can be', () => {
    const entries = [keep('a', 1)]
    storage.setItem('runit.project.a', 'x')
    writeIndex({ current: 'a', entries })
    const start = openStored(7)
    expect(start.project).toEqual(emptyProject())
    expect(start.index.entries.map((e) => e.name)).toEqual(['Project a', 'Untitled'])
    expect(start.problem).toContain('"Project a"')
    expect(storage.getItem('runit.project.a')).toBe('x')
  })

  it('finds the projects again when the list is not readable', () => {
    keep('a', 1)
    keep('b', 2)
    storage.setItem('runit.projects', '{')
    const start = openStored(3)
    expect(start.index.entries.map((e) => e.name)).toEqual(['Project a', 'Project b'])
    expect(readIndex()).toEqual(start.index)
  })

  it('tells when the storage is full, and why a project cannot be read', () => {
    keep('a', 1)
    storage.room = 10
    expect(writeProjectText('b', 'a text longer than that')).toBe(false)
    expect(readProjectText('a').ok).toBe(true)
    expect(readProjectText('b')).toEqual({ ok: false, error: 'It is not in the storage of this app.' })
  })
})
