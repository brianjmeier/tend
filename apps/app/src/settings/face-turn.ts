export type CrossFader = { readonly startViewTransition: ((update: () => void) => unknown) | undefined }

export const faceTurnOn =
  (page: CrossFader, still: () => boolean, settled: (change: () => void) => void) =>
  (change: () => void): void => {
    if (still() || page.startViewTransition === undefined) return change()
    page.startViewTransition(() => settled(change))
  }
