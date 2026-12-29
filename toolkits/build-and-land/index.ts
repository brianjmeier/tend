import {
  actsFor,
  alive,
  atRest,
  BOARD_CALL_REGIONS,
  callerOf,
  ComponentId,
  decodeWith,
  defineToolkit,
  done,
  doneAll,
  factKey,
  filledSince,
  flag,
  gardenCalled,
  getTendy,
  isRecord,
  list,
  loopThrough,
  loopWords,
  nullable,
  outcomeOf,
  own,
  quoted,
  refusal,
  refused,
  standingOf,
  standingWords,
  struct,
  text,
  treeBelow,
  union,
  valueOf,
  whole,
  words as oneOf,
  type Answer,
  type Fact,
  type Seen,
  type Stored,
  type Standing,
  type Ending,
  isDraftState,
  tendyAbove,
  type Json,
  type Outcome,
  type Region,
  type ResultId,
  type Roster,
  type RosterEntry,
  type Tend,
  type TendyId,
  type Trouble,
} from "tend";
import { columnOf, COLUMNS, type Column, type TicketFacts } from "./tickets";
import { changeRecords } from "./change-records";

import { resultCodec, type Result } from "../build/index";
import { ticketNamed } from "../build/title";
import { byClock, mayPass } from "../github/client";
import {
  viewFacts,
  mention,
  shape,
  type Ci,
  type Mergeable,
  type PrFacts,
} from "../github/facts";
import { standingChangeRequests } from "../pr/gates";
import { byPerson } from "../pr/hands";
import { isProtected } from "../pr/outvoted";
import { approvalWarning, rulingsOf, type Rulings } from "../pr/rulings";
import { githubSaidNo } from "../pr/landing";
import {
  changeAt,
  FORKED_PULL,
  gardenRepository,
  handToTender,
  READ_PULL,
  readingAtHead,
} from "../pr/reviewing";
import { NEEDS_TERMS, WHO_HAS, type Who } from "../pr/agreement";
import { DRAFT_BY, type DraftBy } from "../pr/drafts";
import { isCiIn } from "../pr/gates";
import {
  findingCodec,
  findingLines,
  KEEP,
  reviewedCodec,
  VERDICTS,
  type Finding,
  type Review,
  type Reviewed,
  type Verdict,
} from "../review/index";
import { inTurn, type Turns } from "../review/in-turn";
import {
  CI_FAILING,
  CI_WAITING,
  ASKED_AT_THE_NEW_HEAD,
  ASKED_ON_THE_CHANGE,
  CLOSED_LINE,
  clipped,
  DEQUEUED,
  DROP_SAYS,
  droppedWhy,
  ENDED_LINE,
  resumedWhy,
  FLOW_NAME,
  TICKETS_PROPOSED,
  NEW_TICKET_SAYS,
  BLANK_TICKET,
  DRAFT_IT_YOURSELF,
  FLOW_SAYS,
  GITHUB_HOLDS_WHY,
  githubHeldLetter,
  pullEndedWhy,
  HANDED_IN_AGAIN_WHY,
  idleLine,
  landedLetter,
  noReviewerLetter,
  noReviewerLine,
  FORKED_OUTSIDE_LINE,
  TENDED_OUTSIDE_LINE,
  UNLOOPED_LINE,
  retryTrouble,
  leftOutName,
  MOVED_LINE,
  MOVED_SINCE_ASKED,
  NO_REVIEW_WAITS_WHY,
  notBelowWords,
  notMergedLetter,
  noWaitWords,
  NOTHING_STARTED,
  notTenderWords,
  otherBriefWords,
  PICKED_BY_THE_PERSON,
  PLAN_TO_BUILDERS,
  PLAN_TO_BUILDERS_BODY,
  PLAN_TO_BUILDERS_WHEN,
  REVIEWER_ENDED_LINE,
  reviewerGoneKey,
  reviewerGoneLetter,
  reviewerGoneTrouble,
  STEP_BACK_AFTER,
  STEP_BACK,
  CONTINUED_REVIEW,
  roundLine,
  draftLine,
  REVIEW_APPROVED,
  LATER_PUSH_LINE,
  NOT_MERGED_LINE,
  thenLine,
  owesLine,
  reviewDirection,
  PROOF_JUDGED,
  proofKey,
  proofLetter,
  roundsKey,
  REVIEW_AGAIN_SAYS,
  START_SAYS,
  startedWhy,
  startingWords,
  TAKE_SAYS,
  unknownWaitWords,
  unreviewedLetter,
  waitClosedKey,
  waitClosedTrouble,
  waitedOnWords,
  standingLine,
  cannotLandWords,
  landsWords,
  type Unlanded,
} from "./words";

export {
  CLOSED_LINE,
  DEQUEUED,
  ENDED_LINE,
  FLOW_NAME,
  FLOW_SAYS,
  githubNoReason,
  landedLetter,
  retryTrouble,
  leftOutName,
  MOVED_SINCE_ASKED,
  notBelowWords,
  notMergedLetter,
  noWaitWords,
  NOTHING_STARTED,
  notTenderWords,
  otherBriefWords,
  PICKED_BY_THE_PERSON,
  PLAN_TO_BUILDERS,
  REVIEWER_ENDED_LINE,
  reviewerGoneKey,
  reviewerGoneLetter,
  reviewerGoneTrouble,
  STEP_BACK_AFTER,
  roundsKey,
  startingWords,
  FORKED_OUTSIDE_LINE,
  TENDED_OUTSIDE_LINE,
  unknownWaitWords,
  waitClosedTrouble,
  waitedOnWords,
} from "./words";

export const LOOK_MS = 120_000;

export const NEWS_MS = 5_000;

export const FLOW_EVERY_MS = 60_000;

export const BUILDER_ROLE = "builder";

export const REVIEWER_ROLE = "reviewer";

export const FIXER_ROLE = "fixer";

const HEAD = [
  'root = Stack("stack", [head, talk])',
  "head = Head([strips])",
  "strips = Strips()",
  'flow = Region("flow")',
  'asks = Asks("inside")',
  'talk = Conversation("Talk", [asks, flow, page])',
  'page = Page("canvas")',
].join("\n");

type Looking = "clock" | "news";

type Watched = {
  readonly results: Map<TendyId, string>;
  readonly rounds: Map<string, string>;
  readonly turns: Turns;
};

const watching = new WeakMap<Tend["world"], Watched>();

const watchedOf = ({ world }: Pick<Tend, "world">): Watched => {
  const watched = watching.get(world) ?? {
    results: new Map(),
    rounds: new Map(),
    turns: new Map(),
  };
  watching.set(world, watched);
  return watched;
};

const roundOf = ({ handedIn, round }: Loop): string =>
  `${round} ${handedIn?.head ?? ""}`;

type Assigned =
  | {
      readonly kind: "ticket";
      readonly key: string;
      readonly brief: string;
      readonly findings: readonly Finding[];
    }
  | { readonly kind: "taken" };

type State = "open" | "queued" | "merged" | "closed";

const STATES: readonly State[] = ["open", "queued", "merged", "closed"];

type Shown = "open" | "merged" | "closed";

const SHOWN: readonly Shown[] = ["open", "merged", "closed"];

type Pull = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly url: string;
  readonly state: State;
  readonly title: string | null;
  readonly draft: boolean | null;
};

type Handed = { readonly branch: string; readonly head: string };

type Loop = {
  readonly garden: string;
  readonly plannedIn: string | null;
  readonly builders: readonly string[];
  readonly tendy: string;
  readonly assigned: Assigned;
  readonly tookOver: string | null;
  readonly reviewer: string | null;
  readonly reviewKey: string | null;
  readonly round: number;
  readonly handedIn: Handed | null;
  readonly pull: Pull | null;
  readonly verdict: Verdict | null;
  readonly asked: boolean;
  readonly warned: string | null;
  readonly askedAt: string | null;
  readonly asking: string | null;
  readonly toldAt: string | null;
  readonly toldWhy: string | null;
  readonly readiedAt: string | null;
  readonly handedBackAt: string | null;
  readonly stuck: Stuck | null;
  readonly owes: Owes | null;
  readonly stand: At | null;
  readonly heldTold: string | null;
  readonly ciWait: CiWait | null;
  readonly movedAt: number;
};

type Owes = {
  readonly head: string;
  readonly named: boolean;
  readonly what: readonly string[];
};

type At = {
  readonly head: string;
  readonly who: string;
  readonly line: string;
};

type Stuck = { readonly head: string; readonly why: string };

type CiWait = { readonly head: string; readonly failing: boolean };

const pullCodec = struct<Omit<Pull, "title" | "draft">>({
  owner: text,
  repo: text,
  number: whole,
  url: text,
  state: oneOf<State>(STATES),
});

type KeptLoop = Omit<Loop, "owes" | "stand" | "heldTold" | "pull"> & {
  readonly held: { readonly head: string; readonly told: boolean } | null;
  readonly pull: Omit<Pull, "title" | "draft"> | null;
};

const loopCodec = filledSince(
  {
    garden: "",
    plannedIn: null,
    builders: [],
    tookOver: null,
    reviewKey: null,
    askedAt: null,
    toldAt: null,
    toldWhy: null,
    readiedAt: null,
    handedBackAt: null,
    stuck: null,
    held: null,
    ciWait: null,
  },
  struct<KeptLoop>({
    garden: text,
    plannedIn: nullable(text),
    builders: list(text),
    tendy: text,
    assigned: union<Assigned>({
      ticket: { key: text, brief: text, findings: list(findingCodec) },
      taken: {},
    }),
    tookOver: nullable(text),
    reviewer: nullable(text),
    reviewKey: nullable(text),
    round: whole,
    handedIn: nullable(struct<Handed>({ branch: text, head: text })),
    pull: nullable(pullCodec),
    verdict: nullable(oneOf<Verdict>(VERDICTS)),
    asked: flag,
    warned: nullable(text),
    askedAt: nullable(text),
    asking: nullable(text),
    toldAt: nullable(text),
    toldWhy: nullable(text),
    readiedAt: nullable(text),
    handedBackAt: nullable(text),
    stuck: nullable(struct<Stuck>({ head: text, why: text })),
    held: nullable(
      shape<NonNullable<KeptLoop["held"]>>({ head: text, told: flag }),
    ),
    ciWait: nullable(struct<CiWait>({ head: text, failing: flag })),
    movedAt: whole,
  }),
);

type Asked = "none" | "open" | "answered";

const ASKED: readonly Asked[] = ["none", "open", "answered"];

type Waiting = {
  readonly key: string;
  readonly brief: string;
  readonly waitsOn: readonly string[];
  readonly ask: Asked;
  readonly starting: boolean;
};

const waitingCodec = struct<Waiting>({
  key: text,
  brief: text,
  waitsOn: list(text),
  ask: oneOf<Asked>(ASKED),
  starting: flag,
});

type Hand = Handed & { readonly round: number };

const handedInCodec = nullable(resultCodec);

type Facts = {
  readonly live: boolean;
  readonly title: string;
  readonly decision: string | null;
  readonly state: Shown;
  readonly head: string;
  readonly headRef: string;
  readonly baseHead: string;
  readonly baseRef: string;
  readonly draft: boolean;
  readonly fork: boolean;
  readonly mergeable: Mergeable;
  readonly ci: Ci | null;
  readonly askedChecks: readonly string[];
  readonly approvalChecks: readonly string[];
  readonly mergeQueue: boolean;
  readonly queuePosition: number | null;
};

const factsCodec = shape<Omit<Facts, "live">>({
  title: text,
  decision: nullable(text),
  state: oneOf<Shown>(SHOWN),
  head: text,
  headRef: text,
  baseHead: text,
  baseRef: text,
  draft: flag,
  fork: flag,
  mergeable: oneOf<Mergeable>(["MERGEABLE", "CONFLICTING", "UNKNOWN"]),
  ci: nullable(oneOf<Ci>(["green", "red", "running"])),
  askedChecks: list(text),
  approvalChecks: list(text),
  mergeQueue: flag,
  queuePosition: nullable(whole),
});

type Gate = {
  readonly gate: string;
  readonly passes: boolean;
  readonly why: string;
};

const gatesCodec = list(shape<Gate>({ gate: text, passes: flag, why: text }));

type OwnHold = {
  readonly who: string;
  readonly line: string;
  readonly holds: "draft" | "merge";
};

const ownHoldsCodec = list(
  shape<OwnHold>({
    who: text,
    line: text,
    holds: oneOf<OwnHold["holds"]>(["draft", "merge"]),
  }),
);

type Blocking = {
  readonly by: string;
  readonly ends: string;
  readonly keepsDraft: boolean;
};

const blockingCodec = list(
  shape<Blocking>({
    by: text,
    ends: text,
    keepsDraft: flag,
  }),
);

type Row = {
  readonly number: number;
  readonly url: string;
  readonly headRef: string;
};

const rowsCodec = list(shape<Row>({ number: whole, url: text, headRef: text }));

const LOOKED: Answer = done("looked", true);

const FORK_REFUSED: Extract<Answer, { readonly kind: "refused" }> = {
  kind: "refused",
  refusal: refusal("denied", FORKED_PULL),
};

const NOT_A_TENDY = refused(
  "denied",
  "Build and land is run by the head of a garden, a Tendy",
);

const KEPT_NOTHING = refused(
  "unreachable",
  "Build and land could not keep what it did, so nothing changed: call it again",
);

const FLOW = "build-and-land.flow";

const TICKETS = "build-and-land.tickets";
const PROGRESS = "build-and-land.progress";

const showsWork = (regions: readonly Region[]): boolean =>
  regions.some((region) =>
    [FLOW, TICKETS, PROGRESS].some(
      (one) =>
        region.component === one ||
        ("source" in region && region.source.name === one),
    ),
  );

const offeredKey = (head: TendyId): string => `tickets/${head}`;

const GRAPH_OFFER = "flow";

const placeTickets = async (tend: Tend, head: TendyId): Promise<void> => {
  const board = tend.board(head);
  if (board.kind !== "board") return;
  const graph = board.shown.find(
    (region) =>
      region.id === GRAPH_OFFER &&
      showsWork([region]) &&
      !board.kept.some((kept) => kept.id === region.id),
  );
  if (
    showsWork(board.shown.filter((region) => region !== graph)) ||
    (await tend.store.get(offeredKey(head))) !== null
  )
    return;
  if (
    graph !== undefined &&
    (await tend.erase("region", GRAPH_OFFER)).kind === "refused"
  )
    return;
  const proposed = await tend.propose({
    kind: "add",
    region: {
      id: "tickets",
      title: TICKETS_PROPOSED,
      component: ComponentId.spelled(TICKETS),
    },
  });
  if (proposed.kind === "done")
    await tend.store.put(offeredKey(head), "offered");
};

const keyOf = (head: TendyId, tendy: string): string => `${head}/${tendy}`;

const takenKeyOf = (
  head: TendyId,
  tendy: string,
  pull: Pick<Pull, "owner" | "repo" | "number">,
): string => `${keyOf(head, tendy)}/${pull.owner}/${pull.repo}/${pull.number}`;

const recordOf = (key: string): string => key.slice(key.indexOf("/") + 1);

const withoutAdr = (raw: Json | null): unknown => {
  if (!isRecord(raw)) return raw;
  const { adr: _adr, ...loop } = raw;
  return loop;
};

type Last = Pick<Loop, "owes" | "stand"> & Pick<Pull, "title" | "draft">;

const NOTHING_SEEN: Last = {
  owes: null,
  stand: null,
  title: null,
  draft: null,
};

const lastCodec = struct<Last>({
  owes: nullable(struct<Owes>({ head: text, named: flag, what: list(text) })),
  stand: nullable(struct<At>({ head: text, who: text, line: text })),
  title: nullable(text),
  draft: nullable(flag),
});

const lastKeyOf = (key: string): string => `last/${key}`;

const loopIn = (raw: Json | null, last: Last): Loop | null => {
  const read = decodeWith(loopCodec, withoutAdr(raw));
  if (read.kind === "refused") return null;
  const { owes, stand, title, draft } = last;
  const { pull, held, ...loop } = read.value;
  return {
    ...loop,
    owes,
    stand,
    heldTold: held?.told === true ? held.head : null,
    pull: pull === null ? null : { ...pull, title, draft },
  };
};

const lastAt = async (tend: Tend, key: string): Promise<Last> => {
  const read = decodeWith(lastCodec, await tend.store.get(lastKeyOf(key)));
  return read.kind === "decoded" ? read.value : NOTHING_SEEN;
};

const loopAt = async (tend: Tend, key: string): Promise<Loop | null> =>
  loopIn(await tend.store.get(key), await lastAt(tend, key));

type LoopRecord = { readonly key: string; readonly loop: Loop };

const RECORD_VERSION = "records/version";
const RECORDS = "records/all";
const gardenIndex = (garden: string): string => `records/garden/${garden}`;
const plannedIndex = (garden: string): string => `records/planned/${garden}`;
const tendyIndex = (tendy: string): string => `records/tendy/${tendy}`;
const pullIndex = ({
  owner,
  repo,
  number,
}: Pick<Pull, "owner" | "repo" | "number">): string =>
  `records/pull/${owner.toLowerCase()}/${repo.toLowerCase()}/${number}`;
const indexedKeys = (raw: Json | null): readonly string[] => {
  const read = decodeWith(list(text), raw);
  return read.kind === "decoded" ? read.value : [];
};
const memberships = (loop: Loop | null): readonly string[] =>
  loop === null
    ? []
    : [
        RECORDS,
        gardenIndex(loop.garden),
        plannedIndex(loop.plannedIn ?? loop.garden),
        tendyIndex(loop.tendy),
      ];

const indexedWrites = (
  stored: Stored,
  writes: ReadonlyMap<string, Json | null>,
): ReadonlyMap<string, Json | null> => {
  const result = new Map(writes);
  const get = (key: string) =>
    result.has(key) ? result.get(key)! : stored.get(key);
  for (const [key, raw] of writes) {
    const before = loopIn(stored.get(key), NOTHING_SEEN);
    const after = loopIn(raw, NOTHING_SEEN);
    const was = memberships(before);
    const now = memberships(after);
    for (const index of was.filter((one) => !now.includes(one)))
      result.set(
        index,
        indexedKeys(get(index)).filter((one) => one !== key),
      );
    for (const index of now.filter((one) => !was.includes(one)))
      result.set(index, [...new Set([...indexedKeys(get(index)), key])]);
    const oldPull =
      before?.pull === null || before === null ? null : pullIndex(before.pull);
    const newPull =
      after?.pull === null || after === null ? null : pullIndex(after.pull);
    if (oldPull !== null && oldPull !== newPull && get(oldPull) === key)
      result.set(oldPull, null);
    if (newPull !== null) result.set(newPull, key);
  }
  return result;
};

const joinLegacy = async (tend: Tend): Promise<boolean> => {
  if ((await tend.store.get(RECORD_VERSION)) === 1) return true;
  const saved = await tend.store.transact((stored) => {
    if (stored.get(RECORD_VERSION) === 1) return new Map();
    const writes = new Map<string, Json | null>();
    const groups = new Map<string, LoopRecord[]>();
    for (const key of stored.keys()) {
      if (key.startsWith("records/")) {
        writes.set(key, null);
        continue;
      }
      const raw = stored.get(key);
      if (!isRecord(raw) || typeof raw.tendy !== "string") continue;
      const loop = loopIn(raw, NOTHING_SEEN);
      if (loop === null) continue;
      const identity = loop.pull === null ? key : pullIndex(loop.pull);
      const records = groups.get(identity) ?? [];
      records.push({ key, loop });
      groups.set(identity, records);
    }
    const indexes = new Map<string, string[]>();
    const archived = new Set<string>(tend.archived().map((one) => one.id));
    for (const records of groups.values()) {
      const current = records.filter(({ loop }) => loop.garden !== "");
      const candidates = current.length
        ? current
        : records.filter(({ key }) => !archived.has(gardenOfKey(key)));
      const chosen = (candidates.length ? candidates : records).reduce(
        (one, other) => (other.loop.movedAt > one.loop.movedAt ? other : one),
      );
      const { key, loop } = chosen;
      const garden = loop.garden || key.split("/")[0]!;
      const reviewed =
        current.length === 0 && records.length > 1
          ? records
              .filter(
                ({ loop: one }) =>
                  one.handedIn?.head === loop.handedIn?.head &&
                  one.verdict !== null,
              )
              .reduce<Loop | undefined>(
                (one, other) =>
                  one === undefined || other.loop.movedAt > one.movedAt
                    ? other.loop
                    : one,
                undefined,
              )
          : undefined;
      const ticket = records.find(
        ({ loop }) => loop.assigned.kind === "ticket",
      );
      const joined: Loop = {
        ...loop,
        garden,
        ...(current.length === 0
          ? {
              round: reviewed?.round ?? loop.round,
              reviewer: reviewed?.reviewer ?? loop.reviewer,
              reviewKey: reviewed?.reviewKey ?? loop.reviewKey,
              verdict:
                (reviewed ?? loop).verdict === "changes" ? "changes" : null,
              asking: null,
              warned: null,
            }
          : {}),
        assigned: ticket?.loop.assigned ?? loop.assigned,
        plannedIn:
          ticket === undefined
            ? loop.plannedIn
            : (ticket.loop.plannedIn ?? ticket.key.split("/")[0]!),
        builders: [
          ...new Set(
            records.flatMap(({ loop }) =>
              loop.assigned.kind === "ticket"
                ? [...loop.builders, loop.tendy]
                : loop.builders,
            ),
          ),
        ],
      };
      writes.set(key, keptOf(joined));
      for (const index of memberships(joined)) {
        const keys = indexes.get(index) ?? [];
        keys.push(key);
        indexes.set(index, keys);
      }
      if (joined.pull !== null) writes.set(pullIndex(joined.pull), key);
      for (const old of records) {
        if (
          old.loop.asking !== null &&
          (old.key !== key || joined.asking === null)
        )
          writes.set(
            `${closePrefix(old.loop.garden || old.key.split("/")[0]!)}${old.key}`,
            old.loop.asking,
          );
        if (old.key !== key) {
          writes.set(old.key, null);
          writes.set(lastKeyOf(old.key), null);
          writes.set(delayKey(old.key), null);
        }
      }
    }
    for (const [index, keys] of indexes) writes.set(index, keys);
    writes.set(RECORD_VERSION, 1);
    return writes;
  });
  return saved.kind === "written";
};

const recordKeys = async (
  tend: Tend,
  index: string,
): Promise<readonly string[]> =>
  (await joinLegacy(tend)) ? indexedKeys(await tend.store.get(index)) : [];

const recordsAt = async (
  tend: Tend,
  index: string,
): Promise<readonly LoopRecord[]> =>
  (
    await Promise.all(
      (await recordKeys(tend, index)).map(async (key) => {
        const loop = await loopAt(tend, key);
        return loop === null ? [] : [{ key, loop }];
      }),
    )
  ).flat();

const allLoops = (tend: Tend): Promise<readonly LoopRecord[]> =>
  recordsAt(tend, RECORDS);

const pullRecord = async (
  tend: Tend,
  pull: Pick<Pull, "owner" | "repo" | "number">,
): Promise<LoopRecord | null> => {
  if (!(await joinLegacy(tend)))
    throw new Error(
      "Build and land could not save the upgraded pull request records. Try again.",
    );
  const key = await tend.store.get(pullIndex(pull));
  if (typeof key !== "string") return null;
  const loop = await loopAt(tend, key);
  return loop === null ? null : { key, loop };
};

const writeRecords = async (
  tend: Tend,
  change: (stored: Stored) => ReadonlyMap<string, Json | null>,
) =>
  (await joinLegacy(tend))
    ? changeRecords(tend, (stored) => indexedWrites(stored, change(stored)))
    : { kind: "closed" as const };

const keptOf = ({
  owes: _owes,
  stand: _stand,
  heldTold,
  pull,
  ...loop
}: Loop): Json => {
  const held =
    heldTold === null ? null : { head: heldTold, why: [], told: true };
  if (pull === null) return { ...loop, held, pull } as unknown as Json;
  const { title: _title, draft: _draft, ...rest } = pull;
  return { ...loop, held, pull: rest } as unknown as Json;
};

const lastOf = ({ owes, stand, pull }: Loop): Last => ({
  owes,
  stand,
  title: pull?.title ?? null,
  draft: pull?.draft ?? null,
});

const written = async (
  tend: Tend,
  key: string,
  loop: Loop,
): Promise<Answer> => {
  let moved = false;
  const kept = await writeRecords(tend, (now) => {
    const current = loopIn(now.get(key), NOTHING_SEEN);
    if (
      (current === null && loop.garden !== "") ||
      (current !== null && current.garden !== loop.garden)
    ) {
      moved = true;
      return new Map();
    }
    const garden = loop.garden || String(actsFor(tend.caller));
    return new Map<string, Json | null>([
      [key, keptOf({ ...loop, garden, movedAt: tend.world.clock.now() })],
      [lastKeyOf(key), lastOf(loop) as unknown as Json],
    ]);
  });
  return kept.kind !== "written" ? KEPT_NOTHING : moved ? MOVED : LOOKED;
};

const joinPull = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
): Promise<{ key: string; loop: Loop } | null> => {
  if (!(await joinLegacy(tend))) return null;
  const indexed = await tend.store.get(pullIndex(pull));
  if (indexed === null || indexed === key) return { key, loop };
  let result = { key, loop };
  const saved = await writeRecords(tend, (stored) => {
    const indexed = stored.get(pullIndex(pull));
    const otherKey =
      typeof indexed === "string" && indexed !== key ? indexed : undefined;
    if (otherKey === undefined) return new Map();
    const read = decodeWith(lastCodec, stored.get(lastKeyOf(otherKey)));
    const other = loopIn(
      stored.get(otherKey),
      read.kind === "decoded" ? read.value : NOTHING_SEEN,
    );
    if (other === null) return new Map();
    const ticket = loop.assigned.kind === "ticket" ? loop : other;
    const keepsTicket =
      loop.tendy === other.tendy &&
      loop.assigned.kind === "ticket" &&
      other.assigned.kind === "taken";
    const target = keepsTicket ? key : otherKey;
    const removed = keepsTicket ? otherKey : key;
    const state = keepsTicket && other.handedIn === null ? loop : other;
    const joined: Loop = {
      ...state,
      pull: state.pull ?? pull,
      assigned: ticket.assigned,
      plannedIn: ticket.plannedIn,
      builders: [...new Set([...loop.builders, ...other.builders])],
    };
    result = { key: target, loop: joined };
    return new Map<string, Json | null>([
      [target, keptOf(joined)],
      [lastKeyOf(target), lastOf(joined) as unknown as Json],
      [removed, null],
      [lastKeyOf(removed), null],
      [delayKey(removed), null],
    ]);
  });
  return saved.kind === "written" ? result : null;
};

const nameOf = (tend: Tend, tendy: string): string =>
  getTendy(tend.roster(), tendy as TendyId)?.name ?? tendy;

const refOf = (
  pull: Pull,
): {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
} => ({ owner: pull.owner, repo: pull.repo, number: pull.number });

type Where = {
  readonly kind: "where";
  readonly owner: string;
  readonly repo: string;
  readonly works: string;
};

const whereOf = async (tend: Tend): Promise<Where | Answer> => {
  const mine = await gardenRepository(tend);
  if (mine.kind !== "mine") return mine;
  const [owner, repo] = mine.name.split("/") as [string, string];
  return { kind: "where", owner, repo, works: mine.chosen };
};

const resultNow = async (
  tend: Tend,
  loop: Loop,
): Promise<
  { readonly kind: "result"; readonly result: Result | null } | Answer
> => {
  if (loop.assigned.kind === "taken") return { kind: "result", result: null };
  const read = valueOf(
    await tend.call("build.handedIn", { of: loop.tendy }),
    "result",
    handedInCodec,
  );
  return read.kind === "value" ? { kind: "result", result: read.value } : read;
};

const handOf = async (
  tend: Tend,
  loop: Loop,
  builds: boolean,
): Promise<
  | { readonly kind: "hand"; readonly hand: Hand | null }
  | { readonly kind: "stopped" }
  | Answer
> => {
  if (!builds) return { kind: "hand", hand: null };
  const read = await resultNow(tend, loop);
  if (read.kind !== "result") return read;
  const result = read.result;
  if (result?.kind === "stopped") return { kind: "stopped" };
  const same =
    result !== null &&
    result.head === loop.handedIn?.head &&
    result.round === loop.round;
  return {
    kind: "hand",
    hand:
      result === null || same
        ? null
        : { branch: result.branch, head: result.head, round: result.round },
  };
};

const isDelayed = (answer: Answer): boolean =>
  answer.kind === "done" && answer.done.delayed === true;

const numberIn = (
  { owner, repo }: Where,
  url: string | null,
): Pick<Pull, "number" | "url"> | null => {
  const at = `https://github.com/${owner}/${repo}/pull/`;
  const number = url?.startsWith(at) ? url.slice(at.length) : "";
  return url !== null && /^[1-9]\d*$/.test(number)
    ? { number: Number(number), url }
    : null;
};

const pullOf = async (
  tend: Tend,
  loop: Loop,
  hand: Hand | null,
): Promise<{ readonly kind: "pull"; readonly pull: Pull | null } | Answer> => {
  if (loop.pull !== null || hand === null)
    return { kind: "pull", pull: loop.pull };
  const where = await whereOf(tend);
  if (where.kind !== "where") return where;
  const opened = numberIn(where, await ownPullOf(tend, loop));
  if (opened !== null)
    return {
      kind: "pull",
      pull: {
        owner: where.owner,
        repo: where.repo,
        ...opened,
        state: "open",
        title: null,
        draft: null,
      },
    };
  const search = await tend.call("pr.find", {
    owner: where.owner,
    repo: where.repo,
    author: null,
    head: hand.branch,
    base: null,
    label: null,
  });
  if (isDelayed(search)) return search;
  const found = valueOf(search, "prs", rowsCodec);
  if (found.kind !== "value") return found;
  const row = found.value.find((one) => one.headRef === hand.branch);
  return {
    kind: "pull",
    pull:
      row === undefined
        ? null
        : {
            owner: where.owner,
            repo: where.repo,
            number: row.number,
            url: row.url,
            state: "open",
            title: null,
            draft: null,
          },
  };
};

const againstOf = (assigned: Assigned, pull: Pull): string => {
  const link = `${pull.url}: ${READ_PULL}`;
  if (assigned.kind === "taken") return link;
  const work = [
    "the assignment quoted below. Judge the change against it.",
    quoted(assigned.brief),
  ];
  if (assigned.findings.length === 0) return [link, "", ...work].join("\n");
  return [
    link,
    "",
    ...work,
    "",
    "The findings this change answers:",
    ...findingLines(assigned.findings).map(quoted),
  ].join("\n");
};

const stillHandedIn = async (
  tend: Tend,
  loop: Loop,
  head: string,
  round: number,
): Promise<Answer | null> => {
  const now = await resultNow(tend, loop);
  if (now.kind !== "result") return now;
  const result = now.result;
  return result?.kind === "handedIn" &&
    result.head === head &&
    result.round === round
    ? null
    : LOOKED;
};

const fullView = async (tend: Tend, pull: Pull) =>
  valueOf(
    await tend.call("pr.view", { ...refOf(pull), reading: "whole" }),
    "facts",
    viewFacts,
  );

const reviewContext = (facts: PrFacts, rulings: Rulings): string => {
  const requests = new Set(
    standingChangeRequests(facts).flatMap(({ by }) =>
      by !== null && byPerson(facts, by)
        ? [mention(by) + (isProtected(rulings, by) ? " (protected)" : "")]
        : [],
    ),
  );
  const threads = new Set(
    facts.threads.flatMap(({ resolved, openedBy }) =>
      !resolved && byPerson(facts, openedBy) ? [mention(openedBy)] : [],
    ),
  );
  if (requests.size === 0 && facts.decision !== "CHANGES_REQUESTED") return "";
  return [
    requests.size > 0
      ? `Changes requested by ${[...requests].join(", ")}.`
      : "GitHub reported a change request.",
    threads.size > 0
      ? `Check unresolved threads from ${[...threads].join(", ")}.`
      : "",
    "Read the discussion with pr.view. Address outstanding requests in your summary or defer to their reviewers. Your verdict covers your own findings only.",
  ]
    .filter(Boolean)
    .join(" ");
};

type Agreed = {
  readonly supersededRound: number | null;
  readonly owes: readonly string[];
  readonly words: string;
  readonly canReview: boolean;
  readonly terms: string;
  readonly accepted: boolean;
};

const agreedCodec = shape<Agreed>({
  supersededRound: nullable(whole),
  owes: list(text),
  words: text,
  canReview: flag,
  terms: text,
  accepted: flag,
});

const changeRef = (pull: Pull, hand: Handed) => ({
  owner: pull.owner,
  repo: pull.repo,
  number: pull.number,
  branch: hand.branch,
  head: hand.head,
});

const agreedAt = async (
  tend: Tend,
  pull: Pull,
  hand: Handed,
): Promise<{ readonly kind: "agreed"; readonly agreed: Agreed } | Answer> => {
  const answer = await tend.call("pr.agreed", {
    ...changeRef(pull, hand),
  });
  if (answer.kind !== "done") return answer;
  const read = decodeWith(agreedCodec, answer.done);
  return read.kind === "decoded"
    ? { kind: "agreed", agreed: read.value }
    : refused("invalid", `pr.agreed does not read: ${read.why}`);
};

const tellsReview = (
  tend: Tend,
  pull: Pull,
  hand: Handed,
  round: number,
  by: string | null,
  kind: "asked" | "accepted" | "changes",
  assignedTerms: string | null,
): Promise<Answer> =>
  tend.call("pr.ourReview", {
    ...changeRef(pull, hand),
    round: Math.max(round, 1),
    assignedTerms,
    by,
    kind,
  });

const proofOwed = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  hand: Hand,
  what: readonly string[],
): Promise<Answer> => {
  const owes: Owes = { head: hand.head, named: true, what };
  if (JSON.stringify(loop.owes) === JSON.stringify(owes)) return LOOKED;
  const told = await tend.assign(
    loop.tendy as TendyId,
    proofLetter(pull, hand.head, what),
    {
      key: proofKey(pull.url),
      generation: JSON.stringify(owes),
      quiet: false,
    },
  );
  return told.kind === "refused"
    ? told
    : written(tend, key, { ...loop, pull, owes, stand: null });
};

const reviewerFor = async (
  tend: Tend,
  loop: Loop,
  key: string,
  pull: Pull,
  facts: Pick<Facts, "baseRef" | "baseHead">,
  hand: Hand,
  discussion: string,
  agreement: Agreed,
): Promise<Answer> => {
  const focus = hand.round > STEP_BACK_AFTER ? STEP_BACK : "";
  const where = await whereOf(tend);
  if (where.kind !== "where") return where;
  const reads = readingAtHead(pull, {
    head: hand.head,
    baseRef: facts.baseRef,
    baseHead: facts.baseHead,
  });
  if (typeof reads === "string")
    return refused("invalid", `${pull.url} cannot be reviewed: ${reads}`);
  return tend.call("review.assign", {
    key,
    role: REVIEWER_ROLE,
    change: changeAt(
      where.works,
      { head: reads.commit, baseHead: facts.baseHead },
      reads,
    ),
    round: Math.max(hand.round, 1),
    revision: agreement.terms,
    against: [
      againstOf(loop.assigned, pull),
      agreement.words === ""
        ? ""
        : `${PROOF_JUDGED}\n${quoted(agreement.words)}`,
      discussion,
      focus,
    ]
      .filter(Boolean)
      .join("\n\n"),
    then: KEEP,
  });
};

const raised = async (tend: Tend, trouble: Trouble): Promise<Answer> => {
  const open = tend.openAsks();
  return open.kind === "asks" &&
    open.asks.some((one) => one.key === trouble.key)
    ? LOOKED
    : tend.trouble(trouble);
};

const raisedOnce = async (
  tend: Tend,
  head: TendyId,
  key: string,
  after: Loop,
  trouble: Trouble,
  letter: string,
): Promise<Answer> => {
  const up = await raised(tend, trouble);
  if (up.kind === "refused") return up;
  const kept = await written(tend, key, { ...after, asking: trouble.key });
  if (kept.kind !== "done") return kept;
  return tend.mail(head, letter);
};

const needTerms = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  head: string,
): Promise<Answer> => {
  const closed = await landingAskClosed(tend, loop, pull, NEEDS_TERMS.line);
  if (closed.kind !== "loop") return closed;
  const stand: At = { head, who: NEEDS_TERMS.who, line: NEEDS_TERMS.line };
  const turned = JSON.stringify(loop.stand) !== JSON.stringify(stand);
  if (turned || loop.owes !== null)
    await tend.settled(loop.tendy as TendyId, proofKey(pull.url));
  const stood = await keptAs(tend, key, loop, {
    ...closed.loop,
    pull,
    reviewer: loop.verdict === null ? null : loop.reviewer,
    owes: null,
    ciWait: null,
    stand,
  });
  if (turned && stood.kind === "done")
    await tend.call("pr.askYes", refOf(pull));
  return stood;
};

const headFrom = async (
  tend: Tend,
  pull: Pull,
  reading: "head" | "headNow",
) => {
  const read = await tend.call("pr.view", { ...refOf(pull), reading });
  if (isDelayed(read)) return read;
  const facts = valueOf(read, "facts", factsCodec);
  const live = reading === "headNow" || !byClock(tend);
  return facts.kind === "value"
    ? { ...facts, value: { ...facts.value, live } }
    : facts;
};

const currentHead = (tend: Tend, pull: Pull) => headFrom(tend, pull, "head");

const reviewing = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  facts: Facts,
  hand: Hand,
  builds: boolean,
): Promise<Answer> => {
  if (facts.fork)
    return stuckOn(tend, key, { ...loop, pull }, hand.head, FORK_REFUSED);
  const agreement = await agreedAt(tend, pull, hand);
  if (agreement.kind !== "agreed") return agreement;
  const { agreed } = agreement;
  if (!agreed.canReview) return needTerms(tend, key, loop, pull, hand.head);
  if (agreed.owes.length > 0)
    return proofOwed(tend, key, loop, pull, hand, agreed.owes);
  if (!builds && !facts.live) {
    const now = await headFrom(tend, pull, "headNow");
    if (now.kind !== "value") return now;
    if (now.value.state !== "open" || now.value.head !== hand.head)
      return LOOKED;
  }
  let current: Omit<Facts, "live"> = facts;
  let discussion = "";
  if (facts.decision === "CHANGES_REQUESTED") {
    const read = await fullView(tend, pull);
    if (read.kind !== "value") return read;
    if (read.value.state !== "open" || read.value.head !== hand.head)
      return LOOKED;
    const rules = rulingsOf(tend);
    if (rules.kind === "refused")
      return { kind: "refused", refusal: rules.refusal };
    current = read.value;
    discussion = reviewContext(read.value, rules.rulings);
  }
  const moved = builds
    ? await stillHandedIn(tend, loop, hand.head, hand.round)
    : null;
  if (moved !== null) return moved;
  const reviewKey = loop.reviewKey ?? pull.url;
  let round = hand.round;
  if (loop.assigned.kind === "taken" && loop.reviewKey === null) {
    const prior = await reviewsOf(tend, reviewKey);
    if (prior.kind !== "value") return prior;
    const rounds = prior.value?.rounds ?? [];
    const word = lastWord(rounds, hand.head, agreed.terms);
    round =
      word === null || word.review?.verdict === "changes"
        ? nextRound(rounds, hand.head, round - 1)
        : word.round;
  }
  await tend.settled(loop.tendy as TendyId, proofKey(pull.url));
  const pending: Loop = {
    ...loop,
    pull,
    reviewKey,
    round,
    reviewer: null,
    verdict: null,
    owes: null,
  };
  if (loop.reviewKey === null || loop.reviewer !== null) {
    const saved = await written(tend, key, pending);
    if (saved.kind !== "done") return saved;
  }
  const assignment = await reviewerFor(
    tend,
    loop,
    reviewKey,
    pull,
    current,
    { ...hand, round },
    discussion,
    agreed,
  );
  if (assignment.kind === "refused" && !mayPass(assignment))
    return stuckOn(tend, key, pending, hand.head, assignment);
  const reviewer = valueOf(assignment, "reviewer", text);
  if (reviewer.kind !== "value") return reviewer;
  const assigned = await assignedRound(tend, reviewKey, hand.head, round);
  if (assigned.kind !== "round") return assigned;
  const asked = await tellsReview(
    tend,
    pull,
    hand,
    round,
    reviewer.value,
    "asked",
    assigned.round.revision,
  );
  if (asked.kind !== "done") return asked;
  watchedOf(tend).rounds.set(key, roundOf(pending));
  return written(tend, key, {
    ...pending,
    reviewer: reviewer.value,
    stand: null,
    warned: null,
    stuck: null,
  });
};

const lasting = (
  answer: Extract<Answer, { readonly kind: "refused" }>,
): boolean =>
  answer.refusal.kind.kind === "denied" || answer.refusal.kind.kind === "gone";

const neverReviewed = (loop: Loop): boolean =>
  loop.assigned.kind === "taken" &&
  loop.reviewKey === null &&
  loop.stuck === null;

const stuckOn = async (
  tend: Tend,
  key: string,
  was: Loop,
  head: string,
  refusal: Extract<Answer, { readonly kind: "refused" }>,
): Promise<Answer> => {
  const why = refusal.refusal.why;
  if (neverReviewed(was) && lasting(refusal)) return refusal;
  const loop: Loop = { ...was, reviewer: null };
  if (
    was.reviewer === null &&
    was.stuck?.head === head &&
    was.stuck.why === why
  )
    return LOOKED;
  const kept = await written(tend, key, { ...loop, stuck: { head, why } });
  if (kept.kind !== "done") return kept;
  if (was.stuck?.head === head && was.stuck.why === why) return refusal;
  const told = await tend.mail(
    actsFor(tend.caller),
    noReviewerLetter(
      nameOf(tend, loop.tendy),
      loop.pull?.url ?? loop.tendy,
      head,
      why,
    ),
  );
  if (told.kind !== "refused") return refusal;
  await written(tend, key, loop);
  return told;
};

const asksOfGone = (key: string, loop: Loop): boolean =>
  loop.asking === reviewerGoneKey(recordOf(key));

const replacedReview = async (
  tend: Tend,
  head: TendyId,
  key: string,
  loop: Loop,
  pull: Pull,
  builds: boolean,
): Promise<{ readonly kind: "loop"; readonly loop: Loop } | Answer> => {
  const handed = loop.handedIn;
  if (handed === null || loop.verdict !== null) return { kind: "loop", loop };
  const read = valueOf(
    await tend.call("review.reviewed", { key: loop.reviewKey ?? pull.url }),
    "reviewed",
    reviewedCodec,
  );
  if (read.kind !== "value") return read;
  const review = roundAt(
    read.value?.rounds ?? [],
    handed.head,
    loop.round,
  )?.review;
  if (review?.verdict !== "changes") return { kind: "loop", loop };
  const after = afterVerdict(loop, review, builds);
  const sent = await claimedThen(tend, key, loop, after, () =>
    loop.round > STEP_BACK_AFTER
      ? tend.mail(
          head,
          reviewDirection(
            nameOf(tend, loop.tendy),
            pull.url,
            handed.head,
            findingLines(review.findings),
          ),
        )
      : acted(tend, loop, pull, handed, review, builds),
  );
  if (sent.kind === "moved") return LOOKED;
  if (sent.kind !== "done") return sent;
  if (loop.round > STEP_BACK_AFTER) await verdictCame(tend, key);
  return { kind: "loop", loop: after };
};

const handedTo = async (
  tend: Tend,
  head: TendyId,
  key: string,
  before: Loop,
  pull: Pull,
  facts: Facts,
  hand: Hand,
  builds: boolean,
): Promise<Answer> => {
  const missed = await replacedReview(tend, head, key, before, pull, builds);
  if (missed.kind !== "loop") return missed;
  const was = missed.loop;
  const closed = asksOfGone(key, was)
    ? await askClosed(tend, reviewerGoneKey(recordOf(key)), HANDED_IN_AGAIN_WHY)
    : LOOKED;
  if (closed.kind !== "done") return closed;
  const loop: Loop = asksOfGone(key, was) ? { ...was, asking: null } : was;
  if (!builds) {
    const agreement = await agreedAt(tend, pull, hand);
    if (agreement.kind !== "agreed") return agreement;
    const prior = await reviewsOf(tend, loop.reviewKey ?? pull.url);
    if (prior.kind !== "value") return prior;
    const rounds = prior.value?.rounds ?? [];
    const word = lastWord(rounds, hand.head, agreement.agreed.terms);
    hand = {
      ...hand,
      round:
        word !== null && before.handedIn?.head !== hand.head
          ? word.round
          : nextRound(rounds, hand.head, hand.round - 1),
    };
  }
  const handed: Loop = {
    ...loop,
    pull,
    handedIn: { branch: hand.branch, head: hand.head },
    round: hand.round,
    verdict: null,
    stand: null,
  };
  return reviewing(tend, key, handed, pull, facts, hand, builds);
};

const asksAboutLanding = (asking: string | null, pull: Pull): boolean =>
  asking !== null && asking.startsWith(`lands-by-you-${pull.number}-`);

const asksAsBefore = (asking: string | null): boolean =>
  asking !== null &&
  (asking.startsWith("adr-merge-") || asking.startsWith("builder-ended-"));

const landingAskClosed = async (
  tend: Tend,
  loop: Loop,
  pull: Pull,
  why: string,
): Promise<{ readonly kind: "loop"; readonly loop: Loop } | Answer> => {
  if (!asksAboutLanding(loop.asking, pull)) return { kind: "loop", loop };
  const closed = await askClosed(tend, loop.asking!, why);
  return closed.kind === "refused"
    ? closed
    : {
        kind: "loop",
        loop: { ...loop, asking: null, askedAt: null },
      };
};

const endedAs = async (
  tend: Tend,
  head: TendyId,
  key: string,
  was: Loop,
  pull: Pull,
  state: Shown,
): Promise<Answer> => {
  const asks = await landingAskClosed(tend, was, pull, pullEndedWhy(state));
  if (asks.kind !== "loop") return asks;
  const after = { ...asks.loop, pull: { ...pull, state } };
  return state === "merged"
    ? sendAfterChange(
        tend,
        (was.plannedIn !== null && alive(tend, was.plannedIn)
          ? was.plannedIn
          : head) as TendyId,
        key,
        was,
        after,
        landedLetter(pull.url),
      )
    : written(tend, key, after);
};

const acted = async (
  tend: Tend,
  loop: Loop,
  pull: Pull,
  handed: Handed,
  review: Review,
  builds: boolean,
): Promise<Answer> => {
  const builder = builds && loop.assigned.kind === "ticket";
  if (builder && review.verdict === "changes")
    return tend.call("build.assign", {
      key: loop.assigned.key,
      role: BUILDER_ROLE,
      work: {
        kind: "findings",
        findings: review.findings as unknown as Json,
        round: Math.max(loop.round, 1),
        head: handed.head,
      },
      then: { kind: "draft" },
    });
  if (builder) {
    const changed = await tend.changeRole(loop.tendy as TendyId, FIXER_ROLE);
    if (changed.kind !== "done") return changed;
  }
  return handToTender(
    tend,
    loop.tendy as TendyId,
    pull.url,
    handed.head,
    review.verdict === "approve" ? "approve" : "request-changes",
    review.summary,
    review.findings,
  );
};

const afterVerdict = (loop: Loop, review: Review, builds: boolean): Loop =>
  !builds || loop.assigned.kind === "taken" || review.verdict === "approve"
    ? { ...loop, verdict: review.verdict }
    : {
        ...loop,
        verdict: review.verdict,
        assigned: { ...loop.assigned, findings: review.findings },
      };

const verdictKeyOf = (key: string): string => `verdict/${key}`;

const verdictCame = async (tend: Tend, key: string): Promise<void> => {
  await tend.store.put(verdictKeyOf(key), tend.world.clock.now());
};

const verdictAt = async (tend: Tend, key: string): Promise<number | null> => {
  const read = decodeWith(whole, await tend.store.get(verdictKeyOf(key)));
  return read.kind === "decoded" ? read.value : null;
};

const changeLoop = async (
  tend: Tend,
  key: string,
  before: Loop,
  after: Loop,
): Promise<"changed" | "moved" | "unkept"> => {
  let changed = false;
  const last = await lastAt(tend, key);
  const kept = await tend.store.update(key, (raw) => {
    const now = loopIn(raw, last);
    if (
      now === null ||
      now.garden !== before.garden ||
      now.round !== before.round ||
      now.handedIn?.head !== before.handedIn?.head ||
      now.pull?.state !== before.pull?.state ||
      now.pull?.url !== before.pull?.url ||
      now.asking !== before.asking ||
      now.verdict !== before.verdict
    )
      return raw;
    changed = true;
    return keptOf({
      ...now,
      verdict: after.verdict,
      assigned: after.assigned,
      pull: after.pull,
      asking: after.asking,
      askedAt: after.askedAt,
      movedAt: tend.world.clock.now(),
    });
  });
  if (kept.kind !== "written") return "unkept";
  return changed ? "changed" : "moved";
};

const claimedThen = async (
  tend: Tend,
  key: string,
  loop: Loop,
  after: Loop,
  act: () => Promise<Answer>,
): Promise<{ readonly kind: "moved" } | Answer> => {
  const claim = await changeLoop(tend, key, loop, after);
  if (claim === "unkept") return KEPT_NOTHING;
  if (claim === "moved") return { kind: "moved" };
  const acts = await act();
  if (acts.kind !== "refused") return acts;
  const release = () => changeLoop(tend, key, after, loop);
  if ((await release()) === "unkept" && (await release()) === "unkept")
    return KEPT_NOTHING;
  return acts;
};

const sendAfterChange = async (
  tend: Tend,
  head: TendyId,
  key: string,
  loop: Loop,
  after: Loop,
  words: string,
): Promise<Answer> => {
  const sent = await claimedThen(tend, key, loop, after, () =>
    tend.mail(head, words),
  );
  return sent.kind === "moved" ? LOOKED : sent;
};

type Rounds = NonNullable<Reviewed>["rounds"];

const roundAt = (rounds: Rounds, head: string, round: number) =>
  rounds.find((one) => one.head === head && one.round === round);

const nextRound = (rounds: Rounds, head: string, round: number): number =>
  Math.max(
    round,
    ...rounds.flatMap((one) => (one.head === head ? [one.round] : [])),
  ) + 1;

const noRoundWords = (head: string, round: number): string =>
  `No assignment kept for round ${round} at ${head}.`;

const reviewsOf = async (tend: Tend, key: string) =>
  valueOf(
    await tend.call("review.reviewed", { key }),
    "reviewed",
    reviewedCodec,
  );

const assignedRound = async (
  tend: Tend,
  key: string,
  head: string,
  round: number,
): Promise<
  { readonly kind: "round"; readonly round: Rounds[number] } | Answer
> => {
  const read = await reviewsOf(tend, key);
  if (read.kind !== "value") return read;
  const assigned = roundAt(read.value?.rounds ?? [], head, round);
  return assigned
    ? { kind: "round", round: assigned }
    : refused("unreachable", noRoundWords(head, round));
};

const lastWord = (
  rounds: Rounds,
  head: string,
  terms: string,
): Rounds[number] | null =>
  rounds
    .filter(
      ({ review, revision, ...one }) =>
        one.head === head &&
        review !== null &&
        (revision === terms ||
          (revision === null && review.verdict === "changes")),
    )
    .at(-1) ?? null;

const wordOn = (
  tend: Tend,
  { rounds, reviewer }: NonNullable<Reviewed>,
  own: Rounds[number],
  terms: string,
): Rounds[number] | null => {
  const at = rounds.indexOf(own);
  const newest = rounds.at(-1)!;
  if (own.review !== null)
    return lastWord(rounds.slice(at), own.head, terms) ?? own;
  if (own === newest) return own;
  return (
    lastWord(rounds, own.head, terms) ??
    (newest.review === null &&
    newest.head === own.head &&
    newest.revision === terms &&
    alive(tend, reviewer)
      ? newest
      : null)
  );
};

type Word = {
  readonly kind: "word";
  readonly rounds: Rounds;
  readonly reviewer: string | null;
  readonly word: Rounds[number] | null;
};

const wordOf = async (
  tend: Tend,
  loop: Loop,
  pull: Pull,
  { head }: Handed,
  terms: string,
): Promise<Word | Answer> => {
  const read = await reviewsOf(tend, loop.reviewKey ?? pull.url);
  if (read.kind !== "value") return read;
  const rounds = read.value?.rounds ?? [];
  const own = roundAt(rounds, head, loop.round);
  return read.value === null || own === undefined
    ? refused("unreachable", noRoundWords(head, loop.round))
    : {
        kind: "word",
        rounds,
        reviewer: read.value.reviewer,
        word: wordOn(tend, read.value, own, terms),
      };
};

const judged = async (
  tend: Tend,
  head: TendyId,
  key: string,
  loop: Loop,
  pull: Pull,
  facts: Facts,
  handed: Handed,
  builds: boolean,
): Promise<Answer> => {
  const agreement = await agreedAt(tend, pull, handed);
  if (agreement.kind !== "agreed") return agreement;
  if (!agreement.agreed.canReview)
    return needTerms(tend, key, loop, pull, handed.head);
  const said = await wordOf(tend, loop, pull, handed, agreement.agreed.terms);
  if (said.kind !== "word") return said;
  const { rounds, reviewer, word } = said;
  if (word === null) {
    if (builds) return LOOKED;
    const round = nextRound(rounds, handed.head, loop.round);
    return reviewing(tend, key, loop, pull, facts, { ...handed, round }, false);
  }
  const review = word.review;
  if (
    review === null &&
    (loop.reviewer === null ||
      alive(tend, reviewer) ||
      loop.warned === handed.head)
  )
    return LOOKED;
  const moved = builds
    ? await stillHandedIn(tend, loop, handed.head, loop.round)
    : null;
  if (moved !== null) return moved;
  if (review === null) {
    const name = nameOf(tend, loop.tendy);
    return raisedOnce(
      tend,
      head,
      key,
      { ...loop, warned: handed.head },
      reviewerGoneTrouble(
        name,
        recordOf(key),
        loop.tendy,
        handed.head,
        loop.round,
        tend.world.clock.now(),
      ),
      reviewerGoneLetter(name),
    );
  }
  const kept = await tellsReview(
    tend,
    pull,
    handed,
    loop.round,
    loop.reviewer,
    review.verdict === "approve" ? "accepted" : "changes",
    word.revision,
  );
  if (kept.kind !== "done") return kept;
  const after = afterVerdict(loop, review, builds);
  if (loop.round > STEP_BACK_AFTER && review.verdict === "changes") {
    const blockers = findingLines(review.findings);
    const sent = await sendAfterChange(
      tend,
      head,
      key,
      loop,
      after,
      reviewDirection(
        nameOf(tend, loop.tendy),
        pull.url,
        handed.head,
        blockers,
      ),
    );
    if (sent.kind === "done") await verdictCame(tend, key);
    return sent;
  }
  const answer = await acted(tend, loop, pull, handed, review, builds);
  return answer.kind === "refused" ? answer : written(tend, key, after);
};

const askRetry = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  { head, title }: Facts,
  why: string,
): Promise<Answer> => {
  const closed = await landingAskClosed(
    tend,
    loop,
    pull,
    ASKED_AT_THE_NEW_HEAD,
  );
  if (closed.kind !== "loop") return closed;
  const revision = `lands-by-you-${pull.number}-${head}:retry:${tend.world.ids.mint()}`;
  const saved = await written(tend, key, {
    ...closed.loop,
    pull,
    toldAt: head,
    toldWhy: why,
    askedAt: head,
    asking: revision,
  });
  if (saved.kind !== "done") return saved;
  const up = await raised(
    tend,
    retryTrouble(
      { ...pull, title },
      head,
      why,
      tend.world.clock.now(),
      revision,
    ),
  );
  return up.kind === "refused" ? up : saved;
};

const toWhoWorks = (tend: Tend, loop: Loop, words: string): Promise<Answer> =>
  tend.mail(
    alive(tend, loop.tendy) ? (loop.tendy as TendyId) : actsFor(tend.caller),
    words,
  );

const refusedMerge = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  facts: Facts,
  why: string,
): Promise<Answer> => {
  const told = await toWhoWorks(
    tend,
    loop,
    notMergedLetter(pull.url, facts.head, why),
  );
  if (told.kind === "refused") return told;
  return askRetry(tend, key, loop, pull, facts, why);
};

const merging = async (
  tend: Tend,
  head: TendyId,
  key: string,
  loop: Loop,
  pull: Pull,
  facts: Facts,
): Promise<Answer> => {
  const merged = await tend.call("pr.merge", {
    ...refOf(pull),
    how: null,
    head: facts.head,
  } as Json);
  const said = githubSaidNo(merged);
  if (said !== null) return refusedMerge(tend, key, loop, pull, facts, said);
  if (merged.kind === "refused") return mayPass(merged) ? merged : LOOKED;
  if (merged.kind !== "done") return merged;
  if (Object.hasOwn(merged.done, "queued"))
    return written(tend, key, { ...loop, pull: { ...pull, state: "queued" } });
  return endedAs(tend, head, key, loop, pull, "merged");
};

const leavesDraft = (
  gates: readonly Gate[],
  blocked: readonly Blocking[],
  holds: readonly OwnHold[],
): boolean =>
  !blocked.some((one) => one.keepsDraft) &&
  holds.every((one) => one.holds !== "draft") &&
  gates.every((one) => one.passes || one.gate !== "unstacked");

const GITHUB_HOLDS = new Set(["readWhole", "approved", "changesAnswered"]);

const ciWaitOf = (facts: Facts): CiWait | null =>
  isCiIn(facts) ? null : { head: facts.head, failing: facts.ci === "red" };

const githubHolds = (gates: readonly Gate[]): readonly string[] =>
  gates
    .filter((one) => !one.passes && GITHUB_HOLDS.has(one.gate))
    .map((one) => one.why);

const idle = (entry: RosterEntry | null): boolean =>
  entry !== null && entry.owing === "nothing" && entry.state.kind === "idle";

const GITHUB_ASKS = new Set(["readWhole", "changesAnswered"]);

const githubAsks = (gates: readonly Gate[]): boolean =>
  gates.some((one) => !one.passes && GITHUB_ASKS.has(one.gate));

const heldSaid = async (
  tend: Tend,
  head: TendyId,
  key: string,
  loop: Loop,
  pull: Pull,
  at: string,
  gates: readonly Gate[],
): Promise<{ readonly kind: "loop"; readonly loop: Loop } | Answer> => {
  const holds = githubHolds(gates);
  if (holds.length === 0) return { kind: "loop", loop };
  const asks = await landingAskClosed(tend, loop, pull, GITHUB_HOLDS_WHY);
  if (asks.kind !== "loop") return asks;
  const mailed =
    loop.heldTold !== at &&
    githubAsks(gates) &&
    idle(getTendy(tend.roster(), loop.tendy as TendyId))
      ? await tend.mail(
          head,
          githubHeldLetter(nameOf(tend, loop.tendy), pull.url, at, holds),
        )
      : null;
  const next: Loop =
    mailed === null || mailed.kind === "refused"
      ? asks.loop
      : { ...asks.loop, heldTold: at };
  const kept = await keptAs(tend, key, loop, next);
  if (kept.kind !== "done") return kept;
  return mailed?.kind === "refused" ? mailed : { kind: "loop", loop: next };
};

const madeCodec = oneOf<DraftBy>(DRAFT_BY);

const standNow = nullable(shape<Omit<At, "head">>({ who: text, line: text }));

const keptAs = (
  tend: Tend,
  key: string,
  was: Loop,
  now: Loop,
): Promise<Answer> =>
  JSON.stringify(now) === JSON.stringify(was)
    ? Promise.resolve(LOOKED)
    : written(tend, key, now);

const ciWaited = async (
  tend: Tend,
  key: string,
  loop: Loop,
  ciWait: CiWait | null,
): Promise<Answer> =>
  JSON.stringify(ciWait) === JSON.stringify(loop.ciWait)
    ? LOOKED
    : written(tend, key, { ...loop, ciWait });

const landing = async (
  tend: Tend,
  head: TendyId,
  key: string,
  before: Loop,
  pull: Pull,
  facts: Facts,
): Promise<Answer> => {
  if (pull.state === "queued" || before.handedIn?.head !== facts.head)
    return LOOKED;
  const { rounds } = watchedOf(tend);
  const round = roundOf(before);
  if (rounds.get(key) !== round) {
    rounds.set(key, round);
    return LOOKED;
  }
  const stands = await reviewStands(tend, key, before, pull, facts);
  if (stands.kind !== "stands") return stands;
  const was = stands.loop;
  const waited = await ciWaited(tend, key, was, ciWaitOf(facts));
  if (waited.kind !== "done" || !isCiIn(facts)) return waited;
  const gated = await tend.call("pr.gates", refOf(pull));
  const at = valueOf(gated, "head", text);
  const lands = valueOf(gated, "lands", flag);
  const gates = valueOf(gated, "gates", gatesCodec);
  const blocked = valueOf(gated, "blocked", blockingCodec);
  const own = valueOf(gated, "holds", ownHoldsCodec);
  const now = valueOf(gated, "stand", standNow);
  const made = valueOf(gated, "draftBy", madeCodec);
  if (at.kind !== "value") return at;
  if (lands.kind !== "value") return lands;
  if (gates.kind !== "value") return gates;
  if (blocked.kind !== "value") return blocked;
  if (own.kind !== "value") return own;
  if (now.kind !== "value") return now;
  if (made.kind !== "value") return made;
  if (at.value !== facts.head) return LOOKED;
  const stand = now.value === null ? null : { head: facts.head, ...now.value };
  const closed = facts.draft
    ? await landingAskClosed(tend, was, pull, "This change is a draft again.")
    : { kind: "loop" as const, loop: was };
  if (closed.kind !== "loop") return closed;
  const loop: Loop = {
    ...closed.loop,
    ciWait: null,
    stand,
    heldTold: githubAsks(gates.value) ? was.heldTold : null,
  };
  const stood = await keptAs(tend, key, was, loop);
  if (stood.kind !== "done") return stood;
  const readied =
    facts.draft &&
    made.value !== "unread" &&
    leavesDraft(gates.value, blocked.value, own.value)
      ? await tend.call("pr.ready", refOf(pull))
      : null;
  if (readied?.kind === "done")
    return written(tend, key, {
      ...loop,
      pull: { ...pull, draft: false },
    });
  if (
    readied !== null &&
    (readied.kind !== "refused" || readied.refusal.kind.kind !== "denied")
  )
    return readied;
  const asked = own.value.some(({ who }) => who === "person" || who === "tend")
    ? await tend.call("pr.askYes", refOf(pull))
    : LOOKED;
  if (asked.kind === "refused") return asked;
  const kept = await heldSaid(
    tend,
    head,
    key,
    loop,
    pull,
    facts.head,
    gates.value,
  );
  if (kept.kind !== "loop") return kept;
  if (facts.draft || !lands.value || blocked.value.length > 0) return LOOKED;
  if (kept.loop.toldAt === facts.head) {
    const { asking, toldWhy } = kept.loop;
    if (
      toldWhy === null ||
      (asking?.includes(":retry:") && isOpenAsk(tend, asking))
    )
      return LOOKED;
    return askRetry(tend, key, kept.loop, pull, facts, toldWhy);
  }
  return merging(tend, head, key, kept.loop, pull, facts);
};

const handsIn = (tend: Tend, loop: Loop): boolean =>
  loop.assigned.kind !== "taken" &&
  getTendy(tend.roster(), loop.tendy as TendyId)?.role === BUILDER_ROLE;

const pushedOn = (loop: Loop, facts: Facts): Hand | null =>
  facts.head === loop.handedIn?.head
    ? null
    : {
        branch: facts.headRef,
        head: facts.head,
        round: loop.assigned.kind === "taken" ? loop.round + 1 : loop.round,
      };

const answered = (tend: Tend, key: string): boolean => {
  const open = tend.openAsks();
  return open.kind === "asks" && !open.asks.some((one) => one.key === key);
};

const pulledAfter = async (
  tend: Tend,
  key: string,
  loop: Loop,
): Promise<Answer> => {
  if (loop.pull !== null) return LOOKED;
  const read = await resultNow(tend, loop);
  if (read.kind !== "result") return read;
  const result = read.result;
  if (result === null || result.kind === "stopped") return LOOKED;
  const found = await pullOf(tend, loop, {
    branch: result.branch,
    head: result.head,
    round: result.round,
  });
  if (found.kind !== "pull") return found;
  return found.pull === null
    ? LOOKED
    : written(tend, key, { ...loop, pull: found.pull });
};

const headTaken = async (
  tend: Tend,
  loop: Loop,
  pull: Pull,
  builds: boolean,
) => {
  const viewed = await currentHead(tend, pull);
  return viewed.kind === "value" &&
    viewed.value.state === "open" &&
    !viewed.value.live &&
    !builds &&
    viewed.value.head !== loop.handedIn?.head &&
    viewed.value.head !== loop.handedBackAt
    ? headFrom(tend, pull, "headNow")
    : viewed;
};

const lookAt = async (
  tend: Tend,
  head: TendyId,
  key: string,
  looking: Looking,
): Promise<Answer> => {
  const saved = await loopAt(tend, key);
  if (saved === null || saved.garden !== head) return LOOKED;
  let kept = saved;
  if (saved.asking === roundsKey(saved.tendy)) {
    const open = tend.openAsks();
    if (open.kind !== "asks") return refused("unreachable", open.why);
    const pending = open.asks.find((one) => one.key === saved.asking);
    if (pending !== undefined) {
      kept = { ...saved, asked: false, reviewer: null };
      const prepared = await written(tend, key, kept);
      if (prepared.kind !== "done") return prepared;
      const closed = await tend.close(pending.ask, CONTINUED_REVIEW, null);
      if (closed.kind !== "done") {
        const hold = () => written(tend, key, { ...saved, asked: true });
        if ((await hold()).kind !== "done" && (await hold()).kind !== "done")
          return KEPT_NOTHING;
        return closed;
      }
    }
  }
  if (asksAsBefore(kept.asking)) {
    const closed = await askClosed(tend, kept.asking!, ASKED_ON_THE_CHANGE);
    if (closed.kind !== "done") return closed;
    kept = { ...kept, asking: null, askedAt: null, handedBackAt: null };
    const cleared = await written(tend, key, kept);
    if (cleared.kind !== "done") return cleared;
  }
  const loop =
    kept.asking !== null && answered(tend, kept.asking)
      ? { ...kept, asking: null }
      : kept;
  const cleared = loop === kept ? LOOKED : await written(tend, key, loop);
  if (cleared.kind !== "done") return cleared;
  const ended = loop.pull?.state === "merged" || loop.pull?.state === "closed";
  if ((ended || !alive(tend, loop.tendy)) && asksOfGone(key, loop)) {
    const closed = await askClosed(
      tend,
      reviewerGoneKey(recordOf(key)),
      NO_REVIEW_WAITS_WHY,
    );
    return closed.kind === "done"
      ? written(tend, key, { ...loop, asking: null })
      : closed;
  }
  if (ended) return cleared;
  if (!alive(tend, loop.tendy)) return pulledAfter(tend, key, loop);
  const builds = handsIn(tend, loop);
  const handed = await handOf(tend, loop, builds);
  if (handed.kind === "stopped") return LOOKED;
  if (handed.kind !== "hand") return handed;
  const found = await pullOf(tend, loop, handed.hand);
  if (found.kind !== "pull") return found;
  if (found.pull === null) return LOOKED;
  const pull = found.pull;
  const holding = await pullRecord(tend, pull);
  const finish = () =>
    lookPull(tend, head, key, loop, pull, handed.hand, builds, looking);
  return holding === null || holding.key === key
    ? finish()
    : inTurn(watchedOf(tend).turns, holding.key, finish);
};

const lookPull = async (
  tend: Tend,
  head: TendyId,
  key: string,
  loop: Loop,
  found: Pull,
  hand: Hand | null,
  builds: boolean,
  looking: Looking,
): Promise<Answer> => {
  const joined = await joinPull(tend, key, loop, found);
  if (joined === null) return KEPT_NOTHING;
  if (joined.loop.garden !== head) return LOOKED;
  key = joined.key;
  loop = joined.loop;
  const viewed = await headTaken(tend, loop, found, builds);
  if (viewed.kind !== "value") return viewed;
  const facts = viewed.value;
  if (facts.state !== "open")
    return endedAs(tend, head, key, loop, found, facts.state);
  const left = found.state === "queued" && facts.queuePosition === null;
  const shown = { title: facts.title, draft: facts.draft };
  const pull: Pull = {
    ...found,
    ...shown,
    ...(left ? { state: "open" } : {}),
  };
  const same =
    loop.pull === null || JSON.stringify(pull) === JSON.stringify(loop.pull);
  if (left && facts.head === loop.handedIn?.head)
    return refusedMerge(tend, key, loop, pull, facts, DEQUEUED);
  const moved = same ? LOOKED : await written(tend, key, { ...loop, pull });
  if (moved.kind !== "done") return moved;
  return lookedOpen(
    tend,
    head,
    key,
    same ? loop : { ...loop, pull },
    pull,
    facts,
    hand,
    builds,
    looking,
  );
};

const reviewStands = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  facts: Facts,
): Promise<{ readonly kind: "stands"; readonly loop: Loop } | Answer> => {
  const handed = loop.handedIn;
  if (handed === null) return LOOKED;
  const agreement = await agreedAt(tend, pull, handed);
  if (agreement.kind !== "agreed") return agreement;
  const { agreed } = agreement;
  if (!agreed.canReview) return needTerms(tend, key, loop, pull, handed.head);
  const changes = loop.verdict === "changes";
  const said = await wordOf(tend, loop, pull, handed, agreed.terms);
  if (said.kind !== "word") return said;
  const since = said.word?.review?.verdict ?? loop.verdict;
  if (since !== loop.verdict) {
    const told =
      since === "changes"
        ? await tellsReview(
            tend,
            pull,
            handed,
            loop.round,
            loop.reviewer,
            "changes",
            said.word?.revision ?? null,
          )
        : LOOKED;
    return told.kind === "done"
      ? written(tend, key, { ...loop, verdict: null })
      : told;
  }
  const current = changes
    ? agreed.supersededRound !== loop.round
    : agreed.accepted && agreed.owes.length === 0;
  if (current) {
    const cleared = loop.owes === null ? loop : { ...loop, owes: null };
    if (loop.owes !== null) {
      await tend.settled(loop.tendy as TendyId, proofKey(pull.url));
      const saved = await written(tend, key, cleared);
      if (saved.kind !== "done") return saved;
    }
    return changes ? LOOKED : { kind: "stands", loop: cleared };
  }
  if (!alive(tend, loop.tendy)) return LOOKED;
  const round = nextRound(said.rounds, handed.head, loop.round);
  return reviewing(tend, key, loop, pull, facts, { ...handed, round }, false);
};

const roundGiven = async (
  tend: Tend,
  loop: Loop,
  pull: Pull,
): Promise<Answer> => {
  if (loop.reviewer === null || loop.handedIn === null) return LOOKED;
  const tender = valueOf(
    await tend.call("pr.tender", refOf(pull)),
    "tender",
    nullable(text),
  );
  if (tender.kind !== "value") return tender;
  if (tender.value !== loop.tendy) return LOOKED;
  const agreement = await agreedAt(tend, pull, loop.handedIn);
  if (agreement.kind !== "agreed") return agreement;
  if (!agreement.agreed.canReview) return LOOKED;
  const given = await tend.call("review.deliver", {
    reviewer: loop.reviewer,
    head: loop.handedIn.head,
    round: loop.round,
  });
  return given.kind === "done" ? LOOKED : given;
};

const lookedOpen = async (
  tend: Tend,
  head: TendyId,
  key: string,
  loop: Loop,
  pull: Pull,
  facts: Facts,
  hand: Hand | null,
  builds: boolean,
  looking: Looking,
): Promise<Answer> => {
  if (loop.asked) return LOOKED;
  const next = builds ? hand : pushedOn(loop, facts);
  const elsewhere =
    builds && (next?.head ?? loop.handedIn?.head) !== facts.head;
  if (next !== null)
    return elsewhere
      ? LOOKED
      : handedTo(tend, head, key, loop, pull, facts, next, builds);
  if (loop.handedIn === null) return LOOKED;
  if (
    loop.reviewer === null ||
    (loop.verdict === null && loop.owes?.head === loop.handedIn.head)
  )
    return elsewhere
      ? LOOKED
      : reviewing(
          tend,
          key,
          loop,
          pull,
          facts,
          { ...loop.handedIn, round: loop.round },
          builds,
        );
  const stand = elsewhere
    ? { head: loop.handedIn.head, who: "tend", line: LATER_PUSH_LINE }
    : loop.stand?.line === LATER_PUSH_LINE
      ? null
      : loop.stand;
  const stood = await keptAs(tend, key, loop, { ...loop, stand });
  if (stood.kind !== "done") return stood;
  const verdict =
    loop.verdict === null
      ? await judged(
          tend,
          head,
          key,
          { ...loop, stand },
          pull,
          facts,
          loop.handedIn,
          builds,
        )
      : LOOKED;
  if (verdict.kind !== "done" || elsewhere) return verdict;
  const now = await loopAt(tend, key);
  if (now === null || now.pull === null) return LOOKED;
  if (now.verdict === null) {
    if (looking === "clock") watchedOf(tend).rounds.set(key, roundOf(now));
    return roundGiven(tend, now, now.pull);
  }
  if ((now.verdict === "changes" && builds) || looking === "news")
    return LOOKED;
  return landing(tend, head, key, now, now.pull, facts);
};

const loopKeysOf = async (
  tend: Tend,
  head: TendyId,
): Promise<readonly string[]> => recordKeys(tend, gardenIndex(head));

type News = {
  readonly key: string;
  readonly by: TendyId;
  readonly result: ResultId;
};

type Look = {
  readonly keys: readonly string[];
  readonly entering: readonly Tending[];
};

const takesIn = (tend: Tend, garden: TendyId): boolean => {
  const role = getTendy(tend.roster(), garden)?.role;
  return tend
    .startable()
    .some(
      (one) =>
        one.role === role &&
        one.holds.some((call) => call === "build-and-land.take"),
    );
};

const closePrefix = (garden: string): string => `close/${garden}/`;

const recordsOf = async (tend: Tend): Promise<Look | null> => {
  const head = callerOf(tend);
  if (head === null) return null;
  const keys = [
    ...(await loopKeysOf(tend, head)),
    ...(await tend.store.keys()).filter(
      (key) =>
        key.startsWith(waitKeyOf(head, "")) ||
        key.startsWith(closePrefix(head)),
    ),
  ];
  const waiting = !takesIn(tend, head)
    ? []
    : (await tendingsOf(tend)).filter(
        (one) =>
          one.needsReview &&
          one.fork !== true &&
          getTendy(tend.roster(), one.tendy as TendyId)?.parent === head,
      );
  const entering =
    waiting.length === 0
      ? []
      : await uncovered(tend, await loopsOf(tend, head), waiting);
  return keys.length === 0 && entering.length === 0 ? null : { keys, entering };
};

const movedBy = async (
  tend: Tend,
  loop: Loop,
  by: TendyId,
): Promise<boolean> => {
  if (loop.reviewer === by)
    return loop.verdict === null && (await verdictOf(tend, loop)) === "changes";
  if (loop.tendy !== by || !handsIn(tend, loop)) return false;
  const handed = await handOf(tend, loop, true);
  return handed.kind === "hand" && handed.hand !== null;
};

const newsOf = async (tend: Tend): Promise<readonly News[] | null> => {
  const head = callerOf(tend);
  const { results } = watchedOf(tend);
  const left = tend
    .roster()
    .entries.flatMap(({ id, parent, result }) =>
      parent === head && result !== null && results.get(id) !== result.id
        ? [{ by: id, result: result.id }]
        : [],
    );
  if (head === null || left.length === 0) return null;
  const loops = await recordsAt(tend, gardenIndex(head));
  const news: News[] = [];
  for (const { by, result } of left) {
    const before = news.length;
    for (const { key, loop } of loops)
      if (await movedBy(tend, loop, by)) news.push({ key, by, result });
    if (news.length === before) results.set(by, result);
  }
  return news.length === 0 ? null : news;
};

const newsThen = async (
  tend: Tend,
  news: readonly News[],
): Promise<Outcome> => {
  const head = actsFor(tend.caller);
  const { results, rounds } = watchedOf(tend);
  const answers: Answer[] = [];
  const started = tend.world.clock.now();
  for (const { key, by, result } of news) {
    if (tend.world.clock.now() - started >= LOOKS_FOR_MS) break;
    const isNews = async () => {
      const loop = await loopAt(tend, key);
      return loop !== null && (await movedBy(tend, loop, by));
    };
    const again = `again ${result}`;
    const next = results.get(by) === again ? result : again;
    results.set(by, result);
    if (!(await isNews())) continue;
    try {
      const answer = await inTurn(watchedOf(tend).turns, key, () =>
        lookAt(tend, head, key, "news"),
      );
      answers.push(answer);
      if (answer === LOOKED && (await isNews())) results.set(by, next);
    } finally {
      rounds.delete(key);
    }
  }
  return outcomeOf(answers.find((one) => one.kind !== "done") ?? LOOKED);
};

const waitKeyOf = (head: TendyId, key: string): string => `wait/${head}/${key}`;

const waitingAt = async (tend: Tend, at: string): Promise<Waiting | null> => {
  const read = decodeWith(waitingCodec, await tend.store.get(at));
  return read.kind === "decoded" ? read.value : null;
};

const sameWait = (one: Waiting, other: Waiting): boolean =>
  one.key === other.key &&
  one.brief === other.brief &&
  one.waitsOn.length === other.waitsOn.length &&
  one.waitsOn.every((key, i) => key === other.waitsOn[i]);

const waitChanged = async (
  tend: Tend,
  at: string,
  change: (waiting: Waiting) => Waiting | null,
  expected: Waiting | "any",
): Promise<Waiting | null | "unkept"> => {
  const seen: { was: Waiting | null } = { was: null };
  const kept = await tend.store.update(at, (now) => {
    const read = decodeWith(waitingCodec, now);
    seen.was =
      read.kind === "decoded" &&
      (expected === "any" || sameWait(read.value, expected))
        ? read.value
        : null;
    return seen.was === null
      ? now
      : (change(seen.was) as unknown as Json | null);
  });
  return kept.kind === "written" ? seen.was : "unkept";
};

const askClosed = async (
  tend: Tend,
  askKey: string,
  why: string,
): Promise<Answer> => {
  const open = tend.openAsks();
  const ask =
    open.kind === "asks"
      ? open.asks.find((one) => one.key === askKey)
      : undefined;
  return ask === undefined ? LOOKED : tend.close(ask.ask, why, null);
};

const waitAskClosed = (tend: Tend, key: string, why: string): Promise<Answer> =>
  askClosed(tend, waitClosedKey(key), why);

type Ticket = State | "building" | Unlanded;

const UNLANDED: readonly Ticket[] = ["closed", "ended", "stopped"];

const laterTicket = (tend: Tend, one: Loop, other: Loop): boolean => {
  if (
    one.tendy === other.tendy &&
    (one.tookOver === null) !== (other.tookOver === null)
  )
    return one.tookOver !== null;
  const [lives, otherLives] = [
    alive(tend, one.tendy),
    alive(tend, other.tendy),
  ];
  return lives === otherLives ? one.movedAt > other.movedAt : lives;
};

const ticketKeyOf = (loop: Loop): string | null =>
  loop.assigned.kind === "ticket" ? loop.assigned.key : loop.tookOver;

const currentOf = (tend: Tend, loops: readonly Loop[]): readonly Loop[] => {
  const latest = loops.reduce<Map<string, Loop>>((kept, loop) => {
    const key = ticketKeyOf(loop);
    if (key === null) return kept;
    const now = kept.get(key);
    return now === undefined || laterTicket(tend, loop, now)
      ? kept.set(key, loop)
      : kept;
  }, new Map());
  return loops.filter((loop) => {
    const key = ticketKeyOf(loop);
    return key === null || latest.get(key) === loop;
  });
};

const ticketOf = async (tend: Tend, loop: Loop): Promise<Ticket> => {
  if (loop.pull !== null) return loop.pull.state;
  if ((await resultOf(tend, loop))?.kind === "stopped") return "stopped";
  return alive(tend, loop.tendy) ? "building" : "ended";
};

const ticketsFrom = async (
  tend: Tend,
  loops: readonly Loop[],
): Promise<ReadonlyMap<string, Ticket>> =>
  new Map(
    await Promise.all(
      loops.flatMap((loop) => {
        const key = ticketKeyOf(loop);
        return key === null
          ? []
          : [ticketOf(tend, loop).then((ticket) => [key, ticket] as const)];
      }),
    ),
  );

const loopsOf = async (tend: Tend, head: TendyId): Promise<readonly Loop[]> =>
  currentOf(
    tend,
    (await recordsAt(tend, gardenIndex(head))).map(({ loop }) => loop),
  );

const ticketsOf = async (
  tend: Tend,
  head: TendyId,
): Promise<ReadonlyMap<string, Ticket>> =>
  ticketsFrom(
    tend,
    (await recordsAt(tend, plannedIndex(head))).map(({ loop }) => loop),
  );

const briefOf = async (
  tend: Tend,
  head: TendyId,
  waits: ReadonlyMap<string, Waiting>,
  key: string,
): Promise<string | null> => {
  const waiting = waits.get(key);
  if (waiting !== undefined) return waiting.brief;
  const loop = (await loopsOf(tend, head)).find(
    (one) => ticketKeyOf(one) === key,
  );
  return loop?.assigned.kind === "ticket" ? loop.assigned.brief : null;
};

const tookUp = async (
  tend: Tend,
  head: TendyId,
  tendy: string,
  pull: Pull,
): Promise<Answer> => {
  if (getTendy(tend.roster(), tendy as TendyId)?.parent !== head) return LOOKED;
  const held = (await loopsOf(tend, head)).some(
    (one) => one.tendy === tendy && one.pull?.url === pull.url,
  );
  return held ? LOOKED : take(tend, { tendy, ...refOf(pull) });
};

const settled = async (
  tend: Tend,
  head: TendyId,
  key: string,
): Promise<Answer> => {
  let loop = await loopAt(tend, key);
  const pull = loop?.pull ?? null;
  if (
    loop === null ||
    loop.garden !== head ||
    pull === null ||
    alive(tend, loop.tendy) ||
    pull.state === "merged" ||
    pull.state === "closed"
  )
    return LOOKED;
  const viewed = await headTaken(tend, loop, pull, false);
  if (viewed.kind !== "value") return viewed;
  const facts = viewed.value;
  if (facts.state !== "open")
    return endedAs(tend, head, key, loop, pull, facts.state);
  if (pull.state === "queued" && facts.queuePosition === null)
    return refusedMerge(
      tend,
      key,
      loop,
      { ...pull, state: "open" },
      facts,
      DEQUEUED,
    );
  const tender = valueOf(
    await tend.call("pr.tender", refOf(pull)),
    "tender",
    nullable(text),
  );
  if (tender.kind !== "value") return tender;
  if (tender.value !== null) return tookUp(tend, head, tender.value, pull);
  if (loop.handedIn !== null && facts.head === loop.handedIn.head) {
    const agreement = await agreedAt(tend, pull, loop.handedIn);
    if (agreement.kind !== "agreed") return agreement;
    if (!agreement.agreed.canReview) return LOOKED;
    const said = await wordOf(
      tend,
      loop,
      pull,
      loop.handedIn,
      agreement.agreed.terms,
    );
    if (said.kind !== "word") return said;
    const word = said.word;
    if (
      word?.review === null ||
      word === null ||
      word.revision !== agreement.agreed.terms
    )
      return LOOKED;
    if (loop.verdict !== word.review.verdict) {
      const told = await tellsReview(
        tend,
        pull,
        loop.handedIn,
        loop.round,
        loop.reviewer,
        word.review.verdict === "approve" ? "accepted" : "changes",
        word.revision,
      );
      if (told.kind !== "done") return told;
      loop = { ...loop, verdict: word.review.verdict };
      const kept = await written(tend, key, loop);
      if (kept.kind !== "done") return kept;
    }
  }
  if (loop.verdict !== "approve") return LOOKED;
  if (facts.head === loop.handedIn?.head) {
    const back: Loop = { ...loop, handedBackAt: null };
    const kept = await keptAs(tend, key, loop, back);
    return kept.kind === "done"
      ? landing(tend, head, key, back, pull, facts)
      : kept;
  }
  if (loop.handedBackAt === facts.head) return LOOKED;
  const told = await tend.mail(head, unreviewedLetter(pull.url, facts.head));
  return told.kind === "refused"
    ? told
    : written(tend, key, { ...loop, handedBackAt: facts.head });
};

const waitsOf = async (
  tend: Tend,
  head: TendyId,
): Promise<ReadonlyMap<string, Waiting>> => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(waitKeyOf(head, "")),
  );
  const read = await Promise.all(keys.map((key) => waitingAt(tend, key)));
  return new Map(
    read.flatMap((one) => (one === null ? [] : [[one.key, one] as const])),
  );
};

const freshLoop = (
  tendy: string,
  assigned: Assigned,
  tookOver: string | null,
  pull: Pull | null,
  movedAt: number,
): Loop => ({
  garden: "",
  plannedIn: null,
  builders: assigned.kind === "ticket" ? [tendy] : [],
  tendy,
  assigned,
  tookOver,
  reviewer: null,
  reviewKey: null,
  round: 0,
  handedIn: null,
  pull,
  verdict: null,
  asked: false,
  warned: null,
  askedAt: null,
  asking: null,
  toldAt: null,
  toldWhy: null,
  readiedAt: null,
  handedBackAt: null,
  stuck: null,
  owes: null,
  stand: null,
  heldTold: null,
  ciWait: null,
  movedAt,
});

const begin = async (
  tend: Tend,
  head: TendyId,
  key: string,
  brief: string,
  from: "start" | Waiting,
): Promise<Answer> => {
  const at = waitKeyOf(head, key);
  const claimed = await waitChanged(
    tend,
    at,
    (now) => ({ ...now, starting: true }),
    from === "start" ? "any" : from,
  );
  if (claimed === "unkept") return KEPT_NOTHING;
  if (claimed === null && from !== "start") return LOOKED;
  const started = await tend.call("build.assign", {
    key,
    role: BUILDER_ROLE,
    work: { kind: "brief", brief },
    then: { kind: "draft" },
  });
  const builder = valueOf(started, "started", text);
  if (builder.kind !== "value")
    return claimed === null ||
      (await waitChanged(
        tend,
        at,
        (now) => ({ ...now, starting: false }),
        "any",
      )) !== "unkept"
      ? started
      : KEPT_NOTHING;
  const fresh = freshLoop(
    builder.value,
    { kind: "ticket", key, brief, findings: [] },
    null,
    null,
    tend.world.clock.now(),
  );
  const atRecord = keyOf(head, builder.value);
  const kept = await writeRecords(
    tend,
    (stored) =>
      new Map([
        [
          atRecord,
          stored.get(atRecord) ??
            keptOf({ ...fresh, garden: head, plannedIn: head }),
        ],
      ]),
  );
  if (kept.kind !== "written") return KEPT_NOTHING;
  if ((await waitChanged(tend, at, () => null, "any")) === "unkept")
    return KEPT_NOTHING;
  const closed = await waitAskClosed(tend, key, startedWhy(key));
  if (closed.kind === "refused") return closed;
  await placeTickets(tend, head);
  return started;
};

const unlandedOf = (
  tickets: ReadonlyMap<string, Ticket>,
  waits: ReadonlyMap<string, Waiting>,
  on: string,
): Unlanded | null => {
  const ticket = tickets.get(on);
  if (ticket !== undefined && UNLANDED.includes(ticket))
    return ticket as Unlanded;
  const waiting = waits.get(on);
  if (waiting === undefined) return ticket === undefined ? "dropped" : null;
  return waiting.ask !== "none" ? "held" : null;
};

const ticketFact = (head: TendyId, on: string): Fact => ({
  source: "build-and-land.ticket",
  key: `${head}/${on}`,
  generation: "landed",
});

const ticketSeen = (
  tickets: ReadonlyMap<string, Ticket>,
  how: Unlanded | null,
  on: string,
  now: number,
  title: string,
): Seen => {
  if (tickets.get(on) === "merged") return { kind: "met", at: now };
  return how === null
    ? { kind: "pending", at: now, resume: { kind: "look", every: LOOK_MS } }
    : { kind: "impossible", at: now, why: cannotLandWords(title, how) };
};

type Observed = {
  readonly standing: Standing;
  readonly closed: { readonly on: string; readonly how: Unlanded } | null;
};

const observed = (
  head: TendyId,
  tickets: ReadonlyMap<string, Ticket>,
  waits: ReadonlyMap<string, Waiting>,
  waitsOn: readonly string[],
  now: number,
  titles?: ReadonlyMap<string, string>,
): Observed => {
  const looked = waitsOn.map((on) => ({
    on,
    title: titles?.get(on) ?? on,
    fact: ticketFact(head, on),
    how: unlandedOf(tickets, waits, on),
  }));
  const standing = standingOf(
    looked.map((one) => ({ fact: one.fact, waitsFor: landsWords(one.title) })),
    new Map(
      looked.map(
        (one) =>
          [
            factKey(one.fact),
            ticketSeen(tickets, one.how, one.on, now, one.title),
          ] as const,
      ),
    ),
    now,
    Number.POSITIVE_INFINITY,
  );
  const first =
    standing.kind === "waits" && standing.reasons[0]!.seen.kind === "impossible"
      ? factKey(standing.reasons[0]!.need.fact)
      : null;
  const closed = looked.find(
    (one) => first !== null && factKey(one.fact) === first,
  );
  return {
    standing,
    closed:
      closed === undefined || closed.how === null
        ? null
        : { on: closed.on, how: closed.how },
  };
};

const resumed = async (
  tend: Tend,
  head: TendyId,
  waiting: Waiting,
  free: boolean,
): Promise<Answer> => {
  const at = waitKeyOf(head, waiting.key);
  const now = await waitChanged(
    tend,
    at,
    (was) => ({ ...was, ask: "none" }),
    waiting,
  );
  if (now === "unkept") return KEPT_NOTHING;
  if (now === null) return LOOKED;
  const closed = await waitAskClosed(
    tend,
    waiting.key,
    resumedWhy(waiting.key),
  );
  if (closed.kind === "refused")
    return (await waitChanged(
      tend,
      at,
      (was) => ({ ...was, ask: "open" }),
      "any",
    )) === "unkept"
      ? KEPT_NOTHING
      : closed;
  return free
    ? begin(tend, head, waiting.key, waiting.brief, { ...waiting, ask: "none" })
    : LOOKED;
};

const waitedOut = async (
  tend: Tend,
  head: TendyId,
  tickets: ReadonlyMap<string, Ticket>,
  waits: ReadonlyMap<string, Waiting>,
  waiting: Waiting,
): Promise<Answer> => {
  const key = waiting.key;
  const at = waitKeyOf(head, key);
  if (waiting.starting) return begin(tend, head, key, waiting.brief, waiting);
  if (waiting.ask === "open" && answered(tend, waitClosedKey(key)))
    return (await waitChanged(
      tend,
      at,
      (now) => ({ ...now, ask: "answered" }),
      waiting,
    )) === "unkept"
      ? KEPT_NOTHING
      : LOOKED;
  const { standing, closed } = observed(
    head,
    tickets,
    waits,
    waiting.waitsOn,
    tend.world.clock.now(),
  );
  if (closed !== null && waiting.ask !== "none") return LOOKED;
  if (waiting.ask === "open")
    return resumed(tend, head, waiting, standing.kind === "free");
  if (closed !== null) {
    const up = await raised(
      tend,
      waitClosedTrouble(
        waiting,
        { key: closed.on, brief: await briefOf(tend, head, waits, closed.on) },
        closed.how,
        tend.world.clock.now(),
      ),
    );
    if (up.kind === "refused") return up;
    const kept = await waitChanged(
      tend,
      at,
      (now) => ({ ...now, ask: "open" }),
      waiting,
    );
    if (kept === "unkept") return KEPT_NOTHING;
    return kept === null ? waitAskClosed(tend, key, droppedWhy(key)) : LOOKED;
  }
  return standing.kind === "free"
    ? begin(tend, head, key, waiting.brief, waiting)
    : LOOKED;
};

const waitedAll = async (
  tend: Tend,
  head: TendyId,
  waits: ReadonlyMap<string, Waiting>,
): Promise<readonly Answer[]> => {
  const tickets = await ticketsOf(tend, head);
  const started = await [...waits.values()].reduce<Promise<readonly Answer[]>>(
    async (before, one) => [
      ...(await before),
      await waitedOut(tend, head, tickets, waits, one),
    ],
    Promise.resolve([]),
  );
  return started;
};

const delayKey = (key: string): string => `delayed/${key}`;

const reportDelay = async (
  tend: Tend,
  key: string,
  answer: Answer,
): Promise<Answer> => {
  if (answer.kind !== "done") return answer;
  const mark = delayKey(key);
  const delayed = isDelayed(answer);
  if (delayed === ((await tend.store.get(mark)) === true)) return answer;
  const saved = delayed
    ? await tend.store.put(mark, true)
    : await tend.store.remove(mark);
  return saved.kind === "written" ? answer : KEPT_NOTHING;
};

const LOOKS_FOR_MS = 12_000;

const looked = async (
  tend: Tend,
  { keys, entering }: Look,
): Promise<Outcome> => {
  const head = actsFor(tend.caller);
  const cursor = `lookFrom/${head}`;
  for (const key of keys.filter((key) => key.startsWith(closePrefix(head)))) {
    const ask = await tend.store.get(key);
    const closed =
      typeof ask === "string"
        ? await askClosed(tend, ask, "the change moved to another garden")
        : LOOKED;
    if (closed.kind !== "done") return outcomeOf(closed);
    if ((await tend.store.remove(key)).kind !== "written")
      return outcomeOf(KEPT_NOTHING);
  }
  const from = await tend.store.get(cursor);
  const first = new Map(
    entering.map((one) => [takenKeyOf(head, one.tendy, one), one]),
  );
  const loops = [
    ...keys.filter(
      (key) => !key.startsWith("wait/") && !key.startsWith("close/"),
    ),
    ...first.keys(),
  ];
  const at = Math.max(0, loops.indexOf(typeof from === "string" ? from : ""));
  const order = [...loops.slice(at), ...loops.slice(0, at)];
  const answers: Answer[] = [];
  const started = tend.world.clock.now();
  let left: string | null = null;
  const ending: string[] = [];
  for (const key of order) {
    if (
      answers.length > 0 &&
      tend.world.clock.now() - started >= LOOKS_FOR_MS
    ) {
      left = key;
      break;
    }
    const intake = first.get(key);
    const answer =
      intake === undefined
        ? await inTurn(watchedOf(tend).turns, key, () =>
            lookAt(tend, head, key, "clock"),
          )
        : await takeTurn(tend, intake);
    if (answer.kind === "done" && !isDelayed(answer)) ending.push(key);
    answers.push(
      isDelayed(answer) ? await reportDelay(tend, key, answer) : answer,
    );
  }
  if (from !== left && (await tend.store.put(cursor, left)).kind !== "written")
    answers.push(KEPT_NOTHING);
  const waits = await waitsOf(tend, head);
  answers.push(
    ...(await Promise.all(
      ending.map((key) =>
        inTurn(watchedOf(tend).turns, key, async () =>
          reportDelay(tend, key, await settled(tend, head, key)),
        ),
      ),
    )),
  );
  const waited = await waitedAll(tend, head, waits);
  const stood = await standOn(tend, head);
  return outcomeOf(
    [...answers, ...waited, stood].find((one) => one.kind !== "done") ?? LOOKED,
  );
};

const LANDS = "lands";

const LANDS_WITHIN = 24 * 24 * 60 * 60_000;

const LANDS_RENEWED_AFTER = LANDS_WITHIN / 2;

const landsKeyOf = (head: TendyId): string => `lands/${head}`;

const UNWAITED: ReadonlySet<Step> = new Set<Step>([
  "landed",
  "closed",
  "stopped",
  "stalled",
]);

const landingWords = ([first, ...others]: readonly Change[]): string => {
  if (first === undefined) return "";
  const title = clipped(first.title, TITLE_WORDS);
  if (others.length > 0)
    return `${others.length + 1} changes to land, first ${title}`;
  const { step, line } = first.stands;
  const where = clipped(line.replace(/^Waiting\b/, "waiting"), LINE_WORDS);
  return `${title} to land (${[step, where].filter(Boolean).join(", ")})`;
};

const landsCodec = struct<{ readonly words: string; readonly at: number }>({
  words: text,
  at: whole,
});

const promiseLands = async (
  tend: Tend,
  head: TendyId,
  words: string,
): Promise<Answer> => {
  const made = await tend.promise(head, LANDS, words, LANDS_WITHIN);
  if (made.kind === "refused") return made;
  const at = tend.world.clock.now();
  return (
    await tend.store.put(landsKeyOf(head), { words, at } as unknown as Json)
  ).kind === "written"
    ? LOOKED
    : KEPT_NOTHING;
};

const endLands = async (tend: Tend, head: TendyId): Promise<Answer> => {
  const ended = await tend.unpromise(head, LANDS, null);
  if (ended.kind === "refused") return ended;
  await tend.store.remove(landsKeyOf(head));
  return LOOKED;
};

const landsAt = async (
  tend: Tend,
  head: TendyId,
): Promise<{ readonly words: string; readonly at: number } | null> => {
  const read = decodeWith(landsCodec, await tend.store.get(landsKeyOf(head)));
  return read.kind === "decoded" ? read.value : null;
};

const standOn = async (tend: Tend, head: TendyId): Promise<Answer> => {
  const changes = await changesIn(
    tend,
    head,
    await tend.store.keys(),
    true,
    true,
    await recordsAt(tend, gardenIndex(head)),
  );
  const words = changes.some((one) => one.withHead)
    ? ""
    : landingWords(changes.filter((one) => !UNWAITED.has(one.stands.step)));
  const was = await landsAt(tend, head);
  if (words === "") return was === null ? LOOKED : endLands(tend, head);
  return was?.words === words &&
    tend.world.clock.now() - was.at < LANDS_RENEWED_AFTER
    ? LOOKED
    : promiseLands(tend, head, words);
};

const withLanding = (tend: Tend, answer: Answer): Answer => {
  if (answer.kind !== "done") return answer;
  const listeners = tend.setting("listeners", text);
  const limits = [
    listeners.kind === "refused"
      ? listeners.refusal.why
      : listeners.value === "off"
        ? "Listeners are off in this garden. Build and land cannot follow the work."
        : "",
    approvalWarning(tend),
  ].filter(Boolean);
  return limits.length === 0
    ? answer
    : doneAll({ ...answer.done, landing: limits.join(" ") });
};

const landsFrom = async (
  tend: Tend,
  title: string,
  answer: Answer,
): Promise<Answer> => {
  const head = actsFor(tend.caller);
  if (answer.kind !== "refused" && (await landsAt(tend, head)) === null)
    await promiseLands(tend, head, `${title} to land`);
  return withLanding(tend, answer);
};

const landsAfterDrop = async (tend: Tend, answer: Answer): Promise<Answer> => {
  if (answer.kind !== "refused" && (await recordsOf(tend)) === null)
    await endLands(tend, actsFor(tend.caller));
  return answer;
};

const waitRefusal = (
  key: string,
  waitsOn: readonly string[],
  tickets: ReadonlyMap<string, Ticket>,
  waits: ReadonlyMap<string, Waiting>,
): Answer | null => {
  const unknown = waitsOn.find(
    (one) => one !== key && !tickets.has(one) && !waits.has(one),
  );
  if (unknown !== undefined)
    return refused("invalid", unknownWaitWords(unknown));
  const edges = [...waits.values()]
    .filter((one) => one.key !== key)
    .flatMap((one) => one.waitsOn.map((on) => ({ waits: one.key, on })));
  for (const on of waitsOn) {
    const path = loopThrough(edges, { waits: key, on }, (one) => one);
    if (path !== null)
      return refused(
        "invalid",
        loopWords({ waits: key, on }, path, (one) => one),
      );
  }
  return null;
};

const start = async (
  tend: Tend,
  key: string,
  brief: string,
  waitsOn: readonly string[],
): Promise<Answer> => {
  const head = callerOf(tend);
  if (head === null) return NOT_A_TENDY;
  const [tickets, waits] = await Promise.all([
    ticketsOf(tend, head),
    waitsOf(tend, head),
  ]);
  const refusal = waitRefusal(key, waitsOn, tickets, waits);
  if (refusal !== null) return refusal;
  if (tickets.has(key)) return begin(tend, head, key, brief, "start");
  const free =
    observed(head, tickets, waits, waitsOn, tend.world.clock.now()).standing
      .kind === "free";
  if (free && !waits.has(key)) return begin(tend, head, key, brief, "start");
  const fresh: Waiting = { key, brief, waitsOn, ask: "none", starting: false };
  const seen: { was: Waiting | null; now: Waiting } = { was: null, now: fresh };
  const kept = await tend.store.update(waitKeyOf(head, key), (now) => {
    const read = decodeWith(waitingCodec, now);
    seen.was = read.kind === "decoded" ? read.value : null;
    seen.now =
      seen.was === null
        ? fresh
        : seen.was.starting
          ? seen.was
          : { ...seen.was, brief, waitsOn };
    return seen.now as unknown as Json;
  });
  if (kept.kind !== "written") return KEPT_NOTHING;
  if (!sameWait(seen.now, fresh))
    return refused("invalid", otherBriefWords(key));
  if (free) return begin(tend, head, key, brief, seen.now);
  await placeTickets(tend, head);
  return done(
    seen.was === null || sameWait(seen.was, fresh) ? "waits" : "replaced",
    { key, on: [...waitsOn] },
  );
};

const drop = async (tend: Tend, key: string): Promise<Answer> => {
  const head = callerOf(tend);
  if (head === null) return NOT_A_TENDY;
  const waits = await waitsOf(tend, head);
  if (!waits.has(key)) return refused("invalid", noWaitWords(key));
  const waiter = [...waits.values()].find((one) => one.waitsOn.includes(key));
  if (waiter !== undefined)
    return refused("invalid", waitedOnWords(key, waiter.key));
  const at = waitKeyOf(head, key);
  const claimed = await waitChanged(
    tend,
    at,
    (now) => (now.starting ? now : null),
    "any",
  );
  if (claimed === "unkept") return KEPT_NOTHING;
  if (claimed === null) return refused("invalid", noWaitWords(key));
  if (claimed.starting) return refused("invalid", startingWords(key));
  const closed = await waitAskClosed(tend, key, droppedWhy(key));
  if (closed.kind !== "refused") return done("dropped", key);
  await tend.store.update(at, (now) => now ?? (claimed as unknown as Json));
  return closed;
};

const MOVED = refused("invalid", MOVED_SINCE_ASKED);

const LOOP_TOOLKIT = "build-and-land";

const onThePersonsWord = (tend: Tend): boolean =>
  tend.caller.kind === "person" &&
  (tend.madeBy.kind === "caller" ||
    (tend.madeBy.kind === "offered" &&
      String(tend.madeBy.toolkit) === LOOP_TOOLKIT));

const retryLanding = async (
  tend: Tend,
  input: {
    readonly owner: string;
    readonly repo: string;
    readonly number: number;
    readonly head: string;
    readonly revision: string;
  },
): Promise<Answer> => {
  if (!onThePersonsWord(tend)) return refused("denied", PICKED_BY_THE_PERSON);
  let moved = false;
  const saved = await writeRecords(tend, (stored) => {
    const key = stored.get(pullIndex(input));
    const loop =
      typeof key === "string" ? loopIn(stored.get(key), NOTHING_SEEN) : null;
    if (
      typeof key !== "string" ||
      !loop ||
      loop.garden !== actsFor(tend.caller) ||
      loop.asking !== input.revision ||
      !input.revision.startsWith(
        `lands-by-you-${input.number}-${input.head}:retry:`,
      ) ||
      loop.toldAt !== input.head ||
      loop.handedIn?.head !== input.head ||
      loop.pull?.state !== "open"
    ) {
      moved = true;
      return new Map();
    }
    return new Map([
      [
        key,
        keptOf({
          ...loop,
          toldAt: null,
          toldWhy: null,
          asking: null,
          askedAt: null,
        }),
      ],
    ]);
  });
  return saved.kind !== "written"
    ? KEPT_NOTHING
    : moved
      ? MOVED
      : done("retry", input.head);
};

const reviewAgain = async (
  tend: Tend,
  input: {
    readonly tendy: string;
    readonly head: string;
    readonly round: number;
  },
): Promise<Answer> => {
  if (!onThePersonsWord(tend)) return refused("denied", PICKED_BY_THE_PERSON);
  const head = actsFor(tend.caller);
  const found = (await recordsAt(tend, gardenIndex(head))).find(
    ({ loop }) =>
      loop.tendy === input.tendy &&
      loop.pull?.state === "open" &&
      loop.handedIn?.head === input.head &&
      loop.round === input.round &&
      loop.verdict === null,
  );
  if (found === undefined || !alive(tend, input.tendy)) return MOVED;
  const { key, loop } = found;
  if (loop.reviewer !== null && alive(tend, loop.reviewer))
    return done("again", input.head);
  let moved = false;
  const kept = await writeRecords(tend, (stored) => {
    const current = loopIn(stored.get(key), NOTHING_SEEN);
    if (
      current === null ||
      current.garden !== head ||
      current.tendy !== loop.tendy ||
      current.handedIn?.head !== loop.handedIn?.head ||
      current.round !== loop.round ||
      current.reviewer !== loop.reviewer ||
      current.pull?.state !== "open" ||
      current.verdict !== null
    ) {
      moved = true;
      return new Map();
    }
    return new Map([
      [
        key,
        keptOf({
          ...current,
          reviewer: null,
          warned: null,
          movedAt: tend.world.clock.now(),
        }),
      ],
    ]);
  });
  return kept.kind !== "written"
    ? KEPT_NOTHING
    : moved
      ? MOVED
      : done("again", input.head);
};

type Taking = {
  readonly tendy: string;
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
};

const holdingPull = async (
  tend: Tend,
  input: Taking,
  link: string,
  records: readonly LoopRecord[],
): Promise<LoopRecord | undefined> =>
  (await pullRecord(tend, input)) ??
  (
    await Promise.all(
      records.map(async (one) =>
        (await ownPullOf(tend, one.loop)) === link ? one : null,
      ),
    )
  ).find((one) => one !== null) ??
  undefined;

const takeTurn = (tend: Tend, input: Taking): Promise<Answer> =>
  inTurn(watchedOf(tend).turns, pullIndex(input), async () => {
    const head = callerOf(tend);
    if (head === null) return NOT_A_TENDY;
    const keyNow = async () =>
      (
        await holdingPull(
          tend,
          input,
          `https://github.com/${input.owner}/${input.repo}/pull/${input.number}`,
          await recordsAt(tend, tendyIndex(input.tendy)),
        )
      )?.key ?? takenKeyOf(head, input.tendy, input);
    for (;;) {
      const key = await keyNow();
      const answer = await inTurn(watchedOf(tend).turns, key, async () =>
        (await keyNow()) === key ? take(tend, input) : null,
      );
      if (answer !== null) return answer;
    }
  });

const take = async (tend: Tend, input: Taking): Promise<Answer> => {
  const head = callerOf(tend);
  if (head === null) return NOT_A_TENDY;
  if (getTendy(tend.roster(), input.tendy as TendyId)?.parent !== head)
    return refused("denied", notBelowWords(input.tendy));
  const tends = await tend.call("pr.tender", {
    owner: input.owner,
    repo: input.repo,
    number: input.number,
  });
  const tender = valueOf(tends, "tender", nullable(text));
  const link = valueOf(tends, "link", text);
  if (tender.kind !== "value") return tender;
  if (link.kind !== "value") return link;
  const name = nameOf(tend, input.tendy);
  if (tender.value !== input.tendy)
    return refused(
      "denied",
      notTenderWords(
        name,
        link.value,
        tender.value === null ? null : nameOf(tend, tender.value),
      ),
    );
  const pull: Pull = {
    owner: input.owner,
    repo: input.repo,
    number: input.number,
    url: link.value,
    state: "open",
    title: null,
    draft: null,
  };
  const records = await recordsAt(tend, tendyIndex(input.tendy));
  const holding = await holdingPull(tend, input, link.value, records);
  const enters = holding === undefined;
  const key = holding?.key ?? takenKeyOf(head, input.tendy, pull);
  if (enters) {
    const built =
      records.find((one) => one.key === keyOf(head, input.tendy))?.loop ?? null;
    const ticket = built === null ? null : ticketKeyOf(built);
    const tookOver =
      built !== null &&
      built.pull === null &&
      !records.some(({ loop }) => loop?.tookOver === ticket) &&
      (await resultOf(tend, built))?.kind === "stopped"
        ? ticket
        : null;
    const kept = await written(tend, key, {
      ...freshLoop(
        input.tendy,
        { kind: "taken" },
        tookOver,
        pull,
        tend.world.clock.now(),
      ),
      builders:
        getTendy(tend.roster(), input.tendy as TendyId)?.role === BUILDER_ROLE
          ? [input.tendy]
          : [],
    });
    if (kept.kind !== "done") return kept;
    await placeTickets(tend, head);
  }
  if (holding !== undefined) {
    const old = holding.loop;
    if (old.garden !== head || old.tendy !== input.tendy) {
      const moved = await writeRecords(tend, (stored) => {
        const raw = stored.get(key);
        const current = loopIn(raw, NOTHING_SEEN);
        if (current === null) return new Map();
        return new Map<string, Json | null>([
          [
            key,
            keptOf({
              ...current,
              garden: head,
              tendy: input.tendy,
              asking: null,
              warned: null,
              askedAt: null,
              movedAt: tend.world.clock.now(),
              pull: {
                ...pull,
                title: old.pull?.title ?? null,
                draft: old.pull?.draft ?? null,
              },
            }),
          ],
          [`${closePrefix(old.garden)}${key}`, old.asking],
        ]);
      });
      if (moved.kind !== "written") return KEPT_NOTHING;
    }
  }
  await tend.call("pr.tender", refOf(pull));
  const assigned = await lookAt(tend, head, key, "clock");
  if (
    assigned.kind === "refused" &&
    enters &&
    !mayPass(assigned) &&
    ((await loopAt(tend, key))?.stuck ?? null) === null
  )
    await writeRecords(
      tend,
      () =>
        new Map([
          [key, null],
          [lastKeyOf(key), null],
        ]),
    );
  if (assigned.kind !== "done") return assigned;
  return done("taken", {
    link: link.value,
    reviewer: (await loopAt(tend, key))?.reviewer ?? null,
  });
};

type Step =
  | "waiting"
  | "its turn"
  | "its Builder"
  | "its Fixer"
  | "our Reviewer"
  | "checks"
  | "the review bot"
  | "people on GitHub"
  | "you"
  | "Tend"
  | "merge queue"
  | "landed"
  | "closed"
  | "stalled"
  | "stopped";

const TONES: { readonly [step in Step]: "plain" | "good" | "warn" | "waits" } =
  {
    waiting: "plain",
    "its turn": "plain",
    "its Builder": "plain",
    "its Fixer": "plain",
    "our Reviewer": "plain",
    checks: "plain",
    "the review bot": "plain",
    "people on GitHub": "plain",
    you: "waits",
    Tend: "plain",
    "merge queue": "good",
    landed: "good",
    closed: "plain",
    stalled: "warn",
    stopped: "warn",
  };

const MOST_NODES = 40;

const MOST_EDGES = 80;

const TITLE_WORDS = 8;

const LINE_WORDS = 8;

const LANE_WORDS = 4;

type Stands = { readonly step: Step; readonly line: string };

type Beside = {
  readonly tendy: TendyId;
  readonly words: string;
  readonly reached: string;
};

type Change = {
  readonly garden: TendyId;
  readonly ticket: string | null;
  readonly title: string;
  readonly stands: Stands;
  readonly address: string;
  readonly leaves: number;
  readonly movedAt: number;
  readonly beside: readonly Beside[];
  readonly waitsOn: readonly string[];
  readonly withHead: boolean;
};

const steppedBack = (loop: Loop): boolean =>
  loop.verdict === "changes" && loop.round > STEP_BACK_AFTER;

const stalls = (owing: RosterEntry | null): boolean =>
  owing !== null &&
  owing.stall !== null &&
  (atRest(owing.state) || owing.state.kind === "stoppedByDaemon");

const owed = (owing: RosterEntry | null, step: Step, line: string): Stands => ({
  step: stalls(owing) ? "stalled" : step,
  line,
});

const worksOn = (tendy: RosterEntry | null, loop: Loop): Step =>
  tendy?.role === BUILDER_ROLE && loop.assigned.kind !== "taken"
    ? "its Builder"
    : "its Fixer";

const hasStep = (who: string): Step | null =>
  Object.hasOwn(WHO_HAS, who) && who !== "tender"
    ? WHO_HAS[who as Exclude<Who, "tender">]
    : null;

const isGitHubs = ({ who }: At): boolean =>
  who === "reviewer" || who === "tend";

const approvedStands = (
  loop: Loop,
  handed: string,
  tendy: RosterEntry | null,
): Stands => {
  if (loop.ciWait?.head === handed)
    return loop.ciWait.failing
      ? { step: worksOn(tendy, loop), line: CI_FAILING }
      : { step: "checks", line: CI_WAITING };
  if (loop.stand?.head === handed)
    return {
      step:
        loop.heldTold === handed && isGitHubs(loop.stand) && idle(tendy)
          ? "stalled"
          : (hasStep(loop.stand.who) ?? worksOn(tendy, loop)),
      line: loop.stand.line,
    };
  return { step: "Tend", line: REVIEW_APPROVED };
};

const standsOf = (
  roster: Roster,
  loop: Loop,
  result: Result | null,
  verdict: Verdict | null,
): Stands => {
  const handed = loop.handedIn?.head ?? null;
  const tendy = getTendy(roster, loop.tendy as TendyId);
  if (loop.pull?.state === "merged")
    return { step: "landed", line: roundLine(loop.round) };
  if (loop.pull?.state === "closed")
    return { step: "closed", line: CLOSED_LINE };
  if (loop.pull?.state === "queued") return { step: "merge queue", line: "" };
  if (result?.kind === "stopped")
    return { step: "stopped", line: clipped(result.why, LINE_WORDS) };
  if (tendy === null && result === null && handed === null)
    return { step: "stopped", line: ENDED_LINE };
  if (loop.asked) return { step: "you", line: "review on hold" };
  if (handed !== null && loop.warned === handed)
    return {
      step: loop.asking === null ? "our Reviewer" : "you",
      line: REVIEWER_ENDED_LINE,
    };
  if (loop.asking !== null && loop.askedAt === handed)
    return { step: "you", line: NOT_MERGED_LINE };
  if (
    tendy === null &&
    loop.handedBackAt !== null &&
    loop.handedBackAt !== handed
  )
    return { step: "stopped", line: MOVED_LINE };
  if (
    result?.kind === "handedIn" &&
    (handed === null || result.round > loop.round)
  )
    return { step: "our Reviewer", line: roundLine(result.round) };
  if (handed !== null && loop.reviewer === null && loop.stuck?.head === handed)
    return {
      step: "stalled",
      line: noReviewerLine(clipped(loop.stuck.why, LINE_WORDS - 3)),
    };
  const works = worksOn(tendy, loop);
  if (
    handed !== null &&
    loop.stand?.head === handed &&
    loop.stand.line.startsWith("Manual:")
  )
    return { step: "Tend", line: "checking what this change needs" };
  if (
    handed !== null &&
    loop.stand?.head === handed &&
    loop.stand.line === NEEDS_TERMS.line
  )
    return owed(tendy, works, NEEDS_TERMS.line);
  if (handed !== null && loop.owes?.head === handed)
    return loop.owes.named
      ? owed(tendy, works, owesLine(loop.owes.what))
      : owed(tendy, works, NEEDS_TERMS.line);
  if (
    handed !== null &&
    loop.reviewer === null &&
    loop.stand?.head === handed &&
    loop.stand.who === "person"
  )
    return { step: "you", line: loop.stand.line };
  if (handed === null)
    return owed(tendy, works, tendy?.turns === 0 ? "starts" : "works on it");
  if (verdict === "approve") return approvedStands(loop, handed, tendy);
  if (steppedBack(loop))
    return { step: works, line: `${roundLine(loop.round)}, with garden lead` };
  if (loop.verdict === "changes" && tendy !== null && idle(tendy))
    return {
      step: "stalled",
      line: idleLine(clipped(tendy.name, LINE_WORDS - 4)),
    };
  if (loop.verdict === "changes")
    return owed(tendy, works, `changes asked, ${roundLine(loop.round)}`);
  return owed(
    loop.reviewer === null ? null : getTendy(roster, loop.reviewer as TendyId),
    "our Reviewer",
    roundLine(loop.round),
  );
};

const isOpenAsk = (tend: Tend, key: string): boolean => {
  const open = tend.asksOpen();
  return open.kind === "asks" && open.asks.some((one) => one.key === key);
};

const isAsked = async (tend: Tend, loop: Loop): Promise<boolean> => {
  if (loop.asking !== null && isOpenAsk(tend, loop.asking)) return true;
  if (loop.pull === null) return false;
  const read = valueOf(
    await tend.call("pr.tender", refOf(loop.pull)),
    "asks",
    flag,
  );
  return read.kind === "value" && read.value;
};

const unasked = (loop: Loop, { line }: Stands): Stands => {
  if (loop.asked) return { step: "our Reviewer", line };
  return {
    step: "Tend",
    line: line === loop.stand?.line ? thenLine(line) : line,
  };
};

const resultOf = async (tend: Tend, loop: Loop): Promise<Result | null> => {
  const read = await resultNow(tend, loop);
  return read.kind === "result" ? read.result : null;
};

const verdictOf = async (tend: Tend, loop: Loop): Promise<Verdict | null> => {
  if (loop.pull === null || loop.handedIn === null) return null;
  if (loop.verdict !== null) return loop.verdict;
  const read = await reviewsOf(tend, loop.reviewKey ?? loop.pull.url);
  if (read.kind !== "value" || read.value === null) return null;
  const own = roundAt(read.value.rounds, loop.handedIn.head, loop.round);
  return own === undefined
    ? null
    : (wordOn(tend, read.value, own, own.revision ?? "")?.review?.verdict ??
        null);
};

const besideOf = (roster: Roster, loop: Loop): readonly Beside[] =>
  [
    !loop.builders.includes(loop.tendy)
      ? { tendy: loop.tendy as TendyId, words: "tends", reached: "tended by" }
      : { tendy: loop.tendy as TendyId, words: "builds", reached: "built by" },
    ...(loop.reviewer === null
      ? []
      : [
          {
            tendy: loop.reviewer as TendyId,
            words: "reviews",
            reached: "reviewed by",
          },
        ]),
  ].filter((one) => getTendy(roster, one.tendy) !== null);

const pullTitle = (
  { owner, repo, number }: Pick<Pull, "owner" | "repo" | "number">,
  title: string | null,
): string =>
  title === null
    ? `${owner}/${repo}#${number}`
    : `${clipped(title, TITLE_WORDS - 1)} #${number}`;

const ticketTitle = (ticket: Pick<Waiting, "key" | "brief">): string =>
  ticketNamed(ticket, (first) => clipped(first, TITLE_WORDS));

const titleOf = ({ pull, assigned, tendy }: Loop): string => {
  if (assigned.kind === "ticket") return ticketTitle(assigned);
  return pull === null ? tendy : pullTitle(pull, pull.title);
};

const OPEN_LEAVES = 2;

const leavesOf = (step: Step): number => {
  if (step === "landed" || step === "closed") return 0;
  return step === "stopped" ? 1 : OPEN_LEAVES;
};

const isOpenStep = (step: Step): boolean => leavesOf(step) === OPEN_LEAVES;

const changeOf = async (
  tend: Tend,
  garden: TendyId,
  loop: Loop,
  own: boolean,
  delayed: boolean,
): Promise<Change> => {
  const [result, verdict] = await Promise.all([
    resultOf(tend, loop),
    verdictOf(tend, loop),
  ]);
  const roster = tend.roster();
  const stood = standsOf(roster, loop, result, verdict);
  const current =
    stood.step === "you" && !(await isAsked(tend, loop))
      ? unasked(loop, stood)
      : stood;
  const line = delayed
    ? "Waiting for GitHub. Retrying next look."
    : current.line;
  const drafted = loop.pull?.draft === true && isOpenStep(current.step);
  const stands = {
    ...current,
    line: drafted ? draftLine(line) : line,
  };
  return {
    garden,
    ticket: ticketKeyOf(loop),
    title: titleOf(loop),
    stands,
    address: loop.pull?.url ?? "",
    leaves: leavesOf(stands.step),
    movedAt: loop.movedAt,
    beside: own ? besideOf(roster, loop) : [],
    waitsOn: [],
    withHead: withHeadNow(
      roster,
      loop,
      current,
      await verdictAt(tend, keyOf(garden, loop.tendy)),
      tend.world.clock.now(),
    ),
  };
};

const STEPPED_BACK_GRACE_MS = LOOK_MS / 2;

const withHeadNow = (
  roster: Roster,
  loop: Loop,
  current: Stands,
  since: number | null,
  now: number,
): boolean => {
  const tendy = getTendy(roster, loop.tendy as TendyId);
  return (
    current.step === worksOn(tendy, loop) &&
    steppedBack(loop) &&
    (since === null || now - since >= STEPPED_BACK_GRACE_MS) &&
    (tendy === null || idle(tendy))
  );
};

const waitingStep = (seen: Observed, asks: boolean): Step => {
  if (asks) return "you";
  return seen.closed !== null ? "stalled" : "waiting";
};

const waitingChange = (
  garden: TendyId,
  waiting: Waiting,
  seen: Observed,
  asks: boolean,
  now: number,
): Change => ({
  garden,
  ticket: waiting.key,
  title: ticketTitle(waiting),
  stands: {
    step: waitingStep(seen, asks),
    line: clipped(standingLine(standingWords(seen.standing, now)), LINE_WORDS),
  },
  address: "",
  leaves: 3,
  movedAt: 0,
  beside: [],
  waitsOn: waiting.waitsOn,
  withHead: false,
});

const changesIn = async (
  tend: Tend,
  garden: TendyId,
  keys: readonly string[],
  own: boolean,
  takes: boolean,
  all: readonly LoopRecord[],
): Promise<readonly Change[]> => {
  const records = all;
  const keyOfLoop = new Map(records.map(({ key, loop }) => [loop, key]));
  const loops = currentOf(
    tend,
    records.map(({ loop }) => loop),
  );
  const waits = (
    await Promise.all(
      keys
        .filter((key) => key.startsWith(waitKeyOf(garden, "")))
        .map((key) => waitingAt(tend, key)),
    )
  ).flatMap((one) => (one === null ? [] : [one]));
  const holders = new Map<string, Loop>();
  const tickets = new Map<string, string>();
  for (const loop of loops) {
    if (loop.pull === null) continue;
    const url = loop.pull.url;
    holders.set(url, loop);
    const key = ticketKeyOf(loop);
    if (key !== null) tickets.set(url, key);
  }
  const direct = await unloopedIn(tend, garden, keys, own, holders);
  const shown = loops.filter(
    (loop) =>
      loop.pull === null ||
      (holders.get(loop.pull.url) === loop && !direct.has(loop.pull.url)),
  );
  const tracked = await Promise.all(
    shown.map((loop) =>
      changeOf(
        tend,
        garden,
        loop,
        own,
        keys.includes(delayKey(keyOfLoop.get(loop)!)),
      ),
    ),
  );
  const now = tend.world.clock.now();
  const states =
    waits.length === 0
      ? new Map<string, Ticket>()
      : await ticketsFrom(tend, loops);
  const waitsBy = new Map(waits.map((one) => [one.key, one] as const));
  const titles = new Map<string, string>();
  for (const { loop } of records)
    if (
      loop.assigned.kind === "ticket" &&
      (!titles.has(loop.assigned.key) || loops.includes(loop))
    )
      titles.set(loop.assigned.key, ticketTitle(loop.assigned));
  for (const one of waits) titles.set(one.key, ticketTitle(one));
  const changes = [
    ...tracked,
    ...waits.map((one) =>
      waitingChange(
        garden,
        one,
        observed(garden, states, waitsBy, one.waitsOn, now, titles),
        one.ask === "open" && isOpenAsk(tend, waitClosedKey(one.key)),
        now,
      ),
    ),
  ];
  for (const change of direct.values())
    if (change !== null) changes.push(change);
  if (takes)
    changes.push(
      ...(await tendedOutside(
        tend,
        garden,
        records.map(({ loop }) => loop),
        new Set(direct.keys()),
      )),
    );
  return changes.map((one) => {
    const ticket = one.ticket ?? tickets.get(one.address) ?? null;
    const title =
      one.ticket === null ? one.title : (titles.get(one.ticket) ?? one.title);
    return { ...one, ticket, title };
  });
};

const IN_REVIEW: { readonly [step in Step]: boolean } = {
  waiting: false,
  "its turn": true,
  "its Builder": false,
  "its Fixer": false,
  "our Reviewer": true,
  checks: true,
  "the review bot": true,
  "people on GitHub": true,
  you: true,
  Tend: true,
  "merge queue": true,
  landed: false,
  closed: false,
  stalled: false,
  stopped: false,
};

const ENDED_TICKETS = 60;

type TicketStands = {
  readonly change: TicketFacts["change"];
  readonly stands: Stands | null;
  readonly url: string | null;
};

const NO_CHANGE: TicketStands = { change: "none", stands: null, url: null };

const ticketStands = (stands: Stands, url: string | null): TicketStands => ({
  change:
    stands.step === "landed"
      ? "merged"
      : IN_REVIEW[stands.step]
        ? "in review"
        : "none",
  stands,
  url,
});

const OWN_STEPS: ReadonlySet<Step> = new Set<Step>([
  "its Builder",
  "its Fixer",
]);

const sentence = (words: string): string | null =>
  words === "" ? null : `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;

const ticketWord = (group: Column, stands: Stands | null): string | null => {
  if (stands === null || (group !== "Ongoing" && group !== "In review"))
    return null;
  return stepWords(stands);
};

const stepWords = ({ step, line }: Stands): string | null => {
  return sentence(
    OWN_STEPS.has(step)
      ? line
      : [step, line].filter((one) => one !== "").join(": "),
  );
};

const ticketRow = (
  id: string,
  title: string,
  facts: TicketFacts,
  { stands, url }: TicketStands,
) => {
  const group = columnOf(facts);
  const tone = TONES[stands?.step ?? "waiting"];
  return {
    id,
    reference: url === null ? null : "View change",
    title,
    end: "",
    word: ticketWord(group, stands),
    tone: group === "Done" || tone === "good" ? "ok" : tone,
    press: null,
    also: null,
    address: url,
    opens: null,
    asks: null,
    group,
    tags: [],
    progress: null,
  };
};

const NEW_TICKET = "New ticket";

const newTicket = (tend: Tend): Promise<Answer> =>
  tend.caller.kind === "person"
    ? tend.draft(BUILDER_ROLE, null, "inside", [
        {
          name: "ticket",
          title: "Ticket",
          statements: BLANK_TICKET,
        },
      ])
    : Promise.resolve(refused("invalid", DRAFT_IT_YOURSELF));

const gardenRow = (
  { id, name }: { readonly id: TendyId; readonly name: string },
  facts: TicketFacts,
  stands: TicketStands,
) => ({ ...ticketRow(id, name, facts, stands), opens: id });

const ticketsShown = async (
  tend: Tend,
  history: "recent" | "all",
): Promise<Json> => {
  const garden = actsFor(tend.caller);
  const keys = await tend.store.keys();
  const all = await recordsAt(tend, gardenIndex(garden));
  const changes = await changesIn(tend, garden, keys, true, true, all);
  const loops = all
    .filter(({ loop }) => loop.garden === garden)
    .map(({ loop }) => loop);
  const roster = tend.roster();
  const isTicket = (tendy: string): boolean =>
    loops.some((loop) => loop.builders.includes(tendy)) ||
    [...roster.entries, ...tend.archived()].some(
      (one) => one.id === tendy && String(one.role) === BUILDER_ROLE,
    );
  const helperOf = (url: string): string | undefined => {
    const holders = loops.filter((loop) => loop.pull?.url === url);
    if (
      holders.some((loop) => loop.builders.length > 0 || isTicket(loop.tendy))
    )
      return undefined;
    return holders[0]?.tendy;
  };
  const ownOf = (tendy: string): readonly Loop[] => {
    const held = loops.filter(
      (loop) => loop.tendy === tendy || loop.builders.includes(tendy),
    );
    return isTicket(tendy)
      ? held
      : held.filter(
          (loop) => loop.pull !== null && helperOf(loop.pull.url) === tendy,
        );
  };
  const hasTicket = (tendy: string): boolean => ownOf(tendy).length > 0;
  const workOf = (tendy: TendyId) => {
    const own = ownOf(tendy);
    const tickets = own.flatMap((loop) => ticketKeyOf(loop) ?? []);
    const urls = own.flatMap((loop) => loop.pull?.url ?? []);
    const all = loops.filter(
      (loop) =>
        own.includes(loop) ||
        (loop.tookOver !== null && tickets.includes(loop.tookOver)) ||
        (loop.pull !== null && urls.includes(loop.pull.url)),
    );
    return { all, tickets, pulls: all.flatMap((loop) => loop.pull ?? []) };
  };
  const standsNow = (tendy: TendyId): TicketStands => {
    const { all, tickets, pulls } = workOf(tendy);
    const merged = pulls.filter((pull) => pull.state === "merged");
    const held = changes.filter(
      (one) =>
        !merged.some((pull) => pull.url === one.address) &&
        (pulls.some((pull) => pull.url === one.address) ||
          (one.ticket !== null && tickets.includes(one.ticket))) &&
        one.beside.some(
          (by) =>
            by.words !== "reviews" &&
            all.some((loop) => loop.tendy === by.tendy),
        ),
    );
    const change =
      held.find((one) => isOpenStep(one.stands.step)) ??
      (merged.length === 0 ? held[0] : undefined);
    if (change !== undefined) {
      const url = change.address || (pulls.at(-1)?.url ?? null);
      const stands = ticketStands(change.stands, url);
      const underReview = all.some(
        (loop) =>
          loop.pull?.url === change.address &&
          loop.handedIn !== null &&
          loop.owes?.head !== loop.handedIn.head &&
          loop.verdict !== "changes",
      );
      return change.stands.step === "stalled" && underReview
        ? { ...stands, change: "in review" }
        : stands;
    }
    const last = merged.at(-1);
    return last === undefined
      ? { ...NO_CHANGE, url: pulls.at(-1)?.url ?? null }
      : ticketStands({ step: "landed", line: "" }, last.url);
  };
  const standing = roster.entries
    .filter(
      (one) =>
        tendyAbove(one) === garden &&
        one.helping === null &&
        (isDraftState(one.state) ||
          String(one.role) === BUILDER_ROLE ||
          hasTicket(one.id)),
    )
    .map((one) => {
      const now = standsNow(one.id);
      const assigned = ownOf(one.id).find(
        (loop) => loop.assigned.kind === "ticket",
      );
      return gardenRow(
        assigned === undefined ? one : { id: one.id, name: titleOf(assigned) },
        {
          garden: isDraftState(one.state) ? "draft" : "begun",
          archived: false,
          change: now.change,
        },
        now,
      );
    });
  const titleOnceEnded = (tendy: TendyId, name: string): string => {
    const own = ownOf(tendy);
    const last = own.find((loop) => loop.pull !== null) ?? own[0];
    return last === undefined ? name : titleOf(last);
  };
  const archived = tend
    .archived()
    .filter((one) => String(one.role) === BUILDER_ROLE || hasTicket(one.id))
    .map(({ id, name, endedAt }) => ({
      id,
      name: titleOnceEnded(id, name),
      at: Date.parse(endedAt),
    }));
  const elsewhere = [...new Set(loops.map((loop) => loop.tendy as TendyId))]
    .filter(
      (tendy) =>
        hasTicket(tendy) &&
        getTendy(roster, tendy) === null &&
        !archived.some((one) => one.id === tendy),
    )
    .map((id) => ({
      id,
      name: titleOnceEnded(id, id),
      at: Math.max(
        ...loops
          .filter((loop) => loop.tendy === id)
          .map((loop) => loop.movedAt),
      ),
    }));
  const ended = [...archived, ...elsewhere]
    .sort((one, other) => other.at - one.at)
    .slice(0, history === "recent" ? ENDED_TICKETS : undefined)
    .map((one) => {
      const last = standsNow(one.id);
      return gardenRow(
        one,
        {
          garden: "begun",
          archived: last.stands === null,
          change: last.change,
        },
        last,
      );
    });
  const waiting = changes
    .filter((one) => one.waitsOn.length > 0 && one.beside.length === 0)
    .map((one) => ({
      ...ticketRow(
        `waits/${one.ticket}`,
        one.title,
        { garden: "draft", archived: false, change: "none" },
        NO_CHANGE,
      ),
      word: one.stands.line,
    }));
  const fresh = {
    ...ticketRow(
      "new",
      NEW_TICKET,
      { garden: "draft", archived: false, change: "none" },
      NO_CHANGE,
    ),
    press: {
      label: NEW_TICKET,
      tool: "build-and-land.newTicket",
      input: {},
      open: [],
      glyph: null,
    },
  };
  return {
    from: "Tickets",
    groups: COLUMNS.map((name) => ({ name, waits: false })),
    items: [fresh, ...waiting, ...standing, ...ended],
  };
};

const reviewedHead = async (
  tend: Tend,
  url: string,
): Promise<string | null> => {
  const read = valueOf(
    await tend.call("review.reviewed", { key: url }),
    "reviewed",
    reviewedCodec,
  );
  if (read.kind !== "value" || read.value === null) return null;
  const last = read.value.rounds.at(-1);
  return last !== undefined &&
    (last.review !== null || alive(tend, read.value.reviewer))
    ? last.head
    : null;
};

const unloopedIn = async (
  tend: Tend,
  garden: TendyId,
  keys: readonly string[],
  own: boolean,
  holders: ReadonlyMap<string, Loop>,
): Promise<ReadonlyMap<string, Change | null>> => {
  const builders = tend
    .roster()
    .entries.filter(
      (one) =>
        one.parent === garden &&
        String(one.role) === BUILDER_ROLE &&
        !keys.includes(keyOf(garden, one.id)),
    );
  if (builders.length === 0) return new Map();
  const handed = await Promise.all(
    builders.map(async (one) => {
      const answer = await tend.call("build.handedIn", { of: one.id });
      const pull = valueOf(answer, "pull", nullable(text));
      const result = valueOf(answer, "result", handedInCodec);
      if (
        pull.kind !== "value" ||
        pull.value === null ||
        result.kind !== "value" ||
        result.value?.kind !== "handedIn"
      )
        return null;
      const match =
        /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)$/.exec(
          pull.value,
        );
      const tracked =
        match === null
          ? null
          : await pullRecord(tend, {
              owner: match[1]!,
              repo: match[2]!,
              number: Number(match[3]),
            });
      const building =
        tracked === null ? await recordsAt(tend, tendyIndex(one.id)) : [];
      const heldElsewhere =
        tracked !== null ||
        (
          await Promise.all(building.map(({ loop }) => ownPullOf(tend, loop)))
        ).includes(pull.value);
      if (heldElsewhere && !holders.has(pull.value)) return null;
      const held = holders.get(pull.value);
      if (
        held !== undefined &&
        (alive(tend, held.tendy) || held.handedIn?.head === result.value.head)
      )
        return null;
      return { one, url: pull.value, head: result.value.head };
    }),
  );
  const pulled = handed.filter((one) => one !== null);
  const urls = [...new Set(pulled.map(({ url }) => url))];
  const tended = new Map(
    urls.length === 0
      ? []
      : (await tendingsOf(tend)).map((one) => [one.link, one] as const),
  );
  const changes = await Promise.all(
    urls.map(async (url): Promise<[string, Change | null]> => {
      const covered = await reviewedHead(tend, url);
      const by = pulled
        .filter((one) => one.url === url && one.head !== covered)
        .map(({ one }) => one);
      if (by.length === 0) return [url, null];
      const tending = tended.get(url);
      const beside = own
        ? by.map((one) => ({
            tendy: one.id,
            words: "builds",
            reached: "built by",
          }))
        : [];
      return [
        url,
        {
          garden,
          ticket: null,
          title:
            tending?.title == null
              ? by[0]!.name
              : pullTitle(tending, tending.title),
          stands: { step: "stalled", line: UNLOOPED_LINE },
          address: url,
          leaves: OPEN_LEAVES,
          movedAt: 0,
          beside,
          waitsOn: [],
          withHead: false,
        },
      ];
    }),
  );
  return new Map(changes);
};

type Tending = {
  readonly needsReview: boolean;
  readonly tendy: string;
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly link: string;
  readonly fork: boolean | null;
  readonly title: string | null;
};

const tendingsCodec = list(
  shape<Tending>({
    needsReview: flag,
    tendy: text,
    owner: text,
    repo: text,
    number: whole,
    link: text,
    fork: nullable(flag),
    title: nullable(text),
  }),
);

const tendingsOf = async (tend: Tend): Promise<readonly Tending[]> => {
  const read = valueOf(
    await tend.call("pr.tendings", {}),
    "tendings",
    tendingsCodec,
  );
  return read.kind === "value" ? read.value : [];
};

const ownPullOf = async (tend: Tend, loop: Loop): Promise<string | null> => {
  if (loop.pull !== null) return loop.pull.url;
  if (loop.assigned.kind === "taken") return null;
  const read = valueOf(
    await tend.call("build.handedIn", { of: loop.tendy }),
    "pull",
    nullable(text),
  );
  return read.kind === "value" ? read.value : null;
};

const uncovered = async (
  tend: Tend,
  loops: readonly Loop[],
  below: readonly Tending[],
): Promise<readonly Tending[]> => {
  const covered = new Set(
    await Promise.all(loops.map((loop) => ownPullOf(tend, loop))),
  );
  return (
    await Promise.all(
      below.map(async (one) => {
        if (covered.has(one.link)) return [];
        const record = await pullRecord(tend, one);
        if (
          record?.loop.pull?.state === "open" ||
          record?.loop.pull?.state === "queued"
        )
          return [];
        const building = await recordsAt(tend, tendyIndex(one.tendy));
        const pulls = await Promise.all(
          building
            .filter(({ loop }) => loop.pull === null)
            .map(({ loop }) => ownPullOf(tend, loop)),
        );
        return pulls.includes(one.link) ? [] : [one];
      }),
    )
  ).flat();
};

const tendedOutside = async (
  tend: Tend,
  garden: TendyId,
  loops: readonly Loop[],
  direct: ReadonlySet<string>,
): Promise<readonly Change[]> => {
  const roster = tend.roster();
  const below = (await tendingsOf(tend)).filter(
    (one) =>
      getTendy(roster, one.tendy as TendyId)?.parent === garden &&
      !direct.has(one.link),
  );
  return (await uncovered(tend, loops, below)).map((one) => ({
    garden,
    ticket: null,
    title: pullTitle(one, one.title),
    stands: {
      step: "stalled",
      line: one.fork === true ? FORKED_OUTSIDE_LINE : TENDED_OUTSIDE_LINE,
    },
    address: one.link,
    leaves: OPEN_LEAVES,
    movedAt: 0,
    beside: [
      { tendy: one.tendy as TendyId, words: "tends", reached: "tended by" },
    ],
    waitsOn: [],
    withHead: false,
  }));
};

const isOpen = (change: Change): boolean => change.leaves === OPEN_LEAVES;

const leftOutOf = (changes: readonly Change[]): readonly Change[] => {
  const order = [...changes].sort(
    (one, other) =>
      one.leaves - other.leaves ||
      (isOpen(one) ? other.movedAt - one.movedAt : one.movedAt - other.movedAt),
  );
  const besides = new Map<TendyId, number>();
  for (const one of changes)
    for (const by of one.beside)
      besides.set(by.tendy, (besides.get(by.tendy) ?? 0) + 1);
  let size = changes.length + besides.size;
  const out: Change[] = [];
  for (const one of order) {
    if (size <= MOST_NODES) break;
    out.push(one);
    size -= 1;
    for (const by of one.beside) {
      const left = besides.get(by.tendy)! - 1;
      besides.set(by.tendy, left);
      if (left === 0) size -= 1;
    }
  }
  return out;
};

const workBelow = async (tend: Tend, reading: TendyId) => {
  const roster = tend.roster();
  const gardens = [
    reading,
    ...treeBelow(roster, reading).map((entry) => entry.id),
  ];
  const keys = await tend.store.keys();
  const records = await allLoops(tend);
  const byGarden = new Map<string, LoopRecord[]>();
  for (const record of records) {
    const own = byGarden.get(record.loop.garden) ?? [];
    own.push(record);
    byGarden.set(record.loop.garden, own);
  }
  const all = (
    await Promise.all(
      gardens.map((garden) =>
        changesIn(
          tend,
          garden,
          keys,
          garden === reading,
          garden === reading || takesIn(tend, garden),
          byGarden.get(garden) ?? [],
        ),
      ),
    )
  ).flat();
  return { all, gardens, roster };
};

type WorkBelow = Awaited<ReturnType<typeof workBelow>>;
const progressGroups = [
  "Needs you",
  "Stalled",
  "In progress",
  "Merged",
  "Closed",
] as const;
const groupOf = ({
  stands: { step },
}: Change): (typeof progressGroups)[number] => {
  if (step === "you") return "Needs you";
  if (step === "stalled" || step === "stopped") return "Stalled";
  if (step === "landed") return "Merged";
  if (step === "closed") return "Closed";
  return "In progress";
};

const countsOf = (all: readonly Change[]) =>
  Object.fromEntries(
    progressGroups.map((group) => [
      group,
      all.filter((one) => groupOf(one) === group).length,
    ]),
  );

const progressOf = ({ all, roster }: WorkBelow): Json => ({
  from: "Build and land",
  groups: progressGroups.map((name) => ({ name, waits: name === "Needs you" })),
  items: all.map((one) => {
    const { step, line } = one.stands;
    const group = groupOf(one);
    const tone = TONES[step];
    const garden = gardenCalled(getTendy(roster, one.garden)!);
    const decision = group === "Needs you";
    const ticket = one.ticket === one.title ? null : one.ticket;
    return {
      id: JSON.stringify([one.garden, one.address || one.ticket || one.title]),
      opens: decision ? one.garden : null,
      reference: decision && one.address ? "GitHub" : ticket,
      title: one.title,
      address: one.address || null,
      end: "",
      group,
      word: group === "In progress" ? stepWords(one.stands) : sentence(line),
      tone: tone === "good" ? "ok" : tone,
      tags: [
        { word: garden, tone: "plain" },
        ...(decision && ticket && one.address && ticket !== garden
          ? [{ word: ticket, tone: "plain" }]
          : []),
      ],
      progress: null,
    };
  }),
});

const flowOf = ({ all, gardens, roster }: WorkBelow): Json => {
  const out = leftOutOf(all);
  const kept = all.filter((one) => !out.includes(one));
  const ids = new Map(kept.map((one, at) => [one, `w${at + 1}`] as const));
  const lanes = new Map(
    gardens.map(
      (garden) =>
        [
          garden,
          clipped(gardenCalled(getTendy(roster, garden)!), LANE_WORDS),
        ] as const,
    ),
  );
  const tickets = new Map(
    kept.flatMap((one) =>
      one.ticket === null
        ? []
        : [[`${one.garden}/${one.ticket}`, ids.get(one)!] as const],
    ),
  );
  const drawn = new Set<TendyId>();
  const nodes = kept.flatMap((one): readonly Json[] => [
    [
      ids.get(one)!,
      clipped(one.title, TITLE_WORDS),
      clipped(one.stands.line, LINE_WORDS),
      [one.stands.step, TONES[one.stands.step]],
      lanes.get(one.garden)!,
      one.address,
    ],
    ...one.beside.flatMap((by) => {
      if (drawn.has(by.tendy)) return [];
      drawn.add(by.tendy);
      return [["tendy", by.tendy, lanes.get(one.garden)!]];
    }),
  ]);
  const edges = kept.flatMap((one): readonly Json[] => [
    ...one.beside.map((by) => [by.tendy, ids.get(one)!, by.words, by.reached]),
    ...one.waitsOn.flatMap((on) => {
      const to = tickets.get(`${one.garden}/${on}`);
      return to === undefined
        ? []
        : [[ids.get(one)!, to, "waits on", "waited on by"]];
    }),
  ]);
  return {
    name:
      out.length === 0
        ? FLOW_NAME
        : leftOutName(out.length, out.filter(isOpen).length),
    none: NOTHING_STARTED,
    nodes,
    edges: edges.slice(0, MOST_EDGES),
  };
};

const gardenOfKey = (key: string): string => {
  const [first, second] = key.split("/");
  return first === "close" ||
    first === "wait" ||
    first === "flow" ||
    first === "delayed" ||
    first === "lands" ||
    first === "verdict" ||
    first === "last"
    ? (second ?? "")
    : (first ?? "");
};

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const unkept = () =>
    new Error(
      "Build and land could not keep its cleanup when the garden ended",
    );
  if (!(await joinLegacy(tend))) throw unkept();
  const keys = await recordKeys(tend, gardenIndex(tendy));
  for (const key of keys) {
    await inTurn(watchedOf(tend).turns, key, async () => {
      const loop = await loopAt(tend, key);
      if (loop === null || loop.garden !== tendy) return;
      if (loop.pull !== null) {
        let reviewer = loop.reviewer;
        let assignedTerms: string | null | undefined;
        if (
          reviewer === null &&
          loop.reviewKey !== null &&
          loop.handedIn !== null
        ) {
          const read = await reviewsOf(tend, loop.reviewKey);
          if (read.kind !== "value")
            throw new Error(
              read.kind === "refused"
                ? read.refusal.why
                : noRoundWords(loop.handedIn.head, loop.round),
            );
          const newest = read.value?.rounds.at(-1);
          if (
            newest?.head === loop.handedIn.head &&
            newest.round === loop.round
          ) {
            reviewer = read.value!.reviewer;
            assignedTerms = newest.revision;
          }
        }
        const ended = await tend.call("pr.endReview", {
          ...refOf(loop.pull),
          branch: loop.handedIn?.branch ?? null,
          head: loop.handedIn?.head ?? null,
          round: loop.round,
          by: reviewer,
          ...(assignedTerms === undefined ? {} : { assignedTerms }),
        });
        if (ended.kind === "refused") throw new Error(ended.refusal.why);
      }
      const saved = await writeRecords(tend, (stored) => {
        if (loopIn(stored.get(key), NOTHING_SEEN)?.garden !== tendy)
          return new Map();
        return new Map([
          [key, null],
          [lastKeyOf(key), null],
          [delayKey(key), null],
          [verdictKeyOf(key), null],
        ]);
      });
      if (saved.kind !== "written") throw unkept();
    });
  }
  const carried = await recordKeys(tend, tendyIndex(tendy));
  const saved = await writeRecords(tend, (stored) => {
    const writes = new Map<string, Json | null>();
    for (const key of carried) {
      const loop = loopIn(stored.get(key), NOTHING_SEEN);
      if (loop?.tendy === tendy)
        writes.set(key, keptOf({ ...loop, movedAt: tend.world.clock.now() }));
    }
    for (const key of stored.keys()) {
      if (key.startsWith("records/") || gardenOfKey(key) !== tendy) continue;
      const recordKey = /^(last|delayed|verdict)\//.test(key)
        ? key.slice(key.indexOf("/") + 1)
        : key;
      const owner = loopIn(stored.get(recordKey), NOTHING_SEEN);
      if (owner === null) writes.set(key, null);
    }
    return writes;
  });
  if (saved.kind !== "written") throw unkept();
};

export default defineToolkit({
  id: "build-and-land",
  name: "Build and land",
  jobs: [],
  needs:
    "Carried by the head of a garden with build, review, pr and github; the garden needs a repository on GitHub and Listeners on.",
  settings: [],
  secrets: [],
  tools: {
    start: {
      says: START_SAYS,
      input: {
        brief: "string",
        key: {
          type: "string",
          description:
            "Names this Builder's work, yours alone: another ticket takes another key. Until the ticket's Builder starts, another brief under its key replaces the one kept; once it started, another brief is refused.",
        },
        waitsOn: { type: "array", items: "string" },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        landsFrom(
          tend,
          ticketTitle(input),
          await start(tend, String(input.key), input.brief, input.waitsOn),
        ),
    },
    drop: {
      says: DROP_SAYS,
      input: { key: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        landsAfterDrop(tend, await drop(tend, input.key)),
    },
    take: {
      says: TAKE_SAYS,
      input: {
        tendy: "string",
        owner: "string",
        repo: "string",
        number: "number",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        landsFrom(
          tend,
          `${input.owner}/${input.repo}#${input.number}`,
          await takeTurn(tend, input),
        ),
    },
    garden: {
      says: "The garden that holds the one record of a pull request, or null.",
      input: { owner: "string", repo: "string", number: "number" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) => {
        const record = await pullRecord(tend, input);
        return done("garden", record?.loop.garden ?? null);
      },
    },
    retryLanding: {
      says: "The person's answer to a refused merge. Try that version again after the normal checks. This does not waive any requirement.",
      input: {
        owner: "string",
        repo: "string",
        number: "number",
        head: "string",
        revision: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: retryLanding,
    },
    reviewAgain: {
      says: REVIEW_AGAIN_SAYS,
      input: { tendy: "string", head: "string", round: "number" },
      onlyReads: false,
      calledBy: "anyone",
      call: reviewAgain,
    },
    ticketRows: {
      says: "Reads this garden's ticket board with all its ended gardens, not just the most recent ones.",
      input: {},
      onlyReads: true,
      calledBy: "any-toolkit",
      call: async (tend) => done("tickets", await ticketsShown(tend, "all")),
    },
    newTicket: {
      says: NEW_TICKET_SAYS,
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: newTicket,
    },
    flow: {
      says: FLOW_SAYS,
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const head = callerOf(tend);
        if (head === null) return NOT_A_TENDY;
        const work = await workBelow(tend, head);
        return withLanding(
          tend,
          doneAll({ flow: flowOf(work), progress: countsOf(work.all) }),
        );
      },
    },
  },
  listens: [
    {
      id: "look",
      every: LOOK_MS,
      when: recordsOf,
      then: (tend: Tend, look: Look) =>
        inTurn(watchedOf(tend).turns, `look/${actsFor(tend.caller)}`, () =>
          looked(tend, look),
        ),
    },
    {
      id: "news",
      every: NEWS_MS,
      when: newsOf,
      then: (tend: Tend, news: readonly News[]) =>
        inTurn(watchedOf(tend).turns, `look/${actsFor(tend.caller)}`, () =>
          newsThen(tend, news),
        ),
    },
  ],
  words: {},
  publishes: {
    flow: {
      shape: "graph",
      every: FLOW_EVERY_MS,
      params: [],
      read: async (tend) => flowOf(await workBelow(tend, tend.caller.garden)),
    },
    progress: {
      shape: "list",
      every: FLOW_EVERY_MS,
      params: [],
      read: async (tend) =>
        progressOf(await workBelow(tend, tend.caller.garden)),
    },
    tickets: {
      shape: "list",
      every: FLOW_EVERY_MS,
      params: [],
      read: async (tend) => ticketsShown(tend, "recent"),
    },
  },
  base: false,
  supervises: null,
  skills: [
    {
      name: PLAN_TO_BUILDERS,
      description: PLAN_TO_BUILDERS_WHEN,
      body: PLAN_TO_BUILDERS_BODY,
    },
  ],
  components: {
    flow: [
      { id: "flow", title: null, component: "bound-graph", source: own(FLOW) },
    ],
    progress: [
      {
        id: "progress",
        title: "Progress",
        component: "bound-columns",
        source: own(PROGRESS),
      },
    ],
    tickets: [
      {
        id: "tickets",
        title: "Tickets",
        component: "bound-gardens",
        source: own(TICKETS),
      },
    ],
    head: {
      params: [],
      regions: [
        {
          id: "flow",
          title: null,
          component: "bound-graph",
          source: own("build-and-land.flow"),
        },
        {
          id: "canvas",
          title: null,
          component: "canvas",
          source: own("garden.canvas"),
        },
        ...BOARD_CALL_REGIONS,
        {
          id: "conversation",
          title: null,
          component: "conversation",
          source: own("garden.conversation"),
        },
      ],
      template: HEAD,
    },
  },
  results: [],
  ended,
});
