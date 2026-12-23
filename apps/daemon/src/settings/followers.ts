import {
  decodeWith,
  flag,
  list,
  nullable,
  struct,
  TendyId,
  type Answer,
  type Json,
} from "../../../../packages/protocol/src/index";
import type { TurnEvents } from "../../../../packages/programs/src/index";
import type { Report } from "../scope/task";
import { serially } from "../scope/serial";
import { parsePartKey, type PartKey, type Writer } from "../state/index";

// Who hears of a set beside the Tendy that proposed it: `asked` mailed that Tendy and no set was proposed since, `set` is told what becomes of the one that waits.
type Followed = {
  readonly asked: readonly TendyId[];
  readonly set: {
    readonly told: readonly TendyId[];
    readonly late: boolean;
  } | null;
};

const followed = struct<Followed>({
  asked: list(TendyId),
  set: nullable(struct({ told: list(TendyId), late: flag })),
});

const NOBODY: Followed = { asked: [], set: null };

const keyOf = (proposer: TendyId): PartKey =>
  parsePartKey(`settings-followed/${proposer}`) as PartKey;

export const proposedWords = (
  name: string,
  set: string,
  card: string,
  replaces: boolean,
): string =>
  `${name} proposed settings, and nothing of them is written until the person saves them. ${set}\n${replaces ? `It replaces what ${name} proposed before, of which nothing was written.\n` : ""}The card stands under Needs you at ${card}, where the person answers it. You are told when they answer it, and when it has waited a day.`;

export const savedWords = (
  name: string,
  set: string,
  {
    altered,
    unkept,
  }: { readonly altered: boolean; readonly unkept: readonly string[] },
): string =>
  [
    `The person saved what ${name} proposed. ${set}`,
    ...(altered ? ["They changed part of it before they saved it."] : []),
    ...(unkept.length === 0
      ? []
      : [`Not kept, and waiting on the card again: ${unkept.join(", ")}`]),
  ].join("\n");

export const droppedWords = (name: string, set: string): string =>
  `What ${name} proposed was dropped, and nothing of it was written. ${set}`;

export const withdrawnWords = (name: string, set: string): string =>
  `${name} took back what it proposed, and nothing of it was written. ${set}`;

export const lateWords = (name: string, set: string, card: string): string =>
  `What ${name} proposed has waited a day for the person's answer, and still waits under Needs you at ${card}. ${set}`;

export const unproposedWords = (
  name: string,
  asked: string,
  refusal: string | null,
): string =>
  `${name} ended its turn and proposed no settings for ${asked}, so no card waits for the person.${refusal === null ? "" : ` Its last settings.change was refused: ${refusal}`}`;

export type FollowersOptions = {
  readonly writer: Pick<Writer, "doc" | "commit">;
  readonly turns: Pick<TurnEvents, "subscribe">;
  readonly tell: (tendy: TendyId, words: string) => Promise<Answer>;
  readonly named: (tendy: TendyId) => string;
  readonly keeps: (tendy: TendyId) => boolean;
  readonly home: () => TendyId | null;
  // Whether it asked the person something and waits for the answer.
  readonly waits: (tendy: TendyId) => boolean;
  readonly report: Report;
};

export type Followers = {
  mailed(
    from: TendyId,
    to: TendyId,
    deliver: () => Promise<Answer>,
  ): Promise<Answer>;
  answered(proposer: TendyId, to: TendyId): void;
  refused(proposer: TendyId, why: string): void;
  proposed(
    proposer: TendyId,
    garden: TendyId,
    set: string,
    replaces: boolean,
  ): Promise<void>;
  settled(
    proposer: TendyId,
    words: string,
    waits: "again" | "no more",
  ): Promise<void>;
  late(proposer: TendyId, set: () => string | null): Promise<void>;
  follow(signal: AbortSignal): Promise<void>;
};

export const settingsFollowers = (options: FollowersOptions): Followers => {
  const { writer, named, report } = options;
  const inTurn = serially<TendyId>().on;
  const answers = new Map<TendyId, Set<TendyId>>();
  const refusals = new Map<TendyId, string>();

  const of = (proposer: TendyId): Followed => {
    const read = decodeWith(followed, writer.doc().part(keyOf(proposer)));
    return read.kind === "decoded" ? read.value : NOBODY;
  };

  const keep = async (proposer: TendyId, next: Followed): Promise<void> => {
    const empty = next.asked.length === 0 && next.set === null;
    await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [keyOf(proposer), empty ? null : (next as unknown as Json)],
        ]),
    );
  };

  const cardOf = (proposer: TendyId): string =>
    options.keeps(proposer) || proposer === options.home()
      ? "Home"
      : named(proposer);

  const tellEach = (to: readonly TendyId[], words: string): void =>
    to.forEach((tendy) => {
      const what = `telling ${tendy} what became of a proposal`;
      void options.tell(tendy, words).then(
        (told) => {
          if (told.kind === "refused" && told.refusal.kind.kind !== "gone")
            report(what, new Error(told.refusal.why));
        },
        (error: unknown) => report(what, error),
      );
    });

  // The person's answer stands whether or not anyone could be told of it.
  const kept = (proposer: TendyId, work: () => Promise<void>): Promise<void> =>
    inTurn(proposer, work).catch((error: unknown) =>
      report(`keeping who follows what ${proposer} proposes`, error),
    );

  const mailed: Followers["mailed"] = async (from, to, deliver) => {
    if (from === to || !options.keeps(to)) return deliver();
    await kept(to, async () => {
      answers.get(to)?.delete(from);
      const now = of(to);
      if (!now.asked.includes(from))
        await keep(to, { ...now, asked: [...now.asked, from] });
    });
    const delivered = await deliver();
    if (delivered.kind === "refused")
      await kept(to, async () => {
        const now = of(to);
        await keep(to, {
          ...now,
          asked: now.asked.filter((one) => one !== from),
        });
      });
    return delivered;
  };

  const proposed: Followers["proposed"] = (proposer, garden, set, replaces) =>
    kept(proposer, async () => {
      refusals.delete(proposer);
      const now = of(proposer);
      const told = [
        ...new Set([...(now.set?.told ?? []), ...now.asked, garden]),
      ].filter((one) => one !== proposer);
      if (told.length === 0) return;
      await keep(proposer, { asked: [], set: { told, late: false } });
      tellEach(
        told,
        proposedWords(named(proposer), set, cardOf(proposer), replaces),
      );
    });

  const settled: Followers["settled"] = (proposer, words, waits) =>
    kept(proposer, async () => {
      const now = of(proposer);
      if (now.set === null) return;
      await keep(proposer, {
        ...now,
        set: waits === "again" ? { ...now.set, late: false } : null,
      });
      tellEach(now.set.told, words);
    });

  const late: Followers["late"] = (proposer, setOf) =>
    kept(proposer, async () => {
      const now = of(proposer);
      if (now.set === null || now.set.late) return;
      const set = setOf();
      if (set === null) return;
      await keep(proposer, { ...now, set: { ...now.set, late: true } });
      tellEach(now.set.told, lateWords(named(proposer), set, cardOf(proposer)));
    });

  const idled = (proposer: TendyId): Promise<void> =>
    kept(proposer, async () => {
      if (options.waits(proposer)) return;
      const now = of(proposer);
      const refusal = refusals.get(proposer) ?? null;
      const heard = answers.get(proposer) ?? new Set<TendyId>();
      refusals.delete(proposer);
      answers.delete(proposer);
      if (now.asked.length === 0) return;
      await keep(proposer, { ...now, asked: [] });
      const unheard = now.asked.filter((one) => !heard.has(one));
      const home = options.home();
      const asked = now.asked.map(named).join(", ");
      // A Tendy that only had its question answered is no failed proposal.
      if (unheard.length === 0 && refusal === null) return;
      tellEach(
        [...new Set([...unheard, ...(home === null ? [] : [home])])],
        unproposedWords(named(proposer), asked, refusal),
      );
    });

  return {
    mailed,
    answered: (proposer, to) => {
      if (!options.keeps(proposer)) return;
      const heard = answers.get(proposer) ?? new Set<TendyId>();
      answers.set(proposer, heard.add(to));
    },
    refused: (proposer, why) => {
      if (options.keeps(proposer)) refusals.set(proposer, why);
    },
    proposed,
    settled,
    late,
    follow: async (signal) => {
      for await (const { tendy, event } of options.turns.subscribe(signal))
        if (
          event.kind === "ended" &&
          event.of === "work" &&
          event.after === "nothing" &&
          options.keeps(tendy)
        )
          await idled(tendy);
    },
  };
};
