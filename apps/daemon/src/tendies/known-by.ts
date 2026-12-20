import {
  decodeWith,
  knownByLines,
  type Published,
  type TendyId,
} from "../../../../packages/protocol/src/index";

export type KnownByOf = (tendy: TendyId) => readonly string[];

export const knownByIn = (
  published: readonly Published[],
  sources: ReadonlySet<string>,
): KnownByOf => {
  const byTendy = new Map<TendyId, string[]>();
  published
    .filter((one) => sources.has(one.name))
    .forEach((one) => {
      const read = decodeWith(knownByLines, one.value);
      if (read.kind === "refused") return;
      read.value.forEach((line) =>
        byTendy.set(line.tendy, [
          ...(byTendy.get(line.tendy) ?? []),
          ...line.knownBy,
        ]),
      );
    });
  return (tendy) => byTendy.get(tendy) ?? [];
};
