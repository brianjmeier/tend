import { BOARD_FALLBACK_VIEWPORT } from "../src/boards/BoardCanvas"
import { bridgedPages } from "./page-frames"

export const CANVAS_TEST_PROPS = {
  fitting: "whole",
  prefersReducedMotion: () => true,
  pageFrames: bridgedPages({ elementAt: () => null, height: 0 }).frames,
} as const

export const shownBoard = (svg: Element): readonly [number, number, number, number] => {
  const camera = /translate\((\S+)px, (\S+)px\) scale\((\S+)\)/.exec((svg as SVGSVGElement).style.transform)
  if (camera === null) throw new Error("The board draws no camera.")
  const [x, y, scale] = camera.slice(1).map(Number) as [number, number, number]
  const room = svg.parentElement?.getBoundingClientRect()
  const width = room === undefined || room.width === 0 ? BOARD_FALLBACK_VIEWPORT.width : room.width
  const height = room === undefined || room.height === 0 ? BOARD_FALLBACK_VIEWPORT.height : room.height
  const tidy = (value: number) => (Math.abs(value - Math.round(value)) < 1e-9 ? Math.round(value) + 0 : value)
  return [tidy(-x / scale), tidy(-y / scale), tidy(width / scale), tidy(height / scale)]
}

export const shownBoardText = (svg: Element): string => shownBoard(svg).join(" ")
