import {
  doneAll,
  refusal,
  refused,
  stampOf,
  titled,
  type Answer,
  type Json,
  type Outcome,
  type Refusal,
  type Tend,
  type TendyId,
} from "tend";
import { thePerson } from "./acting";
import {
  acceptedNow,
  agreementKey,
  changeOf,
  decodeAgreement,
  everyChangeCovers,
  saidYes,
} from "./agreement";
import { changeAgreement } from "./agreeing";
import { askedNumbers } from "./card";
import { changeEnded } from "./ended";
import type { PrFacts } from "../github/facts";
import { atWrite } from "./at-write";
import { unedited, type Committed } from "./depends";
import {
  draftKey,
  handedBackMark,
  keepTaker,
  keptTaker,
  manualKey,
  type Taker,
} from "./drafts";
import { CARRIED, isCarried, wasOnTrain } from "./old-trains";
import { listCards, listKey, manualNow, onListOf, type OnList } from "./manual";
import {
  failedOf,
  forLook,
  fresh,
  invalid,
  SETTLED,
  TELLING,
  type Found,
  type PrRef,
} from "./reads";
import { keyOf, readRecord } from "./record";
import { rulingsOf, type Rulings } from "./rulings";
import { linkOf, lookInTurn, tenderOf } from "./tender";
import {
  askedOf,
  asksNow,
  askYes,
  closeCards,
  judgingNow,
  MONTH_MS,
  notMergedKey,
} from "./yes";

const ONLY_THE_PERSON = "Only the person says who lands manual changes.";

const HANDED_BACK = "you handed this change back to Tend";

const RAISED_ANEW =
  "a new card asks this about the changes that still wait for it";

const NONE_LEFT = "it is settled who lands each of these changes";

type Repository = Pick<PrRef, "owner" | "repo">;

type Numbers = Repository & { readonly numbers: readonly number[] };

type Listed = {
  readonly number: number;
  readonly title: string;
  readonly draft: boolean;
  readonly head: string;
  readonly fork: boolean;
  readonly headRef: string;
};

const askForProof = async (
  tend: Tend,
  ref: PrRef,
): Promise<
  | { readonly kind: "asked"; readonly tendy: TendyId | null }
  | { readonly kind: "refused"; readonly refusal: Refusal }
> => {
  const read = await readRecord(tend, ref);
  if (read.kind === "refused")
    return { kind: "refused", refusal: refusal(read.refusing, read.why) };
  const holder = tenderOf(tend, read.record.tending);
  if (holder === null) return { kind: "asked", tendy: null };
  const sent = await tend.mail(
    holder,
    `The person asked for verification of ${linkOf(ref)}. If no proof is agreed, name it with pr.agree, then record what you show at the head with pr.proved.`,
  );
  return sent.kind === "refused" ? sent : { kind: "asked", tendy: holder };
};

/** Ends what makes a change the person's, and says whether its proof is agreed. */
const handedBack = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
): Promise<Committed<boolean>> => {
  if (facts.drafts.log.length === 0 && !facts.drafts.whole)
    return invalid("Tend cannot confirm its draft history.");
  const key = agreementKey(changeOf(ref, facts));
  const changed = await atWrite(tend, ref, (local) => {
    const current = decodeAgreement(key, local.kept(key));
    if (current.kind === "refused") return current;
    const { agreement } = current;
    const others = new Map<string, Json | null>([
      [manualKey(ref), null],
      [draftKey(ref), handedBackMark(facts)],
      [notMergedKey(ref), null],
    ]);
    if (agreement.pressed !== null)
      others.set(key, { ...agreement, pressed: null } as unknown as Json);
    return { ...unedited(agreement.terms !== null), others };
  });
  if (changed.kind !== "refused") await closeCards(tend, ref, HANDED_BACK);
  return changed;
};

/** Why Tend cannot ask how a change is proven, or null once its Tendy is asked, or nobody is there to ask. */
const proofAsked = async (tend: Tend, ref: PrRef): Promise<string | null> => {
  const asked = await askForProof(tend, ref);
  if (asked.kind === "refused") return asked.refusal.why;
  // With nobody to agree a proof it is still the person's, so they are asked to merge it.
  if (asked.tendy !== null)
    await tend.store.put(notMergedKey(ref), askedOf(asked.tendy));
  return null;
};

/** A change that was on a merge train asks for the person's yes. Giving that very change to Tend is that yes. */
const givenWord = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
): Promise<void> => {
  if (await isCarried(tend, ref))
    await changeAgreement(tend, agreementKey(changeOf(ref, facts)), (kept) =>
      saidYes(kept, [everyChangeCovers(ref.number)], tend.world.clock.now()),
    );
};

/** Gives back one the person has, and says why Tend cannot land it, or null once it is on its way, or ended so that nobody lands it. */
const givenBack = async (
  tend: Tend,
  ref: PrRef,
  isItself: boolean,
): Promise<string | null> => {
  const found = await fresh(tend, ref, "review");
  if (found.kind !== "found") return found.missingPull ? null : found.why;
  if (found.facts.state !== "open") return null;
  const back = await handedBack(tend, ref, found.facts);
  if (back.kind === "refused") return back.why;
  const why = back.value ? null : await proofAsked(tend, ref);
  if (why === null && isItself) await givenWord(tend, ref, found.facts);
  return why;
};

// GitHub's log may say more by now than what is kept of who took it over.
const takerRead = async (
  tend: Tend,
  ref: PrRef,
  reading: Promise<Found | { readonly kind: "delayed" }>,
): Promise<Taker | null> => {
  const [record, found] = await Promise.all([readRecord(tend, ref), reading]);
  if (record.kind === "kept" && found.kind === "found")
    await keepTaker(tend, ref, record.record, found.facts);
  return keptTaker(await tend.store.get(manualKey(ref)));
};

const isThePersons = async (tend: Tend, ref: PrRef): Promise<boolean> =>
  keptTaker(await tend.store.get(manualKey(ref))) === "person";

/** Whether the person took it over by now, though what is kept may not know yet. */
const isTakenNow = async (tend: Tend, ref: PrRef): Promise<boolean> =>
  keptTaker(await tend.store.get(manualKey(ref))) === "unknown"
    ? (await takerRead(tend, ref, fresh(tend, ref, "review"))) === "person"
    : isThePersons(tend, ref);

// An earlier version's word is told apart only by GitHub's log, which nobody reads for a change without a Tendy.
const takerListed = async (tend: Tend, ref: PrRef): Promise<Taker | null> => {
  const kept = await tend.store.get(manualKey(ref));
  return kept === true
    ? takerRead(tend, ref, forLook(tend, ref, TELLING))
    : keptTaker(kept);
};

const keepManual = (tend: Tend, ref: PrRef) =>
  tend.store.update(manualKey(ref), (kept) =>
    Array.isArray(kept) ? kept : "person",
  );

export type WhoLands = Numbers & {
  readonly who: "tend" | "person";
  /** Pressed on that very change, so one the person took over is given back too. A list leaves it: it was taken over since. */
  readonly takenToo: boolean;
};

export const whoLands = async (
  tend: Tend,
  { owner, repo, numbers, who, takenToo }: WhoLands,
): Promise<Answer> => {
  if (!thePerson(tend)) return refused("denied", ONLY_THE_PERSON);
  const failed: string[] = [];
  for (const number of new Set(numbers)) {
    const ref = { owner, repo, number };
    if (who === "person") await keepManual(tend, ref);
    else if (takenToo || !(await isTakenNow(tend, ref))) {
      const isTaken =
        takenToo || (await tend.store.get(manualKey(ref))) !== null;
      const why = isTaken
        ? await givenBack(tend, ref, takenToo)
        : await proofAsked(tend, ref);
      if (why !== null) failed.push(`#${number}: ${why}`);
    }
  }
  return failed.length === 0
    ? doneAll({ lands: who, numbers })
    : refused("unreachable", failed.join("; "));
};

const isAgreed = async (
  tend: Tend,
  repo: Repository,
  pull: Listed,
): Promise<boolean | null> => {
  const key = agreementKey(changeOf({ ...repo, number: pull.number }, pull));
  const read = decodeAgreement(key, await tend.store.get(key));
  return read.kind === "kept" ? read.agreement.terms !== null : null;
};

// GitHub lists them by their last update, which is no reason for another card.
const numbersOf = (pulls: readonly Listed[]): readonly number[] =>
  pulls.map((one) => one.number).sort((one, other) => one - other);

const linesOf = (
  repo: Repository,
  words: string,
  pulls: readonly Listed[],
): readonly string[] =>
  pulls.length === 0
    ? []
    : [
        words,
        ...pulls.map(
          (one) =>
            `- ${titled(one.title, linkOf({ ...repo, number: one.number }))}`,
        ),
      ];

const raiseList = (
  tend: Tend,
  repo: Repository,
  unknown: readonly Listed[],
  unagreed: readonly Listed[],
  more: number,
  asksFirst: boolean,
): Promise<Answer> => {
  const lands = (who: "tend" | "person") => ({
    tool: "pr.whoLands",
    input: {
      ...repo,
      numbers: [...unknown, ...unagreed].map((one) => one.number),
      who,
    },
  });
  // Closing it answers only where every change on it needs the answer, as one with nothing agreed is manual either way.
  const isOnlyUnknown = unagreed.length === 0;
  return tend.gardenTrouble({
    key: listKey(repo),
    holdsUp: `Manual pull requests in ${repo.owner}/${repo.repo}`,
    context: [
      ...linesOf(
        repo,
        "Tend has no note of who made each of these a draft, so it leaves them alone.",
        unknown,
      ),
      ...linesOf(
        repo,
        "No verification was agreed for these changes. Only you can mark them ready and merge them in Tend. GitHub bots keep working independently.",
        unagreed,
      ),
      ...(more > 0
        ? [`GitHub has ${more} more open pull requests not shown here.`]
        : []),
    ].join("\n"),
    questions: [
      {
        question: "Who lands these pull requests?",
        options: [
          {
            label: "Tend",
            consequence: [
              ...(unagreed.length === 0
                ? []
                : [
                    "Where nothing was agreed, its Tendy is first asked how to verify it. One without a Tendy stays manual.",
                  ]),
              "Each lands once its agreed proof, review and checks are in.",
              ...(asksFirst
                ? ["One that was on a merge train asks for your yes first."]
                : []),
            ].join(" "),
            call: lands("tend"),
            lean: false,
            whole: null,
          },
          {
            label: "I do",
            consequence: `They stay manual.${isOnlyUnknown ? " Closing this card says the same." : ""} You can hand one back at any time from its pull request.`,
            call: lands("person"),
            lean: false,
            whole: null,
            ...(isOnlyUnknown ? { whenLeft: true as const } : {}),
          },
        ],
        several: false,
      },
    ],
    wait: { kind: unknown.length === 0 ? "nothing" : "blocks" },
    answerBy: stampOf(tend.world.clock.now() + MONTH_MS),
  });
};

/** The one card that lists a repository's manual changes, as they stand now: those with nothing agreed once, and those nobody can tell the taker of until the person says who lands them. */
export const manualCard = async (
  tend: Tend,
  repo: Repository,
  pulls: readonly Listed[],
  more: number,
): Promise<Outcome> => {
  const key = listKey(repo);
  const kept = await tend.store.get(key);
  const was = onListOf(kept);
  const open = listCards(tend, repo);
  const unagreed: Listed[] = [];
  const unknown: Listed[] = [];
  for (const pull of pulls) {
    const ref = { ...repo, number: pull.number };
    const agreed = await isAgreed(tend, repo, pull);
    if (
      agreed === true &&
      (await takerListed(tend, ref)) === "unknown" &&
      !asksNow(tend, ref)
    )
      unknown.push(pull);
    const isDue =
      kept === null ||
      (open.length > 0 && (was?.unagreed.includes(pull.number) ?? true));
    if (
      agreed === false &&
      isDue &&
      !(await isThePersons(tend, ref)) &&
      !asksNow(tend, ref)
    )
      unagreed.push(pull);
  }
  const now: OnList = {
    unagreed: numbersOf(unagreed),
    unknown: numbersOf(unknown),
  };
  const isAsked = unknown.length + unagreed.length > 0;
  if (
    open.length === 0
      ? !isAsked
      : JSON.stringify(now) === JSON.stringify(was) ||
        (was === null && unknown.length === 0 && isAsked)
  ) {
    if (kept === null) await tend.store.put(key, now as unknown as Json);
    return SETTLED;
  }
  for (const one of open) {
    const closed = await tend.close(
      one.ask,
      isAsked ? RAISED_ANEW : NONE_LEFT,
      null,
    );
    // The person answers it now, so the next look tells what is left.
    if (closed.kind === "refused") return SETTLED;
  }
  if (isAsked) {
    const carried = await tend.store.get(CARRIED);
    const raised = await raiseList(
      tend,
      repo,
      unknown,
      unagreed,
      more,
      [...unknown, ...unagreed].some((one) =>
        wasOnTrain(carried, { ...repo, number: one.number }),
      ),
    );
    if (raised.kind === "refused")
      return { kind: "failed", refusal: raised.refusal };
  }
  await tend.store.put(key, now as unknown as Json);
  return SETTLED;
};

const askUntendedOne = async (
  tend: Tend,
  ref: PrRef,
  rulings: Rulings,
): Promise<Outcome> => {
  const read = await readRecord(tend, ref);
  if (read.kind === "refused") return failedOf(read);
  const { tending } = read.record;
  // What a change was tended by is forgotten once it ended, maybe before its card is closed.
  const isWatched = tenderOf(tend, tending) !== null;
  if (isWatched || (tending === null && !asksNow(tend, ref))) return SETTLED;
  const found = await forLook(tend, ref, TELLING);
  if (found.kind === "delayed") return SETTLED;
  if (found.kind === "refused") return failedOf(found);
  const judging = await judgingNow(
    tend,
    ref,
    read.record,
    found.facts,
    rulings,
  );
  if ("kind" in judging) return failedOf(judging);
  const asked = await askYes(tend, ref, tending, judging);
  const stayed = await changeEnded(tend, ref, tending, found.facts);
  if (stayed !== null) return failedOf(stayed);
  return asked.kind === "refused"
    ? { kind: "failed", refusal: asked.refusal }
    : SETTLED;
};

// Told from what is kept, so GitHub is read only for one the person may be asked about.
const mayBeAsked = async (
  tend: Tend,
  repo: Repository,
  pull: Listed,
): Promise<boolean> => {
  const ref = { ...repo, number: pull.number };
  const key = agreementKey(changeOf(ref, pull));
  const read = decodeAgreement(key, await tend.store.get(key));
  if (read.kind === "refused") return false;
  const manual = await manualNow(tend, ref, read.agreement);
  return manual === null
    ? acceptedNow(read.agreement, pull.head)
    : !pull.draft && manual.why !== "unknown";
};

/** A change whose Tendy has ended has no watch of its own, so whoever reads the open pull requests keeps the card that asks the person about it, and closes the card of one that ended. */
export const askUntended = async (
  tend: Tend,
  repo: Repository,
  pulls: readonly Listed[],
): Promise<Outcome> => {
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return { kind: "failed", refusal: ruled.refusal };
  const may = await Promise.all(
    pulls.map((pull) => mayBeAsked(tend, repo, pull)),
  );
  const numbers = new Set([
    ...askedNumbers(tend, repo),
    ...pulls.filter((_, at) => may[at]).map((one) => one.number),
  ]);
  const outcomes = await lookInTurn<PrRef, Outcome>(
    tend,
    `untended:next:${listKey(repo)}`,
    [...numbers]
      .sort((one, other) => one - other)
      .map((number) => ({ ...repo, number })),
    keyOf,
    (ref) => askUntendedOne(tend, ref, ruled.rulings),
    {
      kind: "failed",
      refusal: refusal(
        "unreachable",
        "pr could not keep which pull request to ask about next",
      ),
    },
  );
  return outcomes.find((one) => one.kind !== "settled") ?? SETTLED;
};
