import { describe, expect, it, vi } from 'vitest'
import { hostOf, pagesStore } from './pages'
// @ts-expect-error: a plain module of the desktop shell, without types
import { isWebAddress, shownHeaders } from '../../../electron/pages.mjs'

vi.mock('electron', () => ({ ipcMain: {}, session: {}, shell: {} }))

const three = () => {
  const store = pagesStore()
  for (const name of ['a', 'b', 'c']) store.open(`https://${name}.org/`)
  return store
}
const shown = (store: ReturnType<typeof pagesStore>) => store.state().open.find((p) => p.id === store.state().shown)?.title

describe('the pages open in the app', () => {
  it('has one tab an address, and shows the one opened last', () => {
    const store = three()
    store.open('https://a.org/')
    expect(store.state().open.map((p) => p.title)).toEqual(['a.org', 'b.org', 'c.org'])
    expect(shown(store)).toBe('a.org')
  })

  it('shows the neighbour of a closed tab, and the app after the last one', () => {
    const store = three()
    store.show(store.state().open[1]!.id)
    store.close()
    expect(shown(store)).toBe('c.org')
    store.close()
    expect(shown(store)).toBe('a.org')
    store.close()
    expect(store.state()).toEqual({ open: [] })
  })

  it('stays where it is when another tab is closed', () => {
    const store = three()
    store.close(store.state().open[0]!.id)
    expect(shown(store)).toBe('c.org')
    store.show(undefined)
    store.close(store.state().open[0]!.id)
    expect(store.state().shown).toBeUndefined()
  })

  it('keeps what a page says of itself, and the page shown', () => {
    const store = three()
    store.describe(store.state().open[0]!.id, 'Site A')
    expect(store.state().open.map((p) => p.about)).toEqual(['Site A', undefined, undefined])
    expect(shown(store)).toBe('c.org')
  })

  it('names a page by its site', () => {
    expect([hostOf('https://www.ti.com/lit/ds.pdf'), hostOf('nothing')]).toEqual(['ti.com', 'nothing'])
  })
})

describe('what the desktop app lets in', () => {
  it('is addresses of the web', () => {
    expect(['https://a.org', 'http://a.org', 'file:///c:/x', 'javascript:1', undefined].map(isWebAddress)).toEqual([true, true, false, false, false])
  })

  it('shows a PDF its server wants saved, and leaves other files alone', () => {
    expect(shownHeaders({ 'Content-Type': ['application/pdf'], 'Content-Disposition': ['attachment'], ETag: ['1'] })).toEqual({ 'Content-Type': ['application/pdf'], ETag: ['1'] })
    expect(shownHeaders({ 'content-type': ['application/zip'], 'content-disposition': ['attachment'] })).toBeUndefined()
    expect(shownHeaders({ 'content-type': ['application/pdf'] })).toBeUndefined()
  })
})
