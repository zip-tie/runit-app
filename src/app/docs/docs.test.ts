import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain module of the build tools, without types
import { docsOf } from '../../../tools/sync-docs.mjs'
import { search } from '../library/search'
import { docsIndex, driverAt, driverText, isEmptyPage, linkOf, pageHtml, pathTo, placeOf, visited } from './docs'
import type { Docs } from './docs'
import { docsDocument, readDocsMessage } from './docsDocument'

const page = (main: string) => `<!DOCTYPE html>\n<html><body>\n<main>${main}</main>\n</body></html>`
const files = {
  'tree.js': "(() => {\n  const TREE = {\n    title: 'runIT',\n    href: 'index.html',\n    children: [\n      { title: 'Sensors', href: 'firmware/sensors.html', note: 'what <they> do', children: [\n        { title: 'Climate', href: 'firmware/sensors.html#climate' },\n      ] },\n      { title: 'vm', href: 'firmware/vm.html' },\n    ],\n  }\n\n  const ROOT = 1\n})()",
  'search-index.js': 'globalThis.DOCS_INDEX = [\n["firmware/sensors.html", ["Sensors", "", "They measure."], ["Climate sensor", "climate", "Humidity of the air."]],\n["firmware/vm.html", ["vm", "", ""]],\n]',
  'docs.css': ':root { --text: red; }',
  'code.js': '/* code */',
  'follow.js': '/* follow */',
  'block-models.js': '/* models */',
  'block-sim.js': '/* sim */',
  'block-scenes.js': '/* scenes */',
  'firmware/block-timer.html': page('<h1>Timer</h1>\n<figure class="sim" data-block="timer"></figure>\n<!-- block timer -->x<!-- /block -->'),
  'index.html': page('<h1>All</h1><div id="map"></div>'),
  'firmware/vm.html': page('<h1>vm</h1><p class="empty">Not written yet.</p>'),
  'firmware/contract-sensor.html': page('<h1>Sensor</h1>\n<h2 id="use">Use</h2>\n<!-- commands SENSOR -->x<!-- /commands -->'),
  'firmware/sensors.html': page([
    '<h1>Sensors</h1><svg><defs><marker id="tip"/></defs></svg>', '<h2 id="climate">Climate sensor</h2>', '<p>It sleeps.</p><svg><path marker-end="url(#tip)"/></svg>',
    '<!-- guide bme280 -->', '<details class="ref"><summary>Wiring</summary></details>', '<!-- /guide -->',
    '<details class="ref"><summary>Settings</summary>', '<!-- driver bme280 -->', '<p>I2C</p>', '<!-- /driver -->', '</details>', '<p>After.</p>',
    '<h2 id="both">Both</h2>', '<!-- driver dht22 dht11 -->', '<!-- /driver -->',
  ].join('\n')),
}
const docs: Docs = docsOf(files)

describe('the docs put together', () => {
  it('have the tree, the pages, and where each driver, contract and block is', () => {
    expect(docs.tree.children?.map((n) => n.title)).toEqual(['Sensors', 'vm'])
    expect(Object.keys(docs.pages)).toHaveLength(5)
    expect(docs.drivers).toEqual({ bme280: { page: 'firmware/sensors.html', id: 'climate' }, dht22: { page: 'firmware/sensors.html', id: 'both' }, dht11: { page: 'firmware/sensors.html', id: 'both' } })
    expect(docs.blocks).toEqual({ timer: { page: 'firmware/block-timer.html' } })
    expect(docs.contracts).toEqual({ SENSOR: { page: 'firmware/contract-sensor.html', id: 'use' } })
  })

  it('stop at a page or a tree that is not as they know it', () => {
    expect(() => docsOf({ ...files, 'a.html': '<p>' })).toThrow('a.html has no <main>')
    expect(() => docsOf({ ...files, 'tree.js': '' })).toThrow('no TREE')
  })
})

describe('a place in the docs', () => {
  it('is what a link of a page leads to', () => {
    const to = (href: string) => linkOf(docs, 'firmware/sensors.html', href)
    expect(to('#climate')).toEqual({ page: 'firmware/sensors.html', id: 'climate' })
    expect(to('vm.html')).toEqual({ page: 'firmware/vm.html' })
    expect(to('../index.html')).toEqual({ page: 'index.html' })
    expect(to('https://a.org/x')).toBe('https://a.org/x')
    expect([to('gone.html'), to('javascript:1'), to('file:///c:/x')]).toEqual([undefined, undefined, undefined])
  })

  it('is a device where one driver alone is described', () => {
    expect(driverAt(docs, placeOf('firmware/sensors.html#climate'))).toBe('bme280')
    expect([driverAt(docs, placeOf('firmware/sensors.html#both')), driverAt(docs, placeOf('firmware/sensors.html'))]).toEqual([undefined, undefined])
  })

  it('has its way down the tree, that of its page for a heading the tree does not have', () => {
    const titles = (href: string) => pathTo(docs.tree, placeOf(href)).map((n) => n.title)
    expect(titles('firmware/sensors.html#climate')).toEqual(['runIT', 'Sensors', 'Climate'])
    expect(titles('firmware/sensors.html#both')).toEqual(['runIT', 'Sensors'])
    expect(titles('gone.html')).toEqual([])
  })
})

describe('a page', () => {
  it('gives the text of one driver, its settings apart, with the arrow heads it uses', () => {
    const { about, reference } = driverText(docs, 'bme280')!
    expect(about).toContain('It sleeps.')
    expect(about).toContain('After.')
    expect(about).toContain('<marker id="tip"/>')
    expect(about).not.toMatch(/Climate sensor|Wiring|Settings|Both/)
    expect(reference).toMatch(/^<details class="ref">[\s\S]*I2C[\s\S]*<\/details>$/)
    expect(driverText(docs, 'servo')).toBeUndefined()
  })

  it('that is not written yet is known, and the first one gets its map', () => {
    expect([isEmptyPage(docs, 'firmware/vm.html'), isEmptyPage(docs, 'firmware/sensors.html')]).toEqual([true, false])
    expect(pageHtml(docs, 'index.html')).toContain('<a href="firmware/sensors.html#climate">Climate</a>')
    expect(pageHtml(docs, 'index.html')).toContain('what &#60;they&#62; do')
  })
})

describe('the search', () => {
  it('finds a part by its heading before one by its text', () => {
    const index = docsIndex(docs.index)
    expect(search(index, 'climate').items[0]).toMatchObject({ page: 'firmware/sensors.html', id: 'climate', pageTitle: 'Sensors' })
    expect(search(index, 'measure').items[0]).toMatchObject({ title: 'Sensors' })
  })
})

describe('the frame of a page', () => {
  it('loads nothing and has the scripts of the docs', () => {
    const html = docsDocument(docs, '<p>Hi</p>', { look: 'theme-light accent-blue' })
    expect(html).toContain('<html class="theme-light accent-blue">')
    expect(html).toContain("default-src 'none'")
    expect(html).toContain('/* follow */')
    expect(html).toContain('<main><p>Hi</p></main>')
  })

  it('has what runs a simulation only where there is one', () => {
    expect(docsDocument(docs, docs.pages['firmware/block-timer.html']!, { look: '' })).toMatch(/models[\s\S]*sim[\s\S]*scenes/)
    expect(docsDocument(docs, docs.pages['firmware/sensors.html']!, { look: '' })).not.toContain('/* sim */')
  })

  it('may only say its height and a link', () => {
    expect(readDocsMessage({ height: 12.2 })).toEqual({ height: 13 })
    expect(readDocsMessage({ link: 'vm.html' })).toEqual({ link: 'vm.html' })
    expect(readDocsMessage({ chord: 'Ctrl+F' })).toEqual({ chord: 'Ctrl+F' })
    expect([readDocsMessage({ link: 3 }), readDocsMessage({ height: -1 }), readDocsMessage('x'), readDocsMessage(null)]).toEqual([undefined, undefined, undefined, undefined])
  })
})

describe('the places the user has been to', () => {
  const [start, chapter, device] = [{ page: 'index.html' }, { page: 'firmware/sensors.html' }, { page: 'firmware/sensors.html', id: 'climate' }]

  it('grow by the new one, and what was ahead is dropped', () => {
    expect(visited({ places: [start, device], now: 0 }, chapter)).toEqual({ places: [start, chapter], now: 1 })
    expect(visited({ places: [start], now: 0 }, { ...start })).toEqual({ places: [start], now: 0 })
  })

  it('have the device whose page the user left before it, once', () => {
    expect(visited({ places: [start], now: 0 }, chapter, device)).toEqual({ places: [start, device, chapter], now: 2 })
    expect(visited({ places: [start, device], now: 1 }, chapter, { ...device })).toEqual({ places: [start, device, chapter], now: 2 })
  })
})
