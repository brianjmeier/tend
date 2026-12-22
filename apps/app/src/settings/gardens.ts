import type { TendyId } from "../../../../packages/protocol/src/index";
import {
  homeOf,
  isListed,
  type Data,
} from "../../../../packages/view/src/index";
import { machineWords } from "../../../../packages/view/src/machines";

export type Garden = {
  readonly id: TendyId;
  readonly name: string;
  readonly machine: string;
  readonly around: readonly TendyId[];
};

export const gardensOf = (data: Data): readonly Garden[] => {
  const home = homeOf(data);
  if (home === null) return [];
  const under = (id: TendyId, around: readonly TendyId[]): readonly Garden[] =>
    data.tendies
      .filter((tendy) => tendy.parent === id && isListed(tendy))
      .flatMap((tendy) => [
        {
          id: tendy.id,
          name: tendy.name,
          machine: machineWords(tendy.machine),
          around: [tendy.id, ...around],
        },
        ...under(tendy.id, [tendy.id, ...around]),
      ]);
  return under(home.id, [home.id]);
};

// A garden, then each it grows in: what applies to any of them reaches it.
export const aroundIn = (
  gardens: readonly Garden[],
  garden: TendyId,
): readonly TendyId[] =>
  gardens.find((one) => one.id === garden)?.around ?? [garden];
