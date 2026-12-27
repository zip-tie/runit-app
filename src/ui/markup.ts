/*
 * The markup of the app's data files (a widget of the Remote, a part of the device canvas): a file may come from anyone, so what it
 * draws is held to a list of elements and attributes. Nothing in the lists loads or runs anything.
 */

export interface AllowedMarkup {
  readonly tags: ReadonlySet<string>
  readonly attributes: ReadonlySet<string>
}

export const SVG_TAGS = ['svg', 'g', 'path', 'circle', 'rect', 'line', 'text'] as const
export const SVG_ATTRIBUTES = ['class', 'viewBox', 'preserveAspectRatio', 'd', 'cx', 'cy', 'r', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'rx', 'ry', 'width', 'height', 'pathLength', 'transform'] as const

const TOKEN = /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z][a-zA-Z0-9-]*="[^"<>]*")*)\s*(\/?)>|[^<>]+/y

/** What `markup` has that is not allowed, the file's `what` named (`its HTML has <script>`); undefined when it is fine. */
export const markupProblemOf = (what: string, markup: string, { tags, attributes: allowed }: AllowedMarkup): string | undefined => {
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < markup.length) {
    const at = TOKEN.lastIndex
    const token = TOKEN.exec(markup)
    if (!token) return `its ${what} is not readable at "${markup.slice(at, at + 20)}"`
    const [, , tag, attributes = ''] = token
    if (tag === undefined) continue
    if (!tags.has(tag)) return `its ${what} has <${tag}>`
    for (const [, name] of attributes.matchAll(/([a-zA-Z][a-zA-Z0-9-]*)="/g)) if (!allowed.has(name!)) return `its ${what} has the attribute ${name}`
  }
  return undefined
}
