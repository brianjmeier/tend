/**
 * The diagram theme as this screen resolves it (BD-53): the design
 * system's tokens read back from the document with `getComputedStyle`,
 * and the appearance read from the `data-appearance` mark the app sets on
 * the root, watched so a flip re-themes every diagram on the sheet.
 */

import { useEffect, useMemo, useState } from "react"

import {
  DIAGRAM_TOKENS,
  diagramThemeOf,
  type DiagramAppearance,
  type DiagramTheme,
  type DiagramTokens,
} from "../../../kit/src/board-diagram-theme"

/** The root's appearance mark; light when it wears none. */
export const appearanceMarkOf = (root: Element | undefined | null): DiagramAppearance =>
  root?.getAttribute("data-appearance") === "dark" ? "dark" : "light"

/**
 * The tokens as the browser resolves them: each `--color-<name>` is set
 * as a probe's colour and read back computed, which turns a `color-mix`
 * or an alpha into a colour the theme can composite. A token the sheet
 * does not define (a test with no stylesheet) reads empty and falls back
 * in `diagramThemeOf`.
 */
export const readDiagramTokens = (document: Document): DiagramTokens => {
  const tokens: Record<string, string> = {}
  const view = document.defaultView
  if (view === null || document.body === null) return tokens
  const probe = document.createElement("span")
  probe.setAttribute("aria-hidden", "true")
  probe.style.position = "absolute"
  probe.style.visibility = "hidden"
  document.body.appendChild(probe)
  try {
    for (const name of DIAGRAM_TOKENS) {
      probe.style.color = `var(--color-${name})`
      const color = view.getComputedStyle(probe).color
      if (typeof color === "string" && color !== "") tokens[name] = color
    }
    const font = view.getComputedStyle(document.documentElement).getPropertyValue("--font-sans")
    if (typeof font === "string" && font.trim() !== "") tokens["font-sans"] = font.trim()
  } finally {
    probe.remove()
  }
  return tokens
}

/** The appearance mark, live: a flip on the root re-renders. */
export const useAppearanceMark = (): DiagramAppearance => {
  const root = typeof document === "undefined" ? undefined : document.documentElement
  const [appearance, setAppearance] = useState<DiagramAppearance>(() => appearanceMarkOf(root))
  useEffect(() => {
    if (root === undefined || typeof MutationObserver === "undefined") return
    setAppearance(appearanceMarkOf(root))
    const observer = new MutationObserver(() => setAppearance(appearanceMarkOf(root)))
    observer.observe(root, { attributes: true, attributeFilter: ["data-appearance"] })
    return () => observer.disconnect()
  }, [root])
  return appearance
}

/** The theme for the appearance on the root, resolved once per flip. */
export const useDiagramTheme = (): DiagramTheme => {
  const appearance = useAppearanceMark()
  return useMemo(
    () => diagramThemeOf(typeof document === "undefined" ? {} : readDiagramTokens(document), appearance),
    [appearance],
  )
}
