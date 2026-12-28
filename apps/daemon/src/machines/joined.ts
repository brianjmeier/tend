import type { TendyId } from "../../../../packages/protocol/src/index";

export type Placed = { readonly id: TendyId; readonly parent: TendyId | null };

export const joined = <T extends Placed>(
  root: TendyId | null,
  here: readonly T[],
  far: readonly T[],
): readonly T[] => {
  const own = new Set<TendyId>(here.map((one) => one.id));
  const all = [...here, ...far.filter((one) => !own.has(one.id))];
  const held = new Set<TendyId>(
    all
      .filter((one) => one.id === root && one.parent === null)
      .map((one) => one.id),
  );
  let grew = true;
  while (grew) {
    const next = all.filter(
      (one) => one.parent !== null && held.has(one.parent) && !held.has(one.id),
    );
    next.forEach((one) => held.add(one.id));
    grew = next.length > 0;
  }
  return all.filter((one) => held.has(one.id));
};
