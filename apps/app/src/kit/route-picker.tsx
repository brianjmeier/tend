import { accountKey as pathKey } from "./account-preview";
import { ModelOrderEditor } from "./model-order";
import {
  ProviderPicker,
  providerWords,
  type ApplyChoice,
} from "./provider-picker";
import type { Notice } from "./refusal";
import { Drawer } from "@base-ui/react/drawer";
import { Popover } from "@base-ui/react/popover";
import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import {
  accountNamed,
  bannedPick,
  canonicalModel,
  EVERYWHERE_BAN,
  isGloballyBanned,
  isModelBanned,
  OWN_SIGN_IN,
  sameCredential,
  standsOnWords,
  type At,
  type Effort,
  type KeptModels,
  type LadderName,
  type LadderStep,
  type MapCard,
  type ModelBan,
  type ModelId,
  type ModelOffer,
  type Pickable,
  type ModelOptions,
  type ModelOrder,
  type ProviderChoice,
  type Picked,
  type PickedCredential,
  type PickEntry,
  type PicksOf,
  type ProgramName,
  type RecentModel,
} from "../../../../packages/protocol/src/index";
import { cx, Icon, type IconName } from "./icons";
import { autoModel, kindIn, ProgramMark, shownIn } from "./program-mark";
import { SheetHandle } from "./modal-layer";
import { Dropdown, type DropdownFrom } from "./dropdown";
import { focusKept, useOverlayFocus } from "./use-overlay-focus";
import {
  labelledPress,
  NAV_GLYPH,
  TYPED,
  UNDERLINE_FOCUS_RING,
  type PressKind,
} from "./primitives";
import { GlyphPress, glyphPressClass } from "./glyph-press";
import { Tip } from "./tip";
import { useTimers } from "./timers";
import { RAISED_WHEN_CHECKED } from "./track";
import {
  usePointerMoves,
  type Point,
  type PointedAt,
} from "./use-pointer-moves";
import { useRecentModels } from "./use-recent-models";

export type RouteChoice =
  | { readonly kind: "picked"; readonly picked: Picked }
  | {
      readonly kind: "model";
      readonly pool: LadderName | null;
      readonly model: ModelId;
      readonly effort: Effort | null;
    }
  | { readonly kind: "ladder"; readonly ladder: LadderName }
  | { readonly kind: "garden" };

export type LaddersOffered = "none" | "garden" | "each";

export type Picks =
  | { readonly kind: "reading" }
  | {
      readonly kind: "read";
      readonly pickable: Pickable;
      readonly options?: ModelOptions;
      readonly readFor: ReadonlyMap<ProgramName, PicksOf>;
    }
  | { readonly kind: "refused"; readonly why: string };

export type PickerOpens =
  | { readonly kind: "route" }
  | {
      readonly kind: "effort";
      readonly program: ProgramName;
      readonly model: ModelId;
      readonly effort: Effort | null;
    };

export const READING: Picks = { kind: "reading" };

export const entriesOf = (picks: Picks): readonly PickEntry[] =>
  picks.kind === "read" ? picks.pickable.entries : [];

export const OPENS_ON_ROUTE: PickerOpens = { kind: "route" };

export type RunsNow =
  | { readonly kind: "unstarted" }
  | {
      readonly kind: "runs";
      readonly program: ProgramName;
      readonly credential: PickedCredential | null;
      readonly model: string | null;
      readonly ran: string | null;
      readonly effort: string | null;
      readonly held: string | null;
    };

export const NOT_STARTED: RunsNow = { kind: "unstarted" };

export type Recents = {
  readonly read: () => Promise<readonly RecentModel[]>;
  readonly note: (model: RecentModel) => void;
};

export type AskedAgain = {
  readonly picks: Picks;
  readonly notice: string | null;
};

export type AskAgain = (
  of: PicksOf,
  program: ProgramName,
) => Promise<AskedAgain>;

export type PickerHost = {
  readonly recents: Recents;
  readonly askAgain: AskAgain;
};

export type TitleRow = "drawn" | "said by its press";

export type Ladder = {
  readonly steps: readonly LadderStep[];
  readonly when: (at: At) => string;
};

export const NO_LADDER: Ladder = { steps: [], when: (at) => at };

type ApplyOrder = (
  order: ModelOrder | null,
  options: ModelOptions,
) => Promise<Notice | null>;
export type RoutePickerProps = {
  readonly onProvider?: ApplyChoice;
  readonly roleName?: string;
  readonly personal?: ProviderChoice | null;
  readonly onOrder?: ApplyOrder;
  readonly title: string;
  readonly titleRow: TitleRow;
  readonly machineNamed: string;
  readonly from: DropdownFrom;
  readonly open: boolean;
  readonly picks: Picks;
  readonly chosen: RouteChoice | null;
  readonly now: RunsNow;
  readonly ladders: LaddersOffered;
  readonly ladder: Ladder;
  readonly opens: PickerOpens;
  readonly host: PickerHost;
  readonly onModel: ((picked: Picked) => void) | null;
  readonly onChoose: (choice: RouteChoice) => void;
  readonly onSettings: (() => void) | null;
  readonly onOpenChange: (open: boolean) => void;
};

export const MODELS_OWN = "Model default";

const GARDENS_LADDER = "The garden's fallbacks";

const FALLBACKS = "Fallbacks";

export const MODEL_PREVIEW_UNAVAILABLE = "Model preview unavailable";

export const NO_MATCH = "No matching models";

const SETTINGS = "Open the garden's settings";

const effortPreview = (offer: ModelOffer | null): string => {
  if (offer !== null && offer.defaultEffort !== null)
    return offer.defaultEffort;
  return offer !== null && offer.efforts.length === 0
    ? "no effort setting"
    : "effort preview unavailable";
};

const modelWords = (picked: Picked, entries: readonly PickEntry[]): string => {
  const offers =
    entries.find((entry) => entry.name === picked.program)?.models?.listed
      ?.models ?? [];
  const offer =
    offers.find((one) =>
      picked.model === null ? one.preferred : one.id === picked.model,
    ) ?? null;
  if (picked.model === null && offer === null) return MODEL_PREVIEW_UNAVAILABLE;
  return [
    offer?.name ?? picked.model,
    picked.effort ?? effortPreview(offer),
  ].join(" · ");
};

export const pickedWords = (
  picked: Picked,
  entries: readonly PickEntry[],
): string =>
  [
    shownIn(entries, picked.program),
    accountNamed(picked.credential),
    modelWords(picked, entries),
  ]
    .filter((one) => one !== null)
    .join(" · ");

export function ChosenRoute({
  kind,
  words,
}: {
  readonly kind: string | null;
  readonly words: string;
}) {
  return (
    <>
      <ProgramMark kind={kind} size={14} />
      <span className="min-w-0 whitespace-normal break-words text-left">
        {words}
      </span>
    </>
  );
}

export const failedLast = (models: KeptModels): boolean =>
  models.failed !== null &&
  (models.listed === null || models.failed.at >= models.listed.at);

const modelsOf = (entry: PickEntry): readonly ModelOffer[] =>
  entry.models?.listed?.models ?? [];

type Note = { readonly words: string; readonly tone: "plain" | "failed" };

type Answered = {
  readonly entry: PickEntry | null;
  readonly notice: string | null;
};

const stampOf = (entry: PickEntry): string => {
  const kept = entry.models;
  if (kept === null) return "";
  const listed = kept.listed === null ? "" : String(kept.listed.at);
  const failed = kept.failed === null ? "" : String(kept.failed.at);
  return listed > failed ? listed : failed;
};

const newer = (given: PickEntry, answered: PickEntry | null): PickEntry =>
  answered !== null && stampOf(answered) > stampOf(given) ? answered : given;

const withAnswers = (
  picks: Picks,
  answers: ReadonlyMap<ProgramName, Answered>,
): Picks =>
  picks.kind !== "read" || answers.size === 0
    ? picks
    : {
        ...picks,
        pickable: {
          ...picks.pickable,
          entries: picks.pickable.entries.map((one) =>
            newer(one, answers.get(one.name)?.entry ?? null),
          ),
        },
      };

const programNotes = (entry: PickEntry): readonly Note[] => {
  if (entry.models === null)
    return [
      {
        words: `${entry.shown} has not been asked for its models yet.`,
        tone: "plain",
      },
    ];
  const failed = entry.models.failed;
  return failed !== null && failedLast(entry.models)
    ? [
        {
          words: `${entry.shown}'s last ask for its models failed: ${failed.why}`,
          tone: "failed",
        },
      ]
    : [];
};

const money = (amount: number): string =>
  Number.isInteger(amount) ? `$${String(amount)}` : `$${amount.toFixed(2)}`;

const tokens = (count: number): string => count.toLocaleString("en-US");

export const offerFacts = (offer: ModelOffer): readonly string[] => [
  ...(offer.route === null ? [] : [offer.route]),
  ...(offer.price === null
    ? []
    : [
        `${money(offer.price.input)} in · ${money(offer.price.output)} out / 1M`,
      ]),
];

export const offerHover = (offer: ModelOffer): string | null => {
  const said = [
    offer.context === null ? null : `Context ${tokens(offer.context)} tokens`,
    offer.output === null
      ? null
      : `Output up to ${tokens(offer.output)} tokens`,
    offer.reasoning === true ? "Reasoning" : null,
    offer.images === true ? "Images" : null,
  ].filter((one) => one !== null);
  return said.length === 0 ? null : said.join(" · ");
};

export const recentFirst = (
  offers: readonly ModelOffer[],
  program: ProgramName,
  recent: readonly RecentModel[],
): readonly ModelOffer[] => {
  const leading = recent
    .filter((one) => one.program === program)
    .flatMap((one) => offers.filter((offer) => offer.id === one.model));
  return [...leading, ...offers.filter((offer) => !leading.includes(offer))];
};

export const modelMatches = (
  offer: ModelOffer,
  program: ProgramName,
  query: string,
): boolean => {
  const terms = query
    .toLocaleLowerCase()
    .trim()
    .split(/\s+/)
    .filter((term) => term !== "");
  const haystack =
    `${offer.name} ${offer.id} ${program}/${offer.id}`.toLocaleLowerCase();
  return terms.every((term) => haystack.includes(term));
};

type Path = {
  readonly program: ProgramName;
  readonly credential: PickedCredential;
};

type Follow = Extract<RouteChoice, { readonly kind: "garden" | "ladder" }>;

type Look =
  | { readonly kind: "follow" }
  | { readonly kind: "program"; readonly program: ProgramName };

type Column = "rail" | "list" | "levels";

type RailItem = {
  readonly key: string;
  readonly label: string;
  readonly mark:
    | { readonly kind: "program"; readonly of: string }
    | { readonly kind: "glyph"; readonly icon: IconName };
  readonly chosen: boolean;
  readonly look: Look;
};

type ListRow = {
  readonly key: string;
  readonly label: string;
  readonly facts: readonly string[];
  readonly hover: string | null;
  readonly chosen: boolean;
  readonly path: Path;
  readonly offer: ModelOffer | null;
  readonly banned: boolean;
};

type Section = {
  readonly key: string;
  readonly label: string;
  readonly program: PickEntry | null;
  readonly account: string | null;
  readonly rows: readonly ListRow[];
};

type LevelRow = {
  readonly key: string;
  readonly label: string;
  readonly chosen: boolean;
  readonly effort: Effort | null;
};

type Truth = {
  readonly path: Path;
  readonly model: string | null;
  readonly ran: string | null;
  readonly effort: string | null;
};

const pickedOf = (chosen: RouteChoice | null): Picked | null =>
  chosen !== null && chosen.kind === "picked" ? chosen.picked : null;

const sameChoice = (one: RouteChoice | null, other: RouteChoice): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

const FOLLOWS = "follow";

const lookKey = (look: Look): string =>
  look.kind === "follow" ? FOLLOWS : `program-${look.program}`;

const rowKey = (path: Path, model: string | null): string =>
  `${pathKey(path)}:${model ?? "own"}`;

const levelKey = (effort: string | null): string => `level-${effort ?? "own"}`;

const samePath = (one: Path, other: Path): boolean =>
  one.program === other.program &&
  sameCredential(one.credential, other.credential);

const credentialsOf = (entry: PickEntry): readonly PickedCredential[] => [
  OWN_SIGN_IN,
  ...entry.accounts,
];

const accountOf = (
  entry: PickEntry,
  credential: PickedCredential,
): string | null =>
  entry.accounts.length === 0 ? null : standsOnWords(credential);

const standingOn = (
  was: Picked | null,
  program: ProgramName,
): PickedCredential =>
  was !== null && was.program === program ? was.credential : OWN_SIGN_IN;

const truthOf = (was: Picked | null, now: RunsNow): Truth | null => {
  if (now.kind === "runs")
    return {
      path: {
        program: now.program,
        credential: now.credential ?? standingOn(was, now.program),
      },
      model: now.model,
      ran: now.ran,
      effort: now.effort,
    };
  return was === null
    ? null
    : {
        path: { program: was.program, credential: was.credential },
        model: was.model,
        ran: null,
        effort: was.effort,
      };
};

const followsOf = (
  pickable: Pickable,
  ladders: LaddersOffered,
): readonly Follow[] => {
  if (ladders === "none" || pickable.ladders.length === 0) return [];
  if (ladders === "garden" || pickable.ladders.length < 2)
    return [{ kind: "garden" }];
  return [
    { kind: "garden" },
    ...pickable.ladders.map((ladder): Follow => ({ kind: "ladder", ladder })),
  ];
};

const railOf = (
  pickable: Pickable,
  ladders: LaddersOffered,
  chosen: RouteChoice | null,
  laddered: boolean,
): readonly RailItem[] => {
  const was = pickedOf(chosen);
  const follows: readonly RailItem[] =
    followsOf(pickable, ladders).length === 0 && !laddered
      ? []
      : [
          {
            key: FOLLOWS,
            label: FALLBACKS,
            mark: { kind: "glyph", icon: "sprout" },
            chosen: chosen !== null && chosen.kind !== "picked",
            look: { kind: "follow" },
          },
        ];
  const programs = pickable.entries
    .filter((entry) => entry.on)
    .map((entry): RailItem => ({
      key: lookKey({ kind: "program", program: entry.name }),
      label: entry.shown,
      mark: { kind: "program", of: entry.kind },
      chosen: was !== null && was.program === entry.name,
      look: { kind: "program", program: entry.name },
    }));
  return [...follows, ...programs];
};

const allBansOf = (pickable: Pickable): readonly ModelBan[] =>
  pickable.bans && pickable.bans.length > 0
    ? pickable.bans
    : pickable.banned.map((model) => ({ model, on: EVERYWHERE_BAN }));

const offerBannedOn = (
  bans: readonly ModelBan[],
  path: Path,
  offer: ModelOffer | null,
  offers: readonly ModelOffer[],
  pool: LadderName | null,
): boolean =>
  isModelBanned(bans, offer?.id ?? null, offers, {
    pool,
    program: path.program,
    credential: path.credential,
  }) !== null;

type Seen = {
  readonly query: string;
  readonly recent: readonly RecentModel[];
  readonly truth: Truth | null;
  readonly banned: readonly ModelId[];
  readonly bans: readonly ModelBan[];
};

const runsOnRow = (
  truth: Truth | null,
  path: Path,
  model: string | null,
): boolean =>
  truth !== null && samePath(truth.path, path) && truth.model === model;

const automaticOn = (truth: Truth | null, path: Path): string =>
  autoModel(truth !== null && runsOnRow(truth, path, null) ? truth.ran : null);

export const BANNED_FOR_TENDIES = "Banned";

const modelRow = (
  path: Path,
  offer: ModelOffer | null,
  offers: readonly ModelOffer[],
  { truth, banned, bans }: Seen,
): ListRow => ({
  key: rowKey(path, offer?.id ?? null),
  label: offer?.name ?? automaticOn(truth, path),
  facts: offer === null ? [] : offerFacts(offer),
  hover: offer === null ? null : offerHover(offer),
  chosen: runsOnRow(truth, path, offer?.id ?? null),
  path,
  offer,
  banned:
    bannedPick(banned, offers, offer?.id ?? null) !== null ||
    offerBannedOn(bans, path, offer, offers, null),
});

const accountsOf = (entry: PickEntry, seen: Seen): readonly Section[] =>
  credentialsOf(entry).map((credential) => {
    const path: Path = { program: entry.name, credential };
    const account = accountOf(entry, credential);
    const offers = modelsOf(entry);
    const visible = recentFirst(offers, entry.name, seen.recent).filter(
      (offer) =>
        !isGloballyBanned(seen.bans, offer.id, offer.name) &&
        !offerBannedOn(seen.bans, path, offer, offers, null),
    );
    return {
      key: pathKey(path),
      label: account ?? entry.shown,
      program: null,
      account,
      rows: [
        modelRow(path, null, offers, seen),
        ...visible.map((offer) => modelRow(path, offer, offers, seen)),
      ],
    };
  });

const foundOf = (pickable: Pickable, seen: Seen): readonly Section[] =>
  pickable.entries
    .filter((entry) => entry.on)
    .flatMap((entry) =>
      credentialsOf(entry).flatMap((credential) => {
        const path: Path = { program: entry.name, credential };
        const account = accountOf(entry, credential);
        const offers = modelsOf(entry);
        const rows = recentFirst(offers, entry.name, seen.recent)
          .filter(
            (offer) =>
              !isGloballyBanned(seen.bans, offer.id, offer.name) &&
              !offerBannedOn(seen.bans, path, offer, offers, null) &&
              modelMatches(offer, entry.name, seen.query),
          )
          .map((offer) => modelRow(path, offer, offers, seen));
        return rows.length === 0
          ? []
          : [
              {
                key: pathKey(path),
                label:
                  account === null
                    ? entry.shown
                    : `${entry.shown} · ${account}`,
                program: entry,
                account,
                rows,
              },
            ];
      }),
    );

const levelsOf = (
  row: ListRow | null,
  truth: Truth | null,
): readonly LevelRow[] => {
  if (row === null || row.offer === null || row.offer.efforts.length === 0)
    return [];
  const offer = row.offer;
  const runsOn = runsOnRow(truth, row.path, offer.id);
  return [null, ...offer.efforts].map((effort) => ({
    key: levelKey(effort),
    label: effort ?? MODELS_OWN,
    chosen: runsOn && truth?.effort === effort,
    effort,
  }));
};

const sectionsOf = (
  pickable: Pickable | null,
  entry: PickEntry | null,
  seen: Seen,
): readonly Section[] => {
  if (pickable === null) return [];
  if (seen.query.trim() !== "") return foundOf(pickable, seen);
  return entry === null ? [] : accountsOf(entry, seen);
};

const listNameOf = (searching: boolean, entry: PickEntry | null): string => {
  if (searching) return "Models found";
  return entry === null ? "" : `Models of ${entry.shown}`;
};

const underOf = (
  active: Column,
  item: RailItem | null,
  listed: string | null,
  level: LevelRow | null,
): string | null => {
  if (active === "rail") return item?.key ?? null;
  return active === "list" ? listed : (level?.key ?? null);
};

const side = (p: Point, a: Point, b: Point): number =>
  (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);

const inTriangle = (p: Point, a: Point, b: Point, c: Point): boolean => {
  const one = side(p, a, b);
  const two = side(p, b, c);
  const three = side(p, c, a);
  return !(
    (one < 0 || two < 0 || three < 0) &&
    (one > 0 || two > 0 || three > 0)
  );
};

const AIM_SLACK = 24;

const AIM_DWELL_MS = 200;

export const headsFor = (
  from: Point,
  to: Point,
  box: DOMRect | null,
): boolean => {
  if (box === null || box.width === 0 || to.x >= box.left || to.x <= from.x)
    return false;
  return inTriangle(
    to,
    from,
    { x: box.left, y: box.top - AIM_SLACK },
    { x: box.left, y: box.bottom + AIM_SLACK },
  );
};

const levelsNote = (row: ListRow | null): string => {
  if (row === null) return "Point at a model to see its levels";
  return row.offer === null
    ? "The program picks its own effort"
    : `${row.offer.name} has no effort setting`;
};

const startLook = (
  rail: readonly RailItem[],
  truth: Truth | null,
): Look | null => {
  const marked = rail.find((item) => item.chosen);
  if (marked !== undefined) return marked.look;
  const first = rail[0];
  if (first !== undefined && first.look.kind === "follow") return first.look;
  const running =
    truth === null
      ? undefined
      : rail.find(
          (item) =>
            item.look.kind === "program" &&
            item.look.program === truth.path.program,
        );
  return (running ?? first)?.look ?? null;
};

type Start = {
  readonly look: string | null;
  readonly row: string | null;
  readonly level: string | null;
  readonly column: Column;
};

const startOf = (
  rail: readonly RailItem[],
  truth: Truth | null,
  opens: PickerOpens,
  rungs: readonly LadderItem[],
): Start => {
  const running = rungs.find(
    (one) => one.kind === "step" && one.mark === "now",
  );
  if (opens.kind === "route" && running !== undefined)
    return { look: FOLLOWS, row: running.key, level: null, column: "list" };
  if (opens.kind === "effort") {
    const path: Path = {
      program: opens.program,
      credential:
        truth !== null && truth.path.program === opens.program
          ? truth.path.credential
          : OWN_SIGN_IN,
    };
    return {
      look: lookKey({ kind: "program", program: opens.program }),
      row: rowKey(path, opens.model),
      level: levelKey(opens.effort),
      column: "levels",
    };
  }
  const look = startLook(rail, truth);
  if (
    look !== null &&
    look.kind === "follow" &&
    rail.some((item) => item.chosen && item.look.kind === "follow")
  )
    return { look: lookKey(look), row: null, level: null, column: "list" };
  if (
    look === null ||
    look.kind === "follow" ||
    truth === null ||
    truth.path.program !== look.program
  )
    return {
      look: look === null ? null : lookKey(look),
      row: null,
      level: null,
      column: "rail",
    };
  return {
    look: lookKey(look),
    row: rowKey(truth.path, truth.model),
    level: levelKey(truth.effort),
    column: truth.effort === null ? "list" : "levels",
  };
};

type FollowRow = {
  readonly key: string;
  readonly label: string;
  readonly about: string | null;
  readonly cards: readonly MapCard[];
  readonly stands: number;
  readonly chosen: boolean;
  readonly follow: Follow | null;
};

const standsOnCard = (now: RunsNow, card: MapCard): boolean =>
  now.kind === "runs" &&
  now.program === card.program &&
  sameCredential(now.credential ?? card.credential, card.credential);

const followedMap = (
  names: readonly LadderName[],
  chosen: RouteChoice | null,
): LadderName | null => {
  if (chosen === null || chosen.kind === "picked") return null;
  if (chosen.kind === "ladder") return chosen.ladder;
  if (chosen.kind === "model")
    return chosen.pool ?? (names.length === 1 ? (names[0] ?? null) : null);
  return names.length === 1 ? (names[0] ?? null) : null;
};

const GARDEN: Follow = { kind: "garden" };

export const NO_CARDS = "No accounts on this map yet";

const followRowsOf = (
  pickable: Pickable,
  ladders: LaddersOffered,
  chosen: RouteChoice | null,
  now: RunsNow,
): readonly FollowRow[] => {
  const offered = followsOf(pickable, ladders);
  if (offered.length === 0) return [];
  const names = pickable.ladders;
  const cardsOf = (name: LadderName): readonly MapCard[] =>
    pickable.maps.find((map) => map.name === name)?.cards ?? [];
  const followed = followedMap(names, chosen);
  const ownFollow = (name: LadderName): Follow | null => {
    if (names.length === 1) return GARDEN;
    return (
      offered.find(
        (follow) => follow.kind === "ladder" && follow.ladder === name,
      ) ?? null
    );
  };
  const garden: readonly FollowRow[] =
    names.length < 2
      ? []
      : [
          {
            key: "follow-garden",
            label: GARDENS_LADDER,
            about: null,
            cards: [],
            stands: -1,
            chosen: sameChoice(chosen, GARDEN),
            follow: GARDEN,
          },
        ];
  const maps = names.map((name): FollowRow => {
    const cards = cardsOf(name);
    const isFollowed = name === followed;
    return {
      key: `follow-map-${name}`,
      label: name,
      about: cards.length === 0 ? NO_CARDS : null,
      cards,
      stands: isFollowed
        ? cards.findIndex((card) => standsOnCard(now, card))
        : -1,
      chosen: isFollowed,
      follow: ownFollow(name),
    };
  });
  return [...garden, ...maps];
};

type PoolModelItem = {
  readonly key: string;
  readonly model: ModelId;
  readonly label: string;
  readonly servedBy: string;
  readonly chosen: boolean;
};

const poolModelsOf = (
  pickable: Pickable,
  activePool: LadderName | null,
  chosen: RouteChoice | null,
): readonly PoolModelItem[] => {
  const bans = allBansOf(pickable);
  const poolMap =
    activePool !== null
      ? (pickable.maps.find((m) => m.name === activePool) ?? null)
      : (pickable.maps[0] ?? null);
  const cards = poolMap?.cards ?? [];
  const seen = new Set<string>();
  const items: PoolModelItem[] = [];
  for (const card of cards) {
    const entry = pickable.entries.find((e) => e.on && e.name === card.program);
    if (entry === undefined) continue;
    const offers = modelsOf(entry);
    for (const offer of offers) {
      if (isGloballyBanned(bans, offer.id, offer.name)) continue;
      if (
        isModelBanned(bans, offer.id, offers, {
          pool: poolMap?.name ?? null,
          program: card.program,
          credential: card.credential,
        }) !== null
      )
        continue;
      const canon = canonicalModel(offer.id);
      if (seen.has(canon)) continue;
      seen.add(canon);
      const acct = accountNamed(card.credential);
      const servedBy = acct === null ? entry.shown : `${entry.shown} · ${acct}`;
      const isChosen =
        chosen !== null &&
        chosen.kind === "model" &&
        chosen.pool === activePool &&
        canonicalModel(chosen.model) === canon;
      items.push({
        key: `pool-model-${canon}`,
        model: offer.id,
        label: offer.name,
        servedBy,
        chosen: isChosen,
      });
    }
  }
  return items;
};

const isFollowable = (row: FollowRow): boolean => row.follow !== null;

const recorded = (choice: RouteChoice): RecentModel | null =>
  choice.kind === "picked" && choice.picked.model !== null
    ? { program: choice.picked.program, model: choice.picked.model }
    : null;

const at = <T extends { readonly key: string }>(
  items: readonly T[],
  key: string | null,
): number =>
  Math.max(
    0,
    items.findIndex((item) => item.key === key),
  );

const stepped = <T extends { readonly key: string }>(
  items: readonly T[],
  key: string | null,
  by: string,
): string | null => {
  const now = at(items, key);
  const to: Readonly<Record<string, number>> = {
    ArrowDown: now + 1,
    ArrowUp: now - 1,
    Home: 0,
    End: items.length - 1,
  };
  const next = to[by];
  return next === undefined || items.length === 0
    ? null
    : items[(next + items.length) % items.length]!.key;
};

const OPTION =
  "flex cursor-pointer items-center gap-2 rounded-tab text-ink touch:min-h-11";

const fill = (cursor: boolean): string =>
  cursor ? "bg-hover" : "bg-transparent";

const RAIL_MARK = cx(
  "relative flex size-10 flex-none cursor-pointer touch:min-h-11 touch:w-auto touch:gap-1 touch:px-2 items-center justify-center rounded-card text-muted hover:text-ink",
  RAISED_WHEN_CHECKED,
);

function Check() {
  return (
    <span data-check="" className="flex-none text-ink">
      <Icon name="check" size={13} />
    </span>
  );
}

function NoteLine({ note }: { readonly note: Note }) {
  return (
    <p
      className={cx(
        "m-0 px-3 py-1 text-meta",
        note.tone === "failed" ? "text-red" : "text-muted",
      )}
    >
      {note.words}
    </p>
  );
}

const described = (row: ListRow): Readonly<Record<string, string>> => {
  const told = [
    ...(row.banned ? [BANNED_FOR_TENDIES] : []),
    ...row.facts,
    ...(row.hover === null ? [] : [row.hover]),
  ];
  if (told.length === 0) return {};
  return {
    "aria-description": told.join(" · "),
    ...(row.hover === null ? {} : { title: row.hover }),
  };
};

const heldOf = (now: RunsNow): string | null =>
  now.kind === "runs" ? now.held : null;

function SettingsPress({
  onSettings,
}: {
  readonly onSettings: (() => void) | null;
}) {
  if (onSettings === null) return null;
  return (
    <GlyphPress
      glyph="settings"
      words={SETTINGS}
      keys={null}
      look="square"
      current={false}
      disabled={false}
      onPress={onSettings}
    />
  );
}

function AskAgainPress({
  shown,
  asking,
  onAsk,
}: {
  readonly shown: string;
  readonly asking: boolean;
  readonly onAsk: () => void;
}) {
  const words = `Ask ${shown} for its models again`;
  return (
    <Tip detail={null} text={words} keys={null}>
      <button
        type="button"
        aria-label={words}
        aria-busy={asking || undefined}
        disabled={asking}
        className={glyphPressClass("square")}
        onClick={onAsk}
      >
        <Icon name="retry" size={NAV_GLYPH} />
      </button>
    </Tip>
  );
}

const HEAD =
  "m-0 break-words px-3 pb-1 pt-2 text-meta font-semibold text-muted";

const THEN = "before:text-faint before:content-['→']";

function CardChain({
  row,
  pickable,
}: {
  readonly row: FollowRow;
  readonly pickable: Pickable;
}) {
  if (row.cards.length === 0)
    return row.about === null ? null : (
      <span className="block text-meta text-faint">{row.about}</span>
    );
  return (
    <ol
      aria-label={row.label}
      className="m-0 flex list-none flex-wrap items-center gap-x-1 gap-y-[2px] p-0 text-meta text-faint"
    >
      {row.cards.map((card, place) => (
        <li
          key={pathKey(card)}
          data-stands={place === row.stands ? "" : undefined}
          className={cx(
            "flex min-w-0 items-center gap-1",
            place > 0 && THEN,
            place === row.stands && "text-ink",
          )}
        >
          <ProgramMark
            kind={kindIn(pickable.entries, card.program)}
            size={12}
          />
          <span className="min-w-0 break-words">
            {`${shownIn(pickable.entries, card.program)} · ${standsOnWords(card.credential)}`}
            {place === row.stands ? " · now" : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

type RungMark = "now" | "spent" | "next" | "later" | "elsewhere";

type LadderItem =
  | {
      readonly kind: "step";
      readonly key: string;
      readonly step: LadderStep;
      readonly programKind: string | null;
      readonly place: number;
      readonly mark: RungMark;
      readonly back: string | null;
    }
  | { readonly kind: "another"; readonly key: string }
  | { readonly kind: "edit"; readonly key: string };

const ANOTHER = "Another model or effort…";

const EDIT_FALLBACKS = "Edit these fallbacks";

const marksOf = (steps: readonly LadderStep[]): readonly RungMark[] => {
  const here = steps.findIndex((step) => step.state === "now");
  const next = steps.findIndex(
    (step, at) => at > here && step.state === "free",
  );
  return steps.map((step, at) => {
    if (
      step.state === "now" ||
      step.state === "spent" ||
      step.state === "elsewhere"
    )
      return step.state;
    return at === next ? "next" : "later";
  });
};

const rungsOf = (
  ladder: Ladder,
  entries: readonly PickEntry[],
  editable: boolean,
): readonly LadderItem[] => {
  if (ladder.steps.length === 0) return [];
  const marks = marksOf(ladder.steps);
  const steps = ladder.steps.map((step, at): LadderItem => ({
    kind: "step",
    key: `rung-${at}`,
    step,
    programKind: kindIn(entries, step.program),
    place: at + 1,
    mark: marks[at]!,
    back: step.frees === null ? null : ladder.when(step.frees),
  }));
  return [
    ...steps,
    { kind: "another", key: "another" },
    ...(editable ? [{ kind: "edit", key: "edit" } as const] : []),
  ];
};

const pressable = (item: LadderItem): boolean =>
  item.kind !== "step" || (item.mark !== "spent" && item.mark !== "elsewhere");

const stepModel = (step: LadderStep, truth: Truth | null): string =>
  step.model === null
    ? automaticOn(step.state === "now" ? truth : null, step)
    : (step.modelShown ?? step.model);

const stepWords = (step: LadderStep, shown: string, model: string): string =>
  [
    shown,
    model,
    ...(step.effort === null ? [] : [step.effort]),
    standsOnWords(step.credential),
  ].join(" · ");

const rungWords = (
  item: Extract<LadderItem, { readonly kind: "step" }>,
  shown: string,
  model: string,
): string => {
  const words = stepWords(item.step, shown, model);
  if (item.mark === "now") return `${words}. Runs now.`;
  if (item.mark === "spent")
    return `${words}. Spent${item.back === null ? "" : `; free again at ${item.back}`}.`;
  if (item.mark === "elsewhere") return `${words}. Runs on another machine.`;
  return `Switch to ${words}`;
};

const RUNG: Readonly<Record<RungMark, string>> = {
  now: "bg-accent text-accent-foreground",
  spent: "border border-line-strong bg-surface text-faint",
  next: "border border-accent/60 bg-surface text-accent-text",
  later: "border border-line-strong bg-surface text-faint",
  elsewhere: "border border-line-strong bg-surface text-faint",
};

function RungSaid({
  mark,
  back,
}: {
  readonly mark: RungMark;
  readonly back: string | null;
}) {
  if (mark === "now") {
    return (
      <span className="flex items-center gap-1 text-accent-text">
        runs now
        <Icon name="check" size={12} />
      </span>
    );
  }
  if (mark === "spent")
    return (
      <span className="text-faint">
        spent{back === null ? "" : " · back "}
        {back === null ? null : (
          <span className="tabular-nums text-fact">{back}</span>
        )}
      </span>
    );
  if (mark === "next")
    return <span className="text-faint">if this one is spent</span>;
  return mark === "elsewhere" ? (
    <span className="text-faint">on another machine</span>
  ) : null;
}

const RETURNED_BY_THE_DROPDOWN = (): boolean => false;

export function PickerPress({
  kind,
  icon,
  children,
  ...given
}: {
  readonly kind: PressKind;
  readonly icon: IconName;
  readonly children: ReactNode;
} & Omit<ComponentPropsWithRef<"button">, "children" | "className">) {
  return (
    <button
      type="button"
      {...given}
      className={cx(
        labelledPress(kind),
        "max-w-full data-[popup-open]:bg-selected",
      )}
    >
      <Icon name={icon} size={14} />
      {children}
    </button>
  );
}

function ModelPicker({
  options,
  picks,
  apply,
  onProvider,
  roleName,
  personal,
  sheet,
  onClose,
  host,
  title,
  onSettings,
  opens,
}: {
  readonly options: ModelOptions;
  readonly picks: Extract<Picks, { kind: "read" }>;
  readonly apply?: ApplyOrder;
  readonly onProvider?: ApplyChoice;
  readonly roleName?: string;
  readonly personal?: ProviderChoice | null;
  readonly sheet: boolean;
  readonly onClose: () => void;
  readonly host: PickerHost;
  readonly title: string;
  readonly onSettings: (() => void) | null;
  readonly opens: PickerOpens;
}) {
  const root = useRef<HTMLDivElement | null>(null);
  const trap = useOverlayFocus(
    root,
    opens.kind === "effort"
      ? '[aria-pressed="true"]'
      : '[data-order-panel="model"]',
    RETURNED_BY_THE_DROPDOWN,
  );
  const Popup = sheet ? Drawer.Popup : Popover.Popup;
  const Body = sheet ? Drawer.Content : "div";
  return (
    <Popup
      ref={root}
      tabIndex={-1}
      aria-modal={sheet || undefined}
      onKeyDown={trap}
      aria-label={title}
      data-route-picker=""
      initialFocus={false}
      finalFocus={false}
      className={cx(
        "flex min-h-0 flex-col overflow-hidden floating outline-none",
        sheet
          ? "bottom-sheet max-h-[90dvh] tablet:max-w-[640px]"
          : "pops-in max-h-[min(540px,var(--available-height))] w-[460px] max-w-[calc(100vw-16px)] rounded-palette",
      )}
    >
      <div className="flex min-h-11 items-center gap-3 border-b border-line px-3 text-ui font-semibold text-ink">
        {sheet ? (
          <>
            <SheetHandle />
            <Drawer.Title className="m-0 min-w-0 flex-1 truncate text-ui">
              {title}
            </Drawer.Title>
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate">{title}</span>
        )}
        <GlyphPress
          glyph="x"
          words="Close"
          keys="Esc"
          look="square"
          current={false}
          disabled={false}
          onPress={onClose}
        />
      </div>
      <Body className="flex min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain p-3">
        {options.current && (
          <p className="m-0 break-words text-meta text-muted">
            {options.temporary ? "This turn" : "Running"} ·{" "}
            {[
              ...(options.providers && options.current.credential
                ? [
                    providerWords(options, {
                      program: options.current.program,
                      credential: options.current.credential,
                    }).name,
                  ]
                : [
                    shownIn(options.catalog.entries, options.current.program),
                    options.current.credential &&
                      accountNamed(options.current.credential),
                  ]),
              options.current.modelShown ?? options.current.model,
              options.current.effort,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        {options.issue && (
          <p role="status" className="m-0 text-meta text-amber">
            {options.issue}
          </p>
        )}
        {options.providers &&
        onProvider &&
        !(options.providers.legacy && options.custom && apply) ? (
          <ProviderPicker
            roleName={roleName}
            options={options}
            value={
              personal === undefined ? options.providers.personal : personal
            }
            initialEffort={opens.kind === "effort"}
            save={onProvider}
            close={onClose}
          />
        ) : apply ? (
          <ModelOrderEditor
            entries={options.catalog.entries}
            available={options.available}
            order={options.order}
            opening={opens.kind === "effort" ? "effort" : undefined}
            effort={opens.kind === "effort" ? opens : null}
            inherit={options.custom ? () => apply(null, options) : null}
            save={(value) => apply(value, options)}
            close={onClose}
            refresh={async (entry) => {
              const of = picks.readFor.get(entry.name);
              if (!of) return "Reopen the picker to refresh this program.";
              return (await host.askAgain(of, entry.name)).notice;
            }}
          />
        ) : null}
        {onSettings && (
          <button
            type="button"
            className={labelledPress("ghost")}
            onClick={onSettings}
          >
            Open the garden’s settings
          </button>
        )}
      </Body>
    </Popup>
  );
}

export function RoutePicker({
  from,
  open,
  onOpenChange,
  ...props
}: RoutePickerProps) {
  return (
    <Dropdown from={from} open={open} onOpenChange={onOpenChange}>
      {(settled, sheet) =>
        props.picks.kind === "read" &&
        props.picks.options &&
        (props.onOrder ||
          (props.onProvider && props.picks.options.providers)) ? (
          <ModelPicker
            options={props.picks.options}
            picks={props.picks}
            title={props.title}
            sheet={sheet}
            apply={props.onOrder}
            onProvider={props.onProvider}
            roleName={props.roleName}
            personal={props.personal}
            host={props.host}
            opens={props.opens}
            onSettings={props.onSettings}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <Picker
            {...props}
            sheet={sheet}
            onClose={() => onOpenChange(false)}
            settled={settled}
          />
        )
      }
    </Dropdown>
  );
}

const SEARCH_FIRST =
  ':root:not([data-phone]):not([data-tablet]) input[type="search"]';

const headOver = (row: HTMLElement): number =>
  row.closest("[role=group]")?.querySelector<HTMLElement>("[data-section-head]")
    ?.offsetHeight ?? 0;

const intoView = (row: HTMLElement, block: ScrollLogicalPosition): void => {
  row.style.scrollMarginTop = `${String(headOver(row))}px`;
  row.scrollIntoView?.({ block });
};

const onARowsEdge = (list: HTMLElement, ticked: HTMLElement): void => {
  const top = list.getBoundingClientRect().top;
  const cut = [...list.querySelectorAll<HTMLElement>("[role=option]")].find(
    (row) => {
      const box = row.getBoundingClientRect();
      return box.top < top + headOver(row) && box.bottom > top + headOver(row);
    },
  );
  if (cut === undefined) return;
  const by = cut.getBoundingClientRect().top - (top + headOver(cut));
  const was = list.scrollTop;
  list.scrollTop = was + by;
  if (
    ticked.getBoundingClientRect().bottom > list.getBoundingClientRect().bottom
  )
    list.scrollTop = was;
};

function Picker({
  title,
  titleRow,
  machineNamed,
  picks: given,
  chosen,
  now,
  ladders,
  ladder,
  opens,
  host,
  onModel,
  onChoose,
  onSettings,
  onClose,
  settled,
  sheet,
}: Omit<RoutePickerProps, "from" | "open" | "onOpenChange"> & {
  readonly onClose: () => void;
  readonly settled: boolean;
  readonly sheet: boolean;
}) {
  const [answers, setAnswers] = useState<ReadonlyMap<ProgramName, Answered>>(
    new Map(),
  );
  const [asking, setAsking] = useState<ReadonlySet<ProgramName>>(new Set());
  const picks = withAnswers(given, answers);
  const pickable = picks.kind === "read" ? picks.pickable : null;
  const rungs = rungsOf(ladder, entriesOf(picks), onSettings !== null);
  const rail =
    pickable === null
      ? []
      : railOf(pickable, ladders, chosen, rungs.length > 0);
  const truth = truthOf(pickedOf(chosen), now);
  const [start] = useState(() => startOf(rail, truth, opens, rungs));
  const [begun, setBegun] = useState(pickable !== null);
  const [lookAt, setLook] = useState<string | null>(start.look);
  const [rowAt, setRow] = useState<string | null>(start.row);
  const [levelAt, setLevel] = useState<string | null>(start.level);
  const [column, setColumn] = useState<Column>(start.column);
  const [query, setQuery] = useState("");
  if (!begun && pickable !== null) {
    const late = startOf(rail, truth, opens, rungs);
    setBegun(true);
    setLook(late.look);
    setRow(late.row);
    setLevel(late.level);
    setColumn(late.column);
  }
  const recent = useRecentModels(host.recents);
  const root = useRef<HTMLDivElement | null>(null);
  const search = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const levelsBox = useRef<HTMLDivElement | null>(null);
  const pointer = usePointerMoves();
  const timers = useTimers();
  const dwell = useRef<{ readonly handle: unknown } | null>(null);
  const movedBy = useRef<"keys" | "pointer">("keys");
  useOverlayFocus(root, SEARCH_FIRST, RETURNED_BY_THE_DROPDOWN);
  const ids = useId();
  const searching = query.trim() !== "";
  const item = rail[at(rail, lookAt)] ?? null;
  const look = item?.look ?? null;
  const following = look !== null && look.kind === "follow" && !searching;
  const entry =
    pickable !== null && look !== null && look.kind === "program"
      ? (pickable.entries.find((one) => one.name === look.program) ?? null)
      : null;
  const sections = sectionsOf(pickable, entry, {
    query,
    recent,
    truth,
    banned: pickable === null ? [] : pickable.banned,
    bans: pickable === null ? [] : allBansOf(pickable),
  });
  const rows = sections.flatMap((section) => section.rows);
  const laddered = following && rungs.length > 0;
  const allFollows =
    following && pickable !== null
      ? followRowsOf(pickable, ladders, chosen, now)
      : [];
  const follows =
    laddered &&
    pickable !== null &&
    pickable.ladders.length < 2 &&
    pickedOf(chosen) === null
      ? []
      : allFollows;
  const activePool =
    chosen !== null && chosen.kind === "model"
      ? chosen.pool
      : chosen !== null && chosen.kind === "ladder"
        ? chosen.ladder
        : null;
  const poolModels =
    following && pickable !== null
      ? poolModelsOf(pickable, activePool, chosen)
      : [];
  const followable = follows.filter(isFollowable);
  const followRow =
    followable.find((one) => one.key === rowAt) ??
    followable.find((one) => one.chosen) ??
    null;
  const reachable: readonly { readonly key: string }[] = laddered
    ? [...rungs.filter(pressable), ...followable]
    : followable;
  const rungAt = laddered
    ? (rungs.find((one) => one.key === rowAt && pressable(one)) ?? null)
    : null;
  const followAt = laddered
    ? (followable.find((one) => one.key === rowAt) ?? null)
    : followRow;
  const row =
    rows.find((one) => one.key === rowAt) ??
    rows.find((one) => one.chosen) ??
    (searching ? (rows[0] ?? null) : null);
  const levels = levelsOf(row, truth);
  const levelled = rows.some(
    (one) => one.offer !== null && one.offer.efforts.length > 0,
  );
  const shownColumn =
    levels.length === 0 && column === "levels" ? "list" : column;
  const active = searching && shownColumn === "rail" ? "list" : shownColumn;
  const listed = following
    ? (rungAt?.key ?? followAt?.key ?? null)
    : (row?.key ?? null);
  const underKey = underOf(
    active,
    item,
    listed,
    levels[at(levels, levelAt)] ?? null,
  );
  const optionId = (key: string): string => `${ids}-${active}-${key}`;
  const underId = underKey === null ? null : optionId(underKey);
  const lookedAt = item?.key ?? null;
  const onAny = pickable !== null && pickable.entries.some((one) => one.on);
  useEffect(() => {
    const ticked =
      list.current?.querySelector<HTMLElement>("[role=option][data-chosen]") ??
      null;
    if (ticked === null || list.current === null) return;
    intoView(ticked, "start");
    onARowsEdge(list.current, ticked);
  }, [lookedAt, settled, begun]);
  useEffect(() => {
    if (movedBy.current !== "keys") return;
    const shown = underId === null ? null : document.getElementById(underId);
    if (shown !== null) intoView(shown, "nearest");
  }, [underId]);
  const askedFor =
    entry !== null && picks.kind === "read"
      ? (picks.readFor.get(entry.name) ?? null)
      : null;
  const answer = (program: ProgramName, answered: Answered): void => {
    setAnswers((was) => new Map(was).set(program, answered));
    setAsking((was) => new Set([...was].filter((one) => one !== program)));
  };
  const askAgain = (of: PicksOf, asked: PickEntry): void => {
    const program = asked.name;
    setAsking((was) => new Set(was).add(program));
    setAnswers((was) =>
      new Map(was).set(program, {
        entry: was.get(program)?.entry ?? null,
        notice: null,
      }),
    );
    void host.askAgain(of, program).then(
      (told) =>
        answer(program, {
          entry:
            entriesOf(told.picks).find((one) => one.name === program) ?? null,
          notice: told.notice,
        }),
      () =>
        answer(program, {
          entry: null,
          notice: `Asking ${asked.shown} for its models again got no answer.`,
        }),
    );
  };
  const notice =
    entry === null ? null : (answers.get(entry.name)?.notice ?? null);
  const settle = (): void => {
    if (dwell.current !== null) timers.clearTimeout(dwell.current.handle);
    dwell.current = null;
  };
  useEffect(() => settle, []);
  useEffect(() => {
    const element = root.current;
    if (!onAny || element === null || document.activeElement !== element)
      return;
    focusKept(element.querySelector<HTMLElement>(SEARCH_FIRST));
  }, [onAny]);
  const choose = (choice: RouteChoice): void => {
    const model = recorded(choice);
    if (model !== null) host.recents.note(model);
    onChoose(choice);
  };
  const lookInto = (next: RailItem): void => {
    settle();
    setLook(next.key);
    setRow(null);
    setColumn("rail");
  };
  const markedLevel = (next: ListRow): string =>
    levelsOf(next, truth).find((one) => one.chosen)?.key ?? levelKey(null);
  const pressRow = (next: ListRow): void => {
    settle();
    setRow(next.key);
    if (next.offer === null || next.offer.efforts.length === 0)
      return choose({
        kind: "picked",
        picked: { ...next.path, model: next.offer?.id ?? null, effort: null },
      });
    if (sheet) search.current?.blur();
    setLevel(markedLevel(next));
    setColumn("levels");
    if (onModel !== null)
      onModel({ ...next.path, model: next.offer.id, effort: null });
  };
  const pressLevel = (level: LevelRow): void => {
    if (row === null || row.offer === null) return;
    choose({
      kind: "picked",
      picked: { ...row.path, model: row.offer.id, effort: level.effort },
    });
  };
  const anotherModel = (): void => {
    settle();
    const program = truth?.path.program ?? null;
    const into =
      rail.find(
        (one) => one.look.kind === "program" && one.look.program === program,
      ) ??
      rail.find((one) => one.look.kind === "program") ??
      null;
    if (into === null) return;
    setLook(into.key);
    setRow(
      truth === null ||
        into.look.kind !== "program" ||
        truth.path.program !== into.look.program
        ? null
        : rowKey(truth.path, truth.model),
    );
    setColumn(truth === null ? "rail" : "list");
  };
  const pressRung = (item: LadderItem): void => {
    if (item.kind === "another") return anotherModel();
    if (item.kind === "edit") return onSettings?.();
    if (!pressable(item)) return;
    if (item.mark === "now") return onClose();
    choose({
      kind: "picked",
      picked: {
        program: item.step.program,
        credential: item.step.credential,
        model: item.step.model,
        effort: item.step.effort,
      },
    });
  };
  const pointRung = (item: LadderItem, event: PointedAt): void =>
    pointed(event, () => {
      if (pressable(item)) showRow(item.key);
    });
  const pressFollow = (next: FollowRow): void => {
    if (next.follow === null) return;
    if (next.chosen) return onClose();
    choose(next.follow);
  };
  const pointed = (
    event: PointedAt,
    apply: (from: Point, to: Point) => void,
  ): void => {
    const step = pointer.moved(event);
    if (step === null) return;
    settle();
    movedBy.current = "pointer";
    apply(step.from, step.to);
  };
  const showRow = (key: string): void => {
    setRow(key);
    setColumn("list");
  };
  const pointAt = (next: ListRow, event: PointedAt): void =>
    pointed(event, (from, to) => {
      if (
        row === null ||
        next.key === row.key ||
        levels.length === 0 ||
        !headsFor(from, to, levelsBox.current?.getBoundingClientRect() ?? null)
      )
        return showRow(next.key);
      const handle = timers.setTimeout(() => {
        dwell.current = null;
        showRow(next.key);
      }, AIM_DWELL_MS);
      dwell.current = { handle };
    });
  const pointFollow = (next: FollowRow, event: PointedAt): void =>
    pointed(event, () => {
      if (next.follow !== null) showRow(next.key);
    });
  const pointLevel = (level: LevelRow, event: PointedAt): void =>
    pointed(event, () => {
      setLevel(level.key);
      setColumn("levels");
    });
  const pointerLeft = (): void => {
    pointer.forget();
    settle();
  };
  const intoList = (): void => {
    setRow(
      following
        ? (rungAt?.key ?? followAt?.key ?? reachable[0]?.key ?? null)
        : (row?.key ?? rows[0]?.key ?? null),
    );
    setColumn("list");
  };
  const enter = (): void => {
    if (active === "levels") return pressLevel(levels[at(levels, levelAt)]!);
    if (active === "list" && rungAt !== null) return pressRung(rungAt);
    if (active === "list" && following && followAt !== null)
      return pressFollow(followAt);
    if (active === "list" && row !== null) return pressRow(row);
    if (look !== null) intoList();
  };
  const across = (key: string): void => {
    if (key === "ArrowRight" && active === "rail" && look !== null)
      return intoList();
    if (
      key === "ArrowRight" &&
      active === "list" &&
      row !== null &&
      levels.length > 0
    ) {
      setLevel(markedLevel(row));
      return setColumn("levels");
    }
    if (key === "ArrowLeft" && active === "levels") return setColumn("list");
    if (key === "ArrowLeft" && active === "list" && !searching)
      setColumn("rail");
  };
  const along = (key: string): void => {
    if (active === "rail") {
      const next = rail.find(
        (one) => one.key === stepped(rail, item?.key ?? null, key),
      );
      return next === undefined ? undefined : lookInto(next);
    }
    if (active === "list") {
      const next = following
        ? stepped(reachable, rungAt?.key ?? followAt?.key ?? null, key)
        : stepped(rows, row?.key ?? null, key);
      if (next !== null) setRow(next);
      return setColumn("list");
    }
    setLevel(stepped(levels, levels[at(levels, levelAt)]?.key ?? null, key));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (
      sheet &&
      event.target instanceof Element &&
      event.target.closest("button") !== null
    )
      return;
    const typing = event.target instanceof HTMLInputElement;
    settle();
    movedBy.current = "keys";
    if (
      ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) &&
      !(typing && ["Home", "End"].includes(event.key) && searching)
    ) {
      event.preventDefault();
      event.stopPropagation();
      return along(event.key);
    }
    if (
      (event.key === "ArrowRight" || event.key === "ArrowLeft") &&
      !(typing && searching)
    ) {
      event.preventDefault();
      event.stopPropagation();
      return across(event.key);
    }
    if (event.key === "Enter" || (event.key === " " && !typing)) {
      event.preventDefault();
      event.stopPropagation();
      return enter();
    }
    if (event.key.length === 1 && !typing && !event.metaKey && !event.ctrlKey)
      focusKept(search.current);
  };
  const held = heldOf(now);
  const listName = following ? FALLBACKS : listNameOf(searching, entry);
  const drawsList = following
    ? follows.length > 0 || laddered
    : listName !== "" && !(searching && rows.length === 0);
  const shownOf = (program: ProgramName): string =>
    pickable === null ? String(program) : shownIn(pickable.entries, program);
  const ladderName =
    pickable === null ? null : followedMap(pickable.ladders, chosen);
  const drawRung = (item: LadderItem) => {
    const cursor = cursorOn("list", item.key);
    if (item.kind !== "step") {
      const words = item.kind === "another" ? ANOTHER : EDIT_FALLBACKS;
      return (
        <div
          key={item.key}
          role="option"
          id={optionId(item.key)}
          aria-label={words}
          aria-selected={active === "list" && item.key === underKey}
          data-ladder-action={item.kind}
          className={cx(OPTION, "min-h-8 px-[10px] py-1 text-ui", fill(cursor))}
          onMouseEnter={(event) => pointRung(item, event)}
          onMouseMove={(event) => pointRung(item, event)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => pressRung(item)}
        >
          <span className="flex text-faint">
            <Icon
              name={item.kind === "another" ? "search" : "settings"}
              size={13}
            />
          </span>
          <span className="min-w-0 flex-1">{words}</span>
        </div>
      );
    }
    const shown = shownOf(item.step.program);
    const model = stepModel(item.step, truth);
    const words = rungWords(item, shown, model);
    const quiet = item.mark === "spent" || item.mark === "elsewhere";
    const last = !rungs.some(
      (one, at) => one.kind === "step" && at > rungs.indexOf(item),
    );
    return (
      <div
        key={item.key}
        role="option"
        id={optionId(item.key)}
        aria-label={words}
        aria-selected={active === "list" && item.key === underKey}
        aria-disabled={quiet ? true : undefined}
        data-chosen={item.mark === "now" ? "" : undefined}
        data-rung={item.mark}
        className={cx(
          OPTION,
          "relative min-h-12 items-start gap-3 px-[10px] py-[7px]",
          quiet && "cursor-default",
          fill(cursor),
        )}
        onMouseEnter={(event) => pointRung(item, event)}
        onMouseMove={(event) => pointRung(item, event)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => pressRung(item)}
      >
        <span className="relative flex w-4 flex-none justify-center self-stretch">
          {last ? null : (
            <span
              aria-hidden="true"
              className="absolute left-1/2 top-[22px] -bottom-[16px] w-px -translate-x-1/2 bg-line-strong"
            />
          )}
          <span
            aria-hidden="true"
            className={cx(
              "relative mt-[2px] flex size-4 items-center justify-center rounded-full tabular-nums text-[9px] leading-none",
              RUNG[item.mark],
            )}
          >
            {item.mark === "spent" ? (
              <Icon name="clock" size={9} />
            ) : (
              item.place
            )}
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={cx(
              "flex min-w-0 items-center gap-[6px] text-ui",
              quiet ? "text-muted" : "text-ink",
            )}
          >
            <span
              title={shown}
              className={cx(
                "flex flex-none",
                quiet ? "text-faint" : "text-ink",
              )}
            >
              <ProgramMark kind={item.programKind} size={12} />
            </span>
            <span
              className={cx(
                "min-w-0 wrap-anywhere",
                quiet ? "" : "font-medium",
              )}
            >
              {model}
            </span>
            {item.step.effort === null ? null : (
              <span className="whitespace-nowrap text-meta text-faint">
                {item.step.effort}
              </span>
            )}
          </span>
          <span className="tabular-nums text-fact text-faint">
            {standsOnWords(item.step.credential)}
          </span>
        </span>
        <span className="flex flex-none items-center gap-1 pt-[2px] text-meta">
          <RungSaid mark={item.mark} back={item.back} />
        </span>
      </div>
    );
  };
  const cursorOn = (where: Column, key: string): boolean =>
    active === where && key === underKey;
  const drawRow = (one: ListRow) => (
    <div
      key={one.key}
      role="option"
      id={optionId(one.key)}
      aria-label={one.label}
      aria-selected={active === "list" && one.key === underKey}
      data-chosen={one.chosen ? "" : undefined}
      {...described(one)}
      className={cx(
        OPTION,
        "min-h-8 px-3 py-1",
        fill(cursorOn("list", one.key)),
      )}
      onMouseEnter={(event) => pointAt(one, event)}
      onMouseMove={(event) => pointAt(one, event)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => pressRow(one)}
    >
      <span className="min-w-0 flex-1 whitespace-normal break-words text-ui text-ink">
        {one.label}
        {one.facts.length === 0 ? null : (
          <span data-row-facts="" className="block text-meta text-faint">
            {one.facts.join(" · ")}
          </span>
        )}
        {one.banned ? (
          <span data-row-banned="" className="block text-meta text-amber">
            {BANNED_FOR_TENDIES}
          </span>
        ) : null}
      </span>
      {one.chosen ? <Check /> : null}
      {one.offer !== null && one.offer.efforts.length > 0 ? (
        <span className="flex-none text-faint">
          <Icon name="chevron_r" size={12} />
        </span>
      ) : null}
    </div>
  );
  const drawFollow = (one: FollowRow) => (
    <div
      key={one.key}
      role="option"
      id={optionId(one.key)}
      aria-label={one.label}
      aria-selected={active === "list" && one.key === underKey}
      aria-disabled={one.follow === null ? true : undefined}
      data-chosen={one.chosen ? "" : undefined}
      className={cx(
        OPTION,
        "min-h-8 px-3 py-[6px]",
        one.follow === null && "cursor-default",
        fill(cursorOn("list", one.key)),
      )}
      onMouseEnter={(event) => pointFollow(one, event)}
      onMouseMove={(event) => pointFollow(one, event)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => pressFollow(one)}
    >
      <div className="min-w-0 flex-1 whitespace-normal break-words text-ui text-ink">
        {one.label}
        {pickable === null ? null : <CardChain row={one} pickable={pickable} />}
      </div>
      {one.chosen ? <Check /> : null}
    </div>
  );
  const Popup = sheet ? Drawer.Popup : Popover.Popup;
  const Body = sheet ? Drawer.Content : "div";
  return (
    <Popup
      ref={root}
      aria-label={title}
      aria-modal={sheet || undefined}
      tabIndex={-1}
      initialFocus={false}
      finalFocus={false}
      className={cx(
        "flex flex-col floating outline-none",
        sheet
          ? "bottom-sheet h-[min(520px,100%)] overflow-hidden tablet:max-w-[640px]"
          : "pops-in h-[min(440px,var(--available-height))] w-[600px] max-w-[calc(100vw-16px)] overflow-hidden rounded-palette",
      )}
      onKeyDown={onKeyDown}
      data-route-picker=""
    >
      {sheet ? (
        <div className="flex min-h-12 flex-none items-center gap-3 border-b border-line pl-4 pr-2">
          <SheetHandle />
          <Drawer.Title className="m-0 min-w-0 flex-1 text-pane-title font-semibold text-ink wrap-anywhere line-clamp-2">
            {title}
          </Drawer.Title>
          <GlyphPress
            glyph="x"
            words="Close"
            keys="Esc"
            look="square"
            current={false}
            disabled={false}
            onPress={onClose}
          />
        </div>
      ) : null}
      {!sheet && titleRow === "drawn" ? (
        <div className="flex h-9 flex-none items-center border-b border-line px-3 text-meta font-semibold text-muted">
          {title}
        </div>
      ) : null}
      <Body className="flex min-h-0 flex-1 touch:flex-col touch:overflow-y-auto touch:overscroll-contain keyboard:has-[input:focus]:[&_[data-levels]]:hidden">
        {searching || rail.length === 0 ? null : (
          <div
            role="listbox"
            aria-label="Programs"
            aria-activedescendant={
              active === "rail" && underId !== null ? underId : undefined
            }
            className="flex w-[52px] flex-none flex-col items-center gap-1 overflow-y-auto border-r border-line bg-turn p-[6px] touch:w-auto touch:flex-row touch:overflow-x-auto touch:border-b touch:border-r-0"
          >
            {rail.map((one) => (
              <div
                key={one.key}
                role="option"
                id={optionId(one.key)}
                aria-label={one.label}
                title={one.label}
                aria-selected={active === "rail" && one.key === underKey}
                data-chosen={one.chosen ? "" : undefined}
                data-checked={one.key === item?.key ? "" : undefined}
                className={RAIL_MARK}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => lookInto(one)}
              >
                {one.mark.kind === "program" ? (
                  <ProgramMark kind={one.mark.of} size={16} />
                ) : (
                  <Icon name={one.mark.icon} size={16} />
                )}
                <span className="hidden whitespace-nowrap text-meta font-medium touch:inline">
                  {one.label}
                </span>
                {one.chosen ? (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-[3px] left-1/2 size-[5px] -translate-x-1/2 rounded-full bg-ink"
                  />
                ) : null}
              </div>
            ))}
          </div>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col touch:min-h-[100px]">
          {onAny ? (
            <label
              className={cx(
                "flex h-10 flex-none cursor-text touch:h-11 items-center gap-2 border-b border-line px-3 text-muted",
                UNDERLINE_FOCUS_RING,
              )}
            >
              <Icon name="search" size={14} />
              <input
                ref={search}
                type="search"
                aria-label="Search models"
                placeholder="Search models…"
                {...TYPED}
                autoComplete="off"
                className="min-w-0 flex-1 self-stretch appearance-none border-0 bg-transparent p-0 font-sans text-ui text-ink outline-none placeholder:text-faint touch:text-touch [&::-webkit-search-cancel-button]:appearance-none"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setRow(null);
                  setColumn("list");
                }}
              />
              {entry === null || askedFor === null ? null : (
                <AskAgainPress
                  shown={entry.shown}
                  asking={asking.has(entry.name)}
                  onAsk={() => askAgain(askedFor, entry)}
                />
              )}
              <SettingsPress onSettings={onSettings} />
            </label>
          ) : null}
          <div
            ref={list}
            data-picker-list=""
            className="min-h-0 flex-1 overflow-y-auto"
            onMouseLeave={pointerLeft}
          >
            <div className="p-[6px]">
              {picks.kind === "reading" ? (
                <p className="m-0 px-3 py-2 text-meta text-muted">
                  Reading what may be picked…
                </p>
              ) : null}
              {picks.kind === "refused" ? (
                <p role="alert" className="m-0 px-3 py-2 text-meta text-red">
                  {picks.why}
                </p>
              ) : null}
              {pickable !== null && !onAny ? (
                <NoteLine
                  note={{
                    words: `No program is on for ${machineNamed}.`,
                    tone: "plain",
                  }}
                />
              ) : null}
              {entry === null || searching
                ? null
                : programNotes(entry).map((note) => (
                    <NoteLine key={note.words} note={note} />
                  ))}
              {notice === null || searching ? null : (
                <NoteLine note={{ words: notice, tone: "failed" }} />
              )}
              {searching && rows.length === 0 ? (
                <NoteLine note={{ words: NO_MATCH, tone: "plain" }} />
              ) : null}
              {drawsList ? (
                <>
                  <div
                    role="listbox"
                    aria-label={listName}
                    aria-activedescendant={
                      active === "list" && underId !== null
                        ? underId
                        : undefined
                    }
                    className={cx("flex flex-col", following && "gap-[2px]")}
                  >
                    {laddered ? (
                      <>
                        <div className="flex items-baseline justify-between px-[10px] pb-1 pt-1.5">
                          <span className="text-group text-muted">
                            {ladderName === null
                              ? FALLBACKS
                              : `${ladderName} fallbacks`}
                          </span>
                          <span className="text-meta text-faint">
                            tried in order
                          </span>
                        </div>
                        {rungs
                          .filter((one) => one.kind === "step")
                          .map(drawRung)}
                        <div
                          aria-hidden="true"
                          className="mx-[6px] my-1 h-px bg-line"
                        />
                        {rungs
                          .filter((one) => one.kind !== "step")
                          .map(drawRung)}
                        {follows.length === 0 ? null : (
                          <div
                            aria-hidden="true"
                            className="mx-[6px] my-1 h-px bg-line"
                          />
                        )}
                        {follows.map(drawFollow)}
                      </>
                    ) : following ? (
                      follows.map(drawFollow)
                    ) : (
                      sections.map((section, place) => {
                        const drawn = section.rows.map(drawRow);
                        if (
                          section.program === null &&
                          section.account === null
                        )
                          return <Fragment key={section.key}>{drawn}</Fragment>;
                        return (
                          <div
                            key={section.key}
                            role="group"
                            aria-label={section.label}
                            className="flex flex-col"
                          >
                            <div
                              data-section-head=""
                              className="sticky top-0 z-[1] bg-surface"
                            >
                              {section.program === null ||
                              sections[place - 1]?.program?.name ===
                                section.program.name ? null : (
                                <div
                                  className={cx(
                                    HEAD,
                                    "flex items-center gap-2 text-ink",
                                  )}
                                >
                                  <ProgramMark
                                    kind={section.program.kind}
                                    size={14}
                                  />
                                  <span>{section.program.shown}</span>
                                </div>
                              )}
                              {section.account === null ? null : (
                                <div className={HEAD}>{section.account}</div>
                              )}
                            </div>
                            {drawn}
                          </div>
                        );
                      })
                    )}
                  </div>
                  {following && poolModels.length > 0 ? (
                    <div
                      role="group"
                      aria-label="Models in pool"
                      className="mt-1 flex flex-col border-t border-line pt-1"
                    >
                      <div className={HEAD}>
                        {activePool === null
                          ? "Models (via fallbacks)"
                          : `Models on ${activePool}`}
                      </div>
                      {poolModels.map((one) => (
                        <button
                          key={one.key}
                          type="button"
                          aria-label={one.label}
                          data-chosen={one.chosen ? "" : undefined}
                          className={cx(
                            OPTION,
                            "min-h-8 w-full border-0 bg-transparent px-3 py-1 text-left hover:bg-hover",
                          )}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() =>
                            choose({
                              kind: "model",
                              pool: activePool,
                              model: one.model,
                              effort: null,
                            })
                          }
                        >
                          <span className="min-w-0 flex-1 whitespace-normal break-words text-ui text-ink">
                            {one.label}
                            <span className="block text-meta text-faint">
                              {one.servedBy}
                            </span>
                          </span>
                          {one.chosen ? <Check /> : null}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        </div>
        {following || !levelled ? null : (
          <div
            ref={levelsBox}
            data-levels=""
            className="flex w-[168px] flex-none flex-col border-l border-line touch:w-auto touch:border-l-0 touch:border-t touch:landscape:flex-row touch:landscape:items-center"
          >
            <div className="flex-none px-3 pt-2 touch:landscape:max-w-48 touch:landscape:pt-0">
              <div className="text-group text-muted">Effort</div>
              {row === null || row.offer === null ? null : (
                <div className="break-words text-meta text-muted">
                  {row.offer.name}
                </div>
              )}
            </div>
            {levels.length === 0 || row === null || row.offer === null ? (
              <p
                data-no-levels=""
                className="m-0 px-3 py-2 text-meta text-faint"
              >
                {levelsNote(row)}
              </p>
            ) : (
              <div
                role="listbox"
                aria-label={`Effort of ${row.offer.name}`}
                aria-activedescendant={
                  active === "levels" && underId !== null ? underId : undefined
                }
                className="flex min-h-0 flex-1 flex-col overflow-y-auto p-[6px] touch:flex-row touch:overflow-x-auto touch:gap-1 touch:px-3"
              >
                {levels.map((one) => (
                  <div
                    key={one.key}
                    role="option"
                    id={optionId(one.key)}
                    aria-label={one.label}
                    aria-selected={active === "levels" && one.key === underKey}
                    data-chosen={one.chosen ? "" : undefined}
                    className={cx(
                      OPTION,
                      "min-h-8 px-3 py-1 touch:min-w-11 touch:flex-none touch:justify-center touch:px-2",
                      fill(cursorOn("levels", one.key)),
                    )}
                    onMouseEnter={(event) => pointLevel(one, event)}
                    onMouseMove={(event) => pointLevel(one, event)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pressLevel(one)}
                  >
                    <span className="min-w-0 flex-1 whitespace-normal break-words text-ui text-ink touch:flex-none touch:whitespace-nowrap touch:text-meta">
                      {one.label}
                    </span>
                    {one.chosen ? <Check /> : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Body>
      {held === null && (onAny || onSettings === null) ? null : (
        <div className="flex flex-none items-center gap-2 border-t border-line px-3 py-2">
          {held === null ? (
            <div className="flex-1" />
          ) : (
            <p
              data-runs-now=""
              className="m-0 min-w-0 flex-1 break-words text-meta text-red"
            >
              {held}
            </p>
          )}
          {onAny ? null : <SettingsPress onSettings={onSettings} />}
        </div>
      )}
    </Popup>
  );
}
