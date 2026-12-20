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
const MAX_ARCHIVE = 64 * MAX_FILE;
const TEXT =
  /\.(?:[cm]?[jt]sx?|rs|swift|kt|kts|java|css|html|toml|json|ya?ml|md|sh|sql|nix|py|xml|plist)$/;
const Archive = (
  Bun as typeof Bun & {
    Archive: new (data: Uint8Array) => { files(): Promise<Map<string, Blob>> };
  }
).Archive;

type File = { readonly path: string; readonly text: string };
type Snapshot = {
  readonly kind: "snapshot";
  readonly commit: CommitId;
  readonly files: readonly File[];
};
type Missing = { readonly kind: "missing"; readonly why: string };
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

const unpack = async (body: Uint8Array, signal: AbortSignal) => {
  const gzip = new Blob([body.slice()])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const tar = new Bun.ArrayBufferSink();
  let size = 0;
  for await (const chunk of gzip) {
    signal.throwIfAborted();
    size += chunk.byteLength;
    if (size > MAX_ARCHIVE)
      throw new Error("Tend source archive exceeds the size limit");
    tar.write(chunk);
  }
  return new Archive(new Uint8Array(tar.end())).files();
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
  if (response.kind !== "response")
    return { kind: "missing", why: response.why };
  if (response.status !== 200)
    return {
      kind: "missing",
      why: `GitHub returned HTTP ${response.status} for ${PROJECT} at ${commit}.`,
    };

  const prefix = `${REPOSITORY}-${commit}/`;
  const files: File[] = [];
  try {
    const archive = await unpack(response.body, signal);
    for (const [name, blob] of archive) {
      signal.throwIfAborted();
      if (!name.startsWith(prefix))
        return {
          kind: "missing",
          why: "The source archive has the wrong revision.",
        };
      if (blob.size <= MAX_FILE && TEXT.test(name))
        files.push({
          path: name.slice(prefix.length),
          text: await blob.text(),
        });
    }
  } catch {
    return {
      kind: "missing",
      why: "The public source archive could not be read.",
    };
  }
  if (files.length === 0)
    return {
      kind: "missing",
      why: "The public source archive has no readable files.",
    };
  return { kind: "snapshot", commit, files };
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
      "unreachable",
      `${snapshot.why} The source for this build is unavailable. Do not substitute another revision.`,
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
