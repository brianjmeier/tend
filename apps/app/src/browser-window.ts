import type { Scroll } from "./transcript/scroll"
import type { Visibility } from "./transcript/visibility"

const offsetIn = (element: Element | null, within: HTMLElement): { readonly x: number; readonly y: number } => {
  if (!(element instanceof HTMLElement) || element === within) return { x: 0, y: 0 }
  const above = offsetIn(element.offsetParent, within)
  return { x: above.x + element.offsetLeft, y: above.y + element.offsetTop }
}

const entries = (log: HTMLElement): readonly HTMLElement[] => [...log.querySelectorAll<HTMLElement>("[data-entry-key]")]

const rowOf = (entry: HTMLElement): number => Number(entry.dataset.entryKey)

const scrollerOf = (element: HTMLElement): HTMLElement | null => {
  const above = element.parentElement
  if (above === null) return null
  return ["auto", "scroll"].includes(getComputedStyle(above).overflowY) ? above : scrollerOf(above)
}

const MS_IN_A_SECOND = 1000

export const millisecondsOf = (written: string): number => {
  const said = written.trim()
  return said.endsWith("ms") ? parseFloat(said) : parseFloat(said) * MS_IN_A_SECOND
}

export const browserScroll: Scroll = {
  anchor: (log) => {
    const top = log.getBoundingClientRect().top
    const first = entries(log).find((entry) => entry.getBoundingClientRect().bottom > top)
    return first === undefined ? null : { row: rowOf(first), offset: first.getBoundingClientRect().top - top }
  },
  hold: (log, anchor) => {
    const entry = log.querySelector<HTMLElement>(`[data-entry-key="${anchor.row}"]`)
    if (entry === null) return false
    log.scrollTop += entry.getBoundingClientRect().top - log.getBoundingClientRect().top - anchor.offset
    return true
  },
  seen: (log) => {
    const box = log.getBoundingClientRect()
    return entries(log)
      .filter((entry) => {
        const at = entry.getBoundingClientRect()
        return at.bottom > box.top && at.top < box.bottom
      })
      .map(rowOf)
  },
  near: (log, within) => log.scrollTop + log.clientHeight >= log.scrollHeight - within,
  position: (log) => log.scrollTop,
  end: (log) => log.scrollHeight - log.clientHeight,
  bottom: (log) => {
    log.scrollTop = log.scrollHeight
  },
  reveal: (element) => element.scrollIntoView({ block: "start" }),
  resized: (log, changed) => {
    const observer = new ResizeObserver(changed)
    observer.observe(log)
    return () => observer.disconnect()
  },
  size: (element) => {
    const box = element.getBoundingClientRect()
    return { width: box.width, height: box.height }
  },
  place: (element) => ({ width: element.offsetWidth, height: element.offsetHeight }),
  pointed: (document, at) => document.elementFromPoint(at.x, at.y),
  box: (element, within) => ({ ...offsetIn(element, within), width: element.offsetWidth, height: element.offsetHeight }),
  roomAbove: (element) => {
    const scroller = scrollerOf(element)
    return scroller === null ? null : element.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  },
  under: (element, changed) => {
    const scroller = scrollerOf(element)
    const told = (): void => {
      if (scroller === null || scroller.clientHeight === 0) return changed(null)
      changed(Math.min(window.screen.availHeight, scroller.clientHeight - (element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop)))
    }
    told()
    const observer = new ResizeObserver(told)
    observer.observe(element)
    if (scroller !== null) observer.observe(scroller)
    return () => observer.disconnect()
  },
  nearView: (root, elements, marginPx, changed) => {
    if (typeof IntersectionObserver === "undefined") {
      changed(elements.map((element) => ({ element, shown: true })))
      return () => {}
    }
    const observer = new IntersectionObserver(
      (entries) => changed(entries.map((entry) => ({ element: entry.target, shown: entry.isIntersecting }))),
      { root, rootMargin: `${marginPx}px 0px` },
    )
    elements.forEach((element) => observer.observe(element))
    return () => observer.disconnect()
  },
}

export const browserVisibility: Visibility = {
  watch: (changed) => {
    const seen = (): void => changed(document.visibilityState === "hidden" ? "hidden" : "shown")
    document.addEventListener("visibilitychange", seen)
    seen()
    return () => document.removeEventListener("visibilitychange", seen)
  },
  box: (element, changed) => {
    const observer = new IntersectionObserver((entries) => {
      const last = entries.at(-1)
      if (last !== undefined) changed(last.isIntersecting ? "shown" : "hidden")
    })
    observer.observe(element)
    return () => observer.disconnect()
  },
}
