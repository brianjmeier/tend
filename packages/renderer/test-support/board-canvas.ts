import { bridgedPages } from "./page-frames"

export const CANVAS_TEST_PROPS = {
  fitting: "whole",
  prefersReducedMotion: () => true,
  pageFrames: bridgedPages({ elementAt: () => null }).frames,
} as const
