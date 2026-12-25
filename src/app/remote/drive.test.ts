import { describe, expect, it } from 'vitest'
import { Drive, FULL_TRAVEL_MS, pastDeadZone } from './drive'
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
})
