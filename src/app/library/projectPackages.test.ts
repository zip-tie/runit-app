import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog, getRuntimeBundle } from '@backend'
import { emptyPart, parseProject, serializeProject, emptyProject, withPart } from '../project/projectFile'
import type { BoardPart, ProjectDevice } from '../project/projectFile'
import { bundledBoard } from '../devices/boardDescriptor'
import { deviceProblems } from '../devices/devices'
import { withPackagesUsed } from './projectPackages'

const { packages } = getRuntimeBundle()
const device = (id: number, type: string): ProjectDevice => ({ id, type, name: `${type} ${id}`, config: {}, defaults: [] })
const part = (...devices: ProjectDevice[]): BoardPart => ({ ...emptyPart(), devices })
const fan = [{ name: 'anna/fan', version: '1.2.3', license: 'MIT', devices: ['fan'] }]

describe("the project's packages", () => {
  it('follow its devices, each package once; a device of the firmware has none', () => {
    const used = withPackagesUsed(part(device(1, 'ina3221'), device(2, 'ina3221'), device(3, 'servo'), device(4, 'dht22')), packages)
    expect(used.packages?.map((p) => [p.name, p.devices])).toEqual([['runit/dht22', ['dht22']], ['runit/ina3221', ['ina3221']]])
    expect(withPackagesUsed(used, packages)).toBe(used)
    expect(withPackagesUsed({ ...used, devices: [] }, packages).packages).toBeUndefined()
  })

  it('stay known in an app that lacks one, and it says which file to add', () => {
    const here = withPackagesUsed(part(device(1, 'fan')), fan)
    const there = withPackagesUsed(here, packages)
    expect(there.packages).toEqual([{ name: 'anna/fan', version: '1.2.3', devices: ['fan'] }])
    expect(deviceProblems(there, bundledServiceCatalog(), bundledBoard())).toContain('fan 1 needs the package anna/fan 1.2.3, which this app does not have: add its file in the Library.')
  })

  it('are in the project file', () => {
    const project = emptyProject()
    const id = project.boards[0]!.id
    const read = parseProject(serializeProject(withPart(project, id, () => withPackagesUsed(part(device(1, 'fan')), fan))))
    expect(read.ok && read.project.boards[0]!.part.packages).toEqual([{ name: 'anna/fan', version: '1.2.3', devices: ['fan'] }])
  })
})
