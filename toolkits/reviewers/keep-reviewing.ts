import {
  done,
  isRecord,
  refused,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";

import { settingIn } from "./setup";
import { UNKEPT } from "./words";

export const AUTO_REVIEW = "reviewers.autoReviewFor";

export const AUTO_REVIEW_LABEL = "Automatic reviews";

/** What an older Tend kept. It is read only to ask the person whether to go on, and allows no review. */
export const OLD_AUTO_REVIEW = "reviewers.autoReview";

const PROPOSALS = "proposals";
const DAY_MS = 24 * 60 * 60 * 1000;

/** Kept for a garden with nothing to ask. Any other keeps, for each repository asked about, when that was, or that it is answered. */
const OVER = "over";
const ANSWERED = "answered";

const CHECKED = done("checked", true);

const keyOf = (me: TendyId): string => `${me}/keep-reviewing`.toLowerCase();

const keeps = async (tend: Tend, me: TendyId, value: Json): Promise<Answer> => {
  const kept = await tend.store.put(keyOf(me), value);
  return kept.kind === "written" ? CHECKED : refused("unreachable", UNKEPT);
};

/** Notes once whether an older Tend was at work here, before anything writes over the snapshot it left. A garden set up since may stand under one where the old switch is on, and is asked nothing. */
export const noteOlder = async (
  tend: Tend,
  me: TendyId,
  hasOlderSnapshot: boolean,
): Promise<Answer> => {
  if ((await tend.store.get(keyOf(me))) !== null) return CHECKED;
  if (hasOlderSnapshot) return keeps(tend, me, {});
  const old = await settingIn(tend, me, OLD_AUTO_REVIEW);
  if (old.kind === "refused") return old.answer;
  return keeps(tend, me, old.value[0]?.here === true ? {} : OVER);
};

/** Whether a question the person answered held our own line for this repository, which ends in the value it proposed. Tend escapes a line break in any value, so no other setting's line reads as this one. */
const holdsOurLine = (question: string, repository: string): boolean =>
  question
    .split("\n")
    .some(
      (line) =>
        line.startsWith(`${AUTO_REVIEW_LABEL}: `) &&
        line.toLowerCase().endsWith(` → \`${repository.toLowerCase()}\``),
    );

/** Older notes kept the spelling shown then. An answer wins; otherwise the newest timestamp sets the daily limit. */
const remembered = (
  kept: { readonly [key: string]: Json },
  repository: string,
): Json => {
  const name = repository.toLowerCase();
  let latest: number | null = null;
  for (const [key, value] of Object.entries(kept)) {
    if (key.toLowerCase() !== name) continue;
    if (value === ANSWERED) return ANSWERED;
    if (typeof value === "number" && (latest === null || value > latest))
      latest = value;
  }
  return latest;
};

/** Asks the person, on the garden's own settings card, whether to go on reviewing by itself where an older Tend did. Only their answer to it, or a choice of theirs in Settings, ends it. Until then it is asked at most once a day. */
export const askToKeepReviewing = async (
  tend: Tend,
  me: TendyId,
  repository: string | null,
  here: Json,
): Promise<Answer> => {
  const kept = await tend.store.get(keyOf(me));
  if (
    !isRecord(kept) ||
    repository === null ||
    remembered(kept, repository) === ANSWERED
  )
    return CHECKED;
  const old = await settingIn(tend, me, OLD_AUTO_REVIEW);
  if (old.kind === "refused") return old.answer;
  if (old.value[0]?.now !== true) return CHECKED;
  const telling = await tend.told(me);
  if (telling.kind === "refused") return telling;
  const isAnswered = (about: string): boolean =>
    remembered(kept, about) === ANSWERED ||
    telling.told.said.some(
      ({ how }) =>
        how.kind === "answered" &&
        holdsOurLine(how.question, about) &&
        how.picked.some((label) => label === "Save" || label === "Drop"),
    );
  if (isAnswered(repository))
    return keeps(tend, me, { ...kept, [repository.toLowerCase()]: ANSWERED });
  // A value our own card saved for another repository is no choice for this one.
  if (here !== null && !(typeof here === "string" && isAnswered(here)))
    return keeps(tend, me, OVER);
  const open = tend.openAsks();
  if (open.kind === "refused") return refused("denied", open.why);
  const now = tend.world.clock.now();
  const last = remembered(kept, repository);
  if (
    open.asks.some(({ key }) => key === PROPOSALS) ||
    (typeof last === "number" && now - last < DAY_MS)
  )
    return CHECKED;
  // Noted first, so that a stop in between never asks twice in a day.
  const noted = await keeps(tend, me, {
    ...kept,
    [repository.toLowerCase()]: now,
  });
  if (noted.kind === "refused") return noted;
  const proposed = await tend.call("settings.change", {
    garden: me,
    changes: [{ id: AUTO_REVIEW, value: repository, was: here }],
  });
  return proposed.kind === "refused"
    ? proposed
    : tend.fyi(me, proposedWords(repository));
};

const proposedWords = (repository: string): string =>
  `Automatic reviews were on here before Tend was updated, and Tend now needs the person's yes for each repository. So Tend proposed them for ${repository} on your proposals card. The answer is the person's, and it asks nothing of you: do not propose or ask it again, and start no review for it.`;
