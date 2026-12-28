import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog } from '@backend'
import { operationsOf } from './operations'

const catalog = bundledServiceCatalog()
const of = (id: string, sources = {}) => operationsOf(catalog, catalog.device(id), sources)

describe('operationsOf', () => {
  it('says what a type answers, the reset last, and where its driver does it', () => {
    const operations = of('bme280', { 'device_bme280.c': '\nOP_DECLARE_READ(CONTRACT_SENSOR, OP_VALUE) {\nOP_DECLARE_WRITE(CONTRACT_SYS_DEVICE, OP_RESET) {' })
    expect(operations[0]).toMatchObject({ group: 'Sensor', side: 'read', takes: 'Channel', gives: 'Value', at: { file: 'device_bme280.c', line: 2 } })
    expect(operations[1]).toMatchObject({ group: catalog.lifecycle!.label, at: { line: 3 } })
    expect(operations).toHaveLength(2)
    expect(of('bme280').map((o) => o.at)).toEqual([undefined])
  })

  it("leaves out what the type lacks of a contract, and has the type's own", () => {
    const keys = of('tps55289').map((o) => o.key)
    expect(keys).toEqual(expect.arrayContaining(['tps55289 protection read', 'tps55289 protection write']))
    expect(of('ap33772s').filter((o) => o.key.startsWith('POWER_MONITOR ALERT'))).toEqual([])
  })
})
