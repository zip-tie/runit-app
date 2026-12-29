import { errorText } from '../errorText'
import type { ServiceCatalog } from '../catalog/services'
import { bundledLinkDefinitions, bundledServiceCatalog, errorCatalog, STREAM_NAMES } from '../definitions'
import type { LinkDefinitions, StreamName } from '../definitions'
import { serviceCall } from '../protocol/calls'
import { decodeFrame, decodeHello, encodeControl, encodeHello } from '../protocol/frame'
import type { Frame, Hello, Request } from '../protocol/frame'
import type { BleChannel, BleDeviceRef, BlePlatform, OpenSpec } from '../transport/types'
import { CommandClient, CommandError } from './commands'
import type { CommandOptions } from './commands'
import type { LinkDiagnostic, LinkOptions, LinkState, LinkStatus, ReconnectPolicy, SessionInfo, StreamFrame } from './linkTypes'
import { peersCall, readPeers } from './sessions'

export type { LinkDiagnostic, LinkOptions, LinkState, LinkStatus, ReconnectPolicy, SessionInfo, StreamFrame } from './linkTypes'

/** The dead-man's command and field in the sys service's descriptor (sys_system.md "Remote"). */
export const DEADMAN_COMMANDS = { service: 'SYS', set: 'DEADMAN', timeout: 'timeout_ms' } as const

/*
 * The link to one board over BLE: the session (sys_session.md), the commands, the streams, and a connection that keeps itself up.
 *
 *   - Opening is one call of the platform: the runIT service, written on its session characteristic, heard on the same one
 *     and on the ones with no session the board has (`logs`: the log lines, `telemetry`: the watches' entries). The platform
 *     takes and gives whole frames, however they travel (transport/types.ts). Then the session: this client's HELLO (its id as
 *     the source, a boot id of its own), until the board answers with a HELLO (its id, boot id, build) that names this client's
 *     boot id, and one more HELLO when the board is not open yet; then SESSION PEERS for this session's dead-man. The first HELLO
 *     names the board's last boot id, so a session the board still has open goes on. Nothing is subscribed: the board's setup links
 *     its errors and events to the session and its logs and watches to their characteristics.
 *   - Every frame has the header of cmd.md: an ANSWER settles its request (seq and key), a PUSH is a stream by its key (a
 *     module's number: `errors`, `events`, `logs`, `watches`, `remote`), a CONTROL is the session's own.
 *   - With the dead-man on, something goes to the board at least every third of its time (a PING when nothing else does). A HELLO
 *     with a new boot id (the board restarted), or one that does not name this client (the board ended the session), fails the
 *     requests on the way and opens the session again. `disconnect()` sends NO_SESSION first: the board ends the session at once
 *     and frees the client's id.
 *   - A link that drops by itself is reopened at once (the first attempt has no delay), the delays growing to a ceiling, until
 *     `disconnect()`. A request on the wire when it drops fails `link-lost` (it may have run); one given while the link comes back
 *     waits for it, up to `waitForLinkMs`.
 *   - A write that fails recycles the link, and so do requests that stop being answered (`stallAfter` timeouts in a row): after
 *     a GATT change the OS invalidates the handles and reports no disconnect. A change the app makes itself goes through
 *     `changeTable`, which opens the link again before anything else is sent.
 */

const DEFAULT_RECONNECT: ReconnectPolicy = { delaysMs: [0, 100, 250, 500, 1000, 2000], maxAttempts: Number.POSITIVE_INFINITY, openTimeoutMs: 10_000 }

/** The HELLO is sent again this often while the session opens. */
const HELLO_RETRY_MS = 500
/** `disconnect()` waits at most this long for its NO_SESSION to be written: a link that hangs still closes. */
const BYE_WAIT_MS = 300

/** The board answers SYS BYE and then ends the connection, each within this time. */
const BOARD_LEAVES_MS = 500
/** How long the board has to be back after its table changed. */
const TABLE_BACK_MS = 30_000

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Where a device really is: the link to its board, and its id there. */
export interface DeviceRoute {
  readonly link: RunitLink
  readonly device: number
}

export class RunitLink {
  readonly defs: LinkDefinitions
  readonly commands: CommandClient
  readonly clientId: number
  /** The catalog its commands are sent with (`LinkOptions.catalog`): `Services` on this link takes it. */
  get catalog(): ServiceCatalog { return this.ownCatalog ?? bundledServiceCatalog() }
  private readonly ownCatalog: ServiceCatalog | undefined
  /**
   * Where a device of this board is, by its id here (the app sets it): an alias is asked for on the board its device is
   * on, so the app never goes over two hops. Undefined for one on a board the app does not reach. Absent: every device
   * is on this board.
   */
  deviceRoute?: (device: number) => DeviceRoute | undefined
  private readonly policy: ReconnectPolicy | undefined
  private readonly waitForLinkMs: number
  private readonly spec: OpenSpec
  private readonly streamNames: ReadonlyMap<number, StreamName>
  private readonly statusHandlers = new Set<(status: LinkStatus) => void>()
  private readonly streamHandlers = new Set<(frame: StreamFrame) => void>()
  private readonly diagnosticHandlers = new Set<(diagnostic: LinkDiagnostic) => void>()
  private readonly waiters = new Set<{ resolve: () => void; reject: (error: Error) => void }>()
  /** This client's boot id, one per link, never 0: the board sees another one as a client that started over. */
  private readonly bootId = 1 + Math.floor(Math.random() * 0xffffffff)
  /** The boot id of the board's last HELLO; 0: none came yet. */
  private boardBootId = 0
  private channel: BleChannel | undefined
  private generation = 0
  private wanted = false
  private looping = false
  private reopening = false
  private current: BleDeviceRef | undefined
  private status: LinkStatus = { state: 'idle' }
  private sessionInfo: SessionInfo | undefined
  private helloWaiter: ((hello: Hello) => void) | undefined
  /** The board said a hello that does not name this client since the session began to open. */
  private unnamed = false
  private lastSentAt = 0
  private pinger: ReturnType<typeof setInterval> | undefined

  /** The board at its other end is the simulated one. */
  get simulated(): boolean { return this.platform.simulated === true }

  constructor(
    private readonly platform: BlePlatform,
    options: LinkOptions = {},
  ) {
    this.defs = options.defs ?? bundledLinkDefinitions()
    this.ownCatalog = options.catalog
    this.clientId = options.clientId ?? this.defs.src.clientFirst
    const { src } = this.defs
    if (!Number.isInteger(this.clientId) || this.clientId < src.clientFirst || this.clientId > src.clientLast) throw new RangeError(`A client's id is ${src.clientFirst}..${src.clientLast}, not ${this.clientId}.`)
    this.policy = options.reconnect === false ? undefined : { ...DEFAULT_RECONNECT, ...options.reconnect }
    this.waitForLinkMs = options.waitForLinkMs ?? 5000
    const { gatt } = this.defs
    this.spec = { service: gatt.service, write: gatt.session, notify: [gatt.session], optional: [gatt.logs, gatt.telemetry] }
    this.streamNames = new Map(STREAM_NAMES.map((name) => [this.defs.streams[name], name]))
    this.commands = new CommandClient({
      defs: this.defs,
      src: this.clientId,
      send: (frame) => this.sendFrame(frame),
      errors: options.errors ?? errorCatalog(),
      timeoutMs: options.timeoutMs,
      maxInFlight: options.maxInFlight,
      stallAfter: options.stallAfter,
      onStall: () => this.recycle('The board stopped answering.'),
      onSendFailed: (error) => this.recycle(`A write failed: ${errorText(error)}`),
    })
  }

  get state(): LinkState {
    return this.status.state
  }

  get device(): BleDeviceRef | undefined {
    return this.current
  }

  /** The open session; undefined while there is none. */
  get session(): SessionInfo | undefined {
    return this.sessionInfo
  }

  /**
   * Sets the dead-man of this client's session on the board (SYS DEADMAN: 0 is off, else 150..60000 ms; its end enters the safe
   * state) and keeps the pings to it: a PING whenever nothing was sent for a third of it.
   */
  async setDeadman(ms: number): Promise<void> {
    if (!this.sessionInfo) throw new CommandError('There is no session with the board.', 'closed')
    const call = serviceCall(this.catalog, DEADMAN_COMMANDS.service, DEADMAN_COMMANDS.set, { [DEADMAN_COMMANDS.timeout]: ms }, 'write')
    await this.commands.request(call.request, { label: call.label })
    if (!this.sessionInfo) return
    this.sessionInfo = { ...this.sessionInfo, deadmanMs: ms, safety: ms > 0 }
    this.startPings()
  }

  /* ---- connection ---- */

  /**
   * Opens the link to `device` and keeps it open. By default one attempt: a failure throws and the link stays idle (a chooser the
   * user closed, a board that is off). With `retry` the attempts follow the reconnect policy until one works.
   */
  async connect(device: BleDeviceRef, options: { retry?: boolean } = {}): Promise<void> {
    if (this.status.state === 'closed') throw new CommandError('The link is closed.', 'closed')
    if (this.wanted) await this.disconnect()
    this.current = device
    this.wanted = true
    if (options.retry && this.policy) {
      void this.keepOpen(undefined, 'connecting')
      await this.whenConnected(Number.POSITIVE_INFINITY)
      return
    }
    this.setStatus({ state: 'connecting' })
    try {
      await this.openOnce()
    } catch (error) {
      this.wanted = false
      this.setStatus({ state: 'idle', reason: errorText(error) })
      throw error
    }
  }

  /** Drops the link on purpose and stops reconnecting. */
  async disconnect(): Promise<void> {
    this.wanted = false
    const channel = this.channel
    // The board ends this client's session now, not at its dead-man: until then it holds the client's id, and the same client
    // on another link (MQTT after BLE, BLE after MQTT) is refused (ERR_SESSION_CLIENT_TAKEN).
    if (channel && this.sessionInfo) {
      const bye = this.sendFrame(encodeControl(this.defs, this.clientId, this.defs.control.noSession)).catch(() => undefined)
      await Promise.race([bye, sleep(BYE_WAIT_MS)])
    }
    this.drop('not-connected', 'The link was disconnected.')
    this.rejectWaiters('The link was disconnected.')
    if (this.status.state !== 'closed') this.setStatus({ state: 'idle' })
    await channel?.close().catch(() => undefined)
  }

  /**
   * Runs `work`, which changes the board's Bluetooth services, and resolves when the link can be used again. On a platform that
   * holds the board's table the link is opened again after it, so nothing is sent on a handle that is gone. The board applies its
   * changes a moment after the last one, or when the client leaves: `work` sends all of them together, to change the table once.
   */
  async changeTable(work: () => Promise<unknown>): Promise<void> {
    try {
      await work()
    } finally {
      if (this.platform.holdsTable && this.policy && this.channel) await this.openAgain()
    }
  }

  /** Leaves the board (SYS BYE: its session ends as a goodbye, not a lost link) and comes back, the dead-man as it was. */
  private async openAgain(): Promise<void> {
    const { channel, sessionInfo } = this
    // The board ends the connection, not this side: Windows keeps one its app let go for 3 s, and nothing opens until then.
    let off: (() => void) | undefined
    const gone = new Promise<void>((resolve) => { off = this.onStatus(() => { if (this.channel !== channel) resolve() }) })
    const bye = serviceCall(this.catalog, DEADMAN_COMMANDS.service, 'BYE')
    await this.commands.request(bye.request, { label: bye.label, timeoutMs: BOARD_LEAVES_MS }).catch(() => undefined)
    await Promise.race([gone, sleep(BOARD_LEAVES_MS)])
    off?.()
    if (this.channel === channel) this.recycle('The board changed its Bluetooth services.')
    await this.whenConnected(TABLE_BACK_MS)
    const deadman = sessionInfo?.deadmanMs ?? 0
    if (this.sessionInfo && this.sessionInfo.deadmanMs !== deadman) await this.setDeadman(deadman)
  }

  async close(): Promise<void> {
    await this.disconnect()
    this.commands.close()
    this.setStatus({ state: 'closed' })
  }

  /* ---- requests ---- */

  /** The router's output for the request. Waits for a link that is coming back; fails `not-connected` when there is none to wait for. */
  async request(request: Request, options?: CommandOptions): Promise<Uint8Array> {
    await this.ready()
    return this.commands.request(request, options)
  }

  /* ---- events ---- */

  onStatus(handler: (status: LinkStatus) => void): () => void {
    this.statusHandlers.add(handler)
    return () => this.statusHandlers.delete(handler)
  }

  /** Every PUSH frame, of any stream. */
  onStream(handler: (frame: StreamFrame) => void): () => void {
    this.streamHandlers.add(handler)
    return () => this.streamHandlers.delete(handler)
  }

  /** The frames of one stream, their data. */
  on(name: StreamName, handler: (data: Uint8Array, frame: StreamFrame) => void): () => void {
    return this.onStream((frame) => {
      if (frame.name === name) handler(frame.data, frame)
    })
  }

  onDiagnostic(handler: (diagnostic: LinkDiagnostic) => void): () => void {
    this.diagnosticHandlers.add(handler)
    return () => this.diagnosticHandlers.delete(handler)
  }

  /* ---- opening and keeping ---- */

  private async openOnce(): Promise<void> {
    const device = this.current
    if (!device) throw new Error('No board chosen.')
    const generation = ++this.generation
    const opening = this.platform.open(device, this.spec, {
      onFrame: (characteristic, frame) => {
        if (generation === this.generation) this.onFrame(characteristic, frame)
      },
      onDropped: (characteristic, reason) => {
        if (generation === this.generation) this.diagnose({ kind: 'dropped', characteristic, reason })
      },
      onClosed: (reason) => {
        if (generation === this.generation) this.lost(reason)
      },
    })
    const limit = this.policy?.openTimeoutMs ?? DEFAULT_RECONNECT.openTimeoutMs
    let timer: ReturnType<typeof setTimeout> | undefined
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`The board did not open within ${limit} ms.`)), limit)
    })
    let channel: BleChannel
    try {
      channel = await Promise.race([opening, expired])
    } catch (error) {
      void opening.then((late) => late.close()).catch(() => undefined) // an open that finishes after we gave up must not stay open
      throw error
    } finally {
      clearTimeout(timer)
    }
    if (generation !== this.generation || !this.wanted) {
      await channel.close().catch(() => undefined)
      throw new CommandError('The link was disconnected while it was opening.', 'not-connected')
    }
    this.channel = channel
    try {
      await this.openSession(limit)
    } catch (error) {
      if (this.channel === channel) this.channel = undefined
      this.endSession()
      await channel.close().catch(() => undefined)
      throw error
    }
    if (generation !== this.generation) throw new CommandError('The link dropped while the session opened.', 'not-connected')
    this.setStatus({ state: 'connected' })
    this.resolveWaiters()
  }

  /** HELLO until the board answers with one that names this client, then SESSION PEERS for this session's dead-man; the PINGs start. */
  private async openSession(limitMs: number): Promise<void> {
    this.sessionInfo = undefined
    this.unnamed = false
    const answered = new Promise<Hello>((resolve) => (this.helloWaiter = resolve))
    const deadline = Date.now() + limitMs
    let hello: Hello | undefined
    try {
      while (!hello) {
        if (Date.now() > deadline) {
          // Heard but never answered: the board refuses this client's id, which another app's open session has.
          throw new Error(this.unnamed
            ? 'The board is there, but it opens no session: another app is probably connected to it. Disconnect or close that app, then try again.'
            : `The board did not open a session within ${limitMs} ms.`)
        }
        await this.sendHello(false)
        hello = await Promise.race([answered, sleep(HELLO_RETRY_MS).then(() => undefined)])
      }
    } finally {
      this.helloWaiter = undefined
    }
    this.sessionInfo = { clientId: this.clientId, boardId: hello.id, bootId: hello.bootId, buildId: hello.buildId, deadmanMs: 0, safety: false }
    if (!hello.open) await this.sendHello(true) // the board opens its side with it, before the requests come
    const call = peersCall(this.catalog)
    const peers = readPeers(call, await this.commands.request(call.request, { label: call.label }), this.defs.src.none)
    const mine = peers.find((peer) => peer.open && peer.peerId === this.clientId)
    this.sessionInfo = { ...this.sessionInfo, deadmanMs: mine?.deadmanMs ?? 0, safety: mine?.safety ?? false }
    this.startPings()
  }

  private endSession(): void {
    this.sessionInfo = undefined
    this.helloWaiter = undefined
    clearInterval(this.pinger)
    this.pinger = undefined
  }

  /** With the board's dead-man on: a PING whenever nothing went to the board for a third of its time (less a margin for the radio). */
  private startPings(): void {
    clearInterval(this.pinger)
    this.pinger = undefined
    const time = this.sessionInfo?.deadmanMs ?? 0
    if (time <= 0) return
    this.pinger = setInterval(() => {
      if (!this.sessionInfo || !this.channel) return
      if (Date.now() - this.lastSentAt >= (time / 3) * 0.7) void this.sendFrame(encodeControl(this.defs, this.clientId, this.defs.control.ping)).catch(() => undefined)
    }, Math.max(20, time / 10))
  }

  /** This client's HELLO: whose it has (the board's boot id) and whether the session is open here. */
  private sendHello(open: boolean): Promise<void> {
    return this.sendFrame(encodeHello(this.defs, { id: this.clientId, bootId: this.bootId, peerBootId: this.boardBootId, open }))
  }

  /** The rules of sys_session.md "Flow", the client's side of them. */
  private onControl(frame: Frame): void {
    const hello = decodeHello(this.defs, frame)
    if (!hello) return
    this.boardBootId = hello.bootId
    const named = hello.peerBootId === this.bootId
    if (this.helloWaiter) {
      if (named) {
        this.helloWaiter(hello)
        this.helloWaiter = undefined
      } else {
        this.unnamed = true
        void this.sendHello(false).catch(() => undefined) // the board has not this client's hello: the answer names the board
      }
      return
    }
    const session = this.sessionInfo
    if (!session) return
    if (session.bootId !== hello.bootId) return this.reopenSession('The board restarted.')
    if (!named) return this.reopenSession('The board ended the session.')
    if (session.boardId !== hello.id) {
      // The same start under another id (the app gave it one): the session goes on.
      this.sessionInfo = { ...session, boardId: hello.id }
      this.statusHandlers.forEach((handler) => handler(this.status))
    }
    if (!hello.open) void this.sendHello(true).catch(() => undefined) // the one that opens the board's side was lost
  }

  /** The board has no session with this client any more: the requests on the way are lost, the session opens again. */
  private reopenSession(reason: string): void {
    if (this.reopening || !this.channel) return
    this.reopening = true
    this.endSession()
    this.commands.cancelAll('link-lost', reason)
    const channel = this.channel
    this.setStatus({ state: 'reconnecting', reason, attempt: 0 })
    this.openSession(this.policy?.openTimeoutMs ?? DEFAULT_RECONNECT.openTimeoutMs)
      .then(() => {
        if (this.channel !== channel) return
        this.setStatus({ state: 'connected' })
        this.resolveWaiters()
      })
      .catch((error: unknown) => {
        if (this.channel !== channel) return
        this.recycle(`The session did not open again: ${errorText(error)}`)
      })
      .finally(() => {
        if (this.channel === channel) this.reopening = false
      })
  }

  /** Gives up the channel and what runs on it: its callbacks are ignored from here, the requests on the way fail. */
  private drop(code: 'not-connected' | 'link-lost', message: string): void {
    this.channel = undefined
    this.generation++
    this.reopening = false
    this.endSession()
    this.commands.cancelAll(code, message)
  }

  /** The link dropped by itself; `closing` is the close of the old link, awaited before a new one opens. */
  private lost(reason: string, closing?: Promise<unknown>): void {
    if (!this.channel) return
    this.drop('link-lost', `The link dropped: ${reason}`)
    if (this.wanted && this.policy) {
      this.setStatus({ state: 'reconnecting', reason, attempt: 0 })
      void this.keepOpen(closing)
    } else {
      this.wanted = false
      this.setStatus({ state: 'idle', reason })
      this.rejectWaiters(reason)
    }
  }

  /** Closes the link and opens it again: a platform that finds the board still connected would reuse the old one, and its late close drop the new. */
  private recycle(reason: string): void {
    const channel = this.channel
    if (channel) this.lost(reason, channel.close().catch(() => undefined))
  }

  /** Attempts to open until one works, `disconnect()` is called, or the policy gives up; `state` is what the attempts are shown as (a first connection is not a lost one). */
  private async keepOpen(before?: Promise<unknown>, state: 'connecting' | 'reconnecting' = 'reconnecting'): Promise<void> {
    const policy = this.policy
    if (!policy || this.looping) return
    this.looping = true
    try {
      await before
      for (let attempt = 0; this.wanted; attempt++) {
        this.setStatus({ state, reason: this.status.reason, attempt })
        const wait = policy.delaysMs[Math.min(attempt, policy.delaysMs.length - 1)] ?? 0
        if (wait > 0) await sleep(wait)
        if (!this.wanted) return
        try {
          await this.openOnce()
          return
        } catch (error) {
          // Disconnected meanwhile: the link is idle, an attempt that failed for it says nothing.
          if (!this.wanted) return
          this.setStatus({ state, reason: errorText(error), attempt })
          if (attempt + 1 >= policy.maxAttempts) {
            this.wanted = false
            this.setStatus({ state: 'idle', reason: errorText(error) })
            this.rejectWaiters(errorText(error))
            return
          }
        }
      }
    } finally {
      this.looping = false
    }
  }

  /* ---- frames ---- */

  private sendFrame(frame: Uint8Array): Promise<void> {
    if (!this.channel) return Promise.reject(new Error('The link is down.'))
    this.lastSentAt = Date.now()
    return this.channel.write(frame)
  }

  private onFrame(characteristic: number, bytes: Uint8Array): void {
    const frame = decodeFrame(this.defs, bytes)
    const { kind } = this.defs
    if (!frame) return this.diagnose({ kind: 'not-a-frame', characteristic, length: bytes.length })
    const session = characteristic === this.defs.gatt.session
    if (session && frame.kind === kind.control) this.onControl(frame)
    else if (session && frame.kind === kind.answer) this.commands.onAnswer(frame)
    else if (frame.kind === kind.push) this.emitStream(frame, session)
    else this.diagnose({ kind: 'not-a-frame', characteristic, length: bytes.length })
  }

  private emitStream(frame: Frame, session: boolean): void {
    const name = this.streamNames.get(frame.key)
    if (!name) this.diagnose({ kind: 'unknown-stream', key: frame.key })
    const stream: StreamFrame = {
      key: frame.key,
      ...(name ? { name } : {}),
      src: frame.src,
      ...(session ? { seq: frame.seq } : {}),
      urgent: (frame.flags & this.defs.flags.urgent) !== 0,
      data: frame.data,
      at: Date.now(),
    }
    this.streamHandlers.forEach((handler) => handler(stream))
  }

  private diagnose(diagnostic: LinkDiagnostic): void {
    this.diagnosticHandlers.forEach((handler) => handler(diagnostic))
  }

  /* ---- waiting for the link ---- */

  private ready(): Promise<void> {
    if (this.status.state === 'connected') return Promise.resolve()
    if (this.status.state === 'connecting' || this.status.state === 'reconnecting') return this.whenConnected(this.waitForLinkMs)
    return Promise.reject(new CommandError('The board is not connected.', 'not-connected'))
  }

  private whenConnected(ms: number): Promise<void> {
    if (this.status.state === 'connected') return Promise.resolve()
    return new Promise((resolve, reject) => {
      const timer = Number.isFinite(ms) ? setTimeout(() => waiter.reject(new CommandError(`The board did not come back within ${ms} ms.`, 'not-connected')), ms) : undefined
      const waiter = {
        resolve: () => {
          clearTimeout(timer)
          this.waiters.delete(waiter)
          resolve()
        },
        reject: (error: Error) => {
          clearTimeout(timer)
          this.waiters.delete(waiter)
          reject(error)
        },
      }
      this.waiters.add(waiter)
    })
  }

  private resolveWaiters(): void {
    for (const waiter of [...this.waiters]) waiter.resolve()
  }

  private rejectWaiters(reason: string): void {
    for (const waiter of [...this.waiters]) waiter.reject(new CommandError(reason, 'not-connected'))
  }

  private setStatus(status: LinkStatus): void {
    const same = status.state === this.status.state && status.attempt === this.status.attempt && status.reason === this.status.reason
    this.status = status
    if (!same) this.statusHandlers.forEach((handler) => handler(status))
  }
}
