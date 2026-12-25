# REST API of the running program

Programs on this computer read and write the variables of the program on the connected board by name, run it and stop it. The desktop app
serves it; it is off until turned on in **Project, App settings, REST API** (port 2138 unless changed there), which has each request with an
example to copy.

It listens on `127.0.0.1` alone and has no login: whoever may run a program on this computer may ask. A request that names another host, or
that a web page of another site sends, is refused (403). A page served from `localhost` may ask (CORS).

Base: `http://127.0.0.1:2138/api/v1`. Bodies and answers are JSON; an error is `{"error": "…"}`. `localhost` works too, but on Windows a client may lose 0.2 s
on each connection to it, trying IPv6 first.

| Request | Does |
| --- | --- |
| `GET /status` | `connected`, `project`, `board`, `running`, `safe` (the board is in its safe state), `ready` (variables may be written) |
| `GET /variables`, `?names=a,b` | All variables, or these: `name`, `type`, `count`, `writable`, `value` |
| `PATCH /variables` | Writes several: `{"speed": 5, "enabled": true}`. All of them or, when one is refused, none. Held: `?hold=500` |
| `GET /variables/{name}` | One variable |
| `PUT /variables/{name}` | Writes one: `{"value": 5}`; held: `{"value": 5, "hold": 500, "rest": 0}` |
| `GET /events`, `?names=a,b` | Server-sent events: first the values there are, then each change, `data: {"speed": 5}` |
| `POST /run` | Loads the project's program unless it is the one there, and runs it; answers when it runs |
| `POST /stop` | Safe stop: the program ends, the devices switch off |
| `GET /ws` | A WebSocket: the same in messages, on one connection |

**Names** are the ones the app shows: `speed`, in a folder `motor.speed`, an element of an array `gains[1]` (in a URL `gains%5B1%5D`).

**Values** are a number, `true` / `false`, a text, or a list for an array. A value that does not fit the type is refused, never rounded or
cut. `value` is `null` until the board has sent one; the board follows a limited number of variables at a time, those after it stay `null`.

**A write** is taken at the program's next pass, after which the program may write the variable itself. Of values written faster than the
board takes them, only the newest of each variable is sent, whether a client or the Remote view wrote it.

**A held write** does not stay when its client is gone: with `hold` (50 to 60000 ms) the variable goes to its `rest` unless it is written
again in that time, by anyone; a write without `hold` ends the hold. `rest` is 0, `false` or an empty text unless the write says it. A
control that must not stay on, a throttle, is held for a few times the pace it is written at. When the app itself ends or loses the board,
nothing is left to write the rest: against that there is the dead-man of the app's session (Project, Bluetooth, Advanced), which puts the board into
its safe state. A write without `hold` stays as it is when its client ends.

## WebSocket

`ws://127.0.0.1:2138/api/v1/ws` takes a JSON object a message, for a client that writes many times a second or follows the values. `op` says
what it asks, the other fields are those of the request of the same name:

| Message | Does |
| --- | --- |
| `{"op": "status"}` | As `GET /status` |
| `{"op": "read", "names": ["speed"]}` | As `GET /variables` |
| `{"op": "watch", "names": ["speed"]}` | Answers with the values, then tells each change: `{"changes": {"speed": 5}}`. Another `watch` takes its place |
| `{"op": "write", "values": {"speed": 5}, "hold": 300, "rest": {"speed": 0}}` | As `PATCH /variables` |
| `{"op": "run"}`, `{"op": "stop"}` | As `POST /run`, `POST /stop` |

The answer is `{"ok": true, "value": …}` or `{"ok": false, "status": 422, "error": "…"}`, with the `id` of the message when it had one. A write
without an `id` is answered only when it is refused. What a client holds goes to its rest at once when its connection ends; one that does not
answer the server's pings is taken as gone after 10 s at most.

```js
const ws = new WebSocket('ws://127.0.0.1:2138/api/v1/ws')
ws.onmessage = (m) => console.log(m.data)
ws.onopen = () => {
  ws.send(JSON.stringify({ id: 1, op: 'watch', names: ['speed'] }))
  setInterval(() => ws.send(JSON.stringify({ op: 'write', values: { speed: 5 }, hold: 300 })), 50)
}
```

## Errors

| Status | Why |
| --- | --- |
| 400 | The request is not readable |
| 404 | No such variable or path |
| 409 | The program does not run, or the app did not load it since the board started (`POST /run` does), or the app is busy |
| 422 | The value does not fit the variable, or it is read only |
| 502 | The board refused, or the program did not start |
| 503 | The app is not connected to a board |
| 504 | The app did not answer in time |

## Examples

```sh
curl http://127.0.0.1:2138/api/v1/variables
curl -X PUT http://127.0.0.1:2138/api/v1/variables/speed -d '{"value": 5}'
curl -N "http://127.0.0.1:2138/api/v1/events?names=speed"
```
