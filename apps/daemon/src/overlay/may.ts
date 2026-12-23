import type { Signed } from "./index";

export const isSame = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((name, at) => name === other[at]);

/** Whether every one of these apps may be seen, by the signature that was read. */
export const mayAll = (
  of: readonly Signed[],
  allowed: readonly Signed[],
): boolean =>
  of.every(({ bundle, team }) =>
    allowed.some((one) => one.bundle === bundle && one.team === team),
  );
