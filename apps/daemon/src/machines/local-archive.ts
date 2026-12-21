import {
  command,
  outputWords,
  succeeded,
  thrownWords,
  type Files,
  type Processes,
} from "../../../../packages/world/src/index";
import { archiveFlight } from "./archive-flight";
import { filesUnder, runtimeOf } from "../../../pack/src/index";
import {
  packedHere,
  type LocalHostArchive,
  type ResolvedArchive,
} from "./placer";

export const PACK_PEER = "--pack-peer";

type Cached = {
  readonly sha256: string;
  readonly inputs: string;
  readonly bytes: number;
};

// Read file contents rather than relying on mtimes. Editors and build
// tools can preserve both size and mtime when replacing a source.
const fingerprint = async (
  files: Files,
  daemon: string,
  code: string,
  companion?: string,
) => {
  const paths = [
    daemon,
    ...(companion ? [companion] : []),
    ...[...(await filesUnder(files, code, () => true))].sort(),
  ];
  const hash = new Bun.CryptoHasher("sha256");
  for (const file of paths) {
    const size = await files.size(file);
    if (size === null) throw new Error(`Missing local peer input ${file}`);
    hash.update(JSON.stringify([file, size]));
    for (let offset = 0; offset < size;) {
      const chunk = await files.readRange(
        file,
        offset,
        Math.min(4 * 1024 * 1024, size - offset),
      );
      if (!chunk.length)
        throw new Error(`Local peer input changed while reading ${file}`);
      hash.update(chunk);
      offset += chunk.length;
    }
  }
  return hash.digest("hex");
};

// This runs in a short-lived copy of the daemon, never on Home's event loop.
// A development or re-signed binary can differ from the cross-built archive.
// Only Home's own previous result can authorize reuse of such a cache entry.
export const prepareArchive = async (
  files: Files,
  daemon: string,
  code: string,
  path: string,
  expected: string,
  previous?: Cached,
): Promise<Cached> => {
  const runtime = runtimeOf(daemon);
  const companion = runtime === daemon ? undefined : runtime;
  const inputs = await fingerprint(files, daemon, code, companion);
  const record = path + ".inputs";
  // A persisted fingerprint can rule out a hit, but cannot authorize a
  // binary. After restart the signed manifest is the only trusted digest.
  const matches = previous
    ? previous.inputs === inputs
    : (await files.kind(record)).kind === "file" &&
      new TextDecoder().decode(await files.read(record)) ===
        JSON.stringify([inputs, expected]);
  if (matches && (await files.kind(path)).kind === "file") {
    const cached = await files.read(path);
    const sha256 = new Bun.CryptoHasher("sha256").update(cached).digest("hex");
    if (sha256 === (previous?.sha256 ?? expected))
      return { sha256, inputs, bytes: cached.length };
  }
  const packed = await packedHere(files, daemon, code, companion);
  if (inputs !== (await fingerprint(files, daemon, code, companion)))
    throw new Error("Peer inputs changed during packaging. Retry the link.");
  await files.writePrivate(path, packed.bytes);
  await files.writePrivate(
    record,
    new TextEncoder().encode(JSON.stringify([inputs, packed.sha256])),
  );
  return { sha256: packed.sha256, inputs, bytes: packed.bytes.length };
};

export const localArchive = (
  processes: Pick<Processes, "run">,
  system: string,
  daemon: string,
  code: string,
  path: string,
): LocalHostArchive => {
  let previous: Cached | undefined;
  const shared = archiveFlight<ResolvedArchive>();
  const prepare = async (
    expected: string,
    signal: AbortSignal,
  ): Promise<ResolvedArchive> => {
    try {
      const cmd = command(
        daemon,
        [
          PACK_PEER,
          code,
          path,
          expected,
          ...(previous ? [JSON.stringify(previous)] : []),
        ],
        "/",
      );
      const output = await processes.run(cmd, signal);
      if (!succeeded(output)) throw new Error(outputWords(output));
      const data = JSON.parse(
        new TextDecoder().decode(output.stdout),
      ) as Cached;
      if (
        !/^[0-9a-f]{64}$/.test(data.sha256) ||
        !/^[0-9a-f]{64}$/.test(data.inputs) ||
        !Number.isSafeInteger(data.bytes) ||
        data.bytes <= 0
      )
        throw new Error("Invalid peer archive metadata");
      signal.throwIfAborted();
      previous = data;
      return { kind: "file", path, bytes: data.bytes, sha256: data.sha256 };
    } catch (error) {
      return {
        kind: "refused",
        why: `Could not prepare the local peer archive: ${thrownWords(error)}`,
      };
    }
  };
  return {
    system,
    prepare: (expected, signal) =>
      shared(path, signal, (stop) => prepare(expected, stop)),
  };
};
