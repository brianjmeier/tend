import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { syncBuiltTree } from "./build-page";

let root = "";

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tend-build-page-"));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("syncBuiltTree", () => {
  test("preserves mtime of unchanged files and directories so Cargo does not recompile the window", async () => {
    const source = join(root, "source");
    const target = join(root, "target");
    await mkdir(join(source, "assets"), { recursive: true });
    await writeFile(join(source, "index.html"), "<html>a</html>");
    await writeFile(join(source, "assets/app.js"), "console.log(1)");

    const first = await syncBuiltTree(source, target);
    expect(first).toEqual({ written: 2, removed: 0, unchanged: 0 });

    const fixed = new Date("2026-01-01T00:00:00Z");
    await utimes(join(target, "index.html"), fixed, fixed);
    await utimes(join(target, "assets/app.js"), fixed, fixed);
    await utimes(join(target, "assets"), fixed, fixed);
    await utimes(target, fixed, fixed);

    const second = await syncBuiltTree(source, target);
    expect(second).toEqual({ written: 0, removed: 0, unchanged: 2 });
    expect((await stat(join(target, "index.html"))).mtimeMs).toBe(
      fixed.getTime(),
    );
    expect((await stat(join(target, "assets/app.js"))).mtimeMs).toBe(
      fixed.getTime(),
    );
    expect((await stat(join(target, "assets"))).mtimeMs).toBe(fixed.getTime());
    expect((await stat(target)).mtimeMs).toBe(fixed.getTime());
  });

  test("writes changed files and removes stale files and directories", async () => {
    const source = join(root, "source-2");
    const target = join(root, "target-2");
    await mkdir(join(source, "assets"), { recursive: true });
    await writeFile(join(source, "index.html"), "<html>v1</html>");
    await writeFile(join(source, "assets/old.js"), "old");
    await syncBuiltTree(source, target);

    await rm(join(source, "assets"), { recursive: true, force: true });
    await mkdir(join(source, "next"), { recursive: true });
    await writeFile(join(source, "index.html"), "<html>v2</html>");
    await writeFile(join(source, "next/app.js"), "new");

    const updated = await syncBuiltTree(source, target);
    expect(updated).toEqual({ written: 2, removed: 1, unchanged: 0 });
    expect(await readFile(join(target, "index.html"), "utf8")).toBe(
      "<html>v2</html>",
    );
    expect(await readFile(join(target, "next/app.js"), "utf8")).toBe("new");
    expect(await stat(join(target, "assets")).catch(() => null)).toBeNull();
  });
});
