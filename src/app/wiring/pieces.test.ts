import { describe, expect, it } from 'vitest'
import { plugSvg } from './pieces'

const at = [{ x: 10, y: 20 }, { x: 17.3, y: 20 }]

describe('the plug of a cable', () => {
  it('of an XT60 goes in from above: a sleeve on each contact, over the ends of the leads', () => {
    const { sleeves } = plugSvg({ shape: 'xt60', side: 'bottom', at })!
    expect([...sleeves!.matchAll(/translate\((\S+) (\S+)\)/g)].map((m) => [Number(m[1]), Number(m[2])])).toEqual(at.map((p) => [p.x, p.y]))
    // The plus is red, the ground black.
    expect(sleeves!.indexOf('part-red')).toBeLessThan(sleeves!.indexOf('part-black'))
  })
  it('of a USB socket is beside the board; bare leads have none', () => {
    expect(plugSvg({ shape: 'usb_c', side: 'bottom', at: [at[0]!] })).toEqual({ svg: expect.any(String) })
    expect(plugSvg({ shape: 'screw', side: 'bottom', at })).toBeUndefined()
  })
})
