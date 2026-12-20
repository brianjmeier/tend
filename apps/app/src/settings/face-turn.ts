export type CrossFader = {
  readonly startViewTransition:
    | ((update: () => void) => {
        readonly ready: Promise<unknown>;
        readonly finished: Promise<unknown>;
      })
    | undefined;
};

export type Turn = (change: () => void) => Promise<void>;

const skipped = (): void => {};

export const faceTurnOn =
  (
    page: CrossFader,
    still: () => boolean,
    settled: (change: () => void) => void,
  ): Turn =>
  (change) => {
    if (still() || page.startViewTransition === undefined)
      return Promise.resolve(change());
    const fading = page.startViewTransition(() => settled(change));
    fading.ready.catch(skipped);
    return fading.finished.then(skipped, skipped);
  };
