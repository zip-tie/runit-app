/* The widths of the two side panels. A panel is never narrower than MIN_PANEL (nor than its header's buttons, `barWidth`), never wider than its maximum, and leaves the centre
 * column MIN_CENTER wide (its action bar's buttons); a collapsed panel is the icon bar (COLLAPSED_WIDTH). Pure, so a test can hold the rules. */

/** A bar button (Layout.css `--bar-button`, 44) with `--bar-inset` (8) on both sides and the 1px borders. */
export const COLLAPSED_WIDTH = 62
export const MIN_PANEL = 200
export const MAX_PANEL = 500
export const MAX_RIGHT_PANEL = 520
/** The frame floats its columns as cards: this much of the window's edge and between two columns (Layout.css `--frame-gap`). */
export const FRAME_GAP = 6
/** What the gaps and the edges take from the window: a left edge, two gaps between three columns, a right edge. */
export const FRAME_SPACE = 4 * FRAME_GAP
/** A header bar's button (Layout.css `--bar-button`), the gap between two (`.right-header` gap) and the bar's inset. */
const BAR_BUTTON = 44
const BAR_GAP = 4
const BAR_INSET = 8
/** The gap between two buttons of the centre's action bar (`.main-action-bar` gap). */
const ACTION_GAP = 10
/** The most buttons the centre's action bar holds: Devices (undo, redo, remove, install, uninstall, reset, suspend, resume, help). */
const ACTION_BUTTONS = 9
/** The centre is never narrower than its action bar with the most buttons: a button never sits past the card's edge. */
export const MIN_CENTER = ACTION_BUTTONS * BAR_BUTTON + (ACTION_BUTTONS - 1) * ACTION_GAP + 2 * BAR_INSET + 2

/** The width a panel's header needs for `buttons` bar buttons in a row: its floor while it holds them (the panel's borders too). */
export const barWidth = (buttons: number): number => buttons * BAR_BUTTON + Math.max(0, buttons - 1) * BAR_GAP + 2 * BAR_INSET + 2

/** A bar button of the centre at its narrowest (Layout.css `.main-action-bar button`), a pill beside the buttons (`remote-mark`,
 * `profile-mark`) at its narrowest, and the share of the bar's width one gap takes at most (`column-gap`). */
const NARROW_BUTTON = 28
const NARROW_PILL = 56
const GAP_SHARE = 0.016
/** What stands in the bar besides buttons and pills: the spacer and a note or two, no wider than their gaps. */
const LOOSE_ITEMS = 3

/** The least width of the centre in which its action bar, squeezed, still shows every button: with `pills` pills in it. */
export const narrowCentre = (pills: number): number =>
  Math.ceil((ACTION_BUTTONS * NARROW_BUTTON + pills * NARROW_PILL + 2 * BAR_INSET + 2) / (1 - GAP_SHARE * (ACTION_BUTTONS + pills + LOOSE_ITEMS - 1)))

/** The most buttons the right panel's header holds: Code with more boards (toggle, safe stop, run, live, debug, write, console, boards, link). */
const HEADER_BUTTONS = 9
/** The least window the frame fits in: the left panel collapsed, the right one open, one pill in the bar. The desktop window goes no
 * narrower (electron/windowSize.mjs). */
export const MIN_VIEW = COLLAPSED_WIDTH + barWidth(HEADER_BUTTONS) + narrowCentre(1) + FRAME_SPACE

/** One arrow key on a resize handle moves the edge this far. */
export const KEY_STEP = 16

/**
 * The width a panel may have: `width` wanted, `other` the width of the other panel, `view` the width of the window, `max` the
 * panel's own ceiling. The window decides first (the centre keeps MIN_CENTER), then the ceiling, then the floor.
 */
export const clampWidth = (width: number, other: number, view: number, max = MAX_PANEL): number =>
  Math.round(Math.min(Math.max(MIN_PANEL, view - other - MIN_CENTER - FRAME_SPACE), max, Math.max(MIN_PANEL, width)))

/** The left panel, open or collapsed: `usual`ly, and `anyway` while the centre has no use for it. */
export interface LeftOpen {
  readonly usual: boolean
  readonly anyway: boolean
}

/** Whether the left panel is open; `unused`: what the centre shows has no use for it, so it is collapsed unless opened there. */
export const leftIsOpen = (left: LeftOpen, unused: boolean): boolean => (unused ? left.anyway : left.usual)

/** The left panel opened or collapsed by the user. Collapsed while `unused`, it is as it was once the centre has a use for it. */
export const leftAfter = (left: LeftOpen, unused: boolean, open: boolean): LeftOpen =>
  ({ usual: unused && !open ? left.usual : open, anyway: unused && open })

export interface FrameWants {
  readonly view: number
  readonly leftOpen: boolean
  readonly rightOpen: boolean
  readonly leftWidth: number
  readonly rightWidth: number
  /** The buttons in each panel's header: the panel is never narrower than they are. */
  readonly leftButtons: number
  readonly rightButtons: number
  /** The pills in the centre's action bar. */
  readonly pills: number
}

/**
 * How the frame is drawn: the width of each panel, whether there is room for the left one and whether it shows. With both open and no room left for the
 * centre's action bar the left panel gives way: it is drawn collapsed until the right one closes.
 */
export const fitPanels = (want: FrameWants): { readonly left: number; readonly right: number; readonly leftFits: boolean; readonly leftShown: boolean } => {
  const leftFloor = Math.max(MIN_PANEL, barWidth(want.leftButtons))
  const rightFloor = Math.max(MIN_PANEL, barWidth(want.rightButtons))
  const leftFits = !want.rightOpen || leftFloor + rightFloor + narrowCentre(want.pills) + FRAME_SPACE <= want.view
  const leftShown = want.leftOpen && leftFits
  return {
    leftFits,
    leftShown,
    left: Math.max(leftFloor, clampWidth(want.leftWidth, want.rightOpen ? want.rightWidth : COLLAPSED_WIDTH, want.view)),
    right: Math.max(rightFloor, clampWidth(want.rightWidth, leftShown ? want.leftWidth : COLLAPSED_WIDTH, want.view, MAX_RIGHT_PANEL)),
  }
}

/** The width of the window; a default where there is none (a test, a server). */
export const viewWidth = (): number => (typeof window === 'undefined' ? 1920 : window.innerWidth)
