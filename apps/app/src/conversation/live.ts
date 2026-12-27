import {
  isRefused,
  isWaits,
  type Client,
} from "../../../../packages/client/src/index";
import {
  grownInto,
  type Cursor,
  type Grown,
  type LiveChange,
  type LiveLine,
  type OpenItem,
  type QueuedSay,
  type Since,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import { history, HISTORY_BYTES, type Merged } from "./history";
import type { Transcript } from "./transcript";

export const REDIAL_MS: readonly number[] = [
  250, 500, 1_000, 2_000, 4_000, 8_000, 15_000,
];
export const LOST_AFTER_MS = 2 * 60_000;
export const PAINT_BYTES = 512 * 1024;
export const PAINT_TOOLS = 128;

export type HistoryView = {
  readonly earlier: boolean;
  readonly gaps: readonly number[];
  readonly loading: boolean;
  readonly note: string | null;
};

export const CHANGED_WORDS =
  "The conversation changed while earlier messages were loading.";

export const NO_HISTORY: HistoryView = {
  earlier: false,
  gaps: [],
  loading: false,
  note: null,
};

export type LiveView = {
  readonly transcript: Transcript;
  readonly history: HistoryView;
  readonly open: readonly OpenItem[];
  readonly queued: readonly QueuedSay[];
  readonly interrupted: boolean;
  readonly lost: boolean;
  readonly epoch: string | null;
};

/** Text grew in an item already open, or something else changed. */
export type Told = "words" | "more";

export type Live = {
  readonly view: () => LiveView;
  readonly heard: (listener: (told: Told) => void) => () => void;
  readonly redial: () => void;
  /** Dials now if it was waiting to dial again; a line on its way is left alone. */
  readonly wake: () => void;
  readonly earlier: () => Promise<void>;
  readonly read: (at: Cursor) => Promise<void>;
  readonly pin: (seen: readonly number[]) => void;
  readonly stop: () => void;
};

export type Timers = Pick<Clock, "setTimeout" | "clearTimeout">;

const encoder = new TextEncoder();

const sizeOf = (value: OpenItem | string): number =>
  encoder.encode(JSON.stringify(value)).length;

const growsText = (change: LiveChange): boolean =>
  change.kind === "grew" && "text" in change.grown;

const redialAfter = (failures: number): number =>
  REDIAL_MS[Math.min(failures - 1, REDIAL_MS.length - 1)]!;

export const following = (
  client: Client,
  tendy: TendyId,
  timers: Timers,
): Live => {
  const listeners = new Set<(told: Told) => void>();
  const open = new Map<string, OpenItem>();
  const sizes = new Map<string, number>();
  const held = history(HISTORY_BYTES);
  let standing = false;
  let loading = false;
  let note: string | null = null;
  let why: string | null = null;
  let at: Since | null = null;
  let interrupted = false;
  let queued: readonly QueuedSay[] = [];
  let lost = false;
  let failures = 0;
  let away = 0;
  let dialing: AbortController | null = null;
  let waiting: unknown = null;
  let stopped = false;
  let shown: LiveView = {
    transcript: { kind: "reading" },
    history: NO_HISTORY,
    open: [],
    queued: [],
    interrupted: false,
    lost: false,
    epoch: null,
  };

  const transcriptOf = (): Transcript => {
    if (standing) return { kind: "read", rows: held.rows() };
    return why === null ? { kind: "reading" } : { kind: "refused", why };
  };

  const historyOf = (): HistoryView => {
    const navigation = held.navigation();
    return {
      earlier: standing && navigation.earlier !== null,
      gaps: standing ? navigation.gaps : [],
      loading,
      note,
    };
  };

  const kept = (merged: Merged): void => {
    if (merged.kind === "full") note = merged.why;
  };

  const publish = (told: Told): void => {
    shown = {
      transcript: transcriptOf(),
      history: historyOf(),
      open: [...open.values()],
      queued,
      interrupted,
      lost,
      epoch: at?.epoch ?? null,
    };
    for (const listener of listeners) listener(told);
  };

  const dropOpen = (): void => {
    open.clear();
    sizes.clear();
  };

  const interrupt = (): void => {
    dropOpen();
    interrupted = true;
  };

  const spent = (): number =>
    [...sizes.values()].reduce((total, size) => total + size, 0);

  const hold = (item: OpenItem, grown?: Grown): void => {
    const was = sizes.get(item.item) ?? 0;
    // Appending words adds only the bytes between their JSON quotes. A leading
    // low surrogate can pair with an earlier high surrogate, changing its encoding.
    const size =
      item.kind !== "tool" &&
      grown?.kind === "words" &&
      !/^[\udc00-\udfff]/u.test(grown.text)
        ? was + sizeOf(grown.text) - 2
        : sizeOf(item);
    if (spent() - was + size > PAINT_BYTES) return interrupt();
    open.set(item.item, item);
    sizes.set(item.item, size);
  };

  const tools = (): number =>
    [...open.values()].filter((item) => item.kind === "tool").length;

  const opened = (item: OpenItem): void => {
    if (item.kind === "tool" && tools() >= PAINT_TOOLS) return interrupt();
    // A fresh reply can stream independently of a preview that was cut off.
    if (item.kind === "message") interrupted = false;
    if (!interrupted) hold(item);
  };

  const changed = (change: LiveChange): void => {
    if (change.kind === "row") {
      kept(held.merge([change.row], "newest"));
      if (change.row.row.kind === "agent") interrupted = false;
    }
    if (change.kind === "closed") {
      open.delete(change.item);
      sizes.delete(change.item);
    }
    if (change.kind === "interrupted") interrupt();
    if (change.kind === "queued") queued = change.queued;
    if (change.kind === "opened") opened(change.open);
    const was = change.kind === "grew" ? open.get(change.item) : undefined;
    if (change.kind === "grew" && was !== undefined)
      hold(grownInto(was, change.grown), change.grown);
  };

  const stood = (line: Extract<LiveLine, { readonly kind: "stand" }>): void => {
    if (at === null || at.epoch !== line.epoch) held.clear();
    kept(held.merge(line.page.rows, "newest"));
    standing = true;
    why = null;
    dropOpen();
    interrupted = false;
    for (const item of line.open) opened(item);
    queued = line.queued;
    lost = false;
    failures = 0;
    away = 0;
    at = { epoch: line.epoch, n: line.n };
  };

  const dial = (since: Since | null): void => {
    dialing?.abort();
    const mine = new AbortController();
    dialing = mine;
    const heard = (line: LiveLine): void => {
      if (dialing !== mine) return;
      if (line.kind === "stand") {
        stood(line);
        return publish("more");
      }
      if (at === null || line.n !== at.n + 1) return dial(null);
      at = { epoch: at.epoch, n: line.n };
      const cut = interrupted;
      changed(line.change);
      publish(interrupted === cut && growsText(line.change) ? "words" : "more");
    };
    const ended = (error: unknown): void => {
      if (dialing !== mine || stopped) return;
      dialing = null;
      failures += 1;
      if (away >= LOST_AFTER_MS) lost = true;
      const delay = redialAfter(failures);
      away += delay;
      if (!standing)
        why =
          error instanceof Error ? error.message : "the line of changes ended";
      waiting = timers.setTimeout(() => {
        waiting = null;
        dial(at);
      }, delay);
      publish("more");
    };
    // A resumed line with nothing new says nothing, so a lost one asks where it stands.
    const from = lost ? null : since;
    client.live({ tendy, since: from }, mine.signal, heard).then(
      () => ended(null),
      (error: unknown) => ended(error),
    );
  };

  const ask = async (cursor: Cursor): Promise<void> => {
    const asked = at;
    if (loading || stopped || asked === null) return;
    loading = true;
    note = null;
    publish("more");
    await client
      .call("tendies.transcript", { tendy, at: cursor })
      .then((called) => {
        loading = false;
        if (at === null || at.epoch !== asked.epoch) note = CHANGED_WORDS;
        else if (isRefused(called))
          note = `Earlier messages could not be read: ${called.why}`;
        else if (isWaits(called))
          note = `Earlier messages wait for the link to ${called.machine}.`;
        else kept(held.merge(called.rows, "asked"));
        publish("more");
      });
  };

  const redial = (): void => {
    if (stopped) return;
    if (waiting !== null) timers.clearTimeout(waiting);
    waiting = null;
    dial(at);
  };

  dial(null);

  return {
    view: () => shown,
    heard: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    redial,
    wake: () => {
      if (waiting !== null) redial();
    },
    earlier: async () => {
      const cursor = held.navigation().earlier;
      if (cursor !== null) await ask(cursor);
    },
    read: ask,
    pin: (seen) => held.pin(seen),
    stop: () => {
      stopped = true;
      if (waiting !== null) timers.clearTimeout(waiting);
      waiting = null;
      dialing?.abort();
      dialing = null;
    },
  };
};
