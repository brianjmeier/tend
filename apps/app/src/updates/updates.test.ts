import { describe, expect, test } from "bun:test";

import { BuildId } from "../../../../packages/protocol/src/index";

import {
  buildsShown,
  buildStandingOf,
  decodeBuilds,
  decodeUpdateSnapshot,
  keptLineOf,
  machinesRunningOf,
  progressOf,
  updateLineOf,
  updatesPortOf,
  type ShellCommands,
  type UpdateLine,
  type UpdatePress,
  type UpdateSnapshot,
} from "./updates";

const idle: UpdateSnapshot = {
  revision: 1,
  phase: "idle",
  currentVersion: "0.0.1-alpha.85",
  version: null,
  token: null,
  downloaded: null,
  total: null,
  message: null,
  notes: null,
  staged: null,
  waiting: null,
  kept: null,
  build: "",
  running: "released",
  offered: null,
  page: null,
  offers: "released",
};
const staged: UpdateSnapshot = {
  ...idle,
  phase: "staged",
  version: "0.0.1-alpha.86",
  token: "t",
  staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: false },
};

const news = (words: string, press: UpdatePress | null): UpdateLine => ({
  kind: "news",
  words,
  press,
});

describe("the update line", () => {
  test("each update state is one line of words and at most one press with a glyph", () => {
    const refresh = {
      label: "Refresh",
      icon: "retry",
      act: "install",
      token: "t",
    } as const;
    const switchNow = {
      label: "Switch now",
      icon: "play",
      act: "switchNow",
    } as const;
    const retry = { label: "Retry", icon: "retry", act: "retry" } as const;
    expect(updateLineOf(staged)).toEqual(news("alpha.86 ready", refresh));
    expect(
      updateLineOf({
        ...staged,
        staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: true },
      }),
    ).toEqual(news("alpha.86 ready, untested", refresh));
    expect(
      updateLineOf({
        ...staged,
        message: "The hosting daemon postponed the update.",
      }),
    ).toEqual(
      news("alpha.86 ready: The hosting daemon postponed the update.", refresh),
    );
    const waiting: UpdateSnapshot = {
      ...staged,
      phase: "waiting",
      waiting: { conversations: 1, remote: 0, deploy: "devbox" },
    };
    expect(updateLineOf(waiting)).toEqual(
      news(
        "alpha.86 waits: 1 Tendy at work, a build being placed on devbox",
        switchNow,
      ),
    );
    expect(
      updateLineOf({
        ...waiting,
        waiting: { conversations: 2, remote: 3, deploy: null },
      }).words,
    ).toBe(
      "alpha.86 waits: 2 Tendies at work, 3 requests from linked machines",
    );
    expect(
      updateLineOf({
        ...waiting,
        waiting: { conversations: 0, remote: 1, deploy: null },
      }).words,
    ).toBe("alpha.86 waits: 1 request from a linked machine");
    expect(updateLineOf({ ...waiting, waiting: null })).toEqual(
      news("alpha.86 waits", null),
    );
    expect(
      updateLineOf({
        ...idle,
        phase: "installing",
        version: "0.0.1-alpha.86",
        token: null,
      }),
    ).toEqual(news("Switching to alpha.86", null));
    const refused: UpdateSnapshot = {
      ...idle,
      phase: "ready",
      version: "0.0.1-alpha.86",
      token: "t",
      message:
        "Could not prepare alpha.86: The state document is from a newer build.",
    };
    expect(updateLineOf(refused)).toEqual(
      news(
        "Could not prepare alpha.86: The state document is from a newer build.",
        retry,
      ),
    );
    expect(
      updateLineOf({
        ...idle,
        phase: "failed",
        token: null,
        message:
          "Could not prepare alpha.86: The prepared download changed on disk.",
      }),
    ).toEqual(
      news(
        "Could not prepare alpha.86: The prepared download changed on disk.",
        retry,
      ),
    );
    expect(
      updateLineOf({
        ...idle,
        phase: "incomplete",
        message: "Installation may be incomplete.",
      }),
    ).toEqual(news("Installation may be incomplete.", null));
    for (const phase of ["idle", "checking", "unavailable"] as const) {
      expect(
        updateLineOf({ ...idle, phase, version: "0.0.1-alpha.86", token: "t" }),
      ).toEqual({ kind: "running", words: "alpha.85 is running" });
    }
    for (const phase of ["downloading", "staging"] as const) {
      expect(
        updateLineOf({ ...idle, phase, version: "0.0.1-alpha.86", token: "t" }),
      ).toEqual({ kind: "running", words: "alpha.85 is running" });
    }
    expect(updateLineOf({ ...idle, currentVersion: "1.2.3" })).toEqual({
      kind: "running",
      words: "1.2.3 is running",
    });
  });

  test("a fresh build names the build it kept, and none is named when none is kept", () => {
    const fresh: UpdateSnapshot = {
      ...idle,
      currentVersion: "0.0.1-alpha.86",
      kept: "0.0.1-alpha.85",
    };
    expect(keptLineOf(fresh)).toEqual(
      news("alpha.85 is kept: bun run rollback:local", null),
    );
    expect(updateLineOf(fresh)).toEqual({
      kind: "running",
      words: "alpha.86 is running",
    });
    expect(
      keptLineOf({ ...idle, currentVersion: "0.0.1-alpha.86" }),
    ).toBeNull();
  });
});

describe("the progress the settings row adds", () => {
  test("a build on its way reads as offered, downloading by megabytes, or preparing, and every other state adds nothing", () => {
    const offered: UpdateSnapshot = {
      ...idle,
      phase: "downloading",
      version: "0.0.1-alpha.86",
      token: "t",
    };
    expect(progressOf({ ...idle, phase: "checking" })).toBe(
      "Looking for a new build",
    );
    expect(progressOf(offered)).toBe("alpha.86 offered");
    expect(
      progressOf({ ...offered, downloaded: 2_202_009, total: 5_557_452 }),
    ).toBe("Downloading alpha.86: 2.1 of 5.3 MB");
    expect(progressOf({ ...offered, downloaded: 2_202_009 })).toBe(
      "Downloading alpha.86: 2.1 MB",
    );
    expect(progressOf({ ...offered, phase: "staging" })).toBe(
      "Preparing alpha.86",
    );
    for (const snapshot of [
      idle,
      staged,
      {
        ...idle,
        phase: "unavailable",
        message:
          "Move Tend to the Applications folder first, then check for updates.",
      },
    ] as const) {
      expect(progressOf(snapshot)).toBeNull();
    }
  });
});

describe("the snapshot the shell sends", () => {
  test("native update snapshots reject unknown fields and malformed progress or actionable state", () => {
    expect(decodeUpdateSnapshot(idle)).toEqual(idle);
    expect(
      decodeUpdateSnapshot({
        ...idle,
        phase: "incomplete",
        message: "Installation may be incomplete.",
      }).phase,
    ).toBe("incomplete");
    expect(
      decodeUpdateSnapshot({
        ...idle,
        phase: "staging",
        version: "2",
        token: "t",
        notes: "What changed",
      }).notes,
    ).toBe("What changed");
    const { kept: _, ...missing } = idle;
    for (const value of [
      null,
      missing,
      { ...idle, extra: true },
      { ...idle, revision: -1 },
      { ...idle, phase: "available", version: "2" },
      { ...idle, phase: "downloaded", version: "2", token: "t" },
      { ...idle, phase: "ready" },
      {
        ...idle,
        phase: "downloading",
        version: "2",
        token: "t",
        downloaded: -1,
      },
      { ...idle, downloaded: 9, total: 8 },
      { ...idle, token: "" },
      { ...idle, notes: "" },
      { ...idle, phase: "exploded" },
    ]) {
      expect(() => decodeUpdateSnapshot(value)).toThrow();
    }
  });

  test("a staged build names its build, a refused preparation says why, and a failure names no candidate", () => {
    const named = {
      ...staged,
      staged: { buildId: "0.0.1-alpha.90+cccccccccccc", untested: true },
    };
    expect(decodeUpdateSnapshot(named).staged).toEqual({
      buildId: "0.0.1-alpha.90+cccccccccccc",
      untested: true,
    });
    const refused = {
      ...idle,
      phase: "ready",
      version: "0.0.1-alpha.90",
      token: "t",
      message:
        "Could not prepare alpha.90: The state document is from a newer build.",
    };
    expect(decodeUpdateSnapshot(refused).message).toBe(refused.message);
    const discarded = {
      ...idle,
      phase: "failed",
      message:
        "Could not prepare alpha.90: The prepared download changed on disk.",
    };
    expect(decodeUpdateSnapshot(discarded)).toEqual(
      discarded as UpdateSnapshot,
    );
    const newer = {
      ...idle,
      phase: "downloading",
      version: "0.0.1-alpha.91",
      token: "u",
      downloaded: 0,
      staged: named.staged,
    };
    expect(decodeUpdateSnapshot(newer).staged?.buildId).toBe(
      "0.0.1-alpha.90+cccccccccccc",
    );
    for (const value of [
      { ...named, staged: null },
      { ...named, staged: { buildId: "", untested: false } },
      { ...named, staged: { buildId: "b", untested: "no" } },
      { ...named, staged: { buildId: "b", untested: false, path: "/x" } },
      { ...named, token: null },
      { ...refused, message: null },
      { ...discarded, message: null },
      { ...discarded, token: "t" },
    ]) {
      expect(() => decodeUpdateSnapshot(value)).toThrow();
    }
  });

  test("a hold that waits names what it waits for", () => {
    const waiting = {
      ...staged,
      phase: "waiting",
      waiting: { conversations: 1, remote: 0, deploy: "devbox" },
    };
    expect(decodeUpdateSnapshot(waiting)).toMatchObject({
      waiting: { conversations: 1, remote: 0, deploy: "devbox" },
    });
    expect(
      decodeUpdateSnapshot({
        ...waiting,
        waiting: { conversations: 0, remote: 2, deploy: null },
      }),
    ).toMatchObject({ waiting: { deploy: null } });
    expect(decodeUpdateSnapshot({ ...staged, phase: "waiting" }).phase).toBe(
      "waiting",
    );
    for (const value of [
      { ...waiting, waiting: { conversations: -1, remote: 0, deploy: null } },
      { ...waiting, waiting: { conversations: 0, remote: 0 } },
      { ...waiting, waiting: { conversations: 0, remote: 0, deploy: "" } },
      {
        ...waiting,
        waiting: { conversations: 0, remote: 0, deploy: null, why: "x" },
      },
      { ...waiting, token: null },
      { ...staged, waiting: { conversations: 0, remote: 0, deploy: null } },
    ]) {
      expect(() => decodeUpdateSnapshot(value)).toThrow();
    }
  });

  test("a fresh build names the build it kept", () => {
    expect(decodeUpdateSnapshot({ ...idle, kept: "0.0.1-alpha.85" }).kept).toBe(
      "0.0.1-alpha.85",
    );
    expect(() => decodeUpdateSnapshot({ ...idle, kept: "" })).toThrow();
  });
});

type Invoked = readonly [string, Readonly<Record<string, unknown>>];

const quiet: ShellCommands = {
  invoke: async () => idle,
  listen: async () => () => {},
};

describe("the port over the window's commands", () => {
  test("new progress survives a stale initial read and listeners are released", async () => {
    const reading = Promise.withResolvers<unknown>();
    let listener: ((value: unknown) => void) | null = null;
    let released = 0;
    const calls: Invoked[] = [];
    const port = updatesPortOf({
      ...quiet,
      invoke: (command, args) => {
        calls.push([command, args]);
        return reading.promise;
      },
      listen: async (event, callback) => {
        expect(event).toBe("tend://update-state");
        listener = callback;
        return () => {
          released++;
        };
      },
    });
    const seen: number[] = [];
    const dispose = await port.subscribe((value) => seen.push(value.revision));
    const read = port.state();
    const progress = {
      ...idle,
      revision: 4,
      phase: "downloading",
      version: "2.0.0",
      token: "t",
      downloaded: 12,
    };
    listener!(progress);
    listener!({ ...progress, revision: 3, downloaded: 2 });
    reading.resolve(idle);
    expect(await read).toEqual(progress as UpdateSnapshot);
    expect(seen).toEqual([4]);
    dispose();
    dispose();
    listener!({ ...progress, revision: 5 });
    expect(seen).toEqual([4]);
    expect(released).toBe(1);
    expect(calls).toEqual([["native_update_state", {}]]);
  });

  test("the snapshot's phases reach the port as the shell sent them: staged, waiting, installing, failed", async () => {
    let listener: ((value: unknown) => void) | null = null;
    const port = updatesPortOf({
      ...quiet,
      listen: async (_, callback) => {
        listener = callback;
        return () => {};
      },
    });
    const seen: unknown[] = [];
    await port.subscribe((value) =>
      seen.push([
        value.phase,
        value.waiting ??
          value.staged?.buildId ??
          value.message ??
          value.version,
      ]),
    );
    listener!({ ...staged, revision: 2 });
    listener!({
      ...staged,
      revision: 3,
      phase: "waiting",
      waiting: { conversations: 1, remote: 0, deploy: null },
    });
    listener!({
      ...idle,
      revision: 4,
      phase: "installing",
      version: "0.0.1-alpha.90",
    });
    listener!({
      ...idle,
      revision: 5,
      phase: "failed",
      message: "Could not prepare alpha.90: no.",
    });
    expect(seen).toEqual([
      ["staged", "0.0.1-alpha.86+cccccccccccc"],
      ["waiting", { conversations: 1, remote: 0, deploy: null }],
      ["installing", "0.0.1-alpha.90"],
      ["failed", "Could not prepare alpha.90: no."],
    ]);
  });

  test("install, switch now, retry, the build check and the restart reach the shell's own commands", async () => {
    const calls: Invoked[] = [];
    const port = updatesPortOf({
      ...quiet,
      invoke: async (command, args) => {
        calls.push([command, args]);
        return command === "native_builds"
          ? { kind: "same", build: "0.1.1+aaaaaaaaaaaa" }
          : idle;
      },
    });
    await port.prepare("offered", "download");
    await port.prepare("offered", "stage");
    await port.cancel();
    await port.install("staged-token");
    await port.switchNow();
    await port.retry();
    expect(await port.builds()).toEqual({
      kind: "same",
      build: "0.1.1+aaaaaaaaaaaa",
    });
    await port.restart();
    expect(calls).toEqual([
      ["native_update_prepare", { token: "offered", step: "download" }],
      ["native_update_prepare", { token: "offered", step: "stage" }],
      ["native_update_cancel", {}],
      ["native_update_install", { token: "staged-token" }],
      ["native_update_switch_now", {}],
      ["native_update_check", {}],
      ["native_builds", {}],
      ["native_restart", {}],
    ]);
  });
});

describe("the window's build and the daemon's", () => {
  test("the shell's answer is read exactly as written", () => {
    expect(decodeBuilds({ kind: "differ", window: "a", daemon: "b" })).toEqual({
      kind: "differ",
      window: "a",
      daemon: "b",
    });
    const behind = { kind: "behind", window: "a", data: "b" } as const;
    expect(decodeBuilds(behind)).toEqual(behind);
    expect(buildStandingOf(behind, 0)).toEqual(behind);
    expect(decodeBuilds({ kind: "unknown", why: "no answer" })).toEqual({
      kind: "unknown",
      why: "no answer",
    });
    for (const value of [
      null,
      { kind: "same" },
      { kind: "same", build: "" },
      { kind: "differ", window: "a" },
      { kind: "same", build: "a", extra: 1 },
      { kind: "other" },
    ]) {
      expect(() => decodeBuilds(value)).toThrow();
    }
  });

  test("two builds that differ are told only after the old startup grace, and the same build or an unknown one is never told", () => {
    const differ = {
      kind: "differ",
      window: "0.1.1+aaaaaaaaaaaa",
      daemon: "0.1.2+bbbbbbbbbbbb",
    } as const;
    expect(buildStandingOf(differ, 2_999)).toEqual({ kind: "settling" });
    expect(buildStandingOf(differ, 3_000)).toEqual({
      kind: "differ",
      window: differ.window,
      daemon: differ.daemon,
    });
    expect(
      buildStandingOf({ kind: "same", build: "0.1.1+aaaaaaaaaaaa" }, 60_000),
    ).toEqual({ kind: "same" });
    expect(
      buildStandingOf({ kind: "unknown", why: "no answer" }, 60_000),
    ).toEqual({ kind: "settling" });
  });

  test("the banner's words name both versions a person reads, never a build's digest, and what to do, by which one is newer, and only a window older than its daemon offers to restart onto the installed build", () => {
    expect([
      buildsShown("0.1.1+aaaaaaaaaaaa", "0.1.2+bbbbbbbbbbbb"),
      buildsShown("0.1.2+aaaaaaaaaaaa", "0.1.1+bbbbbbbbbbbb"),
      buildsShown("0.1.1+aaaaaaaaaaaa", "0.1.1+bbbbbbbbbbbb"),
      buildsShown("abc1234", "def5678-dirty"),
    ]).toEqual([
      {
        words:
          "This app runs Tend 0.1.1; the daemon it reached runs 0.1.2. Restart this app to open the build that is installed.",
        restarts: true,
      },
      {
        words:
          "This app runs Tend 0.1.2; the daemon it reached runs 0.1.1. Update Tend there, then open this app again.",
        restarts: false,
      },
      {
        words:
          "This app runs Tend 0.1.1; the daemon it reached runs 0.1.1, the same version as this app but another build. Install the same Tend build on both, then open this app again.",
        restarts: false,
      },
      {
        words:
          "This app runs Tend abc1234; the daemon it reached runs def5678-dirty. Install the same Tend build on both, then open this app again.",
        restarts: false,
      },
    ]);
  });
});

describe("which machines run the build", () => {
  test("says On every machine only when every linked machine is heard to run this machine's build, names each that runs another, and says nothing it has not heard", () => {
    const ours = BuildId.spelled("0.0.1-alpha.85+aaaaaaaaaaaa");
    const older = BuildId.spelled("0.0.1-alpha.84+bbbbbbbbbbbb");
    expect([
      machinesRunningOf(ours, []),
      machinesRunningOf(ours, [{ name: "devbox", build: ours }]),
      machinesRunningOf(ours, [
        { name: "devbox", build: older },
        { name: "studio", build: ours },
      ]),
      machinesRunningOf(ours, [{ name: "devbox", build: null }]),
      machinesRunningOf(null, [{ name: "devbox", build: ours }]),
    ]).toEqual([
      "On every machine",
      "On every machine",
      "devbox runs alpha.84",
      null,
      null,
    ]);
  });
});
