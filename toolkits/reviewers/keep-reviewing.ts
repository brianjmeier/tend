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

import { AUTO_REVIEW } from "./ownership";
export { AUTO_REVIEW };

export const AUTO_REVIEW_LABEL = "Automatic reviews";

export const OLD_AUTO_REVIEW = "reviewers.autoReview";

const PROPOSALS = "proposals";
const DAY_MS = 24 * 60 * 60 * 1000;

const OVER = "over";
const ANSWERED = "answered";
const DECLINED = "declined";

type Asked = { readonly at: number; readonly ask: string | null };
type Closed = { readonly closed: number };
type Remembered =
  number | Asked | Closed | typeof ANSWERED | typeof DECLINED | null;

const isAsked = (value: Remembered): value is Asked =>
  value !== null && typeof value === "object" && "ask" in value;

const CHECKED = done("checked", true);

const keyOf = (me: TendyId): string => `${me}/keep-reviewing`.toLowerCase();

const keeps = async (tend: Tend, me: TendyId, value: Json): Promise<Answer> => {
  const kept = await tend.store.put(keyOf(me), value);
  return kept.kind === "written" ? CHECKED : refused("unreachable", UNKEPT);
};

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

const holdsOurLine = (question: string, repository: string): boolean =>
  question
    .split("\n")
    .some(
      (line) =>
        line.startsWith(`${AUTO_REVIEW_LABEL}: `) &&
        line.toLowerCase().endsWith(` → \`${repository.toLowerCase()}\``),
    );

const remembered = (
  kept: { readonly [key: string]: Json },
  repository: string,
  now: number,
): Remembered => {
  const name = repository.toLowerCase();
  let latest: Remembered = null;
  for (const [key, value] of Object.entries(kept)) {
    if (key.toLowerCase() !== name) continue;
    if (value === ANSWERED) return ANSWERED;
    if (value === DECLINED) latest = DECLINED;
    if (latest === DECLINED) continue;
    if (
      isRecord(value) &&
      typeof value.closed === "number" &&
      Number.isFinite(value.closed)
    ) {
      latest = { closed: value.closed };
      continue;
    }
    const at =
      typeof value === "number" ? value : isRecord(value) ? value.at : null;
    if (typeof at !== "number" || !Number.isFinite(at)) continue;
    if (typeof value === "number" && at > now) continue;
    const before = isAsked(latest) ? latest.at : latest;
    if (typeof before === "number" && at < before) continue;
    if (typeof value === "number") {
      if (!isAsked(latest) || at > latest.at) latest = value;
    } else if (
      isRecord(value) &&
      (value.ask === null || typeof value.ask === "string")
    )
      latest = { at: Math.min(at, now), ask: value.ask };
  }
  return latest;
};

export const askToKeepReviewing = async (
  tend: Tend,
  me: TendyId,
  repository: string | null,
  here: Json,
): Promise<Answer> => {
  const stored = await tend.store.get(keyOf(me));
  if (!isRecord(stored) || repository === null) return CHECKED;
  let kept = stored;
  const now = tend.world.clock.now();
  const last = remembered(kept, repository, now);
  if (last === ANSWERED) return CHECKED;
  const remember = async (
    value: Exclude<Remembered, null>,
  ): Promise<Answer> => {
    const next = Object.fromEntries(
      Object.entries(kept).filter(
        ([key]) => key.toLowerCase() !== repository.toLowerCase(),
      ),
    );
    next[repository.toLowerCase()] = value;
    const written = await keeps(tend, me, next);
    if (written.kind !== "refused") kept = next;
    return written;
  };
  const old = await settingIn(tend, me, OLD_AUTO_REVIEW);
  if (old.kind === "refused") return old.answer;
  if (old.value[0]?.now !== true) return CHECKED;
  const telling = await tend.told(me);
  if (telling.kind === "refused") return telling;
  const answerFor = (about: string) =>
    telling.told.said
      .filter(
        ({ how }) =>
          how.kind === "answered" &&
          holdsOurLine(how.question, about) &&
          how.picked.some((label) => label === "Save" || label === "Drop"),
      )
      .at(-1)?.how;
  const isAnswered = (about: string): boolean => {
    const memory = remembered(kept, about, now);
    return (
      memory === ANSWERED ||
      memory === DECLINED ||
      answerFor(about) !== undefined
    );
  };
  const answer = answerFor(repository);
  if (last === DECLINED || answer !== undefined) {
    if (last !== DECLINED) {
      if (
        answer?.kind !== "answered" ||
        answer.picked.length !== 1 ||
        answer.picked[0] !== "Drop" ||
        !isAsked(last) ||
        last.ask !== answer.ask
      )
        return remember(ANSWERED);
      const noted = await remember(DECLINED);
      if (noted.kind === "refused") return noted;
    }
    const open = tend.openAsks();
    if (open.kind === "refused") return refused("denied", open.why);
    if (open.asks.some(({ key }) => key === PROPOSALS)) return CHECKED;
    const switchHere = old.value[0]?.here;
    if (old.value.length !== 1 || (switchHere !== true && switchHere !== null))
      return CHECKED;
    const proposed = await tend.call("settings.change", {
      garden: me,
      changes: [{ id: OLD_AUTO_REVIEW, value: false, was: switchHere }],
    });
    return proposed.kind === "done" ? remember(ANSWERED) : proposed;
  }
  if (here !== null && !(typeof here === "string" && isAnswered(here)))
    return keeps(tend, me, OVER);
  const open = tend.openAsks();
  if (open.kind === "refused") return refused("denied", open.why);
  const waiting = open.asks.find(({ key }) => key === PROPOSALS);
  if (
    isAsked(last) &&
    (waiting === undefined || (last.ask !== null && waiting.ask !== last.ask))
  )
    return remember({ closed: now });
  if (last !== null && typeof last === "object" && "closed" in last) {
    if (last.closed > now) return remember({ closed: now });
    if (now - last.closed < DAY_MS) return CHECKED;
  }
  if (waiting !== undefined)
    return typeof last === "number"
      ? remember({ at: now, ask: null })
      : CHECKED;
  if (typeof last === "number" && now - last < DAY_MS) return CHECKED;
  const noted = await remember(now);
  if (noted.kind === "refused") return noted;
  const proposed = await tend.call("settings.change", {
    garden: me,
    changes: [{ id: AUTO_REVIEW, value: repository, was: here }],
  });
  if (proposed.kind !== "done") return proposed;
  const asked = tend.openAsks();
  if (asked.kind === "refused") return refused("denied", asked.why);
  const card = asked.asks.find(({ key }) => key === PROPOSALS);
  if (card !== undefined) {
    const tracked = await remember({ at: now, ask: card.ask });
    if (tracked.kind === "refused") return tracked;
  }
  return tend.fyi(me, proposedWords(repository));
};

const proposedWords = (repository: string): string =>
  `Automatic reviews were on here before Tend was updated, and Tend now needs the person's yes for each repository. So Tend proposed them for ${repository} on your proposals card. The answer is the person's, and it asks nothing of you: do not propose or ask it again, and start no review for it.`;
