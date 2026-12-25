import { describe, expect, it } from 'vitest'
import type { Project, VariableWrite } from '@engine'
// @ts-expect-error: a plain module of the desktop shell, without types
import { question, refusal, wanted } from '../../../electron/restApi.mjs'
import { changesOf } from './remoteApi'
import type { RemoteValue, RemoteVariable } from './remoteApi'
import { answerRest } from './restAnswers'
import type { RestBoard } from './restAnswers'

describe('who the REST API takes a request from', () => {
  it('is this computer, and a page of it', () => {
    expect(refusal({ host: 'localhost:2138' })).toBeUndefined()
    expect(refusal({ host: '127.0.0.1:2138', origin: 'http://localhost:3000' })).toBeUndefined()
  })

  it('is no other site, whatever it calls itself', () => {
    const others = [{ host: 'evil.example:2138' }, { host: undefined }, { host: 'localhost:2138', origin: 'https://evil.example' }, { host: 'localhost:2138', origin: 'null' }, { host: 'localhost:2138', origin: 'http://localhost.evil.example' }]
    expect(others.map((o) => refusal(o)?.status)).toEqual([403, 403, 403, 403, 403])
  })
})

describe('a request as a question', () => {
  it('reads and writes by name', () => {
    expect(question('GET', '/api/v1/variables?names=a,b', '')).toEqual({ op: 'read', args: { names: ['a', 'b'] } })
    expect(question('GET', '/api/v1/variables/motor.gains%5B1%5D', '')).toEqual({ op: 'read', args: { names: ['motor.gains[1]'], one: true } })
    expect(question('PUT', '/api/v1/variables/speed', '{"value":5}')).toEqual({ op: 'write', args: { values: { speed: 5 } } })
    expect(question('PATCH', '/api/v1/variables', '{"a":1,"b":true}')).toEqual({ op: 'write', args: { values: { a: 1, b: true } } })
    expect(question('GET', '/api/v1/events?names=a', '')).toEqual({ events: ['a'] })
    expect([question('GET', '/api/v1/status', '').op, question('POST', '/api/v1/run', '').op, question('POST', '/api/v1/stop', '').op]).toEqual(['status', 'run', 'stop'])
  })

  it('is told what is wrong with it', () => {
    const asked: [string, string, string][] = [['GET', '/', ''], ['GET', '/api/v1/x', ''], ['DELETE', '/api/v1/variables/a', ''], ['GET', '/api/v1/stop', ''], ['PUT', '/api/v1/variables/a', '5'], ['PATCH', '/api/v1/variables', 'x'], ['GET', '/api/v1/variables/%E0', '']]
    expect(asked.map((a) => question(...a).status)).toEqual([404, 404, 405, 405, 400, 400, 400])
  })

  it('has of the changes what it asked for', () => {
    expect([wanted({ a: 1, b: 2 }, ['b']), wanted({ a: 1 }, undefined), wanted({ a: 1 }, ['b'])]).toEqual([{ b: 2 }, { a: 1 }, undefined])
  })
})

describe('what changed', () => {
  it('is told once, a list by its values', () => {
    const variables = ['a', 'b', 'c'].map((name): RemoteVariable => ({ name, id: name, type: 'i32', count: 2, writable: true }))
    const told = new Map<string, RemoteValue>()
    const tell = (now: Readonly<Record<string, RemoteValue>>) => changesOf(told, variables, (v) => now[v.name])
    expect(tell({ a: 1, b: [1, 2] })).toEqual({ a: 1, b: [1, 2] })
    expect(tell({ a: 1, b: [1, 2] })).toBeUndefined()
    expect(tell({ a: 1, b: [1, 3] })).toEqual({ b: [1, 3] })
  })
})

describe('the answer', () => {
  const program: Project = { blocks: [], variables: [{ kind: 'value', id: 'v1', name: 'speed', type: 'i32', count: 1 }, { kind: 'value', id: 'v2', name: 'fixed', type: 'u8', count: 1, protected: true }] }
  const board = (over: Partial<RestBoard> = {}) => {
    const written: VariableWrite[] = []
    const it: RestBoard = { project: 'P', board: 'B', connected: true, running: true, safe: false, busy: false, program, read: (v) => (v.id === 'v1' ? 7 : undefined), write: async (w) => { written.push(...w) }, run: async () => undefined, stop: async () => undefined, ...over }
    return { it, written }
  }

  it('lists the variables with their values', async () => {
    expect(await answerRest(board().it, 'read', {})).toEqual({ ok: true, value: [{ name: 'speed', type: 'i32', count: 1, writable: true, value: 7 }, { name: 'fixed', type: 'u8', count: 1, writable: false, value: null }] })
    expect(await answerRest(board().it, 'read', { names: ['speed'], one: true })).toMatchObject({ value: { name: 'speed', value: 7 } })
  })

  it('writes all of a command or nothing of it', async () => {
    const { it: ready, written } = board()
    expect(await answerRest(ready, 'write', { values: { speed: 5, fixed: 1 } })).toEqual({ ok: false, status: 422, error: 'fixed is read only.' })
    expect(await answerRest(ready, 'write', { values: { speed: 5, nothing: 1 } })).toMatchObject({ status: 404 })
    expect(written).toEqual([])
    expect(await answerRest(ready, 'write', { values: { speed: 5 } })).toEqual({ ok: true, value: {} })
    expect(written).toEqual([{ variable: 'v1', value: 5 }])
  })

  it('says what is missing', async () => {
    const codes = await Promise.all([
      answerRest(undefined, 'read', {}), answerRest(board({ connected: false }).it, 'stop', {}), answerRest(board({ program: undefined }).it, 'read', {}),
      answerRest(board({ running: false }).it, 'write', { values: { speed: 1 } }), answerRest(board({ write: () => Promise.reject(new Error('full')) }).it, 'write', { values: { speed: 1 } }),
    ])
    expect(codes.map((c) => !c.ok && c.status)).toEqual([503, 503, 409, 409, 502])
    const runs = await Promise.all([answerRest(board({ busy: true }).it, 'run', {}), answerRest(board({ run: () => Promise.reject(new Error('no start')) }).it, 'run', {}), answerRest(board().it, 'run', {})])
    expect(runs.map((r) => (r.ok ? 200 : r.status))).toEqual([409, 502, 200])
    expect(await answerRest(undefined, 'status', {})).toEqual({ ok: true, value: { connected: false } })
  })
})
