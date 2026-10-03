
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
  readonly events: number
  readonly doubleClicks: number
  readonly pointerTypes: readonly string[]
  readonly pressure: { readonly min: number; readonly max: number } | null
  readonly tilts: readonly string[]
  readonly widestContact: number
}

declare global {
  interface Window {
    __boardProofPointers?: PointerEventSeen[]
  }
}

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

export const installPointerMarkerInPage = (): (() => void) => {
  const marks = new Map<number, HTMLElement>()
  const colours: Record<string, string> = { mouse: "rgba(30, 90, 220, 0.85)", touch: "rgba(220, 90, 30, 0.45)", pen: "rgba(120, 30, 200, 0.85)" }
  const hiding = document.createElement("style")
  hiding.textContent = 'html[data-board-proof-marker="hidden"] [data-board-proof-mark] { visibility: hidden !important; }'
  const markOf = (id: number): HTMLElement => {
    const held = marks.get(id)
    if (held !== undefined) return held
    if (!hiding.isConnected) document.documentElement.appendChild(hiding)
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
    const isDown = pointer.type === "pointerdown" || (pointer.type === "pointermove" && pointer.buttons > 0)
    mark.style.opacity = isDown ? "1" : kind === "touch" ? "0" : "0.55"
    if ((pointer.type === "pointerup" || pointer.type === "pointercancel") && kind === "touch") {
      mark.remove()
      marks.delete(pointer.pointerId)
    }
  }
  const types = ["pointerdown", "pointermove", "pointerup", "pointercancel"]
  for (const type of types) window.addEventListener(type, onPointer, { capture: true, passive: true })
  return () => {
    for (const type of types) window.removeEventListener(type, onPointer, { capture: true })
    hiding.remove()
    for (const mark of marks.values()) mark.remove()
    marks.clear()
  }
}
