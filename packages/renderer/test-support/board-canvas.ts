import { bridgedPages } from "./page-frames"

export const CANVAS_TEST_PROPS = {
  fitting: "whole",
  prefersReducedMotion: () => true,
  pageFrames: bridgedPages({ elementAt: () => null }).frames,
} as const

export const shownViewBox = (svg: Element): readonly [number, number, number, number] => {
  const [x0, y0, w] = svg.getAttribute("viewBox")!.split(" ").map(Number) as [number, number, number, number]
  const style = (svg as SVGSVGElement).style
  const width = parseFloat(style.width) / 3
  const height = parseFloat(style.height) / 3
  const lead = /translate\((\S+)px, (\S+)px\) scale\((\S+)\)/.exec(style.transform)
  const [tx, ty, ratio] = lead === null ? [0, 0, 1] : lead.slice(1).map(Number) as [number, number, number]
  const painted = (3 * width) / w
  const scale = painted * ratio
  const x = tx + (-x0 * painted - width) * ratio
  const y = ty + (-y0 * painted - height) * ratio
  const tidy = (value: number) => (Math.abs(value - Math.round(value)) < 1e-9 ? Math.round(value) + 0 : value)
  return [tidy(-x / scale), tidy(-y / scale), tidy(width / scale), tidy(height / scale)]
}

export const shownViewBoxText = (svg: Element): string => shownViewBox(svg).join(" ")
