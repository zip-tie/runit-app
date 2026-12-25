import { describe, expect, it } from 'vitest'
import { curved, Drive, FULL_TRAVEL_MS, pastDeadZone } from './drive'
import type { DriveChannel, PadState } from './drive'

const STICK: DriveChannel = { key: 'stick', kind: 'axis', spring: true, input: { plus: 'KeyW', minus: 'KeyS', pad: { kind: 'axis', index: 1, invert: true } } }
const SLIDER: DriveChannel = { key: 'slider', kind: 'level', spring: false, input: { plus: 'KeyE', minus: 'KeyQ' } }
const SWITCH: DriveChannel = { key: 'switch', kind: 'flag', spring: false, input: { plus: 'Space', pad: { kind: 'button', index: 0 } } }
const BUTTON: DriveChannel = { key: 'button', kind: 'flag', spring: true, input: { plus: 'KeyH' } }

const driving = (...channels: DriveChannel[]) => {
  const sent: [string, number][] = []
  const drive = new Drive((key, place) => sent.push([key, place]))
  drive.configure(channels)
  return { drive, sent }
}
const pad = (axis: number, button = 0): PadState => ({ axes: [0, axis], buttons: [button] })

describe('the drive', () => {
  it('moves a sprung stick to the pointer and back to its middle', () => {
    const { drive, sent } = driving(STICK)
    drive.touch('stick', 1.4)
    drive.letGo('stick')
    expect(sent).toEqual([['stick', 1], ['stick', 0.5]])
  })

  it('holds a sprung stick at an end while its key is down, in the middle with both', () => {
    const { drive, sent } = driving(STICK)
    expect(drive.keyDown('KeyW')).toBe(true)
    drive.keyDown('KeyW')
    drive.keyDown('KeyS')
    drive.keyUp('KeyW')
    drive.keyUp('KeyS')
    expect(sent.map(([, place]) => place)).toEqual([1, 0.5, 0, 0.5])
    expect(drive.keyDown('KeyX')).toBe(false)
  })

  it('moves a control that stays at a pace, and leaves it where it is', () => {
    const { drive, sent } = driving(SLIDER)
    drive.keyDown('KeyE')
    drive.tick(FULL_TRAVEL_MS / 4, undefined)
    drive.tick(FULL_TRAVEL_MS / 4, undefined)
    drive.keyUp('KeyE')
    drive.tick(FULL_TRAVEL_MS, undefined)
    drive.release()
    expect(sent).toEqual([['slider', 0.25], ['slider', 0.5]])
  })

  it('begins at the default of a control that has one, each time, whatever the board has', () => {
    const { drive, sent } = driving({ ...SLIDER, rest: 0.5 }, SWITCH, STICK)
    drive.follow('slider', 0.2)
    drive.begin()
    drive.touch('slider', 0.9)
    drive.release()
    drive.begin()
    expect(sent).toEqual([['slider', 0.5], ['slider', 0.9], ['slider', 0.5]])
    drive.keyDown('KeyE')
    drive.tick(FULL_TRAVEL_MS / 4, undefined)
    expect(sent.at(-1)).toEqual(['slider', 0.75])
  })

  it('takes a sprung control from its default to both ends and back', () => {
    const { drive, sent } = driving({ ...SLIDER, spring: true, rest: 0.25 })
    for (const code of ['KeyE', 'KeyQ']) { drive.keyDown(code); drive.keyUp(code) }
    drive.touch('slider', 0.6)
    drive.release()
    expect(sent.map(([, place]) => place)).toEqual([1, 0.25, 0, 0.25, 0.6, 0.25])
  })

  it('goes on from what the board has', () => {
    const { drive, sent } = driving(SLIDER, SWITCH)
    drive.follow('slider', 0.5)
    drive.follow('switch', 1)
    drive.keyDown('KeyQ')
    drive.tick(FULL_TRAVEL_MS / 4, undefined)
    drive.keyDown('Space')
    expect(sent).toEqual([['slider', 0.25], ['switch', 0]])
  })

  it('flips a switch once a press, of a key or a gamepad button', () => {
    const { drive, sent } = driving(SWITCH)
    drive.keyDown('Space')
    drive.keyDown('Space')
    drive.keyUp('Space')
    drive.tick(16, pad(0, 1))
    drive.tick(16, pad(0, 1))
    drive.tick(16, pad(0, 0))
    expect(sent.map(([, place]) => place)).toEqual([1, 0])
  })

  it('keeps a button on while its key is down', () => {
    const { drive, sent } = driving(BUTTON)
    drive.keyDown('KeyH')
    drive.keyUp('KeyH')
    expect(sent.map(([, place]) => place)).toEqual([1, 0])
  })

  it('follows a gamepad past its dead zone, after the pointer', () => {
    const { drive, sent } = driving(STICK)
    drive.tick(16, pad(0.05))
    drive.tick(16, pad(-1))
    drive.touch('stick', 0.2)
    drive.tick(16, pad(-1))
    drive.letGo('stick')
    expect(sent.map(([, place]) => place)).toEqual([1, 0.2, 1])
    expect([pastDeadZone(0.1), pastDeadZone(1), pastDeadZone(-1)]).toEqual([0, 1, -1])
  })

  it('goes to rest when the gamepad is gone, everything is let go or the control is removed', () => {
    const lost = driving(STICK)
    lost.drive.tick(16, pad(-1))
    lost.drive.tick(16, undefined)
    expect(lost.sent.at(-1)).toEqual(['stick', 0.5])

    const released = driving(STICK, BUTTON)
    released.drive.touch('stick', 0.9)
    released.drive.keyDown('KeyH')
    released.drive.release()
    expect(released.sent.slice(-2)).toEqual([['stick', 0.5], ['button', 0]])
    expect(released.drive.held('stick')).toBe(false)

    const removed = driving(STICK)
    removed.drive.touch('stick', 0.9)
    removed.drive.configure([])
    expect(removed.sent.at(-1)).toEqual(['stick', 0.5])
  })
  it('takes one gamepad input for each way: gas on a trigger, back on the other', () => {
    const { drive, sent } = driving({ ...STICK, input: { pad: { kind: 'button', index: 7 }, padMinus: { kind: 'button', index: 6 } } })
    const triggers = (lt: number, rt: number): PadState => ({ axes: [], buttons: [0, 0, 0, 0, 0, 0, lt, rt] })
    for (const [lt, rt] of [[0, 1], [0, 0.5], [1, 0], [1, 1], [0, 0]] as const) drive.tick(16, triggers(lt, rt))
    expect(sent.map(([, place]) => place)).toEqual([1, 0.75, 0, 0.5])
    expect(drive.held('stick')).toBe(false)
  })

  it('goes to rest without the second input too', () => {
    const { drive, sent } = driving({ ...STICK, input: { padMinus: { kind: 'button', index: 0 } } })
    drive.tick(16, pad(0, 1))
    drive.tick(16, undefined)
    expect(sent.map(([, place]) => place)).toEqual([0, 0.5])
  })

  it('answers as it is tuned', () => {
    const stick = driving({ ...STICK, input: { pad: { kind: 'axis', index: 1 }, tune: { deadZone: 0.5, expo: 1 } } })
    stick.drive.tick(16, pad(0.5))
    stick.drive.tick(16, pad(0.75))
    stick.drive.tick(16, pad(1))
    expect(stick.sent.map(([, place]) => place)).toEqual([0.5 + 0.5 * 0.125, 1])
    expect([curved(-0.5, 0), curved(-0.5, 1), curved(-1, 0.4)]).toEqual([-0.5, -0.125, -1])

    const slider = driving({ ...SLIDER, input: { plus: 'KeyE', tune: { travelMs: 200 } } })
    slider.drive.keyDown('KeyE')
    slider.drive.tick(50, undefined)
    expect(slider.sent).toEqual([['slider', 0.25]])
  })

  it('keeps what the gamepad holds when the window loses the focus, and lets go of the rest', () => {
    const { drive, sent } = driving(STICK, BUTTON, SLIDER)
    drive.tick(16, pad(-1))
    drive.touch('stick', 0.2)
    drive.keyDown('KeyH')
    drive.touch('slider', 0.7)
    drive.releaseHands()
    drive.tick(16, pad(-1))
    expect(sent).toEqual([['stick', 1], ['stick', 0.2], ['button', 1], ['slider', 0.7], ['stick', 1], ['button', 0]])
  })
  it('says only the steps of a control that has them, and gets there by moves within one', () => {
    const { drive, sent } = driving({ ...SLIDER, step: 0.25, snap: (place) => Math.round(place * 4) / 4 })
    for (const place of [0.3, 0.31, 0.36, 0.4, 0.45]) drive.touch('slider', place)
    expect(sent).toEqual([['slider', 0.25], ['slider', 0.5]])
    drive.letGo('slider')
    drive.follow('slider', 0.5 + 1e-8)
    drive.keyDown('KeyE')
    drive.keyUp('KeyE')
    drive.keyDown('KeyQ')
    for (let i = 0; i < 10; i++) drive.tick(FULL_TRAVEL_MS / 40, undefined)
    expect(sent.slice(2).map(([, place]) => place)).toEqual([0.75, 0.5, 0.25])
  })

  it('takes a step again after the board moved the control away from it', () => {
    const { drive, sent } = driving({ ...SLIDER, step: 0.25, snap: (place) => Math.round(place * 4) / 4 })
    drive.touch('slider', 0.5)
    drive.letGo('slider')
    drive.follow('slider', 0)
    drive.touch('slider', 0.5)
    expect(sent.map(([, place]) => place)).toEqual([0.5, 0.5])
  })
})
