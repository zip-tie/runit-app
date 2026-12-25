import { useCallback, useEffect, useRef, useState } from 'react'

/** The element `ref` is put on, alone on the whole screen while `on` (Esc leaves it too). */
export function useFullscreen() {
  const element = useRef<HTMLDivElement>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const look = () => setOn(document.fullscreenElement !== null && document.fullscreenElement === element.current)
    document.addEventListener('fullscreenchange', look)
    return () => document.removeEventListener('fullscreenchange', look)
  }, [])
  const toggle = useCallback(() => {
    // A refusal (the page may not) leaves everything as it is.
    void (document.fullscreenElement ? document.exitFullscreen() : element.current?.requestFullscreen())?.catch(() => undefined)
  }, [])
  return { ref: element, on, toggle }
}

export type Fullscreen = ReturnType<typeof useFullscreen>
