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
  factKey,
  filledSince,
  flag,
  gardenCalled,
  getTendy,
  list,
  loopThrough,
  loopWords,
  nullable,
  outcomeOf,
  own,
  quoted,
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
  type Standing,
  type Ending,
  type Json,
  type Outcome,
  type Region,
  type Roster,
  type RosterEntry,
  type Tend,
  type TendyId,
  type Trouble,
} from "tend";

import { resultCodec, type Result } from "../build/index";
import {
  viewFacts,
  mention,
  shape,
  type Mergeable,
  type PrFacts,
} from "../github/facts";
import { standingChangeRequests } from "../pr/gates";
import { byPerson } from "../pr/hands";
import { isProtected } from "../pr/outvoted";
import { rulingsOf, type Rulings } from "../pr/rulings";
import { githubSaidNo } from "../pr/landing";
import {
  changeAt,
  FORKED_PULL,
  gardenRepository,
  handToTender,
  READ_PULL,
  readingAtHead,
} from "../pr/reviewing";
import { clipped } from "../pr/train-graph";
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
import {
  CI_FAILING,
  CI_WAITING,
  ADR_HELD_WHY,
  adrMergesItself,
  ADR_READY_WHY,
  adrAskKey,
  adrMergeTrouble,
  BACK_TO_DRAFT,
  builderEndedKey,
  builderEndedTrouble,
  CLOSED_LINE,
  DEQUEUED,
  DROP_SAYS,
  MERGE_ADR_SAYS,
  droppedWhy,
  ENDED_LINE,
  resumedWhy,
  FLOW_NAME,
  FLOW_PROPOSED,
  FLOW_SAYS,
  GITHUB_HOLDS_WHY,
  githubHeldLetter,
  githubHeldLine,
  githubNoReason,
  HANDED_BACK_WHY,
  pullEndedWhy,
  HANDED_IN_AGAIN_WHY,
  HEAD_MOVED_WHY,
  idleLine,
  landedLetter,
  noReviewerLetter,
  noReviewerLine,
  FORKED_OUTSIDE_LINE,
  TENDED_OUTSIDE_LINE,
  UNLOOPED_LINE,
  landsByYouTrouble,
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
  reviewDirection,
  PROOF_JUDGED,
  proofKey,
  proofLetter,
  roundsKey,
  MERGE_SAYS,
  REVIEW_AGAIN_SAYS,
  START_SAYS,
  startedWhy,
  startingWords,
  STILL_DRAFT,
  TAKE_SAYS,
  tendedNowWhy,
  unknownWaitWords,
  waitClosedKey,
  waitClosedTrouble,
  waitedOnWords,
  standingLine,
  cannotLandWords,
  landsWords,
  type HeldOn,
  type Unlanded,
} from "./words";

export {
  adrAskKey,
  BACK_TO_DRAFT,
  builderEndedKey,
  builderEndedTrouble,
  CLOSED_LINE,
  DEQUEUED,
  ENDED_LINE,
  FLOW_NAME,
  FLOW_SAYS,
  githubNoReason,
  landedLetter,
  landsByYouTrouble,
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
  STILL_DRAFT,
  FORKED_OUTSIDE_LINE,
  TENDED_OUTSIDE_LINE,
  unknownWaitWords,
  waitClosedTrouble,
  waitedOnWords,
} from "./words";

export const LOOK_MS = 120_000;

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
};

type Handed = { readonly branch: string; readonly head: string };

type Loop = {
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
  readonly held: Held | null;
  readonly adr: Adr | null;
  readonly ciWait: CiWait | null;
  readonly movedAt: number;
};

/** The proof a head still owes before its Reviewer reads it. */
type Owes = {
  readonly head: string;
  readonly named: boolean;
  readonly what: readonly string[];
};

type Stuck = { readonly head: string; readonly why: string };

type Held = HeldOn & {
  readonly head: string;
  readonly why: readonly string[];
  readonly told: boolean;
};

const HELD_SINCE: HeldOn = {
  changes: [],
  waiting: [],
  unknown: false,
  unapproved: false,
  adr: false,
};

type Adr = { readonly head: string; readonly offered: boolean };

type CiWait = { readonly head: string; readonly failing: boolean };

const pullCodec = struct<Pull>({
  owner: text,
  repo: text,
  number: whole,
  url: text,
  state: oneOf<State>(STATES),
});

const loopCodec = filledSince(
  {
    tookOver: null,
    reviewKey: null,
    askedAt: null,
    toldAt: null,
    toldWhy: null,
    readiedAt: null,
    handedBackAt: null,
    stuck: null,
    owes: null,
    held: null,
    adr: null,
    ciWait: null,
  },
  struct<Loop>({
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
    owes: nullable(struct<Owes>({ head: text, named: flag, what: list(text) })),
    held: nullable(
      filledSince(
        HELD_SINCE,
        struct<Held>({
          head: text,
          why: list(text),
          told: flag,
          changes: list(text),
          waiting: list(text),
          unknown: flag,
          unapproved: flag,
          adr: flag,
        }),
      ),
    ),
    adr: nullable(struct<Adr>({ head: text, offered: flag })),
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
  readonly ci: string | null;
  readonly mergeQueue: boolean;
  readonly queuePosition: number | null;
};

const factsCodec = shape<Facts>({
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
  ci: nullable(text),
  mergeQueue: flag,
  queuePosition: nullable(whole),
});

type Gate = {
  readonly gate: string;
  readonly passes: boolean;
  readonly why: string;
};

const gatesCodec = list(shape<Gate>({ gate: text, passes: flag, why: text }));

type Reviewers = {
  readonly changes: readonly string[];
  readonly waiting: readonly string[];
};

const reviewersCodec = shape<Reviewers>({
  changes: list(text),
  waiting: list(text),
});

type Blocking = {
  readonly by: string;
  readonly ends: string;
  readonly byThePerson: boolean;
  readonly keepsDraft: boolean;
};

const blockingCodec = list(
  shape<Blocking>({
    by: text,
    ends: text,
    byThePerson: flag,
    keepsDraft: flag,
  }),
);

const membersCodec = list(shape<{ readonly link: string }>({ link: text }));

type Row = {
  readonly number: number;
  readonly url: string;
  readonly headRef: string;
};

const rowsCodec = list(shape<Row>({ number: whole, url: text, headRef: text }));

const LOOKED: Answer = done("looked", true);

const NOT_A_TENDY = refused(
  "denied",
  "Build and land is run by the head of a garden, a Tendy",
);

const KEPT_NOTHING = refused(
  "unreachable",
  "Build and land could not keep what it did, so nothing changed: call it again",
);

const FLOW = "build-and-land.flow";

const showsFlow = (regions: readonly Region[]): boolean =>
  regions.some(
    (region) =>
      region.component === FLOW ||
      ("source" in region && region.source.name === FLOW),
  );

const proposedKey = (head: TendyId): string => `flow/${head}`;

const placeFlow = async (tend: Tend, head: TendyId): Promise<void> => {
  const board = tend.board(head);
  if (
    board.kind !== "board" ||
    showsFlow(board.shown) ||
    (await tend.store.get(proposedKey(head))) !== null
  )
    return;
  const proposed = await tend.propose({
    kind: "add",
    region: {
      id: "flow",
      title: FLOW_PROPOSED,
      component: ComponentId.spelled(FLOW),
    },
  });
  if (proposed.kind === "done")
    await tend.store.put(proposedKey(head), "proposed");
};

const keyOf = (head: TendyId, tendy: string): string => `${head}/${tendy}`;

const takenKeyOf = (head: TendyId, tendy: string, pull: Pull): string =>
  `${keyOf(head, tendy)}/${pull.owner}/${pull.repo}/${pull.number}`;

const recordOf = (key: string): string => key.slice(key.indexOf("/") + 1);

const ofTendy = (key: string, head: TendyId, tendy: string): boolean =>
  key === keyOf(head, tendy) || key.startsWith(`${keyOf(head, tendy)}/`);

const loopIn = (raw: Json | null): Loop | null => {
  const read = decodeWith(loopCodec, raw);
  return read.kind === "decoded" ? read.value : null;
};

const loopAt = async (tend: Tend, key: string): Promise<Loop | null> =>
  loopIn(await tend.store.get(key));

const written = async (tend: Tend, key: string, loop: Loop): Promise<Answer> =>
  (
    await tend.store.put(key, {
      ...loop,
      movedAt: tend.world.clock.now(),
    } as unknown as Json)
  ).kind === "written"
    ? LOOKED
    : KEPT_NOTHING;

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

const pullOf = async (
  tend: Tend,
  loop: Loop,
  hand: Hand | null,
): Promise<{ readonly kind: "pull"; readonly pull: Pull | null } | Answer> => {
  if (loop.pull !== null || hand === null)
    return { kind: "pull", pull: loop.pull };
  const where = await whereOf(tend);
  if (where.kind !== "where") return where;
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
  readonly named: boolean;
  readonly owes: readonly string[];
  readonly words: string;
  readonly reviewed: boolean;
  readonly current: boolean;
};

const agreedCodec = shape<Agreed>({
  named: flag,
  owes: list(text),
  words: text,
  reviewed: flag,
  current: flag,
});

const changeRef = (pull: Pull, hand: Handed) => ({
  owner: pull.owner,
  repo: pull.repo,
  branch: hand.branch,
  head: hand.head,
});

const agreedAt = async (
  tend: Tend,
  pull: Pull,
  hand: Handed,
): Promise<{ readonly kind: "agreed"; readonly agreed: Agreed } | Answer> => {
  const answer = await tend.call("pr.agreed", changeRef(pull, hand));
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
): Promise<Answer> =>
  tend.call("pr.ourReview", {
    ...changeRef(pull, hand),
    round: Math.max(round, 1),
    by,
    kind,
  });

// A Reviewer reads the proof with the change, so it starts once what the change shows is in at that head.
const proofOwed = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  hand: Hand,
  { named, owes: what }: Agreed,
): Promise<Answer> => {
  const owes: Owes = { head: hand.head, named, what };
  if (JSON.stringify(loop.owes) === JSON.stringify(owes)) return LOOKED;
  const told = await tend.assign(
    loop.tendy as TendyId,
    proofLetter(pull.url, hand.head, named, what),
    {
      key: proofKey(pull.url),
      generation: JSON.stringify(owes),
      quiet: false,
    },
  );
  return told.kind === "refused"
    ? told
    : written(tend, key, { ...loop, pull, owes });
};

const reviewerFor = async (
  tend: Tend,
  loop: Loop,
  key: string,
  pull: Pull,
  facts: Facts,
  hand: Hand,
  discussion: string,
  agreement: string,
): Promise<Answer> => {
  const focus = hand.round > STEP_BACK_AFTER ? STEP_BACK : "";
  if (facts.fork) return refused("denied", FORKED_PULL);
  const where = await whereOf(tend);
  if (where.kind !== "where") return where;
  const reads = readingAtHead(pull, {
    head: hand.head,
    baseRef: facts.baseRef,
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
    against: [
      againstOf(loop.assigned, pull),
      agreement === "" ? "" : `${PROOF_JUDGED}\n${quoted(agreement)}`,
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

const reviewing = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  facts: Facts,
  hand: Hand,
  builds: boolean,
): Promise<Answer> => {
  const agreement = await agreedAt(tend, pull, hand);
  if (agreement.kind !== "agreed") return agreement;
  const { agreed } = agreement;
  if (!facts.fork && (!agreed.named || agreed.owes.length > 0))
    return proofOwed(tend, key, loop, pull, hand, agreed);
  let current = facts;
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
  const asked = await tellsReview(
    tend,
    pull,
    hand,
    hand.round,
    loop.reviewer,
    "asked",
  );
  if (asked.kind !== "done") return asked;
  if (loop.owes !== null)
    await tend.settled(loop.tendy as TendyId, proofKey(pull.url));
  const assignment = await reviewerFor(
    tend,
    loop,
    reviewKey,
    pull,
    current,
    hand,
    discussion,
    agreed.words,
  );
  if (assignment.kind === "refused" && !unreached(assignment))
    return stuckOn(tend, key, { ...loop, pull }, hand.head, assignment);
  const reviewer = valueOf(assignment, "reviewer", text);
  if (reviewer.kind !== "value") return reviewer;
  return written(tend, key, {
    ...loop,
    reviewer: reviewer.value,
    reviewKey,
    warned: null,
    stuck: null,
    owes: null,
  });
};

const lasting = (
  refusal: Extract<Answer, { readonly kind: "refused" }>,
): boolean =>
  refusal.refusal.kind.kind === "denied" ||
  refusal.refusal.kind.kind === "gone";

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
  const loop: Loop = { ...was, reviewer: null, reviewKey: null };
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
  const review = reviewAt(read.value?.rounds ?? [], handed.head, loop.round);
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
  return sent.kind === "done" ? { kind: "loop", loop: after } : sent;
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
  const gone: Loop = asksOfGone(key, was) ? { ...was, asking: null } : was;
  const stale = asksAdr(gone.asking, pull)
    ? await askClosed(tend, gone.asking!, HEAD_MOVED_WHY)
    : LOOKED;
  if (stale.kind !== "done") return stale;
  const loop: Loop = asksAdr(gone.asking, pull)
    ? { ...gone, asking: null }
    : gone;
  const handed: Loop = {
    ...loop,
    pull,
    handedIn: { branch: hand.branch, head: hand.head },
    round: hand.round,
    verdict: null,
    held: null,
  };
  return reviewing(tend, key, handed, pull, facts, hand, builds);
};

const asksAdr = (asking: string | null, pull: Pull): boolean =>
  asking !== null &&
  asking.startsWith(adrAskKey(pull.owner, pull.repo, pull.number, ""));

const asksAboutLanding = (asking: string | null, pull: Pull): boolean =>
  asking !== null &&
  (asking.startsWith(`lands-by-you-${pull.number}-`) ||
    asking.startsWith(builderEndedKey(pull.number, "")) ||
    asksAdr(asking, pull));

const landingAskClosed = async (
  tend: Tend,
  loop: Loop,
  pull: Pull,
  why: string,
): Promise<{ readonly kind: "loop"; readonly loop: Loop } | Answer> => {
  if (!asksAboutLanding(loop.asking, pull)) return { kind: "loop", loop };
  // An answer can arrive while GitHub is being read. Let the next look
  // consume it instead of recording a withdrawal over the person's answer.
  if (asksAdr(loop.asking, pull) && answered(tend, loop.asking!)) return LOOKED;
  const closed = await askClosed(tend, loop.asking!, why);
  return closed.kind === "refused"
    ? closed
    : {
        kind: "loop",
        loop: { ...loop, asking: null, askedAt: null, adr: null },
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
    ? sendAfterChange(tend, head, key, was, after, landedLetter(pull.url))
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

const changeLoop = async (
  tend: Tend,
  key: string,
  before: Loop,
  after: Loop,
): Promise<"changed" | "moved" | "unkept"> => {
  let changed = false;
  const kept = await tend.store.update(key, (raw) => {
    const now = loopIn(raw);
    if (
      now === null ||
      now.round !== before.round ||
      now.handedIn?.head !== before.handedIn?.head ||
      now.pull?.state !== before.pull?.state ||
      now.pull?.url !== before.pull?.url ||
      now.asking !== before.asking ||
      now.verdict !== before.verdict
    )
      return raw;
    changed = true;
    return {
      ...now,
      verdict: after.verdict,
      assigned: after.assigned,
      pull: after.pull,
      asking: after.asking,
      askedAt: after.askedAt,
      adr: after.adr,
      movedAt: tend.world.clock.now(),
    } as unknown as Json;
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

const reviewAt = (rounds: Rounds, head: string, round: number): Review | null =>
  rounds.find((one) => one.head === head && one.round === round)?.review ??
  null;

const judged = async (
  tend: Tend,
  head: TendyId,
  key: string,
  loop: Loop,
  pull: Pull,
  handed: Handed,
  builds: boolean,
): Promise<Answer> => {
  const read = valueOf(
    await tend.call("review.reviewed", { key: loop.reviewKey ?? pull.url }),
    "reviewed",
    reviewedCodec,
  );
  if (read.kind !== "value") return read;
  const review = reviewAt(read.value?.rounds ?? [], handed.head, loop.round);
  if (
    review === null &&
    (loop.reviewer === null ||
      alive(tend, loop.reviewer) ||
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
  );
  if (kept.kind !== "done") return kept;
  const after = afterVerdict(loop, review, builds);
  if (loop.round > STEP_BACK_AFTER && review.verdict === "changes") {
    const blockers = findingLines(review.findings);
    return sendAfterChange(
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
  }
  const answer = await acted(tend, loop, pull, handed, review, builds);
  return answer.kind === "refused" ? answer : written(tend, key, after);
};

const unreached = (answer: Answer): boolean =>
  answer.kind === "refused" && answer.refusal.kind.kind === "unreachable";

const personsReasons = (
  gates: readonly Gate[],
  blocked: readonly Blocking[],
): readonly string[] => [
  ...gates
    .filter((one) => one.gate === "notAdr" && !one.passes)
    .map((one) => one.why),
  ...blocked
    .filter((one) => one.byThePerson)
    .map((one) => `waits for ${one.by}, until ${one.ends}`),
];

const asking = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  { head: at, title }: Facts,
  reasons: readonly string[],
): Promise<Answer> => {
  const trouble = landsByYouTrouble(
    { ...pull, title },
    at,
    reasons,
    tend.world.clock.now(),
  );
  const up = await raised(tend, trouble);
  if (up.kind === "refused") return up;
  return written(tend, key, { ...loop, askedAt: at, asking: trouble.key });
};

const askedOnce = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  facts: Facts,
  reasons: readonly string[],
): Promise<Answer> =>
  loop.askedAt === facts.head
    ? LOOKED
    : asking(tend, key, loop, pull, facts, reasons);

const refusedMerge = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  facts: Facts,
  why: string,
): Promise<Answer> => {
  const told = await tend.mail(
    loop.tendy as TendyId,
    notMergedLetter(pull.url, facts.head, why),
  );
  if (told.kind === "refused") return told;
  return asking(
    tend,
    key,
    { ...loop, pull, toldAt: facts.head, toldWhy: why, adr: null },
    pull,
    facts,
    [githubNoReason(why)],
  );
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
    how: "squash",
    head: facts.head,
    adr: false,
    expectedTender: null,
  } as Json);
  const said = githubSaidNo(merged);
  if (said !== null) return refusedMerge(tend, key, loop, pull, facts, said);
  if (merged.kind === "refused") return unreached(merged) ? merged : LOOKED;
  if (merged.kind !== "done") return merged;
  if (Object.hasOwn(merged.done, "queued"))
    return written(tend, key, { ...loop, pull: { ...pull, state: "queued" } });
  return endedAs(tend, head, key, loop, pull, "merged");
};

const leavesDraft = (
  gates: readonly Gate[],
  blocked: readonly Blocking[],
): boolean =>
  !blocked.some((one) => one.keepsDraft) &&
  gates.every(
    (one) => one.passes || (one.gate !== "unstacked" && one.gate !== "ciGreen"),
  );

const GITHUB_HOLDS = new Set(["readWhole", "approved", "changesAnswered"]);

const adrIn = (gates: readonly Gate[]): boolean =>
  gates.some((one) => one.gate === "notAdr" && !one.passes);

// Closing an obsolete offer clears adr. Answering Leave it clears only the ask.
const leftAt = (loop: Loop, pull: Pull, at: string): boolean =>
  loop.adr?.head === at && loop.adr.offered && !asksAdr(loop.asking, pull);

const adrClear = (
  gates: readonly Gate[],
  blocked: readonly Blocking[],
  draft: boolean,
): boolean =>
  adrIn(gates) &&
  !draft &&
  blocked.length === 0 &&
  gates.every((one) => one.passes || one.gate === "notAdr");

const offerAdr = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  { head: at, title }: Facts,
  ended: boolean,
): Promise<Answer> => {
  const marked: Loop = ended ? { ...loop, handedBackAt: at } : loop;
  if (loop.adr?.head === at && loop.adr.offered)
    return marked === loop || loop.handedBackAt === at
      ? LOOKED
      : written(tend, key, marked);
  const trouble = adrMergeTrouble(
    { ...pull, title },
    at,
    tend.world.clock.now(),
  );
  const up = await raised(tend, trouble);
  if (up.kind === "refused") return up;
  const stale =
    loop.asking !== null &&
    loop.asking !== trouble.key &&
    (ended || asksAboutLanding(loop.asking, pull));
  const closed = stale
    ? await askClosed(
        tend,
        loop.asking!,
        ended ? replacedWhy(loop, at, ADR_READY_WHY) : ADR_READY_WHY,
      )
    : LOOKED;
  if (closed.kind === "refused") return closed;
  return written(tend, key, {
    ...marked,
    asking: trouble.key,
    adr: { head: at, offered: true },
  });
};

const replacedWhy = (loop: Loop, at: string, sameHead: string): string => {
  if (loop.handedBackAt === at) return sameHead;
  return loop.handedBackAt === null ? HANDED_BACK_WHY : HEAD_MOVED_WHY;
};

const adrAskClosed = async (
  tend: Tend,
  loop: Loop,
  pull: Pull,
): Promise<{ readonly kind: "loop"; readonly loop: Loop } | Answer> =>
  asksAdr(loop.asking, pull)
    ? landingAskClosed(tend, loop, pull, ADR_HELD_WHY)
    : { kind: "loop", loop };

const adrWithdrawn = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  ciWait: CiWait | null = loop.ciWait,
): Promise<Answer> => {
  const asks = await adrAskClosed(tend, loop, pull);
  if (asks.kind !== "loop") return asks;
  const withdrawn = asks.loop !== loop;
  if (!withdrawn && JSON.stringify(ciWait) === JSON.stringify(loop.ciWait))
    return LOOKED;
  return written(tend, key, {
    ...asks.loop,
    ...(withdrawn ? { handedBackAt: null } : {}),
    ciWait,
  });
};

const ciWaitOf = (facts: Facts): CiWait | null =>
  facts.ci === "green"
    ? null
    : { head: facts.head, failing: facts.ci === "red" };

const githubHolds = (gates: readonly Gate[]): readonly string[] =>
  gates
    .filter((one) => !one.passes && GITHUB_HOLDS.has(one.gate))
    .map((one) => one.why);

const idle = (entry: RosterEntry | null): boolean =>
  entry !== null && entry.owing === "nothing" && entry.state.kind === "idle";

const heldKey = (one: Held | null): string =>
  one === null
    ? ""
    : JSON.stringify([
        one.head,
        one.told,
        one.why,
        one.changes,
        one.waiting,
        one.unknown,
        one.unapproved,
        one.adr,
      ]);

const sameHeld = (one: Held | null, other: Held | null): boolean =>
  heldKey(one) === heldKey(other);

const heldOn = (gates: readonly Gate[], reviewers: Reviewers): HeldOn => {
  const shut = (name: string): boolean =>
    gates.some((one) => one.gate === name && !one.passes);
  const changes = shut("changesAnswered") ? reviewers.changes : [];
  const waiting = shut("approved") ? reviewers.waiting : [];
  return {
    changes,
    waiting,
    unknown:
      shut("readWhole") || (shut("changesAnswered") && changes.length === 0),
    unapproved: shut("approved") && waiting.length === 0,
    adr: shut("notAdr"),
  };
};

const heldActs = (held: HeldOn): boolean =>
  held.changes.length > 0 || held.unknown;

const heldKept = async (
  tend: Tend,
  head: TendyId,
  key: string,
  loop: Loop,
  pull: Pull,
  at: string,
  gates: readonly Gate[],
  persons: readonly string[],
  reviewers: Reviewers,
): Promise<{ readonly kind: "loop"; readonly loop: Loop } | Answer> => {
  const holds = githubHolds(gates);
  if (holds.length === 0) {
    if (loop.held === null) return { kind: "loop", loop };
    const cleared = { ...loop, held: null };
    const kept = await written(tend, key, cleared);
    return kept.kind === "done" ? { kind: "loop", loop: cleared } : kept;
  }
  const asks = await landingAskClosed(tend, loop, pull, GITHUB_HOLDS_WHY);
  if (asks.kind !== "loop") return asks;
  const why = [...holds, ...persons];
  const on = heldOn(gates, reviewers);
  const told = loop.held?.head === at && loop.held.told;
  const telling =
    !told &&
    heldActs(on) &&
    idle(getTendy(tend.roster(), loop.tendy as TendyId));
  const mailed = telling
    ? await tend.mail(
        head,
        githubHeldLetter(nameOf(tend, loop.tendy), pull.url, at, why),
      )
    : LOOKED;
  const next: Loop = {
    ...asks.loop,
    held: {
      ...on,
      head: at,
      why,
      told: told || (telling && mailed.kind !== "refused"),
    },
  };
  if (sameHeld(next.held, loop.held) && next.asking === loop.asking)
    return mailed.kind === "refused" ? mailed : { kind: "loop", loop };
  const kept = await written(tend, key, next);
  if (kept.kind !== "done") return kept;
  return mailed.kind === "refused" ? mailed : { kind: "loop", loop: next };
};

const landing = async (
  tend: Tend,
  head: TendyId,
  key: string,
  was: Loop,
  pull: Pull,
  facts: Facts,
): Promise<Answer> => {
  if (pull.state === "queued") return adrWithdrawn(tend, key, was, pull);
  if (facts.ci !== "green")
    return adrWithdrawn(tend, key, was, pull, ciWaitOf(facts));
  const loop: Loop = was.ciWait === null ? was : { ...was, ciWait: null };
  const cleared = loop === was ? LOOKED : await written(tend, key, loop);
  if (cleared.kind !== "done") return cleared;
  const gated = await tend.call("pr.gates", refOf(pull));
  const at = valueOf(gated, "head", text);
  const lands = valueOf(gated, "lands", flag);
  const gates = valueOf(gated, "gates", gatesCodec);
  const blocked = valueOf(gated, "blocked", blockingCodec);
  const reviewers = valueOf(gated, "reviewers", reviewersCodec);
  const itself = valueOf(gated, "mergesByItself", nullable(text));
  if (itself.kind !== "value") return itself;
  if (at.kind !== "value") return at;
  if (lands.kind !== "value") return lands;
  if (gates.kind !== "value") return gates;
  if (blocked.kind !== "value") return blocked;
  if (reviewers.kind !== "value") return reviewers;
  if (at.value !== facts.head || leftAt(loop, pull, facts.head)) return LOOKED;
  if (asksAdr(loop.asking, pull) && !adrIn(gates.value))
    return adrWithdrawn(tend, key, loop, pull);
  const taken = loop.assigned.kind === "taken";
  if (!taken && adrIn(gates.value)) {
    const tender = valueOf(
      await tend.call("pr.tender", refOf(pull)),
      "tender",
      nullable(text),
    );
    if (tender.kind !== "value") return tender;
    if (tender.value !== loop.tendy) return adrWithdrawn(tend, key, loop, pull);
  }
  const backToDraft = facts.draft && loop.readiedAt === facts.head;
  const readied =
    !taken &&
    facts.draft &&
    !backToDraft &&
    leavesDraft(gates.value, blocked.value)
      ? await tend.call("pr.ready", refOf(pull))
      : null;
  if (readied?.kind === "done")
    return written(tend, key, { ...loop, readiedAt: facts.head });
  if (
    readied !== null &&
    (readied.kind !== "refused" || readied.refusal.kind.kind !== "denied")
  )
    return readied;
  const holds = githubHolds(gates.value);
  const now = await heldKept(
    tend,
    head,
    key,
    loop,
    pull,
    facts.head,
    gates.value,
    personsReasons(gates.value, blocked.value),
    reviewers.value,
  );
  if (now.kind !== "loop") return now;
  if (taken || holds.length > 0) return LOOKED;
  const train = valueOf(
    await tend.call("pr.train", {}),
    "members",
    membersCodec,
  );
  if (train.kind !== "value") return train;
  if (train.value.some((one) => one.link === pull.url))
    return adrWithdrawn(tend, key, now.loop, pull);
  const adr = adrIn(gates.value);
  const persons = personsReasons(
    adr ? gates.value.filter((one) => one.gate !== "notAdr") : gates.value,
    blocked.value,
  );
  const reasons = [
    ...persons,
    ...(facts.draft &&
    itself.value !== null &&
    adr &&
    blocked.value.length === 0
      ? [adrMergesItself(itself.value)]
      : []),
    ...(backToDraft && blocked.value.every((one) => one.byThePerson)
      ? [BACK_TO_DRAFT]
      : []),
  ];
  if (reasons.length > 0) {
    const asks = await adrAskClosed(tend, now.loop, pull);
    return asks.kind === "loop"
      ? askedOnce(tend, key, asks.loop, pull, facts, reasons)
      : asks;
  }
  if (adr)
    return adrOffered(gates.value, blocked.value, loop, facts)
      ? offerAdr(tend, key, now.loop, pull, facts, false)
      : adrWithdrawn(tend, key, now.loop, pull);
  return lands.value && blocked.value.length === 0 && loop.toldAt !== facts.head
    ? merging(tend, head, key, now.loop, pull, facts)
    : LOOKED;
};

const adrOffered = (
  gates: readonly Gate[],
  blocked: readonly Blocking[],
  loop: Loop,
  facts: Facts,
): boolean =>
  adrClear(gates, blocked, facts.draft) &&
  loop.toldAt !== facts.head &&
  facts.queuePosition === null;

type AdrStands = "none" | "held" | "clear";

const adrStands = (
  gates: readonly Gate[],
  blocked: readonly Blocking[],
  loop: Loop,
  facts: Facts,
): AdrStands => {
  if (!adrIn(gates)) return "none";
  return adrOffered(gates, blocked, loop, facts) ? "clear" : "held";
};

type Reasons = {
  readonly kind: "reasons";
  readonly reasons: readonly string[];
  readonly adr: AdrStands;
};

const heldBy = (
  gates: readonly Gate[],
  blocked: readonly Blocking[],
  loop: Loop,
  facts: Facts,
): readonly string[] => [
  ...gates
    .filter((one) => !one.passes && one.gate !== "ready")
    .map((one) => one.why),
  ...blocked.map((one) => `waits for ${one.by}, until ${one.ends}`),
  ...(facts.draft ? [STILL_DRAFT] : []),
  ...(loop.toldAt === facts.head && loop.toldWhy !== null
    ? [githubNoReason(loop.toldWhy)]
    : []),
];

const gatesAt = async (tend: Tend, pull: Pull, head: string, moved: Answer) => {
  const gated = await tend.call("pr.gates", refOf(pull));
  const at = valueOf(gated, "head", text);
  const gates = valueOf(gated, "gates", gatesCodec);
  const blocked = valueOf(gated, "blocked", blockingCodec);
  if (at.kind !== "value") return at;
  if (gates.kind !== "value") return gates;
  if (blocked.kind !== "value") return blocked;
  if (at.value !== head) return moved;
  return { kind: "gates", gates: gates.value, blocked: blocked.value } as const;
};

const reasonsAt = async (
  tend: Tend,
  loop: Loop,
  pull: Pull,
  facts: Facts,
  approvedAt: string,
): Promise<Reasons | Answer> => {
  if (facts.head !== approvedAt)
    return { kind: "reasons", reasons: [], adr: "none" };
  const offered = asksAdr(loop.asking, pull);
  if (!offered && (facts.ci !== "green" || facts.mergeable === "UNKNOWN"))
    return LOOKED;
  const checked = await gatesAt(tend, pull, facts.head, LOOKED);
  if (checked.kind !== "gates") return checked;
  const { gates, blocked } = checked;
  if (!offered && gates.some((one) => one.gate === "readWhole" && !one.passes))
    return LOOKED;
  return {
    kind: "reasons",
    reasons: heldBy(gates, blocked, loop, facts),
    adr: adrStands(gates, blocked, loop, facts),
  };
};

const adrAfter = (
  loop: Loop,
  pull: Pull,
  at: string,
  stands: AdrStands,
): Adr | null => {
  if (leftAt(loop, pull, at)) return loop.adr;
  return stands === "none" ? null : { head: at, offered: false };
};

const handingBack = async (
  tend: Tend,
  key: string,
  loop: Loop,
  approvedAt: string,
  pull: Pull,
  facts: Facts,
): Promise<Answer> => {
  const reasons = await reasonsAt(tend, loop, pull, facts, approvedAt);
  if (reasons.kind !== "reasons") return reasons;
  const train = valueOf(
    await tend.call("pr.train", {}),
    "members",
    membersCodec,
  );
  if (train.kind !== "value") return train;
  if (
    train.value.some((one) => one.link === pull.url) ||
    (reasons.adr !== "none" && facts.queuePosition !== null)
  )
    return adrWithdrawn(tend, key, loop, pull);
  if (asksAdr(loop.asking, pull) && answered(tend, loop.asking!)) return LOOKED;
  if (reasons.adr === "clear")
    return offerAdr(tend, key, loop, pull, facts, true);
  const trouble = builderEndedTrouble(
    { ...pull, title: facts.title },
    facts.head,
    approvedAt,
    reasons.reasons,
    tend.world.clock.now(),
  );
  const adr = adrAfter(loop, pull, facts.head, reasons.adr);
  if (
    loop.handedBackAt === facts.head &&
    loop.asking === trouble.key &&
    JSON.stringify(adr) === JSON.stringify(loop.adr)
  )
    return LOOKED;
  const up = await raised(tend, trouble);
  if (up.kind === "refused") return up;
  const closed =
    loop.asking === null || loop.asking === trouble.key
      ? LOOKED
      : await askClosed(
          tend,
          loop.asking,
          replacedWhy(loop, facts.head, ADR_HELD_WHY),
        );
  if (closed.kind === "refused") return closed;
  return written(tend, key, {
    ...loop,
    handedBackAt: facts.head,
    asking: trouble.key,
    adr,
  });
};

const adrPending = (loop: Loop, pull: Pull, facts: Facts): boolean =>
  loop.adr?.head === facts.head &&
  loop.asking !== null &&
  (loop.adr.offered ? asksAdr(loop.asking, pull) : !facts.draft);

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

const currentHead = async (tend: Tend, pull: Pull) => {
  const read = await tend.call("pr.view", { ...refOf(pull), reading: "head" });
  return isDelayed(read) ? read : valueOf(read, "facts", factsCodec);
};

const lookAt = async (
  tend: Tend,
  head: TendyId,
  key: string,
): Promise<Answer> => {
  const saved = await loopAt(tend, key);
  if (saved === null) return LOOKED;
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
  const loop =
    kept.asking !== null && answered(tend, kept.asking)
      ? { ...kept, asking: null, toldAt: null, toldWhy: null }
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
  const viewed = await currentHead(tend, found.pull);
  if (viewed.kind !== "value") return viewed;
  const facts = viewed.value;
  if (facts.state !== "open")
    return endedAs(tend, head, key, loop, found.pull, facts.state);
  const left = found.pull.state === "queued" && facts.queuePosition === null;
  const pull: Pull = left ? { ...found.pull, state: "open" } : found.pull;
  if (left && facts.head === loop.handedIn?.head)
    return refusedMerge(tend, key, loop, pull, facts, DEQUEUED);
  const moved = left ? await written(tend, key, { ...loop, pull }) : LOOKED;
  if (moved.kind !== "done") return moved;
  return lookedOpen(
    tend,
    head,
    key,
    left ? { ...loop, pull } : loop,
    pull,
    facts,
    handed.hand,
    builds,
  );
};

// An approval is of the agreement as its Reviewer read it: other terms are read again at the same head, as a new round.
const approvalStands = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  facts: Facts,
  builds: boolean,
): Promise<{ readonly kind: "stands" } | Answer> => {
  const handed = loop.handedIn;
  if (handed === null) return { kind: "stands" };
  const agreement = await agreedAt(tend, pull, handed);
  if (agreement.kind !== "agreed") return agreement;
  if (!agreement.agreed.reviewed) {
    const kept = await tellsReview(
      tend,
      pull,
      handed,
      loop.round,
      loop.reviewer,
      "accepted",
    );
    return kept.kind === "done" ? { kind: "stands" } : kept;
  }
  if (agreement.agreed.current) return { kind: "stands" };
  const round = loop.round + 1;
  return reviewing(
    tend,
    key,
    { ...loop, round, verdict: null, held: null },
    pull,
    facts,
    { ...handed, round },
    builds,
  );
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
): Promise<Answer> => {
  if (loop.asked) return LOOKED;
  const next = builds ? hand : pushedOn(loop, facts);
  if (builds && (next?.head ?? loop.handedIn?.head) !== facts.head)
    return LOOKED;
  if (next !== null)
    return handedTo(tend, head, key, loop, pull, facts, next, builds);
  if (loop.handedIn === null) return LOOKED;
  if (loop.reviewer === null || loop.owes?.head === loop.handedIn.head)
    return reviewing(
      tend,
      key,
      loop,
      pull,
      facts,
      { ...loop.handedIn, round: loop.round },
      builds,
    );
  const verdict =
    loop.verdict === null
      ? await judged(tend, head, key, loop, pull, loop.handedIn, builds)
      : LOOKED;
  if (verdict.kind !== "done") return verdict;
  const now = await loopAt(tend, key);
  if (now === null || now.pull === null || now.verdict !== "approve")
    return LOOKED;
  const stands = await approvalStands(tend, key, now, now.pull, facts, builds);
  return stands.kind === "stands"
    ? landing(tend, head, key, now, now.pull, facts)
    : stands;
};

const loopKeysOf = async (
  tend: Tend,
  head: TendyId,
): Promise<readonly string[]> =>
  (await tend.store.keys()).filter((key) => key.startsWith(`${head}/`));

const recordsOf = async (tend: Tend): Promise<readonly string[] | null> => {
  const head = callerOf(tend);
  const keys =
    head === null
      ? []
      : (await tend.store.keys()).filter(
          (key) =>
            key.startsWith(`${head}/`) || key.startsWith(waitKeyOf(head, "")),
        );
  return keys.length === 0 ? null : keys;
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

const outranks = (tend: Tend, one: Loop, other: Loop): boolean => {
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
  const latest = loops.reduce<ReadonlyMap<string, Loop>>((kept, loop) => {
    const key = ticketKeyOf(loop);
    if (key === null) return kept;
    const now = kept.get(key);
    return now === undefined || outranks(tend, loop, now)
      ? new Map([...kept, [key, loop]])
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
    (
      await Promise.all(
        (await loopKeysOf(tend, head)).map((key) => loopAt(tend, key)),
      )
    ).flatMap((loop) => (loop === null ? [] : [loop])),
  );

const ticketsOf = async (
  tend: Tend,
  head: TendyId,
): Promise<ReadonlyMap<string, Ticket>> =>
  ticketsFrom(tend, await loopsOf(tend, head));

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

const approvedAtOf = (loop: Loop, pull: Pull): string | null =>
  loop.verdict === "approve" &&
  loop.assigned.kind !== "taken" &&
  pull.state === "open"
    ? (loop.handedIn?.head ?? null)
    : null;

const tendedNow = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  tender: string,
): Promise<Answer> => {
  if (!asksAboutLanding(loop.asking, pull)) return LOOKED;
  const closed = await landingAskClosed(
    tend,
    loop,
    pull,
    tendedNowWhy(nameOf(tend, tender)),
  );
  return closed.kind === "loop"
    ? written(tend, key, { ...closed.loop, handedBackAt: null })
    : closed;
};

const settled = async (tend: Tend, key: string): Promise<Answer> => {
  const loop = await loopAt(tend, key);
  const pull = loop?.pull ?? null;
  if (
    loop === null ||
    pull === null ||
    alive(tend, loop.tendy) ||
    pull.state === "merged" ||
    pull.state === "closed"
  )
    return LOOKED;
  const viewed = await currentHead(tend, pull);
  if (viewed.kind !== "value") return viewed;
  const facts = viewed.value;
  if (facts.state !== "open") {
    const asks = await landingAskClosed(
      tend,
      loop,
      pull,
      pullEndedWhy(facts.state),
    );
    return asks.kind === "loop"
      ? written(tend, key, {
          ...asks.loop,
          pull: { ...pull, state: facts.state },
        })
      : asks;
  }
  if (pull.state === "queued" && facts.queuePosition === null)
    return written(tend, key, {
      ...loop,
      pull: { ...pull, state: "open" },
      handedBackAt: null,
      ...(facts.head === loop.handedIn?.head
        ? { toldAt: facts.head, toldWhy: DEQUEUED }
        : {}),
    });
  const approvedAt = approvedAtOf(loop, pull);
  if (approvedAt === null) return LOOKED;
  const tender = valueOf(
    await tend.call("pr.tender", refOf(pull)),
    "tender",
    nullable(text),
  );
  if (tender.kind !== "value") return tender;
  if (tender.value !== null)
    return tendedNow(tend, key, loop, pull, tender.value);
  if (leftAt(loop, pull, facts.head)) return LOOKED;
  return loop.handedBackAt === facts.head && !adrPending(loop, pull, facts)
    ? LOOKED
    : handingBack(tend, key, loop, approvedAt, pull, facts);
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
  held: null,
  adr: null,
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
  const kept = await tend.store.update(
    keyOf(head, builder.value),
    (now) => now ?? (fresh as unknown as Json),
  );
  if (kept.kind !== "written") return KEPT_NOTHING;
  if ((await waitChanged(tend, at, () => null, "any")) === "unkept")
    return KEPT_NOTHING;
  const closed = await waitAskClosed(tend, key, startedWhy(key));
  if (closed.kind === "refused") return closed;
  await placeFlow(tend, head);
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
): Seen => {
  if (tickets.get(on) === "merged") return { kind: "met", at: now };
  return how === null
    ? { kind: "pending", at: now, resume: { kind: "look", every: LOOK_MS } }
    : { kind: "impossible", at: now, why: cannotLandWords(on, how) };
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
): Observed => {
  const looked = waitsOn.map((on) => ({
    on,
    fact: ticketFact(head, on),
    how: unlandedOf(tickets, waits, on),
  }));
  const standing = standingOf(
    looked.map((one) => ({ fact: one.fact, waitsFor: landsWords(one.on) })),
    new Map(
      looked.map(
        (one) =>
          [
            factKey(one.fact),
            ticketSeen(tickets, one.how, one.on, now),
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

const looked = async (
  tend: Tend,
  keys: readonly string[],
): Promise<Outcome> => {
  const head = actsFor(tend.caller);
  const cursor = `lookFrom/${head}`;
  const from = await tend.store.get(cursor);
  const loops = keys.filter((key) => key.startsWith(`${head}/`));
  const at = Math.max(0, loops.indexOf(typeof from === "string" ? from : ""));
  const order = [...loops.slice(at), ...loops.slice(0, at)];
  const answers: Answer[] = [];
  const started = tend.world.clock.now();
  let left: string | null = null;
  const ending: string[] = [];
  for (const key of order) {
    if (answers.length > 0 && tend.world.clock.now() - started >= 12_000) {
      left = key;
      break;
    }
    const answer = await lookAt(tend, head, key);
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
      ending.map(async (key) =>
        reportDelay(tend, key, await settled(tend, key)),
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
  "stopped",
  "stalled",
]);

const landingWords = ({ title, stands }: Change): string =>
  `${title} to land (${stands.step}${stands.line === "" ? "" : `, ${stands.line.charAt(0).toLowerCase()}${stands.line.slice(1)}`})`;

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
  );
  const words = changes.some((one) => one.withHead)
    ? ""
    : changes
        .filter((one) => !UNWAITED.has(one.stands.step))
        .map(landingWords)
        .join("; ");
  const was = await landsAt(tend, head);
  if (words === "") return was === null ? LOOKED : endLands(tend, head);
  return was?.words === words &&
    tend.world.clock.now() - was.at < LANDS_RENEWED_AFTER
    ? LOOKED
    : promiseLands(tend, head, words);
};

const landsFrom = async (
  tend: Tend,
  title: string,
  answer: Answer,
): Promise<Answer> => {
  const head = actsFor(tend.caller);
  if (answer.kind !== "refused" && (await landsAt(tend, head)) === null)
    await promiseLands(tend, head, `${title} to land`);
  return answer;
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
  await placeFlow(tend, head);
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
  const found = (
    await Promise.all(
      (await loopKeysOf(tend, head))
        .filter((key) => ofTendy(key, head, input.tendy))
        .map(async (key) => ({ key, loop: await loopAt(tend, key) })),
    )
  ).find(
    ({ loop }) =>
      loop !== null &&
      loop.pull?.state === "open" &&
      loop.handedIn?.head === input.head &&
      loop.round === input.round &&
      loop.verdict === null,
  );
  if (found === undefined || found.loop === null || !alive(tend, input.tendy))
    return MOVED;
  const { key, loop } = found;
  if (loop.reviewer !== null && alive(tend, loop.reviewer))
    return done("again", input.head);
  const kept = await written(tend, key, {
    ...loop,
    reviewer: null,
    warned: null,
  });
  return kept.kind === "done" ? done("again", input.head) : kept;
};

const approvedPull = async (
  tend: Tend,
  number: number,
  head: string,
): Promise<{
  readonly key: string;
  readonly loop: Loop;
  readonly pull: Pull;
} | null> => {
  const keys = await loopKeysOf(tend, actsFor(tend.caller));
  const loops = await Promise.all(
    keys.map(async (key) => ({ key, loop: await loopAt(tend, key) })),
  );
  const found = loops.find(
    ({ loop }) =>
      loop !== null &&
      loop.pull?.number === number &&
      loop.handedIn?.head === head &&
      loop.verdict === "approve" &&
      loop.assigned.kind !== "taken",
  );
  return found === undefined || found.loop === null || found.loop.pull === null
    ? null
    : { key: found.key, loop: found.loop, pull: found.loop.pull };
};

const viewedAt = async (
  tend: Tend,
  pull: Pull,
  head: string,
): Promise<{ readonly kind: "facts"; readonly facts: Facts } | Answer> => {
  const viewed = await fullView(tend, pull);
  if (viewed.kind !== "value") return viewed;
  if (viewed.value.state === "merged") return done("merged", pull.number);
  return viewed.value.state === "open" && viewed.value.head === head
    ? { kind: "facts", facts: viewed.value }
    : MOVED;
};

const mergedAt = async (
  tend: Tend,
  key: string,
  loop: Loop,
  pull: Pull,
  how: Json,
): Promise<Answer> => {
  const merged = await tend.call("pr.merge", how);
  if (merged.kind !== "done" || !Object.hasOwn(merged.done, "queued"))
    return merged;
  const queued = asksAdr(loop.asking, pull)
    ? { ...loop, adr: null, asking: null }
    : loop;
  const kept = await written(tend, key, {
    ...queued,
    pull: { ...pull, state: "queued" },
  });
  return kept.kind === "done" ? merged : kept;
};

const mergeApproved = async (
  tend: Tend,
  input: { readonly number: number; readonly head: string },
): Promise<Answer> => {
  if (!onThePersonsWord(tend)) return refused("denied", PICKED_BY_THE_PERSON);
  const found = await approvedPull(tend, input.number, input.head);
  if (found === null || found.pull.state === "closed") return MOVED;
  const { key, loop, pull } = found;
  const viewed = await viewedAt(tend, pull, input.head);
  if (viewed.kind !== "facts") return viewed;
  const tender = valueOf(
    await tend.call("pr.tender", refOf(pull)),
    "tender",
    nullable(text),
  );
  if (tender.kind !== "value") return tender;
  const train = valueOf(
    await tend.call("pr.train", {}),
    "members",
    membersCodec,
  );
  if (train.kind !== "value") return train;
  if (tender.value !== null || train.value.some((one) => one.link === pull.url))
    return MOVED;
  return mergedAt(tend, key, loop, pull, {
    ...refOf(pull),
    how: "squash",
    head: input.head,
    adr: false,
    expectedTender: null,
  });
};

type AdrPick = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly head: string;
};

const askedAdr = (
  loop: Loop | null,
  input: AdrPick,
): loop is Loop & { readonly pull: Pull } =>
  loop !== null &&
  loop.assigned.kind !== "taken" &&
  loop.pull !== null &&
  loop.pull.owner === input.owner &&
  loop.pull.repo === input.repo &&
  loop.pull.number === input.number &&
  (loop.pull.state === "open" || loop.pull.state === "queued") &&
  loop.verdict === "approve" &&
  loop.handedIn?.head === input.head &&
  loop.adr?.head === input.head &&
  loop.adr.offered &&
  loop.asking === adrAskKey(input.owner, input.repo, input.number, input.head);

const mergeAdr = async (tend: Tend, input: AdrPick): Promise<Answer> => {
  if (!onThePersonsWord(tend) || tend.madeBy.kind !== "offered")
    return refused("denied", PICKED_BY_THE_PERSON);
  const keys = await loopKeysOf(tend, actsFor(tend.caller));
  const found = (
    await Promise.all(
      keys.map(async (key) => ({ key, loop: await loopAt(tend, key) })),
    )
  ).find((one) => askedAdr(one.loop, input));
  if (found === undefined || !askedAdr(found.loop, input)) return MOVED;
  const { key, loop } = found;
  const pull = loop.pull;
  const viewed = await viewedAt(tend, pull, input.head);
  if (viewed.kind !== "facts") return viewed;
  const tender = valueOf(
    await tend.call("pr.tender", refOf(pull)),
    "tender",
    nullable(text),
  );
  if (tender.kind !== "value") return tender;
  if (tender.value !== (alive(tend, loop.tendy) ? loop.tendy : null))
    return MOVED;
  const train = valueOf(
    await tend.call("pr.train", {}),
    "members",
    membersCodec,
  );
  if (train.kind !== "value") return train;
  if (train.value.some((one) => one.link === pull.url)) return MOVED;
  const checked = await gatesAt(tend, pull, input.head, MOVED);
  if (checked.kind !== "gates") return checked;
  if (
    viewed.facts.queuePosition !== null ||
    !adrClear(checked.gates, checked.blocked, viewed.facts.draft)
  )
    return MOVED;
  return mergedAt(tend, key, loop, pull, {
    ...refOf(pull),
    how: "squash",
    head: input.head,
    adr: true,
    expectedTender: tender.value,
  });
};

const take = async (
  tend: Tend,
  input: {
    readonly tendy: string;
    readonly owner: string;
    readonly repo: string;
    readonly number: number;
  },
): Promise<Answer> => {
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
  };
  const records = await Promise.all(
    (await loopKeysOf(tend, head))
      .filter((key) => ofTendy(key, head, input.tendy))
      .map(async (key) => ({ key, loop: await loopAt(tend, key) })),
  );
  const holds = await Promise.all(
    records.map(
      async ({ loop }) =>
        loop !== null && (await ownPullOf(tend, loop)) === link.value,
    ),
  );
  const holding = records.find((_, at) => holds[at]);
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
    const kept = await written(
      tend,
      key,
      freshLoop(
        input.tendy,
        { kind: "taken" },
        tookOver,
        pull,
        tend.world.clock.now(),
      ),
    );
    if (kept.kind !== "done") return kept;
    await placeFlow(tend, head);
  }
  const assigned = await lookAt(tend, head, key);
  if (
    assigned.kind === "refused" &&
    enters &&
    assigned.refusal.kind.kind !== "unreachable" &&
    ((await loopAt(tend, key))?.stuck ?? null) === null
  )
    await tend.store.remove(key);
  if (assigned.kind !== "done") return assigned;
  return done("taken", {
    link: link.value,
    reviewer: (await loopAt(tend, key))?.reviewer ?? null,
  });
};

type Step =
  | "waiting"
  | "assigned"
  | "building"
  | "handed in"
  | "in review"
  | "changes asked"
  | "approved"
  | "ready"
  | "waits on you"
  | "in merge queue"
  | "landed"
  | "stalled"
  | "stopped";

const TONES: { readonly [step in Step]: "plain" | "good" | "warn" | "waits" } =
  {
    waiting: "plain",
    assigned: "plain",
    building: "plain",
    "handed in": "plain",
    "in review": "plain",
    "changes asked": "warn",
    approved: "good",
    ready: "good",
    "waits on you": "waits",
    "in merge queue": "good",
    landed: "good",
    stalled: "warn",
    stopped: "warn",
  };

const VERDICT_WORDS: { readonly [verdict in Verdict]: string } = {
  approve: "approved",
  changes: "changes asked",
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

// A Tendy's step reads stalled when its row does: it stalled, and it rests or a restart stopped it, not while it works, waits or holds.
const stalls = (owing: RosterEntry | null): boolean =>
  owing !== null &&
  owing.stall !== null &&
  (atRest(owing.state) || owing.state.kind === "stoppedByDaemon");

const owed = (owing: RosterEntry | null, step: Step, line: string): Stands => ({
  step: stalls(owing) ? "stalled" : step,
  line,
});

const standsOf = (
  roster: Roster,
  loop: Loop,
  result: Result | null,
  verdict: Verdict | null,
): Stands => {
  const handed = loop.handedIn?.head ?? null;
  const round = roundLine(
    loop.round,
    verdict === null ? "" : VERDICT_WORDS[verdict],
  );
  const tendy = getTendy(roster, loop.tendy as TendyId);
  if (loop.pull?.state === "merged") return { step: "landed", line: round };
  if (loop.pull?.state === "closed")
    return { step: "stopped", line: CLOSED_LINE };
  if (loop.pull?.state === "queued")
    return { step: "in merge queue", line: round };
  if (result?.kind === "stopped")
    return { step: "stopped", line: clipped(result.why, LINE_WORDS) };
  if (tendy === null && result === null && handed === null)
    return { step: "stopped", line: ENDED_LINE };
  const asking: Step = loop.asking === null ? "handed in" : "waits on you";
  if (loop.asked) return { step: "waits on you", line: "review on hold" };
  if (handed !== null && loop.warned === handed)
    return { step: asking, line: REVIEWER_ENDED_LINE };
  if (
    loop.asking !== null &&
    (loop.askedAt === handed ||
      loop.handedBackAt !== null ||
      (loop.adr?.head === handed && loop.adr.offered))
  )
    return { step: "waits on you", line: round };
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
    return { step: "handed in", line: roundLine(result.round, "") };
  if (handed !== null && loop.reviewer === null && loop.stuck?.head === handed)
    return {
      step: "stalled",
      line: noReviewerLine(clipped(loop.stuck.why, LINE_WORDS - 3)),
    };
  if (handed === null)
    return owed(
      tendy,
      tendy?.turns === 0 && loop.assigned.kind !== "taken"
        ? "assigned"
        : "building",
      "",
    );
  if (verdict === "approve" && loop.held?.head === handed)
    return {
      step: heldActs(loop.held) && idle(tendy) ? "stalled" : "in review",
      line: githubHeldLine(loop.held),
    };
  if (verdict === "approve")
    return {
      step: loop.readiedAt === handed ? "ready" : "approved",
      line:
        loop.ciWait?.head === handed
          ? roundLine(loop.round, loop.ciWait.failing ? CI_FAILING : CI_WAITING)
          : round,
    };
  if (steppedBack(loop))
    return {
      step: "changes asked",
      line: `round ${loop.round} · with garden lead`,
    };
  if (loop.verdict === "changes" && tendy !== null && idle(tendy))
    return {
      step: "stalled",
      line: idleLine(clipped(tendy.name, LINE_WORDS - 4)),
    };
  if (verdict === "changes") return owed(tendy, "changes asked", round);
  return owed(
    loop.reviewer === null ? null : getTendy(roster, loop.reviewer as TendyId),
    "in review",
    round,
  );
};

const resultOf = async (tend: Tend, loop: Loop): Promise<Result | null> => {
  const read = await resultNow(tend, loop);
  return read.kind === "result" ? read.result : null;
};

const verdictOf = async (tend: Tend, loop: Loop): Promise<Verdict | null> => {
  if (loop.pull === null || loop.handedIn === null) return null;
  const read = valueOf(
    await tend.call("review.reviewed", {
      key: loop.reviewKey ?? loop.pull.url,
    }),
    "reviewed",
    reviewedCodec,
  );
  return read.kind === "value"
    ? (reviewAt(read.value?.rounds ?? [], loop.handedIn.head, loop.round)
        ?.verdict ?? null)
    : null;
};

const besideOf = (roster: Roster, loop: Loop): readonly Beside[] =>
  [
    loop.assigned.kind === "taken"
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

const titleOf = (loop: Loop): string => {
  const key = ticketKeyOf(loop);
  if (key !== null) return key;
  return loop.pull === null
    ? loop.tendy
    : `${loop.pull.owner}/${loop.pull.repo}#${loop.pull.number}`;
};

const OPEN_LEAVES = 2;

const leavesOf = (step: Step): number =>
  step === "landed" ? 0 : step === "stopped" ? 1 : OPEN_LEAVES;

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
  const current = standsOf(roster, loop, result, verdict);
  const stands = delayed
    ? { ...current, line: "Waiting for GitHub. Retrying next look." }
    : current;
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
    withHead: current.step === "changes asked" && steppedBack(loop),
  };
};

const waitingStep = (waiting: Waiting, seen: Observed): Step => {
  if (waiting.ask === "open") return "waits on you";
  return seen.closed !== null ? "stalled" : "waiting";
};

const waitingChange = (
  garden: TendyId,
  waiting: Waiting,
  seen: Observed,
  now: number,
): Change => ({
  garden,
  ticket: waiting.key,
  title: waiting.key,
  stands: {
    step: waitingStep(waiting, seen),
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
): Promise<readonly Change[]> => {
  const records = (
    await Promise.all(
      keys
        .filter((key) => key.startsWith(`${garden}/`))
        .map(async (key) => ({ key, loop: await loopAt(tend, key) })),
    )
  ).flatMap(({ key, loop }) => (loop === null ? [] : [{ key, loop }]));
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
    const held = holders.get(url);
    if (held === undefined || outranks(tend, loop, held))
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
  const changes = [
    ...tracked,
    ...waits.map((one) =>
      waitingChange(
        garden,
        one,
        observed(garden, states, waitsBy, one.waitsOn, now),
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
  return changes.map((one) => ({
    ...one,
    ticket: one.ticket ?? tickets.get(one.address) ?? null,
  }));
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
  const changes = await Promise.all(
    urls.map(async (url): Promise<[string, Change | null]> => {
      const covered = await reviewedHead(tend, url);
      const by = pulled
        .filter((one) => one.url === url && one.head !== covered)
        .map(({ one }) => one);
      if (by.length === 0) return [url, null];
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
          title: by[0]!.name,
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
  readonly tendy: string;
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly link: string;
  readonly fork: boolean | null;
};

const tendingsCodec = list(
  shape<Tending>({
    tendy: text,
    owner: text,
    repo: text,
    number: whole,
    link: text,
    fork: nullable(flag),
  }),
);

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

const tendedOutside = async (
  tend: Tend,
  garden: TendyId,
  loops: readonly Loop[],
  direct: ReadonlySet<string>,
): Promise<readonly Change[]> => {
  const read = valueOf(
    await tend.call("pr.tendings", {}),
    "tendings",
    tendingsCodec,
  );
  if (read.kind !== "value") return [];
  const roster = tend.roster();
  const below = read.value.filter(
    (one) =>
      getTendy(roster, one.tendy as TendyId)?.parent === garden &&
      !direct.has(one.link),
  );
  if (below.length === 0) return [];
  const covered = new Set(
    await Promise.all(loops.map((loop) => ownPullOf(tend, loop))),
  );
  return below
    .filter((one) => !covered.has(one.link))
    .map((one) => ({
      garden,
      ticket: null,
      title: `${one.owner}/${one.repo}#${one.number}`,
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

const TAKE = "build-and-land.take";

const takesIn = (tend: Tend, garden: TendyId): boolean => {
  const role = getTendy(tend.roster(), garden)?.role ?? null;
  return tend
    .startable()
    .some(
      (one) =>
        String(one.role) === String(role) &&
        one.holds.some((call) => String(call) === TAKE),
    );
};

const flowOf = async (tend: Tend, reading: TendyId): Promise<Json> => {
  const roster = tend.roster();
  const gardens = [
    reading,
    ...treeBelow(roster, reading).map((entry) => entry.id),
  ];
  const keys = await tend.store.keys();
  const all = (
    await Promise.all(
      gardens.map((garden) =>
        changesIn(
          tend,
          garden,
          keys,
          garden === reading,
          garden === reading || takesIn(tend, garden),
        ),
      ),
    )
  ).flat();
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
  return first === "wait" ||
    first === "flow" ||
    first === "delayed" ||
    first === "lands"
    ? (second ?? "")
    : (first ?? "");
};

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const keys = await tend.store.keys();
  await Promise.all(
    keys
      .filter(
        (key) => key.split("/")[1] === tendy && gardenOfKey(key) !== tendy,
      )
      .map(async (key) => {
        const loop = await loopAt(tend, key);
        if (loop !== null) await written(tend, key, loop);
      }),
  );
  await Promise.all(
    keys
      .filter((key) => gardenOfKey(key) === tendy)
      .map((key) => tend.store.remove(key)),
  );
};

export default defineToolkit({
  id: "build-and-land",
  name: "Build and land",
  jobs: [],
  needs:
    "Carried by the head of a garden with build, review, pr and github; the garden needs a repository on GitHub and Automations on.",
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
          String(input.key),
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
          await take(tend, input),
        ),
    },
    reviewAgain: {
      says: REVIEW_AGAIN_SAYS,
      input: { tendy: "string", head: "string", round: "number" },
      onlyReads: false,
      calledBy: "anyone",
      call: reviewAgain,
    },
    merge: {
      says: MERGE_SAYS,
      input: { number: "number", head: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: mergeApproved,
    },
    mergeAdr: {
      says: MERGE_ADR_SAYS,
      input: {
        owner: "string",
        repo: "string",
        number: "number",
        head: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: mergeAdr,
    },
    flow: {
      says: FLOW_SAYS,
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const head = callerOf(tend);
        return head === null
          ? NOT_A_TENDY
          : done("flow", await flowOf(tend, head));
      },
    },
  },
  listens: [{ id: "look", every: LOOK_MS, when: recordsOf, then: looked }],
  words: {},
  publishes: {
    flow: {
      shape: "graph",
      every: FLOW_EVERY_MS,
      params: [],
      read: async (tend) => flowOf(tend, tend.caller.garden),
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
