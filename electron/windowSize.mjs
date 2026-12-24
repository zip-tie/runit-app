/* The least size of the desktop window. The frame needs MIN_VIEW css px across (src/ui/layout/panelWidth.ts, held to it by
 * panelWidth.test.ts); the window's own border comes on top. */
const VIEW = { width: 940, height: 480 }
const BORDER = { width: 16, height: 40 }

/** The least window at `zoom`, no larger than the screen's work area. */
export const minimumSize = (zoom, area) => ({
  width: Math.min(area.width, Math.ceil(VIEW.width * zoom) + BORDER.width),
  height: Math.min(area.height, Math.ceil(VIEW.height * zoom) + BORDER.height),
})
