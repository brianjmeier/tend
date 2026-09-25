/**
 * Mermaid sometimes paints a label from the theme over a fill its own
 * renderer chose. The label can then disappear even though the theme's
 * variables pass contrast checks. Inspect the drawing that Mermaid actually
 * laid out, and change only words that do not read on the shapes beneath
 * them. This is one SVG rule for every diagram, with no diagram-type branch.
 */

import { AA_CONTRAST, compositeOver, contrastRatio, parseCssColor, type DiagramTheme } from "../../../kit/src/board-diagram-theme"

const opacityOf = (value: string): number => {
  const trimmed = value.trim()
  return trimmed.endsWith("%") ? Number.parseFloat(trimmed) / 100 : Number(trimmed)
}

/** Return the fill of `element`, including its fill and group opacity. */
const fillOf = (element: Element, root: SVGSVGElement): ReturnType<typeof parseCssColor> => {
  const style = getComputedStyle(element)
  const fill = parseCssColor(style.fill)
  if (fill === undefined) return undefined
  let opacity = fill.a * opacityOf(style.fillOpacity)
  for (let owner: Element | null = element; owner !== null && owner !== root; owner = owner.parentElement) {
    opacity *= opacityOf(getComputedStyle(owner).opacity)
  }
  return { ...fill, a: Math.max(0, Math.min(1, opacity)) }
}

/** The last composited fill at a point in screen coordinates, starting at the
 * diagram paper. SVG geometry supplies its own transforms and painted shape;
 * a transparent path contributes nothing. */
const backingAt = (
  text: SVGTextElement,
  shapes: readonly SVGGeometryElement[],
  paper: string,
  root: SVGSVGElement,
): string => {
  const bounds = text.getBoundingClientRect()
  const point = new DOMPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  let backing = paper
  for (const shape of shapes) {
    if (!(shape.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING)) break
    const matrix = shape.getScreenCTM()
    if (matrix === null) continue
    try {
      if (!shape.isPointInFill(point.matrixTransform(matrix.inverse()))) continue
    } catch { continue }
    const fill = fillOf(shape, root)
    const below = parseCssColor(backing)
    if (fill !== undefined && below !== undefined && fill.a > 0) backing = compositeOver(fill, below)
  }
  return backing
}

/** Improve contrast only where Mermaid's own rendered fills make a label
 * unreadable. The result remains SVG; the normal cleaner still strips links,
 * scripts and unsafe CSS after this pass. */
export const keepMermaidTextReadable = (svg: SVGSVGElement, theme: DiagramTheme): void => {
  const paper = theme.themeVariables.mainBkg ?? theme.themeVariables.primaryColor ?? "#ffffff"
  const shapes = [...svg.querySelectorAll<SVGGeometryElement>("rect,path,circle,ellipse,polygon")]
  const colors = [theme.themeVariables.primaryTextColor, paper, "#000000", "#ffffff"].filter((value): value is string => value !== undefined)
  for (const text of svg.querySelectorAll<SVGTextElement>("text")) {
    const bounds = text.getBoundingClientRect()
    if (!(bounds.width > 0 && bounds.height > 0)) continue
    const ink = getComputedStyle(text).fill
    const backing = backingAt(text, shapes, paper, svg)
    if (contrastRatio(ink, backing) >= AA_CONTRAST) continue
    const best = colors.reduce((choice, candidate) => contrastRatio(candidate, backing) > contrastRatio(choice, backing) ? candidate : choice)
    text.style.setProperty("fill", best)
  }
}
