import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

/*
 * The simulated board: the firmware in Espressif's QEMU, as runit-esp builds it for its tests (`tests/qemu`). The build's
 * twin.json says all of it: the emulator, its arguments, the parts of the flash. QEMU connects to a TCP port for each of the
 * board's two serial lines: the console and the simulated hardware's, which tells on QEMU's own output instead. The flash is a file of this app's: a start writes the
 * firmware into it anew and leaves the rest, so what the board stored is there again.
 */

const CONNECT_MS = 20_000
const ERASED = 0xff

const NOT_BUILT = 'The simulated board is not built. In runit-esp run: python tests/qemu/run.py'
const NO_QEMU = 'QEMU is not installed. In an ESP-IDF shell run: python $IDF_PATH/tools/idf_tools.py install qemu-xtensa, then build the simulated board again.'

/** The flash with the firmware's parts written over what the board had (`stored`; an erased flash without it). */
const flashImage = (stored, size, parts) => {
  const image = stored?.length === size ? stored : Buffer.alloc(size, ERASED)
  for (const { at, data } of parts) data.copy(image, at)
  return image
}

/** A port QEMU connects to, once: `port`, and `line`, the socket it opened. */
const listen = () => new Promise((resolve, reject) => {
  const server = net.createServer()
  server.maxConnections = 1
  const line = new Promise((connected) => server.once('connection', (socket) => {
    server.close()
    socket.setNoDelay(true)
    connected(socket)
  }))
  server.once('error', reject)
  server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, line, close: () => server.close() }))
})

/**
 * `buildDir`: the QEMU build of runit-esp; `flashFile`: where the board's flash is kept. `onData(line, bytes)`: from a serial line,
 * 'console' or 'hardware'; `onClosed(reason)`: the board went off by itself.
 */
export const createSimBoard = ({ buildDir, flashFile, onData, onClosed }) => {
  /** The board that is on: its process and its lines, or the promise of them while it starts. */
  let on
  let starting

  const launch = async () => {
    const about = path.join(buildDir, 'twin.json')
    if (!fs.existsSync(about)) throw new Error(NOT_BUILT)
    const twin = JSON.parse(fs.readFileSync(about, 'utf8'))
    if (!twin.qemu || !fs.existsSync(twin.qemu)) throw new Error(NO_QEMU)

    const parts = twin.flash.map(({ at, file }) => ({ at, data: fs.readFileSync(path.join(buildDir, file)) }))
    const stored = fs.existsSync(flashFile) ? fs.readFileSync(flashFile) : undefined
    fs.mkdirSync(path.dirname(flashFile), { recursive: true })
    fs.writeFileSync(flashFile, flashImage(stored, twin.flashSize, parts))

    const [console_, hardware] = await Promise.all([listen(), listen()])
    const put = { flash: flashFile, efuse: path.join(buildDir, twin.efuse), console: console_.port, hardware: hardware.port }
    const args = twin.args.map((arg) => arg.replace(/\{(\w+)\}/g, (_, name) => String(put[name])))
    const qemu = spawn(twin.qemu, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const board = { qemu, lines: undefined }
    // The board's clock runs on while a busy computer keeps the emulator waiting, and its watchdogs then report what is no fault.
    try { if (qemu.pid) os.setPriority(qemu.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL) } catch { /* as it was started */ }
    let said = ''
    qemu.stderr.on('data', (text) => { said = `${said}${text}`.slice(-500) })
    let timer
    const failed = new Promise((_, reject) => {
      const fail = (reason) => reject(new Error(`QEMU did not start: ${said.trim() || reason}`))
      qemu.once('error', (error) => fail(error.message))
      qemu.once('exit', (code) => fail(`exit code ${code}`))
      timer = setTimeout(() => fail('it did not connect'), CONNECT_MS)
    })
    try {
      const [first, second] = await Promise.race([Promise.all([console_.line, hardware.line]), failed])
      board.lines = { console: first, hardware: second }
    } catch (error) {
      qemu.kill()
      throw error
    } finally {
      clearTimeout(timer)
      failed.catch(() => undefined)
      console_.close()
      hardware.close()
    }
    const pass = (name) => (bytes) => { if (on === board) onData(name, new Uint8Array(bytes)) }
    board.lines.console.on('data', pass('console'))
    qemu.stdout.on('data', pass('hardware'))
    for (const socket of Object.values(board.lines)) socket.on('error', () => undefined) // QEMU's end is told by its exit
    qemu.once('exit', (code) => {
      if (on !== board) return
      on = undefined
      onClosed(`The simulated board went off (QEMU ended, code ${code}).${said.trim() ? ` ${said.trim()}` : ''}`)
    })
    return board
  }

  return {
    async start() {
      if (on) return
      starting ??= launch().finally(() => { starting = undefined })
      on = await starting
    },
    async stop() {
      await starting?.catch(() => undefined)
      const board = on
      on = undefined
      if (!board || board.qemu.exitCode !== null) return
      const ended = new Promise((resolve) => board.qemu.once('exit', resolve))
      board.qemu.kill()
      await ended
    },
    /** For the app's own end, which waits for nothing. */
    kill() {
      const board = on
      on = undefined
      board?.qemu.kill()
    },
    write(line, data) {
      const socket = on?.lines[line]
      if (!socket) return Promise.reject(new Error('The simulated board is off.'))
      return new Promise((resolve, reject) => socket.write(Buffer.from(data), (error) => (error ? reject(error) : resolve())))
    },
  }
}
