import {
  decodeWith,
  isProjectQuestion,
  list,
  unseenEscaped,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { fieldsOf, listOf } from "../../../../packages/programs/src/fields";
import type { Adapters } from "../../../../packages/programs/src/adapters";
import type { AdapterKind } from "../../../../packages/programs/src/index";
import {
  WITHOUT,
  type KnownProject,
  type ProjectTaken,
  type ProjectUse,
} from "../../../../packages/programs/src/project-settings";
import { refusal } from "../../../../packages/tend/src/answers";
import type { Roster } from "../../../../packages/tend/src/ports";
import type { World } from "../../../../packages/world/src/index";
import { takenOf, type Asks, type InName, type Stated } from "../asks/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import type { Settings } from "../settings/index";
import { LEFT_OUT, USED } from "../settings/projects";
import type { Writer } from "../state/index";
import {
  askedAs,
  askedCodec,
  cardOf,
  keyOf,
  LEAVE,
  notUsedLines,
  renamedLines,
  unreadLine,
  USE,
  type Asked,
  type Own,
} from "./card";
import { keptAnswers } from "./answers";
import { approves, firstLook } from "./first-look";

const ASKED = partKey(["projects", "asked"]);
/** What Tend does not use of a project, as the person last read it there. */
const TOLD = partKey(["projects", "told"]);

export type ProjectWaits = {
  /** The project without what needs the person's word, for one that cannot wait for it. */
  readonly goesOn: () => ProjectTaken;
  readonly project: string;
};

type Options = {
  readonly world: World;
  readonly machine: string;
  readonly adapters: Adapters;
  readonly writer: Writer;
  readonly settings: () => Pick<Settings, "here" | "add" | "writeAll">;
  readonly hasEnded: (tendy: TendyId) => boolean;
  /** Whether it helps another, such as one that judges its calls. That one waits for it, so it never waits for the person. */
  readonly helps: (tendy: TendyId) => boolean;
  /** Goes on with what waited for the answer. */
  readonly goesOn: (tendy: TendyId) => Promise<void>;
  /** Leaves a line in a Tendy's conversation. */
  readonly note: (tendy: TendyId, words: string) => Promise<void>;
  /** Told when another card, or none, should stand. */
  readonly touched: () => void;
  readonly report: Report;
};

export const projectAnswers = (options: Options) => {
  const { world, machine, adapters, writer, touched, report } = options;
  const read = decodeWith(list(askedCodec), writer.doc().part(ASKED) ?? []);
  let asked: readonly Asked[] = read.kind === "decoded" ? read.value : [];
  const answers = keptAnswers(options.settings);
  const look = firstLook({ world, adapters, writer, answers });
  const told = new Map<string, readonly string[]>(
    Object.entries(fieldsOf(writer.doc().part(TOLD))).map(
      ([project, lines]) =>
        [
          project,
          listOf(lines).filter((one) => typeof one === "string"),
        ] as const,
    ),
  );
  let entries: Roster["entries"] = [];

  const keep = async (next: readonly Asked[]): Promise<void> => {
    asked = next.filter((one) => one.tendies.length > 0);
    touched();
    await writer.commit(
      () =>
        new Map([
          [ASKED, asked.length === 0 ? null : (asked as unknown as Json)],
        ]),
    );
  };

  const without = (
    tendy: TendyId,
    where: (one: Asked) => boolean,
  ): readonly Asked[] =>
    asked.map((one) =>
      where(one)
        ? { ...one, tendies: one.tendies.filter((id) => id !== tendy) }
        : one,
    );

  const isUnread = (one: Asked): boolean => one.shown.kind === "unread";

  /** The lines that are new to the person. They read each once for a project, on its card or in a conversation there. */
  const newOf = async (
    project: string,
    lines: readonly string[],
  ): Promise<readonly string[]> => {
    const was = told.get(project) ?? [];
    const fresh = lines.filter((one) => !was.includes(one));
    if (fresh.length === 0 && was.length === lines.length) return [];
    told.set(project, lines);
    await writer.commit(
      () => new Map([[TOLD, Object.fromEntries(told) as Json]]),
    );
    return fresh;
  };

  /** What an agent starts with, or null where something of the project is not agreed to. */
  const agreed = (
    own: Own,
    here: readonly KnownProject[],
  ): ProjectUse | null => {
    const kept = answers.keptFor(own.at.project);
    if (kept?.answer === LEFT_OUT) return WITHOUT;
    // A tool server the person never approved asks for nothing in a project they trust: it stays off.
    const staysOff = (server: string | null): boolean =>
      server !== null &&
      here.some((one) => one.isTrusted) &&
      !here.some((one) => approves(one, server));
    const fresh = own.items.filter(
      (one) => kept?.prints.includes(one.print) !== true,
    );
    return fresh.every((one) => staysOff(one.server))
      ? {
          kind: "agreed",
          off: fresh.flatMap((one) => one.server ?? []),
        }
      : null;
  };

  /** The project an agent here starts with, or null while the person has yet to say. */
  const forLaunch = async (
    tendy: TendyId,
    kind: AdapterKind,
    place: { readonly cwd: string; readonly account: string | null },
  ): Promise<ProjectTaken | ProjectWaits> => {
    const read = await adapters[kind].readsProject(world, place);
    const own = read.brings;
    const takes = (use: ProjectUse): ProjectTaken => ({
      read,
      use,
      missed: (why) =>
        void options
          .note(
            tendy,
            `This agent started without all its project brings. ${why}.`,
          )
          .catch((error: unknown) =>
            report(`saying what ${tendy} started without`, error),
          ),
    });
    const waitsNoMore = async (): Promise<void> => {
      if (waitsFor(tendy) !== null)
        await keep(without(tendy, (one) => !one.isAnswered));
    };
    const goesOn = async (use: ProjectUse): Promise<ProjectTaken> => {
      await waitsNoMore();
      if (own.at === null || options.helps(tendy)) return takes(use);
      const fresh = await newOf(own.at.project, [
        ...notUsedLines([
          ...read.notUsed,
          ...(use.kind === "agreed" ? use.off : []).map((server) => ({
            says: "The tool server",
            code: unseenEscaped(server),
          })),
        ]),
        ...renamedLines(
          read.renamed.filter((one) => !one.asks || use.kind === "agreed"),
        ),
      ]);
      if (fresh.length > 0) await options.note(tendy, fresh.join(" "));
      return takes(use);
    };
    /** Those who wait only because the project could not be read try again. */
    const readAgain = (taken: ProjectTaken): ProjectTaken => {
      again((one) => one.project === own.at?.project && isUnread(one));
      return taken;
    };
    if (own.kind === "none") {
      // That it holds nothing now is what trust covers later. This start needs no word, so it does not wait for that.
      if (own.at !== null)
        void look
          .at(kind, own.at)
          .catch((error: unknown) =>
            report("looking at the projects the person trusts", error),
          );
      return readAgain(await goesOn(WITHOUT));
    }
    /** Never silently, where Tend cannot tell what the project forbids. */
    const goesOnNow = (): ProjectTaken => {
      if (own.shown.kind === "unread")
        void options
          .note(tendy, unreadLine(own.shown.why))
          .catch((error: unknown) =>
            report(`saying what ${tendy} goes on without`, error),
          );
      return takes(WITHOUT);
    };
    const use = agreed(own, await look.at(kind, own.at));
    if (use !== null && own.shown.kind === "unread") {
      await waitsNoMore();
      return goesOnNow();
    }
    if (use !== null) return readAgain(await goesOn(use));
    const asking = askedAs(own, read.notUsed);
    const isSame = (one: Asked): boolean => keyOf(one) === keyOf(asking);
    // Left out for this version alone, which nothing keeps but the one who waited.
    if (
      asked.some(
        (one) => one.isAnswered && isSame(one) && one.tendies.includes(tendy),
      )
    )
      return takes(WITHOUT);
    if (options.helps(tendy)) return goesOnNow();
    const waits: ProjectWaits = {
      goesOn: goesOnNow,
      project: own.called,
    };
    if (open().some((one) => isSame(one) && one.tendies.includes(tendy)))
      return waits;
    const others = without(tendy, () => true);
    const same = others.find((one) => !one.isAnswered && isSame(one));
    await keep([
      ...others.filter((one) => one !== same),
      {
        ...asking,
        tendies: [...(same?.tendies ?? []), tendy],
        isAnswered: false,
      },
    ]);
    return waits;
  };

  const open = (): readonly Asked[] => asked.filter((one) => !one.isAnswered);

  const waitsFor = (tendy: TendyId): string | null =>
    open().find((one) => one.tendies.includes(tendy))?.called ?? null;

  /** Those the person has answered for and whose start has not been taken over yet, as after a restart in between. */
  const answered = (): readonly TendyId[] =>
    asked.flatMap((one) => (one.isAnswered ? one.tendies : []));

  const wentOn = (tendy: TendyId): Promise<void> =>
    keep(without(tendy, (one) => one.isAnswered));

  const again = (which: (one: Asked) => boolean): void => {
    for (const tendy of asked.filter(which).flatMap((one) => one.tendies))
      void options
        .goesOn(tendy)
        .catch((error: unknown) =>
          report(`going on with ${tendy} after an answer`, error),
        );
  };

  const done = async (over: (one: Asked) => boolean): Promise<void> => {
    const keys = new Set(open().filter(over).map(keyOf));
    await keep(
      asked.map((one) =>
        keys.has(keyOf(one)) ? { ...one, isAnswered: true } : one,
      ),
    );
    again((one) => one.isAnswered && keys.has(keyOf(one)));
  };

  const isAsleep = (id: TendyId | null): boolean => {
    const entry = entries.find((one) => one.id === id);
    return (
      entry !== undefined &&
      (entry.snooze.kind === "snoozed" || isAsleep(entry.parent))
    );
  };

  /** Whose card it is: Home's where Home is here, and else that of one who waits and is awake, since a snoozed garden's cards are not seen. */
  const holderOf = ({ tendies }: Asked): TendyId | null => {
    const root = entries.find((entry) => entry.parent === null);
    const waiting = tendies.filter((id) =>
      entries.some((entry) => entry.id === id),
    );
    return (
      root?.id ?? waiting.find((id) => !isAsleep(id)) ?? waiting[0] ?? null
    );
  };

  const holders = (): string => JSON.stringify(open().map(holderOf));

  const observed = (roster: Roster): void => {
    const isGone = (tendy: TendyId): boolean =>
      options.hasEnded(tendy) ||
      roster.entries.some((one) => one.id === tendy && one.machine !== machine);
    const gone = asked.flatMap((one) => one.tendies.filter(isGone));
    const were = holders();
    entries = roster.entries.filter((entry) => entry.machine === machine);
    if (holders() !== were) touched();
    if (gone.length > 0)
      void keep(
        asked.map((one) => ({
          ...one,
          tendies: one.tendies.filter((tendy) => !gone.includes(tendy)),
        })),
      ).catch((error: unknown) =>
        report("forgetting who waited for an answer about a project", error),
      );
  };

  const stated = (one: Asked): Stated => cardOf(one, world.clock.now());

  const reconcile = async (asks: Asks): Promise<void> => {
    const held = new Map(open().map((one) => [keyOf(one), holderOf(one)]));
    for (const ask of asks.open().filter(isProjectQuestion))
      if (ask.key !== null && held.get(ask.key) !== ask.from)
        await asks.stateAs(ask.from, ask.key, () => null, "reminder", "keep");
    for (const [key, holder] of held)
      if (holder !== null)
        await asks.stateAs(
          holder,
          key,
          () => {
            const now = open().find((one) => keyOf(one) === key);
            return now === undefined ? null : stated(now);
          },
          "reminder",
          "keep",
        );
  };

  const reminders = (other: InName): InName => ({
    answering: async (ask, chose) => {
      if (!isProjectQuestion(ask)) return other.answering(ask, chose);
      const one = open().find((waiting) => keyOf(waiting) === ask.key);
      if (one === undefined)
        return takenOf(refusal("gone", "These settings changed."));
      const label = chose[0]?.labels[0];
      const { project, prints } = one;
      const read = async (): Promise<void> => {
        const known = told.get(project) ?? [];
        await newOf(project, [
          ...new Set([...known, ...notUsedLines(one.notUsed)]),
        ]);
      };
      if (label === LEAVE && isUnread(one)) {
        await done((same) => keyOf(same) === ask.key);
        return takenOf(null);
      }
      if (label === LEAVE) {
        const refused = await answers.answer(project, LEFT_OUT, []);
        if (refused !== null) return takenOf(refused);
        await read();
        await done((all) => all.project === project);
        return takenOf(null);
      }
      if (label !== USE || one.shown.kind !== "rows")
        return takenOf(refusal("invalid", `Choose ${USE} or ${LEAVE}.`));
      const refused = await answers.answer(project, USED, prints);
      if (refused !== null) return takenOf(refused);
      await read();
      const now = new Set(answers.keptFor(project)?.prints);
      await done(
        (same) =>
          same.project === project && same.prints.every((it) => now.has(it)),
      );
      return takenOf(null);
    },
    clearing: (ask) => {
      if (!isProjectQuestion(ask)) return other.clearing(ask);
      void done((one) => keyOf(one) === ask.key).catch((error: unknown) =>
        report("going on after a closed question about a project", error),
      );
    },
    ended: (ask) => (isProjectQuestion(ask) ? touched() : other.ended(ask)),
  });

  return {
    forLaunch,
    waitsFor,
    answered,
    wentOn,
    observed,
    reconcile,
    reminders,
  };
};

export type ProjectAnswers = ReturnType<typeof projectAnswers>;
