import { describe, expect, it } from 'vitest'
import { guideDocument, readGuideMessage, showsPart } from './guideDocument'

describe('the page of a guide', () => {
  it('holds the policy before anything of the package', () => {
    const page = guideDocument('<p>own text</p><script>go()</script>', undefined, '')

    expect(page.indexOf("default-src 'none'")).toBeGreaterThan(0)
    expect(page.indexOf("default-src 'none'")).toBeLessThan(page.indexOf('own text'))
    expect(page).toContain('<body><p>own text</p><script>go()</script></body>')
  })

  it('carries the pictures of the package inside it, and leaves another address as it is', () => {
    const page = guideDocument('<img src="a.png"><img src=\'b.svg\'><img src="https://x/c.png">', { 'a.png': new Uint8Array([1, 2, 3]), 'b.svg': new Uint8Array([60]) }, '')

    expect(page).toContain('src="data:image/png;base64,AQID"')
    expect(page).toContain("src='data:image/svg+xml;base64,PA=='")
    expect(page).toContain('src="https://x/c.png"')
  })

  it('puts the drawing of the part into the figure that asks for it', () => {
    expect(guideDocument('<figure data-part><figcaption>x</figcaption></figure>', undefined, '', '<svg id="part"></svg>')).toContain('<figure data-part><svg id="part"></svg><figcaption>')
    expect(guideDocument('<figure></figure>', undefined, '', '<svg></svg>')).toContain('<figure></figure>')
    expect([showsPart('<figure data-part></figure>'), showsPart('<figure></figure>')]).toEqual([true, false])
  })

  it('starts in the theme of the app', () => {
    expect(guideDocument('', undefined, 'theme-light')).toContain('<html class="theme-light">')
    expect(guideDocument('', undefined, '')).toContain('<html>')
  })

  it('may tell its height or ask for an https link, and nothing else', () => {
    expect(readGuideMessage({ height: 420.2 })).toEqual({ height: 421 })
    expect(readGuideMessage({ height: 1e9 })).toEqual({ height: 20000 })
    expect(readGuideMessage({ open: 'https://example.com/a' })).toEqual({ open: 'https://example.com/a' })
    expect(readGuideMessage({ chord: 'Ctrl+F' })).toEqual({ chord: 'Ctrl+F' })
    for (const data of [null, 'height', { height: -1 }, { height: Number.NaN }, { open: 'javascript:go()' }, { open: 'file:///c' }, { run: 'x' }]) {
      expect(readGuideMessage(data)).toBeUndefined()
    }
  })
})
