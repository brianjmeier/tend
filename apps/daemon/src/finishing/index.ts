import {
  plainShowing,
  type Answer,
  type At,
  type Hand,
  type Showing,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type {
  Begun,
  TurnEvent,
  TurnEvents,
} from "../../../../packages/programs/src/index";
import { resultCallsWords } from "../../../../packages/tend/src/holding";
import type { CallName } from "../../../../packages/tend/src/ids";
import {
  getTendy,
  type Cause,
  type Obligated,
  type Roster,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import type { Report } from "../scope/task";
import {
  excuses,
  isOver,
  LEAVE_RESULT,
  obligationsOnly,
  openRound,
  owesNoResult,
  resultReminderKey,
  roundAhead,
  sameObligation,
  type Finishing,
  type Obligation,
  type Sending,
} from "../tendies/finishing";

export type FinishingOptions = {
  readonly turns: Pick<TurnEvents, "subscribe">;
  readonly roster: () => Roster;
  readonly runs: (tendy: TendyId) => boolean;
  readonly awaitingApproval: (tendy: TendyId) => boolean;
  readonly kept: (tendy: TendyId) => Finishing | "none";
  readonly keep: (tendy: TendyId, finishing: Finishing) => Promise<void>;
  readonly send: (to: TendyId, words: string, key: string) => Promise<Answer>;
  readonly show: (tendy: TendyId, look: Showing) => Promise<Answer>;
  readonly owes: (entry: RosterEntry) => readonly CallName[];
  readonly own: (
    what: string,
    work: (signal: AbortSignal) => Promise<void>,
  ) => void;
  readonly now: () => number;
  readonly report: Report;
};

export type Assigning = Obligated & {
  readonly generation: string;
  readonly words: string;
};

export type Finished = {
  reminded(tendy: TendyId, round: number): boolean;
  resulted(tendy: TendyId): void;
  assigned(tendy: TendyId, by: Hand, about: Assigning | null): void;
  again(tendy: TendyId, about: Assigning): boolean;
  settled(tendy: TendyId, obligation: Obligated): void;
  unrevived(tendy: TendyId): void;
  forget(tendy: TendyId): void;
  follow(signal: AbortSignal): Promise<void>;
};

export const finishedWords = (
  name: string,
  outcome: string,
  words: string,
): string => `${name} finished: ${outcome}: ${words}`;

export const RESULT_LOOK = "finishing/result";

export const idleTwiceWords = (name: string): string =>
  `${name} went idle twice without a result`;

export const unremindedWords = (name: string, why: string): string =>
  `${name} owes a result and could not be reminded of it: ${why}`;

export const IDLE_AGAIN = "it went idle again after its reminder";

export const stillOwedWords = (words: string): string =>
  `Your turn ended and this is still owed: ${words}`;

export const unremindedFailure = (why: string): string =>
  `its reminder could not be delivered: ${why}`;

export const idleReminder = (
  calls: readonly CallName[],
  starter: string | null,
): string =>
  `Your turn ended with no result, and nothing you run or started still works toward it. When your work is finished, leave your result with ${calls.length === 0 ? LEAVE_RESULT : resultCallsWords(calls)}${starter === null ? "." : `: ${starter}, who started you, is woken by it.`}`;

type Ended = Extract<TurnEvent, { readonly kind: "ended" }>;

type Occasion =
  | { readonly kind: "ended"; readonly ended: Ended }
  | { readonly kind: "settled" }
  | { readonly kind: "result" }
  | { readonly kind: "reconciled" };

const RECONCILED: Occasion = { kind: "reconciled" };

type Judged = { readonly next: Finishing; readonly mail: Sending | null };

type ResultJudged = Judged & { readonly look: Showing | null };

const closed = (finishing: Finishing): Finishing => ({
  ...finishing,
  round: { ...finishing.round, state: "closed" },
});

const nextRound = (finishing: Finishing, cause: Cause): Finishing => ({
  ...finishing,
  round: openRound(finishing.round.n + 1, cause),
});

const obligationKey = (tendy: TendyId, one: Obligation): string =>
  `finishing/${tendy}/${one.toolkit}/${one.key}/${one.round.n}/reminder`;

const stamp = (ms: number): At => new Date(ms).toISOString();

const withObligations = (
  finishing: Finishing,
  obligations: readonly Obligation[],
): Finishing => ({ ...finishing, obligations });

const eachObligation = (
  finishing: Finishing,
  change: (one: Obligation) => Obligation,
): Finishing => {
  const next = finishing.obligations.map(change);
  return next.every((one, at) => one === finishing.obligations[at])
    ? finishing
    : withObligations(finishing, next);
};

const turnEnded = (one: Obligation): Obligation =>
  isOver(one.round) || one.idle ? one : { ...one, idle: true };

const stopped = (one: Obligation): Obligation =>
  isOver(one.round)
    ? one
    : { ...one, round: { ...one.round, state: "closed" }, idle: false };

export const finishing = ({
  turns,
  roster,
  runs,
  awaitingApproval,
  kept,
  keep,
  send,
  show,
  owes,
  own,
  now,
  report,
}: FinishingOptions): Finished => {
  const latest = new Map<TendyId, Finishing>();
  const open = new Set<TendyId>();

  const partOf = (tendy: TendyId): Finishing | "none" =>
    latest.get(tendy) ?? kept(tendy);

  const waitsOnChildren = (
    tendy: TendyId,
    part: Finishing,
    entries: readonly RosterEntry[],
  ): boolean =>
    entries.some((child) =>
      excuses(partOf(child.id), child.state, tendy, part),
    );

  const resultPath = (
    entry: RosterEntry,
    part: Finishing,
    starter: RosterEntry | null,
  ): ResultJudged | null => {
    const result = entry.result;
    if (
      result === null ||
      (part.told.kind === "result" && part.told.id === result.id)
    )
      return null;
    const next: Finishing = {
      ...closed(part),
      told: { kind: "result", id: result.id },
    };
    const words = finishedWords(entry.name, result.outcome, result.words);
    if (starter !== null)
      return {
        next,
        mail: {
          to: starter.id,
          words,
          key: `finishing/${entry.id}/result/${result.id}`,
          kind: "told",
        },
        look: null,
      };
    return {
      next,
      mail: null,
      look:
        part.starter !== null || part.round.cause?.by.kind === "person"
          ? plainShowing(RESULT_LOOK, words, "")
          : null,
    };
  };

  const missed = (
    entry: RosterEntry,
    part: Finishing,
    starter: RosterEntry | null,
    calls: readonly CallName[],
    failure: string,
    words: string,
  ): Judged => ({
    next: {
      ...part,
      round: {
        ...part.round,
        state: "missed",
        miss: { at: stamp(now()), owes: calls, failure },
      },
    },
    mail:
      starter === null
        ? null
        : {
            to: starter.id,
            words,
            key: `finishing/${entry.id}/${part.round.n}/idle`,
            kind: "told",
          },
  });

  const idlePath = (
    entry: RosterEntry,
    part: Finishing,
    starter: RosterEntry | null,
  ): Judged | null => {
    if (isOver(part.round)) return null;
    const calls = owes(entry);
    if (starter === null && calls.length === 0)
      return { next: closed(part), mail: null };
    if (part.round.state !== "open")
      return missed(
        entry,
        part,
        starter,
        calls,
        IDLE_AGAIN,
        idleTwiceWords(entry.name),
      );
    return {
      next: { ...part, round: { ...part.round, state: "reminded" } },
      mail: {
        to: entry.id,
        words: idleReminder(calls, starter?.name ?? null),
        key: resultReminderKey(entry.id, part.round.n),
        kind: "reminder",
      },
    };
  };

  const waiting = (
    tendy: TendyId,
    part: Finishing,
    occasion: Occasion,
    entries: readonly RosterEntry[],
  ): boolean => {
    if (occasion.kind === "ended" && occasion.ended.after !== "nothing")
      return true;
    return (
      runs(tendy) ||
      awaitingApproval(tendy) ||
      waitsOnChildren(tendy, part, entries)
    );
  };

  const missedOne = (one: Obligation, failure: string): Obligation => ({
    ...one,
    round: {
      ...one.round,
      state: "missed",
      miss: { at: stamp(now()), owes: [], failure },
    },
    idle: false,
  });

  const unreminded = (
    tendy: TendyId,
    part: Finishing,
    why: string,
  ): Judged | null => {
    const listed = roster();
    const entry = getTendy(listed, tendy);
    if (entry === null || part.round.state !== "reminded") return null;
    return missed(
      entry,
      part,
      part.starter === null ? null : getTendy(listed, part.starter),
      owes(entry),
      unremindedFailure(why),
      unremindedWords(entry.name, why),
    );
  };

  const answered = async (
    tendy: TendyId,
    mail: Sending,
    answer: Answer,
  ): Promise<Sending | null> => {
    const part = partOf(tendy);
    if (part === "none" || !part.sending.some((one) => one.key === mail.key))
      return null;
    if (
      answer.kind === "refused" &&
      mail.kind === "told" &&
      getTendy(roster(), mail.to) !== null
    )
      return null;
    const rest: Finishing = {
      ...part,
      sending: part.sending.filter((one) => one.key !== mail.key),
    };
    const missing =
      answer.kind === "refused" &&
      mail.kind === "reminder" &&
      mail.key === resultReminderKey(tendy, part.round.n)
        ? unreminded(tendy, rest, answer.refusal.why)
        : null;
    const kept =
      missing === null
        ? rest
        : {
            ...missing.next,
            sending:
              missing.mail === null
                ? rest.sending
                : [...rest.sending, missing.mail],
          };
    const next =
      answer.kind === "refused" && mail.kind === "reminder"
        ? eachObligation(kept, (one) =>
            one.round.state === "reminded" &&
            obligationKey(tendy, one) === mail.key
              ? missedOne(one, unremindedFailure(answer.refusal.why))
              : one,
          )
        : kept;
    latest.set(tendy, next);
    await keep(tendy, next);
    return missing?.mail ?? null;
  };

  const deliver = async (
    tendy: TendyId,
    mails: readonly Sending[],
  ): Promise<void> => {
    const left = [...mails];
    for (let mail = left.shift(); mail !== undefined; mail = left.shift()) {
      const answer = await send(mail.to, mail.words, mail.key);
      if (answer.kind === "refused")
        report(
          `telling ${mail.to} how ${tendy} finished`,
          new Error(answer.refusal.why),
        );
      const then = await answered(tendy, mail, answer);
      if (then !== null) left.push(then);
    }
  };

  const shown = async (tendy: TendyId, look: Showing | null): Promise<void> => {
    if (look === null) return;
    const what = `showing the person how ${tendy} finished`;
    try {
      const answer = await show(tendy, look);
      if (answer.kind === "refused")
        report(what, new Error(answer.refusal.why));
    } catch (error) {
      report(what, error);
    }
  };

  const settle = (
    tendy: TendyId,
    was: Finishing,
    next: Finishing,
    mails: readonly Sending[],
    look: Showing | null,
  ): void => {
    if (next === was && mails.length === 0) return;
    const staged: Finishing =
      mails.length === 0
        ? next
        : { ...next, sending: [...next.sending, ...mails] };
    latest.set(tendy, staged);
    own(`telling how ${tendy} finished`, async () => {
      if (latest.get(tendy) === staged) {
        try {
          await keep(tendy, staged);
        } catch (error) {
          if (latest.get(tendy) === staged) latest.delete(tendy);
          throw error;
        }
      }
      await shown(tendy, look);
      await deliver(tendy, mails);
    });
  };

  const idleJudged = (
    occasion: Occasion,
    entry: RosterEntry,
    part: Finishing,
    starter: RosterEntry | null,
    entries: readonly RosterEntry[],
  ): Judged | null => {
    if (occasion.kind === "result") return null;
    if (occasion.kind === "ended" && occasion.ended.begun.kind === "person")
      return null;
    if (occasion.kind === "reconciled" && part.round.state !== "open")
      return null;
    return waiting(entry.id, part, occasion, entries)
      ? null
      : idlePath(entry, part, starter);
  };

  const judgeEntry = (
    entry: RosterEntry,
    occasion: Occasion,
    was: Finishing,
    starter: RosterEntry | null,
    entries: readonly RosterEntry[],
  ): void => {
    const tendy = entry.id;
    if (occasion.kind === "ended" && occasion.ended.how === "stopped") {
      settle(tendy, was, eachObligation(closed(was), stopped), [], null);
      return startersExcuseEnded(was, starter);
    }
    const result = resultPath(entry, was, starter);
    const told = idleEnd(occasion)
      ? eachObligation(result?.next ?? was, turnEnded)
      : (result?.next ?? was);
    const idle = idleJudged(occasion, entry, told, starter, entries);
    settle(
      tendy,
      was,
      idle?.next ?? told,
      [result?.mail ?? null, idle?.mail ?? null].filter(
        (mail): mail is Sending => mail !== null,
      ),
      result?.look ?? null,
    );
  };

  const idleEnd = (occasion: Occasion): boolean =>
    occasion.kind === "ended" &&
    occasion.ended.after === "nothing" &&
    occasion.ended.begun.kind !== "person";

  const startersExcuseEnded = (
    was: Finishing,
    starter: RosterEntry | null,
  ): void => {
    if (starter !== null && !isOver(was.round)) judge(starter.id, RECONCILED);
  };

  const judge = (tendy: TendyId, occasion: Occasion): void => {
    const was = partOf(tendy);
    if (was === "none") return;
    const listed = roster();
    const entry = getTendy(listed, tendy);
    if (entry !== null)
      judgeEntry(
        entry,
        occasion,
        was,
        was.starter === null ? null : getTendy(listed, was.starter),
        listed.entries,
      );
  };

  const resume = (): void => {
    const { entries } = roster();
    const listed = new Map<TendyId, RosterEntry>();
    for (const entry of entries)
      if (!listed.has(entry.id)) listed.set(entry.id, entry);
    listed.forEach((entry) => {
      const was = partOf(entry.id);
      if (was === "none") return;
      if (was.sending.length > 0)
        own(`telling again how ${entry.id} finished`, () =>
          deliver(entry.id, was.sending),
        );
      if (entry.result !== null)
        judgeEntry(
          entry,
          { kind: "result" },
          was,
          was.starter === null ? null : (listed.get(was.starter) ?? null),
          entries,
        );
    });
  };

  const begun = (tendy: TendyId, by: Begun): void => {
    open.add(tendy);
    const part = partOf(tendy);
    if (
      part === "none" ||
      !isOver(part.round) ||
      by.kind !== "tendy" ||
      by.tendy !== part.starter
    )
      return;
    settle(
      tendy,
      part,
      {
        ...nextRound(part, { kind: "mailedAgain", by }),
        starterRound: roundAhead(partOf(by.tendy)),
      },
      [],
      null,
    );
  };

  const obliged = (
    tendy: TendyId,
    was: Finishing | "none",
    by: Hand,
    about: Assigning,
  ): void => {
    const part = was === "none" ? obligationsOnly() : was;
    const held = part.obligations.find((one) => sameObligation(one, about));
    const next: Obligation = {
      toolkit: about.toolkit,
      key: about.key,
      generation: about.generation,
      words: about.words,
      round: openRound((held?.round.n ?? 0) + 1, { kind: "assign", by }),
      idle: false,
    };
    settle(
      tendy,
      part,
      withObligations(part, [
        ...part.obligations.filter((one) => one !== held),
        next,
      ]),
      [],
      null,
    );
  };

  const confirmed = (
    tendy: TendyId,
    was: Finishing,
    held: Obligation,
  ): void => {
    if (held.round.state === "reminded")
      return settle(
        tendy,
        was,
        eachObligation(was, (one) =>
          one === held ? missedOne(one, IDLE_AGAIN) : one,
        ),
        [],
        null,
      );
    const reminded: Obligation = {
      ...held,
      round: { ...held.round, state: "reminded" },
      idle: false,
    };
    settle(
      tendy,
      was,
      eachObligation(was, (one) => (one === held ? reminded : one)),
      [
        {
          to: tendy,
          words: stillOwedWords(held.words),
          key: obligationKey(tendy, reminded),
          kind: "reminder",
        },
      ],
      null,
    );
  };

  const heard = (tendy: TendyId, event: TurnEvent): void => {
    if (event.kind === "started") begun(tendy, event.begun);
    if (event.kind === "ended") open.delete(tendy);
    if (event.kind === "ended" && event.of === "work")
      judge(tendy, { kind: "ended", ended: event });
    if (
      event.kind === "background" &&
      event.work === "none" &&
      !open.has(tendy)
    )
      judge(tendy, { kind: "settled" });
  };

  return {
    reminded: (tendy, round) => {
      const part = partOf(tendy);
      return (
        part !== "none" &&
        part.round.n === round &&
        part.round.state === "reminded"
      );
    },
    resulted: (tendy) => judge(tendy, { kind: "result" }),
    unrevived: (tendy) => {
      const was = partOf(tendy);
      if (was !== "none" && was.starter !== null)
        startersExcuseEnded(was, getTendy(roster(), was.starter));
    },
    assigned: (tendy, by, about) => {
      const was = partOf(tendy);
      if (about !== null) return obliged(tendy, was, by, about);
      if (was === "none" || owesNoResult(was)) return;
      settle(tendy, was, nextRound(was, { kind: "assign", by }), [], null);
    },
    again: (tendy, about) => {
      const was = partOf(tendy);
      const held =
        was === "none"
          ? undefined
          : was.obligations.find((one) => sameObligation(one, about));
      if (
        was === "none" ||
        held === undefined ||
        held.generation !== about.generation
      )
        return false;
      if (held.idle && !open.has(tendy)) confirmed(tendy, was, held);
      return true;
    },
    settled: (tendy, obligation) => {
      const was = partOf(tendy);
      if (
        was !== "none" &&
        was.obligations.some((one) => sameObligation(one, obligation))
      )
        settle(
          tendy,
          was,
          withObligations(
            was,
            was.obligations.filter((one) => !sameObligation(one, obligation)),
          ),
          [],
          null,
        );
    },
    forget: (tendy) => {
      latest.delete(tendy);
      open.delete(tendy);
    },
    follow: async (signal) => {
      resume();
      for await (const { tendy, event } of turns.subscribe(signal)) {
        try {
          heard(tendy, event);
        } catch (error) {
          report(`judging whether ${tendy} finished`, error);
        }
      }
    },
  };
};
