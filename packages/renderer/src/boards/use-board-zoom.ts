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

export const installBoardZoomPort = (port?: BoardZoomPort): void => {
  installed = port
}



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

export const useBoardZoom = (): void => {
  useEffect(() => {
    if (installed === undefined) return
    const remembered = readBoardPreferences().zoom
    if (remembered !== undefined) apply(remembered)
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (event.defaultPrevented) return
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
