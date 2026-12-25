import { useEffect, useLayoutEffect, useRef } from 'react'
import { drawChart } from './chart'
import type { ChartLook } from './chart'
import { channelKey, propOf } from './panel'
import type { RemoteWidget } from './panel'
import { NO_VALUE } from './useRemote'
import type { ChannelState, ControlHands } from './useRemote'
import { channelsNamed, choiceAt, choicesOf } from './widgetLibrary'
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

/** The fields the app puts into a widget (`data-entry`, `data-choice`), before the widget's own CSS. */
const FIELD_CSS = `:is([data-entry], [data-choice]) > * { box-sizing: border-box; width: 100%; min-width: 0; padding: 4px 8px; border: 1px solid var(--divider); border-radius: 8px; outline: none; background: var(--background); color: inherit; font: inherit; }
[data-entry] > *:focus, [data-choice] > *:focus { border-color: var(--accent); } [data-choice] option { background: var(--panel); color: var(--active); font-size: var(--text-md); }`

/** The theme's colours and text as a canvas takes them. */
const chartLook = (el: HTMLElement): ChartLook => {
  const of = getComputedStyle(el)
  return { grid: of.getPropertyValue('--divider'), text: of.getPropertyValue('--muted'), strong: of.getPropertyValue('--active'), font: of.fontFamily, textSize: Number.parseFloat(of.getPropertyValue('--text-sm')) }
}

/** The value a field shows; empty while there is none. */
const textIn = (state: ChannelState | undefined): string => (state === undefined || state.text === NO_VALUE ? '' : state.text)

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
    sheet.replaceSync(`:host { display: block; width: 100%; height: 100%; color: var(--active); font-family: var(--font-sans); user-select: none; -webkit-user-select: none; } [data-drag], [data-toggle], [data-hold] { cursor: pointer; touch-action: none; } ${FIELD_CSS} ${def.css}`)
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

    for (const el of root.querySelectorAll('[data-entry]')) {
      const channel = el.getAttribute('data-entry')!
      const field = document.createElement('input')
      field.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') act.current?.enter(key(channel), field.value)
        // Done with it: the keys drive again.
        if (event.key === 'Enter' || event.key === 'Escape') field.blur()
      })
      field.addEventListener('blur', () => { field.value = textIn(latest.current.state[channel]) })
      el.replaceChildren(field)
    }
    for (const el of root.querySelectorAll('[data-choice]')) {
      const [channel] = el.getAttribute('data-choice')!.split(':')
      const field = document.createElement('select')
      field.addEventListener('change', () => {
        act.current?.enter(key(channel!), field.value)
        field.blur()
      })
      el.replaceChildren(field)
    }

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
    for (const at of root.querySelectorAll('[data-entry]')) {
      const field = at.firstElementChild as HTMLInputElement
      field.disabled = !hands
      if (root.activeElement !== field) field.value = textIn(state[at.getAttribute('data-entry')!])
    }
    for (const at of root.querySelectorAll('[data-choice]')) {
      const [channel, list] = at.getAttribute('data-choice')!.split(':') as [string, string]
      const field = at.firstElementChild as HTMLSelectElement
      const choices = choicesOf(String(propOf(widget, def, list) ?? ''))
      if (choices.length !== field.options.length || choices.some((c, i) => field.options[i]!.value !== c.value || field.options[i]!.text !== c.name)) {
        field.replaceChildren(...choices.map((c) => new Option(c.name, c.value)))
      }
      field.disabled = !hands
      if (root.activeElement !== field) field.selectedIndex = choiceAt(choices, textIn(state[channel]))
    }
    for (const at of root.querySelectorAll('[data-prop]')) at.textContent = String(propOf(widget, def, at.getAttribute('data-prop')!) ?? '')
  })

  return <div ref={host} className="remote-widget-body" />
}
