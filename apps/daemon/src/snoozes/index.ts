import {
  countOfCalls,
  plainShowing,
  tallyOfCall,
  waitOf,
  at,
  decodeWith,
  growsFrom,
  list,
  movedSettingLine,
  nullable,
  PERSON,
  struct,
  text,
  TendyId,
  untilOf,
  whenWords,
  wokeKey,
  wokeQuestion,
  SNOOZE_LONGEST_MS,
  type Answer,
  type Call,
  type At,
  type Showing,
  type Hand,
  type Json,
  type MovedSetting,
  type RoleId,
  type Snoozing,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  getTendy,
  type Roster,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import type { ItsTendyWords } from "../../../../packages/tend/src/tend";
import {
  nowAt,
  stampOf,
  type Clock,
  type Ids,
} from "../../../../packages/world/src/index";
import { AT_THE_COMPUTER } from "../machines/from-here";
import { decidedBy, type Source } from "../proposals/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import type { PartKey, Writer } from "../state/index";
import type { Tendies } from "../tendies/index";
import type {
  Awoke,
  Snoozed,
  WakeTold,
  WakeWhy,
  WokenBy,
} from "../tendies/snoozes";
import { serially } from "../scope/serial";

export type SnoozesOptions = {
  readonly clock: Clock;
  readonly ids: Ids;
  readonly writer: Writer;
  readonly roster: Pick<
    Tendies,
    | "snoozeInto"
    | "wakeOut"
    | "woken"
    | "wokenTold"
    | "snoozes"
    | "backyard"
    | "keptRefusal"
    | "backyardTakes"
  >;
  readonly joined: () => Roster;
  readonly named: (tendy: TendyId) => string;
  readonly hasEnded: (tendy: TendyId) => boolean;
  /** How Safety changes for a garden that woke in another one than it grew in, where that was not told before. */
  readonly safetyMoves: (from: TendyId, to: TendyId) => MovedSetting | null;
  readonly asks: () => readonly Call[];
  readonly show: (tendy: TendyId, look: Showing) => Promise<Answer>;
  readonly grownAbove: (garden: TendyId) => readonly TendyId[];
  readonly zone: () => string;
  readonly role: () => RoleId;
  readonly fyi: (to: TendyId, body: string) => Promise<Answer>;
  readonly mail: (to: TendyId, body: string) => Promise<Answer>;
  readonly own: (
    what: string,
    work: (signal: AbortSignal) => Promise<void>,
  ) => void;
  readonly proposed: (tendy: TendyId) => void;
  readonly woke: (tendy: TendyId) => void;
  readonly report: Report;
};

export type Wake = { readonly name: string; readonly when: string };

export type Snoozer = {
  act(snoozing: Snoozing, by: Hand, wakes: WokenBy): Promise<Answer>;
  proposals: Source;
  wakeDue(): Promise<void>;
  follow(signal: AbortSignal): Promise<void>;
  roleFollows(): Promise<void>;
  wakes(tendy: TendyId): Wake | null;
};

type Asked = {
  readonly id: string;
  readonly by: TendyId;
  readonly of: TendyId;
  readonly until: At | null;
  readonly why: string;
  readonly at: At;
};

type Lapsing = Asked & { readonly until: At };

export const SNOOZING: ItsTendyWords = {
  byToolkit:
    "a toolkit's own code snoozes or wakes no garden: a Tendy proposes it, or the person does",
  undrawn:
    "a press snoozes or wakes a garden only as the Tendy that drew it, and no Tendy drew this one, so nothing was snoozed: the person snoozes a garden from its row in the sidebar",
};

const ASKED = partKey(["snoozes", "asked"]);

const asked = list(
  struct<Asked>({
    id: text,
    by: TendyId,
    of: TendyId,
    until: nullable(at),
    why: text,
    at,
  }),
);

const CHECK_MS = 5 * 60_000;

const LATE_MS = 60_000;

export const insideWords = (name: string): string =>
  `${name} is snoozed, so a proposal would wait unseen until it wakes: ask the person with messages.ask, which reaches them at the wake.`;

export const awakeWords = (name: string): string => `${name} is awake`;

export const wakesWithWords = (
  name: string,
  holder: string,
  when: string,
): string =>
  `${name} is snoozed with ${holder} until ${when}, and wakes with it: garden.snooze with until awake on ${holder} wakes both`;

export const nestedWords = (
  name: string,
  holder: string,
  when: string,
): string => `${name} is snoozed with ${holder} until ${when}, which wakes it.`;

export const snoozedFyi = (name: string, when: string): string =>
  `Your garden ${name} is snoozed until ${when} in this machine's Backyard: you keep working, a few turns at a time, and what you ask the person reaches them when it wakes.`;

export const newEndFyi = (name: string, when: string): string =>
  `Your garden ${name} is now snoozed until ${when}.`;

export const wokeFyi = (name: string, into: string): string =>
  `Your garden ${name} is awake again, back in ${into}.`;

export const lapsedWords = (name: string, when: string): string =>
  `Your proposal to snooze ${name} until ${when} lapsed: its time passed before the person said yes, so nothing was snoozed. Propose it again if it should still sleep.`;

export const lateWords = (woke: string, due: string, down: boolean): string =>
  `It woke at ${woke}; its time was ${due}${down ? " while Tend was not running" : ""}.`;

const placedWords = (into: string, after: string | null): string =>
  `back in ${into}, ${after === null ? "first" : `after ${after}`}`;

export const backInWords = (into: string, after: string | null): string =>
  `It is ${placedWords(into, after)}.`;

export const grewEndedWords = (
  grew: string,
  into: string,
  after: string | null,
): string => `${grew} had ended, so it is ${placedWords(into, after)}.`;

export const unlistedWords = (into: string, after: string | null): string =>
  `The garden it grew in is not listed now, so it is ${placedWords(into, after)}, and goes by the settings there.`;

export const staysWords = (name: string, into: string): string =>
  `${name} stays snoozed: the garden it grew in is not listed now, and it goes back there once that garden is listed again. To put it in ${into} instead, choose Wake now on its row ${AT_THE_COMPUTER}.`;

export const snoozesOn = (options: SnoozesOptions): Snoozer => {
  const { clock, ids, writer, roster, joined, grownAbove, zone, report } =
    options;
  const inTurn = serially();
  let poke: (() => void) | null = null;
  const retryAt = new Map<TendyId, number>();
  const toldStays = new Set<string>();

  const now = (): At => nowAt(clock);
  const when = (moment: At): string => whenWords(moment, now(), zone());
  const nameOf = (tendy: TendyId): string =>
    getTendy(joined(), tendy)?.name ?? options.named(tendy);
  const placeName = (tendy: TendyId): string =>
    getTendy(joined(), tendy)?.parent === null ? "Home" : nameOf(tendy);

  const keptAsked = (): readonly Asked[] => {
    const read = decodeWith(asked, writer.doc().part(ASKED));
    return read.kind === "decoded" ? read.value : [];
  };

  const keepAsked = async (
    edit: (all: readonly Asked[]) => readonly Asked[],
  ): Promise<void> => {
    await writer.commit((doc) => {
      const read = decodeWith(asked, doc.part(ASKED));
      return new Map<PartKey, Json | null>([
        [
          ASKED,
          edit(read.kind === "decoded" ? read.value : []) as unknown as Json,
        ],
      ]);
    });
  };

  const toldLapsed = (one: Lapsing): void => {
    options.proposed(one.by);
    const words = lapsedWords(nameOf(one.of), when(one.until));
    options.own(
      `telling ${nameOf(one.by)} that its proposal to snooze ${nameOf(one.of)} lapsed`,
      async () => {
        const told = await options.mail(one.by, words);
        if (told.kind === "refused") throw new Error(told.refusal.why);
      },
    );
  };

  const lapseDue = (): Promise<void> =>
    inTurn(async () => {
      const gone = keptAsked().filter(lapsed);
      if (gone.length === 0) return;
      await keepAsked((all) => all.filter((one) => !lapsed(one)));
      gone.filter((one) => !stale(one)).forEach(toldLapsed);
    });

  const inGarden = (garden: TendyId): readonly RosterEntry[] => {
    const held = joined();
    const parentOf = (id: string): string | undefined =>
      getTendy(held, id as TendyId)?.parent ?? undefined;
    return held.entries.filter((one) => growsFrom(parentOf, one.id, garden));
  };

  const tellAll = async (garden: TendyId, words: string): Promise<void> => {
    for (const one of inGarden(garden)) {
      const told = await options.fyi(one.id, words);
      if (told.kind === "refused")
        report(
          `telling ${one.name} that ${nameOf(garden)} snoozed or woke`,
          new Error(told.refusal.why),
        );
    }
  };

  const dueAt = (garden: TendyId, one: Snoozed): number =>
    Math.max(Date.parse(one.until), retryAt.get(garden) ?? 0);

  const arm = (): void => {
    poke?.();
  };

  const lapsesAt = (one: Asked): number | null =>
    one.until === null ? null : Date.parse(one.until);

  const lapsed = (one: Asked): one is Lapsing =>
    one.until !== null && Date.parse(one.until) <= clock.now();

  const nextCheck = (signal: AbortSignal): Promise<void> =>
    new Promise((resolve) => {
      const due = [
        ...[...roster.snoozes()].map(([garden, one]) => dueAt(garden, one)),
        ...keptAsked().flatMap((one) => lapsesAt(one) ?? []),
      ];
      const wait = Math.max(
        0,
        Math.min(
          due.length === 0 ? CHECK_MS : Math.min(...due) - clock.now(),
          CHECK_MS,
        ),
      );
      const checked = (): void => {
        clock.clearTimeout(timer);
        signal.removeEventListener("abort", checked);
        poke = null;
        resolve();
      };
      const timer = clock.setTimeout(checked, wait);
      signal.addEventListener("abort", checked, { once: true });
      poke = checked;
    });

  const follow = async (signal: AbortSignal): Promise<void> => {
    while (!signal.aborted) {
      await nextCheck(signal);
      if (!signal.aborted) await wakeDueNow("clock");
      if (!signal.aborted) await lapseDue();
    }
  };

  const lateOf = (woke: Awoke): string | null =>
    woke.why !== "asked" &&
    Date.parse(woke.woke) - Date.parse(woke.until) > LATE_MS
      ? lateWords(when(woke.woke), when(woke.until), woke.why === "start")
      : null;

  const placeOf = (woke: Awoke): string => {
    const into = placeName(woke.parent);
    const after = woke.after === null ? null : nameOf(woke.after);
    if (woke.parent === woke.grewIn) return backInWords(into, after);
    return options.hasEnded(woke.grewIn)
      ? grewEndedWords(nameOf(woke.grewIn), into, after)
      : unlistedWords(into, after);
  };

  const lookOf = (woke: Awoke): Showing => {
    const safety = options.safetyMoves(woke.grewIn, woke.parent);
    return plainShowing(
      wokeKey(woke.id),
      wokeQuestion(woke),
      [
        [placeOf(woke), lateOf(woke)].filter((line) => line !== null).join(" "),
        ...(safety === null ? [] : [movedSettingLine(safety)]),
      ].join("\n"),
    );
  };

  const stays = async (
    garden: TendyId,
    until: At,
    words: string,
  ): Promise<void> => {
    const backyard = roster.backyard();
    const told = `stays-${garden}-${until}`;
    if (backyard === null || toldStays.has(told)) return;
    const shown = await options.show(
      backyard,
      plainShowing(
        told,
        `${nameOf(garden)} did not wake at ${when(until)}.`,
        words,
      ),
    );
    if (shown.kind !== "refused") toldStays.add(told);
    else
      report(
        `telling the person that ${nameOf(garden)} stays snoozed`,
        new Error(shown.refusal.why),
      );
  };

  const noticed = async (woke: Awoke): Promise<void> => {
    const head = getTendy(joined(), woke.grown);
    if (
      head !== null &&
      holderOf(woke.grown) === null &&
      !options
        .asks()
        .some((one) => one.from === woke.grown && one.key === wokeKey(woke.id))
    ) {
      const raised = await options.show(woke.grown, lookOf(woke));
      if (raised.kind === "refused")
        return report(
          `telling the person that ${head.name} woke`,
          new Error(raised.refusal.why),
        );
    }
    await roster.wokenTold(woke.id);
  };

  const toldOf = (garden: TendyId, one: Snoozed, why: WakeWhy): WakeTold => {
    const inside = new Set(inGarden(garden).map((entry) => entry.id));
    const open = options.asks().filter((ask) => inside.has(ask.from));
    const since = Date.parse(one.at);
    const madeSince = (ask: Call): boolean =>
      [ask.raisedAt, ...ask.changes.map((change) => change.at)].some(
        (moment) => Date.parse(moment) >= since,
      );
    return {
      why,
      alone: open.filter(
        (ask) => waitOf(ask).kind === "assumption" && madeSince(ask),
      ).length,
      waiting: countOfCalls(
        open.filter((ask) => waitOf(ask).kind === "blocks").map(tallyOfCall),
      ),
    };
  };

  const woken = async (
    garden: TendyId,
    why: WakeWhy,
    by: WokenBy,
  ): Promise<Answer> => {
    const name = nameOf(garden);
    const one = roster.snoozes().get(garden);
    const out = await roster.wakeOut(
      garden,
      (asleep) => toldOf(garden, asleep, why),
      by,
    );
    if (out.kind === "unheard") {
      const words = staysWords(name, placeName(out.into));
      if (why === "clock" && one !== undefined)
        await stays(garden, one.until, words);
      return refused("unreachable", words);
    }
    if (out.kind === "refused") return out;
    if (out.kind === "awake") return refused("invalid", awakeWords(name));
    retryAt.delete(garden);
    const late = lateOf(out.woken);
    await tellAll(
      garden,
      `${wokeFyi(name, placeName(out.woken.parent))}${late === null ? "" : ` ${late}`}`,
    );
    inGarden(garden).forEach((one) => options.woke(one.id));
    await noticed(out.woken);
    return done("woken", out.woken.parent);
  };

  const noticesLeft = (): Promise<void> =>
    inTurn(async () => {
      for (const woke of roster.woken()) await noticed(woke);
    });

  const snoozedNow = async (
    garden: TendyId,
    until: At,
    by: Hand,
    why: string,
  ): Promise<Answer> => {
    const entry = getTendy(joined(), garden);
    const parent = entry?.parent ?? null;
    const out = await roster.snoozeInto({
      garden,
      until,
      by,
      why,
      above: parent === null ? [] : grownAbove(parent),
      role: options.role(),
    });
    if (out.kind === "refused") return out;
    const name = nameOf(garden);
    await tellAll(
      garden,
      out.kind === "snoozed"
        ? snoozedFyi(name, when(until))
        : newEndFyi(name, when(until)),
    );
    return done(out.kind, until);
  };

  const overtaken = async (
    garden: TendyId,
    until: At | null,
  ): Promise<void> => {
    const left = keptAsked().filter(
      (one) => one.of === garden && (one.until === null) === (until === null),
    );
    if (left.length === 0) return;
    await keepAsked((all) =>
      all.filter((one) => !left.some((gone) => gone.id === one.id)),
    );
    left.forEach((one) => options.proposed(one.by));
  };

  const performed = (
    garden: TendyId,
    until: At | null,
    by: Hand,
    why: string,
    wakes: WokenBy,
  ): Promise<Answer> =>
    inTurn(async () => {
      const answer =
        until === null
          ? await woken(garden, "asked", wakes)
          : await snoozedNow(garden, until, by, why);
      if (answer.kind !== "refused") await overtaken(garden, until);
      arm();
      return answer;
    });

  const wakeDueNow = (why: WakeWhy): Promise<void> =>
    inTurn(async () => {
      const due = [...roster.snoozes()]
        .filter(([garden, one]) => dueAt(garden, one) <= clock.now())
        .sort(([, one], [, other]) => one.until.localeCompare(other.until));
      for (const [garden] of due) {
        const answer = await woken(garden, why, "anyoneElse");
        if (answer.kind === "refused") {
          retryAt.set(garden, clock.now() + CHECK_MS);
          report(
            `waking ${nameOf(garden)} at its time`,
            new Error(answer.refusal.why),
          );
        } else retryAt.delete(garden);
      }
    });

  const holderOf = (garden: TendyId): readonly [TendyId, Snoozed] | null => {
    const snoozes = roster.snoozes();
    const holder = grownAbove(garden).find((id) => snoozes.has(id));
    return holder === undefined ? null : [holder, snoozes.get(holder)!];
  };

  const untilRefusal = (garden: TendyId, until: At): Answer | null => {
    const ms = Date.parse(until);
    if (ms <= clock.now())
      return refused(
        "invalid",
        `${when(until)} has passed: a snooze ends after now`,
      );
    if (ms > clock.now() + SNOOZE_LONGEST_MS)
      return refused(
        "invalid",
        `${when(until)} is more than a year away: a snooze ends within a year`,
      );
    const holder = holderOf(garden);
    if (holder === null || Date.parse(holder[1].until) < ms) return null;
    return refused(
      "invalid",
      nestedWords(nameOf(garden), nameOf(holder[0]), when(holder[1].until)),
    );
  };

  const wakeRefusal = (entry: RosterEntry): Answer | null => {
    if (roster.snoozes().has(entry.id)) return null;
    if (entry.snooze.kind === "awake")
      return refused("invalid", awakeWords(entry.name));
    return refused(
      "invalid",
      wakesWithWords(
        entry.name,
        nameOf(entry.snooze.with),
        when(entry.snooze.until),
      ),
    );
  };

  const gardenRefusal = (
    entry: RosterEntry | null,
    garden: TendyId,
    by: Hand,
  ): Answer | null => {
    if (entry === null)
      return refused(
        { kind: "unknown", closest: [] },
        `no garden ${garden} is on the roster`,
      );
    if (entry.parent === null)
      return refused("denied", "Home is never snoozed: it is the root garden");
    const kept = roster.keptRefusal(entry.id, { kind: "snoozed" });
    if (kept !== null) return { kind: "refused", refusal: kept };
    if (entry.helping !== null)
      return refused(
        "denied",
        `${entry.name} is a helper of ${entry.helping} and stands under the Tendy it helps: it is snoozed with that garden, never alone`,
      );
    if (
      by.kind === "tendy" &&
      getTendy(joined(), by.tendy)?.machine !== entry.machine
    )
      return refused(
        "unreachable",
        `${entry.name} is hosted on another machine, and a Tendy snoozes only a garden hosted on its own machine for now, so nothing was snoozed`,
      );
    return null;
  };

  const insideRefusal = (garden: TendyId, by: Hand): Answer | null => {
    if (by.kind !== "tendy") return null;
    const held = joined();
    const self = getTendy(held, by.tendy);
    if (self === null || self.snooze.kind !== "snoozed") return null;
    const parentOf = (id: string): string | undefined =>
      getTendy(held, id as TendyId)?.parent ?? undefined;
    return growsFrom(parentOf, by.tendy, garden)
      ? refused("invalid", insideWords(nameOf(self.snooze.with)))
      : null;
  };

  const untilAsked = (snoozing: Snoozing): At | null => {
    if (snoozing.until.kind === "awake") return null;
    return snoozing.until.kind === "preset"
      ? untilOf(snoozing.until.preset, now(), zone())
      : stampOf(Date.parse(snoozing.until.at));
  };

  const act = async (
    snoozing: Snoozing,
    by: Hand,
    wakes: WokenBy,
  ): Promise<Answer> => {
    const garden = snoozing.of;
    const entry = getTendy(joined(), garden);
    const refusing =
      gardenRefusal(entry, garden, by) ?? insideRefusal(garden, by);
    if (refusing !== null) return refusing;
    const until = untilAsked(snoozing);
    const timing =
      until === null ? wakeRefusal(entry!) : untilRefusal(garden, until);
    if (timing !== null) return timing;
    if (by.kind !== "tendy")
      return performed(garden, until, by, snoozing.why, wakes);
    const one: Asked = {
      id: `z-${ids.mint()}`,
      by: by.tendy,
      of: garden,
      until,
      why: snoozing.why,
      at: now(),
    };
    await keepAsked((all) => [
      ...all.filter((kept) => !(kept.by === one.by && kept.of === one.of)),
      one,
    ]);
    options.proposed(by.tendy);
    arm();
    return done("proposed", { of: garden, until: until ?? "awake" });
  };

  const stale = (one: Asked): boolean => {
    const kept = roster.snoozes().get(one.of);
    if (one.until === null) return kept === undefined;
    return (
      kept !== undefined &&
      kept.at > one.at &&
      !(kept.by.kind === "tendy" && kept.by.tendy === one.by)
    );
  };

  const settle = async (one: Asked, yes: boolean): Promise<Answer> => {
    await inTurn(async () => {
      if (!keptAsked().some((kept) => kept.id === one.id)) return;
      await keepAsked((all) => all.filter((kept) => kept.id !== one.id));
      if (yes && lapsed(one)) toldLapsed(one);
    });
    if (!yes) return done("kept", one.of);
    const timing = one.until === null ? null : untilRefusal(one.of, one.until);
    return (
      timing ?? performed(one.of, one.until, PERSON, one.why, "anyoneElse")
    );
  };

  const choiceOf = (one: Asked) => {
    const name = nameOf(one.of);
    const why = one.why === "" ? "" : `\n${one.why}`;
    const asleep = one.until !== null;
    return {
      question: asleep
        ? `Snooze ${name} until ${when(one.until!)}?${why}`
        : `Wake ${name} now?${why}`,
      yes: asleep
        ? {
            label: "Snooze",
            consequence: `${name} waits in this machine's Backyard until ${when(one.until!)}, working slowly, and goes back to its place when it wakes.`,
          }
        : { label: "Wake", consequence: `${name} goes back to its place now.` },
      no: asleep
        ? { label: "Keep it awake", consequence: `${name} stays where it is.` }
        : {
            label: "Let it sleep",
            consequence: `${name} sleeps until its time.`,
          },
      generation: null,
      tells: true,
      settings: null,
      decide: async (yes: boolean) => decidedBy(await settle(one, yes)),
    };
  };

  const proposals: Source = async (tendy) =>
    keptAsked()
      .filter((one) => one.by === tendy && !stale(one))
      .map(choiceOf);

  return {
    act,
    proposals,
    wakeDue: async () => {
      await noticesLeft();
      await wakeDueNow("start");
      await lapseDue();
    },
    follow,
    roleFollows: async () => {
      const taken = await roster.backyardTakes(options.role());
      if (taken.kind === "refused")
        report(
          "giving the Backyard the role its setting chooses",
          new Error(taken.refusal.why),
        );
    },
    wakes: (tendy) => {
      const self = getTendy(joined(), tendy);
      return self === null || self.snooze.kind !== "snoozed"
        ? null
        : { name: nameOf(self.snooze.with), when: when(self.snooze.until) };
    },
  };
};
