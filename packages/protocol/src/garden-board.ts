import { kindsWords } from "./call-regions";
import {
  bindsSource,
  COMPONENTS,
  DECLARED_REGION_KEYS,
  declaredComponentOf,
  EDIT_KEYS,
  editTemplate,
  regionWords,
  expandedBoard,
  givenIn,
  goneWords,
  isComponent,
  paramWords,
  PROPOSALS_PER_BOARD,
  REGION_KEYS,
  SOURCE_KEYS,
  TEMPLATE_KEYS,
  type BoardEdit,
  type Catalogue,
  type Refused,
  type Region,
  type Template,
} from "./garden-template";
import {
  boardCoordinate,
  isRecord,
  expectExactRecord,
  expectList,
  expectNonEmptyString,
  expectNullableString,
  expectOneOf,
  expectRecord,
  expectString,
  isIsoStamp,
  list,
  shaped,
  struct,
  text,
  union,
  type Shaped,
  type Refuse,
} from "./decode";
import { ComponentId, RegionId } from "./ids";

export type Proposer =
  | { readonly kind: "person" }
  | { readonly kind: "tendy"; readonly tendy: string }
  | { readonly kind: "role"; readonly role: string };

export type Proposal = {
  readonly id: string;
  readonly edit: BoardEdit;
  readonly by: Proposer;
  readonly at: string;
};

export type PlacedCard =
  | { readonly kind: "region"; readonly region: RegionId }
  | { readonly kind: "note"; readonly name: string };

export type CardPlace = {
  readonly card: PlacedCard;
  readonly x: number;
  readonly y: number;
};

const placedCard = union<PlacedCard>({
  region: { region: RegionId },
  note: { name: text },
});

export const cardPlace = struct<CardPlace>({
  card: placedCard,
  x: boardCoordinate,
  y: boardCoordinate,
});

export type GardenBoard = {
  readonly template: Template;
  readonly proposals: readonly Proposal[];
  readonly places: readonly CardPlace[];
};

export const lockedBoard = (template: Template): GardenBoard => ({
  template,
  proposals: [],
  places: [],
});

export const settled = (
  board: GardenBoard,
  template: Template,
  proposals: readonly Proposal[],
): GardenBoard => {
  const next = {
    template,
    proposals: onShownRegions(
      { template, proposals: [], places: [] },
      proposals,
    ),
    places: [],
  };
  const shown = shownRegions(next);
  return {
    ...next,
    places: board.places.filter(
      ({ card }) =>
        card.kind === "note" || shown.some((one) => one.id === card.region),
    ),
  };
};

export const samePlaced = (one: PlacedCard, other: PlacedCard): boolean =>
  one.kind === "note"
    ? other.kind === "note" && one.name === other.name
    : other.kind === "region" && one.region === other.region;

export const noNoteWords = (
  name: string,
  notes: readonly string[],
  undone: string,
  whose: string,
): string =>
  notes.length === 0
    ? `${whose} board holds no note, so ${JSON.stringify(name)} is not ${undone}`
    : `${JSON.stringify(name)} is not a note of ${whose} board: its notes are ${notes.join(", ")}`;

export const notARegionWords = (
  shown: readonly Region[],
  region: string,
  whose: string,
): string =>
  `${region} is not a region of ${whose} board: its regions are ${shown.map((one) => one.id).join(", ")}`;

export const withPlace = (
  board: GardenBoard,
  place: CardPlace,
  notes: readonly string[],
): Changed => {
  const { card } = place;
  if (card.kind === "note" && !notes.includes(card.name))
    return refused(noNoteWords(card.name, notes, "placed", "your"));
  const shown = shownRegions(board);
  if (card.kind === "region" && !shown.some((one) => one.id === card.region))
    return refused(notARegionWords(shown, card.region, "your"));
  return {
    kind: "board",
    board: {
      ...board,
      places: [
        ...board.places.filter((one) => !samePlaced(one.card, card)),
        place,
      ],
    },
  };
};

export type Changed =
  { readonly kind: "board"; readonly board: GardenBoard } | Refused;

type Pending = {
  readonly template: Template;
  readonly stale: readonly string[];
};

const refused = (reason: string): Refused => ({
  kind: "refused",
  reasons: [reason],
});

const DOES: Readonly<Record<BoardEdit["kind"], string>> = {
  add: "adds",
  remove: "removes",
};

export const regionOf = (edit: BoardEdit): string =>
  edit.kind === "add" ? edit.region.id : edit.region;

const drawn = (
  regions: readonly Region[],
  edit: BoardEdit,
): readonly Region[] =>
  edit.kind === "add"
    ? [...regions.filter((region) => region.id !== edit.region.id), edit.region]
    : regions;

export const shownRegions = (board: GardenBoard): readonly Region[] =>
  board.proposals.reduce(
    (regions, proposal) => drawn(regions, proposal.edit),
    board.template.regions,
  );

const onShownRegions = (
  board: GardenBoard,
  proposals: readonly Proposal[],
): readonly Proposal[] =>
  proposals.reduce<readonly Proposal[]>((kept, proposal) => {
    const shown =
      proposal.edit.kind === "add" ||
      shownRegions({ ...board, proposals: kept }).some(
        (region) => region.id === regionOf(proposal.edit),
      );
    return shown ? [...kept, proposal] : kept;
  }, []);

const regionIn = (template: Template, edit: BoardEdit): Region | undefined =>
  edit.kind === "add"
    ? edit.region
    : template.regions.find((region) => region.id === edit.region);

const proposalWords = (template: Template, edit: BoardEdit): string => {
  const found = regionIn(template, edit);
  return `The proposal that ${DOES[edit.kind]} ${found === undefined ? "a region" : `"${regionWords(found)}"`}`;
};

const addedWhy = (template: Template, region: Region): string =>
  template.regions.some((one) => one.id === region.id)
    ? "a region it would take the place of is already on the board."
    : "what it shows can no longer be drawn on this board.";

const changedWords = (template: Template, edit: BoardEdit): string => {
  if (regionIn(template, edit) === undefined)
    return "that region is no longer on the board.";
  return edit.kind === "add"
    ? addedWhy(template, edit.region)
    : "the board changed since it was proposed.";
};

const staleWords = (template: Template, edit: BoardEdit): string =>
  `${proposalWords(template, edit)} no longer applies: ${changedWords(template, edit)}`;

const pendingOf = (board: GardenBoard, catalogue: Catalogue): Pending =>
  board.proposals.reduce<Pending>(
    (pending, proposal) => {
      const outcome = editTemplate(pending.template, proposal.edit, catalogue);
      if (outcome.kind === "edited")
        return { ...pending, template: outcome.template };
      return {
        ...pending,
        stale: [...pending.stale, staleWords(pending.template, proposal.edit)],
      };
    },
    { template: board.template, stale: [] },
  );

export const withProposal = (
  board: GardenBoard,
  edit: unknown,
  made: { readonly id: string; readonly by: Proposer; readonly at: string },
  catalogue: Catalogue,
): Changed => {
  if (board.proposals.length >= PROPOSALS_PER_BOARD)
    return refused(
      `The board already holds ${PROPOSALS_PER_BOARD} waiting proposals, the most it takes. Drop or lock some first.`,
    );
  const waiting = pendingOf(board, catalogue).template;
  const outcome = editTemplate(waiting, edit, catalogue);
  if (outcome.kind === "refused")
    return refused(`The proposal does not apply: ${outcome.reasons.join(" ")}`);
  return {
    kind: "board",
    board: {
      ...board,
      proposals: [
        ...board.proposals,
        { id: made.id, edit: outcome.edit, by: made.by, at: made.at },
      ],
    },
  };
};

const sameProposer = (left: Proposer, right: Proposer): boolean => {
  if (left.kind === "tendy")
    return right.kind === "tendy" && right.tendy === left.tendy;
  if (left.kind === "role")
    return right.kind === "role" && right.role === left.role;
  return right.kind === "person";
};

export const withoutProposal = (
  board: GardenBoard,
  id: string,
  by: Proposer,
): Changed => {
  const proposal = board.proposals.find((candidate) => candidate.id === id);
  if (proposal === undefined)
    return refused("That proposal is no longer waiting on this board.");
  if (by.kind !== "person" && !sameProposer(by, proposal.by))
    return refused("A proposal is dropped by the person or whoever made it.");
  return {
    kind: "board",
    board: settled(
      board,
      board.template,
      board.proposals.filter((candidate) => candidate.id !== id),
    ),
  };
};

export type RegionTrouble = { readonly region: string; readonly why: string };

export const regionTrouble = struct<RegionTrouble>({ region: text, why: text });

const troubleOf = (region: Region, catalogue: Catalogue): string | null => {
  if (!bindsSource(region)) {
    const component = declaredComponentOf(catalogue, region.component);
    return component === null
      ? `${goneWords(region.component)}.`
      : (paramWords(region.component, component.params, givenIn(region))[0] ??
          null);
  }
  if (!isComponent(region.component))
    return `${region.component} is a component this version of Tend does not draw.`;
  if (!Object.hasOwn(catalogue.sources, region.source.name))
    return `${region.source.name} is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.`;
  return (
    [
      ...paramWords(
        region.source.name,
        catalogue.sources[region.source.name]!.params,
        region.source.params,
      ),
      ...kindsWords(region.source),
    ][0] ?? null
  );
};

const innerTrouble = (id: ComponentId, catalogue: Catalogue): string | null => {
  const found = (declaredComponentOf(catalogue, id)?.regions ?? [])
    .map((region) => ({
      region: region.id,
      why:
        troubleOf(region, catalogue) ??
        (bindsSource(region)
          ? null
          : innerTrouble(region.component, catalogue)),
    }))
    .find((one) => one.why !== null);
  return found === undefined
    ? null
    : `${id}'s region "${found.region}": ${found.why}`;
};

export const troublesOf = (
  board: GardenBoard,
  catalogue: Catalogue,
): readonly RegionTrouble[] =>
  expandedBoard(shownRegions(board), catalogue.components).regions.flatMap(
    ({ region, why }) => {
      const trouble =
        troubleOf(region, catalogue) ??
        why ??
        (bindsSource(region)
          ? null
          : innerTrouble(region.component, catalogue));
      return trouble === null ? [] : [{ region: region.id, why: trouble }];
    },
  );

export type ListedComponent = {
  readonly id: ComponentId;
  readonly params: readonly string[];
  readonly regions: readonly Region[];
  readonly troubles: readonly RegionTrouble[];
};

const reached = (
  regions: readonly Region[],
  catalogue: Catalogue,
  seen: readonly ComponentId[],
): readonly ComponentId[] =>
  regions.reduce<readonly ComponentId[]>((found, region) => {
    if (bindsSource(region) || found.includes(region.component)) return found;
    return reached(
      declaredComponentOf(catalogue, region.component)?.regions ?? [],
      catalogue,
      [...found, region.component],
    );
  }, seen);

const ownTroubles = (
  regions: readonly Region[],
  catalogue: Catalogue,
): readonly RegionTrouble[] =>
  regions.flatMap((region) => {
    const why = troubleOf(region, catalogue);
    return why === null ? [] : [{ region: region.id, why }];
  });

export const componentsShown = (
  board: GardenBoard,
  catalogue: Catalogue,
): readonly ListedComponent[] =>
  reached(shownRegions(board), catalogue, []).flatMap((id) => {
    const component = declaredComponentOf(catalogue, id);
    return component === null
      ? []
      : [
          {
            id,
            params: component.params,
            regions: component.regions,
            troubles: ownTroubles(component.regions, catalogue),
          },
        ];
  });

export const withoutRegion = (
  board: GardenBoard,
  region: string,
  catalogue: Catalogue,
): Changed => {
  const shown = shownRegions(board);
  if (!shown.some((one) => one.id === region))
    return refused(notARegionWords(shown, region, "your"));
  if (!board.template.regions.some((one) => one.id === region))
    return {
      kind: "board",
      board: settled(
        board,
        board.template,
        board.proposals.filter((one) => regionOf(one.edit) !== region),
      ),
    };
  const outcome = editTemplate(
    board.template,
    { kind: "remove", region },
    catalogue,
  );
  if (outcome.kind === "refused") return refused(outcome.reasons.join(" "));
  return {
    kind: "board",
    board: settled(board, outcome.template, board.proposals),
  };
};

export const discarded = (board: GardenBoard): GardenBoard =>
  settled(board, board.template, []);

export const locked = (board: GardenBoard, catalogue: Catalogue): Changed => {
  const pending = pendingOf(board, catalogue);
  if (pending.stale.length > 0)
    return refused(`${pending.stale.join(" ")} Drop it, then lock.`);
  return { kind: "board", board: settled(board, pending.template, []) };
};

export const keptOne = (
  board: GardenBoard,
  id: string,
  catalogue: Catalogue,
): Changed => {
  const proposal = board.proposals.find((candidate) => candidate.id === id);
  if (proposal === undefined)
    return refused("That proposal is no longer waiting on this board.");
  const outcome = editTemplate(board.template, proposal.edit, catalogue);
  if (outcome.kind === "refused") {
    const before = pendingOf(
      {
        ...board,
        proposals: board.proposals.slice(0, board.proposals.indexOf(proposal)),
      },
      catalogue,
    ).template;
    if (editTemplate(before, proposal.edit, catalogue).kind === "edited")
      return refused(
        `${proposalWords(before, proposal.edit)} applies only after the proposals waiting before it: keep those first, or press "Lock layout".`,
      );
    return refused(`${staleWords(board.template, proposal.edit)} Drop it.`);
  }
  return {
    kind: "board",
    board: settled(
      board,
      outcome.template,
      board.proposals.filter((candidate) => candidate.id !== id),
    ),
  };
};

const decodeParams = (
  value: unknown,
  where: string,
  refuse: Refuse,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(expectRecord(value, where, refuse)).map(([key, param]) => [
      key,
      expectString(param, `${where}.${key}`, refuse),
    ]),
  );

const keysOf = (shows: Record<string, unknown>): readonly string[] => {
  if (Object.hasOwn(shows, "source")) return REGION_KEYS;
  return Object.hasOwn(shows, "params")
    ? DECLARED_REGION_KEYS
    : DECLARED_REGION_KEYS.filter((key) => key !== "params");
};

const decodeRegion = (
  value: unknown,
  where: string,
  refuse: Refuse,
): Region => {
  const shows = expectRecord(value, where, refuse);
  const record = expectExactRecord(value, keysOf(shows), where, refuse);
  const placed = {
    id: expectNonEmptyString(record.id, `${where}.id`, refuse),
    title: expectNullableString(record.title, `${where}.title`, refuse),
  };
  if (!Object.hasOwn(record, "source")) {
    const component = ComponentId.decode(
      record.component,
      `${where}.component`,
      refuse,
    );
    return Object.hasOwn(record, "params")
      ? {
          ...placed,
          component,
          params: decodeParams(record.params, `${where}.params`, refuse),
        }
      : { ...placed, component };
  }
  const source = expectExactRecord(
    record.source,
    SOURCE_KEYS,
    `${where}.source`,
    refuse,
  );
  return {
    ...placed,
    component: expectNonEmptyString(
      record.component,
      `${where}.component`,
      refuse,
    ),
    source: {
      name: expectNonEmptyString(source.name, `${where}.source.name`, refuse),
      params: decodeParams(source.params, `${where}.source.params`, refuse),
    },
  };
};

const REGION_SHAPE = {
  region: {
    declared: [...DECLARED_REGION_KEYS],
    sourced: [...REGION_KEYS],
    source: [...SOURCE_KEYS],
  },
};

export const listedComponent = struct<ListedComponent>({
  id: ComponentId,
  params: list(text),
  regions: list(shaped(REGION_SHAPE, decodeRegion)),
  troubles: list(regionTrouble),
});

export const decodeTemplate = (
  value: unknown,
  where: string,
  refuse: Refuse,
): Template => {
  const record = expectExactRecord(value, TEMPLATE_KEYS, where, refuse);
  return {
    id: expectNonEmptyString(record.id, `${where}.id`, refuse),
    regions: expectList(
      record.regions,
      `${where}.regions`,
      refuse,
      decodeRegion,
    ),
  };
};

const EDIT_KINDS = Object.keys(EDIT_KEYS) as (keyof typeof EDIT_KEYS)[];

const decodeKeptEdit = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardEdit => {
  const kind = expectOneOf(
    expectRecord(value, where, refuse).kind,
    EDIT_KINDS,
    `${where}.kind`,
    refuse,
  );
  const record = expectExactRecord(value, EDIT_KEYS[kind], where, refuse);
  if (kind === "remove")
    return {
      kind,
      region: expectNonEmptyString(record.region, `${where}.region`, refuse),
    };
  return {
    kind,
    region: decodeRegion(record.region, `${where}.region`, refuse),
  };
};

export const decodeEdit = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardEdit => {
  const edit = decodeKeptEdit(value, where, refuse);
  if (
    edit.kind === "add" &&
    bindsSource(edit.region) &&
    !isComponent(edit.region.component) &&
    ComponentId.parse(edit.region.component).kind === "refused"
  )
    refuse(
      `${where}.region.component must be one of ${Object.keys(COMPONENTS).join(", ")}, or a component a toolkit declares, as board.garden`,
    );
  return edit;
};

export const boardEdit: Shaped<BoardEdit> = shaped(
  {
    edit: Object.fromEntries(
      Object.entries(EDIT_KEYS).map(([kind, keys]) => [kind, [...keys]]),
    ),
    ...REGION_SHAPE,
  },
  decodeEdit,
);

const decodeProposer = (
  value: unknown,
  where: string,
  refuse: Refuse,
): Proposer => {
  const kind = expectOneOf(
    expectRecord(value, where, refuse).kind,
    ["person", "tendy", "role"] as const,
    `${where}.kind`,
    refuse,
  );
  if (kind === "person") {
    expectExactRecord(value, ["kind"], where, refuse);
    return { kind };
  }
  if (kind === "role") {
    const record = expectExactRecord(value, ["kind", "role"], where, refuse);
    return {
      kind,
      role: expectNonEmptyString(record.role, `${where}.role`, refuse),
    };
  }
  const record = expectExactRecord(value, ["kind", "tendy"], where, refuse);
  return {
    kind,
    tendy: expectNonEmptyString(record.tendy, `${where}.tendy`, refuse),
  };
};

const decodeProposal = (
  value: unknown,
  where: string,
  refuse: Refuse,
): Proposal => {
  const record = expectExactRecord(
    value,
    ["id", "edit", "by", "at"],
    where,
    refuse,
  );
  const at = record.at;
  if (!isIsoStamp(at)) refuse(`${where}.at must be a date`);
  return {
    id: expectNonEmptyString(record.id, `${where}.id`, refuse),
    edit: decodeKeptEdit(record.edit, `${where}.edit`, refuse),
    by: decodeProposer(record.by, `${where}.by`, refuse),
    at,
  };
};

const gridOf = (region: unknown): readonly [number, number] => {
  const area = isRecord(region) && isRecord(region.area) ? region.area : {};
  return [
    typeof area.row === "number" ? area.row : 0,
    typeof area.column === "number" ? area.column : 0,
  ];
};

const ungridded = (region: unknown): unknown => {
  if (!isRecord(region) || !Object.hasOwn(region, "area")) return region;
  const { area: _area, ...rest } = region;
  return rest;
};

const inGridOrder = (regions: unknown): unknown =>
  Array.isArray(regions)
    ? [...regions]
        .sort(
          (left, right) =>
            gridOf(left)[0] - gridOf(right)[0] ||
            gridOf(left)[1] - gridOf(right)[1],
        )
        .map(ungridded)
    : regions;

const ungriddedEdit = (edit: unknown): unknown =>
  isRecord(edit) && edit.kind === "add"
    ? { ...edit, region: ungridded(edit.region) }
    : edit;

// A board kept before regions lost their grid area still reads: its regions in the grid's reading order, its waiting moves dropped, and no card placed.
const gridLeft = (value: unknown): unknown => {
  if (!isRecord(value)) return value;
  const template = isRecord(value.template)
    ? { ...value.template, regions: inGridOrder(value.template.regions) }
    : value.template;
  const proposals = Array.isArray(value.proposals)
    ? value.proposals
        .filter(
          (one) =>
            !isRecord(one) || !isRecord(one.edit) || one.edit.kind !== "move",
        )
        .map((one) =>
          isRecord(one) ? { ...one, edit: ungriddedEdit(one.edit) } : one,
        )
    : value.proposals;
  return { places: [], ...value, template, proposals };
};

export const decodeGardenBoard = (
  kept: unknown,
  where: string,
  refuse: Refuse,
): GardenBoard => {
  const value = gridLeft(kept);
  const record = expectExactRecord(
    value,
    ["template", "proposals", "places"],
    where,
    refuse,
  );
  const proposals = expectList(
    record.proposals,
    `${where}.proposals`,
    refuse,
    decodeProposal,
  );
  const ids = proposals.map((proposal) => proposal.id);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated !== undefined)
    refuse(`${where}.proposals repeats "${repeated}"`);
  return {
    template: decodeTemplate(record.template, `${where}.template`, refuse),
    proposals,
    places: expectList(
      record.places,
      `${where}.places`,
      refuse,
      cardPlace.decode,
    ),
  };
};

export const gardenBoard: Shaped<GardenBoard> = shaped(
  "gardenBoard",
  decodeGardenBoard,
);
