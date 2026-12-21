import { expect, test } from "bun:test";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import type { Output, Processes } from "../../../../packages/world/src/index";
import { untarGz } from "../../../pack/src/archive";
import { localArchive, prepareArchive } from "./local-archive";

const binary = "/app/tend-daemon";
const code = "/app/custom-code";
const path = "/cache/release/macos-arm64.tar.gz";
const bytes = (s: string) => new TextEncoder().encode(s);
const digest = "a".repeat(64);

test("a local cache hit verifies the bytes and avoids recompression; corruption or a changed source rebuilds", async () => {
  const { files } = fakeWorld(FAKE_START);
  await files.writeProgram(binary, bytes("daemon"));
  await files.writeAtomic(code + "/roles/one.ts", bytes("first"));
  let writes = 0;
  const tracked = {
    ...files,
    writePrivate: async (file: string, content: Uint8Array) => {
      if (file === path) writes++;
      await files.writePrivate(file, content);
    },
  };
  const prepare = (previous?: Awaited<ReturnType<typeof prepareArchive>>) =>
    prepareArchive(tracked, binary, code, path, digest, previous);
  const first = await prepare();
  expect(writes).toBe(1);
  expect(await prepare(first)).toEqual(first);
  expect(
    await prepareArchive(tracked, binary, code, path, first.sha256),
  ).toEqual(first);
  expect(writes).toBe(1);
  await files.writePrivate(path, bytes("corrupt"));
  expect(await prepare(first)).toEqual(first);
  expect(writes).toBe(2);
  await files.writeAtomic(code + "/roles/one.ts", bytes("other"));
  // Simulate an offline edit and a new Home with no in-memory fingerprint.
  const changed = await prepareArchive(
    tracked,
    binary,
    code,
    path,
    first.sha256,
  );
  expect(changed.sha256).not.toBe(first.sha256);
  expect(untarGz(await files.read(path))).toContainEqual({
    path: "code/roles/one.ts",
    bytes: bytes("other"),
  });
  expect(writes).toBe(3);
  expect(await prepare(changed)).toEqual(changed);
  expect(writes).toBe(3);
});

test("after a restart an input record cannot authorize an untrusted archive", async () => {
  const { files } = fakeWorld(FAKE_START);
  await files.writeProgram(binary, bytes("first"));
  await files.writeAtomic(code + "/roles/one.ts", bytes("role"));
  const first = await prepareArchive(files, binary, code, path, digest);
  const cached = await files.read(path);
  await files.writeProgram(binary, bytes("other"));
  const changed = await prepareArchive(files, binary, code, path, first.sha256);
  // Restore only the old archive, leaving the new inputs record in place.
  await files.writePrivate(path, cached);
  expect(await prepareArchive(files, binary, code, path, first.sha256)).toEqual(
    changed,
  );
  // A matching record alone also cannot authorize tampered bytes.
  await files.writePrivate(path, bytes("tampered"));
  expect(
    await prepareArchive(files, binary, code, path, changed.sha256),
  ).toEqual(changed);
});

const good: Output = {
  exit: { kind: "code", code: 0 },
  stderr: bytes(""),
  stdout: bytes(JSON.stringify({ bytes: 100, sha256: digest, inputs: digest })),
};

test("concurrent links share one helper and only the last cancellation stops it", async () => {
  const calls: AbortSignal[] = [];
  const gate = Promise.withResolvers<Output>();
  const run: Processes["run"] = async (_cmd, signal) => {
    calls.push(signal!);
    return gate.promise;
  };
  const local = localArchive({ run }, "macos-arm64", binary, code, path);
  const a = new AbortController(),
    b = new AbortController();
  const one = local.prepare(digest, a.signal);
  const two = local.prepare(digest, b.signal);
  expect(calls).toHaveLength(1);
  a.abort(new Error("first cancelled"));
  await expect(one).rejects.toThrow("first cancelled");
  expect(calls[0]!.aborted).toBe(false);
  b.abort(new Error("last cancelled"));
  await expect(two).rejects.toThrow("last cancelled");
  expect(calls[0]!.aborted).toBe(true);
  const retry = local.prepare(digest, new AbortController().signal);
  gate.resolve(good);
  expect(await retry).toEqual({
    kind: "file",
    sha256: digest,
    path,
    bytes: 100,
  });
  expect(calls).toHaveLength(2);
});
test("an invalid helper response cannot become a verified archive", async () => {
  const local = localArchive(
    { run: async () => ({ ...good, stdout: bytes("{}") }) },
    "macos-arm64",
    binary,
    code,
    path,
  );
  expect(
    await local.prepare(digest, new AbortController().signal),
  ).toMatchObject({ kind: "refused" });
});
