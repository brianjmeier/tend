import {
  archiveOf,
  driverFetched,
  helperBuilt,
  writeFaces,
  writePinned,
  type Fetched,
  type HelperBuilt,
} from "./mac-driver-fixture";
import { drawnSize, SHEETS } from "../../app/src/face/sprite";
import { DRAWN_AS } from "../../app/src/overlay/tray";
import { FACES } from "./app";
import { describe, expect, test } from "bun:test";

import { BuildId } from "../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../packages/world/src/fake";
import type {
  Command,
  Output,
  Processes,
} from "../../../packages/world/src/index";
import {
  appBuildMetadata,
  appBundleName,
  appName,
  BUILD_FILE,
  BUILD_KEY,
  infoPlist,
  packApp,
  packAppFor,
  plistValue,
  windowBuild,
  type AppAsked,
  type AppPacked,
  type Built,
  type Updates,
} from "./app";
import type { Manifest, PackWorld } from "./index";

const REPO = "/checkout";
const AT = "/checkout/.cache/tend/build/abc1234";
const CARGO = "/home/.cargo/bin/cargo";
const CODESIGN = "/usr/bin/codesign";
const APP = `${AT}/Tend.app`;
const ENV = [
  ["PATH", "/usr/bin:/bin"],
  ["HOME", "/Users/someone"],
] as const;
const LOCAL: Updates = { kind: "local" };
const FEED =
  "https://github.com/someone/tend/releases/latest/download/latest.json";
const RELEASE: Updates = {
  kind: "release",
  publicKey: "public-test",
  feed: FEED,
};
const ASKED: AppAsked = {
  repo: REPO,
  target: "macos-arm64",
  cargo: CARGO,
  codesign: CODESIGN,
};
const SMUGGLED = JSON.stringify({
  plugins: { updater: { endpoints: ["http://evil.invalid/latest.json"] } },
});
const CONF = { name: "Tend", identifier: "dev.tend.window" };

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const said = (text: string, code = 0): Output => ({
  exit: { kind: "code", code },
  stdout: new Uint8Array(),
  stderr: encoded(text),
});

const sha256 = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const shipped = (path: string, bytes: Uint8Array) => ({
  path,
  bytes: bytes.length,
  sha256: sha256(bytes),
});

const MAC_DAEMON = encoded("the Mac's tend-daemon");
const LINUX_ARCHIVE = encoded("the Linux archive");
const MAC_ARCHIVE = encoded("mac archive");
const ROLE = encoded("export default 1\n");
const RELAY = encoded('import { startRelay } from "./program"\n');

const MANIFEST: Manifest = {
  build: BuildId.spelled("abc1234"),
  files: [
    shipped("code/apps/relay/src/main.ts", RELAY),
    shipped("code/roles/builder/index.ts", ROLE),
    shipped("linux-x64/tend-daemon", encoded("linux")),
    shipped("macos-arm64/tend-daemon", MAC_DAEMON),
  ],
  archives: [
    { system: "linux-x64", ...shipped("linux-x64.tar.gz", LINUX_ARCHIVE) },
    { system: "macos-arm64", ...shipped("macos-arm64.tar.gz", MAC_ARCHIVE) },
  ],
  from: null,
};

const BUILT: Built = { at: AT, manifest: MANIFEST, failed: [] };
const CUT: Built = {
  ...BUILT,
  manifest: {
    ...MANIFEST,
    build: BuildId.spelled("0.0.26+872.ab12cd34.0123456789ab"),
  },
};

type Bench = {
  readonly bench: FakeWorld;
  readonly world: PackWorld;
  readonly ran: Command[];
  readonly signed: string[];
};

type Fails = {
  readonly helper: HelperBuilt;
  readonly cargo: boolean;
  readonly sign: boolean;
  readonly verify: boolean;
  readonly driver: Fetched;
};

const NONE: Fails = {
  helper: "builds",
  cargo: false,
  sign: false,
  verify: false,
  driver: "downloads",
};

const benched = async (fails: Fails = NONE): Promise<Bench> => {
  const bench = fakeWorld(FAKE_START);
  for (const [name, value] of ENV) bench.env.set(name, value);
  const write = (path: string, bytes: Uint8Array) =>
    bench.files.writeAtomic(path, bytes);
  await write(
    `${REPO}/native/shell/tauri.conf.json`,
    encoded(
      JSON.stringify({ productName: CONF.name, identifier: CONF.identifier }),
    ),
  );
  await write(
    `${REPO}/.cache/tend/page/index.html`,
    encoded("<!doctype html>"),
  );
  await write(`${REPO}/native/shell/icons/icon.icns`, encoded("an icon"));
  await write(`${REPO}/native/shell/icons/icon.png`, encoded("a linux icon"));
  await writeFaces(bench.files, REPO);
  await bench.files.writeProgram(`${AT}/native/tend-daemon`, encoded("native"));
  await bench.files.writeProgram(`${AT}/macos-arm64/tend-daemon`, MAC_DAEMON);
  await bench.files.writeProgram(
    `${AT}/linux-x64/tend-daemon`,
    encoded("linux"),
  );
  await write(`${AT}/linux-x64.tar.gz`, LINUX_ARCHIVE);
  await write(`${AT}/macos-arm64.tar.gz`, MAC_ARCHIVE);
  await write(`${AT}/code/roles/builder/index.ts`, ROLE);
  await write(`${AT}/code/apps/relay/src/main.ts`, RELAY);
  const ran: Command[] = [];
  const signed: string[] = [];
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd) => {
      ran.push(cmd);
      const fetchedOrBuilt =
        (await driverFetched(bench.files, cmd, fails.driver)) ??
        (await helperBuilt(bench.files, cmd, fails.helper));
      if (fetchedOrBuilt !== null) return fetchedOrBuilt;
      if (cmd.program === CARGO) {
        if (fails.cargo)
          return said("error[E0425]: cannot find value `x`", 101);
        const targetDir = cmd.args[cmd.args.indexOf("--target-dir") + 1]!;
        const release = cmd.env.some(([name]) => name === "TAURI_CONFIG");
        await bench.files.writeProgram(
          `${targetDir}/release/tend-window`,
          encoded(release ? "the release window" : "the window"),
        );
        return said("");
      }
      if (cmd.args[0] === "--force") {
        if (fails.sign) return said("codesign: cannot sign", 1);
        signed.push(cmd.args.at(-1)!);
        return said("");
      }
      return fails.verify
        ? said("a sealed resource is missing or invalid", 3)
        : said("");
    },
  };
  return {
    bench,
    world: { files: bench.files, processes, env: bench.env },
    ran,
    signed,
  };
};

const WINDOW = `${REPO}/.cache/cargo/release/tend-window`;

const nothingBuilt = async (bench: FakeWorld): Promise<readonly string[]> => [
  (await bench.files.kind(WINDOW)).kind,
  (await bench.files.kind(APP)).kind,
];

const read = async (bench: FakeWorld, path: string): Promise<string> =>
  new TextDecoder().decode(await bench.files.read(path));

describe("the app the build command makes", () => {
  test("Tend.app holds the window, the Mac's tend-daemon, the code folder, every built archive with its manifest, the place file and the icon", async () => {
    const { bench, world } = await benched();
    const answer = await packApp(world, BUILT, ASKED);
    expect(answer.kind).toBe("packed");
    const contents = `${APP}/Contents`;
    expect(await read(bench, `${contents}/MacOS/tend-window`)).toBe(
      "the window",
    );
    expect(await bench.files.isProgram(`${contents}/MacOS/tend-window`)).toBe(
      true,
    );
    expect(await bench.files.isProgram(`${contents}/MacOS/tend-computer`)).toBe(
      true,
    );
    expect(await bench.files.read(`${contents}/MacOS/tend-daemon`)).toEqual(
      MAC_DAEMON,
    );
    expect(await bench.files.isProgram(`${contents}/MacOS/tend-daemon`)).toBe(
      true,
    );
    expect(
      await bench.files.read(
        `${contents}/Resources/code/roles/builder/index.ts`,
      ),
    ).toEqual(ROLE);
    expect(
      await bench.files.read(
        `${contents}/Resources/code/apps/relay/src/main.ts`,
      ),
    ).toEqual(RELAY);
    expect(
      await bench.files.read(`${contents}/Resources/ships/linux-x64.tar.gz`),
    ).toEqual(LINUX_ARCHIVE);
    expect(
      await bench.files.read(`${contents}/Resources/ships/macos-arm64.tar.gz`),
    ).toEqual(MAC_ARCHIVE);
    expect(
      JSON.parse(
        await read(bench, `${contents}/Resources/ships/manifest.json`),
      ),
    ).toEqual({
      build: "abc1234",
      files: [],
      archives: [
        { system: "linux-x64", ...shipped("linux-x64.tar.gz", LINUX_ARCHIVE) },
        {
          system: "macos-arm64",
          ...shipped("macos-arm64.tar.gz", MAC_ARCHIVE),
        },
      ],
      from: null,
    });
    expect(
      JSON.parse(await read(bench, `${contents}/Resources/place.json`)),
    ).toEqual({
      data: "Library/Application Support/dev.tend",
      socket: "daemon.sock",
      credential: "credentials/app",
      worktrees: "Library/Application Support/dev.tend/worktrees",
      log: "Library/Logs/dev.tend/daemon.log",
    });
    expect(await read(bench, `${contents}/Resources/icon.icns`)).toBe(
      "an icon",
    );
    const plist = await read(bench, `${contents}/Info.plist`);
    expect([
      plistValue(plist, "CFBundleIdentifier"),
      plistValue(plist, "CFBundleExecutable"),
      plistValue(plist, "CFBundleName"),
      plistValue(plist, BUILD_KEY),
    ]).toEqual(["dev.tend.window", "tend-window", "Tend", "abc1234"]);
    expect(plistValue(plist, "NSMicrophoneUsageDescription")).toContain(
      "hey Tendy",
    );
    expect(plistValue(plist, "NSSpeechRecognitionUsageDescription")).toContain(
      "on this Mac",
    );
  });

  test("a release Tend.app ships no archives, only their manifest naming the release to download them from", async () => {
    const { bench, world } = await benched();
    expect(
      (await packAppFor(world, CUT, { ...ASKED, updates: RELEASE })).kind,
    ).toBe("packed");
    const ships = `${APP}/Contents/Resources/ships`;
    expect(await bench.files.kind(`${ships}/linux-x64.tar.gz`)).toEqual({
      kind: "missing",
    });
    expect(await bench.files.kind(`${ships}/macos-arm64.tar.gz`)).toEqual({
      kind: "missing",
    });
    expect(JSON.parse(await read(bench, `${ships}/manifest.json`)).from).toBe(
      `https://github.com/someone/tend/releases/download/candidate-ab12cd34`,
    );
  });

  test("the window is built by cargo in release from the shell's crate into the cache, then the app is signed ad hoc and verified deep and strict", async () => {
    const { world, ran } = await benched();
    await packApp(world, BUILT, ASKED);
    expect(
      ran
        .filter((one) => one.program === CARGO || one.program === CODESIGN)
        .map((one) => [one.program, one.args]),
    ).toEqual([
      [
        CARGO,
        [
          "build",
          "--release",
          "--locked",
          "--manifest-path",
          `${REPO}/native/shell/Cargo.toml`,
          "--target-dir",
          `${REPO}/.cache/cargo`,
        ],
      ],
      [CODESIGN, ["--force", "--deep", "--sign", "-", APP]],
      [CODESIGN, ["--verify", "--deep", "--strict", APP]],
    ]);
    expect(windowBuild(REPO, CARGO, ENV, LOCAL).env).toEqual(ENV);
  });

  test("a release window shares the cargo dependency cache and sets the production verification key and HTTPS endpoint", async () => {
    const { bench, world, ran } = await benched();
    bench.env.set("TAURI_CONFIG", SMUGGLED);
    expect(
      (await packAppFor(world, BUILT, { ...ASKED, updates: RELEASE })).kind,
    ).toBe("packed");
    const cargo = ran.find((one) => one.program === CARGO)!;
    expect(cargo.args).toEqual([
      "build",
      "--release",
      "--locked",
      "--manifest-path",
      `${REPO}/native/shell/Cargo.toml`,
      "--target-dir",
      `${REPO}/.cache/cargo`,
    ]);
    expect(cargo.env).toEqual([
      ...ENV,
      [
        "TAURI_CONFIG",
        JSON.stringify({
          plugins: {
            updater: {
              pubkey: "public-test",
              endpoints: [FEED],
              dangerousInsecureTransportProtocol: false,
            },
          },
        }),
      ],
    ]);
    expect(await read(bench, `${APP}/Contents/MacOS/tend-window`)).toBe(
      "the release window",
    );
  });

  test("the local window never takes a TAURI_CONFIG, not even one in the environment, and keeps its cargo folder", async () => {
    const { bench, world, ran } = await benched();
    bench.env.set("TAURI_CONFIG", SMUGGLED);
    await packApp(world, BUILT, ASKED);
    const cargo = ran.find((one) => one.program === CARGO)!;
    expect([cargo.args.at(-1), cargo.env]).toEqual([
      `${REPO}/.cache/cargo`,
      ENV,
    ]);
    expect(await read(bench, `${APP}/Contents/MacOS/tend-window`)).toBe(
      "the window",
    );
  });

  test("the manifest lists every file of the app with its size and hash, beside what was there", async () => {
    const { bench, world } = await benched();
    const answer = await packApp(world, BUILT, ASKED);
    const listed = JSON.parse(
      await read(bench, `${AT}/manifest.json`),
    ) as Manifest;
    expect(answer.kind === "packed" ? answer.manifest : answer).toEqual(listed);
    const inApp = listed.files.filter((file) =>
      file.path.startsWith("Tend.app/"),
    );
    expect(inApp.map((file) => file.path).sort()).toEqual(
      [
        "Tend.app/Contents/Info.plist",
        "Tend.app/Contents/MacOS/cua-driver",
        "Tend.app/Contents/MacOS/tend-computer",
        "Tend.app/Contents/MacOS/tend-daemon",
        "Tend.app/Contents/MacOS/tend-window",
        "Tend.app/Contents/Resources/code/apps/relay/src/main.ts",
        "Tend.app/Contents/Resources/code/roles/builder/index.ts",
        ...Object.keys(FACES).map(
          (palette) => `Tend.app/Contents/Resources/faces/${palette}.webp`,
        ),
        "Tend.app/Contents/Resources/icon.icns",
        "Tend.app/Contents/Resources/licenses/cua-driver/LICENSE",
        "Tend.app/Contents/Resources/licenses/cua-driver/THIRD_PARTY_NOTICES.md",
        "Tend.app/Contents/Resources/place.json",
        "Tend.app/Contents/Resources/ships/linux-x64.tar.gz",
        "Tend.app/Contents/Resources/ships/macos-arm64.tar.gz",
        "Tend.app/Contents/Resources/ships/manifest.json",
      ].sort(),
    );
    expect(
      inApp.find((file) => file.path.endsWith("MacOS/tend-daemon")),
    ).toEqual(shipped("Tend.app/Contents/MacOS/tend-daemon", MAC_DAEMON));
    expect(
      listed.files.filter((file) => !file.path.startsWith("Tend.app/")),
    ).toEqual([...MANIFEST.files]);
    expect(listed.archives).toEqual(MANIFEST.archives);
  });

  test("a large role folder is copied and hashed in bounded groups, including the final partial group", async () => {
    const { bench, world } = await benched();
    const extra = Array.from({ length: 39 }, (_, i) =>
      shipped(`code/roles/extra/${i}.ts`, ROLE),
    );
    for (const file of extra)
      await bench.files.writeAtomic(`${AT}/${file.path}`, ROLE);
    const manifest = { ...MANIFEST, files: [...MANIFEST.files, ...extra] };
    const pending: [number, number] = [0, 0];
    const peaks: [number, number] = [0, 0];
    const files = {
      ...world.files,
      read: async (path: string) => {
        if (!path.includes("/code/roles/extra/")) return world.files.read(path);
        const phase = path.startsWith(APP + "/") ? 1 : 0;
        pending[phase]++;
        peaks[phase] = Math.max(peaks[phase], pending[phase]);
        const bytes = await world.files.read(path);
        pending[phase]--;
        return bytes;
      },
    };
    const answer = await packApp(
      { ...world, files },
      { ...BUILT, manifest },
      ASKED,
    );
    for (const peak of peaks) {
      expect(peak).toBeGreaterThan(1);
      expect(peak).toBeLessThanOrEqual(16);
    }
    expect(
      answer.kind === "packed" &&
        answer.manifest.files.filter((file) =>
          file.path.startsWith("Tend.app/Contents/Resources/code/roles/extra/"),
        ).length,
    ).toBe(extra.length);
  });

  test("an app built again holds nothing of the last one", async () => {
    const { bench, world } = await benched();
    await bench.files.writeAtomic(
      `${APP}/Contents/Resources/stale.txt`,
      encoded("old"),
    );
    await packApp(world, BUILT, ASKED);
    expect(
      await bench.files.kind(`${APP}/Contents/Resources/stale.txt`),
    ).toEqual({ kind: "missing" });
  });

  test("the name of the app and its identifier are the shell's own, read from its tauri.conf.json", () => {
    expect(appName(CONF)).toBe("Tend.app");
    expect(appBundleName(CONF, "linux-x64")).toBe("Tend");
    expect(
      plistValue(
        infoPlist({ name: 'A & "B"', identifier: "x.y" }, "b1"),
        "CFBundleName",
      ),
    ).toBe('A & "B"');
  });

  test("a Linux release starts the native daemon and carries a runnable Bun CLI beside it", async () => {
    const { bench, world } = await benched();
    const answer = await packAppFor(world, CUT, {
      ...ASKED,
      target: "linux-x64",
      updates: RELEASE,
    });
    expect(answer.kind).toBe("packed");
    const bin = `${AT}/Tend/bin`;
    expect(await read(bench, `${bin}/tend-daemon`)).toBe("native");
    expect(await read(bench, `${bin}/tend-runtime`)).toBe("linux");
    expect(await bench.files.isProgram(`${bin}/tend-runtime`)).toBe(true);
    const manifest = await read(
      bench,
      `${AT}/Tend/share/tend/ships/manifest.json`,
    );
    expect(JSON.parse(manifest)).toMatchObject({
      nativePeers: true,
      build: CUT.manifest.build,
    });
  });

  test("on Linux, Tend holds bin/tend-window, bin/tend-daemon, share/tend/place.json, share/tend/build.json, code and ships without codesign", async () => {
    const { bench, world, signed } = await benched();
    const answer = await packApp(world, BUILT, {
      ...ASKED,
      target: "linux-x64",
    });
    expect(answer.kind).toBe("packed");
    const linuxApp = `${AT}/Tend`;
    expect([
      signed,
      (await bench.files.kind(`${linuxApp}/bin/tend-computer`)).kind,
    ]).toEqual([[], "missing"]);
    expect(await read(bench, `${linuxApp}/bin/tend-window`)).toBe("the window");
    expect(await bench.files.isProgram(`${linuxApp}/bin/tend-window`)).toBe(
      true,
    );
    expect(await read(bench, `${linuxApp}/bin/tend-daemon`)).toBe("linux");
    expect(await bench.files.isProgram(`${linuxApp}/bin/tend-daemon`)).toBe(
      true,
    );
    expect(
      JSON.parse(await read(bench, `${linuxApp}/share/tend/place.json`)),
    ).toEqual({
      data: ".local/share/dev.tend",
      socket: "daemon.sock",
      credential: "credentials/app",
      worktrees: "tend-worktrees/dev.tend",
      log: ".local/state/dev.tend/daemon.log",
    });
    expect(await appBuildMetadata(bench.files, linuxApp)).toEqual({
      name: "Tend",
      identifier: "dev.tend.window",
      version: expect.any(String),
      build: "abc1234",
    });
    expect(await read(bench, `${linuxApp}/share/tend/icon.png`)).toBe(
      "a linux icon",
    );
    expect(
      await read(bench, `${linuxApp}/share/tend/code/roles/builder/index.ts`),
    ).toBe("export default 1\n");
    expect(
      await bench.files.read(`${linuxApp}/share/tend/ships/linux-x64.tar.gz`),
    ).toEqual(LINUX_ARCHIVE);
    expect(
      JSON.parse(
        await read(bench, `${linuxApp}/share/tend/ships/manifest.json`),
      ),
    ).toEqual({
      build: "abc1234",
      files: [],
      archives: [
        { system: "linux-x64", ...shipped("linux-x64.tar.gz", LINUX_ARCHIVE) },
        {
          system: "macos-arm64",
          ...shipped("macos-arm64.tar.gz", MAC_ARCHIVE),
        },
      ],
      from: null,
    });
    expect(BUILD_FILE).toBe("build.json");
  });
});

describe("what stops the build command from making the app", () => {
  const refusalOf = async (
    asked: AppAsked,
    built: Built,
    fails: Fails = NONE,
    change: (bench: FakeWorld) => Promise<void> = async () => {},
  ) => {
    const { bench, world, signed } = await benched(fails);
    await change(bench);
    const answer = await packApp(world, built, asked);
    return { answer, signed, bench };
  };

  test("no Rust toolchain is refused in words, and nothing is built", async () => {
    const { answer, bench } = await refusalOf({ ...ASKED, cargo: null }, BUILT);
    expect([answer, await nothingBuilt(bench)]).toEqual([
      {
        kind: "refused",
        why: "No Rust toolchain: cargo is not on the PATH, and the window of Tend is built with it.",
      },
      ["missing", "missing"],
    ]);
  });

  test("a page not built is refused in words, and nothing is built", async () => {
    const { answer, bench } = await refusalOf(ASKED, BUILT, NONE, (bench) =>
      bench.files.remove(`${REPO}/.cache/tend/page`),
    );
    expect([answer, await nothingBuilt(bench)]).toEqual([
      {
        kind: "refused",
        why: "The page is not built at /checkout/.cache/tend/page: run bun run build:page, or bun run build, which runs it first.",
      },
      ["missing", "missing"],
    ]);
  });

  test("a Mac daemon, a Mac archive or a Linux archive not built is refused, naming it", async () => {
    const without = (system: string): Built => ({
      ...BUILT,
      manifest: {
        ...MANIFEST,
        archives: MANIFEST.archives.filter(
          (archive) => archive.system !== system,
        ),
      },
    });
    const why = (system: string): AppPacked => ({
      kind: "refused",
      why: `Tend.app holds the Mac's tend-daemon and the archives for macos-arm64 and linux-x64, and ${system} was not built.`,
    });
    const mac = await refusalOf(ASKED, {
      ...BUILT,
      failed: [{ folder: "macos-arm64" }],
    });
    const macArchive = await refusalOf(ASKED, without("macos-arm64"));
    const linux = await refusalOf(ASKED, without("linux-x64"));
    expect([mac.answer, macArchive.answer, linux.answer]).toEqual([
      why("macos-arm64"),
      why("macos-arm64"),
      why("linux-x64"),
    ]);
    expect([
      await nothingBuilt(mac.bench),
      await nothingBuilt(macArchive.bench),
      await nothingBuilt(linux.bench),
    ]).toEqual(Array(3).fill(["missing", "missing"]));
  });

  test("Tend.app ships the linux-arm64 archive too when it was built", async () => {
    const { bench, world } = await benched();
    const arm = encoded("the Linux arm archive");
    await bench.files.writeAtomic(`${AT}/linux-arm64.tar.gz`, arm);
    const withArm: Built = {
      ...BUILT,
      manifest: {
        ...MANIFEST,
        archives: [
          ...MANIFEST.archives,
          { system: "linux-arm64", ...shipped("linux-arm64.tar.gz", arm) },
        ],
      },
    };
    expect((await packApp(world, withArm, ASKED)).kind).toBe("packed");
    const ships = JSON.parse(
      await read(bench, `${APP}/Contents/Resources/ships/manifest.json`),
    ) as Manifest;
    expect(ships.archives.map((archive) => archive.system)).toEqual([
      "linux-x64",
      "macos-arm64",
      "linux-arm64",
    ]);
    expect(
      await bench.files.read(
        `${APP}/Contents/Resources/ships/linux-arm64.tar.gz`,
      ),
    ).toEqual(arm);
  });

  test("a window that does not build is refused with cargo's words, and no app is made", async () => {
    const { answer, bench } = await refusalOf(ASKED, BUILT, {
      ...NONE,
      cargo: true,
    });
    expect(answer).toEqual({
      kind: "refused",
      why: "The window of Tend did not build: error[E0425]: cannot find value `x`",
    });
    expect(await bench.files.kind(APP)).toEqual({ kind: "missing" });
  });

  test("an app missing computer use stops before signing", async () => {
    const { answer, signed } = await refusalOf(ASKED, BUILT, {
      ...NONE,
      helper: "does not build",
    });
    expect(answer).toEqual({
      kind: "refused",
      why: "The Mac computer use helper did not build: swift build failed",
    });
    expect(signed).toEqual([]);
  });

  test("a computer use helper that would not start on the oldest macOS Tend runs on stops the build before signing", async () => {
    for (const [helper, words] of [
      ["links for good", "it cannot start without LightweightCodeRequirements"],
      ["wants a newer macOS", "it was built for macOS 26.0"],
      ["cannot be read", "not an object file"],
    ] as const) {
      const { answer, signed } = await refusalOf(ASKED, BUILT, {
        ...NONE,
        helper,
      });
      expect(answer).toEqual({
        kind: "refused",
        why: `The Mac computer use helper would not start on macOS 14.0: ${words}`,
      });
      expect(signed).toEqual([]);
    }
  });

  test("a Tendy over the desktop wears the sheet it wears in the window", () => {
    for (const [palette, colour] of Object.entries(FACES))
      expect(SHEETS[palette as keyof typeof FACES].sheet).toEndWith(
        `/tendy-${colour}-dense.webp`,
      );
  });

  test("a Tendy over the desktop is as big as the overlay draws Home's Tendy, so the one that comes out of the overlay is the same", async () => {
    const acting = await Bun.file(
      `${import.meta.dir}/../../../native/computer/Acting.swift`,
    ).text();
    const [, width, height] =
      /static let size = CGSize\(width: (\d+), height: (\d+)\)/.exec(acting) ??
      [];
    expect({ width: Number(width), height: Number(height) }).toEqual(
      drawnSize(DRAWN_AS),
    );
  });

  test("a cua-driver that cannot be fetched, is not the pinned file or does not unpack stops the build before signing", async () => {
    for (const [driver, words] of [
      ["is offline", "no network"],
      ["is another file", "is not the file Tend pins"],
      ["does not unpack", "could not be unpacked: no space left"],
    ] as const) {
      const { answer, signed } = await refusalOf(ASKED, BUILT, {
        ...NONE,
        driver,
      });
      expect(signed).toEqual([]);
      expect(answer).toMatchObject({
        kind: "refused",
        why: expect.stringContaining(words),
      });
    }
  });

  test("a cua-driver fetched before is used offline only while it is the pinned file, and is fetched again when it is not", async () => {
    const kept = await benched({ ...NONE, driver: "is offline" });
    await writePinned(kept.bench.files, REPO);
    expect((await packApp(kept.world, BUILT, ASKED)).kind).toBe("packed");
    expect(
      await kept.bench.files.isProgram(`${APP}/Contents/MacOS/cua-driver`),
    ).toBe(true);

    const broken = (bench: FakeWorld) =>
      bench.files.writeAtomic(archiveOf(REPO), encoded("half a file"));
    const offline = { ...NONE, driver: "is offline" } as const;
    expect(
      (await refusalOf(ASKED, BUILT, offline, broken)).answer,
    ).toMatchObject({ kind: "refused" });
    expect((await refusalOf(ASKED, BUILT, NONE, broken)).answer.kind).toBe(
      "packed",
    );
  });

  test("a signature codesign will not make, or will not verify, is refused with its words", async () => {
    expect(
      (await refusalOf(ASKED, BUILT, { ...NONE, sign: true })).answer,
    ).toEqual({
      kind: "refused",
      why: "Tend.app was not signed: codesign: cannot sign",
    });
    expect(
      (await refusalOf(ASKED, BUILT, { ...NONE, verify: true })).answer,
    ).toEqual({
      kind: "refused",
      why: "Tend.app was signed, and codesign --verify --deep --strict refused it: a sealed resource is missing or invalid",
    });
  });

  test("a release whose updates are not over HTTPS is refused, and nothing is built", async () => {
    const { bench, world } = await benched();
    const answer = await packAppFor(world, BUILT, {
      ...ASKED,
      updates: {
        kind: "release",
        publicKey: "public-test",
        feed: "http://127.0.0.1:5197/latest.json",
      },
    });
    expect([answer, await nothingBuilt(bench)]).toEqual([
      {
        kind: "refused",
        why: "A released Tend checks for updates over HTTPS, and http://127.0.0.1:5197/latest.json is not.",
      },
      ["missing", "missing"],
    ]);
  });

  test("a shell configuration with no name is refused, naming the file", async () => {
    const { answer } = await refusalOf(ASKED, BUILT, NONE, (bench) =>
      bench.files.writeAtomic(
        `${REPO}/native/shell/tauri.conf.json`,
        encoded("{}"),
      ),
    );
    expect(answer).toEqual({
      kind: "refused",
      why: "/checkout/native/shell/tauri.conf.json names no productName and identifier",
    });
  });
});
