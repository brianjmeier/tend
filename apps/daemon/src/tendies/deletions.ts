import {
  PERSON,
  placeWordsOf,
  questionsOf,
  type Answer,
  type Call,
  type Leaves,
  type StatedQuestion,
  type TendyId,
  type Whole,
} from "../../../../packages/protocol/src/index";
import { refusal } from "../../../../packages/tend/src/answers";
import { staysWords } from "../../../../packages/view/src/fill";
import type { Clock } from "../../../../packages/world/src/index";
import {
  reminderStated,
  statedSame,
  takenOf,
  type Asks,
  type Chose,
  type InName,
  type Stated,
  type Taken,
} from "../asks/index";
import { SHOWN_CHANGED } from "../proposals/index";
import { serially } from "../scope/serial";
import type { Report } from "../scope/task";
import type { DeletionWaiting, Tendies } from "./index";

const KEY = "ended-tendies";
const DELETE = "Delete";
const KEEP = "Keep";
const RESULT_SHOWN = 280;
const UNCHECKED = "Tend could not check whether all its work was pushed.";

type Options = {
  readonly roster: Pick<Tendies, "deletionsWaiting" | "forget" | "keepEnded">;
  readonly asks: () => Pick<Asks, "open" | "stateAs"> | null;
  readonly clock: Pick<Clock, "now">;
  readonly report: Report;
};

export type DeletionCards = {
  changed(): void;
  reminders(other: InName): InName;
};

const isOurs = (ask: Call): boolean =>
  ask.askedBy === "reminder" && ask.key === KEY;

const oneLine = (words: string): string =>
  words.trim().replace(/\s*\n\s*/g, " ");

const cutTo = (words: string, most: number): string =>
  words.length > most ? `${words.slice(0, most - 1)}…` : words;

const unpushedWords = (leaves: Leaves): string | null => {
  if (leaves.kind === "commits")
    return "Its commits were never pushed to a branch.";
  if (leaves.kind === "changes")
    return leaves.commits === null
      ? "Its last changes were never committed."
      : "Its last changes were never committed, and its commits were never pushed to a branch.";
  if (leaves.kind === "checkout")
    return "Its folder could not be removed, so work in it may never have been pushed.";
  return null;
};

const wordsOf = (one: DeletionWaiting): string => {
  const { name, why, result, leaves } = one;
  const unpushed = one.unchecked ? UNCHECKED : unpushedWords(leaves);
  return [
    `Delete ${name} for good?`,
    `Why it ended: ${oneLine(why)}`,
    ...(result === null
      ? []
      : [
          `Its result, ${result.outcome}: ${cutTo(oneLine(result.words), RESULT_SHOWN)}`,
        ]),
    ...(unpushed === null ? [] : [unpushed]),
  ].join("\n");
};

const questionOf = (one: DeletionWaiting, count: number): StatedQuestion => {
  const forAll = (label: string, consequence: string): Whole | null =>
    count === 1 ? null : { label: `${label} all ${count}`, consequence };
  return {
    question: wordsOf(one),
    options: [
      {
        label: DELETE,
        consequence: staysWords(one.leaves, placeWordsOf(one.machine)),
        lean: false,
        whole: forAll(DELETE, `All ${count} are deleted for good.`),
      },
      {
        label: KEEP,
        consequence: `${one.name} stays in the archive.`,
        lean: false,
        whole: forAll(KEEP, `All ${count} stay in the archive.`),
      },
    ],
    several: false,
    settings: null,
  };
};

export const deletionCards = ({
  roster,
  asks,
  clock,
  report,
}: Options): DeletionCards => {
  const serial = serially();
  let shown: string | null = null;
  let queued = false;
  let deciding: Promise<unknown> = Promise.resolve();

  const waitingIn = (garden: TendyId): readonly DeletionWaiting[] =>
    roster.deletionsWaiting().filter((one) => one.garden === garden);

  const cardOf = (waiting: readonly DeletionWaiting[]): Stated =>
    reminderStated(
      KEY,
      "",
      waiting.map((one) => questionOf(one, waiting.length)),
      clock.now(),
    );

  const stated = async (): Promise<void> => {
    queued = false;
    const open = asks();
    if (open === null) return;
    await deciding;
    const waiting = roster.deletionsWaiting();
    const now = JSON.stringify(waiting);
    if (now === shown) return;
    const gardens = new Set([
      ...open
        .open()
        .filter(isOurs)
        .map((ask) => ask.from),
      ...waiting.map((one) => one.garden),
    ]);
    for (const garden of gardens)
      await open.stateAs(
        garden,
        KEY,
        () => {
          const own = waitingIn(garden);
          return own.length === 0 ? null : cardOf(own);
        },
        "reminder",
        "keep",
      );
    const standing = open
      .open()
      .filter(isOurs)
      .map((ask) => ask.from);
    if (waiting.every((one) => standing.includes(one.garden))) shown = now;
  };

  const changed = (): void => {
    if (queued) return;
    queued = true;
    void serial(stated).catch((error: unknown) =>
      report("the card about ended Tendies was not stated again", error),
    );
  };

  const again = (): void => {
    shown = null;
    changed();
  };

  const kept = (one: DeletionWaiting): Promise<Answer> =>
    roster.keepEnded(one.tendy, PERSON);

  const decided = async (
    ask: Call,
    chose: readonly Chose[],
  ): Promise<Taken> => {
    const waiting = waitingIn(ask.from);
    if (!statedSame(ask, cardOf(waiting)))
      return takenOf(refusal("invalid", SHOWN_CHANGED));
    const whys: string[] = [];
    for (const [at, one] of waiting.entries()) {
      const answer =
        chose[at]?.labels[0] === DELETE
          ? await roster.forget(one.tendy, PERSON)
          : await kept(one);
      if (answer.kind === "refused") whys.push(answer.refusal.why);
    }
    return takenOf(
      whys.length === 0 ? null : refusal("unreachable", whys.join("\n")),
    );
  };

  const settling = <T>(work: Promise<T>): Promise<T> => {
    const settled = work.finally(again);
    deciding = settled.catch(() => undefined);
    return settled;
  };

  const cleared = async (ask: Call): Promise<void> => {
    const seen = questionsOf(ask).map((one) => one.question);
    const whys: string[] = [];
    for (const one of waitingIn(ask.from)) {
      if (!seen.includes(wordsOf(one))) continue;
      const answer = await kept(one);
      if (answer.kind === "refused") whys.push(answer.refusal.why);
    }
    if (whys.length > 0) throw new Error(whys.join("\n"));
  };

  const reminders = (other: InName): InName => ({
    answering: (ask, chose) =>
      isOurs(ask) ? settling(decided(ask, chose)) : other.answering(ask, chose),
    clearing: (ask) => {
      if (!isOurs(ask)) return other.clearing(ask);
      void settling(cleared(ask)).catch((error: unknown) =>
        report(
          "the ended Tendies on a card the person cleared were not all kept",
          error,
        ),
      );
    },
    ended: (ask) => (isOurs(ask) ? again() : other.ended(ask)),
  });

  return { changed, reminders };
};
