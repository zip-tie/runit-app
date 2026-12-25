import http from 'node:http'

/*
 * The running program's variables over HTTP, for whoever is on this computer (docs/remote-api.md). The page knows the program and the
 * board: this only turns a request into a question to it (`ask`) and its answer into a response. It listens on 127.0.0.1 alone and
 * has no login, so it holds off what a web page the user has open could send here: a request must name this computer as its host (a
 * page's own domain pointed at 127.0.0.1 does not), and one a page sends (`Origin`) must come from a page of this computer.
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
  if (part === 'variables' && name) {
    if (method !== 'PUT') return only(['GET', 'PUT']) ?? { op: 'read', args: { names: [name], one: true } }
    const value = given()
    return isObject(value) && 'value' in value ? { op: 'write', args: { values: { [name]: value.value } } } : no(400, 'Send {"value": …} as JSON.')
  }
  if (name) return no(404, 'There is nothing here.')
  if (part === 'variables') {
    if (method !== 'PATCH') return only(['GET', 'PATCH']) ?? { op: 'read', args: { names: namesIn(searchParams) } }
    const values = given()
    return isObject(values) ? { op: 'write', args: { values } } : no(400, 'Send {"name": value, …} as JSON.')
  }
  if (part === '' || part === 'status') return only(['GET']) ?? { op: 'status', args: {} }
  if (part === 'events') return only(['GET']) ?? { events: namesIn(searchParams) }
  if (part === 'run' || part === 'stop') return only(['POST']) ?? { op: part, args: {} }
  return no(404, 'There is nothing here.')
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

/** `ask(op, args)`: the page's answer, `{ ok: true, value }` or `{ ok: false, status, error }`. */
export const createRestApi = (ask) => {
  let server
  const streams = new Set()
  const send = (response, { status, body, allow }) => {
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...(allow ? { allow } : {}) })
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
    const stream = { names: asked.events, response, timer: setInterval(() => response.write(': still there\n\n'), STILL_THERE_MS) }
    response.write(`data: ${JSON.stringify(Object.fromEntries(now.value.map((v) => [v.name, v.value])))}\n\n`)
    streams.add(stream)
    response.on('close', () => { clearInterval(stream.timer); streams.delete(stream) })
  }
  const stop = () => {
    for (const { response } of streams) response.end()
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
        next.once('error', (failure) => reject(failure.code === 'EADDRINUSE' ? new Error(`Port ${port} is taken: choose another one.`) : failure))
        next.once('close', () => reject(new Error('Stopped')))
        next.listen(port, '127.0.0.1', () => resolve(next.address().port))
      })
    },
    stop,
    /** Values that changed on the board, by name. */
    changed: (values) => {
      for (const { names, response } of streams) {
        const own = wanted(values, names)
        if (own) response.write(`data: ${JSON.stringify(own)}\n\n`)
      }
    },
  }
}
