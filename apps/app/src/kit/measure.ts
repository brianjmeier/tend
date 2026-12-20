export type Size = { readonly width: number; readonly height: number };

export const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), high);

export type Measure = {
  readonly size: (element: HTMLElement) => Size;
  readonly resized: (element: HTMLElement, changed: () => void) => () => void;
};
