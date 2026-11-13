import { useEffect, useLayoutEffect, useState, type RefObject } from "react"

export type Size = { readonly width: number; readonly height: number }

export const useMeasuredSize = (measured: RefObject<HTMLElement | null>, guess: Size): Size => {
  const [size, setSize] = useState(guess)
  const measure = () => {
    const rect = measured.current?.getBoundingClientRect()
    if (rect === undefined || rect.width === 0 || rect.height === 0) return
    setSize((held) => (rect.width !== held.width || rect.height !== held.height ? { width: rect.width, height: rect.height } : held))
  }
  useLayoutEffect(measure)
  useEffect(() => {
    if (typeof ResizeObserver === "undefined" || measured.current === null) return
    const observer = new ResizeObserver(measure)
    observer.observe(measured.current)
    return () => observer.disconnect()
  }, [])
  return size
}
