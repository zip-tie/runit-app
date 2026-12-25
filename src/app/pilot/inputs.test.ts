import { describe, expect, it } from 'vitest'
import { keyName, movedInput, padInputName } from './inputs'

describe('the inputs to map', () => {
  const rest = { axes: [0, 0.05], buttons: [0, 0] }

  it('is what the user moved, the way it was pushed being up', () => {
    expect(movedInput(rest, { axes: [0, -0.9], buttons: [0, 0] })).toEqual({ kind: 'axis', index: 1, invert: true })
    expect(movedInput(rest, { axes: [0.9, 0], buttons: [0, 0] })).toEqual({ kind: 'axis', index: 0 })
    expect(movedInput(rest, { axes: [0, 0], buttons: [0, 1] })).toEqual({ kind: 'button', index: 1 })
    expect(movedInput(rest, { axes: [0.2, 0], buttons: [0.3, 0] })).toBeUndefined()
  })

  it('is not one that was held already (a trigger that rests at an end)', () => {
    expect(movedInput({ axes: [-1], buttons: [1] }, { axes: [-1], buttons: [1] })).toBeUndefined()
  })

  it('has a name', () => {
    expect([keyName('KeyW'), keyName('Digit1'), keyName('ArrowUp'), keyName('ShiftLeft'), keyName('Numpad8')]).toEqual(['W', '1', '↑', 'Shift Left', 'Num 8'])
    expect([padInputName({ kind: 'axis', index: 1, invert: true }), padInputName({ kind: 'button', index: 40 })]).toEqual(['Left stick Y (turned round)', 'Button 40'])
  })
})
