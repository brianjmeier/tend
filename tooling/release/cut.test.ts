import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { decide, type Git, type Started } from "./cut";
import { buildersIn, isInstalled } from "./installed";

const root = resolve(import.meta.dir, "../..");
const folders: string[] = [];
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true });
});

const INSTALL = "packages/world/src/install.ts";
const pinned = (version: string) => ({
  [INSTALL]: `export const VERSION_PIN = "${version}";\n`,
  "native/shell/Cargo.toml": `[package]\nname = "tend-window"\nversion = "${version}"\n`,
  "native/shell/Cargo.lock": `name = "tend-window"\nversion = "${version}"\n`,
});

/** Main at 0.0.26, with 0.0.25 released from its first commit. */
const mainAt = async () => {
  const folder = mkdtempSync(join(tmpdir(), "tend-cut-"));
  folders.push(folder);
  const git: Git = async (args) => {
    const child = Bun.spawnSync(["git", ...args], {
      cwd: folder,
      env: {
        PATH: process.env["PATH"],
        HOME: folder,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "Test",
        GIT_AUTHOR_EMAIL: "test@example.invalid",
        GIT_COMMITTER_NAME: "Test",
        GIT_COMMITTER_EMAIL: "test@example.invalid",
      },
    });
    return { code: child.exitCode ?? 1, stdout: child.stdout.toString() };
  };
  const said = async (...args: string[]) => {
    const { code, stdout } = await git(args);
    if (code !== 0) throw new Error(args.join(" "));
    return stdout.trim();
  };
  const land = async (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      await Bun.write(join(folder, path), text);
    }
    await said("add", ".");
    await said("commit", "-qm", "Landed");
    return said("rev-parse", "HEAD");
  };
  await said("init", "-q", "-b", "main");
  await land({
    ...pinned("0.0.25"),
    "tooling/build-page.ts": 'import "./toolchain";\n',
    "tooling/toolchain.ts": "export {};\n",
    "apps/app/vite.config.ts": "export default {};\n",
  });
  await said("tag", "v0.0.25");
  await land(pinned("0.0.26"));
  return {
    land,
    tag: (name: string) => said("tag", name),
    decide: (started: Started) =>
      decide(git, (path) => readFileSync(join(folder, path), "utf8"), started),
  };
};

test("a landing that changes the app is cut, named by its commit and counted along main", async () => {
  const main = await mainAt();
  const head = await main.land({ "apps/app/src/main.tsx": "one" });
  expect(await main.decide("landing")).toEqual({
    kind: "cut",
    version: "0.0.26",
    commit: head.slice(0, 8),
    commits: "3",
  });
});

test("main's own move to the next number cuts nothing, so a release never sets off another", async () => {
  const main = await mainAt();
  expect(await main.decide("landing")).toEqual({
    kind: "stopped",
    why: "Nothing a person installs changed since v0.0.25.",
  });
});

test("landings during a cut are gathered into one, and the same commit is never cut twice", async () => {
  const main = await mainAt();
  await main.land({ "apps/app/src/main.tsx": "one" });
  await main.tag("candidate-11111111");
  await main.land({ "apps/app/src/main.tsx": "two" });
  await main.land({ "docs/guide.md": "words" });
  expect((await main.decide("landing")).kind).toBe("cut");
  await main.tag("candidate-22222222");
  for (const started of ["landing", "person"] as const)
    expect(await main.decide(started)).toEqual({
      kind: "stopped",
      why: "This commit is already out as candidate-22222222.",
    });
});

test("after a failed cut the next landing tries again, whatever it changed", async () => {
  const main = await mainAt();
  await main.land({ "apps/app/src/main.tsx": "one" });
  await main.land({ "docs/guide.md": "words" });
  expect((await main.decide("landing")).kind).toBe("cut");
});

test("a landing nobody installs cuts nothing, and a person can still cut it", async () => {
  const main = await mainAt();
  await main.land({ "backlog/one.md": "words", "apps/site/index.html": "hi" });
  expect((await main.decide("landing")).kind).toBe("stopped");
  expect((await main.decide("person")).kind).toBe("cut");
});

test("between a release and main's next number, nothing may call itself the released one", async () => {
  const main = await mainAt();
  await main.land({ "apps/app/src/main.tsx": "one" });
  await main.tag("candidate-11111111");
  await main.tag("v0.0.26");
  await main.land({ "apps/app/src/main.tsx": "two" });
  for (const started of ["landing", "person"] as const) {
    const decided = await main.decide(started);
    expect(decided.kind).toBe("stopped");
    expect(decided).toHaveProperty(
      "why",
      expect.stringContaining("0.0.26 is released"),
    );
  }
  await main.land(pinned("0.0.27"));
  expect(await main.decide("landing")).toMatchObject({
    kind: "cut",
    version: "0.0.27",
  });
});

test("after an older candidate is released, what landed since it is cut under the next number", async () => {
  const main = await mainAt();
  await main.land({ "apps/app/src/main.tsx": "one" });
  await main.tag("candidate-11111111");
  await main.tag("v0.0.26");
  await main.land({ "apps/app/src/main.tsx": "two" });
  await main.tag("candidate-22222222");
  await main.land(pinned("0.0.27"));
  expect(await main.decide("landing")).toMatchObject({
    kind: "cut",
    version: "0.0.27",
  });
});

test("pins that disagree, or a number already passed, stop the cut", async () => {
  const main = await mainAt();
  await main.land({ [INSTALL]: pinned("0.0.27")[INSTALL]! });
  await expect(main.decide("person")).rejects.toThrow("pins disagree");
  await main.land(pinned("0.0.24"));
  await expect(main.decide("person")).rejects.toThrow("not above v0.0.25");
});

test("what counts as installed comes from what this repository's build takes in", async () => {
  const builders = await buildersIn((path) =>
    Bun.file(join(root, path)).text(),
  );
  const seen = (paths: readonly string[]) =>
    paths.filter((path) => isInstalled(path, builders));
  const taken = [
    "apps/app/src/main.tsx",
    "apps/relay/src/main.ts",
    "native/shell/src/updates.rs",
    "roles/builder/index.ts",
    "tests/own/README.md",
    "tooling/build-page.ts",
    "tooling/toolchain.ts",
    "bun.lock",
    "rust-toolchain.toml",
  ];
  expect(seen(taken)).toEqual(taken);
  expect(
    seen([
      "README.md",
      "docs/releasing.md",
      "backlog/README.md",
      "nix/release.json",
      "apps/site/index.html",
      "apps/app/src/main.test.tsx",
      "tests/acceptance/one.test.ts",
      "tooling/release/cut.ts",
      ".github/workflows/ci.yml",
    ]),
  ).toEqual([]);
});
