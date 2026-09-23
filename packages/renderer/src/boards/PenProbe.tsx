/**
 * The Pencil probe's face (BD-42): a band across the top of the sheet,
 * under the islands and clear of the tool strip, that prints what the
 * window has received since the page opened, and the five-minute script
 * that fills it in, in one line. It listens on the window in the capture phase,
 * passively, and takes no input of its own (`pointer-events: none`), so the
 * board beneath sees every event exactly as it would without the probe; the
 * fold and the summary are `pen-probe.ts`. It is shown only under
 * `?probe=pen`, and nothing it gathers leaves the page.
 *
 * The summary is reprinted on each discrete event (a press, a lift, a
 * dblclick, a viewport change) and every fifteenth animation frame while
 * moves stream in, never per move, so the printing does not distort the
 * rate it prints.
 *
 * The band is short and bounded: it stands below the boards island and the
 * zoom pill, its facts flow as one wrapped run and its script as one line,
 * so it leaves the sheet's boxes — the ones the script taps and double-taps,
 * whose editor opens beneath it — in view, on a short iPad in Safari's
 * chrome too, and it stops above the strip in any case.
 */

import { useEffect, useRef, useState } from "react"

import { pointerSample, PROBE_SCRIPT, PROBE_START, probeStep, probeSummary, scrollSample, type ApiPresence, type Contact, type MoveRate, type ProbeSample, type ProbeSummary, type Range } from "./pen-probe"

/** Where the frames come from: the animation frame, unless a test plays them by hand. Returns the stop. */
export type ProbeFrames = (onFrame: (t: number) => void) => () => void

/** What the probe reads of the visual viewport: its scale and size, and its `resize` and `scroll`. */
export type ProbeViewport = Pick<VisualViewport, "scale" | "width" | "height" | "addEventListener" | "removeEventListener">

const animationFrames: ProbeFrames = (onFrame) => {
  let handle = 0
  const loop = (t: number): void => {
    onFrame(t)
    handle = requestAnimationFrame(loop)
  }
  handle = requestAnimationFrame(loop)
  return () => cancelAnimationFrame(handle)
}

const FRAMES_PER_PRINT = 15

const POINTER_TYPES = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const

const hz = (value: number | null): string => (value === null ? "—" : `${value.toFixed(value >= 100 ? 0 : 1)} Hz`)
const range = (held: Range | null, digits: number): string => (held === null ? "—" : `${held.min.toFixed(digits)} … ${held.max.toFixed(digits)}`)
const contact = (held: Contact | null): string => (held === null ? "—" : `${held.width.toFixed(0)} × ${held.height.toFixed(0)} px`)
const api = (held: ApiPresence): string => (held === "present" ? "present" : held === "absent" ? "absent" : "no move yet")
const yesNo = (held: boolean): string => (held ? "yes" : "no")
const rate = (held: MoveRate): string => `${hz(held.plainHz)} · coalesced ${hz(held.coalescedHz)} · ${held.moves} moves`

type Line = { readonly key: string; readonly label: string; readonly value: string }

const linesOf = (summary: ProbeSummary): readonly Line[] => {
  const types = summary.pointerTypes.length === 0 ? "none yet" : summary.pointerTypes.join(", ")
  const moves = Object.entries(summary.moves).map(([type, held]): Line => ({ key: `moves-${type}`, label: `${type} moves`, value: rate(held) }))
  const tilt = summary.tilt === null ? "—" : `x ${range(summary.tilt.x, 0)}° · y ${range(summary.tilt.y, 0)}°`
  return [
    { key: "pointer-types", label: "pointers", value: types },
    ...(moves.length === 0 ? [{ key: "moves-none", label: "moves", value: "— (write with the Pencil)" }] : moves),
    { key: "frame-hz", label: "frames", value: hz(summary.frameHz) },
    { key: "coalesced", label: "getCoalescedEvents", value: api(summary.coalescedApi) },
    { key: "predicted", label: "getPredictedEvents", value: `${api(summary.predicted.api)}${summary.predicted.api === "present" ? ` · ${summary.predicted.moves} moves carried some, ${summary.predicted.most} at most` : ""}` },
    { key: "pressure", label: "pressure", value: range(summary.pressure, 2) },
    { key: "tilt", label: "tilt", value: tilt },
    { key: "hover", label: "hover", value: summary.hover.moves === 0 ? "not seen" : `yes · ${rate(summary.hover)}` },
    { key: "fingertip", label: "fingertip", value: contact(summary.fingertip) },
    { key: "palm", label: "palm", value: `${contact(summary.palm)} · ${summary.contacts} contact${summary.contacts === 1 ? "" : "s"}` },
    { key: "dblclick", label: "dblclick", value: `${yesNo(summary.doubleClicks > 0)} · ${summary.doubleClicks} dblclick${summary.doubleClicks === 1 ? "" : "s"} · ${summary.taps} touch tap${summary.taps === 1 ? "" : "s"}` },
    { key: "pinched", label: "pinched", value: `${yesNo(summary.chrome.pinched)} · scale ${summary.chrome.maxScale.toFixed(2)}` },
    { key: "gesture", label: "gesture", value: summary.chrome.gesture.seen ? `yes · scale ${summary.chrome.gesture.maxScale.toFixed(2)}` : "not seen" },
    { key: "rubber-band", label: "rubber-band", value: `${yesNo(summary.chrome.rubberBanded)} · ${summary.chrome.maxOverscroll} px${summary.chrome.scrolled ? " · scrolled" : ""}` },
    { key: "viewport", label: "viewport shrank", value: summary.chrome.viewportShrank === null ? "no visualViewport" : `${summary.chrome.viewportShrank} px` },
  ]
}

export const PenProbe = ({
  frames = animationFrames,
  viewport = window.visualViewport ?? null,
  onSample,
}: {
  /** Test seam: the animation frames, played by hand. */
  readonly frames?: ProbeFrames
  /** The page's visual viewport; null where the browser has none. A test hands in its own. */
  readonly viewport?: ProbeViewport | null
  /** Test seam: told each sample the probe takes, so a test can see what it heard — and, once unmounted, that it hears nothing. */
  readonly onSample?: (sample: ProbeSample) => void
}) => {
  const state = useRef(PROBE_START)
  const [summary, setSummary] = useState(() => probeSummary(PROBE_START))

  useEffect(() => {
    const take = (sample: ProbeSample): void => {
      state.current = probeStep(state.current, sample)
      onSample?.(sample)
    }
    const print = (): void => setSummary(probeSummary(state.current))
    const onPointer = (event: Event): void => {
      take(pointerSample(event as PointerEvent))
      if (event.type !== "pointermove") print()
    }
    const onDoubleClick = (event: Event): void => {
      take({ kind: "dblclick", t: event.timeStamp })
      print()
    }
    /* Whatever scrolled: the document, measured as the window against its
       scrolling element, or an element of the page (the mobile page's root
       is the scroller there), whose scroll event bubbles to nothing. */
    const onScroll = (event: Event): void => {
      const target = event.target
      if (target instanceof Element) take(scrollSample(event.timeStamp, target))
      else {
        const scrolling = document.scrollingElement
        take(
          scrollSample(event.timeStamp, {
            scrollLeft: window.scrollX,
            scrollTop: window.scrollY,
            scrollWidth: scrolling?.scrollWidth ?? 0,
            scrollHeight: scrolling?.scrollHeight ?? 0,
            clientWidth: window.innerWidth,
            clientHeight: window.innerHeight,
          }),
        )
      }
      print()
    }
    const viewportSample = (t: number): ProbeSample | null => (viewport === null ? null : { kind: "viewport", t, scale: viewport.scale, width: viewport.width, height: viewport.height })
    const onViewport = (event: Event): void => {
      const sample = viewportSample(event.timeStamp)
      if (sample === null) return
      take(sample)
      print()
    }
    const onGesture = (event: Event): void => {
      take({ kind: "gesture", t: event.timeStamp, scale: Number((event as Event & { scale?: number }).scale ?? 1) })
      print()
    }
    const capture: AddEventListenerOptions = { capture: true, passive: true }
    for (const type of POINTER_TYPES) window.addEventListener(type, onPointer, capture)
    window.addEventListener("dblclick", onDoubleClick, capture)
    window.addEventListener("scroll", onScroll, capture)
    viewport?.addEventListener("resize", onViewport)
    viewport?.addEventListener("scroll", onViewport)
    /* WebKit's own pinch events, where they exist; nowhere else fires them. */
    window.addEventListener("gesturechange", onGesture, capture)
    /* The viewport as it stands now: the height a keyboard is measured against. */
    const atMount = viewportSample(performance.now())
    if (atMount !== null) {
      take(atMount)
      print()
    }
    let counted = 0
    const stopFrames = frames((t) => {
      take({ kind: "frame", t })
      counted += 1
      if (counted % FRAMES_PER_PRINT === 0) print()
    })
    return () => {
      for (const type of POINTER_TYPES) window.removeEventListener(type, onPointer, capture)
      window.removeEventListener("dblclick", onDoubleClick, capture)
      window.removeEventListener("scroll", onScroll, capture)
      viewport?.removeEventListener("resize", onViewport)
      viewport?.removeEventListener("scroll", onViewport)
      window.removeEventListener("gesturechange", onGesture, capture)
      stopFrames()
    }
  }, [frames, viewport, onSample])

  return (
    <aside
      data-pen-probe=""
      aria-label="Pencil probe"
      className="pointer-events-none absolute right-[10px] top-[64px] z-[7] flex max-h-[calc(100%-148px)] w-[calc(100%-20px)] max-w-[960px] flex-col gap-2 overflow-hidden rounded-pane border border-line bg-card p-3 text-ink shadow-pop"
    >
      <header className="flex items-baseline justify-between gap-2">
        <span className="text-eyebrow uppercase text-muted">Pencil probe</span>
        <span className="type-mono-fact text-muted">?probe=pen · nothing leaves this page</span>
      </header>
      <dl className="m-0 flex flex-wrap gap-x-4 gap-y-0 font-mono text-meta leading-snug">
        {linesOf(summary).map((line) => (
          <div key={line.key} className="flex min-w-0 gap-x-2">
            <dt className="whitespace-nowrap text-muted">{line.label}</dt>
            <dd data-probe={line.key} className="m-0 min-w-0 break-words">
              {line.value}
            </dd>
          </div>
        ))}
      </dl>
      <ol className="m-0 flex list-none flex-wrap gap-x-4 gap-y-0 pl-0 text-meta leading-snug text-ink">
        {PROBE_SCRIPT.map((step, index) => (
          <li key={step}>
            <span className="text-muted">{index + 1}</span> {step}
          </li>
        ))}
      </ol>
    </aside>
  )
}
