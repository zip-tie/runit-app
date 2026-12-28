import { createContext, useContext, useEffect } from 'react'
import type { ReactNode } from 'react'
import { usePersistedChoice, usePersistedFlag } from '@ui/hooks/useStorage'
import { useAppZoom } from './useAppZoom'

/*
 * The app's own choices, remembered on this computer: the theme, its leading colour and the interface scale, how a field is drawn (a descriptor field says what it may be drawn as,
 * `control`: slider, switch; these say whether the user wants that, both on until turned off) and whether the built-in board
 * profiles are changed in place (off: unlocking one makes a copy).
 */

export interface AppPrefs {
  readonly theme: 'dark' | 'light'
  setTheme(theme: 'dark' | 'light'): void
  /** The leading colour: what is chosen or pressed. The other one is for icons, counts and links. */
  readonly accent: 'orange' | 'blue'
  setAccent(accent: 'orange' | 'blue'): void
  /** The desktop app's interface scale. */
  readonly zoom: ReturnType<typeof useAppZoom>
  /** A number with a range (`control: slider`) is a slider, not a number field. */
  readonly sliders: boolean
  /** A choice of two (`control: switch`) is a switch, not a list. */
  readonly switches: boolean
  /** A built-in board profile is unlocked and changed in place (its changes kept over it until Restore), not copied. */
  readonly builtInEdits: boolean
  setSliders(on: boolean): void
  setSwitches(on: boolean): void
  setBuiltInEdits(on: boolean): void
}

/** For a screen drawn outside the app's tree (find/picture.tsx). */
export const Prefs = createContext<AppPrefs>({ theme: 'dark', setTheme: () => undefined, accent: 'orange', setAccent: () => undefined, zoom: { zoom: undefined, setZoom: () => undefined }, sliders: true, switches: true, builtInEdits: false, setSliders: () => undefined, setSwitches: () => undefined, setBuiltInEdits: () => undefined })

export const useAppPrefs = (): AppPrefs => useContext(Prefs)

export function AppPrefsProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = usePersistedChoice('runit.theme', ['dark', 'light'] as const, 'dark')
  useEffect(() => {
    document.documentElement.classList.toggle('theme-light', theme === 'light')
  }, [theme])
  const [accent, setAccent] = usePersistedChoice('runit.accent', ['orange', 'blue'] as const, 'orange')
  useEffect(() => {
    document.documentElement.classList.toggle('accent-blue', accent === 'blue')
  }, [accent])
  const zoom = useAppZoom()
  const [sliders, setSliders] = usePersistedFlag('runit.app.sliders', true)
  const [switches, setSwitches] = usePersistedFlag('runit.app.switches', true)
  const [builtInEdits, setBuiltInEdits] = usePersistedFlag('runit.app.builtInProfileEdits', false)
  return <Prefs.Provider value={{ theme, setTheme, accent, setAccent, zoom, sliders, switches, builtInEdits, setSliders, setSwitches, setBuiltInEdits }}>{children}</Prefs.Provider>
}
