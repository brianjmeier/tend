import {
  callerOf,
  refusal,
  type Answer,
  type Outcome,
  type Tend,
  type TendyId,
} from "tend";

import { lookRefusing, mayPass } from "../github/client";
import { identityKey, type PrFacts } from "../github/facts";
import { heldDue } from "./after-bot";
import { among, askedKey, askedOf, dueOf, type Asked } from "./asked";
import { localNow, type Local } from "./at-write";
import { forTender, linkOf, type Tended } from "./tender";
import { afterMsOf } from "./nudge";
import { tellOnceIn } from "./orphans";
import {
  askedAgainOf,
  evidenceAt,
  outvotedOpen,
  plan,
  stepExpected,
  unmovedOf,
} from "./outvoted-plan";
import { passesButApprovals } from "./gates";
import { SETTLED, type PrRef } from "./reads";
import { keyOf } from "./record";
import { REFUSED_BY_GITHUB, sameReviewer, together } from "./reviewers";
import type { Rulings } from "./rulings";

export { among, dueOf, NONE, staleOf, type Asked } from "./asked";

export const ASKING_TOLD = "asking:told";

const reviewsBy = (facts: PrFacts, login: string): readonly string[] =>
  facts.reviews
    .filter(
      (review) => review.by !== null && sameReviewer(review.by.login, login),
    )
    .map((review) => review.id);

const checksAllow = (
  facts: PrFacts,
  now: number,
  afterMs: number | null,
): boolean => {
  if (facts.ci !== null) return passesButApprovals(facts);
  return (
    afterMs !== null &&
    facts.headAt !== null &&
    now - Date.parse(facts.headAt) >= afterMs
  );
};

export const writtenAsTend = (facts: PrFacts): boolean =>
  facts.tend !== null && sameReviewer(facts.tend, facts.author.login);

export const requestsNow = (
  facts: PrFacts,
  now: number,
  afterMs: number | null,
): boolean =>
  writtenAsTend(facts) &&
  facts.state === "open" &&
  !facts.draft &&
  checksAllow(facts, now, afterMs);

const ready = (tend: Tend, facts: PrFacts): boolean =>
  requestsNow(facts, tend.world.clock.now(), afterMsOf(tend));

const withoutOutvoted = (
  tend: Tend,
  local: Local,
  facts: PrFacts,
  rulings: Rulings,
): PrFacts => {
  if (
    !stepExpected(
      local,
      plan(evidenceAt(tend, local, { ...facts, queuePosition: null }, rulings)),
      facts.head,
    )
  )
    return facts;
  const outvoted = outvotedOpen(facts, rulings).flatMap((one) =>
    one.by === null ? [] : [identityKey(one.by)],
  );
  return {
    ...facts,
    reviews: facts.reviews.filter(
      (review) =>
        review.by === null || !outvoted.includes(identityKey(review.by)),
    ),
  };
};

export const watchAsks = (
  tend: Tend,
  local: Local,
  facts: PrFacts,
  rulings: Rulings,
): readonly string[] => {
  const record = askedOf(local.kept(askedKey(local.pull)));
  const due = ready(tend, facts)
    ? dueOf(withoutOutvoted(tend, local, facts, rulings), record)
    : [];
  const again = askedAgainOf(facts, rulings, record);
  const asks = [...due, ...again.filter((login) => !among(due, login))];
  const held = heldDue(facts, local.kept, local.pull);
  return [...asks, ...held.filter((login) => !among(asks, login))];
};

const requestedIn = (answer: Answer): readonly string[] | null => {
  const requested = answer.kind === "done" ? answer.done["requested"] : null;
  return Array.isArray(requested)
    ? requested.filter((one): one is string => typeof one === "string")
    : null;
};

export const askedFor = async (tend: Tend, pull: PrRef): Promise<Asked> =>
  askedOf(await tend.store.get(askedKey(pull)));

const tellOnce = (
  tend: Tend,
  me: TendyId,
  entry: string,
  words: string,
): Promise<string | null> => tellOnceIn(tend, ASKING_TOLD, me, entry, words);

const whyOf = (answer: Answer): string =>
  answer.kind === "refused"
    ? answer.refusal.why
    : "the request waits to be let through";

const keepAsked = async (
  tend: Tend,
  pull: Tended,
  facts: PrFacts,
  now: readonly string[],
  refused: readonly string[],
): Promise<string | null> => {
  const kept = await tend.store.update(askedKey(pull), (was) => {
    const before = askedOf(was);
    const asking = before.asked.filter((one) => !among(now, one.login));
    return {
      asked: [
        ...asking,
        ...now.map((login) => ({
          login,
          reviews: [...reviewsBy(facts, login)],
        })),
      ],
      refused: [...before.refused, ...refused],
    };
  });
  return kept.kind === "written"
    ? null
    : `${linkOf(pull)}: Tend asked ${together([...now, ...refused])} and could not keep that it did`;
};

const requestOf = (
  tend: Tend,
  pull: Tended,
  reviewers: readonly string[],
): Promise<Answer> =>
  tend.call("pr.requestReview", {
    owner: pull.owner,
    repo: pull.repo,
    number: pull.number,
    reviewers: [...reviewers],
  });

const refusedByGitHub = (answer: Answer): boolean =>
  answer.kind === "refused" &&
  answer.refusal.kind.kind === "invalid" &&
  answer.refusal.why.startsWith(REFUSED_BY_GITHUB);

const eachAlone = async (
  tend: Tend,
  pull: Tended,
  due: readonly string[],
  first: Answer,
): Promise<readonly Answer[]> => {
  if (due.length === 1) return [first];
  const answers: Answer[] = [];
  for (const login of due) answers.push(await requestOf(tend, pull, [login]));
  return answers;
};

const refusedWords = (pull: Tended, login: string): string =>
  `GitHub refused to ask ${login} to review ${linkOf(pull)}, so Tend will not ask ${login} there again, and there is nothing for you to do.`;

const reasonOf = (answer: Answer): string =>
  mayPass(answer)
    ? "GitHub did not take the request"
    : "the request was not let through";

const notAskedWords = (
  pull: Tended,
  due: readonly string[],
  answer: Answer,
): string =>
  `Tend could not ask ${together(due)} to review ${linkOf(pull)} again this time: ${reasonOf(answer)}. Tend tries again on its next look, and there is nothing for you to do.`;

const notAsked = async (
  tend: Tend,
  me: TendyId,
  pull: Tended,
  due: readonly string[],
  answer: Answer,
): Promise<string | null> => {
  if (mayPass(answer)) return notAskedWords(pull, due, answer);
  return tellOnce(
    tend,
    me,
    `${keyOf(pull)}: ${whyOf(answer)}`,
    notAskedWords(pull, due, answer),
  );
};

const askOn = async (
  tend: Tend,
  me: TendyId,
  pull: Tended,
  facts: PrFacts,
  rulings: Rulings,
): Promise<string | null> => {
  const local = await localNow(tend, pull);
  const due =
    local.kind === "committed"
      ? watchAsks(tend, local.value, facts, rulings)
      : [];
  if (due.length === 0) return null;
  const first = await requestOf(tend, pull, due);
  if (unmovedOf(first) !== null) return null;
  if (first.kind === "done")
    return keepAsked(tend, pull, facts, requestedIn(first) ?? due, []);
  if (!refusedByGitHub(first)) return notAsked(tend, me, pull, due, first);
  const answers = await eachAlone(tend, pull, due, first);
  const unmoved = due.filter(
    (_, at) => unmovedOf(answers[at] ?? first) !== null,
  );
  const done = due.filter(
    (_, at) => answers[at]?.kind === "done" && unmovedOf(answers[at]) === null,
  );
  const refused = due.filter((_, at) => refusedByGitHub(answers[at] ?? first));
  const left = due.filter(
    (login) => !among([...done, ...refused, ...unmoved], login),
  );
  const troubles = [await keepAsked(tend, pull, facts, done, refused)];
  const now = await localNow(tend, pull);
  if (now.kind === "refused" || !forTender(tend, now.value.record))
    return troubles[0] ?? null;
  for (const login of refused)
    troubles.push(
      await tellOnce(
        tend,
        me,
        `${keyOf(pull)}: refused ${login}`,
        refusedWords(pull, login),
      ),
    );
  const other =
    answers.find(
      (answer) => answer.kind !== "done" && !refusedByGitHub(answer),
    ) ?? first;
  if (left.length > 0)
    troubles.push(await notAsked(tend, me, pull, left, other));
  return troubles.find((trouble) => trouble !== null) ?? null;
};

export const askAgain = async (
  tend: Tend,
  pull: Tended,
  facts: PrFacts,
  rulings: Rulings,
): Promise<Outcome> => {
  const me = callerOf(tend);
  if (me === null) return SETTLED;
  const trouble = await askOn(tend, me, pull, facts, rulings);
  return trouble === null
    ? SETTLED
    : { kind: "failed", refusal: refusal(lookRefusing(tend, "look"), trouble) };
};
