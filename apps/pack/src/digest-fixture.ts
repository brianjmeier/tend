import type { FakeWorld } from "../../../packages/world/src/fake";
import type { Output } from "../../../packages/world/src/index";
import { DIGEST_LENGTH } from "./digest";

const said = (text: string): Output => ({
  exit: { kind: "code", code: 0 },
  stdout: new TextEncoder().encode(text),
  stderr: new Uint8Array(),
});

const TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const LOCKFILE = '{"lockfileVersion":1}\n';

const RUSTC = "rustc 1.93.1 (01f6ddf75 2026-02-11)";

export const FIXED_DIGEST = new Bun.CryptoHasher("sha256")
  .update(`tree ${TREE}\n`)
  .update(LOCKFILE)
  .update(`\nbun 1.4.2\n${RUSTC}\n`)
  .digest("hex")
  .slice(0, DIGEST_LENGTH);

export const scriptedDigest = async (
  bench: FakeWorld,
  repo: string,
  bun: string,
): Promise<void> => {
  await bench.files.writeAtomic(
    `${repo}/bun.lock`,
    new TextEncoder().encode(LOCKFILE),
  );
  bench.processes.scriptArgs(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { kind: "ends", output: said(`${repo}/.git\n`) },
  );
  bench.processes.scriptArgs("git", ["add", "--all"], {
    kind: "ends",
    output: said(""),
  });
  bench.processes.scriptArgs("git", ["write-tree"], {
    kind: "ends",
    output: said(`${TREE}\n`),
  });
  bench.processes.scriptArgs(bun, ["--version"], {
    kind: "ends",
    output: said("1.4.2\n"),
  });
  bench.processes.scriptArgs("rustc", ["--version"], {
    kind: "ends",
    output: said(`${RUSTC}\n`),
  });
};
