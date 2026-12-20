import { describe, expect, test } from "bun:test";

import { BuildId, manifestOf } from "../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../packages/world/src/fake";
import {
  parseCommitId,
  type CommitId,
  type Command,
  type Output,
  type Processes,
} from "../../../packages/world/src/index";
import { VERSION_PIN } from "../../../packages/world/src/install";
import { infoPlist } from "../../pack/src/app";
import { filesUnder } from "../../pack/src/index";
import type { Channel, ChannelWorld, Made } from "./index";
import { minisignPublicKey, verifyMinisign } from "./minisign";
import {
  assetUrlOf,
  feedOf,
  releaseAskedOf,
  releaseBuild,
  releaseSign,
  type Make,
  type ReleaseAsked,
  type ReleaseCommand,
  type ReleaseTools,
} from "./release";
import { testSigner, type Signer } from "./test-signer";

const HOME = "/Users/runner";
const REPO = "/checkout";
const MOVED = "/runner/work/tend/tend";
const BUN = "/opt/bun/bin/bun";
const TOOLS: ReleaseTools = {
  codesign: "/usr/bin/codesign",
  xcrun: "/usr/bin/xcrun",
};
const CONF = { name: "Tend", identifier: "dev.tend.window" };
const VERSION = VERSION_PIN;
const SHA = "b0117c0ffee1b0117c0ffee1b0117c0ffee1b011";
const OTHER_SHA = "0".repeat(40);
const BUILD = BuildId.spelled(`${VERSION}+0123456789ab`);
const APP_PLACE = `.cache/tend/build/${BUILD}/Tend.app`;
const APP = `${REPO}/${APP_PLACE}`;
const FEED =
  "https://github.com/someone/tend/releases/latest/download/latest.json";
const ASSET = `Tend-${VERSION}-macos-arm64.app.tar.gz`;
const ASSET_URL = `https://github.com/someone/tend/releases/download/v${VERSION}/${ASSET}`;
const BUILT_RECORD = `${REPO}/.cache/tend/release/built.json`;
const SIGNED_RECORD = `${REPO}/.cache/tend/release/signed.json`;
const OUT = `${REPO}/.cache/tend/release/v${VERSION}`;
const KEY: readonly (readonly [string, string])[] = [
  ["TAURI_SIGNING_PRIVATE_KEY", "a test key"],
  ["TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "a test password"],
];
const DEVELOPER_ID = "Developer ID Application: Someone (TEAM123456)";
const NOTARIZED = `Executable=${APP}/Contents/MacOS/tend-window\nIdentifier=dev.tend.window\nAuthority=${DEVELOPER_ID}\nAuthority=Developer ID Certification Authority\nAuthority=Apple Root CA\nTeamIdentifier=TEAM123456\n`;

const commitOf = (text: string): CommitId => {
  const commit = parseCommitId(text);
  if (typeof commit !== "string") throw new Error(`${text} is no commit`);
  return commit;
};

const ASKED: ReleaseAsked = {
  repository: { owner: "someone", name: "tend" },
  commit: commitOf(SHA),
  version: VERSION,
};

const BUILDING: Channel = {
  repo: REPO,
  applications: "/Applications",
  machine: { platform: "darwin", arch: "arm64", uid: 501, home: HOME },
  tools: {
    launchctl: "/bin/launchctl",
    pgrep: "/usr/bin/pgrep",
    ditto: "/usr/bin/ditto",
    osascript: "/usr/bin/osascript",
    tauri: `${REPO}/node_modules/.bin/tauri`,
    tar: "/usr/bin/tar",
    tarFlags: ["--no-mac-metadata"],
  },
  bun: BUN,
  bunVersion: "1.5.0",
  env: [
    ["PATH", "/usr/bin:/bin"],
    ["HOME", HOME],
  ],
};

const SIGNING: Channel = { ...BUILDING, env: [...BUILDING.env, ...KEY] };

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const ended = (code: number, said: string): Output =>
  code === 0
    ? {
        exit: { kind: "code", code },
        stdout: encoded(said),
        stderr: new Uint8Array(),
      }
    : {
        exit: { kind: "code", code },
        stdout: new Uint8Array(),
        stderr: encoded(said),
      };
const commands = (ran: readonly Command[]): readonly string[] =>
  ran.map((cmd) => [cmd.program.split("/").at(-1), ...cmd.args].join(" "));

type Signed = { said: string; stapled: boolean; verified: boolean };

type Bench = {
  readonly bench: FakeWorld;
  readonly world: ChannelWorld;
  readonly ran: Command[];
  readonly said: string[];
  readonly signer: Signer;
  readonly feeds: string[];
  readonly signed: Signed;
};

const PINNED: readonly (readonly [string, string])[] = [
  [
    "packages/world/src/install.ts",
    `export const VERSION_PIN = "${VERSION}"\n`,
  ],
  [
    "native/shell/Cargo.toml",
    `[package]\nname = "tend-window"\nversion = "${VERSION}"\n`,
  ],
  [
    "native/shell/Cargo.lock",
    `[[package]]\nname = "tend-window"\nversion = "${VERSION}"\n`,
  ],
];

const benched = async (): Promise<Bench> => {
  const bench = fakeWorld(FAKE_START);
  const signer = testSigner();
  const write = (path: string, body: string) =>
    bench.files.writeAtomic(path, encoded(body));
  await write(
    `${REPO}/native/shell/tauri.conf.json`,
    JSON.stringify({
      productName: CONF.name,
      identifier: CONF.identifier,
      plugins: { updater: { pubkey: testSigner().pubkey } },
    }),
  );
  for (const [path, body] of PINNED) await write(`${REPO}/${path}`, body);
  bench.processes.scriptArgs("git", ["status", "--porcelain"], {
    kind: "ends",
    output: ended(0, ""),
  });
  bench.processes.scriptArgs("git", ["rev-parse", "HEAD"], {
    kind: "ends",
    output: ended(0, `${SHA}\n`),
  });
  const signed: Signed = { said: NOTARIZED, stapled: true, verified: true };
  const ran: Command[] = [];
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd, signal) => {
      ran.push(cmd);
      if (cmd.program === BUILDING.tools.tar) {
        await bench.files.writeAtomic(
          cmd.args[1]!,
          encoded(`a tar of ${cmd.args.at(-2)}/${cmd.args.at(-1)}`),
        );
        return ended(0, "");
      }
      if (
        cmd.program === BUN &&
        cmd.args[0]!.endsWith("/node_modules/.bin/tauri")
      ) {
        const tarball = cmd.args[3]!;
        await bench.files.writeAtomic(
          `${tarball}.sig`,
          encoded(signer.signature(await bench.files.read(tarball))),
        );
        return ended(0, "");
      }
      if (cmd.program === TOOLS.codesign && cmd.args[0] === "--display")
        return {
          exit: { kind: "code", code: 0 },
          stdout: new Uint8Array(),
          stderr: encoded(signed.said),
        };
      if (cmd.program === TOOLS.codesign)
        return signed.verified
          ? ended(0, "")
          : ended(3, "a sealed resource is missing or invalid");
      if (cmd.program === TOOLS.xcrun)
        return signed.stapled
          ? ended(0, "The validate action worked!")
          : ended(
              65,
              `${cmd.args.at(-1)} does not have a ticket stapled to it.`,
            );
      return bench.processes.run(cmd, signal);
    },
  };
  return {
    bench,
    world: {
      files: bench.files,
      processes,
      http: bench.http,
      clock: bench.clock,
    },
    ran,
    said: [],
    signer,
    feeds: [],
    signed,
  };
};

type Shape = {
  readonly made: (made: Made & { readonly kind: "made" }) => Made;
  readonly window: (feed: string) => string;
  readonly daemon: string;
  readonly plist: string;
};

const SHAPE: Shape = {
  made: (one) => one,
  window: (feed) => `the window, checking ${feed}`,
  daemon: `var TEND_BUILT_AS = "${BUILD}", TEND_FROM_AS = "${SHA}"`,
  plist: infoPlist(CONF, BUILD),
};

const made =
  (held: Bench, changed: Partial<Shape> = {}): Make =>
  async (feed, publicKey) => {
    const shape = { ...SHAPE, ...changed };
    held.feeds.push(feed);
    await held.bench.files.writeAtomic(
      `${APP}/Contents/Info.plist`,
      encoded(shape.plist),
    );
    await held.bench.files.writeAtomic(
      `${APP}/Contents/MacOS/tend-window`,
      encoded(shape.window(feed) + " " + publicKey),
    );
    await held.bench.files.writeAtomic(
      `${APP}/Contents/MacOS/tend-daemon`,
      encoded(shape.daemon),
    );
    return shape.made({
      kind: "made",
      build: BUILD,
      commit: commitOf(SHA),
      app: APP,
      failed: [],
    });
  };

const withPublicKey = (held: Bench, channel: Channel): Channel => ({
  ...channel,
  env: [...channel.env, ["TEND_UPDATER_PUBLIC_KEY", held.signer.pubkey]],
});

const builtBy = async (
  held: Bench,
  make: Make = made(held),
  channel: Channel = BUILDING,
): Promise<boolean> =>
  releaseBuild(held.world, withPublicKey(held, channel), ASKED, make, (line) =>
    held.said.push(line),
  );

const signedBy = async (
  held: Bench,
  channel: Channel = SIGNING,
): Promise<boolean> =>
  releaseSign(
    held.world,
    withPublicKey(held, channel),
    ASKED,
    TOOLS,
    "sign",
    (line) => held.said.push(line),
  );

const UNSIGNED_SIG = `${REPO}/.cache/tend/publish/${VERSION}/${ASSET}.sig`;

const otherVersion = infoPlist(CONF, BUILD).replaceAll(
  `<string>${VERSION}</string>`,
  "<string>9.9.9</string>",
);

describe("what the release command is asked", () => {
  test("a stage, a GitHub repository, the full commit and the version; the feed and the asset are that repository's releases", () => {
    expect(releaseAskedOf(["build", "someone/tend", SHA, VERSION])).toEqual({
      kind: "asked",
      stage: "build",
      asked: ASKED,
    });
    expect([
      feedOf(ASKED.repository),
      assetUrlOf(ASKED.repository, VERSION),
    ]).toEqual([FEED, ASSET_URL]);
    const other = releaseAskedOf(["sign", "some-one/te.nd_2", SHA, VERSION]);
    expect(
      other.kind === "asked"
        ? [other.stage, feedOf(other.asked.repository)]
        : other,
    ).toEqual([
      "sign",
      "https://github.com/some-one/te.nd_2/releases/latest/download/latest.json",
    ]);
  });

  test("anything else is refused before anything runs", () => {
    const usage: ReleaseCommand = {
      kind: "refused",
      why: "usage: bun run apps/channel/src/release-main.ts build|sign|sign-adhoc <owner>/<repository> <commit> <version>",
    };
    expect(releaseAskedOf([])).toEqual(usage);
    expect(releaseAskedOf(["publish", "someone/tend", SHA, VERSION])).toEqual(
      usage,
    );
    expect(releaseAskedOf(["build", "someone/tend", SHA])).toEqual(usage);
    expect(
      releaseAskedOf(["build", "someone/tend", SHA, VERSION, "--untested"]),
    ).toEqual({
      kind: "refused",
      why: "a release is never untested: the workflow runs the gates on this commit before it builds",
    });
    const repositories = [
      "someone",
      "someone/tend/x",
      "-someone/tend",
      "some--one/tend",
      "someone/..",
      "someone/te nd",
      "someone/tend?x=1",
      "someone@evil/tend",
      "",
    ];
    expect(
      repositories.map((repository) =>
        releaseAskedOf(["build", repository, SHA, VERSION]),
      ),
    ).toEqual(
      repositories.map((repository) => ({
        kind: "refused",
        why: `${repository} is not a GitHub repository written owner/name`,
      })),
    );
    expect(
      releaseAskedOf(["build", "someone/tend", "b0117c0", VERSION]),
    ).toEqual({ kind: "refused", why: "b0117c0 is not a full commit id" });
    expect(
      releaseAskedOf(["build", "someone/tend", SHA, "0.1.5-rc.1"]),
    ).toEqual({
      kind: "refused",
      why: "0.1.5-rc.1 is not a release version, major.minor.patch",
    });
  });
});

describe("the build stage, which holds no signing key", () => {
  test("builds the app for the repository's feed from the asked commit, and records only what names it, no path", async () => {
    const held = await benched();
    expect(await builtBy(held)).toBe(true);
    expect(held.feeds).toEqual([FEED]);
    expect(JSON.parse(text(await held.bench.files.read(BUILT_RECORD)))).toEqual(
      {
        repository: "someone/tend",
        commit: SHA,
        version: VERSION,
        build: BUILD,
      },
    );
    expect(held.said).toEqual([
      `Built ${BUILD} from ${SHA}; it checks for updates at ${FEED}`,
      `App: ${APP_PLACE}`,
      "Record: .cache/tend/release/built.json",
    ]);
    expect(
      held.ran.filter((cmd) =>
        cmd.env.some(([name]) => name.startsWith("TAURI_")),
      ),
    ).toEqual([]);
  });

  test("refuses a key in its environment, another machine, a tree with changes, another head, and pins of another version, before anything is built", async () => {
    const cases: readonly {
      readonly change: (held: Bench) => Promise<void> | void;
      readonly channel: Channel;
      readonly why: string;
    }[] = [
      {
        change: () => {},
        channel: SIGNING,
        why: "the build stage holds TAURI_SIGNING_PRIVATE_KEY and TAURI_SIGNING_PRIVATE_KEY_PASSWORD; give the signing key to the sign stage only",
      },
      {
        change: () => {},
        channel: { ...BUILDING, machine: { ...BUILDING.machine, arch: "x64" } },
        why: "a release is built on darwin-arm64, and this is darwin-x64",
      },
      {
        change: (held) =>
          held.bench.processes.scriptArgs("git", ["status", "--porcelain"], {
            kind: "ends",
            output: ended(0, "?? stray.txt\n"),
          }),
        channel: BUILDING,
        why: `${REPO} has changes or untracked files, and a release is built from its commit alone`,
      },
      {
        change: (held) =>
          held.bench.processes.scriptArgs("git", ["rev-parse", "HEAD"], {
            kind: "ends",
            output: ended(0, `${OTHER_SHA}\n`),
          }),
        channel: BUILDING,
        why: `${REPO} is at ${OTHER_SHA}, not ${SHA}`,
      },
      {
        change: (held) =>
          held.bench.files.writeAtomic(
            `${REPO}/native/shell/Cargo.lock`,
            encoded('[[package]]\nname = "tend-window"\nversion = "0.0.0"\n'),
          ),
        channel: BUILDING,
        why: `native/shell/Cargo.lock pins 0.0.0, not ${VERSION}`,
      },
    ];
    for (const one of cases) {
      const held = await benched();
      await one.change(held);
      expect(await builtBy(held, made(held), one.channel)).toBe(false);
      expect([
        held.said,
        held.feeds,
        (await held.bench.files.kind(BUILT_RECORD)).kind,
      ]).toEqual([[`Nothing was released: ${one.why}`], [], "missing"]);
    }
  });

  test("refuses a build missing a target, of another commit, name or place, or an app not bound to the version, the commit and the feed", async () => {
    const cases: readonly {
      readonly shape: Partial<Shape>;
      readonly why: string;
    }[] = [
      {
        shape: { made: (one) => ({ ...one, failed: ["linux-arm64"] }) },
        why: "linux-arm64 did not build, and a release ships every target",
      },
      {
        shape: {
          made: () => ({
            kind: "refused",
            why: "the page did not build: boom",
          }),
        },
        why: "the page did not build: boom",
      },
      {
        shape: { made: (one) => ({ ...one, commit: commitOf(OTHER_SHA) }) },
        why: `the daemon says it was built from ${OTHER_SHA}, not ${SHA}`,
      },
      {
        shape: {
          made: (one) => ({
            ...one,
            build: BuildId.spelled("0.0.0+0123456789ab"),
          }),
        },
        why: `0.0.0+0123456789ab is not a build of ${VERSION}, written ${VERSION}+ and its 12-letter source digest`,
      },
      {
        shape: {
          made: (one) => ({
            ...one,
            build: BuildId.spelled(`${VERSION}+0123456789ab-dirty`),
          }),
        },
        why: `${VERSION}+0123456789ab-dirty is not a build of ${VERSION}, written ${VERSION}+ and its 12-letter source digest`,
      },
      {
        shape: { made: (one) => ({ ...one, app: "/elsewhere/Tend.app" }) },
        why: `the build put its app at /elsewhere/Tend.app, not ${APP_PLACE}`,
      },
      {
        shape: { plist: infoPlist(CONF, `${VERSION}+ffffffffffff`) },
        why: `${APP_PLACE} names build ${VERSION}+ffffffffffff, not ${BUILD}`,
      },
      {
        shape: { plist: otherVersion },
        why: `${APP_PLACE} is version 9.9.9, not ${VERSION}`,
      },
      {
        shape: {
          daemon: `var TEND_BUILT_AS = "${BUILD}", TEND_FROM_AS = "${OTHER_SHA}"`,
        },
        why: `${APP_PLACE}/Contents/MacOS/tend-daemon does not say it is ${BUILD} from ${SHA}`,
      },
      {
        shape: {
          daemon: `var TEND_BUILT_AS = "${VERSION}+ffffffffffff", TEND_FROM_AS = "${SHA}"`,
        },
        why: `${APP_PLACE}/Contents/MacOS/tend-daemon does not say it is ${BUILD} from ${SHA}`,
      },
      {
        shape: {
          window: () =>
            "the window, checking http://127.0.0.1:5197/latest.json",
        },
        why: `${APP_PLACE}/Contents/MacOS/tend-window does not check for updates at ${FEED}`,
      },
      {
        shape: {
          window: (feed) => `${feed} and http://127.0.0.1:5197/latest.json`,
        },
        why: `${APP_PLACE}/Contents/MacOS/tend-window still names the local update channel http://127.0.0.1:5197/latest.json`,
      },
    ];
    for (const one of cases) {
      const held = await benched();
      expect(await builtBy(held, made(held, one.shape))).toBe(false);
      expect([
        held.said,
        (await held.bench.files.kind(BUILT_RECORD)).kind,
      ]).toEqual([[`Nothing was released: ${one.why}`], "missing"]);
    }
  });

  test("refuses when the head moved while it built", async () => {
    const held = await benched();
    const moving: Make = async (feed, publicKey) => {
      const answer = await made(held)(feed, publicKey);
      held.bench.processes.scriptArgs("git", ["rev-parse", "HEAD"], {
        kind: "ends",
        output: ended(0, `${OTHER_SHA}\n`),
      });
      return answer;
    };
    expect(await builtBy(held, moving)).toBe(false);
    expect(held.said).toEqual([
      `Nothing was released: ${REPO} is at ${OTHER_SHA}, not ${SHA}`,
    ]);
  });
});

describe("the signing stages require a verified app and hold the updater key", () => {
  const signedAfterBuild = async (): Promise<Bench> => {
    const held = await benched();
    expect(await builtBy(held)).toBe(true);
    held.said.length = 0;
    held.ran.length = 0;
    return held;
  };

  test("only an explicit ad hoc Mac release accepts ad hoc code, still requiring a verified updater signature", async () => {
    expect(
      releaseAskedOf(["sign-adhoc", "someone/tend", SHA, VERSION]),
    ).toEqual({ kind: "asked", stage: "sign-adhoc", asked: ASKED });
    const adhoc = (held: Bench, channel: Channel) =>
      releaseSign(
        held.world,
        withPublicKey(held, channel),
        ASKED,
        TOOLS,
        "sign-adhoc",
        (line) => held.said.push(line),
      );
    const app = await signedAfterBuild();
    app.signed.said = "Signature=adhoc\nTeamIdentifier=not set\n";
    app.signed.stapled = false;
    expect(await signedBy(app)).toBe(false);
    expect(await adhoc(app, BUILDING)).toBe(false);
    expect(await adhoc(app, SIGNING)).toBe(true);
    const manifest = manifestOf(
      await app.bench.files.read(`${OUT}/latest.json`),
    )!;
    const bytes = await app.bench.files.read(`${OUT}/${ASSET}`);
    const signature = manifest.platforms["darwin-aarch64"].signature;
    const key = minisignPublicKey(app.signer.pubkey)!;
    expect(verifyMinisign(bytes, signature, key)).toBe(true);
    expect(verifyMinisign(new Uint8Array([...bytes, 0]), signature, key)).toBe(
      false,
    );
    expect(
      JSON.parse(text(await app.bench.files.read(SIGNED_RECORD))).signedBy,
    ).toBe("adhoc");
    const invalid = await signedAfterBuild();
    expect(await adhoc(invalid, SIGNING)).toBe(false);
    invalid.signed.said = app.signed.said;
    invalid.signed.verified = false;
    expect(await adhoc(invalid, SIGNING)).toBe(false);
  });

  test("checks the app, signs its tarball with the key the shell trusts, and writes the release's assets and latest.json pointing at them", async () => {
    const held = await signedAfterBuild();
    expect(await signedBy(held)).toBe(true);
    const manifest = manifestOf(
      await held.bench.files.read(`${OUT}/latest.json`),
    )!;
    expect(manifest).toEqual({
      version: VERSION,
      notes: BUILD,
      pub_date: new Date(FAKE_START).toISOString(),
      commit: SHA,
      platforms: {
        "darwin-aarch64": {
          url: ASSET_URL,
          signature: manifest.platforms["darwin-aarch64"].signature,
        },
      },
    });
    const tarball = await held.bench.files.read(`${OUT}/${ASSET}`);
    expect(text(tarball)).toBe(
      `a tar of ${REPO}/.cache/tend/build/${BUILD}/Tend.app`,
    );
    expect(
      verifyMinisign(
        tarball,
        manifest.platforms["darwin-aarch64"].signature,
        minisignPublicKey(held.signer.pubkey)!,
      ),
    ).toBe(true);
    expect(
      text(await held.bench.files.read(`${OUT}/${ASSET}.sig`)).trim(),
    ).toBe(manifest.platforms["darwin-aarch64"].signature);
    expect((await held.bench.files.list(OUT)).sort()).toEqual([
      `${OUT}/${ASSET}`,
      `${OUT}/${ASSET}.sig`,
      `${OUT}/latest.json`,
    ]);
    expect(
      JSON.parse(text(await held.bench.files.read(SIGNED_RECORD))),
    ).toEqual({
      repository: "someone/tend",
      commit: SHA,
      version: VERSION,
      build: BUILD,
      feed: FEED,
      signedBy: DEVELOPER_ID,
      assets: [`${OUT}/${ASSET}`, `${OUT}/${ASSET}.sig`, `${OUT}/latest.json`],
    });
    expect(held.said).toEqual([
      `Signed ${BUILD} for v${VERSION}; the app inside is notarized and signed by ${DEVELOPER_ID}`,
      `Assets: ${OUT}`,
      `Record: ${SIGNED_RECORD}`,
    ]);
  });

  test("signs on another runner, in another checkout, from the record and the app carried there, at the place the build names", async () => {
    const held = await signedAfterBuild();
    for (const path of await filesUnder(held.bench.files, REPO, () => true))
      await held.bench.files.writeAtomic(
        `${MOVED}${path.slice(REPO.length)}`,
        await held.bench.files.read(path),
      );
    await held.bench.files.remove(REPO);
    expect(await signedBy(held, { ...SIGNING, repo: MOVED })).toBe(true);
    expect(
      text(
        await held.bench.files.read(
          `${MOVED}/.cache/tend/release/v${VERSION}/${ASSET}`,
        ),
      ),
    ).toBe(`a tar of ${MOVED}/${APP_PLACE}`);
    expect(
      manifestOf(
        await held.bench.files.read(
          `${MOVED}/.cache/tend/release/v${VERSION}/latest.json`,
        ),
      )!.platforms["darwin-aarch64"].url,
    ).toBe(ASSET_URL);
  });

  test("only the tauri signer sees the key; nothing is pushed, tagged, installed, served or poked", async () => {
    const held = await signedAfterBuild();
    expect(await signedBy(held)).toBe(true);
    const seeing = held.ran.filter((cmd) =>
      cmd.env.some(([name]) => name.startsWith("TAURI_")),
    );
    expect(commands(seeing)).toEqual([
      `bun ${BUILDING.tools.tauri} signer sign ${REPO}/.cache/tend/publish/${VERSION}/${ASSET}`,
    ]);
    expect(
      seeing[0]!.env.filter(([name]) => name.startsWith("TAURI_")),
    ).toEqual([...KEY]);
    expect(
      commands(held.ran).filter((one) =>
        /^(git (push|tag|commit|fetch)|launchctl|osascript|ditto)/.test(one),
      ),
    ).toEqual([]);
    expect(await held.bench.files.kind(`${REPO}/.cache/tend/updates`)).toEqual({
      kind: "missing",
    });
  });

  test("never reads a key file: with no key in its environment it refuses, even when ~/.tauri holds one", async () => {
    const held = await signedAfterBuild();
    await held.bench.files.writeAtomic(
      `${HOME}/.tauri/tend.key`,
      encoded("a personal key"),
    );
    await held.bench.files.writeAtomic(
      `${HOME}/.tauri/tend.key.password`,
      encoded("a personal password"),
    );
    for (const env of [BUILDING.env, [...BUILDING.env, KEY[0]!]]) {
      held.said.length = 0;
      expect(await signedBy(held, { ...BUILDING, env })).toBe(false);
      expect(held.said).toEqual([
        "Nothing was released: the sign stage signs with TAURI_SIGNING_PRIVATE_KEY and TAURI_SIGNING_PRIVATE_KEY_PASSWORD from its environment, and they are not both set; no key file is read",
      ]);
    }
    expect((await held.bench.files.kind(UNSIGNED_SIG)).kind).toBe("missing");
  });

  test("refuses an app that is ad-hoc, signed by anyone but a Developer ID, not notarized, or broken", async () => {
    const cases: readonly {
      readonly change: (signed: Signed) => void;
      readonly why: string;
    }[] = [
      {
        change: (signed) =>
          (signed.said = `Executable=${APP}/Contents/MacOS/tend-window\nSignature=adhoc\nTeamIdentifier=not set\n`),
        why: `${APP_PLACE} is not signed with a Developer ID: Executable=${APP}/Contents/MacOS/tend-window\nSignature=adhoc\nTeamIdentifier=not set`,
      },
      {
        change: (signed) =>
          (signed.said =
            "Authority=Apple Development: someone@example.invalid (ABCDE12345)\nAuthority=Apple Worldwide Developer Relations Certification Authority\nAuthority=Apple Root CA\n"),
        why: `${APP_PLACE} is not signed with a Developer ID: Authority=Apple Development: someone@example.invalid (ABCDE12345)\nAuthority=Apple Worldwide Developer Relations Certification Authority\nAuthority=Apple Root CA`,
      },
      {
        change: (signed) =>
          (signed.said =
            "Authority=Developer ID Installer: Someone (TEAM123456)\nAuthority=Developer ID Certification Authority\nAuthority=Apple Root CA\n"),
        why: `${APP_PLACE} is not signed with a Developer ID: Authority=Developer ID Installer: Someone (TEAM123456)\nAuthority=Developer ID Certification Authority\nAuthority=Apple Root CA`,
      },
      {
        change: (signed) =>
          (signed.said = `Authority=${DEVELOPER_ID}\nAuthority=Apple Root CA\n`),
        why: `${APP_PLACE} is not signed with a Developer ID: Authority=${DEVELOPER_ID}\nAuthority=Apple Root CA`,
      },
      {
        change: (signed) => (signed.stapled = false),
        why: `${APP_PLACE} carries no valid notarization ticket: ${APP} does not have a ticket stapled to it.`,
      },
      {
        change: (signed) => (signed.verified = false),
        why: `${APP_PLACE} does not verify its signature: a sealed resource is missing or invalid`,
      },
    ];
    for (const one of cases) {
      const held = await signedAfterBuild();
      one.change(held.signed);
      expect(await signedBy(held)).toBe(false);
      expect([
        held.said,
        (await held.bench.files.kind(OUT)).kind,
        (await held.bench.files.kind(SIGNED_RECORD)).kind,
      ]).toEqual([[`Nothing was released: ${one.why}`], "missing", "missing"]);
      expect((await held.bench.files.kind(UNSIGNED_SIG)).kind).toBe("missing");
    }
  });

  test("refuses a missing or tampered record, a path it names, and an app swapped, retagged or reached through a link", async () => {
    const record = (value: Record<string, string>) => async (held: Bench) =>
      held.bench.files.writeAtomic(
        BUILT_RECORD,
        encoded(JSON.stringify(value)),
      );
    const whole = {
      repository: "someone/tend",
      commit: SHA,
      version: VERSION,
      build: BUILD,
    };
    const cases: readonly {
      readonly change: (held: Bench) => Promise<void>;
      readonly why: string;
    }[] = [
      {
        change: (held) => held.bench.files.remove(BUILT_RECORD),
        why: `.cache/tend/release/built.json is missing or not JSON; run the build stage first`,
      },
      {
        change: record({ ...whole, app: "/elsewhere/Tend.app" }),
        why: ".cache/tend/release/built.json holds app, and a build record holds only repository, commit, version and build; the app's place comes from the build's name",
      },
      {
        change: record({
          repository: "someone/tend",
          commit: SHA,
          version: VERSION,
        }),
        why: ".cache/tend/release/built.json holds no build; a build record holds repository, commit, version and build as text",
      },
      {
        change: record({ ...whole, commit: OTHER_SHA }),
        why: `.cache/tend/release/built.json records someone/tend ${OTHER_SHA} ${VERSION}, not someone/tend ${SHA} ${VERSION}`,
      },
      {
        change: record({ ...whole, build: "../../../../elsewhere" }),
        why: `../../../../elsewhere is not a build of ${VERSION}, written ${VERSION}+ and its 12-letter source digest`,
      },
      {
        change: record({ ...whole, build: `${VERSION}+ffffffffffff` }),
        why: `.cache/tend/build/${VERSION}+ffffffffffff/Tend.app is not there; carry the app the build stage made`,
      },
      {
        change: (held) =>
          held.bench.files.writeAtomic(
            `${APP}/Contents/Info.plist`,
            encoded(infoPlist(CONF, `${VERSION}+ffffffffffff`)),
          ),
        why: `${APP_PLACE} names build ${VERSION}+ffffffffffff, not ${BUILD}`,
      },
      {
        change: (held) =>
          held.bench.files.writeAtomic(
            `${APP}/Contents/Info.plist`,
            encoded(otherVersion),
          ),
        why: `${APP_PLACE} is version 9.9.9, not ${VERSION}`,
      },
      {
        change: (held) =>
          held.bench.files.writeAtomic(
            `${APP}/Contents/MacOS/tend-daemon`,
            encoded("another daemon"),
          ),
        why: `${APP_PLACE}/Contents/MacOS/tend-daemon does not say it is ${BUILD} from ${SHA}`,
      },
      {
        change: async (held) => {
          await held.bench.files.remove(`${REPO}/.cache/tend/build/${BUILD}`);
          await held.bench.files.symlink(
            "/elsewhere",
            `${REPO}/.cache/tend/build/${BUILD}`,
          );
        },
        why: `.cache/tend/build/${BUILD} is a link, and the app is signed only where the build stage put it`,
      },
    ];
    for (const one of cases) {
      const held = await signedAfterBuild();
      await one.change(held);
      expect(await signedBy(held)).toBe(false);
      expect([
        held.said,
        (await held.bench.files.kind(OUT)).kind,
        (await held.bench.files.kind(SIGNED_RECORD)).kind,
      ]).toEqual([[`Nothing was released: ${one.why}`], "missing", "missing"]);
      expect((await held.bench.files.kind(UNSIGNED_SIG)).kind).toBe("missing");
    }
  });

  test("refuses a tree that changed or a head that moved since the build", async () => {
    const dirty = await signedAfterBuild();
    dirty.bench.processes.scriptArgs("git", ["status", "--porcelain"], {
      kind: "ends",
      output: ended(0, " M apps/x.ts\n"),
    });
    expect(await signedBy(dirty)).toBe(false);
    const moved = await signedAfterBuild();
    moved.bench.processes.scriptArgs("git", ["rev-parse", "HEAD"], {
      kind: "ends",
      output: ended(0, `${OTHER_SHA}\n`),
    });
    expect(await signedBy(moved)).toBe(false);
    expect([dirty.said, moved.said]).toEqual([
      [
        `Nothing was released: ${REPO} has changes or untracked files, and a release is built from its commit alone`,
      ],
      [`Nothing was released: ${REPO} is at ${OTHER_SHA}, not ${SHA}`],
    ]);
  });
});

test("a release refuses an unset verification key and the local development key, including re-encoded comments", async () => {
  for (const key of ["", "bad", "local", "rewritten"]) {
    const held = await benched();
    const local = JSON.parse(
      text(await held.bench.files.read(`${REPO}/native/shell/tauri.conf.json`)),
    ).plugins.updater.pubkey;
    const rewritten = Buffer.from(
      "untrusted comment: changed\n" +
        Buffer.from(local, "base64").toString().split("\n").slice(1).join("\n"),
    ).toString("base64");
    const input =
      new Map([
        ["local", local],
        ["rewritten", rewritten],
      ]).get(key) ?? key;
    expect(
      await builtBy(held, made(held), {
        ...BUILDING,
        env: [...BUILDING.env, ["TEND_UPDATER_PUBLIC_KEY", input]],
      }),
    ).toBe(false);
    expect(held.feeds).toEqual([]);
  }
});
