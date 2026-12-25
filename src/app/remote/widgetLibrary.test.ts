import { describe, expect, it } from 'vitest'
import { bundledWidgetFiles, choiceAt, choicesOf, markupProblem, readWidget, widgetLibrary } from './widgetLibrary'

const LAMP = {
  schemaVersion: 1, kind: 'remote-widget', id: 'lamp', label: 'Lamp', icon: 'lightbulb', help: 'a lamp', size: { w: 2, h: 2, minW: 1, minH: 1 },
  channels: [{ id: 'on', label: 'On', dir: 'show', kind: 'flag' }], props: [], html: '<div class="lamp" data-text="on"></div>', css: '',
}
const errorOf = (json: unknown) => { const read = readWidget(json); return read.ok ? undefined : read.error }

describe('the widget library', () => {
  it('reads every widget the app ships with', () => {
    const { widgets, problems } = widgetLibrary(bundledWidgetFiles)
    expect(problems).toEqual([])
    expect([...widgets.keys()].sort()).toEqual(['button', 'chart', 'choice', 'gauge', 'input', 'joystick', 'label', 'lamp', 'slider', 'switch', 'value', 'vslider'])
  })

  it('lets a later file take the place of one with its id, and names a file that is none', () => {
    const { widgets, problems } = widgetLibrary([{ source: 'a', json: LAMP }, { source: 'b', json: { ...LAMP, label: 'Mine' } }, { source: 'c', json: {} }])
    expect(widgets.get('lamp')?.label).toBe('Mine')
    expect(problems).toEqual(['c: it is not a remote widget.'])
  })

  it('refuses HTML that could run or load something', () => {
    for (const html of ['<script>x</script>', '<div onclick="x"></div>', '<img src="x">', '<a href="x">y</a>', '<div style="x"></div>', '<div class=x></div>', '<!-- x -->', '<div', '<iframe></iframe>']) {
      expect(markupProblem(html), html).toBeDefined()
    }
    expect(markupProblem('<div class="a"><span data-text="on"></span> text</div>')).toBeUndefined()
  })

  it('refuses CSS that loads something', () => {
    expect(errorOf({ ...LAMP, css: 'div { background: url(http://x) }' })).toMatch(/CSS/)
    expect(errorOf({ ...LAMP, css: '@import "x";' })).toMatch(/CSS/)
    expect(errorOf({ ...LAMP, css: 'div { background: u\\72l(x) }' })).toMatch(/CSS/)
  })

  it('refuses an attribute or a spring that names what the widget does not have', () => {
    expect(errorOf({ ...LAMP, html: '<div data-text="off"></div>' })).toMatch(/names off/)
    expect(errorOf({ ...LAMP, channels: [{ id: 'on', label: 'On', dir: 'control', kind: 'flag', spring: 'back' }] })).toMatch(/spring/)
  })
  it('takes a field only for a control of a text, a list only with its prop', () => {
    const field = (html: string, more: object = {}) => ({ ...LAMP, channels: [{ id: 'v', label: 'V', dir: 'control', kind: 'text' }], html, ...more })
    const list = { props: [{ id: 'list', label: 'List', type: 'text', default: 'A=1' }] }
    expect([field('<div data-entry="v"></div>'), field('<div data-choice="v:list"></div>', list)].map(errorOf)).toEqual([undefined, undefined])
    expect(errorOf(field('<div data-choice="v:other"></div>', list))).toMatch(/list/)
    expect(errorOf({ ...LAMP, html: '<div data-entry="on"></div>' })).toMatch(/no control/)
    expect(errorOf({ ...LAMP, html: '<input>' })).toMatch(/<input>/)
  })
})

describe('a list of choices', () => {
  const list = choicesOf('Off=0, Half = 0.5,7 , a=b=3,,=9')

  it('has names for its values', () => {
    expect(list).toEqual([{ name: 'Off', value: '0' }, { name: 'Half', value: '0.5' }, { name: '7', value: '7' }, { name: 'a=b', value: '3' }, { name: '9', value: '9' }])
  })

  it('knows the one the board has', () => {
    expect(['0', '0.50000', '7', '1', '', 'x'].map((text) => choiceAt(list, text))).toEqual([0, 1, 2, -1, -1, -1])
    expect(choiceAt(choicesOf('On=true, Off=false'), 'false')).toBe(1)
    expect(choiceAt(choicesOf('Third=0.333333'), '0.33333')).toBe(0)
  })
})
