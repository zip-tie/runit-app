import { describe, expect, it } from 'vitest'
import {
  asProfile, BOARD_ID_LAST, boardView, emptyPart, emptyProfile, emptyProject, holdsPasswords, KEEP_ALIVE, keepView, linkBetween, linksOf, parseProfile, parseProject,
  projectFileName, renumberBoard, serializeProfile, serializeProject,
} from './projectFile'
import type { BoardLink, ProjectFile } from './projectFile'

const WIRE = { uart: 1, tx: 17, rx: 18, baud: 115200 }
const wired: BoardLink = { kind: 'uart', wire: WIRE, from: 2, to: 1 }
const radio: BoardLink = { kind: 'ble', link: { addr: 'AA:BB:CC:DD:EE:03', addrType: 0 }, from: 2, to: 3 }

/**
 * Three boards: 2 makes a wired link to 1 and a BLE link to 3; 1 has an alias of a device of 2 and a widget 2's program
 * sets.
 */
const three = (): ProjectFile => ({
  ...emptyProject('Three'),
  mqtt: { host: '10.0.0.1', port: 1883, wsUrl: '', username: '', password: '', keepAliveSec: 60 },
  boards: [
    {
      id: 1, name: 'A', part: {
        ...emptyPart(),
        devices: [{ id: 10, type: 'device_pca9685', name: 'PWM', board: 2, remoteId: 4 }],
        screens: {
          objects: [
            { id: 1, kind: 'screen', name: 'Main' },
            { id: 2, kind: 'bar', name: 'Bar', parent: 1, bindings: { value: { source: { kind: 'variable', id: 'v1', board: 2 } } } },
            { id: 3, kind: 'label', name: 'Label', parent: 1, textTemplate: { text: '{0}', slots: [{ source: { kind: 'done', block: 'b1', board: 2 } }] } },
          ],
        },
      },
    },
    { id: 2, name: 'B', ble: { addr: 'AA:BB:CC:DD:EE:02', addrType: 0 }, part: emptyPart() },
    { id: 3, name: 'C', knownDevices: [{ id: 0, type: 'esp32_gpio', name: 'GPIO' }], part: emptyPart() },
  ],
  links: [wired, radio],
})

const reread = (data: object) => parseProject(JSON.stringify({ format: 'runit-project', name: 'X', ...data }))
const board = (id: unknown, name = `B${String(id)}`, part: object = emptyPart()) => ({ id, name, part })

describe('projectFile', () => {
  it('knows when its file holds a password: a Wi-Fi one of any board, or the broker login', () => {
    const file = emptyProject()
    const wifi = (password: string) => ({ ...file, boards: [...file.boards, { id: 2, name: 'Two', part: { ...emptyPart(), wifi: { ssid: 'Net', password } } }] })
    expect([holdsPasswords(file), holdsPasswords(wifi('')), holdsPasswords(wifi('secret'))]).toEqual([false, false, true])
    expect(holdsPasswords({ ...file, mqtt: { host: 'h', port: 1883, wsUrl: '', username: 'u', password: 'p', keepAliveSec: 60 } })).toBe(true)
  })

  it('round-trips a project with one board and with several', () => {
    for (const project of [emptyProject('Demo'), three()]) {
      const parsed = parseProject(serializeProject(project))
      expect(parsed).toEqual({ ok: true, project, problems: [] })
    }
  })

  it("keeps the display's settings of a board with no screen", () => {
    const part = { ...emptyPart(), screens: { objects: [], rotation: 1 as const, refreshHz: 20 } }
    const read = reread({ boards: [{ ...board(1), part }] })
    expect(read.ok && read.project.boards[0]!.part.screens).toEqual(part.screens)
  })

  it('gives a broker with no Keep-Alive the usual one, and refuses one out of range', () => {
    const mqtt = { host: 'h', port: 1883 }
    const read = reread({ boards: [board(1)], mqtt })
    expect(read.ok && read.project.mqtt?.keepAliveSec).toBe(KEEP_ALIVE.default)
    expect(reread({ boards: [board(1)], mqtt: { ...mqtt, keepAliveSec: KEEP_ALIVE.max + 1 } }).ok).toBe(false)
  })

  it('refuses what is not a project without throwing', () => {
    expect(parseProject('{not json').ok).toBe(false)
    expect(parseProject(JSON.stringify({ format: 'other', name: 'x' })).ok).toBe(false)
    expect(parseProject('[]').ok).toBe(false)
    expect(parseProject(serializeProfile(emptyProfile('Kit'))).ok).toBe(false)
    expect(parseProfile(serializeProject(emptyProject())).ok).toBe(false)
  })

  it('needs at least one board, each with an id of its own, a name and a part', () => {
    expect(reread({}).ok).toBe(false)
    expect(reread({ boards: [] }).ok).toBe(false)
    expect(reread({ boards: [board(0)] }).ok).toBe(false)
    expect(reread({ boards: [board(BOARD_ID_LAST + 1)] }).ok).toBe(false)
    expect(reread({ boards: [board(1), board(1, 'Other')] }).ok).toBe(false)
    expect(reread({ boards: [board(1, ' ')] }).ok).toBe(false)
    expect(reread({ boards: [{ id: 1, name: 'A' }] }).ok).toBe(false)
    expect(reread({ boards: [board(1), board(BOARD_ID_LAST)] }).ok).toBe(true)
  })

  it("tells a mistake in a board's part with the board's name", () => {
    const refused = reread({ boards: [board(1), board(2, 'Pump', { ...emptyPart(), devices: 'none' })] })
    expect(!refused.ok && refused.error.startsWith('Pump: ')).toBe(true)
    const twice = { variables: [{ id: 'a', kind: 'value', name: 'x', type: 'u32', count: 1 }, { id: 'b', kind: 'value', name: 'x', type: 'u32', count: 1 }], blocks: [] }
    const opened = reread({ boards: [board(1), board(2, 'Pump', { ...emptyPart(), program: twice })] })
    expect(opened.ok && opened.problems.length).toBeGreaterThan(0)
    expect(opened.ok && opened.problems.every((p) => p.startsWith('Pump: '))).toBe(true)
  })

  it('leaves out a link to a board that is not there, and refuses what is no link', () => {
    const boards = [board(1), board(2)]
    const read = reread({ boards, links: [wired, radio, { ...wired, from: 9 }, { ...wired, from: 1, to: 1 }] })
    expect(read.ok && read.project.links).toEqual([wired])
    expect(read.ok && read.problems).toHaveLength(1)
    expect(reread({ boards, links: [{ kind: 'uart', wire: WIRE }] }).ok).toBe(false)
    expect(reread({ boards, links: [{ kind: 'uart', from: 1 }] }).ok).toBe(false)
  })

  it('shows every board the project the same way: its part, the others and all links', () => {
    const project = three()
    for (const own of project.boards) {
      const view = boardView(project, own.id)
      expect(view).toMatchObject({ id: own.id, name: own.name, devices: own.part.devices })
      expect(view.boards.map((b) => b.id)).toEqual([1, 2, 3].filter((id) => id !== own.id))
      expect(view.links).toBe(project.links)
    }
    expect(linksOf(project.links, 1)).toEqual([wired])
    expect(linksOf(project.links, 2)).toEqual([wired, radio])
    expect(linkBetween(project.links, 1, 2)).toBe(wired)
    expect(linkBetween(project.links, 2, 1)).toBe(wired)
    expect(linkBetween(project.links, 1, 3)).toBeUndefined()
  })

  it('keeps a view, or its list of the others, while nothing in it changed', () => {
    const project = three()
    const view = boardView(project, 1)
    expect(keepView(view, boardView({ ...project, name: 'Other' }, 1))).toBe(view)
    const edited = keepView(view, boardView({ ...project, boards: project.boards.map((b) => (b.id === 1 ? { ...b, part: { ...b.part, autorun: false } } : b)) }, 1))
    expect(edited).not.toBe(view)
    expect(edited.autorun).toBe(false)
    expect(edited.boards).toBe(view.boards)
    expect(keepView(edited, view)).not.toHaveProperty('autorun')
  })

  it('moves every mention of a board to its new id', () => {
    const next = renumberBoard(three(), 2, 9)
    expect(next.boards.map((b) => b.id)).toEqual([1, 9, 3])
    expect(next.links.map((l) => [l.from, l.to])).toEqual([[9, 1], [9, 3]])
    expect(next.boards[0]!.part.devices[0]!.board).toBe(9)
    const objects = next.boards[0]!.part.screens!.objects
    expect(objects[1]!.bindings!.value!.source.board).toBe(9)
    expect(objects[2]!.textTemplate!.slots[0]!.source.board).toBe(9)
    expect(renumberBoard(three(), 2, 3).boards.map((b) => b.id)).toEqual([1, 2, 3])
  })

  it('keeps where the boards stand on their common canvas, by their ids, and leaves out what is of no board', () => {
    const desk = [{ board: 1, x: 0, y: 0 }, { board: 2, x: 900, y: -40 }]
    const placed = { ...three(), desk }
    const read = parseProject(serializeProject({ ...placed, desk: [...desk, { board: 30, x: 1, y: 1 }] }))
    expect(read.ok && read.project.desk).toEqual(desk)
    expect(renumberBoard(placed, 2, 9).desk).toEqual([desk[0], { ...desk[1], board: 9 }])
    const none = parseProject(serializeProject(three()))
    expect(none.ok && 'desk' in none.project).toBe(false)
  })

  it('keeps only static hardware config in asProfile and preserves reference when already clean', () => {
    const full = {
      ...emptyProfile('Board'),
      platform: 'esp32s3',
      devices: [{ id: 1, type: 'device_pca9685', name: 'PWM' }],
      pinAliases: [{ device: 0, pin: 2, name: 'LED' }],
      reservedPins: [{ device: 0, pin: 0, label: 'BOOT' }],
      program: { variables: [{ id: 'v1', kind: 'value' as const, name: 'x', type: 'u32' as const, count: 1 }], blocks: [] },
      actions: [{ id: 1, name: 'Test', steps: [] }],
      settings: { values: { system: { foo: 1 } }, tables: {} },
      wifi: { ssid: 'net', password: 'secret' },
      autorun: false,
    }

    const profile = asProfile(full)
    const { platform, devices, pinAliases, reservedPins } = full
    expect(profile).toEqual({ ...emptyProfile('Board'), platform, devices, pinAliases, reservedPins })
    expect(asProfile(profile)).toBe(profile)
    expect(parseProfile(serializeProfile(profile))).toEqual({ ok: true, profile, problems: [] })
  })

  it('sanitizes forbidden filename characters in projectFileName', () => {
    expect(projectFileName('My: Bad / Project*?')).toBe('My- Bad - Project-.runit.json')
    expect(projectFileName('   ')).toBe('project.runit.json')
  })
})
