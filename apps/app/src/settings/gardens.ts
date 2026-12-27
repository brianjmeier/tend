import type { TendyId } from "../../../../packages/protocol/src/index";
import {
  homeOf,
  isListed,
  type Data,
  type Tendy,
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
  const children = new Map<TendyId, Tendy[]>();
  for (const tendy of data.tendies) {
    const { parent } = tendy;
    if (parent === null || !isListed(tendy)) continue;
    const siblings = children.get(parent);
    if (siblings === undefined) children.set(parent, [tendy]);
    else siblings.push(tendy);
  }
  const gardens: Garden[] = [];
  const visit = (id: TendyId, around: readonly TendyId[]): void => {
    for (const tendy of children.get(id) ?? []) {
      const lineage = [tendy.id, ...around];
      gardens.push({
        id: tendy.id,
        name: tendy.name,
        machine: machineWords(tendy.machine),
        around: lineage,
      });
      visit(tendy.id, lineage);
    }
  };
  visit(home.id, [home.id]);
  return gardens;
};

// A garden, then each it grows in: what applies to any of them reaches it.
export const aroundIn = (
  gardens: readonly Garden[],
  garden: TendyId,
): readonly TendyId[] =>
  gardens.find((one) => one.id === garden)?.around ?? [garden];
