import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react"

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'

const focusablesIn = (container: HTMLElement): readonly HTMLElement[] =>
  [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.closest("[hidden]") === null && item.closest('[aria-hidden="true"]') === null)

const trapTabKey = (event: KeyboardEvent<HTMLElement>, container: HTMLElement): void => {
  if (event.key !== "Tab") return
  const items = focusablesIn(container)
  const first = items[0]
  const last = items[items.length - 1]
  if (first === undefined || last === undefined) {
    event.preventDefault()
    return
  }
  const active = document.activeElement
  if (!items.some((item) => item === active)) {
    event.preventDefault()
    ;(event.shiftKey ? last : first).focus()
    return
  }
  if (event.shiftKey && active === first) {
    event.preventDefault()
    last.focus()
    return
  }
  if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}

export const ALWAYS_RETURNS_FOCUS = (): boolean => true

export const useOverlayFocus = (root: RefObject<HTMLElement | null>, into: string, returnsFocus: () => boolean): ((event: KeyboardEvent<HTMLElement>) => void) => {
  const [opener] = useState<Element | null>(() => document.activeElement)
  const returning = useRef(returnsFocus)
  returning.current = returnsFocus
  useEffect(() => {
    const element = root.current
    if (element === null) return
    const target = [...element.querySelectorAll<HTMLElement>(into)].find((item) => !(item as HTMLButtonElement).disabled)
    ;(target ?? element).focus()
    return () => {
      if (returning.current() && opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])
  return useCallback((event: KeyboardEvent<HTMLElement>) => {
    if (root.current !== null) trapTabKey(event, root.current)
  }, [root])
}
