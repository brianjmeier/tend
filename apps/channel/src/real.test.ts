import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { VERSION_PIN } from "../../../packages/world/src/install";
import { realWorld } from "../../../packages/world/src/real";
import {
  artifactOf,
  bumpVersion,
  MANIFEST_NAME,
  placed,
  pushBranch,
  type Channel,
} from "./index";
import { minisignPublicKey, verifyMinisign } from "./minisign";
import { PINS, pinnedIn, releaseVersion } from "./pins";
import { listenLoopback, updatesServed } from "./server";
import { testSigner } from "./test-signer";

const CHECKOUT = resolve(import.meta.dir, "../../..");
const PATH = process.env.PATH ?? "/usr/bin:/bin";
const GIT_ENV = {
  PATH,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Bench",
  GIT_AUTHOR_EMAIL: "bench@example.invalid",
  GIT_COMMITTER_NAME: "Bench",
  GIT_COMMITTER_EMAIL: "bench@example.invalid",
};
const PAIRS: readonly (readonly [string, string])[] = Object.entries(GIT_ENV);

const git = (cwd: string, args: readonly string[]): string => {
  const ran = Bun.spawnSync(
    ["git", "-c", "core.hooksPath=/dev/null", ...args],
    { cwd, env: GIT_ENV, stdout: "pipe", stderr: "pipe" },
  );
  if (ran.exitCode !== 0)
    throw new Error(`git ${args.join(" ")}: ${ran.stderr.toString()}`);
  return ran.stdout.toString().trim();
};

const channelAt = (repo: string): Channel => ({
  repo,
  applications: `${repo}/Applications`,
  machine: {
    platform: "darwin",
    arch: "arm64",
    uid: 501,
    home: `${repo}/home`,
  },
  tools: {
    launchctl: Bun.which("false") ?? "/usr/bin/false",
    pgrep: Bun.which("false") ?? "/usr/bin/false",
    ditto: Bun.which("ditto") ?? "/usr/bin/ditto",
    osascript: Bun.which("true") ?? "/usr/bin/true",
    tauri: `${CHECKOUT}/node_modules/.bin/tauri`,
    tar: Bun.which("tar") ?? "/usr/bin/tar",
    tarFlags: process.platform === "darwin" ? ["--no-mac-metadata"] : [],
  },
  bun: process.execPath,
  bunVersion: Bun.version,
  env: PAIRS,
});

const BLOCK = 512;

const entriesOf = (tar: Uint8Array): readonly string[] => {
  const text = (from: number, length: number): string =>
    new TextDecoder().decode(tar.subarray(from, from + length)).split("\0")[0]!;
  const names: string[] = [];
  let at = 0;
  while (at + BLOCK <= tar.length && tar[at] !== 0) {
    const kind = text(at + 156, 1);
    const prefix = text(at + 345, 155);
    if (kind !== "x" && kind !== "g")
      names.push(prefix === "" ? text(at, 100) : `${prefix}/${text(at, 100)}`);
    at +=
      BLOCK +
      Math.ceil(Number.parseInt(text(at + 124, 12).trim(), 8) / BLOCK) * BLOCK;
  }
  return names;
};

let root = "";

beforeAll(async () => {
  root = await realpath(await mkdtemp(`${tmpdir()}/tend-channel-`));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const NEVER_RELEASED = "999.0.0";

describe("the version pin (from tooling/release/local-channel.ts)", () => {
  test("the window's own files repeat the one pin, and nothing else holds a version", async () => {
    const pinned = await Promise.all(
      PINS.map(async (pin) =>
        pinnedIn(pin, await readFile(`${CHECKOUT}/${pin.path}`, "utf8")),
      ),
    );
    expect(pinned).toEqual(PINS.map(() => VERSION_PIN));
    const conf = JSON.parse(
      await readFile(`${CHECKOUT}/native/shell/tauri.conf.json`, "utf8"),
    ) as { readonly version?: unknown };
    expect(conf.version).toBeUndefined();
  });

  test("a release takes the next patch past both the pin and what is published, and a head that is the release commit keeps its version", () => {
    expect(releaseVersion("0.1.0", null, "feat: x")).toEqual({
      kind: "version",
      version: "0.1.1",
      bump: true,
    });
    expect(releaseVersion("0.1.4", "0.1.9", "feat: x")).toEqual({
      kind: "version",
      version: "0.1.10",
      bump: true,
    });
    expect(
      releaseVersion("0.1.5", "0.1.4", "chore(release): tend 0.1.5"),
    ).toEqual({ kind: "version", version: "0.1.5", bump: false });
    expect(
      releaseVersion("0.1.5", "0.1.5", "chore(release): tend 0.1.5"),
    ).toEqual({ kind: "version", version: "0.1.6", bump: true });
    expect(releaseVersion("0.1.5", null, "chore(release): tend 0.1.5")).toEqual(
      { kind: "version", version: "0.1.5", bump: false },
    );
    expect(releaseVersion("0.0.1-alpha.3", null, "x")).toEqual({
      kind: "refused",
      why: "packages/world/src/install.ts pins version 0.0.1-alpha.3, not major.minor.patch",
    });
  });

  test("the bump rewrites every pin and commits them alone as the release commit, on a scratch repository", async () => {
    const repo = `${root}/bump`;
    for (const pin of PINS) {
      await mkdir(`${repo}/${pin.path.slice(0, pin.path.lastIndexOf("/"))}`, {
        recursive: true,
      });
      await writeFile(
        `${repo}/${pin.path}`,
        await readFile(`${CHECKOUT}/${pin.path}`, "utf8"),
      );
    }
    await writeFile(`${repo}/other.txt`, "one\n");
    git(repo, ["init", "--quiet", "--initial-branch=main"]);
    git(repo, ["add", "."]);
    git(repo, ["commit", "--quiet", "-m", "first"]);
    await writeFile(
      `${repo}/other.txt`,
      "changed, and not part of the release\n",
    );
    await bumpVersion(
      { world: realWorld(), channel: channelAt(repo) },
      NEVER_RELEASED,
    );
    expect(git(repo, ["log", "-1", "--format=%s"])).toBe(
      `chore(release): tend ${NEVER_RELEASED}`,
    );
    expect(
      git(repo, ["show", "--name-only", "--format=", "HEAD"])
        .split("\n")
        .sort(),
    ).toEqual(PINS.map((pin) => pin.path).sort());
    expect(
      await Promise.all(
        PINS.map(async (pin) =>
          pinnedIn(pin, await readFile(`${repo}/${pin.path}`, "utf8")),
        ),
      ),
    ).toEqual(PINS.map(() => NEVER_RELEASED));
    expect(git(repo, ["status", "--porcelain"])).toBe("M other.txt");
  });
});

describe("pushing the branch it is on (from tooling/release/local-channel.ts pushMain)", () => {
  const cloned = async (
    name: string,
  ): Promise<{
    readonly remote: string;
    readonly mine: string;
    readonly theirs: string;
  }> => {
    const remote = `${root}/${name}.git`;
    git(root, ["init", "--quiet", "--bare", "--initial-branch=main", remote]);
    const mine = `${root}/${name}-mine`;
    await mkdir(mine);
    git(mine, ["init", "--quiet", "--initial-branch=t3/gardens"]);
    await writeFile(`${mine}/a.txt`, "a\n");
    git(mine, ["add", "."]);
    git(mine, ["commit", "--quiet", "-m", "first"]);
    git(mine, ["remote", "add", "origin", remote]);
    git(mine, ["push", "--quiet", "-u", "origin", "t3/gardens"]);
    const theirs = `${root}/${name}-theirs`;
    git(root, ["clone", "--quiet", "--branch", "t3/gardens", remote, theirs]);
    return { remote, mine, theirs };
  };

  test("a push refused as behind rebases, stamps Built-From with the built commit, pushes, and names what landed meanwhile", async () => {
    const { remote, mine, theirs } = await cloned("behind");
    await writeFile(`${theirs}/b.txt`, "b\n");
    git(theirs, ["add", "."]);
    git(theirs, ["commit", "--quiet", "-m", "landed meanwhile"]);
    git(theirs, ["push", "--quiet"]);
    await writeFile(`${mine}/c.txt`, "c\n");
    git(mine, ["add", "."]);
    git(mine, ["commit", "--quiet", "-m", "chore(release): tend 0.1.1"]);
    const built = git(mine, ["rev-parse", "HEAD"]);
    const pushed = await pushBranch(
      { world: realWorld(), channel: channelAt(mine) },
      {
        branch: "t3/gardens",
        upstream: "origin/t3/gardens",
        remoteBranch: "t3/gardens",
      },
    );
    expect(pushed).toEqual({
      kind: "pushed",
      built,
      missed: ["landed meanwhile"],
    });
    expect(
      git(root, [
        "--git-dir",
        remote,
        "log",
        "-1",
        "--format=%s%n%(trailers:key=Built-From,valueonly)",
        "t3/gardens",
      ]),
    ).toBe(`chore(release): tend 0.1.1\n${built}`);
  });

  test("a rebase that conflicts is aborted and named, and the release commit stays local as it was", async () => {
    const { mine, theirs } = await cloned("conflict");
    await writeFile(`${theirs}/a.txt`, "theirs\n");
    git(theirs, ["commit", "--quiet", "-am", "theirs"]);
    git(theirs, ["push", "--quiet"]);
    await writeFile(`${mine}/a.txt`, "mine\n");
    git(mine, ["commit", "--quiet", "-am", "chore(release): tend 0.1.1"]);
    const built = git(mine, ["rev-parse", "HEAD"]);
    const pushed = await pushBranch(
      { world: realWorld(), channel: channelAt(mine) },
      {
        branch: "t3/gardens",
        upstream: "origin/t3/gardens",
        remoteBranch: "t3/gardens",
      },
    );
    expect(pushed).toEqual({ kind: "conflicts", conflicts: ["a.txt"] });
    expect(git(mine, ["rev-parse", "HEAD"])).toBe(built);
  });
});

describe("the artifact (from tooling/release/local-channel.ts releaseLocal)", () => {
  test("a gzip tar of the one app and nothing beside it, also when macOS keeps attributes on the app, signed by the installed tauri signer with a key the test made, verifies against that key only", async () => {
    const repo = `${root}/artifact`;
    const keys = `${root}/keys`;
    await mkdir(keys);
    const made = Bun.spawnSync(
      [
        process.execPath,
        `${CHECKOUT}/node_modules/.bin/tauri`,
        "signer",
        "generate",
        "--ci",
        "-p",
        "a test password",
        "-w",
        `${keys}/test.key`,
      ],
      { env: { PATH, CI: "true" }, stdout: "pipe", stderr: "pipe" },
    );
    expect(made.exitCode).toBe(0);
    const pubkey = (await readFile(`${keys}/test.key.pub`, "utf8")).trim();
    await mkdir(`${repo}/native/shell`, { recursive: true });
    await writeFile(
      `${repo}/native/shell/tauri.conf.json`,
      JSON.stringify({
        productName: "Tend",
        identifier: "dev.tend.window",
        plugins: { updater: { pubkey } },
      }),
    );
    const app = `${repo}/.cache/tend/build/0.1.1+0123456789ab/Tend.app`;
    await mkdir(`${app}/Contents/MacOS`, { recursive: true });
    await writeFile(`${app}/Contents/MacOS/tend-window`, "the window\n");
    await writeFile(`${app}/../manifest.json`, "{}\n");
    if (process.platform === "darwin") {
      for (const marked of [app, `${app}/Contents`])
        Bun.spawnSync([
          "/usr/bin/xattr",
          "-w",
          "dev.tend.test",
          "kept by macOS",
          marked,
        ]);
    }
    const signing = [
      ["TAURI_SIGNING_PRIVATE_KEY", await readFile(`${keys}/test.key`, "utf8")],
      ["TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "a test password"],
    ] as const;
    const artifact = await artifactOf(
      { world: realWorld(), channel: channelAt(repo) },
      app,
      "0.1.1",
      signing,
      "local",
    );
    expect(artifact.tarball).toBe(
      `${repo}/.cache/tend/publish/0.1.1/Tend-0.1.1-macos-arm64.app.tar.gz`,
    );
    const bytes = await readFile(artifact.tarball);
    const listed = entriesOf(Bun.gunzipSync(bytes));
    expect(new Set(listed.map((path) => path.split("/")[0]))).toEqual(
      new Set(["Tend.app"]),
    );
    expect(listed).toContain("Tend.app/Contents/MacOS/tend-window");
    expect(
      verifyMinisign(bytes, artifact.signature, minisignPublicKey(pubkey)!),
    ).toBe(true);
    expect(
      verifyMinisign(
        bytes,
        artifact.signature,
        minisignPublicKey(testSigner().pubkey)!,
      ),
    ).toBe(false);
    const other = testSigner();
    expect(
      verifyMinisign(bytes, other.signature(bytes), minisignPublicKey(pubkey)!),
    ).toBe(false);
  });

  test("the manifest is written last: a folder that holds it holds the artifact and its signature", async () => {
    const folder = `${root}/updates`;
    const stage = `${root}/stage`;
    await mkdir(stage);
    await writeFile(`${stage}/Tend-0.1.1-macos-arm64.app.tar.gz`, "the tar");
    const order: string[] = [];
    const world = realWorld();
    const files = {
      ...world.files,
      writeAtomic: async (path: string, bytes: Uint8Array) => {
        order.push(path.slice(folder.length + 1));
        await world.files.writeAtomic(path, bytes);
      },
    };
    await placed(
      files,
      folder,
      {
        tarball: `${stage}/Tend-0.1.1-macos-arm64.app.tar.gz`,
        signature: "c2ln",
      },
      {
        version: "0.1.1",
        notes: "0.1.1+0123456789ab",
        pub_date: "2026-11-19T00:00:00.000Z",
        commit: "abc",
        platforms: {
          "darwin-aarch64": {
            url: "http://127.0.0.1:5197/Tend-0.1.1-macos-arm64.app.tar.gz",
            signature: "c2ln",
          },
        },
      },
    );
    expect(order).toEqual([
      "Tend-0.1.1-macos-arm64.app.tar.gz",
      "Tend-0.1.1-macos-arm64.app.tar.gz.sig",
      MANIFEST_NAME,
    ]);
  });
});

describe("the channel's server (from tooling/release/local-channel.ts serveUpdates)", () => {
  test("serves the folder's files on loopback, and nothing partial, hidden, outside it or not a GET", async () => {
    const folder = `${root}/served`;
    await mkdir(folder);
    await writeFile(`${folder}/x.tar.gz.partial`, "half");
    await writeFile(`${root}/secret.txt`, "outside");
    const bound = listenLoopback(
      "127.0.0.1",
      0,
      updatesServed(realWorld().files, folder),
    );
    if (bound.kind !== "bound") throw new Error(bound.why);
    try {
      const at = `http://127.0.0.1:${bound.port}`;
      for (const method of ["GET", "HEAD"]) {
        const empty = await fetch(`${at}/latest.json`, { method });
        expect([empty.status, await empty.text()]).toEqual([204, ""]);
      }
      await writeFile(
        `${folder}/latest.json`,
        JSON.stringify({ version: "0.1.1" }),
      );
      const got = await fetch(`${at}/latest.json`);
      expect([got.status, await got.text()]).toEqual([
        200,
        '{"version":"0.1.1"}',
      ]);
      const refused = await Promise.all([
        fetch(`${at}/x.tar.gz.partial`),
        fetch(`${at}/..%2Fsecret.txt`),
        fetch(`${at}/latest.json`, { method: "POST" }),
        fetch(`${at}/missing.json`),
      ]);
      expect(refused.map((one) => one.status)).toEqual([404, 404, 404, 404]);
    } finally {
      await bound.close();
    }
    expect(
      listenLoopback("0.0.0.0", 0, updatesServed(realWorld().files, folder)),
    ).toEqual({
      kind: "refused",
      why: "The local update channel serves loopback only, not 0.0.0.0",
    });
  });
});
