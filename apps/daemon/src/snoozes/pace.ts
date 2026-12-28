import {
  A_FREE_TURN,
  type TendyId,
  type ToolkitId,
} from "../../../../packages/protocol/src/index";
import type { Report } from "../scope/task";
import { eachChange, type PaceClock, type Pulse } from "../serve/pulse";
import type { AtOnce } from "../settings/tend";
import type { Conversation } from "../turns/index";

export type Sleeper = {
  readonly id: TendyId;
  readonly helping: ToolkitId | null;
};

export type PaceParts = {
  readonly sleepers: () => readonly Sleeper[];
  readonly cut: () => ReadonlySet<TendyId>;
  readonly atOnce: () => AtOnce;
  readonly talk: (
    tendy: TendyId,
  ) => Pick<Conversation, "pace" | "carry"> | null;
  readonly live: (tendy: TendyId) => boolean;
  readonly heldByProgram: (tendy: TendyId) => boolean;
  readonly wordsWaiting: (tendy: TendyId) => Promise<boolean>;
  readonly wake: (tendy: TendyId) => Promise<"awake" | "asleep">;
  readonly report: Report;
};

export type Pacer = {
  paced(tendy: TendyId): boolean;
  follow(
    changes: Pick<Pulse, "sequence" | "after">,
    clock: PaceClock,
    signal: AbortSignal,
  ): Promise<void>;
};

export const pacedWords = (atOnce: AtOnce): string =>
  atOnce === "free"
    ? `${A_FREE_TURN} in this machine's Backyard`
    : `${A_FREE_TURN} in this machine's Backyard, where ${atOnce} ${atOnce === 1 ? "runs" : "run"} at once`;

export const pacing = (parts: PaceParts): Pacer => {
  const {
    sleepers,
    cut,
    atOnce,
    talk,
    live,
    heldByProgram,
    wordsWaiting,
    wake,
    report,
  } = parts;
  const unopened = new Set<TendyId>();
  const held = new Set<TendyId>();

  const sleeping = (): ReadonlySet<TendyId> =>
    new Set(
      sleepers().flatMap((one) => (one.helping === null ? [one.id] : [])),
    );

  const counts = (tendy: TendyId): boolean =>
    talk(tendy)?.pace().kind === "runs" && live(tendy) && !heldByProgram(tendy);

  const orderOf = (tendy: TendyId): number | null => {
    const pace = talk(tendy)?.pace();
    return pace?.kind === "waits" ? pace.order : null;
  };

  const freeAmong = (asleep: ReadonlySet<TendyId>): number => {
    const limit = atOnce();
    return limit === "free"
      ? Number.POSITIVE_INFINITY
      : limit - [...asleep].filter(counts).length;
  };

  const paced = (tendy: TendyId): boolean => {
    const asleep = sleeping();
    if (!asleep.has(tendy)) return false;
    const free = freeAmong(asleep);
    const rank = (one: TendyId): number =>
      orderOf(one) ?? Number.POSITIVE_INFINITY;
    const mine = rank(tendy);
    const waits =
      free <= 0 ||
      [...asleep].filter((other) => other !== tendy && rank(other) < mine)
        .length >= free;
    if (waits) held.add(tendy);
    return waits;
  };

  const carried = (tendy: TendyId): Promise<void> =>
    (talk(tendy)?.carry() ?? Promise.resolve()).catch((error: unknown) =>
      report(`starting ${tendy}'s turn once a turn was free`, error),
    );

  const woken = async (tendy: TendyId): Promise<boolean> => {
    try {
      return (await wake(tendy)) === "awake";
    } catch (error) {
      report(`waking ${tendy}, whose turn waited for a free one`, error);
      return false;
    }
  };

  const released = async (): Promise<void> => {
    const asleep = sleeping();
    const waiting = [...held]
      .flatMap((tendy) => {
        const order = orderOf(tendy);
        if (order === null) held.delete(tendy);
        return order === null ? [] : [{ tendy, order }];
      })
      .sort((one, other) => one.order - other.order);
    let free = freeAmong(asleep);
    const turned = waiting
      .filter((one) => asleep.has(one.tendy))
      .slice(0, Math.max(0, free));
    free -= turned.length;
    const awake = waiting.filter((one) => !asleep.has(one.tendy));
    await Promise.all([...awake, ...turned].map((one) => carried(one.tendy)));
    for (const tendy of [...unopened]) {
      if (talk(tendy) !== null) {
        unopened.delete(tendy);
        await carried(tendy);
      } else if (!asleep.has(tendy)) {
        unopened.delete(tendy);
        if (await woken(tendy)) await carried(tendy);
      } else if (free > 0) {
        free -= 1;
        if (await woken(tendy)) {
          unopened.delete(tendy);
          await carried(tendy);
        } else free += 1;
      }
    }
  };

  const unopenedAtStart = async (): Promise<void> => {
    const cutNow = cut();
    for (const tendy of sleeping()) {
      if (!cutNow.has(tendy) && (await wordsWaiting(tendy)))
        unopened.add(tendy);
    }
  };

  const guarded = async (
    what: string,
    work: () => Promise<void>,
  ): Promise<void> => {
    try {
      await work();
    } catch (error) {
      report(what, error);
    }
  };

  return {
    paced,
    follow: async (changes, clock, signal) => {
      await guarded(
        "finding the snoozed turns held when Tend stopped",
        unopenedAtStart,
      );
      await eachChange(
        changes,
        clock,
        () => guarded("starting snoozed turns as turns came free", released),
        signal,
      );
    },
  };
};
