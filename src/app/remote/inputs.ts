import type { PadInput } from './panel'
import type { PadState } from './drive'

/** Keys and gamepads as the browser gives them: read, named, and the one the user presses to map it. */

const NAMED: Readonly<Record<string, string>> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', Enter: 'Enter', Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
}

/** What stands on a key of `KeyboardEvent.code` (its place on a US keyboard, the same whatever layout is on). */
export const keyName = (code: string): string =>
  NAMED[code] ?? (/^(?:Key|Digit)(.)$/.exec(code)?.[1] ?? code.replace(/^Numpad/, 'Num ').replace(/(Left|Right)$/, ' $1'))

const STANDARD_AXES = ['Left stick X', 'Left stick Y', 'Right stick X', 'Right stick Y']
const STANDARD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'Left stick press', 'Right stick press', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home']

export const padInputName = ({ kind, index, invert }: PadInput): string =>
  `${(kind === 'axis' ? STANDARD_AXES : STANDARD_BUTTONS)[index] ?? `${kind === 'axis' ? 'Axis' : 'Button'} ${index}`}${invert ? ' (turned round)' : ''}`

/** The first gamepad the page sees; it shows only after one of its buttons was pressed. */
const gamepad = (): Gamepad | undefined => navigator.getGamepads().find((pad): pad is Gamepad => pad?.connected === true)

export const padName = (): string | undefined => gamepad()?.id.replace(/\s*\(.*\)$/, '')

/** The gamepad as it is now, whichever window has the focus; undefined without one, or on a hidden page: a browser does not move it on there. */
export const readPad = (): PadState | undefined => {
  const pad = document.hidden ? undefined : gamepad()
  return pad && { axes: pad.axes, buttons: pad.buttons.map((b) => b.value) }
}

/** How far an input must move to be the one the user means. */
const MEANT = 0.6

/** The input the user moved since `before`, turned so that the way it was pushed is the way up. */
export const movedInput = (before: PadState, now: PadState): PadInput | undefined => {
  const button = now.buttons.findIndex((value, i) => value - (before.buttons[i] ?? 0) > MEANT)
  if (button >= 0) return { kind: 'button', index: button }
  const axis = now.axes.findIndex((value, i) => Math.abs(value - (before.axes[i] ?? 0)) > MEANT)
  return axis < 0 ? undefined : { kind: 'axis', index: axis, ...(now.axes[axis]! < (before.axes[axis] ?? 0) ? { invert: true } : {}) }
}
