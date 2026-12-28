import {
  actsFor,
  callerOf,
  done,
  getTendy,
  refused,
  stampOf,
  standsIn,
  titled,
  type Answer,
  type Json,
  type OfferedCall,
  type Tend,
  type TendyId,
  type Trouble,
} from "tend";

import { byClock } from "../github/client";
import type { PrFacts } from "../github/facts";
import { agreedForOpen } from "./agreed-for";
import { atWrite } from "./at-write";
import {
  cardKey,
  isSame,
  isSameButRunning,
  openCards,
  type Card,
} from "./card";
import { awaitedKey, unsaid } from "./checks";
import { unedited } from "./depends";
import { actingOf } from "./acting";
import { changeAgreement } from "./agreeing";
import { openAt } from "./blocks";
import {
  agreementHolds,
  agreementKey,
  changeOf,
  checkCovers,
  decodeAgreement,
  everyChangeCovers,
  isAboutCheck,
  mayMerge,
  mergeWaits,
  openNeeds,
  saidNotYet,
  saidYes,
  type Agreement,
  type Asking,
  type Judging,
  type ManualWhy,
} from "./agreement";
import {
  forLook,
  fresh,
  invalid,
  TELLING,
  type PrRef,
  type Refused,
} from "./reads";
import { isListed, manualOf } from "./manual";
import { mergeWords } from "./merge-method";
import { CARRIED, isCarried, isListUnread, wasOnTrain } from "./old-trains";
import { olderOf } from "./older";
import {
  keyOf,
  readRecord,
  type Block,
  type PrRecord,
  type Tending,
} from "./record";
import { isAdr, isCiIn, isHeldByReviewer, type Gate } from "./gates";
import { asksOf, spot, spottedKey } from "./hazards";
import { together } from "./reviewers";
import { everyChangeAsks, rulingsOf, type Rulings } from "./rulings";
import { denied, named, short, wrote, type Wrote } from "./send";
import { linkOf, tenderOf } from "./tender";
import { clockWords } from "./until";
import {
  draftKey,
  takerNow,
  keepTaker,
  manualKey,
  seenKey,
  handedBackMark,
} from "./drafts";

const DAY_MS = 24 * 60 * 60_000;

export const YES = "Yes, let it land";

export const NOT_YET = "Not yet";

export const ANSWERED_ELSEWHERE =
  "this change no longer waits for your yes, so nothing is asked of you here";

export const ASKED_IN_ITS_GARDEN =
  "this change is asked about once, in the garden it is worked on in";

export const YOU_TOOK_IT = "you took this change over";

const ASKED_ANEW = "a new card asks about this change as it is now";

const ONE_CARD =
  "all that a change needs you for is asked on one card of its own now";

const YOU_SAID_YES = "you said yes to this change";

const YOU_SAID_NOT_YET =
  "you said not yet to this commit, so you are asked again at the next one";

const YOU_KEEP_WAITING = "you keep waiting for the checks this asked about";

const YOU_LET_TEND =
  "you let Tend land this change, once it is agreed how to verify it";

const HANDED_BACK = "you handed this change back to Tend";

export const MERGED = "this change is merged";

const CHECKS_FIRST =
  "its checks come first now, and you are asked again if they leave you something to decide";

const LIST_ASKS = "the card with your manual changes asks who lands this one";

const NOBODY_KNOWS =
  "Tend has no note of whether you took this change over, so only you land it until you hand it back";

const ASKED_ONCE_READY =
  "only you mark this change ready and merge it, and you are asked once it can merge";

const NOT_YOUR_TURN =
  "something else comes before your yes now, and you are asked again once it is in";

export const ONLY_THE_PERSON =
  "only the person says yes or not yet to a change, on their card or on the pull request itself; nobody's word that they agreed counts";

/** What notMergedKey holds once the person lets Tend land a change with nothing agreed yet: the Tendy asked for its proof, without whom the change is the person's again. */
export const askedOf = (tendy: TendyId): string => `asked:${tendy}`;

/** The commit at which the person said not yet to merging a manual change, apart from a not yet to what an agreed one asks. */
export const notMergedKey = (ref: PrRef): string => `not-merged:${keyOf(ref)}`;

// What an ADR decides is all of it, so a yes is to the head the person read.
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

const NOT_WITHOUT_YOU = "you asked that nothing lands without you";

const LIST_UNREAD =
  "the list of changes from your merge trains can't be read, so Tend lands no change before your yes to it";

const everyChange = ({ number }: PrRef, what: string): Asking => ({
  covers: everyChangeCovers(number),
  what,
  look: "the pull request",
});

// What must land first. While a review is waited for, too, the change stays open for it.
const turnOf = (open: readonly Block[]): readonly string[] =>
  open.some((block) => block.kind === "review")
    ? []
    : open.flatMap((block) => {
        if (block.kind === "pr") return [`#${block.pr}`];
        if (block.kind === "until") return [clockWords(block.at)];
        return block.kind === "ticket" ? [block.ticket] : [];
      });

/** Everything a change is judged on, from what is kept now: the one way any caller gets a Judging. */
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
  const manual = manualOf(agreement, takerNow(kept, ref, facts, record));
  const files = asksOf(
    kept(spottedKey(changeOf(ref, facts))),
    facts,
    rulings,
    agreement,
  );
  const older = olderOf(tend, record.carried, agreement, facts.head);
  const open = openAt(record.blocked, facts.head).map((set) => set.block);
  return {
    manual,
    agreement,
    facts,
    rulings,
    now,
    blocked: open.length > 0,
    turn: turnOf(open),
    needs: [
      ...older.flatMap(({ waits }) =>
        waits.kind === "yes" ? [waits.ask] : [],
      ),
      ...(!manual && files.kind === "asks" ? files.asks : []),
      ...(!manual && isAdr(facts, rulings) ? [adrAt(facts.head)] : []),
      ...(!manual &&
      (everyChangeAsks(rulings, now) || wasOnTrain(kept(CARRIED), ref))
        ? [
            everyChange(
              ref,
              !everyChangeAsks(rulings, now) && isListUnread(kept(CARRIED))
                ? LIST_UNREAD
                : NOT_WITHOUT_YOU,
            ),
          ]
        : []),
      ...(manual
        ? []
        : facts.askedChecks.map((name) => checkAt(facts.head, name))),
    ],
    cleared: files.kind === "asks" ? files.cleared : [],
    older,
    unread: files.kind === "unread" ? files.why : null,
  };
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
  const keys = [
    agreementKey(changeOf(ref, facts)),
    spottedKey(changeOf(ref, facts)),
    draftKey(ref),
    seenKey(ref),
    manualKey(ref),
    CARRIED,
  ];
  const kept = new Map(
    await Promise.all(
      keys.map(async (key) => [key, await tend.store.get(key)] as const),
    ),
  );
  await keepTaker(tend, ref, record, facts);
  if (facts.state === "open")
    await agreedForOpen(tend, agreementKey(changeOf(ref, facts)), ref.number);
  const judging = judgingOf(
    tend,
    (key) => kept.get(key) ?? null,
    ref,
    record,
    facts,
    rulings,
  );
  return "kind" in judging || unread === null
    ? judging
    : { ...judging, unread: unreadWords(unread) };
};

/** Whether a card asks the person about this change now. */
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

// Where its tender stands now, or, with nobody on it, where it is kept.
const gardenOf = (tend: Tend, tending: Tending | null): TendyId | null => {
  const tender = tenderOf(tend, tending);
  const entry = tender === null ? null : getTendy(tend.roster(), tender);
  return entry === null
    ? ((tending?.garden as TendyId | undefined) ?? null)
    : standsIn(entry);
};

/** The garden a change is asked about in: its own, or, while the caller cannot ask there and it has no card, wherever one is open, or the caller's. */
const askedIn = (tend: Tend, ref: PrRef, tending: Tending | null): TendyId => {
  const own = gardenOf(tend, tending);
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

/** Closes every card but one that asks this in the garden given, and says whether any is still open: one being answered stays. */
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

const evidenceLines = (kept: Agreement, head: string): readonly string[] =>
  kept.shown
    .filter((one) => one.head === head)
    .map((one) => `- ${one.what}: ${one.evidence}`);

type Words = {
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
      call: { tool: "pr.waitForChecks", input: { ...ref, checks: [...names] } },
    },
  };
};

const contextOf = (
  ref: PrRef,
  { manual, agreement, facts }: Judging,
  asks: readonly Asking[],
): string => {
  const evidence = evidenceLines(agreement, facts.head);
  return [
    `${titled(facts.title, linkOf(ref))} needs you for:`,
    ...asks.map((one) => `- ${one.what}. Look at ${one.look}.`),
    ...(manual === null
      ? [
          ...(evidence.length === 0 ? [] : ["What proves it:", ...evidence]),
          facts.draft
            ? "It waits for your yes before it is marked ready for review."
            : "Tend waits for your yes before landing it.",
        ]
      : []),
  ].join("\n");
};

const yesWords = (
  ref: At,
  judging: Judging,
  asks: readonly Asking[],
  { head }: Card,
): Words => {
  const title = titled(judging.facts.title, named(ref));
  const manual = judging.manual !== null;
  return {
    holdsUp: manual
      ? `${title} has an older hold for you`
      : `${title} needs your yes before it can leave draft`,
    context: contextOf(ref, judging, asks),
    question: manual
      ? `Clear the older hold on ${title}?`
      : `May ${title} land?`,
    yes: {
      label: YES,
      consequence: manual
        ? "You clear this hold. The pull request stays manual."
        : "Tend still waits for review, checks and GitHub's approvals before merging. You are asked again only if a later push changes what you decided on, or adds something new to decide.",
    },
    notYet: {
      label: NOT_YET,
      consequence:
        "It stays open and does not merge. Whoever works on it is told, and you are asked again at its next head.",
      call: {
        tool: "pr.sayNotYet",
        input: { ...ref, head, asked: asks.map((one) => one.what) },
      },
    },
  };
};

// A version before agreements asked about each hold on a card of its own, whose Done lifts nothing any more.
const closeOldCards = async (tend: Tend, ref: PrRef): Promise<void> => {
  const read = tend.asksOpen();
  const prefix = `hold:${ref.owner}/${ref.repo}#${ref.number}:`;
  for (const one of read.kind === "asks" ? read.asks : [])
    if (one.key.startsWith(prefix)) await tend.close(one.ask, ONE_CARD, null);
};

const raiseOne = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  card: Card,
  words: Omit<Trouble, "key">,
): Promise<Answer> => {
  const garden = askedIn(tend, ref, tending);
  if (await oneCardIn(tend, ref, card, garden)) return done("asked", "already");
  const trouble = { ...words, key: cardKey(ref, card) };
  // The head of a garden stands in the one above, so in its own it asks as itself.
  const raised = await (garden === tend.caller.garden
    ? tend.gardenTrouble(trouble)
    : tend.trouble(trouble));
  // Another look may have raised one meanwhile, here or in another garden, and both must keep the same one.
  await oneCardIn(tend, ref, card, askedIn(tend, ref, tending));
  return raised;
};

const whyEnded = ({ state }: PrFacts): string | null => {
  if (state === "open") return null;
  return state === "merged" ? MERGED : "this change is closed on GitHub";
};

const MANUAL_WORDS: Readonly<Record<Exclude<ManualWhy, "unknown">, string>> = {
  taken: "You took it over, so Tend does not merge it.",
  unagreed: "Nobody agreed how it is verified, so Tend does not merge it.",
};

const wayBack = (
  { owner, repo, number }: PrRef,
  why: ManualWhy,
  isTended: boolean,
): Trouble["questions"][number]["options"] => {
  const plain = { lean: false, whole: null };
  if (why !== "unagreed")
    return [
      {
        ...plain,
        label: "Hand back to Tend",
        consequence: "Tend merges it once its agreed proof and review are in.",
        call: { tool: "pr.handBack", input: { owner, repo, number } },
      },
    ];
  // With no Tendy on it there is nobody to agree a proof.
  return isTended
    ? [
        {
          ...plain,
          label: "Let Tend land it",
          consequence:
            "Its Tendy is first asked how to verify it. Tend merges it once that proof and its review are in.",
          call: {
            tool: "pr.letTendLand",
            input: { owner, repo, number },
          },
        },
      ]
    : [];
};

const isSettling = (facts: PrFacts, waits: readonly Gate[]): boolean =>
  waits.every(
    ({ gate }) =>
      (gate === "ciGreen" && facts.ci === "running") ||
      (gate === "noConflict" && facts.mergeable === "UNKNOWN"),
  );

/** Why no card asks the person to merge a manual change, as the card that did closes with it, or null where one does. */
const whyNoMerge = (
  judging: Judging,
  why: ManualWhy,
  isOnList: boolean,
): string | null => {
  const { facts, rulings, now } = judging;
  const ended = whyEnded(facts);
  if (ended !== null) return ended;
  if (facts.autoMerge || facts.queuePosition !== null)
    return "this change merges by itself on GitHub now";
  if (isHeldByReviewer(facts, rulings, now))
    return "a reviewer holds this commit for a look of their own, and you are asked once that ends";
  if (isOnList) return LIST_ASKS;
  if (why === "unknown") return NOBODY_KNOWS;
  const waits = mergeWaits(judging);
  return waits === "held" || !isSettling(facts, waits)
    ? ASKED_ONCE_READY
    : null;
};

/** While checks run again, or GitHub looks for conflicts again, no card is raised, and one that is open stays while it asks the same. */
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

const checksCover = (
  { head }: PrFacts,
  names: readonly string[],
): readonly string[] => names.map((name) => checkCovers(head, name));

/** The one card for a manual change that waits for the person alone: it offers the merge at this head, or the way back to Tend. */
const askMerge = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  judging: Judging,
  why: ManualWhy,
): Promise<Answer> => {
  const { facts } = judging;
  const card: Card = {
    asks: "merge",
    head: facts.head,
    covers: checksCover(facts, facts.optionalRed),
  };
  const held = await tend.store.get(notMergedKey(ref));
  const tender = tenderOf(tend, tending);
  const isGiven =
    why === "unagreed" && tender !== null && held === askedOf(tender);
  const no =
    (held === facts.head ? YOU_SAID_NOT_YET : null) ??
    (isGiven ? YOU_LET_TEND : null) ??
    whyNoMerge(judging, why, await isListed(tend, ref));
  if (no !== null || why === "unknown") {
    await closeCards(tend, ref, no ?? NOBODY_KNOWS);
    return done("asked", "nothing");
  }
  if (!mayMerge(judging)) return keepOpen(tend, ref, card, ASKED_ONCE_READY);
  const pull = { owner: ref.owner, repo: ref.repo, number: ref.number };
  const at = { ...pull, head: facts.head };
  const title = titled(facts.title, named(ref));
  return raiseOne(tend, ref, tending, card, {
    holdsUp: `${title} is ready, and only you merge it`,
    context: [
      `${titled(facts.title, linkOf(ref))} has the approvals it needs, and ${
        facts.optionalRed.length === 0
          ? "its checks pass"
          : `the checks GitHub requires pass. ${together(facts.optionalRed)} failed`
      }.`,
      MANUAL_WORDS[why],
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
            call: { tool: "pr.merge", input: { ...at, how: null } },
          },
          ...wayBack(ref, why, tender !== null),
          {
            label: NOT_YET,
            consequence:
              "Nothing merges. You are asked again at its next commit.",
            lean: false,
            whole: null,
            call: { tool: "pr.sayNotYet", input: { ...at, asked: [] } },
          },
        ],
        several: false,
      },
    ],
    wait: { kind: "blocks" },
    answerBy: stampOf(tend.world.clock.now() + DAY_MS),
  });
};

/** Whether a yes is asked for now: one may be, only a card that is open may stay while checks run again, or none is, as the card that did closes with why. */
type YesNow =
  | { readonly kind: "asked" }
  | { readonly kind: "running" }
  | { readonly kind: "none"; readonly why: string };

const yesNow = (judging: Judging, asks: readonly Asking[]): YesNow => {
  const { facts, agreement, manual, turn } = judging;
  const none = (why: string): YesNow => ({ kind: "none", why });
  const ended = whyEnded(facts);
  if (ended !== null) return none(ended);
  if (agreement.notYet?.head === facts.head) return none(YOU_SAID_NOT_YET);
  if (manual !== null) return { kind: "asked" };
  const isRunning = facts.ci === "running";
  if (!isRunning && !isCiIn(facts)) return none(CHECKS_FIRST);
  if (!isRunning && asks.length === 0) return none(ANSWERED_ELSEWHERE);
  const isLater = agreementHolds(judging).some(
    ({ who }) =>
      who !== "person" &&
      !(who === "ci" && isRunning) &&
      !(who === "ourReviewer" && agreement.review === null),
  );
  if (isLater || turn.length > 0) return none(NOT_YOUR_TURN);
  return { kind: isRunning ? "running" : "asked" };
};

// On a manual change the person clears a hold, which no commit and no check changes.
const yesCard = (
  { manual, agreement, facts }: Judging,
  asks: readonly Asking[],
): Card => {
  const covers = asks.map((one) => one.covers);
  return manual !== null
    ? { asks: "yes", head: null, covers }
    : {
        asks: "yes",
        head: facts.head,
        covers: [
          ...new Set([
            ...covers,
            ...checksCover(facts, unsaid(agreement, facts)),
          ]),
        ],
      };
};

/** Raises the one card that asks the person about a change, for their yes or, on a manual one, for the merge, and closes it once it is no longer theirs to answer. */
export const askYes = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  judging: Judging,
): Promise<Answer> => {
  const { facts } = judging;
  await closeOldCards(tend, ref);
  const asks = openNeeds(judging);
  if (judging.manual !== null && asks.length === 0)
    return askMerge(tend, ref, tending, judging, judging.manual.why);
  const now = yesNow(judging, asks);
  if (now.kind === "none") {
    await closeCards(tend, ref, now.why);
    return done("asked", "nothing");
  }
  const card = yesCard(judging, asks);
  if (now.kind === "running") return keepOpen(tend, ref, card, CHECKS_FIRST);
  const at = {
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    head: facts.head,
  };
  const words = asks.every(isAboutCheck)
    ? checkWords(at, facts, facts.askedChecks)
    : yesWords(at, judging, asks, card);
  return raiseOne(tend, ref, tending, card, {
    holdsUp: words.holdsUp,
    context: words.context,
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
              input: { ...at, covers: asks.map((one) => one.covers) },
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
  });
};

export const askYesOn = async (tend: Tend, ref: PrRef): Promise<Answer> => {
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return { kind: "refused", refusal: ruled.refusal };
  // One read for whoever looks by the clock, so two of them never judge a card from different facts.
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
    : askYes(tend, ref, record.record.tending, judging);
};

export type Said = PrRef & {
  readonly head: string;
  readonly covers: readonly string[];
};

export type SaidNotYet = PrRef & {
  /** The commit the card was about, or null for the one GitHub shows now. */
  readonly head: string | null;
  readonly asked: readonly string[];
};

const factsFor = async (tend: Tend, ref: PrRef) => {
  if (actingOf(tend).kind !== "person") return denied(ONLY_THE_PERSON);
  return fresh(tend, ref, "review");
};

export const sayYes = async (tend: Tend, said: Said): Promise<Wrote> => {
  const ref = { owner: said.owner, repo: said.repo, number: said.number };
  const found = await factsFor(tend, ref);
  if (found.kind !== "found") return found;
  const changed = await changeAgreement(
    tend,
    agreementKey(changeOf(ref, found.facts)),
    (kept) => saidYes(kept, said.covers, tend.world.clock.now()),
  );
  if (changed.kind === "refused") return changed;
  // The later word counts, also about a check they kept waiting for.
  await tend.store.remove(awaitedKey(ref));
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
  `The person looked at ${link} and said not yet to: ${asked.join("; ")}. It does not merge at this head. Ask them what to change if they have not said, and hand in again; they are asked again at the new head.`;

const told = async (
  tend: Tend,
  ref: PrRef,
  head: string,
  words: string,
): Promise<Wrote> => {
  const record = await readRecord(tend, ref);
  const tending = record.kind === "kept" ? record.record.tending : null;
  // With nobody on the change any more, the head of its garden gives it to someone.
  const to = tenderOf(tend, tending) ?? tending?.garden ?? tend.caller.garden;
  const mailed = await tend.mail(to as TendyId, words);
  return mailed.kind === "refused"
    ? unreached(mailed.refusal.why)
    : wrote({ notYet: head, told: to });
};

export const sayNotYet = async (
  tend: Tend,
  said: SaidNotYet,
): Promise<Wrote> => {
  const ref = { owner: said.owner, repo: said.repo, number: said.number };
  const found = await factsFor(tend, ref);
  if (found.kind !== "found") return found;
  const head = said.head ?? found.facts.head;
  // Nothing asked of the change itself, so it is the merge of a manual one, which is the person's alone.
  if (said.asked.length === 0) {
    await tend.store.put(notMergedKey(ref), head);
    await closeCards(tend, ref, YOU_SAID_NOT_YET);
    return wrote({ notYet: head, told: null });
  }
  const key = agreementKey(changeOf(ref, found.facts));
  const changed = await changeAgreement(tend, key, (kept) =>
    saidNotYet(kept, head, tend.world.clock.now()),
  );
  if (changed.kind === "refused") return changed;
  await closeCards(tend, ref, YOU_SAID_NOT_YET);
  return told(tend, ref, head, notYetWords(linkOf(ref), said.asked));
};

export type WaitForChecks = PrRef & {
  readonly head: string;
  readonly checks: readonly string[];
};

export const keepWaitingWords = (
  link: string,
  checks: readonly string[],
): string =>
  `The person looked at ${link} and keeps waiting for ${together(checks)}, which failed at its head and which GitHub does not require. It goes on once ${checks.length === 1 ? "that check passes" : "those checks pass"}. If the change broke ${checks.length === 1 ? "it" : "them"}, fix it and push; if a rerun is enough, ask for one; if it cannot pass before the merge, tell the person why.`;

export const waitForChecks = async (
  tend: Tend,
  { owner, repo, number, head, checks }: WaitForChecks,
): Promise<Wrote> => {
  const ref = { owner, repo, number };
  const found = await factsFor(tend, ref);
  if (found.kind !== "found") return found;
  await tend.store.put(awaitedKey(ref), { head, checks });
  await closeCards(tend, ref, YOU_KEEP_WAITING);
  return told(tend, ref, head, keepWaitingWords(linkOf(ref), checks));
};

type HandedBack = {
  readonly agreed: boolean;
  readonly awaitingReview: boolean;
};

export const handedBack = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
  which: "agreed" | "agreed or not",
): Promise<{ readonly kind: "back"; readonly value: HandedBack } | Refused> => {
  const key = agreementKey(changeOf(ref, facts));

  if (
    facts.state !== "open" ||
    (facts.drafts.log.length === 0 && !facts.drafts.whole)
  )
    return invalid(
      "Tend cannot confirm the open change and its draft history.",
    );
  const changed = await atWrite(tend, ref, (local) => {
    const current = decodeAgreement(key, local.kept(key));
    if (current.kind === "refused") return current;
    if (which === "agreed" && current.agreement.terms === null)
      return invalid("Agree a proof first with pr.agree.");
    const others = new Map<string, Json | null>([
      [manualKey(ref), null],
      [draftKey(ref), handedBackMark(facts)],
      [notMergedKey(ref), null],
    ]);
    if (current.agreement.pressed !== null)
      others.set(key, {
        ...current.agreement,
        pressed: null,
      } as unknown as Json);
    return {
      ...unedited({
        agreed: current.agreement.terms !== null,
        awaitingReview: current.agreement.review === null,
      }),
      others,
    };
  });
  if (changed.kind === "refused") return changed;
  await closeCards(tend, ref, HANDED_BACK);
  return { kind: "back", value: changed.value };
};

/** A change that was on a merge train asks for the person's yes. Giving it to Tend on its own card is that yes. */
export const givenWord = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
): Promise<void> => {
  if (await isCarried(tend, ref))
    await changeAgreement(tend, agreementKey(changeOf(ref, facts)), (kept) =>
      saidYes(kept, [everyChangeCovers(ref.number)], tend.world.clock.now()),
    );
};

export const handBack = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const found = await factsFor(tend, ref);
  if (found.kind !== "found") return found;
  const back = await handedBack(tend, ref, found.facts, "agreed");
  if (back.kind === "refused") return back;
  await givenWord(tend, ref, found.facts);
  return wrote({
    handedBack: ref.number,
    awaitingReview: back.value.awaitingReview,
  });
};

export const heldBy = (judging: Judging): readonly string[] =>
  agreementHolds(judging).map((one) => one.line);
