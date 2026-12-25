import { describe, expect, it } from 'vitest'
import type { Project, VariableWrite } from '@engine'
// @ts-expect-error: a plain module of the desktop shell, without types
import { createRestApi, messageQuestion, question, refusal, wanted } from '../../../electron/restApi.mjs'
import docs from '../../../docs/remote-api.md?raw'
import { API_ERRORS, API_REQUESTS } from './apiDocs'
import { changesOf } from './remoteApi'
import type { RemoteValue, RemoteVariable } from './remoteApi'
import { answerRest } from './restAnswers'
import type { RestAnswer, RestBoard } from './restAnswers'
import type { Hold } from './remoteWriter'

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
    expect(question('PUT', '/api/v1/variables/speed', '{"value":5,"hold":300,"rest":1}')).toEqual({ op: 'write', args: { values: { speed: 5 }, hold: 300, rest: { speed: 1 } } })
    expect(question('PATCH', '/api/v1/variables?hold=300', '{"a":1}')).toEqual({ op: 'write', args: { values: { a: 1 }, hold: 300 } })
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

describe('a message as a question', () => {
  it('asks what a request asks, and names its answer', () => {
    expect(messageQuestion('{"id":1,"op":"write","values":{"a":1},"hold":300,"rest":{"a":0},"more":1}')).toEqual({ id: 1, op: 'write', args: { values: { a: 1 }, hold: 300, rest: { a: 0 } } })
    expect(messageQuestion('{"op":"watch"}')).toEqual({ id: undefined, op: 'watch', args: {} })
  })

  it('is told what is wrong with it, by its name', () => {
    const wrong = ['x', '[]', '{"id":7,"op":"gone"}', '{"id":7,"op":"toString"}', '{"id":7,"op":"read","names":"a"}', '{"id":7,"op":"write"}', '{"id":7,"op":"write","values":{},"rest":1}'].map((text) => messageQuestion(text))
    expect(wrong.map((w) => [w.id, w.status])).toEqual([[undefined, 400], [undefined, 400], [7, 400], [7, 400], [7, 400], [7, 400], [7, 400]])
  })
})

describe('the API on a WebSocket', () => {
  const answers: Record<string, RestAnswer> = { read: { ok: true, value: [{ name: 'speed', value: 7 }] }, write: { ok: false, status: 422, error: 'no' }, gone: { ok: true, value: {} } }
  const served = async () => {
    const asked: [string, unknown][] = []
    let gone = () => {}
    const left = new Promise<void>((resolve) => { gone = resolve })
    const api = createRestApi(async (op: string, args: unknown) => { asked.push([op, args]); if (op === 'gone') gone(); return answers[op] })
    const port: number = await api.start(0)
    return { api, asked, left, at: `127.0.0.1:${port}/api/v1/ws` }
  }

  it('watches and writes on one connection, and says when the client is gone', async () => {
    const { api, asked, left, at } = await served()
    const socket = new WebSocket(`ws://${at}`)
    const heard: unknown[] = []
    const waiting: (() => void)[] = []
    socket.onmessage = (event) => { heard.push(JSON.parse(String(event.data))); waiting.shift()?.() }
    const message = () => new Promise<void>((resolve) => { waiting.push(resolve) })
    await new Promise<void>((resolve, reject) => { socket.onopen = () => resolve(); socket.onerror = () => reject(new Error('refused')) })
    let next = message()
    socket.send('{"id":1,"op":"watch","names":["speed"]}')
    await next
    next = message()
    api.changed({ other: 1 })
    api.changed({ speed: 8 })
    await next
    next = message()
    socket.send(JSON.stringify({ op: 'write', values: { speed: 'ż'.repeat(200) }, hold: 300 }))
    await next
    socket.close()
    await left
    api.stop()
    expect(heard).toEqual([{ id: 1, ok: true, value: { speed: 7 } }, { changes: { speed: 8 } }, { ok: false, status: 422, error: 'no' }])
    expect(asked).toEqual([['read', { names: ['speed'] }], ['write', { values: { speed: 'ż'.repeat(200) }, hold: 300, owner: 'ws1' }], ['gone', { owner: 'ws1' }]])
  })

  it('is as closed to other sites as the rest of it', async () => {
    const { api, asked, at } = await served()
    const { default: http } = await import('node:http')
    const status = (path: string, headers: Record<string, string>) => new Promise<number | undefined>((resolve, reject) => {
      const request = http.get(`http://${path}`, { headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==', ...headers } }, (response) => { response.resume(); resolve(response.statusCode) })
      request.on('upgrade', (response, socket) => { socket.destroy(); resolve(response.statusCode) })
      request.on('error', reject)
    })
    expect([await status(at, { origin: 'https://evil.example' }), await status(at, { host: 'evil.example' }), await status(at.replace('/ws', '/x'), {}), await status(at, { 'sec-websocket-version': '8' }), await status(at, { origin: 'http://localhost:3000' })]).toEqual([403, 403, 404, 426, 101])
    api.stop()
    expect(asked.filter(([op]) => op !== 'gone')).toEqual([])
  })
})

describe('what the settings say of the API', () => {
  it('is what it answers and what its document has', () => {
    for (const { method, path } of API_REQUESTS) {
      const { status } = question(method, `/api/v1${path.replace('{name}', 'speed')}`, '{"value":1}')
      expect(status, path).toBe(path === '/ws' ? 426 : undefined)
      expect(docs, path).toContain(`\`${method} ${path}\``)
    }
    for (const [status] of API_ERRORS) expect(docs).toContain(`| ${status} |`)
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
    const holds: (Hold | undefined)[] = []
    const left: string[] = []
    const it: RestBoard = { project: 'P', board: 'B', connected: true, running: true, safe: false, busy: false, program, read: (v) => (v.id === 'v1' ? 7 : undefined), write: async (w, hold) => { written.push(...w); holds.push(hold) }, letGo: (owner) => { left.push(owner) }, run: async () => undefined, stop: async () => undefined, ...over }
    return { it, written, holds, left }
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

  it('holds a write with what it goes back to: what the caller says, else nothing', async () => {
    const { it: ready, holds, left } = board()
    await answerRest(ready, 'write', { values: { speed: 5 }, hold: 300, owner: 'ws1' })
    await answerRest(ready, 'write', { values: { speed: 5 }, hold: 300, rest: { speed: 2 } })
    expect(holds).toEqual([{ ms: 300, rest: [{ variable: 'v1', value: 0 }], owner: 'ws1' }, { ms: 300, rest: [{ variable: 'v1', value: 2 }], owner: undefined }])
    const refused = await Promise.all([{ hold: 1 }, { hold: 'x' }, { hold: 300, rest: { fixed: 1 } }, { rest: { speed: 1 } }, { hold: 300, rest: { speed: 1.5 } }].map((more) => answerRest(ready, 'write', { values: { speed: 5 }, ...more })))
    expect(refused.map((r) => !r.ok && r.status)).toEqual([400, 400, 400, 400, 422])
    expect(holds).toHaveLength(2)
    await answerRest(ready, 'gone', { owner: 'ws1' })
    expect(left).toEqual(['ws1'])
    expect(await answerRest(undefined, 'gone', { owner: 'ws1' })).toMatchObject({ ok: true })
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
