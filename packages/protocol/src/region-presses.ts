import { decodeWith } from "./decode";
import {
  componentsShown,
  shownRegions,
  troublesOf,
  type GardenBoard,
  type ListedComponent,
  type RegionTrouble,
} from "./garden-board";
import { coreSourceOf } from "./garden-starter-boards";
import {
  bindsSource,
  givenIn,
  givenTo,
  shapeOfComponent,
  type Catalogue,
  type Params,
  type Region,
  type SourceBinding,
} from "./garden-template";
import type { ComponentId } from "./ids";
import { listed, readingOf, readsOf, rowsOf, type Reading } from "./readings";
import type { Press } from "./view";

export type BoardShown = {
  readonly board: GardenBoard;
  readonly troubles: readonly RegionTrouble[];
  readonly components: readonly ListedComponent[];
  readonly readings: readonly Reading[];
};

type StaticBoardShown = {
  readonly troubles: ReturnType<typeof troublesOf>;
  readonly components: ReturnType<typeof componentsShown>;
  readonly sources: readonly SourceBinding[];
};

const staticBoardCache = new WeakMap<
  GardenBoard,
  WeakMap<Catalogue, StaticBoardShown>
>();

const staticBoardShownOf = (
  board: GardenBoard,
  catalogue: Catalogue,
): StaticBoardShown => {
  let byCatalogue = staticBoardCache.get(board);
  const cached = byCatalogue?.get(catalogue);
  if (cached !== undefined) return cached;
  const computed: StaticBoardShown = {
    troubles: troublesOf(board, catalogue),
    components: componentsShown(board, catalogue),
    sources: readsOf(board, catalogue),
  };
  if (byCatalogue === undefined) {
    byCatalogue = new WeakMap();
    staticBoardCache.set(board, byCatalogue);
  }
  byCatalogue.set(catalogue, computed);
  return computed;
};

export const boardShownOf = (
  board: GardenBoard,
  catalogue: Catalogue,
  read: (sources: readonly SourceBinding[]) => readonly Reading[],
): BoardShown => {
  const staticShown = staticBoardShownOf(board, catalogue);
  return {
    board,
    troubles: staticShown.troubles,
    components: staticShown.components,
    readings: read(staticShown.sources),
  };
};

export const FILLED_BY_TENDY: readonly string[] = [
  "garden.canvas",
  "garden.drawing",
];

export type RowSlot = "press" | "also";

export type RowPress = {
  readonly within: readonly string[];
  readonly row: number;
  readonly slot: RowSlot;
  readonly source: string;
  readonly press: Press;
};

export type RegionPresses =
  | { readonly kind: "listed"; readonly presses: readonly RowPress[] }
  | { readonly kind: "drawn" }
  | { readonly kind: "unkept" }
  | { readonly kind: "none" };

const listedRows = (
  region: Region,
  given: Params,
  shown: BoardShown,
  within: readonly string[],
): readonly RowPress[] => {
  if (!bindsSource(region) || shapeOfComponent(region.component) !== "list")
    return [];
  const read = readingOf(shown.readings, {
    name: region.source.name,
    params: givenTo(region.source.params, given),
  });
  if (read === null || read.kind !== "read") return [];
  const rows = decodeWith(listed, read.value);
  if (rows.kind === "refused") return [];
  const placed = (
    index: number,
    slot: RowSlot,
    press: Press | null,
  ): readonly RowPress[] =>
    press === null
      ? []
      : [{ within, row: index, slot, source: region.source.name, press }];
  return (rowsOf(rows.value) ?? []).flatMap((row, index) => [
    ...placed(index, "press", row.press),
    ...placed(index, "also", row.also),
  ]);
};

const rowsWithin = (
  region: Region,
  given: Params,
  shown: BoardShown,
  within: readonly string[],
  through: readonly ComponentId[],
): readonly RowPress[] => {
  if (bindsSource(region))
    return coreSourceOf(region.source.name) === null
      ? listedRows(region, given, shown, within)
      : [];
  const component = shown.components.find((one) => one.id === region.component);
  if (component === undefined || through.includes(region.component)) return [];
  const passed = givenTo(givenIn(region), given);
  const troubled = new Set(component.troubles.map((one) => one.region));
  return component.regions
    .filter((inner) => !troubled.has(inner.id))
    .flatMap((inner) =>
      rowsWithin(
        inner,
        passed,
        shown,
        [...within, inner.id],
        [...through, region.component],
      ),
    );
};

const keptOn = (board: GardenBoard, region: string): boolean =>
  board.template.regions.some((one) => one.id === region) &&
  !board.proposals.some(
    (proposal) =>
      proposal.edit.kind === "add" && proposal.edit.region.id === region,
  );

export const pressesIn = (shown: BoardShown, region: string): RegionPresses => {
  const found = shownRegions(shown.board).find((one) => one.id === region);
  if (found === undefined) return { kind: "none" };
  if (!keptOn(shown.board, region)) return { kind: "unkept" };
  if (shown.troubles.some((one) => one.region === region))
    return { kind: "none" };
  if (bindsSource(found) && coreSourceOf(found.source.name) !== null)
    return FILLED_BY_TENDY.includes(found.source.name)
      ? { kind: "drawn" }
      : { kind: "none" };
  return { kind: "listed", presses: rowsWithin(found, {}, shown, [], []) };
};
