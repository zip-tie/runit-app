/*
 * The remote API as the settings describe it, a request each: what docs/remote-api.md says at length. `example` is given the address
 * the API is at. A test holds each to what electron/restApi.mjs answers and to the document.
 */

export interface ApiRequest {
  readonly method: 'GET' | 'PUT' | 'PATCH' | 'POST'
  /** After the base; what stands in braces is the caller's. */
  readonly path: string
  readonly does: string
  /** What may go with it. */
  readonly takes?: readonly (readonly [name: string, text: string])[]
  readonly example: (at: string) => string
  readonly answer: string
}

/** A JSON body as the Windows command prompt and a POSIX shell both take it (PowerShell does not). */
const body = (json: string): string => `-d "${json.replaceAll('"', '\\"')}"`

const HOLD = 'ms, 50 to 60000: without another write in that time the variable goes back to rest'

export const API_REQUESTS: readonly ApiRequest[] = [
  { method: 'GET', path: '/status', does: 'Whether a board is connected, the program runs and its variables can be written (ready).', example: (at) => `curl ${at}/status`, answer: '{"connected": true, "project": "Rover", "board": "Board 1", "running": true, "safe": false, "ready": true}' },
  { method: 'GET', path: '/variables', does: 'All variables of the program with their values.', takes: [['?names=a,b', 'only these']], example: (at) => `curl "${at}/variables?names=speed"`, answer: '[{"name": "speed", "type": "i32", "count": 1, "writable": true, "value": 5}]' },
  { method: 'GET', path: '/variables/{name}', does: 'One variable. A folder is motor.speed, an element of an array gains%5B1%5D.', example: (at) => `curl ${at}/variables/speed`, answer: '{"name": "speed", "type": "i32", "count": 1, "writable": true, "value": 5}' },
  { method: 'PUT', path: '/variables/{name}', does: 'Writes one variable.', takes: [['value', 'a number, true or false, a text, or a list for an array'], ['hold', HOLD], ['rest', 'what it goes back to; 0, false or an empty text without it']], example: (at) => `curl -X PUT ${at}/variables/speed ${body('{"value": 5, "hold": 500}')}`, answer: '{}' },
  { method: 'PATCH', path: '/variables', does: 'Writes several at once: all of them or, when one is refused, none.', takes: [['?hold=500', `${HOLD}: 0, false or an empty text`]], example: (at) => `curl -X PATCH ${at}/variables ${body('{"speed": 5, "lamp": true}')}`, answer: '{}' },
  { method: 'GET', path: '/events', does: 'Server-sent events: the values there are, then each change.', takes: [['?names=a,b', 'only these']], example: (at) => `curl -N "${at}/events?names=speed"`, answer: 'data: {"speed": 5}' },
  { method: 'POST', path: '/run', does: "Loads the project's program unless it is the one there, and runs it. Answers when it runs.", example: (at) => `curl -X POST ${at}/run`, answer: '{}' },
  { method: 'POST', path: '/stop', does: 'Safe stop: the program ends, the devices switch off.', example: (at) => `curl -X POST ${at}/stop`, answer: '{}' },
  { method: 'GET', path: '/ws', does: 'A WebSocket: the same in messages on one connection, for a control that writes many times a second. What it holds is let go when it closes.', takes: [['op', 'status, read, watch, write, run or stop'], ['id', 'comes back with the answer; a write without one is answered only when it is refused'], ['names', 'read, watch: which variables; all without it'], ['values, hold, rest', 'write: as above, each with its name']],
    example: (at) => [
      `const ws = new WebSocket('${at.replace('http', 'ws')}/ws')`,
      'ws.onmessage = (m) => console.log(m.data)',
      'ws.onopen = () => {',
      "  ws.send(JSON.stringify({ id: 1, op: 'watch', names: ['speed'] }))",
      "  setInterval(() => ws.send(JSON.stringify({ op: 'write', values: { speed: 5 }, hold: 300 })), 50)",
      '}',
    ].join('\n'), answer: '{"id": 1, "ok": true, "value": {"speed": 0}}\n{"changes": {"speed": 5}}' },
]

export const API_ERRORS: readonly (readonly [status: number, why: string])[] = [
  [400, 'The request is not readable.'],
  [404, 'No such variable or path.'],
  [409, 'The program does not run, the app did not load it (POST /run does), or the app is busy.'],
  [422, 'The value does not fit the variable, or it is read only.'],
  [502, 'The board refused, or the program did not start.'],
  [503, 'The app is not connected to a board.'],
  [504, 'The app did not answer in time.'],
]
