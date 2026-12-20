import type { Measure, Size } from "../src/kit/measure";

export type FakeMeasure = Measure & { readonly resize: () => void };

export const fakeMeasure = (
  sizeOf: (element: HTMLElement) => Size,
): FakeMeasure => {
  const watchers = new Set<() => void>();
  return {
    size: sizeOf,
    resized: (_element, changed) => {
      watchers.add(changed);
      return () => watchers.delete(changed);
    },
    resize: () => watchers.forEach((changed) => changed()),
  };
};
