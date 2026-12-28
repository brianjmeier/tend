import {
  isDraftState,
  isRecord,
  KNOWN_BY,
  PAUSED,
  sameJson,
  sourceKey,
  type AgainAnswer,
  type Answer,
  type Automations,
  type Json,
  type ListenerFailed,
  type ListenerOf,
  type ListenerRan,
  type LockedListener,
  type Params,
  type Published as PublishedLine,
  type Reading,
  type Refusal,
  type SourceBinding,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Listener } from "../../../../packages/tend/src/declare";
import {
  listReads,
  type ListRead,
  type StoreChange,
} from "../../../../packages/tend/src/followed";
import type { Holding } from "../../../../packages/tend/src/holding";
import type { Published } from "../../../../packages/tend/src/toolkit";
import {
  sourceName,
  ListenerId,
  type ToolkitId,
} from "../../../../packages/tend/src/ids";
import type {
  Isolate,
  MadeBy,
  Roster,
  RosterEntry,
  TendyLookup,
} from "../../../../packages/tend/src/ports";
import {
  keptWords,
  readSource,
  runThen,
  runWhen,
  TOOL_DEADLINE_MS,
  wordsOf,
  type Look,
  type Opening,
  type Tend,
} from "../../../../packages/tend/src/tend";
import {
  changedReadAt,
  heldAfter,
  mayReadAgain,
  nextReadAt,
  notShownWords,
  restsOf,
  type HeldRead,
} from "../../../../packages/tend/src/source-reads";
import type {
  ListenerHeld,
  ListenerSource,
} from "../../../../packages/tend/src/work";
import {
  stampOf,
  within,
  type World,
} from "../../../../packages/world/src/index";
import type { Diagnostics } from "../diagnostics/index";
import { toolkitsPicked, type Registry } from "../registry/index";
import type { From } from "../runtime/index";
import { partKey } from "../runtime/stores";
import {
  lookPart,
  ranIn,
  ranJson,
  writtenBy,
  writtenForIn,
  writtenHeld,
  writtenPart,
  writtenRanPart,
  QUIET_SINCE_SDK,
  stateAsWrittenFor,
  type Failed,
  type Ran,
} from "../runtime/written";
import type { Report } from "../scope/task";
import type { Shown } from "../boards/index";
import {
  sectionVersion,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";

export type Hands = {
  readonly toolkit: (garden: TendyId, toolkit: ToolkitId) => Opening;
  readonly tendy: (entry: RosterEntry, from: From, madeBy: MadeBy) => Opening;
};

export type ListenersOptions = {
  readonly locked?: () => readonly LockedListener[];
  readonly farVersion?: () => number;
  readonly world: World;
  readonly root: () => TendyId | null;
  readonly registry: () => Registry;
  readonly holding: Holding;
  readonly lookup: Pick<TendyLookup, "now" | "watch">;
  readonly hosts: (tendy: TendyId) => boolean;
  readonly moving: (tendy: TendyId) => boolean;
  readonly hands: Hands;
  readonly writer: Writer;
  readonly report: Report;
  readonly tell: (tendy: TendyId, words: string) => Promise<Answer>;
  readonly touched: () => void;
  readonly held: Diagnostics["held"];
  readonly isolate: Isolate;
  readonly automations: (tendy: TendyId) => Automations;
  readonly shows: () => readonly Shown[];
};

export type Listeners = {
  published(): readonly PublishedLine[];
  readings(
    garden: TendyId,
    sources: readonly SourceBinding[],
  ): readonly Reading[];
  ran(tendy: TendyId): readonly ListenerRan[];
  written(tendy: TendyId): readonly ListenerHeld[];
  reload(): void;
  changed(): void;
  boardsChanged(): void;
  readShown(source: string): void;
  stored(toolkit: ToolkitId, change: StoreChange): void;
  again(garden: TendyId, source: SourceBinding): Promise<AgainAnswer>;
  stop(): void;
};

type Looker = {
  readonly kind: "tendy";
  readonly entry: RosterEntry;
  readonly from: From;
};

type Listening = {
  readonly locked?: boolean;
  readonly kind: "listener";
  readonly key: string;
  readonly named: string;
  readonly looker: Looker;
  readonly every: number;
  readonly listener: Listener;
  readonly part: PartKey;
  readonly ran: PartKey;
  readonly retired: PartKey | null;
};

type Publishing = {
  readonly kind: "publish";
  readonly key: string;
  readonly toolkit: ToolkitId;
  readonly named: string;
  readonly every: number;
  readonly published: Published;
};

type GardenReading = {
  readonly kind: "reading";
  readonly key: string;
  readonly toolkit: ToolkitId;
  readonly named: string;
  readonly every: number;
  readonly published: Published;
  readonly garden: TendyId;
  readonly source: SourceBinding;
};

type ListUnit = Publishing | GardenReading;

type Unit = Listening | ListUnit;

type ReadDue = { readonly at: number; readonly last: number };

type Kept = { readonly held: HeldRead; readonly text: string };

type Looked =
  { readonly kind: "looked"; readonly look: Look } | { readonly kind: "late" };

type Failure = "next look may repair it" | "somebody must act";

type Stage = "look" | "act";

/** Something a listener needs is back by itself at a time it knows. */
type Resting = { readonly until: number; readonly why: string };

type Failures = { readonly inARow: number; readonly told: Failure | null };

type Failing = {
  readonly why: string;
  readonly what: string;
  readonly failure: Failure;
  readonly rest: Resting | null;
};

type Recent = {
  readonly due: number | null;
  readonly ran: Ran;
  readonly landed: number | null;
};

const QUIET_LOOKS_LAND_EVERY_MS = 10 * 60_000;

/** The longest one rest holds a listener quietly, whatever it says of itself. */
const LONGEST_REST_MS = 24 * 60 * 60_000;

const RESTS_AGAIN = "is held by one rest after another";

const UNDECIDED = "Safety did not decide it in time";

const KEPT_UNDER = { role: "roles", toolkit: "tools" } as const;

const RAN = "ran";

const LOOKS_IT_MAY_FAIL = 3;

const toldAfter = (from: From, failure: Failure): number =>
  from.kind !== "written" && failure === "somebody must act"
    ? 1
    : LOOKS_IT_MAY_FAIL;

const failureOf = ({ kind }: Refusal): Failure => {
  if (kind.kind === "machine")
    return kind.fault.reason.kind === "signedOut"
      ? "somebody must act"
      : "next look may repair it";
  return kind.kind === "unreachable" || kind.kind === "resting"
    ? "next look may repair it"
    : "somebody must act";
};

const tellsNow = (from: From, failure: Failure, run: Failures): boolean =>
  run.told !== failure &&
  run.told !== "somebody must act" &&
  run.inARow >= toldAfter(from, failure);

const restOf = ({ kind, why }: Refusal): Resting | null => {
  const until = kind.kind === "resting" ? Date.parse(kind.until) : NaN;
  return Number.isNaN(until) ? null : { until, why };
};

const restIn = (failings: readonly Failing[]): Resting | null =>
  failings.find((one) => one.rest !== null)?.rest ?? null;

// A rest thrown with the SDK's resting, kept beside the words an error is reduced to.
const noting =
  <A extends readonly unknown[], T>(
    thrown: { rest: Resting | null },
    run: (...args: A) => Promise<T>,
  ) =>
  async (...args: A): Promise<T> => {
    try {
      return await run(...args);
    } catch (error) {
      const until = restsOf(error);
      thrown.rest = until === null ? null : { until, why: wordsOf(error) };
      throw error;
    }
  };

const stampedOr = (at: number | null): string | null =>
  at === null ? null : stampOf(at);

const failedShown = (failed: Failed | null): ListenerFailed | null =>
  failed === null
    ? null
    : { at: stampOf(failed.at), what: failed.what, why: failed.why };

const ofUnit = (unit: Listening): ListenerOf => {
  const from = unit.looker.from;
  if (unit.locked) return { kind: "role", id: unit.listener.id };
  if (from.kind === "toolkit")
    return { kind: "toolkit", toolkit: from.toolkit, id: unit.listener.id };
  return { kind: from.kind, id: unit.listener.id };
};

const ranShown = (unit: Listening, ran: Ran): ListenerRan => ({
  of: ofUnit(unit),
  every: unit.every,
  looked: stampedOr(ran.looked),
  acted: stampedOr(ran.acted),
  failed: failedShown(ran.failed),
});

const idOf = (from: Exclude<From, { readonly kind: "written" }>): string =>
  from.kind === "role" ? from.role : from.toolkit;

const listening = (
  units: ReadonlyMap<string, Unit>,
  entry: RosterEntry,
  from: Exclude<From, { readonly kind: "written" }>,
  listener: Listener,
): Listening => {
  const key = `listen:${from.kind}:${entry.id}:${idOf(from)}:${listener.id}`;
  const current = units.get(key);
  if (current?.kind === "listener" && current.listener === listener) {
    if (current.looker.entry === entry) return current;
    // Keep the validated storage paths, but let the next look see the
    // current work state, name and other live fields.
    return { ...current, looker: { kind: "tendy", entry, from } };
  }
  return {
    kind: "listener",
    key,
    named: `${idOf(from)}.${listener.id}`,
    looker: { kind: "tendy", entry, from },
    every: listener.every,
    listener,
    part: partKey([
      "listeners",
      KEPT_UNDER[from.kind],
      entry.id,
      idOf(from),
      listener.id,
    ]),
    ran: partKey([
      "listeners",
      RAN,
      entry.id,
      KEPT_UNDER[from.kind],
      idOf(from),
      listener.id,
    ]),
    retired:
      from.kind === "toolkit"
        ? partKey(["listeners", from.toolkit, listener.id])
        : null,
  };
};

const isolated = async (
  isolate: Isolate,
  source: string,
  tend: Tend,
  args: readonly Json[],
): Promise<Json> => {
  const ran = await isolate.run(source, tend, args, TOOL_DEADLINE_MS);
  if (ran.kind === "refused") throw new Error(ran.refusal.why);
  return ran.value;
};

const writtenKey = (source: ListenerSource, sdk: number) => {
  const version = JSON.stringify([source.every, source.when, source.then, sdk]);
  return (tendy: TendyId) => `written:${tendy}:${source.id}:${version}`;
};

const peersAsWritten = (answer: Answer, sdk: number): Answer => {
  const peers = answer.kind === "done" ? answer.done["peers"] : undefined;
  if (answer.kind !== "done" || !Array.isArray(peers)) return answer;
  const stateOf = stateAsWrittenFor(sdk);
  return {
    ...answer,
    done: {
      ...answer.done,
      peers: peers.map((peer) =>
        isRecord(peer) ? { ...peer, state: stateOf(peer.state) as Json } : peer,
      ),
    },
  };
};

// A listener reads garden.peers as the SDK it was written for said it.
const writtenAgainst = (tend: Tend, sdk: number): Tend =>
  sdk >= QUIET_SINCE_SDK
    ? tend
    : {
        ...tend,
        call: async (call, input) =>
          call === "garden.peers"
            ? peersAsWritten(await tend.call(call, input), sdk)
            : tend.call(call, input),
      };

// Prepare a shared listener once per roster pass. Its code and version
// are identical for all Builders, but each has its own clock and store.
const writing = (source: ListenerSource, sdk: number, isolate: Isolate) => {
  const key = writtenKey(source, sdk);
  const listener: Listener = {
    id: source.id,
    every: source.every,
    when: (tend) =>
      isolated(isolate, source.when, writtenAgainst(tend, sdk), []),
    then: async (tend, seen) => {
      await isolated(isolate, source.then, writtenAgainst(tend, sdk), [
        seen as Json,
      ]);
      return { kind: "settled" };
    },
  };
  return (entry: RosterEntry, locked: boolean): Listening => ({
    kind: "listener",
    key: key(entry.id),
    named: source.id,
    looker: { kind: "tendy", entry, from: { kind: "written" } },
    every: source.every,
    listener,
    part: lookPart(entry.id, source.id),
    ran: writtenRanPart(entry.id, source.id),
    retired: null,
    locked,
  });
};

// The same key preserves the schedule and any in-flight action on promotion.
// A different local edit with the same id still takes precedence.
const writtenUnits = (
  doc: Doc,
  entries: readonly RosterEntry[],
  isolate: Isolate,
  locked: readonly LockedListener[],
  adopted: Map<PartKey, Json>,
): readonly Listening[] => {
  const shared = locked.map((one) => ({
    ...one,
    schedule: writing(
      { ...one, id: ListenerId.spelled(one.id) },
      one.sdk,
      isolate,
    ),
  }));
  const units: Listening[] = [];
  for (const entry of entries) {
    const own = writtenBy(doc, entry.id);
    for (const source of own) {
      const sdk = writtenForIn(doc, entry.id, source.id);
      const promoted = shared.some(
        (one) =>
          one.role === entry.role &&
          one.id === source.id &&
          source.every === one.every &&
          source.when === one.when &&
          source.then === one.then &&
          sdk === one.sdk,
      );
      if (promoted) {
        const key = writtenPart(entry.id, source.id);
        adopted.set(key, doc.part(key));
      }
      units.push(writing(source, sdk, isolate)(entry, promoted));
    }
    for (const one of shared) {
      if (
        one.role === entry.role &&
        !own.some((source) => source.id === one.id)
      )
        units.push(one.schedule(entry, true));
    }
  }
  return units;
};

const retiring = (
  units: readonly Listening[],
): readonly (readonly [PartKey, null])[] =>
  units.flatMap((unit) =>
    unit.retired === null ? [] : [[unit.retired, null] as const],
  );

const publishUnits = (
  code: Registry,
  inUse: readonly ToolkitId[],
): readonly Publishing[] =>
  inUse.flatMap((id) =>
    (code.toolkit(id)?.publishes ?? [])
      .filter((published) => published.readsFor.kind === "everyone")
      .map((published): Publishing => ({
        kind: "publish",
        key: `publish:${id}:${published.name}`,
        toolkit: id,
        named: sourceName(id, published.name),
        every: published.every,
        published,
      })),
  );

const readingKey = (garden: TendyId, source: SourceBinding): string =>
  `read:${garden}:${sourceKey(source)}`;

type PublishedEntry = {
  readonly toolkit: ToolkitId;
  readonly published: Published;
};

const publishedByCode = new WeakMap<
  Registry,
  ReadonlyMap<string, PublishedEntry>
>();

const publishedMapOf = (
  code: Registry,
): ReadonlyMap<string, PublishedEntry> => {
  let map = publishedByCode.get(code);
  if (map === undefined) {
    const built = new Map<string, PublishedEntry>();
    for (const toolkit of code.toolkits()) {
      for (const published of toolkit.publishes) {
        const name = sourceName(toolkit.id, published.name);
        if (!built.has(name))
          built.set(name, { toolkit: toolkit.id, published });
      }
    }
    publishedByCode.set(code, built);
    map = built;
  }
  return map;
};

const publishedOf = (code: Registry, name: string): PublishedEntry | null =>
  publishedMapOf(code).get(name) ?? null;

const gardenReadings = (
  code: Registry,
  shown: readonly Shown[],
): readonly GardenReading[] =>
  shown.flatMap(({ garden, sources }) =>
    sources.flatMap((source): readonly GardenReading[] => {
      const found = publishedOf(code, source.name);
      if (found === null || found.published.readsFor.kind !== "garden")
        return [];
      return [
        {
          kind: "reading",
          key: readingKey(garden, source),
          toolkit: found.toolkit,
          named: source.name,
          every: found.published.every,
          published: found.published,
          garden,
          source,
        },
      ];
    }),
  );

const countedBy = (names: readonly string[]): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
};

const lateWords = (named: string): Error =>
  new Error(`${named} ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`);

const titleOf = (unit: Listening): string =>
  `${unit.named} looking as ${unit.looker.entry.name}`;

const toldWords = (
  from: From,
  named: string,
  what: string,
  error: unknown,
): string => {
  if (from.kind === "toolkit")
    return `The listener ${named} of the toolkit ${from.toolkit}, which your role picks, ${what}: ${wordsOf(error)}`;
  if (from.kind === "written")
    return `Your listener ${named}, which you wrote with tendy.listen, ${what}: ${wordsOf(error)}`;
  return `Your role's listener ${named} ${what}: ${wordsOf(error)}`;
};

const failedOn = (
  failings: Failing[],
  named: string,
  answer: Answer,
): Answer => {
  if (answer.kind === "refused")
    failings.push({
      why: answer.refusal.why,
      what: `was refused ${named}`,
      failure: failureOf(answer.refusal),
      rest: restOf(answer.refusal),
    });
  if (answer.kind === "queued" && answer.condition.on.kind === "gate")
    failings.push({
      why: UNDECIDED,
      what: `waited on Safety for ${named}`,
      failure: "somebody must act",
      rest: null,
    });
  return answer;
};

const watched = (on: Opening, failings: Failing[]): Opening => ({
  ...on,
  host: {
    ...on.host,
    call: async (tend, within, call, input) =>
      failedOn(failings, call, await on.host.call(tend, within, call, input)),
    run: async (tend, by, line, asked) =>
      failedOn(
        failings,
        `the command \`${line}\``,
        await on.host.run(tend, by, line, asked),
      ),
    fetch: async (tend, by, url) =>
      failedOn(
        failings,
        `the fetch of ${url}`,
        await on.host.fetch(tend, by, url),
      ),
  },
});

export const listeners = (options: ListenersOptions): Listeners => {
  const {
    world,
    root,
    registry,
    holding,
    lookup,
    hosts,
    moving,
    hands,
    writer,
    report,
    tell,
    touched,
    held,
    isolate,
    automations,
    shows,
  } = options;
  const clock = world.clock;
  const life = new AbortController();
  const units = new Map<string, Unit>();
  // A roster snapshot asks for each Tendy's status. Group once on schedule
  // changes so each read only walks the listeners belonging to that Tendy.
  const byTendy = new Map<TendyId, Listening[]>();
  const timers = new Map<string, () => void>();
  const deadlines = new Map<number, { keys: Set<string>; handle: unknown }>();
  const since = new Map<string, number>();
  const landed = new Map<string, number>();
  const readsDue = new Map<string, ReadDue>();
  const lists = listReads<ListUnit>();
  let shownTimes: ReadonlyMap<string, number> = new Map();
  let reads = 0;
  const running = new Set<string>();
  const checking = new Map<string, Ran>();
  const looking = new Map<string, ReadonlyMap<PartKey, Json | null>>();
  const throwing: Readonly<Record<Stage, Map<string, Failures>>> = {
    look: new Map(),
    act: new Map(),
  };
  // When the rest each listener is held by ends. Its first look after that says whether the work still waits.
  const rests = new Map<string, number>();
  const everyone = new Map<string, Kept>();
  const kept = new Map<string, Kept>();
  const unheard = new Set<string>();
  const recent = new Map<string, Recent>();
  const ranShownCache = new Map<TendyId, readonly ListenerRan[]>();
  let stopped = false;

  const ranOf = (unit: Pick<Listening, "key" | "ran">): Ran =>
    recent.get(unit.key)?.ran ?? ranIn(writer.doc().part(unit.ran));

  const dueOf = (unit: Pick<Listening, "key" | "part">): number | null => {
    const kept = recent.get(unit.key)?.due ?? writer.doc().part(unit.part);
    return typeof kept === "number" ? kept : null;
  };

  const remember = async (
    unit: Listening,
    due: number | null,
    ran: Ran,
    lands: "now" | "after a quiet while",
  ): Promise<boolean> => {
    if (!units.has(unit.key)) return false;
    const at = clock.now();
    const landed = recent.get(unit.key)?.landed ?? null;
    recent.set(unit.key, { due, ran, landed });
    ranShownCache.delete(unit.looker.entry.id);
    if (
      lands === "after a quiet while" &&
      landed !== null &&
      at - landed < QUIET_LOOKS_LAND_EVERY_MS
    )
      return false;
    const kept = { now: false };
    await writer.commit(() => {
      kept.now = units.has(unit.key);
      return kept.now
        ? new Map<PartKey, Json | null>([
            ...(due === null ? [] : [[unit.part, due] as const]),
            [unit.ran, ranJson(ran)],
          ])
        : new Map();
    });
    const now = recent.get(unit.key);
    if (kept.now && now !== undefined)
      recent.set(unit.key, { ...now, landed: at });
    return kept.now;
  };

  const noted = (unit: Listening, change: (ran: Ran) => Ran): void => {
    void remember(unit, dueOf(unit), change(ranOf(unit)), "now")
      .then((kept) => {
        if (kept) touched();
      })
      .catch((error: unknown) =>
        report(
          `the listener ${titleOf(unit)} could not keep what it last did`,
          error,
        ),
      );
  };

  const failed = (
    unit: Listening,
    stage: Stage,
    what: string,
    error: unknown,
    failure: Failure,
  ): void => {
    if (stopped) return;
    report(`the listener ${titleOf(unit)} ${what}`, error);
    const looker = unit.looker;
    if (!units.has(unit.key)) return;
    const at = clock.now();
    noted(unit, (ran) => ({
      ...ran,
      failed: { at, what, why: keptWords(wordsOf(error)) },
    }));
    const before = throwing[stage].get(unit.key);
    const run: Failures = {
      inARow: (before?.inARow ?? 0) + 1,
      told: before?.told ?? null,
    };
    const tells = tellsNow(looker.from, failure, run);
    throwing[stage].set(unit.key, tells ? { ...run, told: failure } : run);
    if (!tells) return;
    void tell(looker.entry.id, toldWords(looker.from, unit.named, what, error))
      .then((answer) => {
        if (answer.kind === "refused")
          report(
            `the listener ${titleOf(unit)} failed and its Tendy was not told`,
            new Error(answer.refusal.why),
          );
      })
      .catch((error: unknown) =>
        report(
          `the listener ${titleOf(unit)} failed and its Tendy was not told`,
          error,
        ),
      );
  };

  const rested = (unit: Listening, stage: Stage, rest: Resting): void => {
    if (stopped || !units.has(unit.key)) return;
    const at = clock.now();
    const held = rests.get(unit.key) ?? null;
    const until = stampOf(rest.until);
    const why = rest.why.includes(until)
      ? rest.why
      : `${rest.why}, until ${until}`;
    if (held === null || held <= at)
      rests.set(unit.key, Math.min(rest.until, at + LONGEST_REST_MS));
    if (held !== null && held <= at)
      return failed(
        unit,
        stage,
        RESTS_AGAIN,
        new Error(why),
        "next look may repair it",
      );
    noted(unit, (ran) => ({
      ...ran,
      failed: { at, what: PAUSED, why: keptWords(why) },
    }));
  };

  const foundNothing = (unit: Listening): void => {
    rests.delete(unit.key);
    const acts = throwing.act.get(unit.key);
    if (acts !== undefined && acts.told !== null) throwing.act.delete(unit.key);
  };

  const openingOf = (unit: Listening): Opening => {
    const looker = unit.looker;
    const madeBy: MadeBy =
      looker.from.kind === "written"
        ? { kind: "written", listener: unit.listener.id }
        : {
            kind: "listener",
            listener: unit.listener.id,
            toolkit:
              looker.from.kind === "toolkit" ? looker.from.toolkit : null,
          };
    return hands.tendy(looker.entry, looker.from, madeBy);
  };

  const firstSeen = (unit: Listening): number => {
    const now = clock.now();
    since.set(unit.key, now);
    void writer
      .commit(
        () =>
          new Map<PartKey, Json | null>([
            [unit.part, now],
            ...retiring([unit]),
          ]),
      )
      .catch((error: unknown) =>
        report(
          `the listener ${titleOf(unit)} could not keep when it was first seen`,
          error,
        ),
      );
    return now;
  };

  const lastLookOf = (unit: Listening): number => {
    const kept = writer.doc().part(unit.part);
    return typeof kept === "number"
      ? kept
      : (since.get(unit.key) ?? firstSeen(unit));
  };

  const heldOf = (unit: ListUnit): HeldRead | null =>
    (unit.kind === "publish" ? everyone.get(unit.named) : kept.get(unit.key))
      ?.held ?? null;

  const readWhenDue = (key: string, due: ReadDue, tick: number): void => {
    timers.get(key)?.();
    const handle = clock.setTimeout(
      () => fire(key, tick, touched),
      Math.max(0, due.at - clock.now()),
    );
    timers.set(key, () => clock.clearTimeout(handle));
    readsDue.set(key, due);
  };

  const arm = (key: string, last: number): void => {
    timers.get(key)?.();
    timers.delete(key);
    const unit = units.get(key);
    if (stopped || unit === undefined) return;
    if (unit.kind !== "listener") {
      const at = nextReadAt(heldOf(unit), unit.every, last);
      return readWhenDue(key, { at, last }, at);
    }
    const due = last + unit.every;
    const delay = Math.max(0, due - clock.now());
    // Bun drains microtasks between timer callbacks. Fire a shared deadline
    // together so the state writer can land these looks in one transaction.
    let group = deadlines.get(due);
    if (!group) {
      const keys = new Set<string>();
      const handle = clock.setTimeout(() => {
        deadlines.delete(due);
        let announced = false;
        const firstLook = () => {
          if (announced) return;
          announced = true;
          touched();
        };
        for (const id of keys) fire(id, due, firstLook);
      }, delay);
      group = { keys, handle };
      deadlines.set(due, group);
    }
    group.keys.add(key);
    timers.set(key, () => {
      group.keys.delete(key);
      if (!group.keys.size) {
        deadlines.delete(due);
        clock.clearTimeout(group.handle);
      }
    });
  };

  const fire = (key: string, due: number, firstLook: () => void): void => {
    timers.delete(key);
    const unit = units.get(key);
    if (unit === undefined) return;
    const last =
      due + Math.floor((clock.now() - due) / unit.every) * unit.every;
    if (unit.kind === "reading") {
      void Promise.resolve()
        .then(() => readFor(unit, last))
        .catch((error: unknown) =>
          report(`${unit.named} failed to read for ${unit.garden}`, error),
        );
      return;
    }
    if (unit.kind === "publish") {
      void Promise.resolve()
        .then(() => read(unit, last))
        .catch((error: unknown) =>
          report(`${unit.named} failed to read`, error),
        );
      return;
    }
    if (moving(unit.looker.entry.id)) {
      arm(key, last);
      return;
    }
    void Promise.resolve()
      .then(() => look(key, last, firstLook))
      .catch((error: unknown) => {
        looking.delete(key);
        const now = units.get(key);
        if (now === undefined || now.kind !== "listener") return;
        failed(now, "look", "did not look", error, "next look may repair it");
        arm(key, last);
      });
  };

  const afterThen = (
    unit: Listening,
    ran: Promise<Awaited<ReturnType<typeof runThen>>>,
    failings: readonly Failing[],
    thrown: { readonly rest: Resting | null },
  ): void => {
    running.add(unit.key);
    const at = clock.now();
    noted(unit, (was) => ({ ...was, acted: at }));
    void ran
      .then((outcome) => {
        const acts = failings.find((one) => one.rest === null);
        const lasting = failings.find(
          (one) => one.failure === "somebody must act",
        );
        const rest =
          outcome.kind === "failed"
            ? restOf(outcome.refusal)
            : (thrown.rest ?? (acts === undefined ? restIn(failings) : null));
        // What somebody must act on stays when the rest is over, so it is told beside one.
        if (rest !== null && lasting === undefined)
          return rested(unit, "act", rest);
        if (rest !== null && lasting !== undefined)
          return failed(
            unit,
            "act",
            lasting.what,
            new Error(lasting.why),
            lasting.failure,
          );
        if (outcome.kind === "crashed")
          return failed(
            unit,
            "act",
            "crashed",
            new Error(outcome.words),
            "next look may repair it",
          );
        if (outcome.kind === "failed")
          return failed(
            unit,
            "act",
            "failed",
            new Error(outcome.refusal.why),
            failureOf(outcome.refusal),
          );
        const worst = lasting ?? acts;
        if (worst !== undefined)
          return failed(
            unit,
            "act",
            worst.what,
            new Error(worst.why),
            worst.failure,
          );
        throwing.act.delete(unit.key);
        rests.delete(unit.key);
      })
      .finally(() => {
        running.delete(unit.key);
        checking.delete(unit.key);
      })
      .catch((error: unknown) =>
        report(`the listener ${titleOf(unit)} failed after it ran`, error),
      );
  };

  const look = async (
    key: string,
    last: number,
    firstLook: () => void,
  ): Promise<void> => {
    const unit = units.get(key);
    if (stopped || unit === undefined || unit.kind !== "listener") return;
    if (automations(unit.looker.entry.id) === "off") {
      arm(key, last);
      return;
    }
    if (running.has(key)) {
      await remember(unit, last, ranOf(unit), "after a quiet while");
      arm(key, last);
      return;
    }
    const was = ranOf(unit);
    if (unit.looker.from.kind === "written") checking.set(key, was);
    const doc = writer.doc();
    looking.set(
      key,
      new Map([unit.part, unit.ran].map((part) => [part, doc.part(part)])),
    );
    await remember(
      unit,
      last,
      { ...was, looked: clock.now(), looks: was.looks + 1 },
      "after a quiet while",
    );
    if (stopped || !units.has(key)) return;
    if (was.looked === null) firstLook();
    const on = openingOf(unit);
    const refusedLooking: Failing[] = [];
    const thrown: { rest: Resting | null } = { rest: null };
    const looked = await within(
      clock,
      TOOL_DEADLINE_MS,
      held(`the listener ${titleOf(unit)}`, () =>
        runWhen(
          watched(on, refusedLooking),
          noting(thrown, unit.listener.when),
        ),
      ).then((look): Looked => ({ kind: "looked", look })),
      (): Looked => ({ kind: "late" }),
    );
    // A different local edit or a locked replacement has a different key.
    // A promotion of the same source keeps its in-flight check.
    if (stopped || !units.has(key)) return;
    looking.delete(key);
    if (looked.kind !== "looked" || looked.look.kind !== "seen")
      checking.delete(key);
    if (looked.kind === "late")
      failed(
        unit,
        "look",
        "did not answer when it looked, so nothing ran",
        lateWords(unit.named),
        "next look may repair it",
      );
    if (looked.kind === "looked" && looked.look.kind === "crashed") {
      const lasting = refusedLooking.some(
        (one) => one.failure === "somebody must act",
      );
      const rest = lasting ? null : (thrown.rest ?? restIn(refusedLooking));
      if (rest === null)
        failed(
          unit,
          "look",
          "crashed while it looked",
          new Error(looked.look.words),
          "next look may repair it",
        );
      else rested(unit, "look", rest);
    }
    if (looked.kind === "looked" && looked.look.kind !== "crashed")
      throwing.look.delete(unit.key);
    if (looked.kind === "looked" && looked.look.kind === "nothing")
      foundNothing(unit);
    if (looked.kind === "looked" && looked.look.kind === "seen") {
      const seen = looked.look.seen;
      const failings: Failing[] = [];
      afterThen(
        unit,
        runThen(
          watched(on, failings),
          noting(thrown, (tend: Tend) => unit.listener.then(tend, seen)),
        ),
        failings,
        thrown,
      );
    }
    arm(key, last);
  };

  const keepHeld = (
    into: Map<string, Kept>,
    key: string,
    after: HeldRead,
  ): void => {
    const text = JSON.stringify(
      after.read.kind === "read" ? after.read.value : after.read,
    );
    const changed = into.get(key)?.text !== text;
    into.set(key, { held: after, text });
    if (changed) touched();
  };

  const begun = (key: string): (() => boolean) => {
    reads += 1;
    const ticket = reads;
    return () => {
      if ((landed.get(key) ?? 0) > ticket) return false;
      landed.set(key, ticket);
      return true;
    };
  };

  const sharingOf = (unit: ListUnit): number => {
    if (unit.published.shape === KNOWN_BY) return 1;
    const shown = shownTimes.get(unit.named) ?? 0;
    return unit.kind === "publish" ? Math.min(1, shown) : shown;
  };

  const readSoon = (unit: ListUnit): void => {
    const due = readsDue.get(unit.key);
    if (due === undefined) return;
    const at = changedReadAt(
      heldOf(unit),
      due.at,
      clock.now(),
      sharingOf(unit),
    );
    if (at !== null) readWhenDue(unit.key, { at, last: due.last }, due.last);
  };

  const readIn = async (unit: ListUnit, garden: TendyId, params: Params) => {
    const listRead = lists.begin(
      unit,
      unit.toolkit,
      hands.toolkit(garden, unit.toolkit),
    );
    const outcome = await readSource(clock, listRead.opening, (tend) =>
      unit.published.read(tend, params),
    );
    return { outcome, listRead };
  };

  const settledRead = (
    unit: ListUnit,
    last: number,
    listRead: ListRead,
  ): void => {
    arm(unit.key, last);
    if (listRead.landed() === "outdated") readSoon(unit);
  };

  const stored = (toolkit: ToolkitId, change: StoreChange): void => {
    if (!stopped) lists.outdatedBy(toolkit, change).forEach(readSoon);
  };

  const read = async (unit: Publishing, last: number): Promise<void> => {
    const garden = root();
    if (garden === null) {
      unheard.add(unit.key);
      return;
    }
    const newest = begun(unit.key);
    const { outcome, listRead } = await readIn(unit, garden, {});
    if (stopped || units.get(unit.key) === undefined || !newest()) return;
    keepHeld(
      everyone,
      unit.named,
      heldAfter(everyone.get(unit.named)?.held ?? null, outcome, clock.now()),
    );
    if (outcome.kind === "failed")
      report(
        `${unit.named} could not be read, so its last value is kept`,
        new Error(outcome.why),
      );
    settledRead(unit, last, listRead);
  };

  const readFor = async (unit: GardenReading, last: number): Promise<void> => {
    const newest = begun(unit.key);
    const { outcome, listRead } = await readIn(unit, unit.garden, {
      ...unit.source.params,
    });
    if (stopped || units.get(unit.key) !== unit || !newest()) return;
    keepHeld(
      kept,
      unit.key,
      heldAfter(kept.get(unit.key)?.held ?? null, outcome, clock.now()),
    );
    settledRead(unit, last, listRead);
  };

  const readEach = (readings: readonly GardenReading[]): void => {
    const now = clock.now();
    readings.forEach((unit) => {
      void readFor(unit, now).catch((error: unknown) =>
        report(`${unit.named} failed to read for ${unit.garden}`, error),
      );
    });
  };

  const showing = (): void => {
    if (stopped) return;
    const shown = shows();
    shownTimes = countedBy(
      shown.flatMap(({ sources }) => sources.map((source) => source.name)),
    );
    const next = gardenReadings(registry(), shown);
    const keys = new Set(next.map((unit) => unit.key));
    const gone = [...units.values()].filter(
      (unit): unit is GardenReading =>
        unit.kind === "reading" && !keys.has(unit.key),
    );
    gone.forEach((unit) => drop(unit.key));
    const unshown = [...kept.keys()].filter((key) => !keys.has(key));
    unshown.forEach((key) => kept.delete(key));
    const fresh = next.filter(
      (unit) =>
        !units.has(unit.key) &&
        next.find((other) => other.key === unit.key) === unit,
    );
    fresh.forEach((unit) => units.set(unit.key, unit));
    if (unshown.length > 0) touched();
    readEach(fresh);
  };

  const EMPTY_READINGS: readonly Reading[] = [];

  const readingsOf = (
    garden: TendyId,
    sources: readonly SourceBinding[],
  ): readonly Reading[] => {
    if (sources.length === 0) return EMPTY_READINGS;
    const code = registry();
    const map = publishedMapOf(code);
    const out: Reading[] = [];
    for (let i = 0; i < sources.length; i += 1) {
      const source = sources[i]!;
      const found = map.get(source.name);
      if (found === undefined) continue;
      const one =
        found.published.readsFor.kind === "garden"
          ? kept.get(readingKey(garden, source))
          : everyone.get(source.name);
      if (one !== undefined)
        out.push({ source, every: found.published.every, read: one.held.read });
    }
    return out.length === 0 ? EMPTY_READINGS : out;
  };

  const againUnit = (
    garden: TendyId,
    source: SourceBinding,
  ): ListUnit | null => {
    const shown = shows().some(
      (one) =>
        one.garden === garden &&
        one.sources.some((each) => sourceKey(each) === sourceKey(source)),
    );
    const unit = [...units.values()].find(
      (one) =>
        (one.kind === "reading" && one.key === readingKey(garden, source)) ||
        (one.kind === "publish" && one.named === source.name),
    );
    return shown && unit !== undefined && unit.kind !== "listener"
      ? unit
      : null;
  };

  const again = async (
    garden: TendyId,
    source: SourceBinding,
  ): Promise<AgainAnswer> => {
    const unit = againUnit(garden, source);
    if (unit === null)
      return notShownWords(
        source,
        lookup.now().entries.find((entry) => entry.id === garden)?.name ??
          garden,
      );
    const may = mayReadAgain(heldOf(unit), clock.now());
    if (may.kind !== "read") return may;
    if (unit.kind === "reading") await readFor(unit, clock.now());
    if (unit.kind === "publish") await read(unit, clock.now());
    touched();
    return may;
  };

  const drop = (key: string): void => {
    timers.get(key)?.();
    timers.delete(key);
    units.delete(key);
    landed.delete(key);
    readsDue.delete(key);
    lists.forget(key);
    since.delete(key);
    recent.delete(key);
    checking.delete(key);
    looking.delete(key);
    throwing.look.delete(key);
    throwing.act.delete(key);
    rests.delete(key);
  };

  const forgetCutLooks = (): void => {
    if (looking.size === 0) return;
    const before = [...looking.values()].flatMap((parts) => [...parts]);
    void writer
      .commit(
        (doc) => new Map(before.filter(([key, was]) => doc.part(key) !== was)),
      )
      .catch((error: unknown) =>
        report(
          "the looks the stop cut off could not be left to the next start",
          error,
        ),
      );
  };

  const readHeard = (): void => {
    if (root() === null) return;
    const keys = [...unheard];
    unheard.clear();
    const now = clock.now();
    keys
      .flatMap((key) => {
        const unit = units.get(key);
        return unit?.kind === "publish" ? [unit] : [];
      })
      .forEach((unit) => {
        void read(unit, now).catch((error: unknown) =>
          report(`${unit.named} failed to read`, error),
        );
      });
  };

  const currentFarVersion = (): number => options.farVersion?.() ?? 0;

  let lastShown: {
    readonly code: Registry;
    readonly roster: Roster;
    readonly ids: readonly TendyId[];
    readonly roles: readonly RosterEntry["role"][];
    readonly parents: readonly (TendyId | null)[];
    readonly boardsVer: number;
    readonly layoutVer: number;
    readonly descriptionsVer: number;
    readonly settingsVer: number;
    readonly farVer: number;
  } | null = null;

  const maybeShow = (
    code: Registry,
    roster: Roster,
    doc: Doc,
    reload: boolean,
  ): void => {
    const boardsVer = sectionVersion(doc, "boards/");
    const layoutVer = sectionVersion(doc, "board-layout/");
    const descriptionsVer = sectionVersion(doc, "descriptions/");
    const settingsVer = sectionVersion(doc, "settings/");
    const farVer = currentFarVersion();
    if (
      !reload &&
      lastShown !== null &&
      lastShown.code === code &&
      boardsVer !== null &&
      layoutVer !== null &&
      descriptionsVer !== null &&
      settingsVer !== null &&
      lastShown.boardsVer === boardsVer &&
      lastShown.layoutVer === layoutVer &&
      lastShown.descriptionsVer === descriptionsVer &&
      lastShown.settingsVer === settingsVer &&
      lastShown.farVer === farVer
    ) {
      if (lastShown.roster === roster) return;
      if (lastShown.ids.length === roster.entries.length) {
        let same = true;
        for (let i = 0; i < roster.entries.length; i += 1) {
          const entry = roster.entries[i]!;
          if (
            lastShown.ids[i] !== entry.id ||
            lastShown.roles[i] !== entry.role ||
            lastShown.parents[i] !== entry.parent
          ) {
            same = false;
            break;
          }
        }
        if (same) {
          lastShown = { ...lastShown, roster };
          return;
        }
      }
    }
    showing();
    if (
      boardsVer !== null &&
      layoutVer !== null &&
      descriptionsVer !== null &&
      settingsVer !== null
    ) {
      lastShown = {
        code,
        roster,
        ids: roster.entries.map((one) => one.id),
        roles: roster.entries.map((one) => one.role),
        parents: roster.entries.map((one) => one.parent),
        boardsVer,
        layoutVer,
        descriptionsVer,
        settingsVer,
        farVer,
      };
    } else {
      lastShown = null;
    }
  };

  let lastFollow: {
    readonly code: Registry;
    readonly roster: Roster;
    readonly settingsVer: number;
    readonly farVer: number;
    readonly writtenVer: number;
    readonly locked: readonly LockedListener[];
  } | null = null;

  const sameLocked = (
    one: readonly LockedListener[],
    other: readonly LockedListener[],
  ): boolean => {
    if (one === other) return true;
    if (one.length !== other.length) return false;
    for (let i = 0; i < one.length; i += 1) {
      const a = one[i]!;
      const b = other[i]!;
      if (a === b) continue;
      if (!sameJson(a as unknown as Json, b as unknown as Json)) return false;
    }
    return true;
  };

  // Exhaustive classification of RosterEntry fields: adding a field to RosterEntry fails type-checking until it is classified here.
  const FOLLOW_LIVE_FIELDS: Readonly<Record<keyof RosterEntry, boolean>> = {
    id: false,
    name: true,
    role: false,
    parent: false,
    machine: false,
    worktree: true,
    state: false,
    helping: false,
    reach: false,
    kept: false,
    turns: true,
    result: true,
    runsOn: true,
    snooze: false,
    owing: true,
    generation: true,
    stall: true,
  };
  const FOLLOW_CHECKED_KEYS = (
    Object.keys(FOLLOW_LIVE_FIELDS) as (keyof RosterEntry)[]
  ).filter((key) => !FOLLOW_LIVE_FIELDS[key]);

  const sameFollowEntry = (prev: RosterEntry, cur: RosterEntry): boolean => {
    if (prev === cur) return true;
    for (let i = 0; i < FOLLOW_CHECKED_KEYS.length; i += 1) {
      const key = FOLLOW_CHECKED_KEYS[i]!;
      if (key === "state") {
        if (isDraftState(prev.state) !== isDraftState(cur.state)) return false;
        continue;
      }
      const a = prev[key];
      const b = cur[key];
      if (a === b) continue;
      if (!sameJson(a as unknown as Json, b as unknown as Json)) return false;
    }
    return true;
  };

  const follow = (roster: Roster, reload = false): void => {
    if (stopped) return;
    readHeard();
    const code = registry();
    const doc = writer.doc();
    const locked = options.locked?.() ?? [];
    const settingsVer = sectionVersion(doc, "settings/");
    const farVer = currentFarVersion();
    const writtenVer = sectionVersion(doc, "listeners/written/");
    if (
      !reload &&
      lastFollow !== null &&
      lastFollow.code === code &&
      settingsVer !== null &&
      writtenVer !== null &&
      lastFollow.settingsVer === settingsVer &&
      lastFollow.farVer === farVer &&
      lastFollow.writtenVer === writtenVer &&
      sameLocked(lastFollow.locked, locked)
    ) {
      if (lastFollow.roster === roster) {
        maybeShow(code, roster, doc, false);
        return;
      }
      const prevEntries = lastFollow.roster.entries;
      const nextEntries = roster.entries;
      if (prevEntries.length === nextEntries.length) {
        let onlyLiveFieldsChanged = true;
        const updated: RosterEntry[] = [];
        for (let i = 0; i < nextEntries.length; i += 1) {
          const prev = prevEntries[i]!;
          const cur = nextEntries[i]!;
          if (prev === cur) continue;
          if (!sameFollowEntry(prev, cur)) {
            onlyLiveFieldsChanged = false;
            break;
          }
          updated.push(cur);
        }
        if (onlyLiveFieldsChanged) {
          for (let i = 0; i < updated.length; i += 1) {
            const cur = updated[i]!;
            const group = byTendy.get(cur.id);
            if (group === undefined) continue;
            for (let j = 0; j < group.length; j += 1) {
              const unit = group[j]!;
              const nextUnit: Listening = {
                ...unit,
                looker: { ...unit.looker, entry: cur },
              };
              group[j] = nextUnit;
              units.set(nextUnit.key, nextUnit);
            }
          }
          lastFollow = { ...lastFollow, roster };
          maybeShow(code, roster, doc, false);
          return;
        }
      }
    }
    const inUse = new Set(toolkitsPicked(code));
    const entries: RosterEntry[] = [];
    const next: Listening[] = [];
    // All machines contribute publications. Only local members need timers.
    // Resolve inherited settings once per member for both tasks.
    for (const entry of roster.entries) {
      const held = holding.holds(entry);
      for (const id of held.toolkits) inUse.add(id);
      if (!hosts(entry.id) || isDraftState(entry.state)) continue;
      entries.push(entry);
      for (const listener of code.role(entry.role)?.listens ?? [])
        next.push(
          listening(units, entry, { kind: "role", role: entry.role }, listener),
        );
      for (const { toolkit, listener } of held.listens)
        next.push(
          listening(units, entry, { kind: "toolkit", toolkit }, listener),
        );
    }
    const ids = [...inUse];
    if (reload || ids.join(" ") !== publishedFor) rebuild(code, ids);
    const adopted = new Map<PartKey, Json>();
    if (writtenVer !== 0 || locked.length > 0) {
      for (const unit of writtenUnits(doc, entries, isolate, locked, adopted))
        next.push(unit);
    }

    const keys = new Set<string>();
    const fresh: Listening[] = [];
    let unitChanged = false;
    for (const unit of next) {
      keys.add(unit.key);
      const existing = units.get(unit.key);
      if (existing === undefined) {
        fresh.push(unit);
        unitChanged = true;
      } else if (existing !== unit) {
        unitChanged = true;
        if (existing.kind === "listener" && existing.locked !== unit.locked)
          ranShownCache.delete(unit.looker.entry.id);
      }
      units.set(unit.key, unit);
    }
    const gone: Listening[] = [];
    for (const unit of units.values()) {
      if (unit.kind !== "listener") continue;
      if (!keys.has(unit.key)) {
        gone.push(unit);
        drop(unit.key);
        unitChanged = true;
      }
    }
    if (unitChanged) {
      byTendy.clear();
      for (const unit of units.values()) {
        if (unit.kind !== "listener") continue;
        const id = unit.looker.entry.id;
        const group = byTendy.get(id);
        if (group) group.push(unit);
        else byTendy.set(id, [unit]);
      }
      if (fresh.length > 0 || gone.length > 0) {
        for (const unit of fresh) ranShownCache.delete(unit.looker.entry.id);
        for (const unit of gone) ranShownCache.delete(unit.looker.entry.id);
      }
    }
    lastFollow =
      settingsVer !== null && writtenVer !== null
        ? { code, roster, settingsVer, farVer, writtenVer, locked }
        : null;
    if (fresh.length === 0 && gone.length === 0 && adopted.size === 0)
      return maybeShow(code, roster, doc, reload);
    const now = clock.now();
    const firsts = fresh.filter(
      (unit) => typeof doc.part(unit.part) !== "number",
    );
    firsts.forEach((unit) => since.set(unit.key, now));
    if (gone.length) {
      // A shadow and its replacement share a storage path. Until the
      // writer flushes, the old status still belongs to the removed code.
      const removed = new Set(gone.map((unit) => unit.ran));
      for (const unit of fresh)
        if (removed.has(unit.ran)) {
          recent.set(unit.key, { due: null, ran: ranIn(null), landed: null });
          ranShownCache.delete(unit.looker.entry.id);
        }
    }
    const kept = new Set(next.map((unit) => unit.part));
    const change = new Map<PartKey, Json | null>([
      ...gone.flatMap((unit) =>
        kept.has(unit.part)
          ? [[unit.ran, null] as const]
          : [[unit.part, null] as const, [unit.ran, null] as const],
      ),
      ...firsts.map((unit) => [unit.part, now] as const),
      ...retiring(firsts),
    ]);
    if (change.size > 0 || adopted.size > 0)
      void writer
        .commit((doc) => {
          for (const [key, was] of adopted)
            if (doc.part(key) === was) change.set(key, null);
          return change;
        })
        .catch((error: unknown) =>
          report(
            "the listeners of the Tendies on the list could not keep when they started or stopped looking",
            error,
          ),
        );
    fresh.forEach((unit) => arm(unit.key, lastLookOf(unit)));
    maybeShow(code, roster, doc, reload);
  };

  let publishedFor = "";

  const rebuild = (code: Registry, inUse: readonly ToolkitId[]): void => {
    if (stopped) return;
    const publishing = [...units.values()].filter(
      (unit) => unit.kind === "publish",
    );
    publishing.forEach((unit) => drop(unit.key));
    publishedFor = inUse.join(" ");
    const built = publishUnits(code, inUse);
    built.forEach((unit) => units.set(unit.key, unit));
    const names = new Set(built.map((unit) => unit.named));
    const dropped = [...everyone.keys()].filter((name) => !names.has(name));
    dropped.forEach((name) => everyone.delete(name));
    if (dropped.length > 0) touched();
    const now = clock.now();
    built.forEach((unit) => {
      void read(unit, now).catch((error: unknown) =>
        report(`${unit.named} failed to read`, error),
      );
    });
  };

  const reload = (): void => {
    const readings = [...units.values()].filter(
      (unit) => unit.kind === "reading",
    );
    readings.forEach((unit) => drop(unit.key));
    follow(lookup.now(), true);
  };

  follow(lookup.now(), true);
  lookup.watch(follow, life.signal);

  return {
    published: () =>
      [...everyone].flatMap(([name, one]): readonly PublishedLine[] =>
        one.held.read.kind === "failed"
          ? []
          : [{ name, value: one.held.read.value, at: one.held.read.at }],
      ),
    readings: readingsOf,
    ran: (tendy) => {
      const cached = ranShownCache.get(tendy);
      if (cached !== undefined) return cached;
      const list = (byTendy.get(tendy) ?? []).map((unit) =>
        ranShown(unit, ranOf(unit)),
      );
      ranShownCache.set(tendy, list);
      return list;
    },
    written: (tendy) =>
      writtenBy(writer.doc(), tendy).map((source) => {
        const unit = {
          key: writtenKey(
            source,
            writtenForIn(writer.doc(), tendy, source.id),
          )(tendy),
          ran: writtenRanPart(tendy, source.id),
          part: lookPart(tendy, source.id),
        };
        return writtenHeld(
          source,
          checking.get(unit.key) ?? ranOf(unit),
          dueOf(unit),
          automations(tendy) === "on",
        );
      }),
    reload,
    changed: () => follow(lookup.now()),
    boardsChanged: () => {
      lastShown = null;
      showing();
    },
    stored,
    again,
    readShown: (source) =>
      readEach(
        [...units.values()].filter(
          (unit): unit is GardenReading =>
            unit.kind === "reading" && unit.named === source,
        ),
      ),
    stop: () => {
      if (stopped) return;
      stopped = true;
      forgetCutLooks();
      life.abort();
      timers.forEach((cancel) => cancel());
      timers.clear();
    },
  };
};
