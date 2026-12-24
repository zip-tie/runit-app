import { describe, expect, it } from 'vitest'
import { storedLabel } from './TemplateEditor'
import type { TextTemplate } from './screenBindings'

describe('what the project keeps of a label', () => {
  it('has the same list of slots on every render of a plain text, so the editor does not start over', () => {
    expect(storedLabel('Hello', undefined)).toEqual({ text: 'Hello', slots: [], mode: 'latest' })
    expect(storedLabel('Hello', undefined).slots).toBe(storedLabel('Hello again', undefined).slots)
  })

  it("is the template's text, slots and mode while it shows a value", () => {
    const template: TextTemplate = { text: '{0} V', slots: [{ source: { kind: 'variable', id: 'var1' } }], mode: 'every' }
    expect(storedLabel('Hello', template)).toEqual(template)
    expect(storedLabel('Hello', template).slots).toBe(template.slots)
  })
})
