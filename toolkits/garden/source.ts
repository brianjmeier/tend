import {
  doneAll,
  refused,
  type Answer,
  type CommitId,
  type Tend,
  type World,
} from "tend";

const REPOSITORY = "tend";
const PROJECT = `brianjmeier/${REPOSITORY}`;
const PAGE = 32;
const PAGE_TEXT = 16_384;
const LINE_WIDTH = 360;
const MAX_FILE = 1024 * 1024;
const MAX_SOURCE = 64 * MAX_FILE;
const BLOCK = 512;
const TEXT =
  /\.(?:[cm]?[jt]sx?|rs|swift|kt|kts|java|css|html|toml|json|ya?ml|md|sh|sql|nix|py|xml|plist)$/;
const decoder = new TextDecoder();

type File = { readonly path: string; readonly text: string };
type Snapshot = {
  readonly kind: "snapshot";
  readonly commit: CommitId;
  readonly files: readonly File[];
};
type Missing = {
  readonly kind: "missing";
  readonly why: string;
  readonly again: "may help" | "will not help";
};
type Query = {
  readonly path: string;
  readonly find: string;
  readonly from: number;
};

type Loading = {
  readonly kind: "loading";
  readonly commit: CommitId;
  readonly stop: AbortController;
  readonly reading: Promise<Snapshot | Missing>;
  readers: number;
};

const snapshots = new WeakMap<World, Snapshot | Loading>();

const field = (header: Uint8Array, at: number, length: number) =>
  decoder.decode(header.subarray(at, at + length)).replace(/\0.*$/s, "");

const taking = (stream: ReadableStream<Uint8Array>) => {
  const chunks = stream[Symbol.asyncIterator]();
  let held: Uint8Array = new Uint8Array();
  return async (size: number, keep: boolean) => {
    const taken = new Uint8Array(keep ? size : 0);
    for (let at = 0; at < size;) {
      if (held.length === 0) {
        const next = await chunks.next();
        if (next.done) throw new Error("Tend source archive ends early");
        held = next.value;
      }
      const part = held.subarray(0, size - at);
      if (keep) taken.set(part, at);
      at += part.length;
      held = held.subarray(part.length);
    }
    return taken;
  };
};

const unpack = async (body: Uint8Array, signal: AbortSignal) => {
  const take = taking(
    new Blob([body.slice()])
      .stream()
      .pipeThrough(new DecompressionStream("gzip")),
  );
  const files: File[] = [];
  let size = 0;
  let long: string | null = null;
  for (;;) {
    signal.throwIfAborted();
    const header = await take(BLOCK, true);
    if (header.every((byte) => byte === 0)) return { files, size };
    const length = Number.parseInt(field(header, 124, 12), 8);
    if (!Number.isSafeInteger(length))
      throw new Error("Tend source archive has a broken header");
    const type = field(header, 156, 1);
    const prefix = field(header, 345, 155);
    const path = long ?? (prefix && `${prefix}/`) + field(header, 0, 100);
    const text =
      (type === "0" || type === "") && length <= MAX_FILE && TEXT.test(path);
    const read = await take(
      Math.ceil(length / BLOCK) * BLOCK,
      text || type === "x",
    );
    long =
      type === "x"
        ? (/(?:^|\n)\d+ path=([^\n]*)\n/.exec(
            decoder.decode(read.subarray(0, length)),
          )?.[1] ?? null)
        : null;
    if (text) {
      size += length;
      if (size > MAX_SOURCE) return { files, size };
      files.push({ path, text: decoder.decode(read.subarray(0, length)) });
    }
  }
};

const download = async (
  world: World,
  commit: CommitId,
  signal: AbortSignal,
): Promise<Snapshot | Missing> => {
  const url = `https://codeload.github.com/${PROJECT}/tar.gz/${commit}`;
  const response = await world.http.send(
    {
      method: "GET",
      url,
      socket: null,
      headers: [],
      body: new Uint8Array(),
      redirects: "answer",
    },
    signal,
  );
  const unreached = (why: string): Missing => ({
    kind: "missing",
    why: `The public source of commit ${commit} could not be reached now (${why}).`,
    again: "may help",
  });
  if (response.kind !== "response") return unreached(response.why);
  if (response.status === 404)
    return {
      kind: "missing",
      why: `Commit ${commit} is not in the public repository ${PROJECT}.`,
      again: "will not help",
    };
  if (response.status !== 200)
    return unreached(`GitHub answered HTTP ${response.status}`);

  const prefix = `${REPOSITORY}-${commit}/`;
  const unpacked = await unpack(response.body, signal).catch(() => null);
  if (unpacked === null)
    return unreached("its archive could not be read whole");
  if (unpacked.size > MAX_SOURCE)
    return {
      kind: "missing",
      why: `The public source of commit ${commit} holds more text than Tend reads.`,
      again: "will not help",
    };
  if (unpacked.files.some((file) => !file.path.startsWith(prefix)))
    return {
      kind: "missing",
      why: `GitHub's archive for commit ${commit} holds another revision.`,
      again: "will not help",
    };
  if (unpacked.files.length === 0)
    return {
      kind: "missing",
      why: `The public source of commit ${commit} has no readable files.`,
      again: "will not help",
    };
  return {
    kind: "snapshot",
    commit,
    files: unpacked.files.map((file) => ({
      path: file.path.slice(prefix.length),
      text: file.text,
    })),
  };
};

const load = (world: World, commit: CommitId): Loading => {
  const stop = new AbortController();
  const request: Loading = {
    kind: "loading",
    commit,
    stop,
    reading: download(world, commit, stop.signal),
    readers: 0,
  };
  snapshots.set(world, request);
  return request;
};

const read = async (
  { world, signal }: Tend,
  commit: CommitId,
): Promise<Snapshot | Missing> => {
  signal.throwIfAborted();
  const kept = snapshots.get(world);
  const entry = kept?.commit === commit ? kept : load(world, commit);
  if (entry.kind === "snapshot") return entry;
  entry.readers += 1;
  const cancelled = Promise.withResolvers<never>();
  const leave = () => cancelled.reject(signal.reason);
  signal.addEventListener("abort", leave, { once: true });
  try {
    const result = await Promise.race([entry.reading, cancelled.promise]);
    if (result.kind === "snapshot" && snapshots.get(world) === entry)
      snapshots.set(world, result);
    return result;
  } finally {
    signal.removeEventListener("abort", leave);
    entry.readers -= 1;
    if (entry.readers === 0 && snapshots.get(world) === entry) {
      snapshots.delete(world);
      entry.stop.abort();
    }
  }
};

const excerpt = (line: string, at: number, width: number) => {
  if (line.length <= width) return line;
  const start = Math.max(0, at - 80);
  const end = start + width - (start ? 2 : 1);
  return (
    (start ? "…" : "") + line.slice(start, end) + (line.length > end ? "…" : "")
  );
};

function* hits(files: readonly File[], find: string) {
  const groups = files
    .filter((file) => file.text.includes(find))
    .map((file) => {
      const lines = file.text.split("\n");
      const positions: number[] = [];
      for (const [i, line] of lines.entries()) {
        if ((line || i < lines.length - 1) && line.includes(find))
          positions.push(i);
      }
      return { path: file.path, lines, positions };
    })
    .sort((a, b) => b.positions.length - a.positions.length);

  const rounds = groups[0]?.positions.length ?? 0;
  for (let round = 0; round < rounds; round++) {
    for (const { path, lines, positions } of groups) {
      if (round >= positions.length) break;
      const index = positions[round]!;
      const line = lines[index]!;
      yield {
        path,
        line: index + 1,
        text: excerpt(
          line,
          line.indexOf(find),
          find === "" ? PAGE_TEXT : LINE_WIDTH,
        ),
      };
    }
  }
}

export const source = async (
  tend: Tend,
  { path, find, from }: Query,
): Promise<Answer> => {
  if (!Number.isSafeInteger(from) || from < 1)
    return refused(
      "invalid",
      "Start from 1 or use the next number from the previous page.",
    );
  if (tend.builtFrom.kind === "unknown" || tend.build.endsWith("-dirty"))
    return refused(
      "gone",
      "This build has no exact source commit, so its public source cannot be read. Say what you could not check. Never guess it.",
    );
  const commit = tend.builtFrom.commit;
  const snapshot = await read(tend, commit);
  if (snapshot.kind === "missing")
    return refused(
      snapshot.again === "may help" ? "unreachable" : "gone",
      `${snapshot.why} Asking again ${snapshot.again}. Do not substitute another revision.`,
    );

  const revision = {
    commit,
    url: `https://github.com/${PROJECT}/tree/${commit}`,
  };
  const exact = snapshot.files.find((file) => file.path === path);
  const files = exact
    ? [exact]
    : snapshot.files.filter((file) => file.path.includes(path));
  const next = from + PAGE;
  if (!exact && find === "") {
    return doneAll({
      ...revision,
      files: files.slice(from - 1, next - 1).map((file) => file.path),
      next: files.length >= next ? next : null,
    });
  }

  const matches = [];
  let count = 0;
  let length = 0;
  for (const hit of hits(files, find)) {
    count += 1;
    if (count >= from) {
      length += hit.text.length;
      if (count === next || length > PAGE_TEXT)
        return doneAll({ ...revision, matches, next: count });
      matches.push(hit);
    }
  }
  return doneAll({ ...revision, matches, next: null });
};
