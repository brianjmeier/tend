/** What the page saw of a pointer, and where it was: a witness that records
 *  every pointer event the window receives (its type, what kind of pointer,
 *  the pressure, the tilt, the contact's size) and every dblclick the
 *  browser makes of two of them, so a scenario can state as a fact that a
 *  pen with pressure and tilt reached the board rather than a mouse that
 *  happened to draw, and that a double-tap did fire the dblclick it says
 *  nothing answered; and a marker the video can show, since Playwright's
 *  recording draws no cursor and a CDP touch or pen leaves no trace of its
 *  own. Both run in the page through `page.addInitScript`, so they name
 *  only what a browser has and nothing from this module. */

export type PointerEventSeen = {
  readonly type: string
  readonly pointerType: string
  readonly pressure: number
  readonly tiltX: number
  readonly tiltY: number
  readonly width: number
  readonly height: number
}

export type PointerSummary = {
  /** The pointer events seen; a dblclick is counted apart. */
  readonly events: number
  /** The dblclicks the browser fired from the presses seen. */
  readonly doubleClicks: number
  /** Every kind seen, sorted: ["pen"], ["touch"], ["mouse", "touch"]… */
  readonly pointerTypes: readonly string[]
  /** Over the events with a button down (pressure above 0): the lightest and the firmest. */
  readonly pressure: { readonly min: number; readonly max: number } | null
  /** Every tilt pair seen, as "x/y", sorted. */
  readonly tilts: readonly string[]
  /** The widest contact seen, in CSS pixels. */
  readonly widestContact: number
}

declare global {
  interface Window {
    __boardProofPointers?: PointerEventSeen[]
  }
}

/** Records every pointerdown, pointermove, pointerup and dblclick the
 *  window receives. A dblclick is a MouseEvent, so it carries no pointer
 *  type of its own: it is kept by its type alone. */
export const installPointerWitnessInPage = (): (() => void) => {
  const seen: PointerEventSeen[] = []
  window.__boardProofPointers = seen
  const onPointer = (event: Event) => {
    const pointer = event as PointerEvent
    seen.push({
      type: pointer.type,
      pointerType: pointer.type === "dblclick" ? "" : String(pointer.pointerType ?? ""),
      pressure: Number(pointer.pressure ?? 0),
      tiltX: Number(pointer.tiltX ?? 0),
      tiltY: Number(pointer.tiltY ?? 0),
      width: Number(pointer.width ?? 0),
      height: Number(pointer.height ?? 0),
    })
  }
  const types = ["pointerdown", "pointermove", "pointerup", "dblclick"]
  for (const type of types) window.addEventListener(type, onPointer, { capture: true, passive: true })
  return () => {
    for (const type of types) window.removeEventListener(type, onPointer, { capture: true })
    if (window.__boardProofPointers === seen) delete window.__boardProofPointers
  }
}

/** Also runs in the page: hands over what was seen and starts afresh. */
export const takePointersFromPage = (): readonly PointerEventSeen[] => window.__boardProofPointers?.splice(0) ?? []

const hundredths = (n: number): number => Math.round(n * 100) / 100

export const summarizePointers = (seen: readonly PointerEventSeen[]): PointerSummary => {
  const events = seen.filter((event) => event.type !== "dblclick")
  const pressed = events.filter((event) => event.pressure > 0).map((event) => event.pressure)
  return {
    events: events.length,
    doubleClicks: seen.length - events.length,
    pointerTypes: [...new Set(events.map((event) => event.pointerType))].sort(),
    pressure: pressed.length === 0 ? null : { min: hundredths(Math.min(...pressed)), max: hundredths(Math.max(...pressed)) },
    tilts: [...new Set(events.map((event) => `${event.tiltX}/${event.tiltY}`))].sort(),
    widestContact: hundredths(events.reduce((widest, event) => Math.max(widest, event.width, event.height), 0)),
  }
}

/** A dot that follows each pointer the page receives, drawn above everything
 *  and taking no input: a small dot for a mouse, a wide translucent disc
 *  the size of the contact for a finger (one per touch), a dot that grows
 *  with pressure for a pen. It hides while `<html data-board-proof-marker="hidden">`
 *  so a step screenshot shows the board alone. */
export const installPointerMarkerInPage = (): (() => void) => {
  const marks = new Map<number, HTMLElement>()
  const colours: Record<string, string> = { mouse: "rgba(30, 90, 220, 0.85)", touch: "rgba(220, 90, 30, 0.45)", pen: "rgba(120, 30, 200, 0.85)" }
  const hidden = () => document.documentElement.dataset.boardProofMarker === "hidden"
  /* Watches the hiding flag; started with the first mark, since an init
     script runs before the document has an element to watch. */
  const observer = new MutationObserver(() => {
    for (const mark of marks.values()) mark.style.opacity = hidden() ? "0" : (mark.dataset.shown ?? "0")
  })
  const markOf = (id: number): HTMLElement => {
    const held = marks.get(id)
    if (held !== undefined) return held
    if (marks.size === 0) observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-board-proof-marker"] })
    const mark = document.createElement("div")
    mark.setAttribute("data-board-proof-mark", String(id))
    mark.style.cssText =
      "position:fixed;left:0;top:0;border-radius:50%;pointer-events:none;z-index:2147483647;transform:translate(-50%,-50%);box-sizing:border-box;border:2px solid rgba(255,255,255,0.9);will-change:left,top"
    document.documentElement.appendChild(mark)
    marks.set(id, mark)
    return mark
  }
  const onPointer = (event: Event) => {
    const pointer = event as PointerEvent
    const mark = markOf(pointer.pointerId)
    const kind = pointer.pointerType || "mouse"
    const contact = kind === "touch" ? Math.max(28, pointer.width || 0) : kind === "pen" ? 8 + 16 * (pointer.pressure || 0) : 12
    mark.style.width = `${contact}px`
    mark.style.height = `${contact}px`
    mark.style.background = colours[kind] ?? colours.mouse!
    mark.style.left = `${pointer.clientX}px`
    mark.style.top = `${pointer.clientY}px`
    const down = pointer.type === "pointerdown" || (pointer.type === "pointermove" && pointer.buttons > 0)
    /* The opacity it shows at when not hidden, kept so a screenshot's
       hiding can be undone without waiting for the next event. */
    mark.dataset.shown = down ? "1" : kind === "touch" ? "0" : "0.55"
    mark.style.opacity = hidden() ? "0" : mark.dataset.shown
    if ((pointer.type === "pointerup" || pointer.type === "pointercancel") && kind === "touch") {
      mark.remove()
      marks.delete(pointer.pointerId)
    }
  }
  const types = ["pointerdown", "pointermove", "pointerup", "pointercancel"]
  for (const type of types) window.addEventListener(type, onPointer, { capture: true, passive: true })
  return () => {
    for (const type of types) window.removeEventListener(type, onPointer, { capture: true })
    observer.disconnect()
    for (const mark of marks.values()) mark.remove()
    marks.clear()
  }
}
