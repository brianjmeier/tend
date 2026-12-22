import { describe, expect, test } from "bun:test";

import { BuildId } from "../../../packages/protocol/src/index";
import { ISOLATE_FLAG } from "./isolate/index";
import {
  parseCommitId,
  type CommitId,
} from "../../../packages/world/src/index";
import {
  buildOf,
  builtFromOf,
  itselfOf,
  modeOf,
  peerProgramOf,
  runsAgain,
  versionOf,
  type Itself,
} from "./itself";

const SDK = "5d41402abc4b2a76b9719d911017c592";
const FROM = "7a3f9c1e5b2d4086a1c3e5f7092b4d6f8a0c2e4b";
const MADE_FROM = ((): CommitId => {
  const commit = parseCommitId(FROM);
  if (typeof commit !== "string") throw new Error("the commit is no commit");
  return commit;
})();
const COMPILED: Itself = {
  kind: "compiled",
  file: "/opt/tend/builds/abc1234/tend-daemon",
  build: BuildId.spelled("abc1234"),
  sdk: SDK,
  from: MADE_FROM,
};
const SOURCE: Itself = {
  kind: "source",
  runtime: "/usr/local/bin/bun",
  entry: "/checkout/apps/daemon/src/tend-daemon.ts",
};

describe("which program a linked machine can be handed from here", () => {
  test("a compiled file is handed on; one from the Nix store starts only where that store is, and a run from source has none", () => {
    expect([
      peerProgramOf(COMPILED),
      peerProgramOf({
        ...COMPILED,
        file: "/nix/store/abc-tend-0.0.20/lib/tend/bin/tend-daemon",
      }),
      peerProgramOf(SOURCE),
    ]).toEqual(["/opt/tend/builds/abc1234/tend-daemon", null, null]);
  });
});

describe("how this program runs itself again", () => {
  test("a compiled file runs itself with the mode word, and nothing else in front", () => {
    expect([
      runsAgain(COMPILED, ["helper"]),
      runsAgain(COMPILED, [ISOLATE_FLAG]),
    ]).toEqual([
      { program: "/opt/tend/builds/abc1234/tend-daemon", args: ["helper"] },
      { program: "/opt/tend/builds/abc1234/tend-daemon", args: [ISOLATE_FLAG] },
    ]);
  });

  test("from source it is bun with the entry file and the same mode word", () => {
    expect([
      runsAgain(SOURCE, ["helper"]),
      runsAgain(SOURCE, [ISOLATE_FLAG]),
    ]).toEqual([
      {
        program: "/usr/local/bin/bun",
        args: ["/checkout/apps/daemon/src/tend-daemon.ts", "helper"],
      },
      {
        program: "/usr/local/bin/bun",
        args: ["/checkout/apps/daemon/src/tend-daemon.ts", ISOLATE_FLAG],
      },
    ]);
  });

  test("a program whose main module sits in the compiled file's own folder is compiled, and carries the build, the digest of the SDK and the commit compiled into it", () => {
    expect(
      itselfOf({
        execPath: "/opt/tend/builds/abc1234/tend-daemon",
        main: "/$bunfs/root/tend-daemon",
        built: "abc1234",
        sdk: SDK,
        from: FROM,
      }),
    ).toEqual(COMPILED);
  });

  test("a program run by bun from a file on disk is from source, and its entry is that file", () => {
    expect(
      itselfOf({
        execPath: "/usr/local/bin/bun",
        main: "/checkout/apps/daemon/src/tend-daemon.ts",
        built: null,
        sdk: null,
        from: null,
      }),
    ).toEqual(SOURCE);
  });

  test("a compiled file knows the commit it was made from; a run from source knows none", () => {
    expect([builtFromOf(COMPILED), builtFromOf(SOURCE)]).toEqual([
      { kind: "commit", commit: MADE_FROM },
      { kind: "unknown" },
    ]);
  });

  test("a compiled file with no build name, a name that is not a build's, no digest of the SDK it carries, or no commit it was made from, is refused in words", () => {
    expect([
      itselfOf({
        execPath: "/x/tend-daemon",
        main: "/$bunfs/root/tend-daemon",
        built: null,
        sdk: SDK,
        from: FROM,
      }),
      itselfOf({
        execPath: "/x/tend-daemon",
        main: "/$bunfs/root/tend-daemon",
        built: "next 7",
        sdk: SDK,
        from: FROM,
      }),
      itselfOf({
        execPath: "/x/tend-daemon",
        main: "/$bunfs/root/tend-daemon",
        built: "abc1234",
        sdk: null,
        from: FROM,
      }),
      itselfOf({
        execPath: "/x/tend-daemon",
        main: "/$bunfs/root/tend-daemon",
        built: "abc1234",
        sdk: SDK,
        from: null,
      }),
      itselfOf({
        execPath: "/x/tend-daemon",
        main: "/$bunfs/root/tend-daemon",
        built: "abc1234",
        sdk: SDK,
        from: "HEAD",
      }),
    ]).toEqual([
      "/x/tend-daemon was compiled without a build name: build it with bun run build",
      "/x/tend-daemon was compiled as next 7, which is not a build's name: 1 to 64 letters, digits, '.', '-', '_' or '+'",
      "/x/tend-daemon was compiled without the digest of the SDK it carries: build it with bun run build",
      "/x/tend-daemon was compiled without the commit it was made from: build it with bun run build",
      "/x/tend-daemon was compiled without the commit it was made from: build it with bun run build",
    ]);
  });
});

describe("the modes of the one program", () => {
  test("the isolated child is found by its flag wherever it sits in the arguments", () => {
    const placed = [
      [ISOLATE_FLAG],
      ["--code", "/c", ISOLATE_FLAG],
      ["helper", ISOLATE_FLAG],
      ["a", ISOLATE_FLAG, "b"],
    ];
    expect(placed.map((args) => modeOf(args).kind)).toEqual([
      "isolate",
      "isolate",
      "isolate",
      "isolate",
    ]);
  });

  test("helper takes the words after it as its job; --version asks the name; anything else is the daemon", () => {
    expect([
      modeOf(["helper", "mcp", "--socket", "/s"]),
      modeOf(["--version"]),
      modeOf(["--under", "/u", "--code", "/c"]),
      modeOf([]),
    ]).toEqual([
      { kind: "helper", args: ["mcp", "--socket", "/s"] },
      { kind: "version", args: [] },
      { kind: "daemon", args: ["--under", "/u", "--code", "/c"] },
      { kind: "daemon", args: [] },
    ]);
  });

  test("only a leading peer helper flag starts packaging or downloading", () => {
    for (const kind of ["pack-peer", "fetch-peer"] as const) {
      const flag = "--" + kind;
      expect(modeOf([flag, "a", "b"])).toEqual({ kind, args: ["a", "b"] });
      expect(modeOf(["--code", flag]).kind).toBe("daemon");
    }
  });

  test("only a leading --data-build asks which build wrote the data", () => {
    expect([
      modeOf(["--data-build", "/u"]),
      modeOf(["--under", "--data-build"]).kind,
    ]).toEqual([{ kind: "data-build", args: ["/u"] }, "daemon"]);
  });

  test("--prepare takes the words after it as the folder it dry-runs, and is never the daemon", () => {
    expect([
      modeOf(["--prepare", "--under", "/u"]),
      modeOf(["--under", "/u", "--prepare"]),
    ]).toEqual([
      { kind: "prepare", args: ["--under", "/u"] },
      { kind: "daemon", args: ["--under", "/u", "--prepare"] },
    ]);
  });
});

describe("the build's name", () => {
  test("a compiled file names the build compiled into it and refuses --build", () => {
    expect([buildOf(COMPILED, null), buildOf(COMPILED, "other-1")]).toEqual([
      { kind: "named", build: BuildId.spelled("abc1234") },
      {
        kind: "refused",
        why: "/opt/tend/builds/abc1234/tend-daemon is the build abc1234, compiled in: it takes no --build",
      },
    ]);
  });

  test("a run from source requires --build, and refuses a name that is not a build's", () => {
    expect([
      buildOf(SOURCE, "next-7"),
      buildOf(SOURCE, null),
      buildOf(SOURCE, "next 7"),
    ]).toEqual([
      { kind: "named", build: BuildId.spelled("next-7") },
      {
        kind: "refused",
        why: "a run from source is told its build: --build <name>",
      },
      {
        kind: "refused",
        why: "--build next 7 is not a build's name: 1 to 64 letters, digits, '.', '-', '_' or '+'",
      },
    ]);
  });

  test("--version names the compiled build alone; from source it names the build it is told, and is refused without one", () => {
    expect([
      versionOf(COMPILED, []),
      versionOf(COMPILED, ["--build", "x"]),
      versionOf(SOURCE, ["--build", "next-7"]),
      versionOf(SOURCE, []),
      versionOf(SOURCE, ["--bild", "x"]),
    ]).toEqual([
      { kind: "named", build: BuildId.spelled("abc1234") },
      {
        kind: "refused",
        why: "/opt/tend/builds/abc1234/tend-daemon is the build abc1234, compiled in: it takes no --build",
      },
      { kind: "named", build: BuildId.spelled("next-7") },
      {
        kind: "refused",
        why: "a run from source is told its build: --build <name>",
      },
      {
        kind: "refused",
        why: "--version takes nothing compiled, and --build <name> from source, not --bild x",
      },
    ]);
  });
});
