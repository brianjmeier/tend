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
import { agreementKey, decodeAgreement } from "./agreement";
import { keepTaker, keptTaker, manualKey } from "./drafts";
import { listCards, listKey, onListOf, type OnList } from "./manual";
import {
  failedOf,
  forLook,
  fresh,
  SETTLED,
  TELLING,
  type PrRef,
} from "./reads";
import { keyOf, readRecord } from "./record";
import { rulingsOf, type Rulings } from "./rulings";
import { linkOf, lookInTurn, tenderOf } from "./tender";
import {
  askedNumbers,
  askedOf,
  asksNow,
  askYes,
  handedBack,
  judgingNow,
  notMergedKey,
} from "./yes";

const MONTH_MS = 30 * 24 * 60 * 60_000;

const ONLY_THE_PERSON = "Only the person says who lands manual changes.";

const RAISED_ANEW =
  "a new card asks this about the changes that still wait for it";

const NONE_LEFT = "it is settled who lands each of these changes";

type Repository = Pick<PrRef, "owner" | "repo">;

type Numbers = Repository & { readonly numbers: readonly number[] };

type Listed = {
  readonly number: number;
  readonly title: string;
  readonly draft: boolean;
  /** Empty for a fork's, which is known by its number alone. */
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

export const requestAgreement = async (
  tend: Tend,
  input: Numbers,
): Promise<Answer> => {
  if (!thePerson(tend)) return refused("denied", ONLY_THE_PERSON);
  const asked: number[] = [];
  const unassigned: number[] = [];
  for (const number of new Set(input.numbers)) {
    const ref = { owner: input.owner, repo: input.repo, number };
    const one = await askForProof(tend, ref);
    if (one.kind === "refused") return one;
    (one.tendy === null ? unassigned : asked).push(number);
  }
  return doneAll({ asked, unassigned });
};

/** null where the change ended, so nobody lands it. */
const givenBack = async (
  tend: Tend,
  ref: PrRef,
): Promise<{ readonly agreed: boolean } | string | null> => {
  const found = await fresh(tend, ref, "review");
  if (found.kind !== "found") return found.missingPull ? null : found.why;
  if (found.facts.state !== "open") return null;
  const back = await handedBack(tend, ref, found.facts, "agreed or not");
  return back.kind === "refused" ? back.why : back.value;
};

/** Why Tend cannot land it, or null once it is on its way. */
const letTendLand = async (tend: Tend, ref: PrRef): Promise<string | null> => {
  const isTaken = (await tend.store.get(manualKey(ref))) !== null;
  const back = isTaken ? await givenBack(tend, ref) : { agreed: false };
  if (typeof back === "string") return back;
  if (back === null || back.agreed) return null;
  const asked = await askForProof(tend, ref);
  if (asked.kind === "refused") return asked.refusal.why;
  // With nobody to agree a proof it is still the person's, so they are asked to merge it.
  if (asked.tendy !== null)
    await tend.store.put(notMergedKey(ref), askedOf(asked.tendy));
  return null;
};

const keepManual = (tend: Tend, ref: PrRef) =>
  tend.store.update(manualKey(ref), (kept) =>
    Array.isArray(kept) ? kept : "person",
  );

export const whoLands = async (
  tend: Tend,
  input: Numbers & { readonly who: "tend" | "person" },
): Promise<Answer> => {
  if (!thePerson(tend)) return refused("denied", ONLY_THE_PERSON);
  const failed: string[] = [];
  for (const number of new Set(input.numbers)) {
    const ref = { owner: input.owner, repo: input.repo, number };
    if (input.who === "person") await keepManual(tend, ref);
    else {
      const why = await letTendLand(tend, ref);
      if (why !== null) failed.push(`#${number}: ${why}`);
    }
  }
  return failed.length === 0
    ? doneAll({ lands: input.who, numbers: input.numbers })
    : refused("unreachable", failed.join("; "));
};

const isAgreed = async (
  tend: Tend,
  repo: Repository,
  { number, headRef }: Listed,
): Promise<boolean | null> => {
  const change = { ...repo, number, headRef };
  for (const key of [
    ...(headRef === "" ? [] : [agreementKey({ ...change, fork: false })]),
    agreementKey({ ...change, fork: true }),
  ]) {
    const read = decodeAgreement(key, await tend.store.get(key));
    if (read.kind !== "kept") return null;
    if (read.agreement.terms !== null) return true;
  }
  return false;
};

// An earlier version's word is told apart only by GitHub's log, which nobody reads for a change without a Tendy.
const takerListed = async (tend: Tend, ref: PrRef) => {
  if ((await tend.store.get(manualKey(ref))) === true) {
    const [record, found] = await Promise.all([
      readRecord(tend, ref),
      forLook(tend, ref, TELLING),
    ]);
    if (record.kind === "kept" && found.kind === "found")
      await keepTaker(tend, ref, record.record, found.facts);
  }
  return keptTaker(await tend.store.get(manualKey(ref)));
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
): Promise<Answer> => {
  const lands = (who: "tend" | "person") => ({
    tool: "pr.whoLands",
    input: {
      ...repo,
      numbers: [...unknown, ...unagreed].map((one) => one.number),
      who,
    },
  });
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
            ].join(" "),
            call: lands("tend"),
            lean: false,
            whole: null,
          },
          {
            label: "I do",
            consequence:
              "They stay manual. You can hand one back at any time from its pull request.",
            call: lands("person"),
            lean: false,
            whole: null,
            // Closed without a word, a change nobody can tell the taker of stays theirs, and is not asked about again.
            ...(unknown.length === 0 ? {} : { whenLeft: true as const }),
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
    if (agreed === true && (await takerListed(tend, ref)) === "unknown")
      unknown.push(pull);
    const isDue =
      kept === null ||
      (open.length > 0 && (was?.unagreed.includes(pull.number) ?? true));
    if (
      agreed === false &&
      isDue &&
      keptTaker(await tend.store.get(manualKey(ref))) !== "person" &&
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
    const raised = await raiseList(tend, repo, unknown, unagreed, more);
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
  if (judging.manual === null && found.facts.state === "open") return SETTLED;
  const asked = await askYes(tend, ref, tending, judging);
  return asked.kind === "refused"
    ? { kind: "failed", refusal: asked.refusal }
    : SETTLED;
};

/** A manual change whose Tendy has ended has no watch of its own, so whoever reads the open pull requests asks the person to merge it, and closes the card of one that ended. */
export const askUntended = async (
  tend: Tend,
  repo: Repository,
  pulls: readonly Listed[],
): Promise<Outcome> => {
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return { kind: "failed", refusal: ruled.refusal };
  const numbers = new Set([
    ...askedNumbers(tend, repo),
    ...pulls.filter((one) => !one.draft).map((one) => one.number),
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
