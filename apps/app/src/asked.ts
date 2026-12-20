export const FAILED = "the call failed before the daemon answered";

const failedWhy = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const asked = <A, R>(
  calling: () => Promise<A>,
  answer: (called: A) => R,
  failed: (why: string) => R,
): Promise<R> =>
  new Promise<A>((resolve) => resolve(calling())).then(
    answer,
    (error: unknown) => failed(failedWhy(error)),
  );
