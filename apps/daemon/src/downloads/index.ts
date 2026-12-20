import {
  decodeWith,
  download as downloadCodec,
  GIVE_MOST_BYTES,
  PIECE_BYTES,
  type Download,
  type Given,
  type GivenListing,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  command,
  nowAt,
  sleep,
  succeeded,
  thrownWords,
  type World,
} from "../../../../packages/world/src/index";
import { FREE_FLOOR_BYTES } from "../attached/index";
import type { Entry } from "../diagnostics/index";
import type { PartKey, Writer } from "../state/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";

export const GIVEN_WAIT_MS = 20_000;
export const RETRY_DELAYS_MS: readonly number[] = [1_000, 4_000, 15_000];
export const REWATCH_MS = 30_000;
const WATCH_FAILED_MS = 5_000;
const WATCH_FAILED_MOST_MS = 300_000;
const XATTR = "/usr/bin/xattr";
const PREFIX = "downloads";

export const STOPPED_BEFORE = "Tend stopped before this download finished.";

const watchDelayOf = (failures: number): number =>
  Math.min(WATCH_FAILED_MS * 2 ** (failures - 1), WATCH_FAILED_MOST_MS);

export type Source = {
  given(after: number, signal: AbortSignal): Promise<GivenListing>;
  fetch(
    file: Given,
    into: string,
    progress: (doneBytes: number) => void,
    signal: AbortSignal,
  ): Promise<void>;
  back(signal: AbortSignal): Promise<void>;
};

export type Sources = {
  machines(): readonly string[];
  of(machine: string): Source | null;
};

export type Asking = {
  given(
    machine: string,
    after: number,
    waitMs: number,
    signal: AbortSignal,
  ): Promise<GivenListing>;
  read(
    machine: string,
    id: string,
    offset: number,
    length: number,
    signal: AbortSignal,
  ): Promise<string>;
  back(machine: string, signal: AbortSignal): Promise<void>;
};

export type Own = (
  what: string,
  work: (signal: AbortSignal) => Promise<void>,
) => void;

export type Changed =
  | { readonly kind: "download"; readonly download: Download }
  | { readonly kind: "refused"; readonly why: string };

export type Downloads = {
  list(): readonly Download[];
  retry(id: string): Promise<Changed>;
  again(id: string): Promise<Changed>;
  start(): Promise<void>;
};

export type DownloadsOptions = {
  readonly world: Pick<World, "files" | "clock" | "ids" | "processes">;
  readonly writer: Writer;
  readonly root: string;
  readonly sources: Sources;
  readonly own: Own;
  readonly log: (entry: Entry) => void;
  readonly report: Report;
  readonly touched: () => void;
  readonly rewatch: (signal: AbortSignal) => Promise<unknown>;
};

export const safeName = (word: string): string | null => {
  const safe = word.replace(/[/\\\0:]/g, "_").trim();
  return safe === "" || safe === "." || safe === ".." ? null : safe;
};

export const nameAt = (name: string, attempt: number): string => {
  if (attempt === 1) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot <= 0 ? name : name.slice(0, dot);
  const extension = dot <= 0 ? "" : name.slice(dot);
  return `${stem} (${attempt})${extension}`;
};

export const whenEnded = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", () => resolve(), { once: true });
  });

const piecesOf = (data: string): Uint8Array =>
  new Uint8Array(Buffer.from(data, "base64"));

export const remoteSource = (
  machine: string,
  asking: Asking,
  files: World["files"],
): Source => ({
  given: (after, signal) => asking.given(machine, after, GIVEN_WAIT_MS, signal),
  fetch: async (file, into, progress, signal) => {
    await files.writePrivate(into, new Uint8Array());
    let offset = 0;
    while (offset < file.bytes) {
      const bytes = piecesOf(
        await asking.read(machine, file.id, offset, PIECE_BYTES, signal),
      );
      if (bytes.byteLength === 0)
        throw new Error(
          `${machine} answered no bytes at offset ${offset} of ${file.name}.`,
        );
      if (offset + bytes.byteLength > file.bytes)
        throw new Error(
          `${machine} sent more of ${file.name} than its ${file.bytes} bytes.`,
        );
      await files.appendPrivate(into, bytes);
      offset += bytes.byteLength;
      progress(offset);
    }
  },
  back: (signal) => asking.back(machine, signal),
});

export type Kept = {
  waitFor(
    after: number,
    waitMs: number,
    signal: AbortSignal,
  ): Promise<GivenListing>;
  pathOf(id: string): string | null;
};

export const localSource = (kept: Kept, files: World["files"]): Source => ({
  given: (after, signal) => kept.waitFor(after, GIVEN_WAIT_MS, signal),
  fetch: async (file, into, progress) => {
    const from = kept.pathOf(file.id);
    if (from === null)
      throw new Error(
        `${file.name} is no longer kept: its Tendy was forgotten.`,
      );
    const copied = await files.copyPrivate(from, into, GIVE_MOST_BYTES);
    if (copied.kind === "over" || copied.bytes !== file.bytes)
      throw new Error(
        `${file.name} is no longer the ${file.bytes} bytes it was given as.`,
      );
    progress(copied.bytes);
  },
  back: whenEnded,
});

const marker =
  (world: Pick<World, "files" | "processes">) =>
  async (path: string, from: string, at: number): Promise<void> => {
    if ((await world.files.kind(XATTR)).kind === "missing") return;
    const stamp = Math.floor(at / 1000).toString(16);
    const marked = await world.processes.run(
      command(
        XATTR,
        ["-w", "com.apple.quarantine", `0081;${stamp};Tend;${from}`, path],
        "/",
      ),
      null,
    );
    if (!succeeded(marked))
      throw new Error(
        `Tend could not mark the file as downloaded from ${from}, so it does not show it: ${new TextDecoder().decode(marked.stderr).trim() || "xattr failed"}`,
      );
  };

const keyOf = (id: string): PartKey => partKey([PREFIX, id]);

const within = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder}/`);

const fileOf = (record: Download): Given => ({
  id: record.give,
  name: record.name,
  bytes: record.bytes,
  tendy: record.tendy,
  named: record.named,
  label: record.label,
  at: record.at,
});

type Common = Omit<Download, "kind" | "doneBytes" | "path" | "cause">;

const commonOf = (record: Download): Common => ({
  id: record.id,
  give: record.give,
  machine: record.machine,
  tendy: record.tendy,
  named: record.named,
  name: record.name,
  label: record.label,
  bytes: record.bytes,
  at: record.at,
});

const downloading = (record: Download, doneBytes: number): Download => ({
  ...commonOf(record),
  kind: "downloading",
  doneBytes,
});

const failed = (record: Download, cause: string): Download => ({
  ...commonOf(record),
  kind: "failed",
  cause,
});

export const downloads = (options: DownloadsOptions): Downloads => {
  const { world, writer, root, sources, own, log, report, touched, rewatch } =
    options;
  const { files, clock, ids } = world;
  const mark = marker(world);
  const records = new Map<string, Download>();
  const transfers = new Map<string, AbortController>();
  const watchers = new Map<string, AbortController>();

  const persist = (record: Download, gone: boolean): Promise<void> =>
    writer
      .commit(
        () =>
          new Map<PartKey, Json | null>([
            [keyOf(record.id), gone ? null : record],
          ]),
      )
      .then(
        () => touched(),
        (error: unknown) =>
          report("the downloads list could not be kept", error),
      );

  const set = (record: Download): Download => {
    records.set(record.id, record);
    return record;
  };

  const progress = (id: string, doneBytes: number): void => {
    const held = records.get(id);
    if (held !== undefined && held.kind === "downloading")
      set(downloading(held, doneBytes));
  };

  const backOf = (machine: string, signal: AbortSignal): Promise<void> =>
    sources.of(machine)?.back(signal) ?? whenEnded(signal);

  const sourceOf = (machine: string): Source => {
    const source = sources.of(machine);
    if (source === null)
      throw new Error(
        `${machine} is out of reach; Tend tries again when it is back.`,
      );
    return source;
  };

  const landing = async (record: Download): Promise<string> => {
    const folderName = safeName(record.named);
    const name = safeName(record.name);
    if (folderName === null)
      throw new Error(
        `Tend will not save into a folder named ${JSON.stringify(record.named)}: the name leaves nothing once made safe.`,
      );
    if (name === null)
      throw new Error(
        `Tend will not save a file named ${JSON.stringify(record.name)}: the name leaves nothing once made safe.`,
      );
    const folder = `${root}/${folderName}`;
    if ((await files.kind(folder)).kind === "missing")
      await files.createDirAll(folder);
    const real = await files.canonicalize(folder);
    const top = await files.canonicalize(root);
    if (real === top || !within(real, top))
      throw new Error(
        `Tend will not save ${name}: ${folder} leads outside Downloads/Tend.`,
      );
    return folder;
  };

  const transferOnce = async (
    record: Download,
    signal: AbortSignal,
  ): Promise<void> => {
    const folder = await landing(record);
    const name = safeName(record.name) ?? record.name;
    if (record.bytes > GIVE_MOST_BYTES)
      throw new Error(
        `${record.machine} lists ${name} as ${record.bytes} bytes, over the 1 GB a given file can be.`,
      );
    if ((await files.free(folder)) - record.bytes < FREE_FLOOR_BYTES)
      throw new Error(
        `This machine is too low on free storage to download ${name}: free some space, then press Retry.`,
      );
    const part = `${folder}/.${name}.${record.id}.tend-part`;
    await files.remove(part);
    try {
      await sourceOf(record.machine).fetch(
        fileOf(record),
        part,
        (doneBytes) => progress(record.id, doneBytes),
        signal,
      );
      if (signal.aborted) return;
      await mark(
        part,
        `${record.machine} ${record.named}`.replace(/[;\0\r\n]/g, " "),
        clock.now(),
      );
      let attempt = 1;
      let placed = false;
      while (!placed) {
        const path = `${folder}/${nameAt(name, attempt)}`;
        placed = (await files.placeNew(part, path)).kind === "placed";
        if (placed) set({ ...commonOf(record), kind: "done", path });
        attempt += 1;
      }
    } finally {
      await files.remove(part);
    }
  };

  const transfer = async (
    record: Download,
    signal: AbortSignal,
  ): Promise<void> => {
    let attempt = 0;
    let settled = false;
    while (!settled) {
      try {
        await transferOnce(record, signal);
        settled = true;
      } catch (error) {
        if (signal.aborted || !records.has(record.id)) return;
        if (attempt >= RETRY_DELAYS_MS.length) {
          set(failed(record, thrownWords(error)));
          settled = true;
        } else {
          set(downloading(record, 0));
          await sleep(clock, RETRY_DELAYS_MS[attempt]!, signal).catch(
            () => undefined,
          );
          if (signal.aborted) return;
          attempt += 1;
        }
      }
    }
    transfers.delete(record.id);
    const now = records.get(record.id);
    if (now !== undefined) await persist(now, false);
  };

  const begin = (record: Download): void => {
    const stop = new AbortController();
    transfers.set(record.id, stop);
    own(`downloading ${record.name}`, (signal) =>
      transfer(record, AbortSignal.any([signal, stop.signal])),
    );
  };

  const reconcile = async (
    machine: string,
    listing: GivenListing,
  ): Promise<void> => {
    const given = new Set(listing.files.map((file) => file.id));
    const known = new Set(
      [...records.values()]
        .filter((record) => record.machine === machine)
        .map((record) => record.give),
    );
    const gone = [...records.values()].filter(
      (record) => record.machine === machine && !given.has(record.give),
    );
    for (const record of gone) {
      transfers.get(record.id)?.abort();
      transfers.delete(record.id);
      records.delete(record.id);
      await persist(record, true);
    }
    for (const file of listing.files.filter((one) => !known.has(one.id))) {
      const record = set({
        kind: "downloading",
        id: ids.mint(),
        give: file.id,
        machine,
        tendy: file.tendy,
        named: file.named,
        name: file.name,
        label: file.label,
        bytes: file.bytes,
        doneBytes: 0,
        at: nowAt(clock),
      });
      await persist(record, false);
      begin(record);
    }
  };

  const watch = async (machine: string, signal: AbortSignal): Promise<void> => {
    let after = -1;
    let failures = 0;
    let reason: string | null = null;
    while (!signal.aborted) {
      try {
        const listing = await sourceOf(machine).given(after, signal);
        if (reason !== null)
          log({
            kind: "downloads",
            reason: "reached",
            subject: machine,
            words: `Tend reads the files ${machine} gives again.`,
          });
        failures = 0;
        reason = null;
        after = listing.revision;
        await reconcile(machine, listing);
      } catch (error) {
        if (signal.aborted) return;
        const now = thrownWords(error).replace(/\.$/, "");
        if (now !== reason)
          log({
            kind: "downloads",
            reason: "unreachable",
            subject: machine,
            words: `Tend cannot read the files ${machine} gives: ${now}; it retries with backoff.`,
          });
        reason = now;
        failures += 1;
        const woken = new AbortController();
        const either = AbortSignal.any([signal, woken.signal]);
        await Promise.race([
          sleep(clock, watchDelayOf(failures), either).catch(() => undefined),
          backOf(machine, either),
        ]);
        woken.abort();
      }
    }
  };

  const syncWatchers = (): void => {
    const machines = new Set(sources.machines());
    for (const [machine, stop] of [...watchers]) {
      if (!machines.has(machine)) {
        stop.abort();
        watchers.delete(machine);
      }
    }
    for (const machine of [...machines].filter((one) => !watchers.has(one))) {
      const stop = new AbortController();
      watchers.set(machine, stop);
      own(`reading the files ${machine} gives`, (signal) =>
        watch(machine, AbortSignal.any([signal, stop.signal])),
      );
    }
  };

  const supervise = async (signal: AbortSignal): Promise<void> => {
    while (!signal.aborted) {
      syncWatchers();
      const woken = new AbortController();
      const either = AbortSignal.any([signal, woken.signal]);
      await Promise.race([
        sleep(clock, REWATCH_MS, either).catch(() => undefined),
        rewatch(either),
      ]);
      woken.abort();
    }
    for (const stop of watchers.values()) stop.abort();
  };

  const gone: Changed = {
    kind: "refused",
    why: "That download is gone: its Tendy was forgotten.",
  };

  const restored = (): readonly Download[] => {
    const doc = writer.doc();
    const cut: Download[] = [];
    for (const key of doc
      .keys()
      .filter((one) => one.startsWith(`${PREFIX}/`))) {
      const read = decodeWith(downloadCodec, doc.part(key));
      if (read.kind === "refused")
        report(
          `the kept download at ${key} does not read, so it is not shown`,
          new Error(read.why),
        );
      if (read.kind === "decoded" && read.value.kind === "downloading")
        cut.push(set(failed(read.value, STOPPED_BEFORE)));
      if (read.kind === "decoded" && read.value.kind !== "downloading")
        set(read.value);
    }
    return cut;
  };

  return {
    list: () =>
      [...records.values()].sort(
        (one, other) =>
          one.at.localeCompare(other.at) || one.id.localeCompare(other.id),
      ),
    retry: async (id) => {
      const record = records.get(id);
      if (record === undefined) return gone;
      if (record.kind !== "failed")
        return {
          kind: "refused",
          why: `${record.name} is ${record.kind}; only a failed download takes Retry.`,
        };
      const next = set(downloading(record, 0));
      await persist(next, false);
      begin(next);
      return { kind: "download", download: next };
    },
    again: async (id) => {
      const record = records.get(id);
      if (record === undefined) return gone;
      if (record.kind === "downloading")
        return { kind: "refused", why: `${record.name} is still downloading.` };
      const next = set({
        ...downloading(record, 0),
        id: ids.mint(),
        at: nowAt(clock),
      });
      await persist(next, false);
      begin(next);
      return { kind: "download", download: next };
    },
    start: async () => {
      for (const record of restored()) await persist(record, false);
      own("reading the files machines give", supervise);
    },
  };
};
