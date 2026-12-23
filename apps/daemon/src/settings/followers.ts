import {
  decodeWith,
  flag,
  list,
  nullable,
  struct,
  text,
  TendyId,
  type Answer,
  type Json,
} from "../../../../packages/protocol/src/index";
import type {
  Begun,
  TurnEvents,
} from "../../../../packages/programs/src/index";
import type { Report } from "../scope/task";
import { serially } from "../scope/serial";
import { parsePartKey, type PartKey, type Writer } from "../state/index";

type Asked = { readonly tendy: TendyId; readonly said: string };

// `named` when it may read which settings the set changes: it looks after their garden, or its own mail named one of them.
type Told = Asked & { readonly named: boolean };

// Who hears of a set beside the Tendy that proposed it: `asked` mailed that Tendy and no set was proposed since, `set` is told what becomes of the one that waits.
type Followed = {
  readonly asked: readonly Asked[];
  readonly set: {
    readonly told: readonly Told[];
    readonly late: boolean;
  } | null;
};

const followed = struct<Followed>({
  asked: list(struct({ tendy: TendyId, said: text })),
  set: nullable(
    struct({
      told: list(struct({ tendy: TendyId, said: text, named: flag })),
      late: flag,
    }),
  ),
});

type Unread = { readonly from: readonly TendyId[]; readonly started: boolean };

const NOBODY: Followed = { asked: [], set: null };

const keyOf = (proposer: TendyId): PartKey =>
  parsePartKey(`settings-followed/${proposer}`) as PartKey;

// The set in words, and the names a mail that asked for it could hold.
export type SettingsSet = {
  readonly words: string;
  readonly names: readonly string[];
};

const UNNAMED =
  "You named none of the settings it changes, so they are not named here. If you asked for something, ask by mail whether this is it.";

const saidOf = (set: string | null): string => set ?? UNNAMED;

const namesOne = (said: string, names: readonly string[]): boolean =>
  names.some((name) =>
    new RegExp(
      `(?<![\\p{L}\\p{N}_])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`,
      "iu",
    ).test(said),
  );

export const proposedWords = (
  name: string,
  set: string | null,
  card: string,
  replaces: boolean,
): string =>
  `${name} proposed settings, and nothing of them is written until the person saves them. ${saidOf(set)}\n${replaces ? `It replaces what ${name} proposed before, of which nothing was written.\n` : ""}The card stands under Needs you at ${card}, where the person answers it. You are told when they answer it, and when it has waited a day.`;

export const savedWords = (
  name: string,
  set: string | null,
  {
    altered,
    unkept,
  }: { readonly altered: boolean; readonly unkept: readonly string[] },
): string =>
  [
    `The person saved what ${name} proposed. ${saidOf(set)}`,
    ...(altered ? ["They changed part of it before they saved it."] : []),
    ...(unkept.length === 0
      ? []
      : [
          set === null
            ? "Part of it was not kept, and waits on the card again."
            : `Not kept, and waiting on the card again: ${unkept.join(", ")}`,
        ]),
  ].join("\n");

export const droppedWords = (name: string, set: string | null): string =>
  `What ${name} proposed was dropped, and nothing of it was written. ${saidOf(set)}`;

export const withdrawnWords = (name: string, set: string | null): string =>
  `${name} took back what it proposed, and nothing of it was written. ${saidOf(set)}`;

export const lateWords = (
  name: string,
  set: string | null,
  card: string,
): string =>
  `What ${name} proposed has waited a day for the person's answer, and still waits under Needs you at ${card}. ${saidOf(set)}`;

export const unproposedWords = (
  name: string,
  asked: string,
  refusal: "none" | "not said" | { readonly why: string },
): string => {
  const refused =
    refusal === "none"
      ? ""
      : refusal === "not said"
        ? ` Its last settings.change was refused. ${name} can say why, so ask it by mail.`
        : ` Its last settings.change was refused: ${refusal.why}`;
  return `${name} ended its turn and proposed no settings for ${asked}, so no card waits for the person.${refused}`;
};

export const otherProposedWords = (name: string): string =>
  `${name} ended its turn. It proposed settings, but your mail names none of them. If you asked for something, ask by mail whether that was it.`;

export type FollowersOptions = {
  readonly writer: Pick<Writer, "doc" | "commit">;
  readonly turns: Pick<TurnEvents, "subscribe">;
  readonly tell: (tendy: TendyId, words: string) => Promise<Answer>;
  readonly named: (tendy: TendyId) => string;
  readonly keeps: (tendy: TendyId) => boolean;
  readonly home: () => TendyId | null;
  // Whether it asked the person something and waits for the answer.
  readonly waits: (tendy: TendyId) => boolean;
  readonly works: (tendy: TendyId) => boolean;
  readonly report: Report;
};

export type Followers = {
  mailed(
    from: TendyId,
    to: TendyId,
    said: string,
    deliver: () => Promise<Answer>,
  ): Promise<Answer>;
  answered(proposer: TendyId, to: TendyId): void;
  refused(proposer: TendyId, why: string): void;
  proposed(
    proposer: TendyId,
    garden: TendyId,
    set: SettingsSet,
    replaces: boolean,
  ): Promise<void>;
  settled(
    proposer: TendyId,
    set: string,
    words: (set: string | null) => string,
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
  const proposedInTurn = new Set<TendyId>();
  // Mailed while at rest: a turn has yet to read the mail. Turns are heard late, so the start and end of an earlier one can still come first.
  const unread = new Map<TendyId, Unread>();
  const delivering = new Map<TendyId, number>();

  const mailedAtRest = (to: TendyId, from: TendyId): void => {
    const now = unread.get(to);
    unread.set(to, {
      from: [...(now?.from ?? []), from],
      started: now?.started ?? false,
    });
  };

  const started = (tendy: TendyId, begun: Begun): void => {
    const now = unread.get(tendy);
    if (now === undefined) return;
    const reads = begun.kind === "tendy" && now.from.includes(begun.tendy);
    // It is read by the turn it began, or at the latest by the one after a turn it did not begin.
    if (reads || now.started) unread.delete(tendy);
    else unread.set(tendy, { ...now, started: true });
  };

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

  const tell = (tendy: TendyId, words: string): void => {
    const what = `telling ${tendy} what became of a proposal`;
    void options.tell(tendy, words).then(
      (told) => {
        if (told.kind === "refused" && told.refusal.kind.kind !== "gone")
          report(what, new Error(told.refusal.why));
      },
      (error: unknown) => report(what, error),
    );
  };

  const tellEach = (
    to: readonly Told[],
    set: string,
    words: (set: string | null) => string,
  ): void =>
    to.forEach((one) => tell(one.tendy, words(one.named ? set : null)));

  // The person's answer stands whether or not anyone could be told of it.
  const kept = (proposer: TendyId, work: () => Promise<void>): Promise<void> =>
    inTurn(proposer, work).catch((error: unknown) =>
      report(`keeping who follows what ${proposer} proposes`, error),
    );

  const mailed: Followers["mailed"] = async (from, to, said, deliver) => {
    if (from === to || !options.keeps(to)) return deliver();
    let before: Asked | undefined;
    if (!options.works(to)) mailedAtRest(to, from);
    await kept(to, async () => {
      answers.get(to)?.delete(from);
      const now = of(to);
      before = now.asked.find((one) => one.tendy === from);
      const others = now.asked.filter((one) => one !== before);
      const all = before === undefined ? said : `${before.said}\n${said}`;
      await keep(to, {
        ...now,
        asked: [...others, { tendy: from, said: all }],
      });
    });
    delivering.set(to, (delivering.get(to) ?? 0) + 1);
    const delivered = await deliver().finally(() => {
      delivering.set(to, (delivering.get(to) ?? 1) - 1);
    });
    if (delivered.kind === "refused")
      await kept(to, async () => {
        const now = of(to);
        await keep(to, {
          ...now,
          asked: [
            ...now.asked.filter((one) => one.tendy !== from),
            ...(before === undefined ? [] : [before]),
          ],
        });
      });
    return delivered;
  };

  const proposed: Followers["proposed"] = (proposer, garden, set, replaces) =>
    kept(proposer, async () => {
      refusals.delete(proposer);
      proposedInTurn.add(proposer);
      const now = of(proposer);
      const read = ({ tendy, said }: Asked): Told => ({
        tendy,
        said,
        named: namesOne(said, set.names),
      });
      const asked = now.asked.map(read);
      const meant = asked.filter((one) => one.named);
      // Only when no mail named what it changes can it be for any of them.
      const hears = meant.length === 0 ? asked : meant;
      const told = [
        { tendy: garden, said: "", named: true },
        ...hears,
        ...(now.set?.told ?? []).map(read),
      ].filter(
        (one, at, all) =>
          one.tendy !== proposer &&
          all.findIndex((each) => each.tendy === one.tendy) === at,
      );
      if (told.length === 0) return;
      await keep(proposer, {
        asked: now.asked.filter(
          ({ tendy }) => !told.some((one) => one.tendy === tendy),
        ),
        set: { told, late: false },
      });
      tellEach(told, set.words, (shown) =>
        proposedWords(named(proposer), shown, cardOf(proposer), replaces),
      );
    });

  const settled: Followers["settled"] = (proposer, set, words, waits) =>
    kept(proposer, async () => {
      const now = of(proposer);
      if (now.set === null) return;
      await keep(proposer, {
        ...now,
        set: waits === "again" ? { ...now.set, late: false } : null,
      });
      tellEach(now.set.told, set, words);
    });

  const late: Followers["late"] = (proposer, setOf) =>
    kept(proposer, async () => {
      const now = of(proposer);
      if (now.set === null || now.set.late) return;
      const set = setOf();
      if (set === null) return;
      await keep(proposer, { ...now, set: { ...now.set, late: true } });
      tellEach(now.set.told, set, (shown) =>
        lateWords(named(proposer), shown, cardOf(proposer)),
      );
    });

  const idled = (proposer: TendyId): Promise<void> =>
    kept(proposer, async () => {
      if (
        options.waits(proposer) ||
        unread.has(proposer) ||
        (delivering.get(proposer) ?? 0) > 0
      )
        return;
      const now = of(proposer);
      const refusal = refusals.get(proposer) ?? null;
      const heard = answers.get(proposer) ?? new Set<TendyId>();
      refusals.delete(proposer);
      answers.delete(proposer);
      const others = proposedInTurn.delete(proposer);
      if (now.asked.length === 0) return;
      await keep(proposer, { ...now, asked: [] });
      const unheard = now.asked
        .map((one) => one.tendy)
        .filter((one) => !heard.has(one));
      const home = options.home();
      const asked = now.asked.map((one) => named(one.tendy)).join(", ");
      // A Tendy that only had its question answered is no failed proposal.
      if (unheard.length === 0 && refusal === null) return;
      if (others && refusal === null) {
        unheard.forEach((one) =>
          tell(one, otherProposedWords(named(proposer))),
        );
        return;
      }
      // Why it was refused can hold a setting's value, which only Home may read.
      unheard
        .filter((one) => one !== home)
        .forEach((one) =>
          tell(
            one,
            unproposedWords(
              named(proposer),
              named(one),
              refusal === null ? "none" : "not said",
            ),
          ),
        );
      if (home !== null)
        tell(
          home,
          unproposedWords(
            named(proposer),
            asked,
            refusal === null ? "none" : { why: refusal },
          ),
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
      for await (const { tendy, event } of options.turns.subscribe(signal)) {
        if (event.kind === "started") started(tendy, event.begun);
        if (
          event.kind === "ended" &&
          event.of === "work" &&
          event.after === "nothing" &&
          options.keeps(tendy)
        )
          await idled(tendy);
      }
    },
  };
};
