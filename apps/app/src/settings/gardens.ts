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
};

export const gardensOf = (data: Data): readonly Garden[] => {
  const home = homeOf(data);
  if (home === null) return [];
  const under = (id: TendyId): readonly Garden[] =>
    data.tendies
      .filter((tendy) => tendy.parent === id && isListed(tendy))
      .flatMap((tendy) => [
        {
          id: tendy.id,
          name: tendy.name,
          machine: machineWords(tendy.machine),
        },
        ...under(tendy.id),
      ]);
  return under(home.id);
};
