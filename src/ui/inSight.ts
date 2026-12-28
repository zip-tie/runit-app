export interface Edges { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/**
 * The part of an element that is let be seen by the lists and panels it is in, and by a head that stays at the top of one (its first
 * child, sticky), up to `root` (left out itself): in the window's pixels. undefined: it is turned out of one of them, or has no size.
 */
export const inSight = (el: Element, root?: Element): Edges | undefined => {
  let { left, top, right, bottom } = el.getBoundingClientRect()
  let underHead = true
  for (let at: Element | null = el; at && at !== root; at = at.parentElement) {
    const { overflowY, position } = getComputedStyle(at)
    if (at !== el && overflowY !== 'visible') {
      const edge = at.getBoundingClientRect()
      left = Math.max(left, edge.left); right = Math.min(right, edge.right)
      top = Math.max(top, edge.top); bottom = Math.min(bottom, edge.bottom)
    }
    if (position === 'sticky') underHead = false
    const head: Element | null | undefined = at.parentElement?.firstElementChild
    if (underHead && head && head !== at && getComputedStyle(head).position === 'sticky') top = Math.max(top, head.getBoundingClientRect().bottom)
    if (right - left < 1 || bottom - top < 1) return undefined
    // What is fixed to the window is not cut by what it is in.
    if (position === 'fixed') break
  }
  return { left, top, right, bottom }
}
