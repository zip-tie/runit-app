/*
 * The look the user chose, as classes of the page's root (AppPrefs.tsx sets them, theme.css gives them their colours). A page in a
 * frame of its own (a guide, the docs) gets the same ones.
 */

export const LOOK_CLASSES = ['theme-light', 'accent-blue'] as const

/** The root's classes of the look, as a frame's page takes them. */
export const rootLook = (): string => LOOK_CLASSES.filter((name) => document.documentElement.classList.contains(name)).join(' ')

/** The script of a frame's page that follows the look: the app sends `{ look }` when it changes. */
export const FOLLOW_LOOK = `
addEventListener('message', (event) => {
  if (event.source !== parent || typeof event.data?.look !== 'string') return
  const now = event.data.look.split(' ')
  for (const name of ${JSON.stringify(LOOK_CLASSES)}) document.documentElement.classList.toggle(name, now.includes(name))
})
`
