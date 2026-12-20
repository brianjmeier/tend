import { useMemo } from "react";

import {
  askKeptOf,
  regionNameOf,
  shownRegions,
  titleOf,
  type At,
  type CardNaming,
  type PageId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { useDrawingNamer } from "../descriptions/drawing-name";

export type CardFacts = CardNaming & {
  readonly title: (page: PageId) => string | null;
  readonly drawnAt: (page: PageId) => At | null;
};

const latest = (times: readonly At[]): At | null =>
  times.reduce<At | null>(
    (was, one) =>
      was === null || Date.parse(one) > Date.parse(was) ? one : was,
    null,
  );

export const namingIn =
  (data: Data) =>
  (tendy: TendyId): CardFacts => {
    const kept = data.tendies.find((one) => one.id === tendy);
    const regions = kept === undefined ? [] : shownRegions(kept.board);
    const drawnOf = (page: PageId) =>
      data.drawn.filter(
        (one) =>
          one.by === tendy &&
          one.view.kind === "page" &&
          one.view.page === page,
      );
    return {
      page: (page) =>
        regionNameOf(
          regions,
          drawnOf(page).map((one) => one.region),
          page,
        ),
      title: (page) =>
        regions.find((region) =>
          drawnOf(page).some((one) => one.region === region.id),
        )?.title ?? null,
      region: (region) => titleOf(regions, region),
      ask: (ask) => {
        const held = data.asks.find((one) => one.id === ask);
        if (held !== undefined) return askKeptOf(held, true);
        const answered = data.answered.find((one) => one.ask.id === ask);
        return answered === undefined ? null : askKeptOf(answered.ask, false);
      },
      drawnAt: (page) =>
        latest(
          drawnOf(page).flatMap((one) => (one.at === null ? [] : [one.at])),
        ),
    };
  };

export const NO_NAMING = (): CardFacts => ({
  page: (page) => page,
  title: () => null,
  region: (region) => region,
  ask: () => null,
  drawnAt: () => null,
});

export const useNamedCard = (): ((
  facts: CardFacts,
  tendy: TendyId,
) => CardFacts) => {
  const named = useDrawingNamer();
  return useMemo(
    () => (facts, tendy) => ({
      ...facts,
      page: (page) => named(facts.title(page), { kind: "page", tendy, page }),
    }),
    [named],
  );
};
