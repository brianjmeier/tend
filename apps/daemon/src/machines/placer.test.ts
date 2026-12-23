import { describe, expect, test } from "bun:test";

import { untarGz } from "../../../pack/src/archive";
import { fakePipe, type FakePipe } from "../../../../packages/pipe/src/fake";
import { CLOUD_SIGN_IN } from "../../../../packages/pipe/src/ssh";
import type { Pipe } from "../../../../packages/pipe/src/index";
import {
  BuildId,
  type MachineStart,
} from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import type { MachineId, Output } from "../../../../packages/world/src/index";
import type { FarFile } from "./far-file";
import { ownPacked, type Own, type OwnPacked } from "./own";
import {
  ASK,
  FETCH,
  HELD,
  PLACE,
  PLACE_OWN,
  packedHere,
  placer,
  readShips,
  SWEEP,
  UNPLACE_OWN,
  wordsOf,
  type Ships,
} from "./placer";

const devbox = "devbox" as MachineId;
const BUILD = BuildId.spelled("home-1");
const HOME = "/home/some one/it's here";
const ROOT = `${HOME}/.local/lib/dev.tend`;
const FOLDER = `${ROOT}/home-1`;
const encoded = (words: string): Uint8Array => new TextEncoder().encode(words);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const sha256 = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const LINUX = encoded("the linux archive");
const MAC = encoded("the macos archive");

const SHIPS: Ships = {
  folder: "/ships",
  build: BUILD,
  archives: [
    {
      system: "linux-x64",
      path: "linux-x64.tar.gz",
      bytes: LINUX.length,
      sha256: sha256(LINUX),
    },
    {
      system: "macos-arm64",
      path: "macos-arm64.tar.gz",
      bytes: MAC.length,
      sha256: sha256(MAC),
    },
  ],
  from: null,
};

const MINTED = (count: number): string => `H${String(count).padStart(9, "0")}`;

const output = (code: number, stdout: string, stderr: string): Output => ({
  exit: { kind: "code", code },
  stdout: encoded(stdout),
  stderr: encoded(stderr),
});

const wordsGiven = (script: string): readonly string[] => {
  const first = script.split("\n")[0] ?? "";
  if (!first.startsWith("set -- ")) return [];
  const found: string[] = [];
  const quoted = /'((?:[^']|'"'"')*)'/g;
  for (const match of first.slice(7).matchAll(quoted))
    found.push((match[1] ?? "").replaceAll(`'"'"'`, "'"));
  return found;
};

type Far = {
  readonly pipe: FakePipe;
  readonly scripts: string[];
  uname: string;
  home: string;
  readonly placed: Map<string, string>;
  failsPlacing: string | null;
  readonly fetched: string[];
  fetches: () => Output | "stopped";
  minted: number;
};

const machine = (): Far => {
  const pipe = fakePipe();
  const far: Far = {
    pipe,
    scripts: [],
    uname: "Linux x86_64",
    home: HOME,
    placed: new Map(),
    failsPlacing: null,
    fetched: [],
    fetches: () => output(75, "", "it has no curl\n"),
    minted: 0,
  };
  pipe.shell(devbox, (bytes) => {
    const script = decoded(bytes);
    far.scripts.push(script);
    const words = wordsGiven(script);
    const body = script.slice(script.indexOf("\n") + 1);
    if (script === ASK) return output(0, `${far.home}\n${far.uname}\n`, "");
    if (body === HELD) {
      const [program = "", marker = ""] = words;
      return output(
        0,
        far.placed.has(`${program.slice(0, program.lastIndexOf("/"))}/placed`)
          ? (far.placed.get(marker) ?? "")
          : "",
        "",
      );
    }
    if (body === FETCH) {
      const [, wanted, , folder, ...urls] = words;
      far.fetched.push(...urls);
      const said = far.fetches();
      if (said === "stopped") throw new Error("not reached");
      if (said.exit.kind === "code" && said.exit.code === 0)
        far.placed.set(`${folder}/placed`, `${wanted}\n`);
      return said;
    }
    if (body === PLACE) {
      const [archive, wanted, folder] = words;
      const handed = pipe.landed(devbox).get(archive ?? "");
      if (far.failsPlacing !== null) return output(1, "", far.failsPlacing);
      if (handed === undefined || sha256(handed) !== wanted)
        return output(
          1,
          "",
          `the archive handed to ${archive} has sha256 ${handed === undefined ? "none" : sha256(handed)}, where the machine you sit at sent ${wanted}\n`,
        );
      for (const marker of [...far.placed.keys()])
        if (marker.startsWith(`${folder}/`)) far.placed.delete(marker);
      far.placed.set(`${folder}/placed`, `${wanted}\n`);
      return output(0, "", "");
    }
    if (body === SWEEP) return output(0, "", "");
    if (body === PLACE_OWN) {
      const [archive, wanted, folder, from] = words;
      const handed = pipe.landed(devbox).get(archive ?? "");
      if (handed === undefined || sha256(handed) !== wanted)
        return output(
          1,
          "",
          `the archive handed to ${archive} is not the one with sha256 ${wanted}\n`,
        );
      far.minted += 1;
      far.placed.set(
        `${folder}/handed`,
        `${MINTED(far.minted)}\n${wanted}\n${from}\n`,
      );
      return output(0, "", "");
    }
    if (body === UNPLACE_OWN) {
      far.placed.delete(`${words[0] ?? ""}/handed`);
      return output(0, "", "");
    }
    return output(127, "", "sh: not a script the placer sends\n");
  });
  return far;
};

type Bench = {
  readonly far: Far;
  readonly reached: ReturnType<ReturnType<typeof placer>>;
  readonly lanes: FarFile[];
  readonly doing: MachineStart[];
  readonly here: FakeWorld;
  readonly reported: string[];
  own: readonly string[];
  readonly hands: { refuses: string | null };
};

const bench = async (): Promise<Bench> => {
  const far = machine();
  const here = fakeWorld(FAKE_START);
  const files = here.files;
  await files.writeAtomic("/ships/linux-x64.tar.gz", LINUX);
  await files.writeAtomic("/ships/macos-arm64.tar.gz", MAC);
  const reported: string[] = [];
  const lanes: FarFile[] = [];
  const lanePipe =
    (told: FarFile) =>
    (alias: string): Pipe => {
      lanes.push(told);
      expect(alias).toBe("tend-devbox");
      return far.pipe;
    };
  const kept = { own: [] as readonly string[] };
  const own = ownPacked(here.world, () => kept.own);
  const report = (what: string, error: unknown): void => {
    reported.push(
      `${what}: ${error instanceof Error ? error.message : String(error)}`,
    );
  };
  const hands: { refuses: string | null } = { refuses: null };
  const shell = (): Pipe => ({
    ...far.pipe,
    hand: (to, bytes, path, signal) =>
      hands.refuses === null
        ? far.pipe.hand(to, bytes, path, signal)
        : Promise.resolve({ kind: "refused", why: hands.refuses }),
  });
  const reached = placer({
    files,
    ships: SHIPS,
    shell,
    lanes: lanePipe,
    own,
    report,
    local: null,
    cache: null,
    fetchArchive: null,
    log: () => {},
    clock: here.clock,
  })(devbox, "tend-devbox");
  return {
    far,
    reached,
    lanes,
    doing: [],
    here,
    reported,
    hands,
    get own() {
      return kept.own;
    },
    set own(folders) {
      kept.own = folders;
    },
  };
};

const readied = async (b: Bench) =>
  b.reached.ready((start) => {
    b.doing.push(start);
  }, new AbortController().signal);

describe("what Home was told it can put on other machines", () => {
  const manifest = (value: unknown): Uint8Array =>
    encoded(JSON.stringify(value));
  const ARCHIVE = {
    system: "linux-x64",
    path: "linux-x64.tar.gz",
    bytes: 4,
    sha256: "a".repeat(64),
  };

  test("the manifest of Home's own build names each archive by its system, size and sha256", () => {
    expect(
      readShips(
        "/ships",
        manifest({ build: "home-1", files: [], archives: [ARCHIVE] }),
        BUILD,
      ),
    ).toEqual({
      kind: "read",
      ships: {
        folder: "/ships",
        build: BUILD,
        archives: [ARCHIVE],
        from: null,
        nativePeers: false,
      },
    });
  });

  test("a manifest of another build, with no archive, or not a manifest is refused in words", () => {
    expect(
      [
        readShips(
          "/ships",
          manifest({ build: "other-2", files: [], archives: [ARCHIVE] }),
          BUILD,
        ),
        readShips(
          "/ships",
          manifest({ build: "home-1", files: [], archives: [] }),
          BUILD,
        ),
        readShips(
          "/ships",
          manifest({
            build: "home-1",
            files: [],
            archives: [{ ...ARCHIVE, sha256: "short" }],
          }),
          BUILD,
        ),
        readShips("/ships", encoded("not json"), BUILD),
      ].map((read) => (read.kind === "refused" ? read.why : "read")),
    ).toEqual([
      "--ships /ships holds Tend other-2, and this daemon is home-1: the machine you sit at puts its own build on other machines",
      "--ships /ships holds no archive for any system: build it with bun run build",
      expect.stringContaining(
        "--ships /ships/manifest.json is not a manifest the build command wrote:",
      ),
      expect.stringContaining(
        "--ships /ships/manifest.json is not a manifest the build command wrote:",
      ),
    ]);
  });
});

describe("placing Tend on a machine before it is started", () => {
  test("Home asks the machine its home and its system in one run, hands the archive beside the build's place, has it checked and unpacked there, and derives how the machine runs Tend", async () => {
    const b = await bench();
    const ready = await readied(b);
    const far: FarFile = {
      helper: [`${FOLDER}/tend-daemon`, "helper"],
      daemon: [
        `${FOLDER}/tend-daemon`,
        "--under",
        `${HOME}/.local/share/dev.tend`,
        "--worktrees",
        `${HOME}/tend-worktrees/dev.tend`,
        "--code",
        `${FOLDER}/code`,
        "--own",
        `${FOLDER}/own`,
      ],
      log: `${ROOT}/daemon.log`,
      socket: `${HOME}/.local/share/dev.tend/link.sock`,
    };
    expect(ready).toEqual({
      kind: "ready",
      far: { helper: far.helper, daemon: far.daemon, log: far.log },
    });
    expect(b.lanes).toEqual([far]);
    expect(
      b.far.scripts.map((script) =>
        script === ASK ? ["ask"] : wordsGiven(script),
      ),
    ).toEqual([
      ["ask"],
      [`${FOLDER}/tend-daemon`, `${FOLDER}/placed`, `${FOLDER}.tar.gz`],
      [`${FOLDER}.tar.gz`, sha256(LINUX), FOLDER],
      [`${FOLDER}/tend-daemon`, `${FOLDER}/own/handed`],
    ]);
    expect([...b.far.pipe.landed(devbox)]).toEqual([
      [`${FOLDER}.tar.gz`, LINUX],
    ]);
    expect(b.doing).toEqual([
      { kind: "placing", build: BUILD, step: { kind: "preparing" } },
      {
        kind: "placing",
        build: BUILD,
        step: { kind: "sending", arrived: 0, bytes: LINUX.length },
      },
    ]);
  });

  test("a Mac is handed the macOS archive, and its daemon's folder is the Mac's", async () => {
    const b = await bench();
    b.far.uname = "Darwin arm64";
    const ready = await readied(b);
    expect(ready.kind === "ready" ? ready.far.daemon[2] : ready).toBe(
      `${HOME}/Library/Application Support/dev.tend`,
    );
    expect([...b.far.pipe.landed(devbox).values()]).toEqual([MAC]);
  });

  test("Home checks its current daemon and code even with a bundled archive and matching remote release marker", async () => {
    const { files, clock } = fakeWorld(FAKE_START);
    await files.writeProgram("/app/tend-daemon", encoded("signed-mac-daemon"));
    await files.writeProgram("/app/tend-runtime", encoded("cli"));
    await files.writeAtomic(
      "/app/code/roles/builder/index.ts",
      encoded("export default 1\n"),
    );
    const far = machine();
    far.uname = "Darwin arm64";
    // A marker matching the release cannot prove the current inputs match.
    far.placed.set(FOLDER + "/placed", sha256(MAC));
    await files.writeAtomic("/ships/macos-arm64.tar.gz", MAC);
    const reached = placer({
      files,
      ships: SHIPS,
      shell: () => far.pipe,
      lanes: () => () => far.pipe,
      own: async () => ({ kind: "none" }),
      report: () => {},
      log: () => {},
      clock,
      local: {
        system: "macos-arm64",
        prepare: async () => ({
          kind: "resolved",
          ...(await packedHere(
            files,
            "/app/tend-daemon",
            "/app/code",
            "/app/tend-runtime",
          )),
        }),
      },
      cache: null,
      fetchArchive: null,
    })(devbox, "tend-mac");
    const ready = await reached.ready(() => {}, new AbortController().signal);
    expect(ready.kind).toBe("ready");
    const landed = [...far.pipe.landed(devbox).values()];
    expect(landed.length).toBe(1);
    expect(untarGz(landed[0]!)).toEqual([
      { path: "tend-daemon", bytes: encoded("signed-mac-daemon") },
      { path: "tend-runtime", bytes: encoded("cli") },
      {
        path: "code/roles/builder/index.ts",
        bytes: encoded("export default 1\n"),
      },
    ]);
    const marker = FOLDER + "/placed";
    expect(far.placed.get(marker)?.trim()).toBe(sha256(landed[0]!));
    far.failsPlacing =
      "an unchanged peer should not receive the same archive again";
    expect(
      (await reached.ready(() => {}, new AbortController().signal)).kind,
    ).toBe("ready");
    far.failsPlacing = null;
    await files.writeProgram("/app/tend-runtime", encoded("updated CLI"));
    expect(
      (await reached.ready(() => {}, new AbortController().signal)).kind,
    ).toBe("ready");
    expect(far.placed.get(marker)?.trim()).not.toBe(sha256(landed[0]!));
  });

  test("when a remote target archive is not on disk in ships/, Home downloads it from the release URL, verifies sha256, and caches it locally", async () => {
    const { files, clock } = fakeWorld(FAKE_START);
    const far = machine();
    const fetchedUrls: string[] = [];
    const reached = placer({
      files,
      ships: {
        ...SHIPS,
        from: "https://github.com/owner/tend/releases/download/v0.0.8",
      },
      shell: () => far.pipe,
      lanes: () => () => far.pipe,
      own: async () => ({ kind: "none" }),
      report: () => {},
      log: () => {},
      clock,
      local: null,
      cache: "/cache/ships",
      fetchArchive: async (url, path) => {
        fetchedUrls.push(url);
        await files.writePrivate(path, LINUX);
        return { kind: "verified" };
      },
    })(devbox, "tend-devbox");
    const first = await reached.ready(() => {}, new AbortController().signal);
    expect([
      first.kind,
      fetchedUrls,
      [...far.pipe.landed(devbox).values()],
    ]).toEqual([
      "ready",
      [
        "https://github.com/owner/tend/releases/download/v0.0.8/linux-x64.tar.gz",
      ],
      [LINUX],
    ]);
    expect(await files.read(`/cache/ships/${BUILD}/linux-x64.tar.gz`)).toEqual(
      LINUX,
    );
    const second = await reached.ready(() => {}, new AbortController().signal);
    expect([second.kind, fetchedUrls.length]).toEqual(["ready", 1]);
    await files.writePrivate(
      "/cache/ships/0.0.24+older/linux-x64.tar.gz",
      LINUX,
    );
    await files.writePrivate("/cache/ships/local/macos-arm64.tar.gz", LINUX);
    expect((await reached.linked(new AbortController().signal)).kind).toBe(
      "done",
    );
    expect((await files.list("/cache/ships")).sort()).toEqual(
      [`/cache/ships/${BUILD}`, "/cache/ships/local"].sort(),
    );
  });

  test("when a released candidate's page is gone, its files come from the release", async () => {
    const { files, clock } = fakeWorld(FAKE_START);
    const far = machine();
    const asked: string[] = [];
    const downloads = "https://github.com/owner/tend/releases/download";
    const reached = placer({
      files,
      ships: {
        ...SHIPS,
        build: BuildId.spelled("0.0.26+872.ab12cd34.0123456789ab"),
        from: `${downloads}/candidate-ab12cd34`,
      },
      shell: () => far.pipe,
      lanes: () => () => far.pipe,
      own: async () => ({ kind: "none" }),
      report: () => {},
      log: () => {},
      clock,
      local: null,
      cache: "/cache/ships",
      fetchArchive: async (url, path) => {
        asked.push(url);
        if (url.includes("/candidate-"))
          return { kind: "refused", why: "HTTP 404" };
        await files.writePrivate(path, LINUX);
        return { kind: "verified" };
      },
    })(devbox, "tend-devbox");
    await reached.ready(() => {}, new AbortController().signal);
    expect(asked).toEqual([
      `${downloads}/candidate-ab12cd34/linux-x64.tar.gz`,
      `${downloads}/v0.0.26/linux-x64.tar.gz`,
    ]);
  });

  test("four concurrent links share a download and pass a file to SSH for each peer", async () => {
    const { files, clock } = fakeWorld(FAKE_START);
    const peers = Array.from({ length: 4 }, () => machine());
    let downloads = 0;
    const sent: string[] = [];
    const reach = placer({
      files,
      ships: { ...SHIPS, from: "https://example.invalid/release" },
      shell: (alias) => {
        const pipe = peers[Number(alias)]!.pipe;
        return {
          ...pipe,
          hand: async () => {
            throw new Error("unexpected buffered hand");
          },
          handFile: async (id, file, path, _arrived, signal) => {
            sent.push(file.path);
            return pipe.hand(id, await files.read(file.path), path, signal);
          },
        };
      },
      lanes: () => (alias) => peers[Number(alias)]!.pipe,
      own: async () => ({ kind: "none" }),
      report: () => {},
      log: () => {},
      clock,
      local: null,
      cache: "/cache",
      fetchArchive: async (_url, path) => {
        downloads++;
        await Bun.sleep(0);
        await files.writePrivate(path, LINUX);
        return { kind: "verified" };
      },
    });
    const results = await Promise.all(
      peers.map((_, i) =>
        reach(devbox, String(i)).ready(() => {}, new AbortController().signal),
      ),
    );
    expect(results.map((result) => result.kind)).toEqual(
      peers.map(() => "ready"),
    );
    expect(downloads).toBe(1);
    expect(sent).toEqual(
      peers.map(() => "/cache/" + BUILD + "/linux-x64.tar.gz"),
    );
  });

  test("a link that stops on the way is gone on with by itself from what arrived, and is said to have failed only once it keeps stopping with nothing more there", async () => {
    const { files, clock } = fakeWorld(FAKE_START);
    await files.writeAtomic("/ships/linux-x64.tar.gz", LINUX);
    const far = machine();
    const there = [4, 9];
    const resumed: number[] = [];
    const steps: MachineStart[] = [];
    let partial = 0;
    const reached = placer({
      files,
      ships: SHIPS,
      shell: () => ({
        ...far.pipe,
        run: async (id, script, signal) => {
          const ran = await far.pipe.run(id, script, signal);
          return decoded(script).endsWith(HELD) && ran.kind === "ran"
            ? {
                kind: "ran",
                output: output(
                  0,
                  `partial ${partial} whole 0 free unsaid\n`,
                  "",
                ),
              }
            : ran;
        },
        handFile: async (_id, file, _path, arrived) => {
          resumed.push(file.resumeAt);
          partial = there.shift() ?? partial;
          arrived(partial);
          return { kind: "unreachable" };
        },
      }),
      lanes: () => () => far.pipe,
      own: async () => ({ kind: "none" }),
      report: () => {},
      log: () => {},
      clock,
      local: null,
      cache: null,
      fetchArchive: null,
    })(devbox, "tend-devbox");
    let ended: string | null = null;
    void reached
      .ready((start) => steps.push(start), new AbortController().signal)
      .then((answer) => {
        ended = answer.kind === "refused" ? answer.why : answer.kind;
      });
    const settle = async () => {
      for (let tick = 0; tick < 100; tick += 1) await Promise.resolve();
    };
    await settle();
    expect([ended, steps.at(-1)]).toEqual([
      null,
      {
        kind: "placing",
        build: BUILD,
        step: { kind: "resuming", arrived: 4, bytes: LINUX.length },
      },
    ]);
    for (let minute = 0; minute < 10; minute += 1) {
      clock.advance(60_000);
      await settle();
    }
    expect(resumed).toEqual([0, 4, 9, 9, 9, 9, 9, 9]);
    expect(ended ?? "").toContain("the link to devbox keeps stopping");
    expect(clock.pending()).toEqual([]);
  });

  test("room is asked for what is still to come, so a half-finished upload is not refused for the space it took itself", async () => {
    const MB = 1024 * 1024;
    const { files, clock } = fakeWorld(FAKE_START);
    await files.writeAtomic("/ships/linux-x64.tar.gz", LINUX);
    const far = machine();
    let partial = 0;
    const resumed: number[] = [];
    const reached = placer({
      files,
      ships: {
        ...SHIPS,
        archives: [{ ...SHIPS.archives[0]!, bytes: 100 * MB }],
      },
      shell: () => ({
        ...far.pipe,
        run: async (id, script, signal) => {
          const words = decoded(script);
          if (words.endsWith(PLACE))
            return { kind: "ran", output: output(0, "", "") };
          return words.endsWith(HELD)
            ? {
                kind: "ran",
                output: output(
                  0,
                  `partial ${partial} whole 0 free ${360 * 1024 - partial / 1024}\n`,
                  "",
                ),
              }
            : far.pipe.run(id, script, signal);
        },
        handFile: async (_id, file, _path, arrived) => {
          resumed.push(file.resumeAt);
          if (partial > 0) return { kind: "handed" };
          partial = 90 * MB;
          arrived(partial);
          return { kind: "unreachable" };
        },
      }),
      lanes: () => () => far.pipe,
      own: async () => ({ kind: "none" }),
      report: () => {},
      log: () => {},
      clock,
      local: null,
      cache: null,
      fetchArchive: null,
    })(devbox, "tend-devbox");
    const ended = reached.ready(() => {}, new AbortController().signal);
    for (let tick = 0; tick < 100; tick += 1) await Promise.resolve();
    clock.advance(60_000);
    expect((await ended).kind).toBe("ready");
    expect(resumed).toEqual([0, 90 * MB]);
  });

  test("a link that stops while the machine downloads by itself is said as that, with no count of what is there", async () => {
    const { files, clock } = fakeWorld(FAKE_START);
    const far = machine();
    const steps: MachineStart[] = [];
    const noted: string[] = [];
    const reached = placer({
      files,
      ships: { ...SHIPS, from: "https://example.invalid/release" },
      shell: () => ({
        ...far.pipe,
        run: async (id, script, signal) =>
          decoded(script).endsWith(FETCH)
            ? { kind: "unreachable" }
            : far.pipe.run(id, script, signal),
      }),
      lanes: () => () => far.pipe,
      own: async () => ({ kind: "none" }),
      report: () => {},
      log: ({ words }) => noted.push(words),
      clock,
      local: null,
      cache: null,
      fetchArchive: null,
    })(devbox, "tend-devbox");
    let ended: string | null = null;
    void reached
      .ready((start) => steps.push(start), new AbortController().signal)
      .then((answer) => {
        ended = answer.kind === "refused" ? answer.why : answer.kind;
      });
    for (let tick = 0; tick < 100; tick += 1) await Promise.resolve();
    expect(steps.at(-1)).toEqual({
      kind: "placing",
      build: BUILD,
      step: { kind: "waiting", downloading: true },
    });
    expect(noted.at(-1)).toBe(
      "the link to devbox stopped while it was downloading Tend, trying again in 5 s",
    );
    for (let minute = 0; minute < 10; minute += 1) {
      clock.advance(60_000);
      for (let tick = 0; tick < 100; tick += 1) await Promise.resolve();
    }
    expect(ended ?? "").toBe(
      "the link to devbox keeps stopping while it downloads Tend",
    );
  });

  test("a downloaded archive whose sha256 does not match ships/manifest.json is refused and never handed or cached", async () => {
    const { files, clock } = fakeWorld(FAKE_START);
    const far = machine();
    const reached = placer({
      files,
      ships: {
        ...SHIPS,
        from: "https://github.com/owner/tend/releases/download/v0.0.8",
      },
      shell: () => far.pipe,
      lanes: () => () => far.pipe,
      own: async () => ({ kind: "none" }),
      report: () => {},
      log: () => {},
      clock,
      local: null,
      cache: "/cache/ships",
      fetchArchive: async () => ({
        kind: "refused",
        why: "Peer download has the wrong sha256",
      }),
    })(devbox, "tend-devbox");
    const refused = await reached.ready(() => {}, new AbortController().signal);
    expect(refused.kind === "refused" ? refused.why : refused).toContain(
      "wrong sha256",
    );
    expect([
      far.pipe.landed(devbox).size,
      (await files.kind(`/cache/ships/${BUILD}/linux-x64.tar.gz`)).kind,
    ]).toEqual([0, "missing"]);
  });

  test("a system Home has no archive for is refused naming it, and nothing is handed", async () => {
    const b = await bench();
    b.far.uname = "Linux aarch64";
    expect(await readied(b)).toEqual({
      kind: "refused",
      why: "devbox runs Linux aarch64, and the machine you sit at has Tend for linux-x64, macos-arm64 only",
    });
    expect([b.far.pipe.landed(devbox).size, b.far.scripts.length]).toEqual([
      0, 1,
    ]);
  });

  test("a place that already holds the build with the archive's sha256 is sent nothing, and one with another sha256 is placed again", async () => {
    const b = await bench();
    b.far.placed.set(`${FOLDER}/placed`, `${sha256(LINUX)}\n`);
    const held = await readied(b);
    expect([
      held.kind,
      b.far.pipe.landed(devbox).size,
      b.far.scripts.length,
    ]).toEqual(["ready", 0, 3]);
    b.far.placed.set(`${FOLDER}/placed`, `${"b".repeat(64)}\n`);
    await readied(b);
    expect(b.far.pipe.landed(devbox).size).toBe(1);
  });

  test("an archive whose sha256 does not match there is refused in the machine's words, and the lanes are not opened over it", async () => {
    const b = await bench();
    b.far.failsPlacing =
      "the archive handed to x has sha256 0, where the machine you sit at sent 1\n";
    expect(await readied(b)).toEqual({
      kind: "refused",
      why: "Tend could not be put on devbox: the archive handed to x has sha256 0, where the machine you sit at sent 1",
    });
    expect(b.lanes).toEqual([]);
    expect(await b.reached.pipe.open(devbox, "control", null)).toEqual({
      kind: "unreachable",
    });
  });

  test("a machine that cannot be reached, or whose home is not a folder's path, is refused in words", async () => {
    const b = await bench();
    b.far.pipe.refuse(devbox, { kind: "signed-out", cure: CLOUD_SIGN_IN });
    const signedOut = await readied(b);
    b.far.pipe.admit(devbox);
    b.far.home = "nowhere";
    expect([signedOut, await readied(b)]).toEqual([
      { kind: "refused", why: "devbox is signed out: sign in to it again" },
      {
        kind: "refused",
        why: 'devbox did not say where its home folder is: it said "nowhere"',
      },
    ]);
  });

  test("its lanes open over the derived helper only once it is placed", async () => {
    const b = await bench();
    b.far.pipe.echo(devbox);
    const before = await b.reached.pipe.open(devbox, "control", null);
    await readied(b);
    const after = await b.reached.pipe.open(devbox, "control", null);
    expect([before.kind, after.kind]).toEqual(["unreachable", "opened"]);
  });

  test("once linked, every build but the one placed is removed from the programs' folder, and nothing is removed before it was placed", async () => {
    const b = await bench();
    const early = await b.reached.linked(new AbortController().signal);
    expect([early, b.far.scripts]).toEqual([
      {
        kind: "refused",
        why: "Tend was not put on devbox from the machine you sit at yet, so nothing there is removed",
      },
      [],
    ]);
    await readied(b);
    expect(await b.reached.linked(new AbortController().signal)).toEqual({
      kind: "done",
    });
    expect(wordsGiven(b.far.scripts.at(-1) ?? "")).toEqual([ROOT, "home-1"]);
  });
});

const OWN_AT = `${FOLDER}/own`;
const DAEMON = [
  `${FOLDER}/tend-daemon`,
  "--under",
  `${HOME}/.local/share/dev.tend`,
  "--worktrees",
  `${HOME}/tend-worktrees/dev.tend`,
  "--code",
  `${FOLDER}/code`,
  "--own",
  OWN_AT,
];

const ownLanded = (b: Bench): readonly [string, Uint8Array] => {
  const found = [...b.far.pipe.landed(devbox)]
    .filter(([path]) => path.startsWith(`${FOLDER}/own-`))
    .at(-1);
  if (found === undefined) throw new Error("no own archive was handed");
  return found;
};

const yours = async (b: Bench): Promise<void> => {
  for (const path of [
    "toolkits/greeting/index.ts",
    "toolkits/greeting/words.ts",
    "roles/greeter.ts",
    ".git/HEAD",
    "node_modules/left/index.js",
    "toolkits/.draft.ts",
  ])
    await b.here.files.writeAtomic(`/own/${path}`, encoded(`// ${path}\n`));
  b.here.env.set("PATH", "/usr/bin:/bin");
  b.own = ["/own"];
};

const handOwn = (b: Bench) => b.reached.handOwn(new AbortController().signal);

describe("your folder on a machine Home puts its build on", () => {
  test("with no folder of yours, Home places its build, asks whether anything of yours is there to take off, tells the daemon where a folder would be, and packs nothing", async () => {
    const b = await bench();
    const ready = await readied(b);
    expect(ready.kind === "ready" ? ready.far.daemon : ready).toEqual(DAEMON);
    expect(b.far.scripts).toEqual([
      ASK,
      `${wordsOf([`${FOLDER}/tend-daemon`, `${FOLDER}/placed`, `${FOLDER}.tar.gz`])}\n${HELD}`,
      `${wordsOf([`${FOLDER}.tar.gz`, sha256(LINUX), FOLDER])}\n${PLACE}`,
      `${wordsOf([`${FOLDER}/tend-daemon`, `${OWN_AT}/handed`])}\n${HELD}`,
    ]);
    expect([
      b.here.processes.ran(),
      await handOwn(b),
      b.far.scripts.length,
    ]).toEqual([[], { kind: "done" }, 4]);
  });

  test("with no folder named, three reloads of Home's code send nothing to the machine; placed again, it is asked once more whether anything of yours is there", async () => {
    const b = await bench();
    await readied(b);
    const placed = b.far.scripts.length;
    const reloads = [await handOwn(b), await handOwn(b), await handOwn(b)];
    const reloaded = b.far.scripts.length;
    await readied(b);
    const asked = b.far.scripts
      .slice(reloaded)
      .filter((script) => wordsGiven(script)[1] === `${OWN_AT}/handed`).length;
    expect([reloads, reloaded - placed, asked]).toEqual([
      [{ kind: "done" }, { kind: "done" }, { kind: "done" }],
      0,
      1,
    ]);
  });

  test("your folder is packed from the files the loader reads, handed after the build as one archive named by its sha256, placed in the build's folder, and the daemon is told it with --own", async () => {
    const b = await bench();
    await yours(b);
    const ready = await readied(b);
    expect(ready.kind === "ready" ? ready.far.daemon : ready).toEqual(DAEMON);
    expect(b.here.processes.ran()).toEqual([]);
    const [landedPath, landedBytes] = ownLanded(b);
    const unpacked = decoded(Bun.gunzipSync(new Uint8Array(landedBytes)));
    expect([
      unpacked.includes("./roles/greeter.ts"),
      unpacked.includes("./toolkits/greeting/index.ts"),
      unpacked.includes("./toolkits/greeting/words.ts"),
      unpacked.includes(".git/HEAD"),
      unpacked.includes("node_modules"),
      unpacked.includes(".draft.ts"),
    ]).toEqual([true, true, true, false, false, false]);
    const hash = sha256(landedBytes);
    expect(landedPath).toBe(`${FOLDER}/own-${hash}.tar.gz`);
    expect(b.far.scripts.slice(3).map(wordsGiven)).toEqual([
      [`${FOLDER}/tend-daemon`, `${OWN_AT}/handed`],
      [landedPath, hash, OWN_AT, "/own"],
    ]);
    expect([b.far.placed.get(`${OWN_AT}/handed`), b.reported]).toEqual([
      `${MINTED(1)}\n${hash}\n/own\n`,
      [],
    ]);
  });

  test("while the link is up, an unchanged folder is not handed again and a changed one is, into the same place", async () => {
    const b = await bench();
    await yours(b);
    await readied(b);
    expect([await handOwn(b), b.far.pipe.landed(devbox).size]).toEqual([
      { kind: "done" },
      2,
    ]);
    await b.here.files.writeAtomic(
      "/own/toolkits/greeting/index.ts",
      encoded("// changed\n"),
    );
    expect(await handOwn(b)).toEqual({ kind: "done" });
    const [secondPath, secondBytes] = ownLanded(b);
    const secondHash = sha256(secondBytes);
    expect([secondPath, b.far.placed.get(`${OWN_AT}/handed`)]).toEqual([
      `${FOLDER}/own-${secondHash}.tar.gz`,
      `${MINTED(2)}\n${secondHash}\n/own\n`,
    ]);
    await readied(b);
    expect(b.far.pipe.landed(devbox).size).toBe(3);
  });

  test("a folder that could not be packed does not stop the link: the daemon is still told the place, nothing of yours is handed, and the link says why in the pack's own words, reported to health once for each hand-off that fails", async () => {
    const b = await bench();
    b.own = ["/missing-own"];
    const ready = await readied(b);
    expect(ready.kind === "ready" ? ready.far.daemon : ready).toEqual(DAEMON);
    expect([
      b.reached.ownHandOff().kind,
      b.reported.length,
      [...b.far.pipe.landed(devbox).keys()],
    ]).toEqual(["failed", 1, [`${FOLDER}.tar.gz`]]);
    const again = await handOwn(b);
    expect([again.kind, b.reported.length]).toEqual(["refused", 2]);
  });

  test("a send of your folder that fails is how the last hand-off went, in its own words whole, and is reported to health once, until the next hand-off that works clears the row and reports nothing", async () => {
    const b = await bench();
    await readied(b);
    const before = b.reached.ownHandOff();
    await yours(b);
    b.hands.refuses =
      "the bulk lane to devbox closed while the archive was on its way";
    const failed = [await handOwn(b), b.reached.ownHandOff()];
    b.hands.refuses = null;
    const retried = await handOwn(b);
    const [, landedBytes] = ownLanded(b);
    expect([
      before,
      ...failed,
      retried,
      b.reached.ownHandOff(),
      b.far.placed.get(`${OWN_AT}/handed`),
      b.reported,
    ]).toEqual([
      { kind: "clear" },
      {
        kind: "refused",
        why: "your folder /own could not be put on devbox: the bulk lane to devbox closed while the archive was on its way",
      },
      {
        kind: "failed",
        why: "your folder /own could not be put on devbox: the bulk lane to devbox closed while the archive was on its way",
      },
      { kind: "done" },
      { kind: "clear" },
      `${MINTED(1)}\n${sha256(landedBytes)}\n/own\n`,
      [
        "your folder was not put on devbox: your folder /own could not be put on devbox: the bulk lane to devbox closed while the archive was on its way",
      ],
    ]);
  });

  test("a folder named while the daemon runs is handed to it with no start, and once it is un-named what was handed is taken off, again with no start, and reloads after that send nothing", async () => {
    const b = await bench();
    await readied(b);
    await yours(b);
    const first = await handOwn(b);
    const [, landedBytes] = ownLanded(b);
    expect([first, b.far.placed.get(`${OWN_AT}/handed`)]).toEqual([
      { kind: "done" },
      `${MINTED(1)}\n${sha256(landedBytes)}\n/own\n`,
    ]);
    b.own = [];
    expect([
      await handOwn(b),
      b.far.placed.has(`${OWN_AT}/handed`),
      wordsGiven(b.far.scripts.at(-1) ?? ""),
      b.far.scripts.at(-1)?.endsWith(UNPLACE_OWN),
    ]).toEqual([{ kind: "done" }, false, [OWN_AT], true]);
    const taken = b.far.scripts.length;
    const placing = [...b.doing];
    expect([
      await handOwn(b),
      await handOwn(b),
      b.far.scripts.length - taken,
      b.doing,
    ]).toEqual([{ kind: "done" }, { kind: "done" }, 0, placing]);
  });

  test("two hand-offs at once leave the folder as it was packed last, whichever pack ends first", async () => {
    const OWN_A = encoded("your folder, packed");
    const OWN_B = encoded("your folder, changed and packed again");
    const OWN_C = encoded("your folder, changed once more");
    const far = machine();
    const { files, clock } = fakeWorld(FAKE_START);
    await files.writeAtomic("/ships/linux-x64.tar.gz", LINUX);
    const packing: {
      readonly bytes: Uint8Array;
      readonly done: (packed: OwnPacked) => void;
    }[] = [];
    const now = { folder: OWN_A, holding: false };
    const packedOf = (bytes: Uint8Array): OwnPacked => ({
      kind: "packed",
      folder: "/own",
      bytes,
      sha256: sha256(bytes),
      left: [],
    });
    const own: Own = () => {
      const bytes = now.folder;
      if (!now.holding) return Promise.resolve(packedOf(bytes));
      return new Promise((done) => {
        packing.push({ bytes, done });
      });
    };
    const reached = placer({
      files,
      ships: SHIPS,
      shell: () => far.pipe,
      lanes: () => () => far.pipe,
      own,
      report: () => {},
      log: () => {},
      clock,
      local: null,
      cache: null,
      fetchArchive: null,
    })(devbox, "tend-devbox");
    const signal = new AbortController().signal;
    await reached.ready(() => {}, signal);
    now.holding = true;
    now.folder = OWN_B;
    const first = reached.handOwn(signal);
    now.folder = OWN_C;
    const second = reached.handOwn(signal);
    let settled = false;
    void Promise.all([first, second]).then(() => {
      settled = true;
    });
    for (let tick = 0; tick < 1_000 && !settled; tick += 1) {
      await Promise.resolve();
      const last = packing.pop();
      if (last !== undefined) last.done(packedOf(last.bytes));
    }
    expect([
      settled,
      far.placed.get(`${OWN_AT}/handed`)?.split("\n")[1],
    ]).toEqual([true, sha256(OWN_C)]);
  });
});

describe("every script sent quotes each word it is given", () => {
  test("a word with a space, a quote and a dollar is one word to sh", () => {
    expect(wordsOf(["/home/it's $HOME", "two words"])).toBe(
      `set -- '/home/it'"'"'s $HOME' 'two words'`,
    );
  });
});

describe("stopping the daemon on a machine Home puts its build on", () => {
  test("Home asks the machine its home and system and names its own build's helper and the state folder there, placing nothing", async () => {
    const b = await bench();
    expect(await b.reached.stopping(new AbortController().signal)).toEqual({
      kind: "ready",
      stopper: {
        helper: [
          "/bin/sh",
          "-c",
          expect.any(String),
          "tend-helper",
          `${FOLDER}/tend-daemon`,
          ROOT,
          "helper",
        ],
        state: `${HOME}/.local/share/dev.tend/state`,
      },
    });
    expect([b.far.scripts, b.far.pipe.landed(devbox).size]).toEqual([[ASK], 0]);
  });

  test("a machine that does not say its home, or runs a system Home has no build for, is refused in words", async () => {
    const b = await bench();
    b.far.uname = "Plan9 mips";
    expect(await b.reached.stopping(new AbortController().signal)).toEqual({
      kind: "refused",
      why: "devbox runs Plan9 mips, and the machine you sit at has Tend for linux-x64, macos-arm64 only",
    });
  });
});
