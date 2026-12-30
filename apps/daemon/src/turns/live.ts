import {
  grownInto,
  LIVE_PREVIEW_BYTES,
  type QueuedSay,
  type LiveChange,
  type LiveLine,
  type OpenItem,
  type Since,
  type TendyId,
  type TranscriptPage,
} from "../../../../packages/protocol/src/index";
import type { Ids } from "../../../../packages/world/src/index";

export const LIVE_KEPT = 512;

export type LiveHub = {
  told(tendy: TendyId, changes: readonly LiveChange[]): void;
  reset(tendy: TendyId, queue: "keepsQueue" | "clearsQueue"): void;
  forget(tendy: TendyId): void;
  next(
    tendy: TendyId,
    since: Since | null,
    page: () => Promise<TranscriptPage>,
    signal: AbortSignal,
  ): Promise<readonly LiveLine[]>;
  lines(
    tendy: TendyId,
    since: Since | null,
    page: () => Promise<TranscriptPage>,
    signal: AbortSignal,
  ): AsyncIterable<LiveLine>;
};

export type LiveNext = (
  since: Since | null,
  signal: AbortSignal,
) => Promise<readonly LiveLine[]>;

const movedOn = (was: Since | null, line: LiveLine): Since | null => {
  if (line.kind === "stand") return { epoch: line.epoch, n: line.n };
  if (was === null) return null;
  return { epoch: was.epoch, n: line.n };
};

export const sinceAfter = (
  lines: readonly LiveLine[],
  at: Since | null,
): Since | null => lines.reduce(movedOn, at);

export async function* followed(
  next: LiveNext,
  since: Since | null,
  signal: AbortSignal,
): AsyncGenerator<LiveLine> {
  let at = since;
  while (!signal.aborted) {
    const got = await next(at, signal);
    yield* got;
    at = sinceAfter(got, at);
  }
}

type Numbered = { readonly n: number; readonly change: LiveChange };

type Line = {
  epoch: string;
  n: number;
  readonly open: Map<string, OpenItem>;
  queued: readonly QueuedSay[];
  kept: Numbered[];
  readonly wakes: Set<() => void>;
};

const encoder = new TextEncoder();

const fits = (change: LiveChange): LiveChange =>
  change.kind === "grew" &&
  encoder.encode(JSON.stringify(change)).length > LIVE_PREVIEW_BYTES
    ? { kind: "interrupted" }
    : change;

const applied = (line: Line, change: LiveChange): void => {
  const open = line.open;
  if (change.kind === "queued") line.queued = change.queued;
  if (change.kind === "opened") open.set(change.open.item, change.open);
  if (change.kind === "closed") open.delete(change.item);
  const was = change.kind === "grew" ? open.get(change.item) : undefined;
  if (change.kind === "grew" && was !== undefined)
    open.set(change.item, grownInto(was, change.grown));
};

const woken = (line: Line, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const wake = (): void => {
      line.wakes.delete(wake);
      signal.removeEventListener("abort", wake);
      resolve();
    };
    line.wakes.add(wake);
    signal.addEventListener("abort", wake, { once: true });
  });

const wakeAll = (line: Line): void => {
  for (const wake of [...line.wakes]) wake();
};

const standing = (line: Line, at: Since | null): boolean => {
  if (at === null || at.epoch !== line.epoch || at.n > line.n) return true;
  const first = line.kept[0]?.n ?? line.n + 1;
  return at.n + 1 < first;
};

export const liveHub = (ids: Ids): LiveHub => {
  const lines = new Map<TendyId, Line>();

  const of = (tendy: TendyId): Line => {
    const found = lines.get(tendy);
    if (found !== undefined) return found;
    const made: Line = {
      epoch: ids.mint(),
      n: 0,
      open: new Map(),
      queued: [],
      kept: [],
      wakes: new Set(),
    };
    lines.set(tendy, made);
    return made;
  };

  const told = (tendy: TendyId, changes: readonly LiveChange[]): void => {
    if (changes.length === 0) return;
    const line = of(tendy);
    for (const change of changes) {
      applied(line, change);
      line.n += 1;
      line.kept.push({ n: line.n, change: fits(change) });
    }
    if (line.kept.length > LIVE_KEPT) line.kept = line.kept.slice(-LIVE_KEPT);
    wakeAll(line);
  };

  const reset: LiveHub["reset"] = (tendy, queue) => {
    const line = of(tendy);
    line.epoch = ids.mint();
    line.n = 0;
    line.open.clear();
    if (queue === "clearsQueue") line.queued = [];
    line.kept = [];
    wakeAll(line);
  };

  const forget = (tendy: TendyId): void => {
    const line = lines.get(tendy);
    if (line === undefined) return;
    lines.delete(tendy);
    line.open.clear();
    line.queued = [];
    line.kept = [];
    wakeAll(line);
  };

  const next = async (
    tendy: TendyId,
    since: Since | null,
    page: () => Promise<TranscriptPage>,
    signal: AbortSignal,
  ): Promise<readonly LiveLine[]> => {
    const line = of(tendy);
    if (signal.aborted) return [];
    if (since === null || standing(line, since)) {
      const stand = {
        epoch: line.epoch,
        n: line.n,
        open: [...line.open.values()],
        queued: line.queued,
      };
      return [
        {
          kind: "stand",
          epoch: stand.epoch,
          n: stand.n,
          page: await page(),
          open: stand.open,
          queued: stand.queued,
        },
      ];
    }
    const after = line.kept.filter((numbered) => numbered.n > since.n);
    if (after.length > 0)
      return after.map((numbered) => ({
        kind: "change",
        n: numbered.n,
        change: numbered.change,
      }));
    await woken(line, signal);
    return next(tendy, since, page, signal);
  };

  return {
    told,
    reset,
    forget,
    next,
    lines: (tendy, since, page, signal) =>
      followed((at, asked) => next(tendy, at, page, asked), since, signal),
  };
};
