/**
 * ⌘+ / ⌘− scale the whole window: more board in view or bigger cards,
 * without touching any column's own width. ⌘0 stands it back up.
 *
 * The scaling itself is the shell's: a narrow Rust command hands the factor
 * to the webview's own page zoom, which rescales CSS pixels whole — every
 * rect, pointer, and written length stays in one coordinate space, so no
 * drag or resize math has to know about it. The port is installed once by
 * the Tauri entry, the way the external-link door is. Without a shell — the
 * browser harness, a test — nothing is installed, nothing is intercepted,
 * and the browser's own ⌘+ already does exactly this.
 *
 * The factor is a drawing preference like a column width — it lives in the
 * board preferences document and never rides the wire.
 */
import { invoke } from "@tauri-apps/api/core"
import { useEffect } from "react"

import {
  BOARD_ZOOM_BOUNDS,
  readBoardPreferences,
  setBoardZoom,
} from "./board-preferences"

export interface BoardZoomPort {
  readonly apply: (factor: number) => Promise<void>
}

let installed: BoardZoomPort | undefined

/** Installs the shell's zoom, or clears it when called with nothing. */
export const installBoardZoomPort = (port?: BoardZoomPort): void => {
  installed = port
}

export const createTauriBoardZoomPort = (): BoardZoomPort => ({
  apply: (factor) => invoke("native_set_zoom", { factor }),
})

const STEP = 0.1

const stepOf = (key: string): number | null | undefined =>
  key === "=" || key === "+"
    ? STEP
    : key === "-"
      ? -STEP
      : key === "0"
        ? null
        : undefined

const stepped = (zoom: number, step: number): number =>
  Math.round(
    Math.min(
      BOARD_ZOOM_BOUNDS.maximum,
      Math.max(BOARD_ZOOM_BOUNDS.minimum, zoom + step),
    ) * 10,
  ) / 10

const apply = (factor: number): void => {
  installed?.apply(factor).catch((error: unknown) => {
    console.error("The shell refused the zoom.", error)
  })
}

/** The shell's ⌘ zoom keys, listened for while the component stands. */
export const useBoardZoom = (): void => {
  useEffect(() => {
    if (installed === undefined) return
    /* The scale this person left the last launch at. */
    const remembered = readBoardPreferences().zoom
    if (remembered !== undefined) apply(remembered)
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (event.defaultPrevented) return
      /* The terminal owns these chords for its own font. */
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(".terminal-panel, [data-terminal]") !== null
      ) {
        return
      }
      const step = stepOf(event.key)
      if (step === undefined) return
      event.preventDefault()
      const standing = readBoardPreferences().zoom ?? 1
      const next = step === null ? 1 : stepped(standing, step)
      if (next === standing) return
      setBoardZoom(next)
      apply(next)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
}
