import { describe, expect, it } from 'vitest'
import { createEngine } from '../create'

describe('expression language', () => {
  const engine = createEngine()

  it('tokenizes numbers, inputs, operators and parentheses', () => {
    const expr = engine.expression('expr')
    expect(expr).toBeDefined()
    const result = expr!.tokenize('(in0 + 42.5) * in1')
    expect(result.error).toBeUndefined()
    expect(result.tokens.map((t) => [t.kind, t.text])).toEqual([
      ['open', '('],
      ['input', 'in0'],
      ['op', '+'],
      ['number', '42.5'],
      ['close', ')'],
      ['op', '*'],
      ['input', 'in1'],
    ])
  })

  it('reports invalid characters with span during tokenize', () => {
    const expr = engine.expression('expr')!
    const result = expr.tokenize('in0 @ 1')
    expect(result.error).toBeDefined()
    expect(result.error!.from).toBe(4)
    expect(result.error!.to).toBe(5)
  })

  it('compiles and decompiles arithmetic expressions with precedence and parentheses', () => {
    const expr = engine.expression('expr')!
    const compiled = expr.compile('1 + 2 * 3', 0)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    expect(compiled.formula.constants).toEqual([1, 2, 3])
    expect(compiled.formula.depth).toBeGreaterThanOrEqual(2)
    expect(compiled.formula.inputs).toEqual([])
    const back = expr.decompile(expr.state(compiled.formula))
    expect(back).toEqual({ ok: true, text: '1 + 2 * 3' })

    const parens = expr.compile('(1 + 2) * 3', 0)
    expect(parens.ok).toBe(true)
    if (!parens.ok) return
    expect(expr.decompile(expr.state(parens.formula))).toEqual({ ok: true, text: '(1 + 2) * 3' })
  })

  it('compiles wired inputs and functions', () => {
    const expr = engine.expression('expr')!
    const fn = expr.functions.find((f) => f.arity === 1)
    expect(fn).toBeDefined()
    const compiled = expr.compile(`${fn!.name}(in0 + in1)`, 2, (pin) => pin === 0 || pin === 1)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    expect(compiled.formula.inputs).toEqual([0, 1])
    expect(compiled.formula.code.length).toBeGreaterThan(0)
  })

  it('supports expr_bit flavor with hex, binary literals and bitwise ops', () => {
    const bit = engine.expression('expr_bit')
    expect(bit).toBeDefined()
    expect(bit!.flavor).toBe('bit')
    const compiled = bit!.compile('(in0 & 0x0F) | 0b1010', 1, () => true)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    expect(compiled.formula.constants).toEqual([0x0f, 0b1010])
    expect(compiled.formula.inputs).toEqual([0])
    const back = bit!.decompile(bit!.state(compiled.formula))
    expect(back.ok).toBe(true)
  })

  it('returns structured errors for empty, invalid, unwired and unknown-function formulas', () => {
    const expr = engine.expression('expr')!

    const empty = expr.compile('   ', 1)
    expect(empty.ok).toBe(false)
    if (!empty.ok) expect(empty.error.message.length).toBeGreaterThan(0)

    const syntax = expr.compile('1 + )', 1)
    expect(syntax.ok).toBe(false)
    if (!syntax.ok) {
      expect(syntax.error.from).toBe(4)
      expect(syntax.error.to).toBe(5)
    }

    const unwired = expr.compile('in0 + in1', 2, (pin) => pin === 0)
    expect(unwired.ok).toBe(false)
    if (!unwired.ok) {
      expect(unwired.error.from).toBe(6)
      expect(unwired.error.to).toBe(9)
    }

    const unknownFn = expr.compile('no_such_fn(1)', 1)
    expect(unknownFn.ok).toBe(false)
    if (!unknownFn.ok) {
      expect(unknownFn.error.from).toBe(0)
      expect(unknownFn.error.to).toBe(10)
    }
  })
})
