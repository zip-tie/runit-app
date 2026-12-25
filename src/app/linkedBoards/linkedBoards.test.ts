import { describe, expect, it } from 'vitest'
import { emptyPart } from '../project/projectFile'
import type { BoardLink } from '../project/projectFile'
import { boardLinkKind, farEnd, linkedBoardRow, linkKey, linkMet, linkStatus, targetFrom } from './linkedBoards'

const wire = { uart: 1, tx: 17, rx: 18, baud: 115200 }
const uart: BoardLink = { kind: 'uart', wire, from: 1, to: 2 }
const ble: BoardLink = { kind: 'ble', link: { addr: 'aa:00:00:00:00:02', addrType: 0, name: 'arm' }, from: 1, to: 3 }

describe('a link between two boards', () => {
  it('is told apart by the board that makes it and its transport there', () => {
    expect(linkKey(uart)).toBe('1/uart:1')
    expect(linkKey({ ...uart, from: 2, to: 1 })).toBe('2/uart:1')
    expect(linkKey(ble)).toBe('1/ble:AA:00:00:00:00:02')
  })

  it('leads each end to the other one', () => {
    expect([farEnd(uart, 1), farEnd(uart, 2)]).toEqual([2, 1])
  })

  it('is made by one end, and looked up by its session on the other', () => {
    expect(targetFrom(uart, 1)).toEqual({ kind: 'uart', wire })
    expect(targetFrom(uart, 2)).toEqual({ kind: 'peer', board: 1 })
    expect(targetFrom(ble, 1)).toMatchObject({ kind: 'ble', link: { addrType: 0 } })
  })

  describe('met by its session on the other end', () => {
    const addr = (id: number, at?: string) => ({ id, name: `Board ${id}`, part: emptyPart(), ...(at ? { ble: { addr: at, addrType: 0 } } : {}) })
    const project = (links: BoardLink[], ...boards: ReturnType<typeof addr>[]) => ({ boards, links })
    const { to: _to, ...radio } = ble
    const { to: _end, ...wired } = uart

    it('is the one with no known end the board there makes', () => {
      expect(linkMet(project([radio]), 1, 2, 'ble')).toBe(linkKey(ble))
      expect(linkMet(project([radio, wired]), 1, 2, 'uart')).toBe(linkKey(uart))
      expect(linkMet(project([radio]), 3, 2, 'ble')).toBeUndefined()
    })

    it('is of the kind the session is on, and the only one that fits', () => {
      expect(linkMet(project([radio]), 1, 2, 'uart')).toBeUndefined()
      expect(linkMet(project([wired, { ...wired, wire: { ...wire, uart: 2 } }]), 1, 2, 'uart')).toBeUndefined()
    })

    it('goes to the address of the board here, never to that of another one', () => {
      expect(linkMet(project([radio], addr(2, 'AA:00:00:00:00:02')), 1, 2, 'ble')).toBe(linkKey(ble))
      expect(linkMet(project([radio], addr(2, 'AA:00:00:00:00:09')), 1, 2, 'ble')).toBeUndefined()
      expect(linkMet(project([radio], addr(2), addr(3, 'AA:00:00:00:00:02')), 1, 2, 'ble')).toBeUndefined()
    })

    it('is not another one of a board the project has a link with, whichever end makes that one', () => {
      expect(linkMet(project([uart, radio]), 1, 2, 'ble')).toBeUndefined()
      expect(linkMet(project([{ ...uart, from: 2, to: 1 }, radio]), 1, 2, 'ble')).toBeUndefined()
    })
  })

  it('is a wire or a radio on both ends', () => {
    const links = [uart, ble]
    expect([boardLinkKind({ id: 1, links }, 2), boardLinkKind({ id: 2, links }, 1)]).toEqual(['wired', 'wired'])
    expect([boardLinkKind({ id: 1, links }, 3), boardLinkKind({ id: 3, links }, 1)]).toEqual(['wireless', 'wireless'])
    expect(boardLinkKind({ id: 2, links }, 3)).toBe('wired')
  })

  it("is listed under the board's name in the project, else what the link says", () => {
    expect(linkedBoardRow(uart, 'Arm').name).toBe('Arm')
    expect(linkedBoardRow(uart, undefined).name).toBe('Board on UART1')
    expect(linkedBoardRow(ble, undefined).name).toBe('arm')
  })
})

describe('what a link does now', () => {
  const link = { state: 'connecting', detecting: false } as const

  it('is told by the connected board for its own links', () => {
    expect(linkStatus({ ...link, state: 'connected' }, true, 'Rover')).toBe('Linked')
    expect(linkStatus({ ...link, reason: 'Nothing comes.' }, true, 'Rover')).toBe('Linking… · Nothing comes.')
    expect(linkStatus({ ...link, reason: 'Nothing comes.', linkError: 'No free UART.' }, true, 'Rover')).toBe('Linking… · No free UART.')
  })

  it('is not known without a connected board, and is the project\'s alone between two others', () => {
    expect(linkStatus({ ...link, state: 'connected' }, false, 'Rover')).toContain('Not known')
    expect(linkStatus(undefined, true, 'Rover')).toContain('Rover makes it when it is written')
  })
})
