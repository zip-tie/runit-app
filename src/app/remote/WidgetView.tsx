import { useEffect, useLayoutEffect, useRef } from 'react'
import { drawChart } from './chart'
import type { ChartLook } from './chart'
import { channelKey, propOf } from './panel'
import type { RemoteWidget } from './panel'
import type { ChannelState, ControlHands } from './useRemote'
import { channelsNamed } from './widgetLibrary'
import type { WidgetDef } from './widgetLibrary'

/** The room between a control's edge and the ends of its travel, as part of its size: `data-inset`. */
const insetOf = (el: Element): number => Number(el.getAttribute('data-inset') ?? 0)

/** Where the pointer is in `el` along `way` (right, left, up, down), 0 to 1. */
const placeIn = (el: Element, way: string, event: PointerEvent): number => {
  const box = el.getBoundingClientRect()
  const inset = insetOf(el)
  const along = way === 'up' || way === 'down' ? (event.clientY - box.top) / box.height : (event.clientX - box.left) / box.width
  const place = (along - inset) / (1 - 2 * inset)
  return way === 'left' || way === 'up' ? 1 - place : place
}

/** The theme's colours and text as a canvas takes them. */
const chartLook = (el: HTMLElement): ChartLook => {
  const of = getComputedStyle(el)
  return { grid: of.getPropertyValue('--divider'), text: of.getPropertyValue('--muted'), strong: of.getPropertyValue('--active'), font: of.fontFamily, textSize: Number.parseFloat(of.getPropertyValue('--text-sm')) }
}

/**
 * One widget of the panel, drawn from its library entry (widgetLibrary.ts) in a shadow root, so its CSS stays its own; the theme's
 * colours reach it as variables. The HTML was held to a list of plain elements when the entry was read. `hands`: what its controls
 * do while the user drives; without it, it only shows.
 */
export function WidgetView({ widget, def, state, hands }: { widget: RemoteWidget; def: WidgetDef; state: Readonly<Record<string, ChannelState>>; hands?: ControlHands }) {
  const host = useRef<HTMLDivElement>(null)
  const act = useRef(hands)
  act.current = hands
  const latest = useRef({ widget, state })
  latest.current = { widget, state }

  useLayoutEffect(() => {
    const root = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(`:host { display: block; width: 100%; height: 100%; color: var(--active); font-family: var(--font-sans); user-select: none; -webkit-user-select: none; } [data-drag], [data-toggle], [data-hold] { cursor: pointer; touch-action: none; } ${def.css}`)
    root.adoptedStyleSheets = [sheet]
    root.innerHTML = def.html
    const key = (channel: string) => channelKey(widget.id, channel)
    /** A press of one pointer on `el`, held until it is let go wherever that is. */
    const press = (el: Element, start: (event: PointerEvent) => void, move: ((event: PointerEvent) => void) | undefined, end: () => void) => {
      let held: number | undefined
      el.addEventListener('pointerdown', (raw) => {
        const event = raw as PointerEvent
        if (held !== undefined || event.button !== 0 || !act.current) return
        held = event.pointerId
        el.setPointerCapture(event.pointerId)
        start(event)
      })
      if (move) el.addEventListener('pointermove', (event) => { if ((event as PointerEvent).pointerId === held) move(event as PointerEvent) })
      el.addEventListener('lostpointercapture', (event) => {
        if ((event as PointerEvent).pointerId !== held) return
        held = undefined
        end()
      })
    }
    for (const el of root.querySelectorAll('[data-drag]')) {
      const ways = el.getAttribute('data-drag')!.split(/\s+/).map((part) => part.split(':') as [string, string])
      const follow = (event: PointerEvent) => { for (const [channel, way] of ways) act.current?.touch(key(channel), placeIn(el, way, event)) }
      press(el, follow, follow, () => { for (const [channel] of ways) act.current?.letGo(key(channel)) })
    }
    for (const el of root.querySelectorAll('[data-hold]')) {
      const channel = key(el.getAttribute('data-hold')!)
      press(el, () => act.current?.touch(channel, 1), undefined, () => act.current?.letGo(channel))
    }
    for (const el of root.querySelectorAll('[data-toggle]')) press(el, () => act.current?.flip(key(el.getAttribute('data-toggle')!)), undefined, () => undefined)

    // A chart moves on with the time, whether a value came or not.
    const charts = [...root.querySelectorAll<HTMLCanvasElement>('canvas[data-chart]')].map((canvas) => {
      const chart = { canvas, channels: channelsNamed(canvas.getAttribute('data-chart')!), pointer: undefined as number | undefined }
      canvas.addEventListener('pointermove', (event) => { chart.pointer = placeIn(canvas, 'right', event) * canvas.clientWidth })
      canvas.addEventListener('pointerleave', () => { chart.pointer = undefined })
      return chart
    })
    if (charts.length === 0) return
    let frame = requestAnimationFrame(function draw() {
      const { widget: own, state: now } = latest.current
      const prop = (id: string) => propOf(own, def, id)
      const look = chartLook(host.current!)
      for (const { canvas, channels, pointer } of charts) {
        const lines = channels.flatMap((c) => { const line = now[c]?.line; return line ? [{ name: line.name, color: String(prop(`color-${c}`) ?? look.strong), history: line.history() }] : [] })
        drawChart(canvas, lines, { now: performance.now(), windowMs: Number(prop('seconds') ?? 10) * 1000, range: prop('fit') === false ? { min: Number(prop('min') ?? 0), max: Number(prop('max') ?? 1) } : undefined, look, pointer })
      }
      frame = requestAnimationFrame(draw)
    })
    return () => cancelAnimationFrame(frame)
  }, [def, widget.id])

  useEffect(() => {
    const el = host.current!
    const root = el.shadowRoot!
    for (const c of def.channels) {
      const now = state[c.id]
      el.style.setProperty(`--${c.id}`, String(now?.place ?? 0))
      el.toggleAttribute(`data-${c.id}`, now?.on === true)
      el.toggleAttribute(`data-held-${c.id}`, now?.held === true)
      el.toggleAttribute(`data-empty-${c.id}`, now?.place === undefined)
    }
    for (const p of def.props) {
      const value = propOf(widget, def, p.id)!
      if (p.type === 'switch') el.toggleAttribute(`data-p-${p.id}`, value === true)
      else if (p.type === 'choice') el.setAttribute(`data-p-${p.id}`, String(value))
      else if (p.type !== 'text') el.style.setProperty(`--p-${p.id}`, String(value))
    }
    for (const at of root.querySelectorAll('[data-text]')) {
      const [channel, part = 'text'] = at.getAttribute('data-text')!.split(':') as [string, ('from' | 'to' | 'text')?]
      at.textContent = state[channel]?.[part] ?? ''
    }
    for (const at of root.querySelectorAll('[data-prop]')) at.textContent = String(propOf(widget, def, at.getAttribute('data-prop')!) ?? '')
  })

  return <div ref={host} className="remote-widget-body" />
}
