import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { cdCacheDir, cdSourceStamp } from "./cd-exec";

let root = "";

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tend-cd-exec-test-"));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("tend-cd wrapper helpers", () => {
  test("resolves cache directory from TEND_CD_CACHE_DIR or HOME", () => {
    expect(cdCacheDir({}, "/Users/example")).toBe(
      "/Users/example/.cache/tend-cd",
    );
    expect(
      cdCacheDir({ TEND_CD_CACHE_DIR: "/tmp/custom-cd" }, "/Users/example"),
    ).toBe("/tmp/custom-cd");
  });

  test("source stamp changes whenever what tooling/cd compiles changes", async () => {
    const repo = join(root, "repo");
    await mkdir(join(repo, "tooling", "cd", "src"), { recursive: true });
    await writeFile(
      join(repo, "tooling", "cd", "Cargo.toml"),
      '[package]\nname = "tend-cd"\n',
    );
    await writeFile(
      join(repo, "tooling", "cd", "src", "main.rs"),
      "fn main() {}\n",
    );

    const first = cdSourceStamp(repo);
    expect(first).toHaveLength(64);
    expect(cdSourceStamp(repo)).toBe(first);

    await writeFile(
      join(repo, "tooling", "cd", "src", "main.rs"),
      'fn main() { println!("hi"); }\n',
    );
    const edited = cdSourceStamp(repo);
    expect(edited).not.toBe(first);

    await mkdir(join(repo, "tooling", "release"));
    await writeFile(
      join(repo, "tooling", "release", "personal_upgrade.py"),
      "TOOLKIT = '''sample'''\n",
    );
    expect(cdSourceStamp(repo)).not.toBe(edited);
  });
});
