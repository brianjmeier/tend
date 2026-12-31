import {
  actsFor,
  getTendy,
  tellOnce,
  callerOf,
  done,
  list,
  refused,
  shownKey,
  stampOf,
  text,
  titled,
  union,
  type Answer,
  type Json,
  type OfferedCall,
  type Tend,
  type TendyId,
  type Trouble,
} from "tend";

import { byClock } from "../github/client";
import type { PrFacts } from "../github/facts";
import {
  cardKey,
  cardRevision,
  askedNumbers,
  isSame,
  isSameButRunning,
  openCards,
  type Card,
} from "./card";
import { checksCover, unsaid } from "./checks";
import { actingOf, namesOf } from "./acting";
import { changeAgreement } from "./agreeing";
import type { SchemaPicture } from "./schema-picture";
import { decisionOf, schemaOf } from "./decision";
import {
  openAt,
  pausedUntil,
  prerequisiteKey,
  blockedShort,
  waitName,
  type Names,
} from "./blocks";
import {
  agreementHolds,
  agreementKey,
  changeOf,
  checkCovers,
  decodeAgreement,
  describesNeed,
  everyChangeCovers,
  isAboutCheck,
  isExplainedFirst,
  isExplanation,
  isToEveryChange,
  mayMerge,
  mergeWaits,
  openNeeds,
  saidNotYet,
  saidToWait,
  saidYes,
  shownProof,
  termsId,
  type Asking,
  type Judging,
  type Progress,
  DAY_MS,
  deferred,
  progressOf,
  type Intervention,
  type Need,
} from "./agreement";
import {
  forLook,
  fresh,
  invalid,
  TELLING,
  type PrRef,
  type Refused,
} from "./reads";
import {
  askToExplain,
  checksShown,
  endWait,
  explainedKey,
  explainedMark,
  pictureKey,
  explainingOf,
  openingLines,
  openingOf,
} from "./explained";

import { mergeWords } from "./merge-method";
import { pictureLines } from "./picture";
import { CARRIED, isListUnread, wasOnTrain } from "./old-trains";
import { olderOf } from "./older";
import {
  keyOf,
  decodeRecord,
  readRecord,
  type SetBlock,
  type PrRecord,
  type Tending,
} from "./record";
import {
  isAdr,
  isCiIn,
  isHeldByReviewer,
  landBlocks,
  type Gate,
} from "./gates";
import { asksOf, spot, spottedKey } from "./hazards";
import { together } from "./reviewers";
import { everyChangeAsks, rulingsOf, type Rulings } from "./rulings";
import { denied, inOneLine, named, short, wrote, type Wrote } from "./send";
import { linkOf, tenderOf, gardenOf } from "./tender";
import { clockWords } from "./until";
import {
  draftBy,
  historyOf,
  verifiedKey,
  draftKey,
  outKey,
  takerNow,
  handedBackMark,
  keepTaker,
  manualKey,
  queueApproval,
  seenKey,
} from "./drafts";

export const YES = "Yes, let it land";

export const NOT_YET = "Not yet";

export const ANSWERED_ELSEWHERE =
  "this change no longer waits for your yes, so nothing is asked of you here";

export const ASKED_IN_ITS_GARDEN =
  "this change is asked about once, in the garden it is worked on in";

export const YOU_TOOK_IT = "you changed the draft or requested a merge";

const ASKED_ANEW = "a new card asks about this change as it is now";

const ONE_CARD =
  "all that a change needs you for is asked on one card of its own now";

const YOU_SAID_YES = "you said yes to this change";

const YOU_SAID_NOT_YET =
  "you said not yet, so Tend asks again tomorrow or when the change moves on";

const YOU_KEEP_WAITING = "you keep waiting for the checks this asked about";

export const MERGED = "this change is merged";

const CHECKS_FIRST =
  "its checks come first now, and you are asked again if they leave you something to decide";

const ASKED_ONCE_READY = "Tend will ask again once this change is ready";

const EXPLAINED_FIRST =
  "the Tendy working on it first says what the newest version changes, its risks and what prevents them, and you are asked again then, or soon if it does not";

const NOT_YOUR_TURN =
  "something else comes before your yes now, and you are asked again once it is in";

export const MOVED_ON =
  "the change moved on since you were asked, so your yes was not taken: it would be for a version you have not read about. A new card asks about the newest one";

export const ONLY_THE_PERSON =
  "only the person says yes or not yet to a change, on their card or on the pull request itself; nobody's word that they agreed counts";

export const notMergedKey = (ref: PrRef): string => `not-merged:${keyOf(ref)}`;

const adrAt = (head: string): Asking => ({
  covers: `adr:${head}`,
  what: "it is an ADR, a decision that is yours",
  look: "the decision it records",
});

const checkAt = (head: string, name: string): Asking => ({
  covers: checkCovers(head, name),
  what: `${name} failed, and GitHub does not require it`,
  look: "the check on the pull request",
});

const capitalised = (words: string): string =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

const NOT_WITHOUT_YOU = "you asked that nothing lands without you";

const LIST_UNREAD =
  "the list of changes from your merge trains can't be read, so Tend lands no change before your yes to it";

const everyChange = (
  { number }: PrRef,
  head: string,
  what: string,
): Asking => ({
  covers: everyChangeCovers(number, head),
  what,
  look: "the pull request",
});

const turnOf = (open: readonly SetBlock[]): readonly string[] =>
  open.some(({ block }) => block.kind === "review")
    ? []
    : open.flatMap((set) => {
        const { block } = set;
        if (block.kind === "until") return [clockWords(block.at)];
        return block.kind === "ticket" || block.kind === "pr"
          ? [waitName(set)]
          : [];
      });

export const judgingOf = (
  tend: Pick<Tend, "roster" | "world">,
  kept: (key: string) => Json | null,
  ref: PrRef,
  record: PrRecord,
  facts: PrFacts,
  rulings: Rulings,
): Judging | Refused => {
  const now = tend.world.clock.now();
  const key = agreementKey(changeOf(ref, facts));
  const read = decodeAgreement(key, kept(key));
  if (read.kind === "refused") return read;
  const { agreement } = read;
  const history = historyOf(kept, ref, facts);
  const taker = takerNow(kept, ref, facts, record);
  const owner = record.tending;
  const tender = tenderOf(tend, owner);
  const explaining = explainingOf(
    kept(explainedKey(key)),
    kept(pictureKey(key)),
    agreement,
    facts.head,
    tender,
    now,
  );
  const decision = shownKey(
    JSON.stringify([
      facts.head,
      facts.baseRef,
      termsId(agreement.terms),
      agreement.terms?.proof.map((one) =>
        one.kind === "shown"
          ? shownProof(agreement, facts.head, one.what)
          : one,
      ),
      explainedMark(explaining),
      owner?.tendy,
      owner?.tendy
        ? getTendy(tend.roster(), owner.tendy as TendyId)?.parent
        : owner?.garden,
    ]),
  );
  const previous = agreement.yes.find((one) =>
    one.covers.startsWith(`draft:${ref.number}:`),
  );
  const intervention: Intervention | null =
    agreement.terms === null
      ? "unagreed"
      : agreement.pressed !== null ||
          taker === "person" ||
          kept(notMergedKey(ref)) === facts.head
        ? "taken"
        : (taker ??
          (previous && !previous.covers.endsWith(`:${decision}`)
            ? "taken"
            : null));
  const draft =
    intervention === "taken" || intervention === "unknown"
      ? [
          {
            covers: `draft:${ref.number}:${intervention}:${shownKey(JSON.stringify([facts.draft, facts.drafts.log.at(-1)?.id, agreement.pressed]))}:${decision}`,
            what:
              intervention === "unknown"
                ? "Tend cannot tell who made this a draft"
                : "someone changed the draft or requested a merge by hand",
            look: "whether this version may proceed",
          },
        ]
      : [];
  const unagreed = agreement.terms === null;
  const files = asksOf(
    kept(spottedKey(changeOf(ref, facts))),
    facts,
    rulings,
    agreement,
  );
  const older = olderOf(tend, record.carried, agreement, facts.head);
  const sets = openAt(record.blocked, facts.head);
  const until = pausedUntil(sets, now);
  const waits = sets.flatMap((set): Judging["waits"] => {
    const { block } = set;
    if (block.kind === "pr") {
      const why = kept(prerequisiteKey(ref, block.pr));
      if (typeof why === "string")
        return [
          {
            set,
            hold: {
              who: "tender",
              line: `#${block.pr} ${why}`,
              holds: "merge",
            },
          },
        ];
    }
    if (
      block.kind === "review" ||
      block.kind === "approvals" ||
      block.kind === "check"
    )
      return [
        {
          set,
          hold: {
            who: block.kind === "check" ? "ci" : "reviewer",
            line: blockedShort(block),
            holds: "merge",
          },
        },
      ];
    return [];
  });
  const judging: Judging = {
    intervention,
    draftBy: draftBy(facts, history.made, history.seen, history.wasReady),
    tender,
    agreement,
    facts,
    rulings,
    now,
    blocked: sets.length > 0,
    turn: until ? [clockWords(until)] : turnOf(sets),
    paused: until !== 0,
    turnSet:
      sets.find(({ block }) =>
        until !== 0
          ? block.kind === "until" && block.at === until
          : block.kind === "pr" || block.kind === "ticket",
      ) ?? null,
    waits,
    verification: null,
    needs: [
      ...older.flatMap(({ waits }) =>
        waits.kind === "yes" ? [waits.ask] : [],
      ),
      ...draft,
      ...(!unagreed && files.kind === "asks" ? files.asks : []),
      ...(!unagreed && isAdr(facts, rulings) ? [adrAt(facts.head)] : []),
      ...(!unagreed &&
      (everyChangeAsks(rulings, now) || wasOnTrain(kept(CARRIED), ref))
        ? [
            everyChange(
              ref,
              facts.head,
              !everyChangeAsks(rulings, now) && isListUnread(kept(CARRIED))
                ? LIST_UNREAD
                : NOT_WITHOUT_YOU,
            ),
          ]
        : []),
      ...(unagreed
        ? []
        : facts.askedChecks.map((name) => checkAt(facts.head, name))),
    ],
    cleared: files.kind === "asks" ? files.cleared : [],
    older,
    explaining,
    unread: files.kind === "unread" ? files.why : null,
  };
  if (facts.queuePosition === null) return judging;
  const approval = queueApproval(kept(manualKey(ref)));
  if (
    approval === null ||
    approval.entry !== facts.queueEntryId ||
    approval.queued !== cardRevision(mergeCard(judging)) ||
    isHeldByReviewer(facts, rulings, now) ||
    !isSettling(facts, landBlocks(facts, rulings, true, now))
  )
    return judging;
  return { ...judging, needs: [], agreement: { ...agreement, notYet: null } };
};

export const unreadWords = (why: string): string =>
  `its changed files could not be read: ${why}`;

export const judgingNow = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
  facts: PrFacts,
  rulings: Rulings,
): Promise<Judging | Refused> => {
  const unread = await spot(tend, ref, changeOf(ref, facts), facts, rulings);
  const agreed = agreementKey(changeOf(ref, facts));
  const keys = [
    agreed,
    explainedKey(agreed),
    pictureKey(agreed),
    spottedKey(changeOf(ref, facts)),
    draftKey(ref),
    outKey(ref),
    seenKey(ref),
    verifiedKey(ref),
    manualKey(ref),
    notMergedKey(ref),
    CARRIED,
    ...openAt(record.blocked, facts.head).flatMap(({ block }) =>
      block.kind === "pr" ? [prerequisiteKey(ref, block.pr)] : [],
    ),
  ];
  await keepTaker(tend, ref, record, facts);
  const kept = new Map(
    await Promise.all(
      keys.map(async (key) => [key, await tend.store.get(key)] as const),
    ),
  );
  const judging = judgingOf(
    tend,
    (key) => kept.get(key) ?? null,
    ref,
    record,
    facts,
    rulings,
  );
  if ("kind" in judging) return judging;
  const { tending } = record;
  let verification: Judging["verification"] = null;
  if (tending && judging.agreement.terms === null && facts.state === "open") {
    const holder =
      tending.branch === facts.headRef ? tenderOf(tend, tending) : null;
    verification =
      holder && tend.toolsOf(holder).some((tool) => tool === "pr.agree")
        ? { who: "tender", to: holder }
        : {
            who: "tend",
            to: (await gardenOf(tend, tending)) ?? tend.caller.garden,
          };
  }
  return {
    ...judging,
    verification,
    unread: unread === null ? judging.unread : unreadWords(unread),
  };
};

export const asksNow = (tend: Tend, ref: PrRef): boolean =>
  openCards(tend, ref).length > 0;

export const closeCards = async (
  tend: Tend,
  ref: PrRef,
  why: string,
): Promise<void> => {
  for (const one of openCards(tend, ref))
    await (tend.caller.kind === "person"
      ? tend.withdraw(one.ask, why)
      : tend.close(one.ask, why, null));
};

const askedIn = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
): Promise<TendyId> => {
  const own = await gardenOf(tend, tending, true);
  const open = openCards(tend, ref);
  if (
    own !== null &&
    (own === tend.caller.garden ||
      own === callerOf(tend) ||
      open.some((one) => one.from === own))
  )
    return own;
  return open[0]?.from ?? actsFor(tend.caller);
};

const oneCardIn = async (
  tend: Tend,
  ref: PrRef,
  card: Card,
  garden: TendyId,
): Promise<boolean> => {
  const open = openCards(tend, ref);
  const kept = open.find(
    (one) => one.from === garden && isSame(one.card, card),
  );
  let stays = kept !== undefined;
  for (const one of open) {
    if (one === kept) continue;
    const closed = await tend.close(
      one.ask,
      isSame(one.card, card) ? ASKED_IN_ITS_GARDEN : ASKED_ANEW,
      null,
    );
    if (closed.kind === "refused") stays = true;
  }
  return stays;
};

type Words = {
  readonly visual?: string;
  readonly holdsUp: string;
  readonly context: string;
  readonly question: string;
  readonly yes: { readonly label: string; readonly consequence: string };
  readonly notYet: {
    readonly label: string;
    readonly consequence: string;
    readonly call: OfferedCall;
  };
};

type At = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly head: string;
};

const checkWords = (
  ref: At,
  facts: PrFacts,
  names: readonly string[],
): Words => {
  const title = titled(facts.title, named(ref));
  const [them, these] =
    names.length === 1 ? ["it", "this check"] : ["them", "these checks"];
  return {
    holdsUp: `${title} waits for your word on ${these}: ${together(names)}`,
    context: [
      titled(facts.title, linkOf(ref)),
      `${together(names)} failed. GitHub does not require ${them}, and the agreed proof and review are in.`,
    ].join("\n"),
    question: `Land ${title} without ${together(names)}?`,
    yes: {
      label: `Go on without ${them}`,
      consequence: `Covers ${these} at ${short(facts.head)}. A new commit or another failing check asks again.`,
    },
    notYet: {
      label: "Keep waiting",
      consequence: `${facts.draft ? "It stays a draft" : "It does not land"} until ${these} pass${names.length === 1 ? "es" : ""} or a new commit comes. Whoever works on it is told.`,
      call: {
        tool: "pr.sayNotYet",
        input: { ...ref, about: { kind: "checks", checks: [...names] } },
      },
    },
  };
};

const needsLines = (asks: readonly (Asking | Need)[]): readonly string[] => {
  if (asks.length === 0) return [];
  const [only, ...more] = asks;
  if (
    only !== undefined &&
    more.length === 0 &&
    "covers" in only &&
    isToEveryChange(only)
  )
    return [inOneLine(`${capitalised(only.what)}.`)];
  return [
    "",
    "It needs you for:",
    ...asks.map((one) => {
      if ("covers" in one && isToEveryChange(one))
        return inOneLine(`- ${one.what}.`);
      const what = "covers" in one ? one.what : describesNeed(one);
      return inOneLine(`- ${what}. Look at ${one.look}.`);
    }),
  ];
};

const beforeYes = (
  { explaining, agreement, facts }: Judging,
  asks: readonly Asking[],
  schema: SchemaPicture | null,
  nameOf: Names,
): readonly string[] => [
  ...openingLines(openingOf(explaining, agreement, facts, nameOf)),
  ...needsLines(asks),
  ...(schema === null ? [] : ["", ...schema.lines]),
];

const drawnLines = ({ explaining }: Judging): readonly string[] =>
  explaining.kind === "said" && explaining.picture?.kind === "drawn"
    ? pictureLines(explaining.picture)
    : [];

const confirmsFacts = (judging: Judging): boolean => {
  const { explaining, intervention, agreement } = judging;
  const explainedDraft =
    intervention !== null &&
    (explaining.kind === "said" || !!agreement.terms?.needsYou.length);
  return (
    isExplainedFirst(judging) ||
    explainedDraft ||
    drawnLines(judging).length > 0
  );
};

export const confirmationFacts = (
  judging: Judging,
  asks: readonly Asking[],
  names: Names,
): readonly string[] => {
  if (!confirmsFacts(judging)) return [];
  const lines = drawnLines(judging);
  return [
    ...beforeYes(judging, asks, schemaOf(asks), names),
    ...(lines.length === 0 ? [] : ["", ...lines]),
  ];
};

const contextOf = (
  ref: PrRef,
  judging: Judging,
  asks: readonly Asking[],
  nameOf: Names,
): Pick<Words, "context" | "visual"> => {
  const title = titled(judging.facts.title, linkOf(ref));
  if (judging.agreement.terms === null)
    return { context: [title, ...needsLines(asks)].join("\n") };
  const schema = schemaOf(asks);
  const { visual, evidence } = decisionOf(judging, asks, schema, title, nameOf);
  return {
    context: [
      title,
      "",
      ...beforeYes(judging, asks, schema, nameOf),
      ...(evidence.length === 0 ? [] : ["", ...evidence]),
    ].join("\n"),
    visual,
  };
};

const holdsUpOf = ({ facts }: Judging): string =>
  facts.draft ? "opening it for review on GitHub" : "merging it";

const yesWords = (
  ref: At,
  judging: Judging,
  asks: readonly Asking[],
  { head }: Card,
  nameOf: Names,
): Words => {
  const title = titled(judging.facts.title, named(ref));
  const clearing = judging.agreement.terms === null;
  return {
    holdsUp: holdsUpOf(judging),
    ...contextOf(ref, judging, asks, nameOf),
    question: clearing
      ? `Clear the older hold on ${title}?`
      : `May ${title} land?`,
    yes: {
      label: YES,
      consequence: clearing
        ? "You clear this hold. Verification is still needed before Tend can land the change."
        : `Tend ${judging.facts.draft ? "opens it for review on GitHub, and merges" : "merges"} once review, checks and approvals are in. You are asked again if a later push needs a new decision.`,
    },
    notYet: {
      label: NOT_YET,
      consequence:
        "It stays open and does not merge. Tend asks again tomorrow or when it changes.",
      call: {
        tool: "pr.sayNotYet",
        input: {
          ...ref,
          head,
          about: { kind: "change", asked: asks.map((one) => one.what) },
        },
      },
    },
  };
};

const closeOldCards = async (tend: Tend, ref: PrRef): Promise<void> => {
  const read = tend.asksOpen();
  const prefix = `hold:${ref.owner}/${ref.repo}#${ref.number}:`;
  for (const one of read.kind === "asks" ? read.asks : [])
    if (one.key.startsWith(prefix)) await tend.close(one.ask, ONE_CARD, null);
};

const ambiguous = (card: Card | null) =>
  card?.covers.some(
    (cover) => cover.startsWith("draft:") && cover.includes(":unknown:"),
  );

const raiseOne = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  card: Card,
  describe: () => Omit<Trouble, "key">,
): Promise<Answer> => {
  const garden = await askedIn(tend, ref, tending);
  if (await oneCardIn(tend, ref, card, garden)) return done("asked", "already");
  if (
    ambiguous(card) &&
    askedNumbers(tend, ref).some(
      (number) =>
        number !== ref.number &&
        openCards(tend, { ...ref, number }).some((one) => ambiguous(one.card)),
    )
  )
    return done("asked", "later");
  const trouble = { ...describe(), key: cardKey(ref, card) };
  const raised = await (garden === tend.caller.garden
    ? tend.gardenTrouble(trouble)
    : tend.trouble(trouble));
  await oneCardIn(tend, ref, card, await askedIn(tend, ref, tending));
  return raised;
};

const whyEnded = ({ state }: PrFacts): string | null => {
  if (state === "open") return null;
  return state === "merged" ? MERGED : "this change is closed on GitHub";
};

const isSettling = (facts: PrFacts, waits: readonly Gate[]): boolean =>
  waits.every(
    ({ gate }) =>
      (gate === "ciGreen" && facts.ci === "running") ||
      (gate === "noConflict" && facts.mergeable === "UNKNOWN"),
  );

const keepOpen = async (
  tend: Tend,
  ref: PrRef,
  card: Card,
  why: string,
): Promise<Answer> => {
  if (openCards(tend, ref).some((one) => isSameButRunning(one.card, card)))
    return done("asked", "already");
  await closeCards(tend, ref, why);
  return done("asked", "later");
};

export const mergeCard = (judging: Judging): Card => ({
  asks: "merge",
  head: judging.facts.head,
  covers: [
    ...openNeeds(judging)
      .filter((one) => !isAboutCheck(one))
      .map((one) => one.covers),
    ...checksCover(judging.facts.head, judging.facts.optionalRed),
    shownKey(
      JSON.stringify([
        judging.facts.baseRef,
        judging.facts.mergeQueue,
        judging.facts.mergeMethods,
        judging.agreement.review,
        deferred(judging),
      ]),
    ),
  ],
  shows: confirmsFacts(judging)
    ? shownOnCard(judging, openNeeds(judging))
    : null,
});

const askMerge = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  judging: Judging,
): Promise<Answer> => {
  const { facts, rulings, now } = judging;
  const card = mergeCard(judging);
  const waits = mergeWaits(judging);
  if (
    waits === "held" ||
    !isSettling(facts, waits) ||
    facts.autoMerge ||
    isHeldByReviewer(facts, rulings, now) ||
    deferred(judging)
  ) {
    await closeCards(
      tend,
      ref,
      isHeldByReviewer(facts, rulings, now)
        ? "a reviewer holds this version"
        : ASKED_ONCE_READY,
    );
    return done("asked", "nothing");
  }
  if (!mayMerge(judging)) return keepOpen(tend, ref, card, ASKED_ONCE_READY);
  const pull = { owner: ref.owner, repo: ref.repo, number: ref.number };
  const at = { ...pull, head: facts.head };
  const title = titled(facts.title, named(ref));
  return raiseOne(tend, ref, tending, card, () => ({
    holdsUp: `${title} waits for your answer`,
    context: [
      `${titled(facts.title, linkOf(ref))} has the approvals it needs, and ${
        facts.optionalRed.length === 0
          ? "its checks pass"
          : `the checks GitHub requires pass. ${together(facts.optionalRed)} failed`
      }.`,

      ...confirmationFacts(judging, openNeeds(judging), namesOf(tend)),
    ].join("\n"),
    questions: [
      {
        question: `Merge ${title}?`,
        options: [
          {
            label: "Merge it",
            consequence: `${mergeWords(facts).does} ${facts.baseRef} at ${short(facts.head)}.`,
            lean: false,
            whole: null,
            call: {
              tool: "pr.merge",
              input: { ...at, how: null, revision: cardKey(ref, card) },
            },
          },

          {
            label: NOT_YET,
            consequence:
              "Nothing merges. Tend asks again tomorrow or when the change moves on.",
            lean: false,
            whole: null,
            call: {
              tool: "pr.sayNotYet",
              input: { ...at, about: { kind: "merge" } },
            },
          },
        ],
        several: false,
      },
    ],
    wait: { kind: "blocks" },
    answerBy: stampOf(tend.world.clock.now() + DAY_MS),
  }));
};

type YesNow =
  | { readonly kind: "asked" }
  | { readonly kind: "running" }
  | { readonly kind: "none"; readonly why: string };

const yesNow = (judging: Judging, asks: readonly Asking[]): YesNow => {
  const { facts, agreement, turn } = judging;
  const none = (why: string): YesNow => ({ kind: "none", why });
  const ended = whyEnded(facts);
  if (ended !== null) return none(ended);
  if (deferred(judging)) return none(YOU_SAID_NOT_YET);
  if (judging.paused) return none(NOT_YOUR_TURN);
  if (agreement.terms === null)
    return asks.length ? { kind: "asked" } : none(NOT_YOUR_TURN);
  const isRunning = facts.ci === "running";
  if (!isRunning && !isCiIn(facts)) return none(CHECKS_FIRST);
  if (!isRunning && asks.length === 0) return none(ANSWERED_ELSEWHERE);
  const isLater = agreementHolds(judging).some(
    (one) =>
      !isExplanation(one) &&
      one.who !== "person" &&
      !(one.who === "ci" && isRunning) &&
      !(one.who === "ourReviewer" && agreement.review === null),
  );
  if (isLater || turn.length > 0) return none(NOT_YOUR_TURN);
  return { kind: isRunning ? "running" : "asked" };
};

const evidenceMark = (
  { agreement, facts, intervention }: Judging,
  asks: readonly Asking[],
): string =>
  shownKey(
    JSON.stringify([
      agreement.terms?.proof.map((one) => {
        if (one.kind === "check") return one;
        const shown = shownProof(agreement, facts.head, one.what);
        return [one.what, shown?.result, shown?.evidence];
      }),
      asks.filter((one) => !isAboutCheck(one)).map((one) => one.look),
      ...(intervention === null
        ? []
        : [
            intervention,
            agreement.terms?.needsYou,
            facts.drafts.log.at(-1)?.id,
          ]),
    ]),
  );

const shownOnCard = (
  judging: Judging,
  asks: readonly Asking[],
): Card["shows"] => ({
  explained: explainedMark(judging.explaining),
  evidence: evidenceMark(judging, asks),
  checks: checksShown(judging.explaining, judging.agreement, judging.facts),
});

export const yesCard = (judging: Judging, asks: readonly Asking[]): Card => {
  const { agreement, facts } = judging;
  const covers = asks.map((one) => one.covers);
  return agreement.terms === null
    ? { asks: "yes", head: null, covers, shows: null }
    : {
        asks: "yes",
        head: facts.head,
        covers: [
          ...new Set([
            ...covers,
            ...checksCover(facts.head, unsaid(agreement, facts)),
          ]),
        ],
        shows: isExplainedFirst(judging) ? shownOnCard(judging, asks) : null,
      };
};

export const askYes = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  { judging, asks, next, own, verification }: Progress,
): Promise<Answer> => {
  const { facts } = judging;
  await closeOldCards(tend, ref);
  if (next === null || !tending) {
    await closeCards(
      tend,
      ref,
      whyEnded(facts) ?? "Tend is not working on this change.",
    );
    return done("asked", "nothing");
  }
  if (judging.agreement.terms === null && asks.length === 0) {
    await closeCards(tend, ref, "This change first needs a verification plan.");
    if (!verification) return done("asked", "later");
    const { to } = verification;
    const sent = await tellOnce(
      tend,
      `proof-needed:${keyOf(ref)}`,
      to,
      `${to}:${facts.headRef}`,
      verification.who === "tend"
        ? `${linkOf(ref)} needs verification. No active Tendy can verify its branch. Arrange verification in this garden before landing it.`
        : `${linkOf(ref)} needs a verification plan. Name the proof with pr.agree and record the result at this version with pr.proved.`,
    );
    return sent.kind === "unsaid" || sent.kind === "unkept"
      ? refused(
          "unreachable",
          sent.kind === "unsaid"
            ? sent.why
            : "Tend could not save the verification request.",
        )
      : done("asked", "proof");
  }
  if (
    judging.intervention !== null &&
    judging.agreement.terms !== null &&
    !facts.draft &&
    own.every((one) => one.who === "person" || one.who === "ci")
  )
    return askMerge(tend, ref, tending, judging);
  const now = yesNow(judging, asks);
  if (now.kind === "none") {
    await closeCards(tend, ref, now.why);
    return done("asked", "nothing");
  }
  const card = yesCard(judging, asks);
  if (now.kind === "running") return keepOpen(tend, ref, card, CHECKS_FIRST);
  const { agreement, explaining } = judging;
  if (explaining.kind === "said")
    await endWait(tend, agreementKey(changeOf(ref, facts)));
  else if (isExplainedFirst(judging)) {
    const tender = tenderOf(tend, tending);
    const told =
      tender === null
        ? null
        : await askToExplain(tend, ref, facts, agreement, tender);
    if (explaining.kind !== "nobody")
      return told?.kind === "refused"
        ? told
        : keepOpen(tend, ref, card, EXPLAINED_FIRST);
  }
  const at = {
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    head: facts.head,
  };
  return raiseOne(tend, ref, tending, card, () => {
    const words = asks.every(isAboutCheck)
      ? checkWords(at, facts, facts.askedChecks)
      : yesWords(at, judging, asks, card, namesOf(tend));
    return {
      holdsUp: words.holdsUp,
      context: words.context,
      ...(words.visual === undefined ? {} : { visual: words.visual }),
      questions: [
        {
          question: words.question,
          options: [
            {
              ...words.yes,
              lean: false,
              whole: null,
              call: {
                tool: "pr.sayYes",
                input: {
                  ...at,
                  covers: asks.map((one) => one.covers),
                  revision: cardKey(ref, card),
                },
              },
            },
            {
              ...words.notYet,
              lean: false,
              whole: null,
              call: words.notYet.call,
            },
          ],
          several: false,
        },
      ],
      wait: { kind: "blocks" },
      answerBy: stampOf(tend.world.clock.now() + DAY_MS),
    };
  });
};

export const askYesOn = async (tend: Tend, ref: PrRef): Promise<Answer> => {
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return { kind: "refused", refusal: ruled.refusal };
  const [record, found] = await Promise.all([
    readRecord(tend, ref),
    byClock(tend) ? forLook(tend, ref, TELLING) : fresh(tend, ref, "all"),
  ]);
  if (record.kind === "refused") return refused(record.refusing, record.why);
  if (found.kind === "delayed") return done("asked", "later");
  if (found.kind !== "found") return refused(found.refusing, found.why);
  const judging = await judgingNow(
    tend,
    ref,
    record.record,
    found.facts,
    ruled.rulings,
  );
  return "kind" in judging
    ? refused(judging.refusing, judging.why)
    : askYes(tend, ref, record.record.tending, progressOf(judging));
};

export type Said = PrRef & {
  readonly head: string;
  readonly covers: readonly string[];
  readonly revision?: string;
};

export type NotYetAbout =
  | { readonly kind: "change"; readonly asked: readonly string[] }
  | { readonly kind: "checks"; readonly checks: readonly string[] }
  | { readonly kind: "merge" };

const names = list(text);

const lines = {
  ...names,
  decode: ((value, where, refuse) => {
    const named = names.decode(value, where, refuse);
    return named.length === 0 ? refuse(`${where} names nothing`) : named;
  }) satisfies typeof names.decode,
  schema: { type: "array", items: { type: "string" }, minItems: 1 },
};

export const notYetAbout = union<NotYetAbout>({
  change: { asked: lines },
  checks: { checks: lines },
  merge: {},
});

export type SaidNotYet = PrRef & {
  readonly head: string | null;
  readonly about: NotYetAbout;
};

const factsFor = async (tend: Tend, ref: PrRef) => {
  if (actingOf(tend).kind !== "person") return denied(ONLY_THE_PERSON);
  return fresh(tend, ref, "review");
};

export const sayYes = async (tend: Tend, said: Said): Promise<Wrote> => {
  const ref = { owner: said.owner, repo: said.repo, number: said.number };
  const guarded =
    said.revision !== undefined ||
    tend.madeBy.kind === "pressed" ||
    (tend.madeBy.kind === "offered" && String(tend.madeBy.toolkit) === "pr");
  if (actingOf(tend).kind !== "person") return denied(ONLY_THE_PERSON);
  const found = await fresh(tend, ref, guarded ? "all" : "review");
  if (found.kind !== "found") return found;
  const key = agreementKey(changeOf(ref, found.facts));
  if (guarded) {
    const record = await readRecord(tend, ref);
    if (record.kind === "refused") return record;
    const ruled = rulingsOf(tend);
    if (ruled.kind === "refused") return invalid(ruled.refusal.why);
    const prepared = await judgingNow(
      tend,
      ref,
      record.record,
      found.facts,
      ruled.rulings,
    );
    if ("kind" in prepared) return prepared;
    if (prepared.unread !== null) return invalid(prepared.unread);
  }
  if (said.head !== found.facts.head) {
    const read = decodeAgreement(key, await tend.store.get(key));
    if (read.kind === "refused") return read;
    if (
      read.agreement.terms !== null ||
      !said.covers.every((one) => one.startsWith("held:"))
    ) {
      if (guarded) await askYesOn(tend, ref);
      return invalid(MOVED_ON);
    }
  }
  const changed = await changeAgreement(tend, key, (kept, stored, writes) => {
    if (
      said.covers.some(
        (covers) =>
          isToEveryChange({ covers }) &&
          (covers !== everyChangeCovers(ref.number, found.facts.head) ||
            covers !== everyChangeCovers(ref.number, said.head)),
      )
    )
      return invalid(MOVED_ON);
    if (guarded) {
      const record = decodeRecord(keyOf(ref), stored.get(keyOf(ref)));
      if (record.kind === "refused") return record;
      const ruled = rulingsOf(tend);
      if (ruled.kind === "refused") return invalid(ruled.refusal.why);
      const judging = judgingOf(
        tend,
        (key) => stored.get(key),
        ref,
        record.record,
        found.facts,
        ruled.rulings,
      );
      if ("kind" in judging) return judging;
      const { asks } = progressOf(judging);
      const card = yesCard(judging, asks);
      const now = yesNow(judging, asks);
      const runningCard =
        now.kind === "running" &&
        openCards(tend, ref).some(
          ({ card: open }) =>
            open !== null &&
            said.revision === cardKey(ref, open) &&
            open.shows?.explained === card.shows?.explained &&
            open.shows?.evidence === card.shows?.evidence &&
            isSameButRunning(open, card),
        );
      if (
        (said.revision !== cardKey(ref, card) && !runningCard) ||
        JSON.stringify(said.covers) !==
          JSON.stringify(asks.map((one) => one.covers)) ||
        (now.kind !== "asked" && !runningCard)
      )
        return invalid(MOVED_ON);
      if (judging.intervention !== null && kept.terms !== null) {
        if (
          (!found.facts.drafts.whole && found.facts.drafts.log.length === 0) ||
          Array.isArray(stored.get(manualKey(ref))) ||
          !record.record.tending
        )
          return invalid(MOVED_ON);
        writes.set(manualKey(ref), null);
        writes.set(draftKey(ref), handedBackMark(found.facts));
        writes.set(outKey(ref), null);
        writes.set(notMergedKey(ref), null);
        return saidYes(
          {
            ...kept,
            pressed: null,
            yes: kept.yes.filter(
              (one) => !one.covers.startsWith(`draft:${ref.number}:`),
            ),
          },
          said.covers,
          tend.world.clock.now(),
        );
      }
    } else if (said.covers.some((one) => one.startsWith("draft:")))
      return invalid(MOVED_ON);
    return saidYes(kept, said.covers, tend.world.clock.now());
  });
  if (changed.kind === "refused") {
    if (guarded) await askYesOn(tend, ref);
    return changed;
  }
  await endWait(tend, key);
  await closeCards(tend, ref, YOU_SAID_YES);
  return wrote({ yes: said.covers });
};

const unreached = (why: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "unreachable",
  why: `the change waits, but nobody was told: ${why}`,
});

export const notYetWords = (link: string, asked: readonly string[]): string =>
  `The person looked at ${link} and said not yet to: ${asked.join("; ")}. Tend will ask again tomorrow or when the change moves on.`;

const told = async (
  tend: Tend,
  ref: PrRef,
  head: string,
  words: string,
): Promise<Wrote> => {
  const record = await readRecord(tend, ref);
  const tending = record.kind === "kept" ? record.record.tending : null;
  const to =
    tenderOf(tend, tending) ??
    (await gardenOf(tend, tending)) ??
    tend.caller.garden;
  const mailed = await tend.mail(to as TendyId, words);
  return mailed.kind === "refused"
    ? unreached(mailed.refusal.why)
    : wrote({ notYet: head, told: to });
};

export const keepWaitingWords = (
  link: string,
  checks: readonly string[],
): string =>
  `The person looked at ${link} and keeps waiting for ${together(checks)}, which failed at its head and which GitHub does not require. It goes on once ${checks.length === 1 ? "that check passes" : "those checks pass"}. If the change broke ${checks.length === 1 ? "it" : "them"}, fix it and push; if a rerun is enough, ask for one; if it cannot pass before the merge, tell the person why.`;

export const sayNotYet = async (
  tend: Tend,
  said: SaidNotYet,
): Promise<Wrote> => {
  const ref = { owner: said.owner, repo: said.repo, number: said.number };
  const found = await factsFor(tend, ref);
  if (found.kind !== "found") return found;
  const head = said.head ?? found.facts.head;
  const { about } = said;
  if (head !== found.facts.head) return invalid(MOVED_ON);
  const at = tend.world.clock.now();
  const changed = await changeAgreement(
    tend,
    agreementKey(changeOf(ref, found.facts)),
    (kept) =>
      about.kind === "checks"
        ? saidToWait(kept, checksCover(head, about.checks), at)
        : saidNotYet(kept, head, at),
  );
  if (changed.kind === "refused") return changed;
  await endWait(tend, agreementKey(changeOf(ref, found.facts)));
  if (about.kind === "merge") {
    await closeCards(tend, ref, YOU_SAID_NOT_YET);
    return wrote({ notYet: head, told: null });
  }
  const link = linkOf(ref);
  const [why, words] =
    about.kind === "checks"
      ? [YOU_KEEP_WAITING, keepWaitingWords(link, about.checks)]
      : [YOU_SAID_NOT_YET, notYetWords(link, about.asked)];
  await closeCards(tend, ref, why);
  return told(tend, ref, head, words);
};

export const heldBy = (judging: Judging): readonly string[] =>
  agreementHolds(judging).map((one) => one.line);
