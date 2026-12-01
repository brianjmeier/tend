import type { Direction, Size } from "./layout"

export const SMALLEST = 0.85

export const ACROSS_FROM = 576

export type Fit = { readonly direction: Direction; readonly scale: number; readonly scrolls: boolean }

export const fitted = (_room: number, _across: Size, _down: Size): Fit => ({ direction: "down", scale: 1, scrolls: false })
