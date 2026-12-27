import { describe, expect, it } from 'vitest'
import { getRuntimeBundle } from '@backend'
import { guideBody, readGuide } from './guide'
import type { GuideNode } from './guide'

const texts = (nodes: readonly GuideNode[]): string => nodes.map((n) => (typeof n === 'string' ? n : texts(n.children))).join('')

describe('a guide', () => {
  it('is read as a tree, its entities as text', () => {
    expect(readGuide('<h2>Wiring</h2><p class="note">3 &lt; 4 &amp; 1 k&#937;<br>x</p>')).toEqual([
      { tag: 'h2', attributes: {}, children: ['Wiring'] },
      { tag: 'p', attributes: { class: 'note' }, children: ['3 < 4 & 1 kΩ', { tag: 'br', attributes: {}, children: [] }, 'x'] },
    ])
  })

  it('has nothing that runs or loads', () => {
    const nodes = readGuide('<script>alert("</p>")</script><style>p{}</style><p onclick="x()" style="color:red" class="evil note">a<iframe src="https://x"></iframe><b>b</b></p><a href="javascript:x()">c</a><a href="https://runit.dev">d</a>')
    expect(nodes).toEqual([
      { tag: 'p', attributes: { class: 'note' }, children: ['a', 'b'] },
      { tag: 'a', attributes: {}, children: ['c'] },
      { tag: 'a', attributes: { href: 'https://runit.dev' }, children: ['d'] },
    ])
  })

  it('keeps the capitals a drawing needs, and lives with tags that are not closed', () => {
    expect(readGuide('<svg viewbox="0 0 4 4"><rect width="2"/></svg><ul>\n<li>a<li>b</ul>c')).toEqual([
      { tag: 'svg', attributes: { viewBox: '0 0 4 4' }, children: [{ tag: 'rect', attributes: { width: '2' }, children: [] }] },
      { tag: 'ul', attributes: {}, children: [{ tag: 'li', attributes: {}, children: ['a', { tag: 'li', attributes: {}, children: ['b'] }] }] },
      'c',
    ])
  })

  it('of every package the app came with is read whole, without its title', () => {
    for (const [id, html] of Object.entries(getRuntimeBundle().guides)) {
      const body = guideBody(readGuide(html))
      expect(body.some((n) => typeof n !== 'string' && n.tag === 'h1'), id).toBe(false)
      expect(texts(body), id).not.toMatch(/&[a-z]+;|<\w/)
      expect(body.length, id).toBeGreaterThan(5)
    }
  })
})
