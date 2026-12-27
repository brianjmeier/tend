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
  type Tend,
  type TendyId,
  type Trouble,
} from "tend";

import type { PrFacts } from "../github/facts";
import { atWrite } from "./at-write";
import { unedited } from "./depends";
import { actingOf } from "./acting";
import { changeAgreement } from "./agreeing";
import { openAt } from "./blocks";
import {
  agreementHolds,
  agreementKey,
  decodeAgreement,
  openNeeds,
  saidNotYet,
  saidYes,
  type Agreement,
  type Asking,
  type Judging,
} from "./agreement";
import { fresh, invalid, type PrRef, type Refused } from "./reads";
import { manualOf } from "./manual";
import { olderOf } from "./older";
import { readRecord, type PrRecord, type Tending } from "./record";
import { isAdr } from "./gates";
import { asksOf, spot, spottedKey } from "./hazards";
import { everyChangeAsks, rulingsOf, type Rulings } from "./rulings";
import { denied, named, wrote, type Wrote } from "./send";
import { linkOf, tenderOf } from "./tender";
import { clockWords } from "./until";
import {
  draftKey,
  draftMark,
  takenOver,
  keepTakeover,
  manualKey,
  handedBackMark,
  verifiedKey,
  returnedKey,
} from "./drafts";

const DAY_MS = 24 * 60 * 60_000;

export const YES = "Yes, let it land";

export const NOT_YET = "Not yet";

export const ANSWERED_ELSEWHERE =
  "this change no longer waits for your yes, so nothing is asked of you here";

export const ASKED_IN_ITS_GARDEN =
  "this change is asked about once, in the garden it is worked on in";

export const ONLY_THE_PERSON =
  "only the person says yes or not yet to a change, on their card or on the pull request itself; nobody's word that they agreed counts";

export const yesKey = (ref: PrRef): string =>
  `yes:${ref.owner}/${ref.repo}#${ref.number}`;

export const changeOf = (ref: PrRef, facts: PrFacts) => ({
  ...ref,
  fork: facts.fork,
  headRef: facts.headRef,
});

// What an ADR decides is all of it, so a yes is to the head the person read.
const adrAt = (head: string): Asking => ({
  covers: `adr:${head}`,
  what: "it is an ADR, a decision that is yours",
  look: "the decision it records",
});

const EVERY_CHANGE: Asking = {
  covers: "every-change",
  what: "you asked that nothing lands without you",
  look: "the pull request",
};

// What must land first. While a review is waited for, too, the change stays open for it.
const turnOf = (record: PrRecord, facts: PrFacts): readonly string[] => {
  const open = openAt(record.blocked, facts.head).map((set) => set.block);
  return open.some((block) => block.kind === "review")
    ? []
    : open.flatMap((block) => {
        if (block.kind === "pr") return [`#${block.pr}`];
        if (block.kind === "until") return [clockWords(block.at)];
        return block.kind === "ticket" ? [block.ticket] : [];
      });
};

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
  const made = draftMark(kept(draftKey(ref)));
  const manual = manualOf(
    agreement,
    kept(manualKey(ref)),
    made?.by === "person" ||
      takenOver(facts, made, record.blocked?.drafted === true),
  );
  const files = asksOf(
    kept(spottedKey(changeOf(ref, facts))),
    facts,
    rulings,
    agreement,
  );
  const older = olderOf(tend, record.carried, agreement, facts.head);
  return {
    manual,
    agreement,
    facts,
    rulings,
    now,
    turn: turnOf(record, facts),
    needs: [
      ...older.flatMap(({ waits }) =>
        waits.kind === "yes" ? [waits.ask] : [],
      ),
      ...(!manual && files.kind === "asks" ? files.asks : []),
      ...(!manual && isAdr(facts, rulings) ? [adrAt(facts.head)] : []),
      ...(!manual && everyChangeAsks(rulings, now) ? [EVERY_CHANGE] : []),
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
    manualKey(ref),
  ];
  const kept = new Map(
    await Promise.all(
      keys.map(async (key) => [key, await tend.store.get(key)] as const),
    ),
  );
  await keepTakeover(tend, ref, record, facts, kept);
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

const openCards = (tend: Tend, ref: PrRef) => {
  const read = tend.asksOpen();
  return read.kind === "asks"
    ? read.asks.filter((one) => one.key === yesKey(ref))
    : [];
};

/** Whether a card asks the person about this change now. */
export const asksNow = (tend: Tend, ref: PrRef): boolean =>
  openCards(tend, ref).length > 0;

export const closeCards = async (tend: Tend, ref: PrRef): Promise<void> => {
  for (const one of openCards(tend, ref))
    await (tend.caller.kind === "person"
      ? tend.withdraw(one.ask, ANSWERED_ELSEWHERE)
      : tend.close(one.ask, ANSWERED_ELSEWHERE, null));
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

/** Closes every card but one in the garden given, and says whether any is still open: one being answered stays. */
const oneCardIn = async (
  tend: Tend,
  ref: PrRef,
  garden: TendyId,
): Promise<boolean> => {
  const open = openCards(tend, ref);
  const kept = open.find((one) => one.from === garden);
  let stays = kept !== undefined;
  for (const one of open) {
    if (one === kept) continue;
    const closed = await tend.close(one.ask, ASKED_IN_ITS_GARDEN, null);
    if (closed.kind === "refused") stays = true;
  }
  return stays;
};

const evidenceLines = (kept: Agreement, head: string): readonly string[] =>
  kept.shown
    .filter((one) => one.head === head)
    .map((one) => `- ${one.what}: ${one.evidence}`);

const contextOf = (
  ref: PrRef,
  { agreement, facts }: Judging,
  asks: readonly Asking[],
): string => {
  const evidence = evidenceLines(agreement, facts.head);
  return [
    `${titled(facts.title, linkOf(ref))} needs you for:`,
    ...asks.map((one) => `- ${one.what}. Look at ${one.look}.`),
    ...(evidence.length === 0 ? [] : ["What proves it:", ...evidence]),
    facts.draft
      ? "It waits for your yes before it is marked ready for review."
      : "Tend waits for your yes before landing it.",
  ].join("\n");
};

// A version before agreements asked about each hold on a card of its own, whose Done lifts nothing any more.
const closeOldCards = async (tend: Tend, ref: PrRef): Promise<void> => {
  const read = tend.asksOpen();
  const prefix = `hold:${ref.owner}/${ref.repo}#${ref.number}:`;
  for (const one of read.kind === "asks" ? read.asks : [])
    if (one.key.startsWith(prefix))
      await tend.close(one.ask, ANSWERED_ELSEWHERE, null);
};

/** Raises the one card that asks for the person's yes, once there is something to look at, and closes it once nothing is asked. */
export const askYes = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  judging: Judging,
): Promise<Answer> => {
  const { facts, agreement } = judging;
  await closeOldCards(tend, ref);
  const asks = openNeeds(judging);
  const waits =
    facts.state === "open" &&
    asks.length > 0 &&
    agreement.notYet?.head !== facts.head;
  if (!waits) {
    await closeCards(tend, ref);
    return done("asked", "nothing");
  }
  if (
    !judging.manual &&
    (facts.ci !== "green" ||
      judging.turn.length > 0 ||
      agreementHolds(judging).some(
        (hold) =>
          hold.who !== "person" &&
          !(hold.who === "ourReviewer" && agreement.review === null),
      ))
  ) {
    await closeCards(tend, ref);
    return done("asked", "later");
  }
  const garden = askedIn(tend, ref, tending);
  if (await oneCardIn(tend, ref, garden)) return done("asked", "already");
  const at = {
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    head: facts.head,
  };
  const title = titled(facts.title, named(ref));
  const trouble: Trouble = {
    key: yesKey(ref),
    holdsUp: judging.manual
      ? `${title} has an older hold for you`
      : `${title} needs your yes before it can leave draft`,
    context: contextOf(ref, judging, asks),
    questions: [
      {
        question: judging.manual
          ? `Clear the older hold on ${title}?`
          : `May ${title} land?`,
        options: [
          {
            label: YES,
            consequence: judging.manual
              ? "You clear this hold. The pull request stays manual."
              : "Tend still waits for review, checks and GitHub's approvals before merging. You are asked again only if a later push changes what you decided on, or adds something new to decide.",
            lean: false,
            whole: null,
            call: {
              tool: "pr.sayYes",
              input: { ...at, covers: asks.map((one) => one.covers) },
            },
          },
          {
            label: NOT_YET,
            consequence:
              "It stays open and does not merge. Whoever works on it is told, and you are asked again at its next head.",
            lean: false,
            whole: null,
            call: {
              tool: "pr.sayNotYet",
              input: { ...at, asked: asks.map((one) => one.what) },
            },
          },
        ],
        several: false,
      },
    ],
    wait: { kind: "blocks" },
    answerBy: stampOf(tend.world.clock.now() + DAY_MS),
  };
  // The head of a garden stands in the one above, so in its own it asks as itself.
  const raised = await (garden === tend.caller.garden
    ? tend.gardenTrouble(trouble)
    : tend.trouble(trouble));
  // Another look may have raised one meanwhile, here or in another garden, and both must keep the same one.
  await oneCardIn(tend, ref, askedIn(tend, ref, tending));
  return raised;
};

export const askYesOn = async (tend: Tend, ref: PrRef): Promise<Answer> => {
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return { kind: "refused", refusal: ruled.refusal };
  const [record, found] = await Promise.all([
    readRecord(tend, ref),
    fresh(tend, ref, "all"),
  ]);
  if (record.kind === "refused") return refused(record.refusing, record.why);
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
  readonly head: string;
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
  await closeCards(tend, ref);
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

export const sayNotYet = async (
  tend: Tend,
  said: SaidNotYet,
): Promise<Wrote> => {
  const ref = { owner: said.owner, repo: said.repo, number: said.number };
  const found = await factsFor(tend, ref);
  if (found.kind !== "found") return found;
  const key = agreementKey(changeOf(ref, found.facts));
  const changed = await changeAgreement(tend, key, (kept) =>
    saidNotYet(kept, said.head, tend.world.clock.now()),
  );
  if (changed.kind === "refused") return changed;
  await closeCards(tend, ref);
  const record = await readRecord(tend, ref);
  const tending = record.kind === "kept" ? record.record.tending : null;
  // With nobody on the change any more, the head of its garden gives it to someone.
  const told = tenderOf(tend, tending) ?? tending?.garden ?? tend.caller.garden;
  const mailed = await tend.mail(
    told as TendyId,
    notYetWords(linkOf(ref), said.asked),
  );
  if (mailed.kind === "refused") return unreached(mailed.refusal.why);
  return wrote({ notYet: said.head, told });
};

export const handBack = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const found = await factsFor(tend, ref);
  if (found.kind !== "found") return found;
  const { facts } = found;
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
    if (current.agreement.terms === null)
      return invalid("Agree a proof first with pr.agree.");
    const others = new Map<string, Json | null>([
      [manualKey(ref), null],
      [draftKey(ref), handedBackMark(facts.drafts)],
    ]);
    if (current.agreement.pressed !== null)
      others.set(key, {
        ...current.agreement,
        pressed: null,
      } as unknown as Json);
    return { ...unedited(current.agreement.review === null), others };
  });
  return changed.kind === "refused"
    ? changed
    : wrote({ handedBack: ref.number, awaitingReview: changed.value });
};

/** A merged change's agreement goes with it, so the next change on a branch of the same name starts with none. */
export const forgetChange = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
): Promise<void> => {
  const change = changeOf(ref, facts);
  await tend.store.remove(agreementKey(change));
  await tend.store.remove(spottedKey(change));
  await tend.store.remove(draftKey(ref));
  await tend.store.remove(manualKey(ref));
  await tend.store.remove(verifiedKey(ref));
  await tend.store.remove(returnedKey(ref));
  await closeCards(tend, ref);
};

export const heldBy = (judging: Judging): readonly string[] =>
  agreementHolds(judging).map((one) => one.line);
