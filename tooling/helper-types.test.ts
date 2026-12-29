import { afterEach, expect, test } from "bun:test";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const REFUSES_ITS_FIXTURE = `*fixtures/Slow.swift*) echo '${ROOT}/native/computer/fixtures/Slow.swift:1:11: warning: expression took 1800ms to type-check (limit: 60ms)' >&2 ;;`;

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
});

const checked = (words: readonly string[], says: readonly string[]) => {
  const folder = mkdtempSync(join(tmpdir(), "tend-swift-"));
  folders.push(folder);
  const asked = join(folder, "asked");
  writeFileSync(
    join(folder, "swiftc"),
    `#!/bin/sh\necho "$*" >> '${asked}'\ncase "$*" in\n${says.join("\n")}\nesac\n`,
  );
  chmodSync(join(folder, "swiftc"), 0o755);
  const ran = Bun.spawnSync(
    [process.execPath, "native/computer/check.ts", ...words],
    {
      cwd: ROOT,
      env: { ...process.env, PATH: `${folder}:${process.env.PATH}` },
    },
  );
  return {
    code: ran.exitCode,
    said: ran.stderr.toString(),
    asked: readFileSync(asked, "utf8").trim().split("\n"),
  };
};

test("asked for its types alone, every file of the Mac helper is type-checked and nothing is built or run", () => {
  const { code, asked } = checked(["types"], [REFUSES_ITS_FIXTURE]);
  expect(code).toBe(0);
  expect(asked).toHaveLength(3);
  for (const one of asked) {
    expect(one).toContain("-typecheck");
    expect(one).toContain("-warn-long-expression-type-checking=60");
    expect(one).not.toContain(" -o ");
  }
  for (const file of ["Tests", "Main", "Bar", "Computer", "Panels", "Acting"])
    expect(asked.join("\n")).toContain(`native/computer/${file}.swift`);
});

test("all that Swift found is said before it fails: what takes too long and what is wrong, in every program", () => {
  for (const words of [["types"], []]) {
    const { code, said, asked } = checked(words, [
      REFUSES_ITS_FIXTURE,
      `*Tests.swift*) echo '${ROOT}/native/computer/Tests.swift:597:9: warning: expression took 91ms to type-check (limit: 60ms)' >&2; echo '/x/Tests.swift:12:1: error: a wrong name' >&2; exit 1 ;;`,
      "*Main.swift*) echo '/x/Main.swift:7:1: error: a missing part' >&2; exit 1 ;;",
    ]);
    expect(code).not.toBe(0);
    expect(said).toContain("native/computer/Tests.swift:597 took 91 ms");
    expect(said).toContain("Tests.swift:12:1: error: a wrong name");
    expect(said).toContain("Main.swift:7:1: error: a missing part");
    expect(asked.find((one) => one.includes("Slow.swift"))).toContain(
      "-typecheck",
    );
  }
});

test("a Swift that lets the expression through that is slow on purpose fails the check", () => {
  const { code, said } = checked(["types"], []);
  expect(code).not.toBe(0);
  expect(said).toContain("slow on purpose went through");
});

test("an unrelated Swift warning cannot satisfy the slow fixture", () => {
  const { code, said } = checked(
    ["types"],
    [
      REFUSES_ITS_FIXTURE.replace(
        "native/computer/fixtures/Slow.swift:1",
        "other/fixtures/Slow.swift:2",
      ),
    ],
  );
  expect(code).not.toBe(0);
  expect(said).toContain("slow on purpose went through");
});

test("a failure to check the slow fixture reports the compiler error", () => {
  const { code, said } = checked(
    ["types"],
    ["*fixtures/Slow.swift*) echo 'error: SDK not found' >&2; exit 1 ;;"],
  );
  expect(code).not.toBe(0);
  expect(said).toContain("SDK not found");
  expect(said).not.toContain("slow on purpose went through");
});
