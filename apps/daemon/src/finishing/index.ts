import {
  plainShowing,
  REMINDER_BEGINS,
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
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  resultWaits,
  finishedWords,
} from "../../../../packages/tend/src/result-waits";
import { resultCallsWords } from "../../../../packages/tend/src/holding";
import type { CallName } from "../../../../packages/tend/src/ids";
import {
  getTendy,
  type Cause,
  type Obligated,
  type Promised,
  type Roster,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import type { Unstall } from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";
import {
  isOver,
  LEAVE_RESULT,
  obligationLead,
  obligationsOnly,
  openRound,
  owesNoResult,
  resultReminderKey,
  roundAhead,
  sameObligation,
  settledRoundOf,
  type Finishing,
  type Obligation,
  type Round,
  type Sending,
  type Unkept,
  unkeptWords,
} from "../tendies/finishing";
import {
  excusesObligation,
  excusesResult,
  type RestsOf,
} from "../tendies/rests";

export type FinishingOptions = {
  readonly turns: Pick<TurnEvents, "subscribe">;
  readonly roster: () => Roster;
  readonly rests: RestsOf;
  readonly kept: (tendy: TendyId) => Finishing | "none";
  readonly keep: (tendy: TendyId, finishing: Finishing) => Promise<void>;
  readonly send: (to: TendyId, words: string, key: string) => Promise<Answer>;
  readonly show: (tendy: TendyId, look: Showing) => Promise<Answer>;
  readonly owes: (entry: RosterEntry) => readonly CallName[];
  readonly own: (
    what: string,
    work: (signal: AbortSignal) => Promise<void>,
  ) => void;
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  readonly report: Report;
};

export type Assigning = Obligated & {
  readonly generation: string;
  readonly words: string;
};

export type Finished = {
  reminded(tendy: TendyId, round: number): boolean;
  resulted(tendy: TendyId): void;
  waitForResult(
    by: TendyId,
    peer: TendyId,
    after: string | null,
    stop: boolean,
  ): Answer;
  observed(roster: Roster): void;
  assigned(tendy: TendyId, by: Hand, about: Assigning | null): void;
  again(tendy: TendyId, about: Assigning): boolean;
  settled(tendy: TendyId, obligation: Obligated): void;
  promised(tendy: TendyId, promise: Promised): void;
  unpromised(tendy: TendyId, of: Obligated, how: "mailed" | "dropped"): void;
  unstall(tendy: TendyId, how: Unstall): Answer;
  unrevived(tendy: TendyId): void;
  childEnded(starter: TendyId): void;
  /** Looks again at one whose last turn was held back as owed, and is not to be asked again. */
  nothingFollows(tendy: TendyId): void;
  woke(tendy: TendyId): void;
  forget(tendy: TendyId): void;
  resume(): void;
  follow(signal: AbortSignal): Promise<void>;
};

export { finishedWords };

export const RESULT_LOOK = "finishing/result";

export const idleTwiceWords = (name: string): string =>
  `${name} went idle twice without a result`;

export const unremindedWords = (name: string, why: string): string =>
  `${name} owes a result and could not be reminded of it: ${why}`;

export const IDLE_AGAIN = "it stopped again after one reminder";

export const unkeptReminder = (unkept: readonly Unkept[]): string =>
  unkept.length === 0
    ? ""
    : ` What was promised to you will not come: ${unkept.map(unkeptWords).join("; ")}.`;

export const unkeptFailure = (unkept: readonly Unkept[]): string =>
  unkept.length === 0
    ? IDLE_AGAIN
    : `${IDLE_AGAIN}, and what was promised to it will not come: ${unkept.map(unkeptWords).join("; ")}`;

export const NOT_STALLED = "nothing it owes is stalled now";

export const stalledOwingWords = (
  name: string,
  owed: string,
  failure: string,
): string =>
  `${name} stopped with this still owed: ${owed}. Why: ${failure}. Get it done, or ask the person.`;

export const stillOwedWords = (words: string): string =>
  `${REMINDER_BEGINS} and this is still owed: ${words}`;

export const unremindedFailure = (why: string): string =>
  `its reminder could not be delivered: ${why}`;

export const idleReminder = (
  calls: readonly CallName[],
  starter: string | null,
): string =>
  `${REMINDER_BEGINS} with no result, and nothing you run or started still works toward it. When your work is finished, leave your result with ${calls.length === 0 ? LEAVE_RESULT : resultCallsWords(calls)}${starter === null ? "." : `: ${starter}, who started you, is woken by it.`}`;

type Ended = Extract<TurnEvent, { readonly kind: "ended" }>;

type Occasion =
  | { readonly kind: "ended"; readonly ended: Ended }
  | { readonly kind: "settled" }
  | { readonly kind: "result" }
  | { readonly kind: "reconciled" }
  | { readonly kind: "lifted" };

const RECONCILED: Occasion = { kind: "reconciled" };

const LIFTED: Occasion = { kind: "lifted" };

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
  `finishing/${tendy}/${one.toolkit}/${one.key}/${one.round.n}`;

const reminderKey = (tendy: TendyId, one: Obligation): string =>
  `${obligationKey(tendy, one)}/reminder`;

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
  rests,
  kept,
  keep,
  send,
  show,
  owes,
  own,
  clock,
  report,
}: FinishingOptions): Finished => {
  const latest = new Map<TendyId, Finishing>();
  const open = new Set<TendyId>();
  const armed = new Map<string, unknown>();
  const now = (): number => clock.now();

  const partOf = (tendy: TendyId): Finishing | "none" =>
    latest.get(tendy) ?? kept(tendy);

  const withPart =
    (tendy: TendyId, part: Finishing) =>
    (one: TendyId): Finishing | "none" =>
      one === tendy ? part : partOf(one);

  const withoutUnkept = (
    part: Finishing,
    unkept: readonly Unkept[],
  ): Finishing =>
    unkept.length === 0
      ? part
      : {
          ...part,
          promised: part.promised.filter(
            (one) => !unkept.some((gone) => sameObligation(gone, one)),
          ),
        };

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
        miss: {
          at: stamp(now()),
          owes: calls,
          failure,
          told: starter !== null,
        },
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
    const { unkept } = rests(entry.id, withPart(entry.id, part));
    if (starter === null && calls.length === 0)
      return { next: closed(withoutUnkept(part, unkept)), mail: null };
    if (part.round.state !== "open")
      return missed(
        entry,
        withoutUnkept(part, unkept),
        starter,
        calls,
        unkeptFailure(unkept),
        idleTwiceWords(entry.name),
      );
    return {
      next: { ...part, round: { ...part.round, state: "reminded" } },
      mail: {
        to: entry.id,
        words:
          idleReminder(calls, starter?.name ?? null) + unkeptReminder(unkept),
        key: resultReminderKey(entry.id, part.round.n),
        kind: "reminder",
      },
    };
  };

  const waiting = (
    entry: RosterEntry,
    part: Finishing,
    occasion: Occasion,
  ): boolean =>
    (occasion.kind === "ended" && occasion.ended.after !== "nothing") ||
    excusesResult(rests(entry.id, withPart(entry.id, part)));

  const missedOne = (
    one: Obligation,
    failure: string,
    told: boolean,
  ): Obligation => ({
    ...one,
    round: {
      ...one.round,
      state: "missed",
      miss: { at: stamp(now()), owes: [], failure, told },
    },
    idle: false,
  });

  // A toolkit's obligation that stalls is told to the live Tendy that started its holder, as a result it owes would be.
  const stalledOne = (
    tendy: TendyId,
    part: Finishing,
    held: Obligation,
    failure: string,
  ): Judged => {
    const listed = roster();
    const entry = getTendy(listed, tendy);
    const starter =
      part.starter === null ? null : getTendy(listed, part.starter);
    const mail: Sending | null =
      entry === null || starter === null
        ? null
        : {
            to: starter.id,
            words: stalledOwingWords(
              entry.name,
              obligationLead(held.words),
              failure,
            ),
            key: `${obligationKey(tendy, held)}/idle/${now()}`,
            kind: "told",
          };
    return {
      next: eachObligation(part, (one) =>
        one === held ? missedOne(one, failure, mail !== null) : one,
      ),
      mail,
    };
  };

  const againOne = (one: Obligation, by: Hand): Obligation => ({
    ...one,
    round: {
      n: one.round.n + 1,
      state: "reminded",
      cause: { kind: "mailedAgain", by },
      miss: null,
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
    const unheard =
      answer.kind === "refused" && mail.kind === "reminder"
        ? kept.obligations.find(
            (one) =>
              one.round.state === "reminded" &&
              mail.key.startsWith(reminderKey(tendy, one)),
          )
        : undefined;
    const stall =
      unheard === undefined || answer.kind !== "refused"
        ? null
        : stalledOne(
            tendy,
            kept,
            unheard,
            unremindedFailure(answer.refusal.why),
          );
    const next =
      stall === null
        ? kept
        : stall.mail === null
          ? stall.next
          : { ...stall.next, sending: [...stall.next.sending, stall.mail] };
    latest.set(tendy, next);
    await keep(tendy, next);
    return missing?.mail ?? stall?.mail ?? null;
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

  const peers = resultWaits({
    waiting: (who) => {
      const part = partOf(who);
      return part === "none" ? [] : part.peers;
    },
    starter: (peer) => {
      const part = partOf(peer);
      return part === "none" ? null : part.starter;
    },
    save: (who, peers, news) => {
      const was = partOf(who);
      const part = was === "none" ? obligationsOnly() : was;
      settle(
        who,
        part,
        { ...part, peers },
        news.map((one) => ({ ...one, to: who, kind: "told" })),
        null,
      );
    },
  });

  const idleJudged = (
    occasion: Occasion,
    entry: RosterEntry,
    part: Finishing,
    starter: RosterEntry | null,
  ): Judged | null => {
    if (occasion.kind === "result") return null;
    if (occasion.kind === "ended" && occasion.ended.begun.kind === "person")
      return null;
    if (occasion.kind === "reconciled" && part.round.state !== "open")
      return null;
    if (
      occasion.kind === "lifted" &&
      part.sending.some(
        (one) => one.key === resultReminderKey(entry.id, part.round.n),
      )
    )
      return null;
    return waiting(entry, part, occasion)
      ? null
      : idlePath(entry, part, starter);
  };

  const judgeEntry = (
    entry: RosterEntry,
    occasion: Occasion,
    was: Finishing,
    starter: RosterEntry | null,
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
    const idle = idleJudged(occasion, entry, told, starter);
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
      );
  };

  const promiseKey = (tendy: TendyId, one: Obligated): string =>
    `${tendy}/${one.toolkit}/${one.key}`;

  const disarm = (tendy: TendyId, one: Obligated): void => {
    const key = promiseKey(tendy, one);
    const timer = armed.get(key);
    if (timer !== undefined) clock.clearTimeout(timer);
    armed.delete(key);
  };

  const ranOut = (tendy: TendyId, one: Promised): void => {
    armed.delete(promiseKey(tendy, one));
    const part = partOf(tendy);
    const still =
      part !== "none" &&
      part.promised.some(
        (held) => sameObligation(held, one) && held.until === one.until,
      );
    if (still && !open.has(tendy)) judge(tendy, LIFTED);
  };

  const arm = (tendy: TendyId, one: Promised): void => {
    disarm(tendy, one);
    armed.set(
      promiseKey(tendy, one),
      clock.setTimeout(
        () => ranOut(tendy, one),
        Math.max(0, Date.parse(one.until) - now()),
      ),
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
      peers.track(entry.id, was.peers);
      was.promised.forEach((one) => arm(entry.id, one));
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
        );
    });
    peers.observed({ entries });
  };

  const begun = (tendy: TendyId, by: Begun): void => {
    open.add(tendy);
    const part = partOf(tendy);
    if (part === "none" || by.kind !== "tendy" || by.tendy !== part.starter)
      return;
    const nudged = eachObligation(part, (one) =>
      one.round.state === "missed" ? againOne(one, by) : one,
    );
    settle(
      tendy,
      part,
      isOver(part.round)
        ? {
            ...nextRound(nudged, { kind: "mailedAgain", by }),
            starterRound: roundAhead(partOf(by.tendy)),
          }
        : nudged,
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
      round: openRound(
        Math.max(held?.round.n ?? 0, settledRoundOf(part, about)) + 1,
        { kind: "assign", by },
      ),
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

  const remindedOne = (tendy: TendyId, held: Obligation) => {
    const reminded: Obligation = {
      ...held,
      round: { ...held.round, state: "reminded" },
      idle: false,
    };
    const mail: Sending = {
      to: tendy,
      words: stillOwedWords(held.words),
      key: `${reminderKey(tendy, reminded)}/${now()}`,
      kind: "reminder",
    };
    return { reminded, mail };
  };

  const confirmed = (
    tendy: TendyId,
    was: Finishing,
    held: Obligation,
  ): void => {
    if (held.round.state === "reminded") {
      const stall = stalledOne(tendy, was, held, IDLE_AGAIN);
      return settle(
        tendy,
        was,
        stall.next,
        stall.mail === null ? [] : [stall.mail],
        null,
      );
    }
    const { reminded, mail } = remindedOne(tendy, held);
    settle(
      tendy,
      was,
      eachObligation(was, (one) => (one === held ? reminded : one)),
      [mail],
      null,
    );
  };

  const BY_THE_PERSON: Hand = { kind: "person" };

  const afresh = (round: Round): Round =>
    round.state === "reminded"
      ? openRound(round.n + 1, { kind: "mailedAgain", by: BY_THE_PERSON })
      : round;

  const awoke = (tendy: TendyId): void => {
    const was = partOf(tendy);
    const listed = roster();
    const entry = getTendy(listed, tendy);
    if (
      was === "none" ||
      entry === null ||
      open.has(tendy) ||
      was.sending.some((one) => one.to === tendy && one.kind === "reminder") ||
      waiting(entry, was, LIFTED)
    )
      return;
    const fresh = eachObligation({ ...was, round: afresh(was.round) }, (one) =>
      one.idle ? { ...one, round: afresh(one.round) } : one,
    );
    const starter =
      fresh.starter === null ? null : getTendy(listed, fresh.starter);
    const idle = idlePath(entry, fresh, starter);
    const mails: Sending[] = idle?.mail ? [idle.mail] : [];
    const next = eachObligation(idle?.next ?? fresh, (one) => {
      if (!one.idle || isOver(one.round)) return one;
      const { reminded, mail } = remindedOne(tendy, one);
      mails.push(mail);
      return reminded;
    });
    settle(tendy, was, next, mails, null);
  };

  const rested = (part: Finishing): Finishing =>
    eachObligation(
      part.round.state === "missed" ? closed(part) : part,
      (one) =>
        one.round.state === "missed"
          ? { ...one, round: { ...one.round, state: "closed" }, idle: false }
          : one,
    );

  const remindedAgain = (
    tendy: TendyId,
    part: Finishing,
  ): { readonly next: Finishing; readonly mails: readonly Sending[] } => {
    const listed = roster();
    const entry = getTendy(listed, tendy);
    const starter =
      part.starter === null ? null : getTendy(listed, part.starter);
    const result: Round =
      part.round.state === "missed"
        ? {
            n: part.round.n + 1,
            state: "reminded",
            cause: { kind: "mailedAgain", by: BY_THE_PERSON },
            miss: null,
          }
        : part.round;
    const obligations = part.obligations.map((one) =>
      one.round.state === "missed" ? againOne(one, BY_THE_PERSON) : one,
    );
    const mails: Sending[] = [];
    if (result !== part.round)
      mails.push({
        to: tendy,
        words: idleReminder(
          entry === null ? [] : owes(entry),
          starter?.name ?? null,
        ),
        key: resultReminderKey(tendy, result.n),
        kind: "reminder",
      });
    obligations.forEach((one, at) => {
      if (one !== part.obligations[at])
        mails.push({
          to: tendy,
          words: stillOwedWords(one.words),
          key: `${reminderKey(tendy, one)}/${now()}`,
          kind: "reminder",
        });
    });
    return { next: { ...part, round: result, obligations }, mails };
  };

  const unstall = (tendy: TendyId, how: Unstall): Answer => {
    const was = partOf(tendy);
    const stalled =
      was !== "none" &&
      (was.round.state === "missed" ||
        was.obligations.some((one) => one.round.state === "missed"));
    if (!stalled) return refused("invalid", NOT_STALLED);
    if (how === "rest") {
      settle(tendy, was, rested(was), [], null);
      return done("unstalled", how);
    }
    const again = remindedAgain(tendy, was);
    settle(tendy, was, again.next, again.mails, null);
    return done("unstalled", how);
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
    waitForResult: (by, peer, after, stop) =>
      peers.wait(roster(), by, peer, after, stop),
    observed: peers.observed,
    unstall,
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
      if (
        held.idle &&
        !open.has(tendy) &&
        !excusesObligation(rests(tendy, withPart(tendy, was)), about)
      )
        confirmed(tendy, was, held);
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
          {
            ...withObligations(
              was,
              was.obligations.filter((one) => !sameObligation(one, obligation)),
            ),
            settledRounds: [
              ...was.settledRounds.filter(
                (one) => !sameObligation(one, obligation),
              ),
              {
                toolkit: obligation.toolkit,
                key: obligation.key,
                n: Math.max(
                  settledRoundOf(was, obligation),
                  ...was.obligations
                    .filter((one) => sameObligation(one, obligation))
                    .map((one) => one.round.n),
                ),
              },
            ],
          },
          [],
          null,
        );
    },
    promised: (tendy, promise) => {
      const was = partOf(tendy);
      const part = was === "none" ? obligationsOnly() : was;
      settle(
        tendy,
        part,
        {
          ...part,
          promised: [
            ...part.promised.filter((one) => !sameObligation(one, promise)),
            promise,
          ],
        },
        [],
        null,
      );
      arm(tendy, promise);
    },
    unpromised: (tendy, of, how) => {
      disarm(tendy, of);
      const was = partOf(tendy);
      if (
        was === "none" ||
        !was.promised.some((one) => sameObligation(one, of))
      )
        return;
      settle(
        tendy,
        was,
        {
          ...was,
          promised: was.promised.filter((one) => !sameObligation(one, of)),
        },
        [],
        null,
      );
      if (how === "dropped" && !open.has(tendy)) judge(tendy, LIFTED);
    },
    childEnded: (starter) => judge(starter, RECONCILED),
    nothingFollows: (tendy) => {
      if (!open.has(tendy)) judge(tendy, LIFTED);
    },
    woke: awoke,
    forget: (tendy) => {
      peers.track(tendy, []);
      for (const key of [...armed.keys()])
        if (key.startsWith(`${tendy}/`)) {
          clock.clearTimeout(armed.get(key));
          armed.delete(key);
        }
      latest.delete(tendy);
      open.delete(tendy);
    },
    resume,
    follow: async (signal) => {
      signal.addEventListener(
        "abort",
        () => {
          armed.forEach((timer) => clock.clearTimeout(timer));
          armed.clear();
        },
        { once: true },
      );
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
