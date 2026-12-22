import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { packedHere } from "../../apps/daemon/src/machines/placer";
import { BuildId } from "../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../packages/world/src/fake";
import {
  askedOf,
  checkPersonal,
  clientConfig,
  editPersonal,
  LANTERN,
  farShell,
  FAR_PROFILES,
  gateGitOf,
  gitAheadProfile,
  ownGitRefusal,
  laidOut,
  pairOf,
  sshdConfig,
  standInPipe,
  USAGE,
  type Laid,
  type Loopback,
} from "./linked-upgrade";
import { HOME_REQUESTS } from "./requests";

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const sha256 = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const ARCHIVE = encoded("the mac archive");
const LINUX = encoded("the linux archive");

const manifestOf = (
  build: string,
  archives: readonly (readonly [string, Uint8Array])[],
): Uint8Array =>
  encoded(
    JSON.stringify({
      build,
      files: [],
      archives: archives.map(([system, bytes]) => ({
        system,
        path: `${system}.tar.gz`,
        bytes: bytes.length,
        sha256: sha256(bytes),
      })),
    }),
  );

const benched = async (build: string) => {
  const bench = fakeWorld(FAKE_START);
  const at = `/builds/${build}`;
  const files = {
    folder: async () => {
      await bench.files.writeProgram(
        `${at}/macos-arm64/tend-daemon`,
        encoded("daemon"),
      );
      await bench.files.writeAtomic(
        `${at}/code/roles/builder/index.ts`,
        encoded("export default 1\n"),
      );
      await bench.files.writeAtomic(
        `${at}/manifest.json`,
        manifestOf(build, [
          ["macos-arm64", ARCHIVE],
          ["linux-x64", LINUX],
        ]),
      );
      await bench.files.writeAtomic(`${at}/macos-arm64.tar.gz`, ARCHIVE);
      await bench.files.writeAtomic(`${at}/linux-x64.tar.gz`, LINUX);
    },
    app: async (archives: readonly (readonly [string, Uint8Array])[]) => {
      const contents = `${at}/Tend.app/Contents`;
      await bench.files.writeProgram(
        `${contents}/MacOS/tend-daemon`,
        encoded("daemon"),
      );
      await bench.files.writeAtomic(
        `${contents}/Resources/code/roles/builder/index.ts`,
        encoded("export default 1\n"),
      );
      await bench.files.writeAtomic(
        `${contents}/Resources/ships/manifest.json`,
        manifestOf(build, archives),
      );
      for (const [system, bytes] of archives)
        await bench.files.writeAtomic(
          `${contents}/Resources/ships/${system}.tar.gz`,
          bytes,
        );
    },
  };
  return { bench, at, files };
};

describe("what the linked upgrade gate is asked", () => {
  test("two absolute build folders, old then new, reach the far machine over loopback ssh unless the pipe is named", () => {
    expect(askedOf(["/b/old", "/b/new"])).toEqual({
      kind: "asked",
      old: "/b/old",
      next: "/b/new",
      transport: "ssh",
    });
    expect(askedOf(["--transport", "pipe", "/b/old/", "/b/new"])).toEqual({
      kind: "asked",
      old: "/b/old",
      next: "/b/new",
      transport: "pipe",
    });
  });

  test("a relative folder, one folder, the same folder twice or an unknown transport is refused before anything runs", () => {
    expect(askedOf(["b/old", "/b/new"])).toEqual({
      kind: "refused",
      why: `b/old is not an absolute path; ${USAGE}`,
    });
    expect(askedOf(["/b/old"])).toEqual({ kind: "refused", why: USAGE });
    expect(askedOf(["/b/old", "/b/old/"])).toEqual({
      kind: "refused",
      why: "the old and the new build folder are both /b/old",
    });
    expect(
      askedOf(["/b/old", "/b/new", "--transport", "carrier-pigeon"]),
    ).toEqual({
      kind: "refused",
      why: `--transport is ssh or pipe, and it was "carrier-pigeon"; ${USAGE}`,
    });
  });
});

describe("where a build folder keeps its daemon, code and ships", () => {
  test("a full build folder is read as one: its own daemon, code and manifest, with this machine's archive checked by sha256", async () => {
    const { bench, at, files } = await benched("0.1.77+abc");
    await files.folder();
    const laid = await laidOut(bench.files, at, "macos-arm64");
    expect(laid).toEqual({
      kind: "laid",
      layout: {
        from: "build folder",
        folder: at,
        daemon: `${at}/macos-arm64/tend-daemon`,
        code: `${at}/code`,
        ships: at,
        build: BuildId.spelled("0.1.77+abc"),
        archive: {
          system: "macos-arm64",
          path: "macos-arm64.tar.gz",
          bytes: ARCHIVE.length,
          sha256: sha256(ARCHIVE),
        },
      },
    });
  });

  test("a 0.0.19 app with a bundled archive sends the exact archive it carries", async () => {
    const { bench, at, files } = await benched("0.0.19+def");
    await files.app([
      ["macos-arm64", ARCHIVE],
      ["linux-x64", LINUX],
    ]);
    const laid = await laidOut(bench.files, at, "macos-arm64");
    const contents = `${at}/Tend.app/Contents`;
    expect(
      laid.kind === "laid"
        ? [
            laid.layout.archive.sha256,
            laid.layout.from,
            laid.layout.daemon,
            laid.layout.code,
            laid.layout.ships,
          ]
        : laid,
    ).toEqual([
      sha256(ARCHIVE),
      "Tend.app",
      `${contents}/MacOS/tend-daemon`,
      `${contents}/Resources/code`,
      `${contents}/Resources/ships`,
    ]);
  });

  test("a signed Mac app repacks the current daemon even when its earlier archive is embedded", async () => {
    const { bench, at, files } = await benched("0.0.20+signed");
    await files.app([["macos-arm64", ARCHIVE]]);
    const contents = `${at}/Tend.app/Contents`;
    const daemon = `${contents}/MacOS/tend-daemon`;
    await bench.files.writeProgram(daemon, encoded("signed daemon"));
    const laid = await laidOut(
      bench.files,
      at,
      "macos-arm64",
      async (binary, code, runtime) =>
        (await packedHere(bench.files, binary, code, runtime)).sha256,
    );
    const packed = await packedHere(
      bench.files,
      daemon,
      `${contents}/Resources/code`,
    );
    expect(packed.sha256).not.toBe(sha256(ARCHIVE));
    expect(laid.kind === "laid" && laid.layout.archive.sha256).toBe(
      packed.sha256,
    );
  });

  test("a Mac app with an altered embedded archive is refused before any local repack", async () => {
    const { bench, at, files } = await benched("0.0.20+signed");
    await files.app([["macos-arm64", ARCHIVE]]);
    await bench.files.writeAtomic(
      `${at}/Tend.app/Contents/Resources/ships/macos-arm64.tar.gz`,
      encoded("tampered"),
    );
    const laid = await laidOut(bench.files, at, "macos-arm64", async () => {
      throw new Error("unexpected repack");
    });
    expect(laid.kind === "refused" && laid.why).toContain("has sha256");
  });

  test("a released Tend.app that lists this machine's archive without carrying it expects the far to hold its own daemon packed here, not the listed archive", async () => {
    const { bench, at, files } = await benched("0.1.78+def");
    await files.app([["linux-x64", LINUX]]);
    const contents = `${at}/Tend.app/Contents`;
    await bench.files.writeAtomic(
      `${contents}/Resources/ships/manifest.json`,
      manifestOf("0.1.78+def", [
        ["macos-arm64", ARCHIVE],
        ["linux-x64", LINUX],
      ]),
    );
    const laid = await laidOut(
      bench.files,
      at,
      "macos-arm64",
      async (binary, code) =>
        (await packedHere(bench.files, binary, code)).sha256,
    );
    const packed = await packedHere(
      bench.files,
      `${contents}/MacOS/tend-daemon`,
      `${contents}/Resources/code`,
    );
    expect(laid.kind === "laid" ? laid.layout.archive.sha256 : laid).toBe(
      packed.sha256,
    );
    expect(packed.sha256 === sha256(ARCHIVE)).toBe(false);
  });

  test("a split desktop starts the native daemon and packs its portable sibling for the peer", async () => {
    const { bench, at, files } = await benched("0.0.18+abc");
    await files.app([]);
    const contents = `${at}/Tend.app/Contents`;
    await bench.files.writeAtomic(
      `${contents}/Resources/ships/manifest.json`,
      manifestOf("0.0.18+abc", [["macos-arm64", ARCHIVE]]),
    );
    const runtime = `${contents}/MacOS/tend-runtime`;
    await bench.files.writeProgram(runtime, encoded("portable"));
    const laid = await laidOut(
      bench.files,
      at,
      "macos-arm64",
      async (binary, code) =>
        (await packedHere(bench.files, binary, code)).sha256,
    );
    const packed = await packedHere(
      bench.files,
      runtime,
      `${contents}/Resources/code`,
    );
    expect(
      laid.kind === "laid"
        ? [laid.layout.daemon, laid.layout.archive.sha256]
        : laid,
    ).toEqual([`${contents}/MacOS/tend-daemon`, packed.sha256]);
  });

  test("a native peer requires the CLI and packs both executables", async () => {
    const { bench, at, files } = await benched("0.0.20+abc");
    await files.app([]);
    const contents = `${at}/Tend.app/Contents`;
    const previous = manifestOf("0.0.20+abc", [["macos-arm64", ARCHIVE]]);
    const manifest = {
      ...JSON.parse(new TextDecoder().decode(previous)),
      nativePeers: true,
    };
    await bench.files.writeAtomic(
      `${contents}/Resources/ships/manifest.json`,
      encoded(JSON.stringify(manifest)),
    );
    const missing = await laidOut(bench.files, at, "macos-arm64");
    expect(missing.kind === "refused" && missing.why).toContain("tend-runtime");
    const runtime = `${contents}/MacOS/tend-runtime`;
    await bench.files.writeProgram(runtime, encoded("portable"));
    const laid = await laidOut(
      bench.files,
      at,
      "macos-arm64",
      async (daemon, code, companion) =>
        (await packedHere(bench.files, daemon, code, companion)).sha256,
    );
    const expected = await packedHere(
      bench.files,
      `${contents}/MacOS/tend-daemon`,
      `${contents}/Resources/code`,
      runtime,
    );
    expect(laid.kind === "laid" && laid.layout.archive.sha256).toBe(
      expected.sha256,
    );
  });

  test("a Tend.app that ships Linux archives only cannot link a Mac, and is refused asking for the full build folder", async () => {
    const { bench, at, files } = await benched("0.1.77+abc");
    await files.app([["linux-x64", LINUX]]);
    const laid = await laidOut(bench.files, at, "macos-arm64");
    expect(laid.kind === "refused" ? laid.why : laid).toContain(
      "ships Tend 0.1.77+abc for linux-x64 only, and this machine is macos-arm64: give the full build folder of that tag",
    );
  });

  test("an archive whose bytes are not the ones its manifest lists is refused", async () => {
    const { bench, at, files } = await benched("0.1.77+abc");
    await files.folder();
    await bench.files.writeAtomic(
      `${at}/macos-arm64.tar.gz`,
      encoded("tampered"),
    );
    const laid = await laidOut(bench.files, at, "macos-arm64");
    expect(laid.kind === "refused" ? laid.why : laid).toContain(
      `${at}/macos-arm64.tar.gz has sha256 ${sha256(encoded("tampered"))}, where ${at}/manifest.json lists ${sha256(ARCHIVE)}`,
    );
  });

  test("the old and the new folder must hold two different builds", async () => {
    const { bench, at, files } = await benched("0.1.77+abc");
    await files.folder();
    const laid = await laidOut(bench.files, at, "macos-arm64");
    expect(pairOf(laid, laid)).toEqual({
      kind: "refused",
      why: "the old and the new folder are both Tend 0.1.77+abc: an upgrade needs two builds",
    });
    const missing: Laid = { kind: "refused", why: "nothing there" };
    expect([pairOf(missing, laid), pairOf(laid, missing)]).toEqual([
      { kind: "refused", why: "the old build: nothing there" },
      { kind: "refused", why: "the new build: nothing there" },
    ]);
  });
});

const LOOP: Loopback = {
  root: "/tmp/tl-x",
  alias: "tend-gate-1",
  port: 40022,
  user: "someone",
  farHome: "/tmp/tl-x/far",
  path: "/usr/bin:/bin",
};

describe("the edited toolkit on the linked Tendy", () => {
  type Fault =
    | "none"
    | "home changed"
    | "peer changed"
    | "stale source"
    | "refused"
    | "wrong folder"
    | "local"
    | "missing"
    | "missing here"
    | "turn not finished"
    | "turn stopped"
    | "next turn"
    | "different person"
    | "partial reply"
    | "old transcript"
    | "prior request"
    | "stale reply"
    | "prior build"
    | "wrong Tendy"
    | "wrong machine"
    | "wrong edit";

  const exercise = async (
    fault: Fault,
    mode: "done" | "delivery" | "gate" = "done",
  ) => {
    const { files } = fakeWorld(FAKE_START);
    const folder = "/near/personal";
    const build = BuildId.spelled("0.1.78+deaddeaddead");
    const place = "/far/" + build;
    const handed = place + "/own/ABCDEFG123";
    const personal = await editPersonal(files, folder, "my edit", LANTERN);
    const label = await files.read(folder + "/label.ts");
    expect(new TextDecoder().decode(label)).toContain("my edit");
    await files.writeAtomic(
      place + "/own/handed",
      encoded(
        `ABCDEFG123\n${"a".repeat(64)}\n${fault === "stale source" ? "/other" : folder}\n`,
      ),
    );
    await files.writeAtomic(
      handed + "/toolkits/lantern.ts",
      await files.read(folder + "/toolkits/lantern.ts"),
    );
    await files.writeAtomic(handed + "/label.ts", label);
    if (fault === "home changed")
      await files.writeAtomic(folder + "/label.ts", encoded("overwritten"));
    if (fault === "peer changed")
      await files.writeAtomic(
        handed + "/toolkits/lantern.ts",
        encoded("wrong source"),
      );
    let message = "";
    let id = "";
    let reads = 0;
    const home: Parameters<typeof checkPersonal>[0] = {
      requests: HOME_REQUESTS,
      waits: {
        until: async (what, look, holds) => {
          for (let step = 0; step < 3; step++) {
            const result = await look();
            if (holds(result)) return result;
          }
          throw new Error(what);
        },
      },
      send: async ({ procedure, input }) => {
        if (procedure === "code.yours") {
          const { machine } = input as { machine: string };
          return {
            kind: "current",
            from: machine === "local" || fault === "local" ? "here" : "handed",
            folder: fault === "wrong folder" ? "/elsewhere" : folder,
            notes: [],
            roles: [],
            plugins: [],
            refused:
              fault === "refused"
                ? [{ name: "lantern", why: "failed to load" }]
                : [],
            toolkits:
              fault === "missing" ||
              (fault === "missing here" && machine === "local")
                ? []
                : [personal.label],
          };
        }
        if (procedure === "tendies.say") {
          expect(id).toBe("");
          message = (input as { words: string }).words;
          id = (input as { id: string }).id;
          expect(message).toBe(
            'call the Tend tool lantern.read with {"stamp":"fresh"}',
          );
          if (mode !== "done")
            return {
              kind: "queued",
              condition: {
                waitsFor: "the previous turn to finish",
                on: { kind: mode },
              },
            };
          return { kind: "done", done: {} };
        }
        expect(procedure).toBe("tendies.transcript");
        const receipt = {
          label: fault === "wrong edit" ? "original" : personal.label,
          machine: fault === "wrong machine" ? "local" : "devbox",
          tendy: fault === "wrong Tendy" ? "somebody" : "fern",
          build: fault === "prior build" ? "0.1.77+aaaa" : build,
          stamp: fault === "stale reply" ? "earlier" : "fresh",
        };
        const answer = {
          kind: "agent",
          words:
            "Tend answered: " +
            JSON.stringify({ kind: "done", done: { receipt } }),
          ended: { kind: fault === "partial reply" ? "stopped" : "whole" },
        };
        const person = {
          kind: "person",
          words: message,
          id: fault === "prior request" ? "say-earlier" : id,
        };
        const end = {
          kind: "turn",
          edge: fault === "turn stopped" ? "stopped" : "ended",
        };
        const rows: unknown[] = [person];
        if (fault === "next turn")
          rows.push(end, { kind: "turn", edge: "opened" });
        if (fault === "different person")
          rows.push({ ...person, id: "say-other" });
        if (fault === "old transcript") rows.unshift(answer);
        else rows.push(answer);
        reads++;
        if (mode === "delivery") {
          const opened = { kind: "turn", edge: "opened" };
          const prior = [
            opened,
            { kind: "mail" },
            { ...answer, words: "I heard: FYI from Tend" },
          ];
          if (reads === 1) return { rows: prior.map((row) => ({ row })) };
          rows.unshift(...prior, end, opened);
          if (reads === 3)
            rows.push(
              { kind: "mail" },
              { ...answer, words: "I heard: one more note" },
            );
        }
        if (
          fault !== "turn not finished" &&
          (mode !== "delivery" || reads === 3)
        )
          rows.push(end);
        return { rows: rows.map((row) => ({ row })) };
      },
    };
    await checkPersonal(home, files, personal, place, build, "fern", "fresh");
    expect(reads).toBe(mode === "delivery" ? 3 : 1);
  };

  test("the original Home folder is handed to the peer and its tool answers a fresh call on the expected build", async () => {
    await exercise("none");
  });

  test("a queued request is sent once and still requires its own fresh reply", async () => {
    await exercise("none", "delivery");
    await expect(exercise("none", "gate")).rejects.toThrow("tendies.say");
    await expect(exercise("prior request", "delivery")).rejects.toThrow(
      "personal toolkit",
    );
    await expect(exercise("stale reply", "delivery")).rejects.toThrow(
      "personal toolkit",
    );
  });

  test("a source change, stale handoff, partial load or local-only report fails the gate", async () => {
    for (const fault of [
      "home changed",
      "peer changed",
      "stale source",
      "refused",
      "wrong folder",
      "local",
      "missing",
      "missing here",
    ] as const) {
      await expect(exercise(fault)).rejects.toThrow("personal toolkit");
    }
  });

  test("a stale transcript or a reply from the wrong build, Tendy, machine or edit cannot pass", async () => {
    for (const fault of [
      "turn not finished",
      "turn stopped",
      "next turn",
      "different person",
      "partial reply",
      "old transcript",
      "prior request",
      "stale reply",
      "prior build",
      "wrong Tendy",
      "wrong machine",
      "wrong edit",
    ] as const) {
      await expect(exercise(fault)).rejects.toThrow("personal toolkit");
    }
  });
});

describe("the old build's Git", () => {
  test("only a job that asks for older Git requires it; elsewhere the machine's own Git runs whichever isolation it takes", () => {
    expect([undefined, "", "older-than-2.41", "newer"].map(gateGitOf)).toEqual([
      "own",
      "own",
      "older-than-2.41",
      {
        kind: "refused",
        why: 'TEND_GATE_GIT is older-than-2.41 or unset, and it was "newer"',
      },
    ]);
    const apple = "git version 2.50.1 (Apple Git-155)";
    expect([
      ownGitRefusal("own", apple, "attr-source"),
      ownGitRefusal("own", "git version 2.39.5", "info-attributes"),
      ownGitRefusal("older-than-2.41", "git version 2.39.5", "info-attributes"),
      ownGitRefusal("older-than-2.41", apple, "attr-source"),
      ownGitRefusal("own", "hub version 2.14.2", null),
    ]).toEqual([
      null,
      null,
      null,
      `this runner's own Git is ${apple}, which takes --attr-source, so the gate no longer covers Git older than 2.41: run it on a runner whose Git is older`,
      "the far machine's own Git names no version: hub version 2.14.2",
    ]);
  });

  test("the far profiles put a newer Git first for a login shell, bash or zsh", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "tl-git-")));
    try {
      const ahead = join(home, "git ahead");
      await mkdir(ahead);
      await writeFile(join(ahead, "git"), "#!/bin/sh\n", { mode: 0o755 });
      for (const name of FAR_PROFILES)
        await writeFile(join(home, name), gitAheadProfile(ahead));
      const shells = ["/bin/bash", "/bin/zsh"].filter((shell) =>
        existsSync(shell),
      );
      const found = shells.map((shell) =>
        Bun.spawnSync([shell, "-ilc", "command -v git"], {
          env: { HOME: home, PATH: "/usr/bin:/bin" },
          stdin: "ignore",
        })
          .stdout.toString()
          .trim()
          .split("\n")
          .at(-1),
      );
      expect(shells.length).toBeGreaterThan(0);
      expect(found).toEqual(shells.map(() => join(ahead, "git")));
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe("the disposable loopback ssh", () => {
  test("sshd listens on loopback alone, takes the one disposable key, forwards nothing, and lands every command in the isolated far home", () => {
    const config = sshdConfig(LOOP).split("\n");
    expect(config).toEqual(
      expect.arrayContaining([
        "Port 40022",
        "ListenAddress 127.0.0.1",
        "AuthenticationMethods publickey",
        "AuthorizedKeysFile /tmp/tl-x/ssh/authorized_keys",
        "AllowUsers someone",
        "AllowTcpForwarding no",
        "AllowStreamLocalForwarding no",
        "PermitUserRC no",
        "ForceCommand /tmp/tl-x/ssh/far-shell",
      ]),
    );
    expect(farShell(LOOP)).toContain(
      "HOME='/tmp/tl-x/far'\nPATH='/usr/bin:/bin'\nexport HOME PATH",
    );
  });

  test("the client config names the one alias, its key and known host, and trusts nothing else", () => {
    const config = clientConfig(LOOP).split("\n");
    expect(config).toEqual(
      expect.arrayContaining([
        "Host tend-gate-1",
        "  HostName 127.0.0.1",
        "  Port 40022",
        "  IdentityFile /tmp/tl-x/ssh/client_ed25519",
        "  IdentitiesOnly yes",
        "  IdentityAgent none",
        "  UserKnownHostsFile /tmp/tl-x/ssh/known_hosts",
        "  GlobalKnownHostsFile /dev/null",
        "  StrictHostKeyChecking yes",
        "  BatchMode yes",
      ]),
    );
  });

  test("the stand-in pipe runs the alias's commands in the far home and refuses any other host", async () => {
    const root = await mkdtemp("/tmp/tl-test-");
    try {
      await mkdir(`${root}/far`);
      const reach = await standInPipe(root, `${root}/far`, "/usr/bin:/bin");
      const run = Bun.spawnSync(
        [
          `${reach.bin}/ssh`,
          "-T",
          "--",
          reach.alias,
          'printf "%s|%s" "$HOME" "$(pwd -P)"',
        ],
        { env: { PATH: "/usr/bin:/bin" } },
      );
      const stranger = Bun.spawnSync(
        [`${reach.bin}/ssh`, "--", "example.invalid", "true"],
        { env: { PATH: "/usr/bin:/bin" } },
      );
      expect([run.stdout.toString(), stranger.exitCode]).toEqual([
        `${root}/far|${await realpath(`${root}/far`)}`,
        255,
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
