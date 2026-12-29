import {
  decodedOr,
  sameCredential,
  isRecord,
  keptModels,
  type At,
  type Json,
  type KeptModels,
  type ModelOffer,
  type ProgramName,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { ProgramEntry } from "../../../../packages/programs/src/entries";
import type {
  Credential,
  ModelsAnswer,
} from "../../../../packages/programs/src/index";
import {
  nowAt,
  thrownWords,
  type Clock,
  type MachineId,
} from "../../../../packages/world/src/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import { directKeysUnder, type PartKey, type Writer } from "../state/index";
import { singleFlight } from "../scope/serial";

export const ANSWERED_AGAIN_MS = 60 * 60_000;

export const FAILED_AGAIN_MS = 60_000;

export type { KeptModels };

export type CatalogEntry = ProgramEntry & {
  readonly credential?: Credential;
  readonly instance?: string;
};

export type CatalogsOptions = {
  readonly writer: Writer;
  readonly clock: Clock;
  readonly machine: MachineId;
  readonly gardens: () => readonly TendyId[];
  readonly entries: (garden: TendyId) => readonly CatalogEntry[];
  readonly ask: (
    entry: CatalogEntry,
    signal: AbortSignal,
  ) => Promise<ModelsAnswer>;
  readonly report: Report;
  readonly updated?: () => void;
};

export type Listing = {
  readonly program: ProgramName;
  readonly models: readonly ModelOffer[];
};

export type AskedAgain =
  | { readonly kind: "answered"; readonly answer: ModelsAnswer }
  | { readonly kind: "unasked"; readonly why: string };

export type Catalogs = {
  kept(
    garden: TendyId,
    program: ProgramName,
    credential?: Credential,
  ): KeptModels | null;
  listings(garden: TendyId): readonly Listing[];
  again(garden: TendyId, program: ProgramName): Promise<AskedAgain>;
  heard(): void;
  start(): void;
  stop(): Promise<void>;
};

const SCOPE = "catalogs";

const keyOf = (entry: CatalogEntry): string =>
  new Bun.CryptoHasher("sha256")
    .update(
      JSON.stringify([
        entry.kind,
        entry.machine,
        entry.executable,
        ...(entry.credential
          ? [entry.name, entry.credential, entry.instance ?? null]
          : []),
      ]),
    )
    .digest("hex");

const partOf = (key: string): PartKey => partKey([SCOPE, key]);

const keptAfter = (
  before: KeptModels | null,
  answer: ModelsAnswer,
  stamp: At,
): KeptModels => {
  if (answer.kind === "listed")
    return { listed: { models: answer.models, at: stamp }, failed: null };
  return {
    listed: before?.listed ?? null,
    failed: { why: answer.why, at: stamp },
  };
};

const jsonOf = (kept: KeptModels): Json =>
  JSON.parse(JSON.stringify(kept)) as Json;

// Only the decoded copy is shared. Freeze it down to each offer's efforts and price.
const freezeAnswer = (value: Json): void => {
  if (value === null || typeof value !== "object") return;
  for (const field of Object.values(value)) freezeAnswer(field);
  Object.freeze(value);
};

type Watch = { timer: unknown };

const unasked = (why: string): AskedAgain => ({ kind: "unasked", why });

const byKey = (
  entries: readonly CatalogEntry[],
): ReadonlyMap<string, CatalogEntry> => {
  const keyed = new Map<string, CatalogEntry>();
  for (const entry of entries) {
    const key = keyOf(entry);
    if (!keyed.has(key)) keyed.set(key, entry);
  }
  return keyed;
};

export const catalogs = (options: CatalogsOptions): Catalogs => {
  const { writer, clock, report } = options;
  const life = new AbortController();
  const watches = new Map<string, Watch>();
  const flying = singleFlight<Watch, ModelsAnswer>();
  let started = false;
  let listed: ReadonlyMap<string, CatalogEntry> = new Map();
  let active: ReadonlyMap<string, CatalogEntry> = new Map();

  // The writer replaces a changed part and preserves all untouched parts.
  const decoded = new WeakMap<object, KeptModels | null>();
  const read = (key: string): KeptModels | null => {
    const part = writer.doc().part(partOf(key));
    if (!isRecord(part)) return null;
    const known = decoded.get(part);
    if (known !== undefined) return known;
    const models = decodedOr(keptModels, part, null);
    freezeAnswer(models);
    decoded.set(part, models);
    return models;
  };

  const kept = async (key: string, answer: ModelsAnswer): Promise<void> => {
    const stamp = nowAt(clock);
    await writer.commit(
      (doc) =>
        new Map([
          [
            partOf(key),
            jsonOf(
              keptAfter(
                decodedOr(keptModels, doc.part(partOf(key)), null),
                answer,
                stamp,
              ),
            ),
          ],
        ]),
    );
  };

  const later = (key: string, watch: Watch, delayMs: number): void => {
    watch.timer = clock.setTimeout(() => {
      watch.timer = null;
      const entry = active.get(key);
      if (entry === undefined) watches.delete(key);
      else asked(key, entry, watch);
    }, delayMs);
  };

  const handled = async (
    key: string,
    entry: CatalogEntry,
    watch: Watch,
  ): Promise<ModelsAnswer> => {
    const answer = await options.ask(entry, life.signal);
    if (life.signal.aborted) return answer;
    if (listed.has(key)) {
      await kept(key, answer).catch((error: unknown) =>
        report(`keeping the models of ${entry.name}`, error),
      );
      if (!life.signal.aborted) options.updated?.();
    }
    if (life.signal.aborted) return answer;
    if (active.has(key) && watches.get(key) === watch)
      later(
        key,
        watch,
        answer.kind === "listed" ? ANSWERED_AGAIN_MS : FAILED_AGAIN_MS,
      );
    else if (watches.get(key) === watch) watches.delete(key);
    return answer;
  };

  const asked = (
    key: string,
    entry: CatalogEntry,
    watch: Watch,
  ): Promise<ModelsAnswer> =>
    flying.run(watch, () => {
      if (watch.timer !== null) clock.clearTimeout(watch.timer);
      watch.timer = null;
      return handled(key, entry, watch).catch(
        (error: unknown): ModelsAnswer => {
          report(`asking ${entry.name} for its models`, error);
          return {
            kind: "unavailable",
            why: `asking ${entry.name} for its models broke: ${thrownWords(error)}`,
          };
        },
      );
    });

  const removed = async (): Promise<void> => {
    const prefix = `${SCOPE}/`;
    const gone = directKeysUnder(writer.doc(), prefix).filter(
      (part) => !listed.has(part.slice(prefix.length)),
    );
    if (gone.length === 0) return;
    await writer.commit(() => new Map(gone.map((part) => [part, null])));
  };

  const refresh = (): void => {
    const here = options
      .gardens()
      .flatMap((garden) => options.entries(garden))
      .filter((entry) => entry.machine === options.machine);
    listed = byKey(here);
    active = byKey(here.filter((entry) => entry.on));
    void removed().catch((error: unknown) =>
      report("removing the models of programs no garden lists", error),
    );
    for (const [key, watch] of watches) {
      if (!active.has(key) && !flying.pending.has(watch)) {
        clock.clearTimeout(watch.timer);
        watches.delete(key);
      }
    }
    for (const [key, entry] of active) {
      if (!watches.has(key)) {
        const watch: Watch = { timer: null };
        watches.set(key, watch);
        asked(key, entry, watch);
      }
    }
  };

  return {
    kept: (garden, program, credential = { kind: "own" }) => {
      const entry =
        options
          .entries(garden)
          .find(
            (one) =>
              one.name === program &&
              sameCredential(one.credential ?? { kind: "own" }, credential),
          ) ?? null;
      return entry === null ? null : read(keyOf(entry));
    },
    listings: (garden) =>
      options
        .entries(garden)
        .filter(
          (entry) =>
            !entry.credential && entry.machine === options.machine && entry.on,
        )
        .flatMap((entry) => {
          const last = read(keyOf(entry));
          return last === null || last.failed !== null || last.listed === null
            ? []
            : [{ program: entry.name, models: last.listed.models }];
        }),
    again: async (garden, program) => {
      if (!started || life.signal.aborted)
        return unasked(
          "this machine's daemon is not asking programs for their models right now",
        );
      const entry =
        options
          .entries(garden)
          .find(
            (one) => one.name === program && one.machine === options.machine,
          ) ?? null;
      if (entry === null)
        return unasked(
          `this machine runs no program ${program} for this garden`,
        );
      if (!entry.on) return unasked(`${program} is switched off`);
      refresh();
      const key = keyOf(entry);
      const watch = watches.get(key) ?? null;
      if (watch === null)
        return unasked(`no garden lists ${program} on this machine`);
      const connected = [...active.entries()].filter(
        ([, other]) => other.credential && other.name === program,
      );
      const [answer] = await Promise.all([
        asked(key, entry, watch),
        ...connected.map(([id, other]) => asked(id, other, watches.get(id)!)),
      ]);
      return { kind: "answered", answer };
    },
    heard: () => {
      if (started && !life.signal.aborted) refresh();
    },
    start: () => {
      if (started || life.signal.aborted) return;
      started = true;
      refresh();
    },
    stop: async () => {
      life.abort();
      for (const watch of watches.values()) clock.clearTimeout(watch.timer);
      watches.clear();
      await Promise.all(flying.pending.values());
    },
  };
};
