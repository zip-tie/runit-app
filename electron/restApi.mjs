import http from 'node:http'
import { CLOSE, handshakeProblem, openSocket } from './webSocket.mjs'

/*
 * The running program's variables over HTTP, for whoever is on this computer (docs/remote-api.md). The page knows the program and the
 * board: this only turns a request into a question to it (`ask`) and its answer into a response. It listens on 127.0.0.1 alone and
 * has no login, so it holds off what a web page the user has open could send here: a request must name this computer as its host (a
 * page's own domain pointed at 127.0.0.1 does not), and one a page sends (`Origin`) must come from a page of this computer. The same holds
 * for its WebSocket, `/ws`, which asks the same questions in messages, on one connection.
 */

export const API = '/api/v1'
const BODY_MAX = 64 * 1024
/** An event stream says it is there this often, ms: a proxy or a client drops a silent one. */
const STILL_THERE_MS = 15_000

const LOCAL = new Set(['localhost', '127.0.0.1'])
const hostOf = (text, base) => { try { return new URL(base ? `http://${text}` : text).hostname } catch { return undefined } }

const no = (status, error) => ({ status, body: { error } })

/** Why a request is not taken at all; undefined: it is. */
export const refusal = ({ host, origin }) => {
  if (!LOCAL.has(hostOf(host ?? '', true))) return no(403, 'Only this computer may ask: use localhost or 127.0.0.1.')
  if (origin !== undefined && !LOCAL.has(hostOf(origin, false))) return no(403, 'A web page of another site may not ask.')
  return undefined
}

const namesIn = (query) => query.get('names')?.split(',').filter(Boolean)

const readJson = (text) => { try { return { value: JSON.parse(text) } } catch { return undefined } }
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A request as a question to the page: `{ op, args }`, `{ events: names }`, or the response that says what is wrong with it. */
export const question = (method, url, body) => {
  const { pathname, searchParams } = new URL(url, 'http://localhost')
  if (pathname !== API && !pathname.startsWith(`${API}/`)) return no(404, `The API is at ${API}.`)
  const [part = '', ...rest] = pathname.slice(API.length + 1).split('/')
  let name
  try { name = decodeURIComponent(rest.join('/')) } catch { return no(400, 'The name is not readable.') }
  const only = (allowed) => (allowed.includes(method) ? undefined : { ...no(405, `Use ${allowed.join(' or ')}.`), allow: allowed.join(', ') })
  const given = () => readJson(body)?.value
  const hold = searchParams.get('hold')
  if (part === 'variables' && name) {
    if (method !== 'PUT') return only(['GET', 'PUT']) ?? { op: 'read', args: { names: [name], one: true } }
    const value = given()
    return isObject(value) && 'value' in value 
      ? { op: 'write', args: { values: { [name]: value.value }, hold: value.hold, ...('rest' in value ? { rest: { [name]: value.rest } } : {}) } }
      : no(400, 'Send {"value": …} as JSON.')
  }
  if (name) return no(404, 'There is nothing here.')
  if (part === 'variables') {
    if (method !== 'PATCH') return only(['GET', 'PATCH']) ?? { op: 'read', args: { names: namesIn(searchParams) } }
    const values = given()
    return isObject(values) ? { op: 'write', args: { values, hold: hold === null ? undefined : Number(hold) } } : no(400, 'Send {"name": value, …} as JSON.')
  }
  if (part === '' || part === 'status') return only(['GET']) ?? { op: 'status', args: {} }
  if (part === 'events') return only(['GET']) ?? { events: namesIn(searchParams) }
  if (part === 'run' || part === 'stop') return only(['POST']) ?? { op: part, args: {} }
  if (part === 'ws') return { ...no(426, 'Open a WebSocket here.'), upgrade: true }
  return no(404, 'There is nothing here.')
}

/** What a message on the WebSocket may ask, and the fields of it that go with it. */
const MESSAGES = { status: [], read: ['names'], watch: ['names'], write: ['values', 'hold', 'rest'], run: [], stop: [] }

/** A message as a question to the page, with the `id` its answer carries: `{ id, op, args }`, or what is wrong with it. */
export const messageQuestion = (text) => {
  const message = readJson(text)?.value
  if (!isObject(message)) return no(400, 'Send a JSON object.')
  const { id, op } = message
  const wrong = (error) => ({ id, ...no(400, error) })
  if (!Object.hasOwn(MESSAGES, op)) return wrong(`op is one of ${Object.keys(MESSAGES).join(', ')}.`)
  const args = Object.fromEntries(MESSAGES[op].filter((field) => message[field] !== undefined).map((field) => [field, message[field]]))
  if (args.names !== undefined && !(Array.isArray(args.names) && args.names.every((name) => typeof name === 'string'))) return wrong('names is a list of names.')
  if (op === 'write' && !isObject(args.values)) return wrong('values is an object: {"name": value, …}.')
  if (args.rest !== undefined && !isObject(args.rest)) return wrong('rest is an object: {"name": value, …}.')
  return { id, op, args }
}

/** Of `values`, those a stream asked for (all without names); undefined when there is none. */
export const wanted = (values, names) => {
  const entries = Object.entries(values).filter(([name]) => !names || names.includes(name))
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

const readBody = (request) => new Promise((resolve, reject) => {
  const chunks = []
  let size = 0
  request.on('data', (chunk) => {
    size += chunk.length
    if (size > BODY_MAX) reject(new Error('too large'))
    else chunks.push(chunk)
  })
  request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
  request.on('error', reject)
})

const valuesOf = (variables) => Object.fromEntries(variables.map((v) => [v.name, v.value]))

/** `ask(op, args)`: the page's answer, `{ ok: true, value }` or `{ ok: false, status, error }`. */
export const createRestApi = (ask) => {
  let server
  /** Who hears of the values that change: `names` (all without), `tell(values)`. */
  const listeners = new Set()
  const streams = new Set()
  const sockets = new Set()
  let nextSocket = 1
  const send = (response, { status, body, allow, upgrade }) => {
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...(allow ? { allow } : {}), ...(upgrade ? { upgrade: 'websocket' } : {}) })
    response.end(`${JSON.stringify(body)}\n`)
  }
  const serve = async (request, response) => {
    const { origin, host } = request.headers
    const refused = refusal({ host, origin })
    if (refused) return send(response, refused)
    if (origin !== undefined) {
      response.setHeader('access-control-allow-origin', origin)
      response.setHeader('vary', 'origin')
      if (request.method === 'OPTIONS') {
        response.writeHead(204, { 'access-control-allow-methods': 'GET, PUT, PATCH, POST', 'access-control-allow-headers': 'content-type' })
        return response.end()
      }
    }
    let body
    try { body = await readBody(request) } catch {
      send(response, no(413, `The body has more than ${BODY_MAX} bytes.`))
      return request.destroy()
    }
    const asked = question(request.method, request.url, body)
    if (asked.status) return send(response, asked)
    if (!('events' in asked)) {
      const answer = await ask(asked.op, asked.args)
      return send(response, answer.ok ? { status: 200, body: answer.value } : no(answer.status, answer.error))
    }
    // A stream begins with what there is, then has each change.
    const now = await ask('read', { names: asked.events })
    if (!now.ok) return send(response, no(now.status, now.error))
    response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' })
    const tell = (values) => response.write(`data: ${JSON.stringify(values)}\n\n`)
    const listener = { names: asked.events, tell }
    const timer = setInterval(() => response.write(': still there\n\n'), STILL_THERE_MS)
    tell(valuesOf(now.value))
    listeners.add(listener)
    streams.add(response)
    response.on('close', () => { clearInterval(timer); listeners.delete(listener); streams.delete(response) })
  }
  /** A request to become a WebSocket: refused as any other is, or opened and its messages answered. */
  const upgrade = (request, raw, head) => {
    raw.on('error', () => raw.destroy())
    const here = new URL(request.url, 'http://localhost').pathname === `${API}/ws`
    const refused = refusal(request.headers)?.body.error
    const problem = refused ? { status: 403, error: refused } : !here ? { status: 404, error: `The WebSocket is at ${API}/ws.` } : handshakeProblem(request)
    if (problem) {
      const body = `${JSON.stringify({ error: problem.error })}\n`
      raw.end(`HTTP/1.1 ${problem.status} ${http.STATUS_CODES[problem.status]}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`)
      return
    }
    /** Names what this client holds (`hold`): it is let go when the client is gone. */
    const owner = `ws${nextSocket++}`
    let listener
    let closed = false
    const say = (message) => socket.send(JSON.stringify(message))
    const answer = async (text) => {
      const { id, op, args, status, body } = messageQuestion(text)
      if (status) return say({ id, ok: false, status, error: body.error })
      const reply = await ask(op === 'watch' ? 'read' : op, op === 'write' ? { ...args, owner } : args)
      if (closed) return
      if (!reply.ok) return say({ id, ok: false, status: reply.status, error: reply.error })
      if (op === 'watch') {
        listeners.delete(listener)
        listener = { names: args.names, tell: (changes) => say({ changes }) }
        listeners.add(listener)
      }
      // A client that writes at a pace names no message, and hears of one that went wrong only.
      if (id !== undefined || op !== 'write') say({ id, ok: true, value: op === 'watch' ? valuesOf(reply.value) : reply.value })
    }
    const socket = openSocket(request, raw, head, {
      max: BODY_MAX,
      onText: (text) => { answer(text).catch(() => say({ ok: false, status: 500, error: 'The app could not answer.' })) },
      onClose: () => {
        closed = true
        listeners.delete(listener)
        sockets.delete(socket)
        void Promise.resolve(ask('gone', { owner })).catch(() => undefined)
      },
    })
    sockets.add(socket)
  }
  const stop = () => {
    for (const response of streams) response.end()
    for (const socket of [...sockets]) socket.close(CLOSE.leaving)
    server?.closeAllConnections()
    server?.close()
    server = undefined
  }
  return {
    /** Listens on `port` of this computer (0: any); the port it got. */
    start: (port) => {
      stop()
      return new Promise((resolve, reject) => {
        const next = server = http.createServer((request, response) => {
          serve(request, response).catch(() => { if (response.headersSent) response.end(); else send(response, no(500, 'The app could not answer.')) })
        })
        next.on('upgrade', upgrade)
        next.once('error', (failure) => reject(failure.code === 'EADDRINUSE' ? new Error(`Port ${port} is taken: choose another one.`) : failure))
        next.once('close', () => reject(new Error('Stopped')))
        next.listen(port, '127.0.0.1', () => resolve(next.address().port))
      })
    },
    stop,
    /** Values that changed on the board, by name. */
    changed: (values) => {
      for (const { names, tell } of listeners) {
        const own = wanted(values, names)
        if (own) tell(own)
      }
    },
  }
}
