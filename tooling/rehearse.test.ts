import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { $ } from "bun";

import { startRun } from "./local-run";
import {
  askedOf,
  checkout,
  imagesFor,
  kept,
  phoneEnv,
  stepEnv,
} from "./rehearse";

let root = "";
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tend-rehearse-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

test("the words choose the lanes, and an unknown one is refused", () => {
  expect(askedOf([]).lanes).toEqual(["desktop"]);
  expect(askedOf(["--ios", "--linux", "--distros", "all"])).toEqual({
    lanes: ["linux", "ios"],
    distros: "all",
    targets: ["linux-arm64"],
  });
  expect(askedOf(["--all", "--x64"])).toMatchObject({
    lanes: ["desktop", "linux", "ios", "android"],
    targets: ["linux-arm64", "linux-x64"],
  });
  expect(() => askedOf(["--dekstop"])).toThrow("dekstop");
  expect(() => askedOf(["--distros", "arch"])).toThrow("is for --linux");
  expect(() => askedOf(["--linux", "--distros", "all,arch"])).toThrow(
    "all, or the names of some",
  );
});

test("a rehearsal that names an unknown distro is refused in words before anything is built", async () => {
  const child = Bun.spawn(
    [
      ...[process.execPath, join(import.meta.dir, "rehearse.ts")],
      ...["--desktop", "--linux", "--distros", "nope"],
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [code, out, said] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect([code, out]).toEqual([2, ""]);
  expect(said).toStartWith(
    "rehearse refused: no image is pinned for nope on linux-arm64\nusage: ",
  );
});

test("a distro runs only on an image pinned for that machine", () => {
  const pinned = {
    "arch linux-x64": "arch-x64",
    "debian-13 linux-arm64": "debian-arm",
    "debian-13 linux-x64": "debian-x64",
  };
  expect(imagesFor(pinned, "linux-arm64", "all")).toEqual([
    ["debian-13", "debian-arm"],
  ]);
  expect(imagesFor(pinned, "linux-x64", ["arch"])).toEqual([
    ["arch", "arch-x64"],
  ]);
  expect(() => imagesFor(pinned, "linux-arm64", ["arch"])).toThrow(
    "no image is pinned for arch on linux-arm64",
  );
});

test("a build is kept for its key, replaced by the next one, and never kept half made", async () => {
  const cache = join(root, "cache");
  let scratch = 0;
  const make = (key: string, fails = false) => {
    const at = join(root, `scratch-${(scratch += 1)}`);
    mkdirSync(at);
    return kept(cache, at, "app", key, async (out) => {
      writeFileSync(join(out, "built"), key);
      if (fails) throw new Error("the build failed");
    });
  };
  const first = await make("one");
  expect(await make("one", true)).toBe(first);
  await expect(make("two", true)).rejects.toThrow("the build failed");
  expect(readdirSync(join(cache, "kept", "app"))).toEqual(["one"]);
  await make("two");
  expect(readdirSync(join(cache, "kept", "app"))).toEqual(["two"]);
});

test("a step that runs out of time cleans up, keeps its log and is named with its cause", async () => {
  const run = startRun(join(root, "run-cache"), join(root, "logs"));
  const cleaned = join(root, "cleaned");
  const script = `trap 'echo done > ${cleaned}; exit 1' TERM; echo booted; sleep 30 & wait`;
  const late = run.step("ios", "boot", ["bash", "-c", script], {
    cwd: root,
    env: process.env,
    limitMs: 400,
  });
  await expect(late).rejects.toThrow(
    /ios: boot ran out of its 0\.4s[^]*booted/,
  );
  expect(existsSync(cleaned)).toBe(true);
  expect(() => startRun(join(root, "run-cache"), join(root, "logs"))).toThrow(
    "already running here",
  );
  run.close();
  expect(readdirSync(join(root, "run-cache"))).toEqual([]);
});

test("builds and the apps under test see the person's tools and none of their tokens", () => {
  expect(
    stepEnv({
      PATH: "/bin",
      HOME: "/me",
      ANDROID_HOME: "/sdk",
      GH_TOKEN: "secret",
      ANTHROPIC_API_KEY: "secret",
      AWS_SECRET_ACCESS_KEY: "secret",
    }),
  ).toEqual({ PATH: "/bin", HOME: "/me", ANDROID_HOME: "/sdk" });
});

test("a clone installs its own packages, even when the checkout it comes from has the same lock file and its packages", async () => {
  const repo = join(root, "repo");
  const scratch = join(root, "clones");
  const bin = join(root, "bin");
  const installs = join(root, "installs");
  for (const dir of [repo, scratch, bin]) mkdirSync(dir);
  writeFileSync(join(repo, "package.json"), '{"name":"shelf"}');
  writeFileSync(join(repo, "bun.lock"), "{}");
  await $`git init --quiet && git add . && git -c user.name=t -c user.email=t@t.invalid -c commit.gpgsign=false commit --quiet -m shelf`.cwd(
    repo,
  );
  mkdirSync(join(repo, "node_modules"));
  writeFileSync(
    join(bin, "bun"),
    `#!/bin/sh\necho "$* in $PWD as $HOME" >> ${installs}\n`,
    { mode: 0o755 },
  );
  const dir = await checkout(
    {
      repo,
      run: { scratch },
      sealed: { PATH: `${bin}:/usr/bin:/bin`, HOME: "/kept-out" },
    },
    "clone",
    "HEAD",
    null,
  );
  expect(readFileSync(installs, "utf8")).toMatch(
    /^install --frozen-lockfile in .*\/clones\/clone as \/kept-out\n$/,
  );
  expect([
    readFileSync(join(dir, "package.json"), "utf8"),
    existsSync(join(dir, "node_modules")),
  ]).toEqual(['{"name":"shelf"}', false]);
});

test("the phone apps carry the numbers the cut gives them", () => {
  expect(
    phoneEnv(
      {
        current: "0.0.26",
        version: "0.0.27",
        previous: "10872",
        number: "10880",
      },
      { HOME: "/kept-out" },
      "/old",
      join(root, "phone"),
    ),
  ).toMatchObject({
    HOME: "/kept-out",
    CURRENT: "0.0.26",
    VERSION: "0.0.27",
    OLD_NUMBER: "10872",
    BUILD_NUMBER: "10880",
  });
});
