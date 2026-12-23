import type { HomeSees, Signed } from "./index";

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

/** Whether Home may see at least what it might before. Lists that do not read are never as much. */
export const isAsMuch = (
  now: HomeSees | null,
  before: HomeSees | null,
): boolean =>
  before !== null &&
  now !== null &&
  isSame(before.exclude, now.exclude) &&
  mayAll(before.allowed, now.allowed);
