import {
  decodeWith,
  done,
  nullable,
  refused,
  struct,
  text,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";

import { watchSetting } from "./setup";
import { UNKEPT } from "./words";

export const AUTO_REVIEW = "reviewers.autoReviewFor";

export const AUTO_REVIEW_LABEL = "Automatic reviews";

/** What an older Tend kept. It is read only to ask the person whether to go on, and allows no review. */
export const OLD_AUTO_REVIEW = "reviewers.autoReview";

const PROPOSALS = "proposals";

/** The repository asked about, and the card it is on. The card is null until it is known to be up. */
type Asked = { readonly repository: string; readonly ask: string | null };

const askedCodec = struct<Asked>({ repository: text, ask: nullable(text) });

/** An older Tend was at work here, or there is nothing to ask, any more or at all. */
const BEFORE = "before";
const OVER = "over";

const keyOf = (me: TendyId): string => `${me}/keep-reviewing`.toLowerCase();

const keeps = async (tend: Tend, me: TendyId, value: Json): Promise<Answer> => {
  const kept = await tend.store.put(keyOf(me), value);
  return kept.kind === "written"
    ? done("checked", true)
    : refused("unreachable", UNKEPT);
};

/** Notes once whether an older Tend was at work here, before anything writes over the snapshot it left. A garden set up since may stand under one where the old switch is on, and is asked nothing. */
export const noteOlder = async (
  tend: Tend,
  me: TendyId,
  hasOlderSnapshot: boolean,
): Promise<void> => {
  if ((await tend.store.get(keyOf(me))) !== null) return;
  const old = hasOlderSnapshot || (await oldAt(tend, me)).here === true;
  const kept = await keeps(tend, me, old ? BEFORE : OVER);
  if (kept.kind === "refused") throw new Error(kept.refusal.why);
};

const oldAt = (tend: Tend, me: TendyId) =>
  watchSetting(tend, me, OLD_AUTO_REVIEW);

/** The one card a Tendy's proposals wait on. It keeps its id when what it holds is replaced. */
const proposalOf = (tend: Tend): string | null => {
  const read = tend.openAsks();
  if (read.kind === "refused") throw new Error(read.why);
  return read.asks.find(({ key }) => key === PROPOSALS)?.ask ?? null;
};

/** Whether the card that asks still waits. A set of the agent's own that replaced it there reads the same. */
export const isAsked = async (tend: Tend, me: TendyId): Promise<boolean> => {
  const kept = decodeWith(askedCodec, await tend.store.get(keyOf(me)));
  return (
    kept.kind === "decoded" &&
    kept.value.ask !== null &&
    kept.value.ask === proposalOf(tend)
  );
};

const answersOf = async (tend: Tend, me: TendyId) => {
  const telling = await tend.told(me);
  if (telling.kind === "refused") throw new Error(telling.refusal.why);
  return telling.told.said.flatMap(({ how }) =>
    how.kind === "answered" ? [how] : [],
  );
};

/** Asks the person, on the garden's own settings card, whether to go on reviewing by itself where an older Tend did. Only their answer ends it. */
export const askToKeepReviewing = async (
  tend: Tend,
  me: TendyId,
  repository: string | null,
  here: Json,
): Promise<Answer> => {
  const kept = await tend.store.get(keyOf(me));
  if (kept === OVER) return done("checked", true);
  const read = decodeWith(askedCodec, kept);
  const asked = read.kind === "decoded" ? read.value : null;
  const waiting = proposalOf(tend);
  if (waiting !== null)
    return asked !== null && asked.ask === null
      ? keeps(tend, me, { ...asked, ask: waiting })
      : done("checked", true);
  if (repository === null) return done("checked", true);
  const answers = await answersOf(tend, me);
  const isAnswered = (about: string): boolean =>
    answers.some(
      ({ question }) =>
        question.includes(`${AUTO_REVIEW_LABEL}: `) &&
        question.includes(`\`${about}\``),
    );
  // Another set replaced ours on the card, and the answer was to that one.
  const isReplaced =
    asked !== null &&
    !isAnswered(asked.repository) &&
    answers.some(({ ask }) => ask === asked.ask);
  const isLeft =
    asked !== null && asked.ask !== null && asked.repository !== repository;
  const isClosed =
    asked !== null && asked.ask !== null && !isLeft && !isReplaced;
  if (isAnswered(repository) || isClosed || (here !== null && !isLeft))
    return keeps(tend, me, OVER);
  if ((await oldAt(tend, me)).now !== true) return done("checked", true);
  // Noted before it goes out, so that a stop in between asks again and never loses it.
  const noted = await keeps(tend, me, { repository, ask: null });
  if (noted.kind === "refused") return noted;
  const proposed = await tend.call("settings.change", {
    garden: me,
    changes: [{ id: AUTO_REVIEW, value: repository, was: here }],
  });
  if (proposed.kind === "refused") return proposed;
  await tend.fyi(me, proposedWords(repository));
  return keeps(tend, me, { repository, ask: proposalOf(tend) });
};

const proposedWords = (repository: string): string =>
  `Automatic reviews were on here before Tend was updated, and Tend now needs the person's yes for each repository. So Tend proposed them for ${repository} on your proposals card. The answer is the person's, and it asks nothing of you: do not propose or ask it again, and start no review for it.`;
