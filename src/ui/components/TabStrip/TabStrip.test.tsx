import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TabStrip } from './TabStrip'

const none = () => undefined

describe('the tabs', () => {
  it('mark one with something wrong, on whatever board it is', () => {
    const drawn = renderToStaticMarkup(<TabStrip label="Open" value="a" onChange={none} onClose={none} tabs={[
      { id: 'a', name: 'Rover' },
      { id: 'b', name: 'Arm', tone: 'other', alert: true },
    ]} />)
    const classes = [...drawn.matchAll(/class="(tab-strip-tab[^"]*)"/g)].map((m) => m[1]!.split(/\s+/).filter(Boolean))
    expect(classes).toEqual([['tab-strip-tab', 'is-on'], ['tab-strip-tab', 'is-other', 'is-alert']])
  })
})
