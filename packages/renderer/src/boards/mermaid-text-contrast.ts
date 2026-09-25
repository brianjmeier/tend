/**
 * Mermaid sometimes paints a label or an outline over a backing that hides
 * it even though the theme's variables pass contrast checks. Inspect the
 * drawing Mermaid actually laid out and adjust only paint that does not
 * read on its backing. The rules apply to every diagram without knowing
 * its type.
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
  target: Element,
  point: DOMPoint,
  shapes: readonly SVGGeometryElement[],
  paper: string,
  root: SVGSVGElement,
): string => {
  let backing = paper
  for (const shape of shapes) {
    if (shape === target || !(shape.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)) break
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
    const backing = backingAt(text, new DOMPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2), shapes, paper, svg)
    if (contrastRatio(ink, backing) >= AA_CONTRAST) continue
    const best = colors.reduce((choice, candidate) => contrastRatio(candidate, backing) > contrastRatio(choice, backing) ? candidate : choice)
    text.style.setProperty("fill", best)
  }
}

/** Keep painted outlines distinct from the colour directly beneath them.
 *  This applies to every SVG geometry, whatever diagram produced it. */
export const keepMermaidStrokesReadable = (svg: SVGSVGElement, theme: DiagramTheme): void => {
  const paper = theme.themeVariables.mainBkg ?? theme.themeVariables.primaryColor ?? "#ffffff"
  const shapes = [...svg.querySelectorAll<SVGGeometryElement>("rect,path,circle,ellipse,polygon,line,polyline")]
  for (const shape of shapes) {
    const style = getComputedStyle(shape)
    const stroke = parseCssColor(style.stroke)
    if (stroke === undefined || stroke.a <= 0 || !(Number.parseFloat(style.strokeWidth) > 0)) continue
    const matrix = shape.getScreenCTM()
    if (matrix === null) continue
    let point: DOMPoint
    try {
      const length = shape.getTotalLength()
      if (!(length > 0)) continue
      const at = shape.getPointAtLength(length / 2)
      point = new DOMPoint(at.x, at.y).matrixTransform(matrix)
    } catch { continue }
    let backing = backingAt(shape, point, shapes, paper, svg)
    const ownFill = fillOf(shape, svg)
    const below = parseCssColor(backing)
    if (ownFill !== undefined && below !== undefined && ownFill.a > 0) backing = compositeOver(ownFill, below)
    let opacity = stroke.a * opacityOf(style.strokeOpacity)
    for (let owner: Element | null = shape; owner !== null && owner !== svg; owner = owner.parentElement) {
      opacity *= opacityOf(getComputedStyle(owner).opacity)
    }
    if (!(opacity > 0)) continue
    const backingColor = parseCssColor(backing)
    if (backingColor === undefined) continue
    const visible = compositeOver({ ...stroke, a: Math.max(0, Math.min(1, opacity)) }, backingColor)
    if (contrastRatio(visible, backing) >= 3) continue
    const colors = [theme.themeVariables.lineColor, theme.themeVariables.primaryTextColor, "#000000", "#ffffff"]
      .filter((value): value is string => value !== undefined)
    const best = colors.reduce((choice, candidate) => contrastRatio(candidate, backing) > contrastRatio(choice, backing) ? candidate : choice)
    shape.style.setProperty("stroke", best)
    shape.style.setProperty("stroke-opacity", "1")
  }
}
