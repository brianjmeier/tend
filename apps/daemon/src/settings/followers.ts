import {
  decodeWith,
  filledSince,
  flag,
  list,
  nullable,
  struct,
  text,
  TendyId,
  type Answer,
  type Json,
  type LetterFrom,
} from "../../../../packages/protocol/src/index";
import type { TurnEvents } from "../../../../packages/programs/src/index";
import type { Report } from "../scope/task";
import { serially } from "../scope/serial";
import { parsePartKey, type PartKey, type Writer } from "../state/index";

type Asked = {
  readonly tendy: TendyId;
  // What it asked in mail an ended turn held, while it is yet to be told what came of it.
  readonly said: string | null;
  // What it asked in mail no ended turn has held, oldest first.
  readonly unread: readonly string[];
  readonly answered: boolean;
  readonly refused: string | null;
  readonly proposed: boolean;
};

// `named` when it may read which settings the set changes: it looks after their garden, or its own mail named one of them.
type Told = {
  readonly tendy: TendyId;
  readonly said: string;
  readonly named: boolean;
};

const UNMARKED: Pick<Asked, "answered" | "refused" | "proposed"> = {
  answered: false,
  refused: null,
  proposed: false,
};

// Who hears of a set beside the Tendy that proposed it: `asked` mailed that Tendy and is yet to be told what came of it, `set` is told what becomes of the one that waits.
type Followed = {
  readonly asked: readonly Asked[];
  readonly set: {
    readonly told: readonly Told[];
    readonly late: boolean;
  } | null;
};

const followed = struct<Followed>({
  asked: list(
    filledSince(
      { unread: [], ...UNMARKED },
      struct<Asked>({
        tendy: TendyId,
        said: nullable(text),
        unread: list(text),
        answered: flag,
        refused: nullable(text),
        proposed: flag,
      }),
    ),
  ),
  set: nullable(
    struct({
      told: list(struct({ tendy: TendyId, said: text, named: flag })),
      late: flag,
    }),
  ),
});

const NOBODY: Followed = { asked: [], set: null };

const saidBy = ({ said, unread }: Asked): string =>
  [...(said === null ? [] : [said]), ...unread].join("\n");

const keyOf = (proposer: TendyId): PartKey =>
  parsePartKey(`settings-followed/${proposer}`) as PartKey;

// The set in words, and what a mail that asked for it could call its settings: their ids and their labels.
export type SettingsSet = {
  readonly words: string;
  readonly names: readonly string[];
};

const UNNAMED =
  "What it changes is not said here, because your mail names none of its settings by its id or its full label. If you asked for something, ask by mail whether this is it.";

const saidOf = (set: string | null): string => set ?? UNNAMED;

const JOINED = "[\\p{L}\\p{N}_]";

const namedAs = (name: string): RegExp => {
  const spelled = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // One word alone is a word of any sentence, so an id of one word counts only in quotes.
  return /[.\s]/.test(name)
    ? new RegExp(
        `(?<!${JOINED}|${JOINED}[.-])${spelled}(?!${JOINED}|[.-]${JOINED})`,
        "iu",
      )
    : new RegExp(`(["'\`])${spelled}\\1`, "u");
};

const namesOne = (said: string, names: readonly string[]): boolean =>
  names.some((name) => namedAs(name).test(said));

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
    said: string,
    deliver: () => Promise<Answer>,
  ): Promise<Answer>;
  answered(proposer: TendyId, to: TendyId): Promise<void>;
  refused(proposer: TendyId, why: string): Promise<void>;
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

  const keepAsked = (
    proposer: TendyId,
    change: (asked: readonly Asked[]) => readonly Asked[],
  ): Promise<void> =>
    kept(proposer, async () => {
      const now = of(proposer);
      if (now.asked.length > 0)
        await keep(proposer, { ...now, asked: change(now.asked) });
    });

  const mailed: Followers["mailed"] = async (from, to, said, deliver) => {
    if (from === to || !options.keeps(to)) return deliver();
    let answered = false;
    await kept(to, async () => {
      const now = of(to);
      const before = now.asked.find((one) => one.tendy === from);
      answered = before?.answered ?? false;
      await keep(to, {
        ...now,
        asked: [
          ...now.asked.filter((one) => one !== before),
          {
            ...(before ?? { tendy: from, said: null, ...UNMARKED }),
            unread: [...(before?.unread ?? []), said],
            answered: false,
          },
        ],
      });
    });
    const delivered = await deliver();
    if (delivered.kind === "refused")
      await keepAsked(to, (asked) =>
        asked.flatMap((one) => {
          if (one.tendy !== from) return [one];
          const at = one.unread.lastIndexOf(said);
          const unread = one.unread.filter((_, n) => n !== at);
          return one.said === null && unread.length === 0
            ? []
            : [{ ...one, unread, answered: one.answered || answered }];
        }),
      );
    return delivered;
  };

  const proposed: Followers["proposed"] = (proposer, garden, set, replaces) =>
    kept(proposer, async () => {
      const now = of(proposer);
      const read = (tendy: TendyId, said: string): Told => ({
        tendy,
        said,
        named: namesOne(said, set.names),
      });
      const asked = now.asked.map((one) => read(one.tendy, saidBy(one)));
      const told = [
        { tendy: garden, said: "", named: true },
        ...asked,
        ...(now.set?.told ?? []).map((one) => read(one.tendy, one.said)),
      ].filter(
        (one, at, all) =>
          one.tendy !== proposer &&
          all.findIndex((each) => each.tendy === one.tendy) === at,
      );
      if (told.length === 0) return;
      await keep(proposer, {
        // One whose mail names none of it may have asked for something else, which a later turn can still answer.
        asked: now.asked
          .filter(
            ({ tendy }) => !told.find((one) => one.tendy === tendy)?.named,
          )
          .map((one) => ({ ...one, refused: null, proposed: true })),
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

  const heldBy = (
    asked: readonly Asked[],
    mail: readonly LetterFrom[],
  ): readonly Asked[] =>
    asked.map((one) => {
      const count = mail.filter(
        (from) => from.kind === "tendy" && from.tendy === one.tendy,
      ).length;
      if (count > 0)
        return {
          ...one,
          said: saidBy({ ...one, unread: one.unread.slice(0, count) }),
          unread: one.unread.slice(count),
        };
      // What was refused, proposed or answered in a turn without its mail is not about it.
      return one.said === null ? { ...one, ...UNMARKED } : one;
    });

  const tellUnproposed = (proposer: TendyId, ended: readonly Asked[]): void => {
    const name = named(proposer);
    const home = options.home();
    // One that heard of a set when it was proposed knows that a card waits.
    const none = ended.filter((one) => !one.proposed);
    // Why it was refused can hold a setting's value, which only Home may read.
    none
      .filter((one) => !one.answered && one.tendy !== home)
      .forEach((one) =>
        tell(
          one.tendy,
          unproposedWords(
            name,
            named(one.tendy),
            one.refused === null ? "none" : "not said",
          ),
        ),
      );
    const why = none.find((one) => one.refused !== null)?.refused ?? null;
    // A Tendy that only had its question answered is no failed proposal.
    if (
      home === null ||
      none.length === 0 ||
      (why === null && none.every((one) => one.answered))
    )
      return;
    tell(
      home,
      unproposedWords(
        name,
        none.map((one) => named(one.tendy)).join(", "),
        why === null ? "none" : { why },
      ),
    );
  };

  const turnEnded = (
    proposer: TendyId,
    mail: readonly LetterFrom[],
    settles: boolean,
  ): Promise<void> =>
    kept(proposer, async () => {
      const now = of(proposer);
      if (now.asked.length === 0) return;
      const asked = heldBy(now.asked, mail);
      if (!settles || options.waits(proposer))
        return keep(proposer, { ...now, asked });
      await keep(proposer, {
        ...now,
        asked: asked
          .filter((one) => one.unread.length > 0)
          .map((one) => ({ ...one, said: null, ...UNMARKED })),
      });
      tellUnproposed(
        proposer,
        asked.filter((one) => one.said !== null),
      );
    });

  return {
    mailed,
    answered: (proposer, to) =>
      keepAsked(proposer, (asked) =>
        asked.map((one) =>
          one.tendy === to ? { ...one, answered: true } : one,
        ),
      ),
    refused: (proposer, why) =>
      keepAsked(proposer, (asked) =>
        asked.map((one) => ({ ...one, refused: why })),
      ),
    proposed,
    settled,
    late,
    follow: async (signal) => {
      for await (const { tendy, event } of options.turns.subscribe(signal)) {
        if (event.kind === "ended" && event.of === "work" && !event.goesOn)
          await turnEnded(tendy, event.mail, event.after !== "background");
      }
    },
  };
};
