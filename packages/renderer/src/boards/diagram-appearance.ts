
import { useEffect, useMemo, useState } from "react"

import {
  DIAGRAM_TOKENS,
  diagramThemeOf,
  type DiagramAppearance,
  type DiagramTheme,
  type DiagramTokens,
} from "../../../kit/src/board-diagram-theme"

export const appearanceMarkOf = (root: Element | undefined | null): DiagramAppearance =>
  root?.getAttribute("data-appearance") === "dark" ? "dark" : "light"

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

export const useDiagramTheme = (): DiagramTheme => {
  const appearance = useAppearanceMark()
  return useMemo(
    () => diagramThemeOf(typeof document === "undefined" ? {} : readDiagramTokens(document), appearance),
    [appearance],
  )
}
