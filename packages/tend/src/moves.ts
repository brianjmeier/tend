import { stampOf, type Clock, type Ids } from "../../world/src/index";
import {
  plainShowing,
  TEND_HAND,
  andJoined,
  letterFromWords,
  movedSettingLine,
  sameHand,
  type Answer,
  type Hand,
  type HeadsAbove,
  type MoveAnswering,
  type MoveBook,
  type MovedSetting,
  type MoveKept,
  type MoveOutcome,
  type MoveWaiting,
  type Moving,
  type Showing,
  type TendyId,
  WHY_AT_MOST,
} from "../../protocol/src/index";
import { done, queued, refused } from "./answers";
import { derivedToolkit } from "./derived";
import {
  gardenCalled,
  gardensAbove,
  getTendy,
  tendyAbove,
  type Roster,
} from "./ports";
import { asItsTendy, type ItsTendyWords } from "./tend";
import type { Toolkit } from "./toolkit";

export type MovePorts = {
  readonly clock: Clock;
  readonly ids: Ids;
  readonly roster: () => Roster;
  readonly ended: (tendy: TendyId) => string | null;
  readonly movable: (moving: Moving) => Answer | null;
  readonly changes: (from: TendyId, to: TendyId) => readonly MovedSetting[];
  readonly move: (moving: Moving) => Promise<Answer>;
  readonly read: () => MoveBook;
  readonly write: (book: MoveBook) => Promise<void>;
  readonly mail: (
    from: Hand,
    to: TendyId,
    body: string,
    key: string,
  ) => Promise<Answer>;
  readonly fyi: (to: TendyId, body: string) => Promise<Answer>;
  readonly show: (tendy: TendyId, look: Showing) => Promise<Answer>;
  readonly report: (what: string, error: unknown) => void;
  readonly life: AbortSignal;
};

export type Moves = {
  ask(by: Hand, moving: Moving): Promise<Answer>;
  answer(by: Hand, answering: MoveAnswering): Promise<Answer>;
  seen(): Promise<void>;
};

type Turned<T> = { readonly answer: T; readonly told: readonly Told[] };

type Told =
  | {
      readonly kind: "mail";
      readonly from: Hand;
      readonly to: TendyId;
      readonly words: string;
      readonly key: string;
    }
  | { readonly kind: "fyi"; readonly to: TendyId; readonly words: string }
  | { readonly kind: "person"; readonly to: TendyId; readonly look: Showing };

const DAY_MS = 24 * 60 * 60 * 1000;

const notOneLine = (text: string): boolean =>
  text.length > WHY_AT_MOST || /[\r\n]/.test(text);

const WAITING_AT_MOST = 3;

const VOID_WORDS =
  "You were asked to answer this move: that ask is void now, so do not answer it; garden.answerMove refuses an answer to a settled move.";

const sameIds = (a: readonly TendyId[], b: readonly TendyId[]): boolean =>
  a.length === b.length && a.every((one) => b.includes(one));

const sameChanges = (
  a: readonly MovedSetting[],
  b: readonly MovedSetting[],
): boolean => JSON.stringify(a) === JSON.stringify(b);

const sameAbove = (a: HeadsAbove, b: HeadsAbove): boolean =>
  a.from.join() === b.from.join() && a.to.join() === b.to.join();

const changesWords = (
  name: string,
  changes: readonly MovedSetting[],
): string =>
  changes.length === 0
    ? `What ${name} and every Tendy in its garden run under stays as it is: Safety and every setting they take.`
    : [
        `What ${name} and every Tendy in its garden run under changes:`,
        ...changes.map((one) => `- ${movedSettingLine(one)}`),
      ].join("\n");

const outcomeWords = (
  move: MoveWaiting,
  outcome: MoveOutcome,
  named: (tendy: TendyId) => string,
): string => {
  const asked = `asked by ${move.asker} because "${move.why}"`;
  if (outcome.kind === "landed")
    return [
      `${move.name} moved ${move.about}, ${asked}; agreed by ${andJoined([named(move.from), named(move.to)])}.`,
      ...(move.changes.length === 0
        ? []
        : [changesWords(move.name, move.changes)]),
    ].join("\n\n");
  if (outcome.kind === "refused")
    return `${named(outcome.by)} refused moving ${move.name} ${move.about}, ${asked}: "${outcome.words}". Nothing moved.`;
  if (outcome.kind === "lapsed")
    return `The move of ${move.name} ${move.about}, ${asked}, lapsed: ${andJoined(outcome.waiting.map(named))} did not answer within a day. Nothing moved.`;
  if (outcome.kind === "ended")
    return `The move of ${move.name} ${move.about}, ${asked}, is over: ${named(outcome.tendy)} has ended. Nothing moved.`;
  return `The move of ${move.name} ${move.about}, ${asked}, was agreed, but the gardens changed before it landed: ${outcome.why}. Nothing moved: ask again if it still holds.`;
};

const askWords = (
  move: MoveWaiting,
  head: TendyId,
  named: (tendy: TendyId) => string,
): string =>
  [
    `${move.asker} asks to move ${move.name}, with every Tendy in its garden, ${move.about}.`,
    changesWords(move.name, move.changes),
    head === move.to
      ? `It joins your garden: you could then end, rename, change the role of and move ${move.name} and the Tendies under it.`
      : `It leaves your garden.`,
    `${move.asker} wrote: "${move.why}"`,
    `Answer with garden.answerMove: tendy ${move.tendy}, head ${head}, answer agree or refuse, and words the asker reads. ${andJoined([named(move.from), named(move.to)])} each answer, and nothing moves until both agree; unanswered by ${move.due}, it lapses.`,
  ].join("\n\n");

export const agreedMoves = (ports: MovePorts): Moves => {
  const { clock, ids, report } = ports;
  let turn: Promise<unknown> = Promise.resolve();
  let timer: unknown = null;

  const named = (tendy: TendyId): string => {
    const live = getTendy(ports.roster(), tendy);
    if (live !== null) return live.name;
    const book = ports.read();
    return (
      ports.ended(tendy) ??
      [...book.waiting, ...book.kept]
        .filter((one) => one.tendy === tendy)
        .at(-1)?.name ??
      tendy
    );
  };

  const gardenOf = (head: TendyId): string => {
    const live = getTendy(ports.roster(), head);
    return live === null ? `${head}'s garden` : gardenCalled(live);
  };

  const askerOf = (by: Hand): string =>
    letterFromWords(by, { person: "the person", tendy: named });

  const aboveOf = (from: TendyId, to: TendyId): HeadsAbove => ({
    from: gardensAbove(ports.roster(), from),
    to: gardensAbove(ports.roster(), to),
  });

  const changedSince = (move: MoveWaiting): string | null => {
    if (!sameChanges(move.changes, ports.changes(move.from, move.to)))
      return `what ${move.name} would run under changed since the move was asked`;
    return sameAbove(move.above, aboveOf(move.from, move.to))
      ? null
      : `the gardens above ${named(move.from)} or ${named(move.to)} changed since the move was asked`;
  };

  const inside = (head: TendyId): readonly TendyId[] =>
    ports
      .roster()
      .entries.filter((entry) => tendyAbove(entry) === head)
      .map((entry) => entry.id);

  const tell = async (told: readonly Told[]): Promise<void> => {
    for (const one of told) {
      const answer =
        one.kind === "fyi"
          ? await ports.fyi(one.to, one.words)
          : one.kind === "person"
            ? await ports.show(one.to, one.look)
            : await ports.mail(one.from, one.to, one.words, one.key);
      if (answer.kind === "refused")
        report(
          `telling ${named(one.to)} of a move`,
          new Error(answer.refusal.why),
        );
    }
  };

  const told = (
    move: MoveWaiting,
    outcome: MoveOutcome,
    words: string,
  ): readonly Told[] => {
    const mover = move.by.kind === "tendy" ? move.by.tendy : null;
    const forPerson =
      move.by.kind === "person" ||
      (outcome.kind === "landed" && move.changes.some((one) => one.critical));
    const toPerson: readonly Told[] =
      forPerson && ports.ended(move.tendy) === null
        ? [
            {
              kind: "person",
              to: move.tendy,
              look: plainShowing(
                `${move.id}-settled`,
                `The move of ${move.name} is settled.`,
                words,
              ),
            },
          ]
        : [];
    const others = [...new Set([move.from, move.to, move.tendy])].filter(
      (one) => one !== mover && ports.ended(one) === null,
    );
    const toMover: readonly Told[] =
      mover === null || ports.ended(mover) !== null
        ? []
        : [
            {
              kind: "mail",
              from: TEND_HAND,
              to: mover,
              words,
              key: `${move.id}-settled`,
            },
          ];
    const unanswered =
      outcome.kind === "landed" || outcome.kind === "stale"
        ? []
        : move.waiting.filter(
            (head) => outcome.kind !== "refused" || head !== outcome.by,
          );
    return [
      ...toMover,
      ...others.map((to): Told => ({
        kind: "fyi",
        to,
        words: unanswered.includes(to) ? `${words}\n\n${VOID_WORDS}` : words,
      })),
      ...toPerson,
    ];
  };

  const settled = async (
    book: MoveBook,
    move: MoveWaiting,
    outcome: MoveOutcome,
  ): Promise<readonly Told[]> => {
    const { above: _above, due: _due, waiting: _waiting, ...asked } = move;
    const kept: MoveKept = { ...asked, settled: stampOf(clock.now()), outcome };
    await ports.write({
      waiting: book.waiting.filter((one) => one.id !== move.id),
      kept: [...book.kept, kept],
    });
    return told(move, outcome, outcomeWords(move, outcome, named));
  };

  const turned = async <T>(work: () => Promise<Turned<T>>): Promise<T> => {
    const next = turn.then(work);
    turn = next.catch(() => undefined);
    const finished = await next;
    arm();
    await tell(finished.told);
    return finished.answer;
  };

  const lapse = (): Promise<void> =>
    turned(async () => {
      const now = stampOf(clock.now());
      let told: readonly Told[] = [];
      for (const move of ports.read().waiting.filter((one) => one.due <= now))
        told = [
          ...told,
          ...(await settled(ports.read(), move, {
            kind: "lapsed",
            waiting: move.waiting,
          })),
        ];
      return { answer: undefined, told };
    });

  const arm = (): void => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
    if (ports.life.aborted) return;
    const due = ports.read().waiting.map((one) => Date.parse(one.due));
    if (due.length === 0) return;
    timer = clock.setTimeout(
      () => {
        timer = null;
        lapse().catch((error: unknown) =>
          report("lapsing the moves nobody answered", error),
        );
      },
      Math.max(0, Math.min(...due) - clock.now()),
    );
  };

  ports.life.addEventListener("abort", () => {
    if (timer !== null) clock.clearTimeout(timer);
  });

  const ask = (by: Hand, moving: Moving): Promise<Answer> =>
    turned(async (): Promise<Turned<Answer>> => {
      const refusing = ports.movable(moving);
      if (refusing !== null) return { answer: refusing, told: [] };
      const entry = getTendy(ports.roster(), moving.tendy);
      if (entry === null || entry.parent === null)
        return {
          answer: refused("gone", `${moving.tendy} is not on the roster`),
          told: [],
        };
      const from = entry.parent;
      const why = moving.why.trim();
      if (why === "")
        return {
          answer: refused(
            "invalid",
            `say why ${entry.name} should move: the reason stays on its history`,
          ),
          told: [],
        };
      if (notOneLine(why))
        return {
          answer: refused(
            "invalid",
            `why is one line of at most ${WHY_AT_MOST} characters: say why ${entry.name} should move in one line`,
          ),
          told: [],
        };
      if (from === moving.parent)
        return {
          answer: refused(
            "invalid",
            `${entry.name} already grows in ${gardenOf(from)}`,
          ),
          told: [],
        };
      const book = ports.read();
      const open = book.waiting.find((one) => one.tendy === entry.id);
      if (open !== undefined)
        return {
          answer: refused(
            "invalid",
            `${entry.name} has a move asked by ${open.asker}, waiting on ${andJoined(open.waiting.map(named))}: wait for it to settle`,
          ),
          told: [],
        };
      const last = book.kept.filter((one) => one.tendy === entry.id).at(-1);
      if (
        last !== undefined &&
        last.outcome.kind === "refused" &&
        last.from === from &&
        last.to === moving.parent &&
        sameIds(last.outcome.garden, inside(last.outcome.by))
      )
        return {
          answer: refused(
            "denied",
            `${named(last.outcome.by)} refused this move at ${last.settled}: ${last.outcome.words}; ask again once ${gardenOf(last.outcome.by)} changes`,
          ),
          told: [],
        };
      if (
        book.waiting.filter((one) => sameHand(one.by, by)).length >=
        WAITING_AT_MOST
      )
        return {
          answer: refused(
            "invalid",
            `you have ${WAITING_AT_MOST} moves waiting: wait for one to settle`,
          ),
          told: [],
        };
      const now = clock.now();
      const move: MoveWaiting = {
        id: `move-${ids.mint()}`,
        by,
        asker: askerOf(by),
        tendy: entry.id,
        name: entry.name,
        from,
        to: moving.parent,
        about: `from ${gardenOf(from)} into ${gardenOf(moving.parent)}`,
        why,
        at: stampOf(now),
        changes: ports.changes(from, moving.parent),
        above: aboveOf(from, moving.parent),
        due: stampOf(now + DAY_MS),
        waiting: [from, moving.parent].filter(
          (head) => by.kind !== "tendy" || by.tendy !== head,
        ),
      };
      await ports.write({ ...book, waiting: [...book.waiting, move] });
      return {
        answer: queued(
          `${andJoined(move.waiting.map(named))} to agree`,
          "tendy",
        ),
        told: move.waiting.map((head): Told => ({
          kind: "mail",
          from: by.kind === "tendy" ? by : TEND_HAND,
          to: head,
          words: askWords(move, head, named),
          key: `${move.id}-${head}`,
        })),
      };
    });

  const answer = (by: Hand, answering: MoveAnswering): Promise<Answer> =>
    turned(async (): Promise<Turned<Answer>> => {
      const book = ports.read();
      const move = book.waiting.find((one) => one.tendy === answering.tendy);
      if (move === undefined)
        return {
          answer: refused(
            "gone",
            `no move of ${named(answering.tendy)} is waiting`,
          ),
          told: [],
        };
      const sides = [move.from, move.to];
      const heads = andJoined(sides.map(named));
      if (by.kind === "tendy" && !sides.includes(by.tendy))
        return {
          answer: refused(
            "denied",
            `${heads} answer this move: you are neither`,
          ),
          told: [],
        };
      if (by.kind === "tendy" && by.tendy !== answering.head)
        return {
          answer: refused(
            "denied",
            "you answer for your own side alone: give head your own id",
          ),
          told: [],
        };
      if (!sides.includes(answering.head))
        return {
          answer: refused(
            "invalid",
            `${heads} answer this move: ${named(answering.head)} is neither`,
          ),
          told: [],
        };
      if (!move.waiting.includes(answering.head))
        return {
          answer: refused(
            "invalid",
            `${named(answering.head)} already agreed to this move`,
          ),
          told: [],
        };
      if (answering.answer === "refuse") {
        const words = answering.words.trim();
        if (words === "")
          return {
            answer: refused(
              "invalid",
              "say why you refuse: the asker reads your words",
            ),
            told: [],
          };
        if (notOneLine(words))
          return {
            answer: refused(
              "invalid",
              `words are one line of at most ${WHY_AT_MOST} characters: say why you refuse in one line`,
            ),
            told: [],
          };
        return {
          answer: done("move", "refused"),
          told: await settled(book, move, {
            kind: "refused",
            by: answering.head,
            words,
            garden: inside(answering.head),
          }),
        };
      }
      const waiting = move.waiting.filter((head) => head !== answering.head);
      if (waiting.length > 0) {
        await ports.write({
          ...book,
          waiting: book.waiting.map((one) =>
            one.id === move.id ? { ...one, waiting } : one,
          ),
        });
        return { answer: done("move", "waiting"), told: [] };
      }
      const moving = { tendy: move.tendy, parent: move.to, why: move.why };
      const refusing = ports.movable(moving);
      const changed =
        refusing !== null && refusing.kind === "refused"
          ? refusing.refusal.why
          : changedSince(move);
      if (changed !== null)
        return {
          answer: done("move", "stale"),
          told: await settled(book, move, { kind: "stale", why: changed }),
        };
      const landed = await ports.move(moving);
      if (landed.kind === "refused")
        return {
          answer: done("move", "stale"),
          told: await settled(book, move, {
            kind: "stale",
            why: landed.refusal.why,
          }),
        };
      return {
        answer: done("move", "landed"),
        told: await settled(book, move, { kind: "landed" }),
      };
    });

  const seen = (): Promise<void> =>
    turned(async () => {
      let told: readonly Told[] = [];
      for (const move of ports.read().waiting) {
        const gone = [move.tendy, move.from, move.to].find(
          (one) => ports.ended(one) !== null,
        );
        if (gone !== undefined)
          told = [
            ...told,
            ...(await settled(ports.read(), move, {
              kind: "ended",
              tendy: gone,
            })),
          ];
      }
      return { answer: undefined, told };
    });

  arm();
  return { ask, answer, seen };
};

export const ONLY_A_TENDYS_PRESS =
  'a press asks or answers a move only as the Tendy that drew it, and no Tendy drew this one, so nothing was asked or answered: the person moves a garden by dragging it in the sidebar or with "Grows in" on its row, and answers a move on its Gardener\'s row';

export const MOVES_BY_A_TENDY =
  "a toolkit's own code asks or answers no move: a Tendy moves a garden, or the person does";

const MOVING: ItsTendyWords = {
  byToolkit: MOVES_BY_A_TENDY,
  undrawn: ONLY_A_TENDYS_PRESS,
};

export const moveToolkits = (moves: () => Moves): readonly Toolkit[] => [
  derivedToolkit("tendies.move", "Garden", "anyRole", (tend, input) =>
    asItsTendy(tend, MOVING, null, (by) => moves().ask(by, input)),
  ),
  derivedToolkit("tendies.answerMove", "Garden", "anyRole", (tend, input) =>
    asItsTendy(tend, MOVING, null, (by) => moves().answer(by, input)),
  ),
];
