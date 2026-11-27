export type Size = { readonly width: number; readonly height: number }

export type Measure = {
  readonly size: (element: HTMLElement) => Size
  readonly resized: (element: HTMLElement, changed: () => void) => () => void
}
