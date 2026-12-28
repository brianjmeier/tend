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
import { artifactOf, MANIFEST_NAME, placed } from "./artifact";
import { minisignPublicKey, verifyMinisign } from "./minisign";
import { PINS, pinnedIn } from "./pins";
import { testSigner } from "./test-signer";

const CHECKOUT = resolve(import.meta.dir, "../../..");
const PATH = process.env.PATH ?? "/usr/bin:/bin";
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

describe("the version pin", () => {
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
});

describe("the artifact", () => {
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
    const signedFor = (trusted: string) =>
      artifactOf(
        realWorld(),
        {
          repo,
          machine: { platform: process.platform, arch: process.arch },
          tools: {
            tauri: `${CHECKOUT}/node_modules/.bin/tauri`,
            tar: Bun.which("tar") ?? "/usr/bin/tar",
            tarFlags:
              process.platform === "darwin" ? ["--no-mac-metadata"] : [],
          },
          bun: process.execPath,
          env: [["PATH", PATH]],
        },
        app,
        "0.1.1",
        signing,
        trusted,
      );
    await expect(signedFor(testSigner().pubkey)).rejects.toThrow(
      "The archive does not verify against the production updater key.",
    );
    const artifact = await signedFor(pubkey);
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
            url: "https://example.test/Tend-0.1.1-macos-arm64.app.tar.gz",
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
