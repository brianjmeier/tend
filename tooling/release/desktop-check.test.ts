import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { movedSource } from "../../apps/daemon/src/porting/sdk-moves";
import { FAKE_START, fakeWorld } from "../../packages/world/src/fake";
import {
  asking,
  askedOf,
  broughtTo,
  toolkitFor,
  userService,
} from "./desktop-upgrade";
import { editPersonal, unchangedPersonal } from "./linked-upgrade";

const ROOT = "/tmp/tend-upgrade-abcdefgh";
const BINARY = `${ROOT}/Tend/bin/tend-daemon`;
const UNIT = "tend-upgrade-abcdefgh.service";
const PROFILE = { HOME: ROOT, XDG_DATA_HOME: `${ROOT}/share` };

type Fault =
  | "none"
  | "collision"
  | "foreign"
  | "aborted"
  | "crash"
  | "repeated"
  | "same pid"
  | "wrong binary"
  | "missed exit"
  | "no restart";

/** A systemd that runs the unit, sees it exit, and restarts it, with one thing wrong. */
const rehearsed = async (fault: Fault, root = ROOT) => {
  let phase: "before" | "exited" | "after" = "before";
  const calls: (readonly string[])[] = [];
  const shown = (): Record<string, string | number> => ({
    MainPID: 123,
    Restart: fault === "no restart" ? "no" : "always",
    NRestarts: 0,
    SubState: "running",
    Transient: "yes",
    WorkingDirectory: root,
    ...(phase === "exited"
      ? {
          MainPID: 0,
          SubState: "auto-restart",
          ExecMainCode: 1,
          ExecMainStatus: fault === "crash" ? 1 : 0,
        }
      : {}),
    ...(phase === "after"
      ? {
          MainPID: fault === "same pid" ? 123 : 456,
          NRestarts: fault === "repeated" ? 2 : 1,
          ...(fault === "foreign"
            ? { WorkingDirectory: "/tmp/someone-else" }
            : {}),
        }
      : {}),
  });
  const io = {
    execute: async (command: readonly string[]) => {
      calls.push(command);
      if (command[0] === "systemd-run") {
        if (fault === "collision") throw new Error("unit already exists");
        return "";
      }
      return command[2] === "show"
        ? Object.entries(shown())
            .map(([key, value]) => `${key}=${value}\n`)
            .join("")
        : "";
    },
    readlink: () =>
      phase === "after" && fault === "wrong binary" ? "/tmp/different" : BINARY,
    wait: async (check: () => Promise<boolean>) => {
      if (fault !== "missed exit") {
        phase = "exited";
        expect(await check()).toBe(false);
      }
      phase = "after";
      expect(await check()).toBe(true);
    },
  };
  let why: string | null = null;
  let pids: readonly number[] = [];
  const closers: (() => unknown)[] = [];
  try {
    const service = await userService(root, [BINARY], PROFILE, io, closers);
    try {
      expect(await service.first.ended()).toBeNull();
      if (fault === "aborted") throw new Error("update aborted");
      const second = await service.restarted(service.first);
      expect(await second.ended()).toBeNull();
      pids = [service.first.pid, second.pid];
    } finally {
      await service.stop();
    }
  } catch (error) {
    why = (error as Error).message;
  }
  // As a check does, which only says what could not be undone.
  for (const close of closers)
    try {
      await close();
    } catch {}
  return {
    why,
    pids,
    calls,
    stops: calls.filter((command) => command[2] === "stop"),
  };
};

test("the remote Linux rehearsal follows exactly one clean automatic restart in its own transient user unit", async () => {
  const { why, pids, calls, stops } = await rehearsed("none");
  expect([why, pids]).toEqual([null, [123, 456]]);
  expect(stops).toEqual([["systemctl", "--user", "stop", UNIT]]);
  const started = calls[0]!;
  for (const word of [
    "--user",
    "--collect",
    `--unit=${UNIT}`,
    "--property=Restart=always",
    "--property=RestartSec=2",
    `--working-directory=${ROOT}`,
    `--setenv=HOME=${ROOT}`,
    `--setenv=XDG_DATA_HOME=${ROOT}/share`,
  ])
    expect(started).toContain(word);
  expect(started.at(-1)).toBe(BINARY);
  expect(calls.flat()).not.toContain("dev.tend.daemon.service");
});

test("each fault is refused in words, and only a unit that is its own is stopped", async () => {
  for (const [fault, reason, stopped] of [
    ["collision", "unit already exists", 0],
    ["foreign", "unrelated", 0],
    ["aborted", "update aborted", 1],
    ["crash", "cleanly", 1],
    ["repeated", "restart", 1],
    ["same pid", "restart", 1],
    ["wrong binary", "executable", 1],
    ["missed exit", "restart", 1],
    ["no restart", "restart", 1],
  ] as const) {
    const { why, stops } = await rehearsed(fault);
    expect([fault, why]).toEqual([fault, expect.stringContaining(reason)]);
    expect([fault, stops.length]).toEqual([fault, stopped]);
  }
});

test("a folder that is not a disposable fixture is refused before systemd is asked anything", async () => {
  const { why, calls } = await rehearsed("none", "/tmp/dev.tend.daemon");
  expect([why, calls]).toEqual(["Expected a disposable Linux fixture", []]);
});

test("a rehearsal is refused before anything starts when it could not be one", () => {
  const words = (from: string, to: string, ...more: readonly string[]) => [
    "/absent/old",
    "/absent/next",
    from,
    to,
    "/absent/driver",
    ...more,
  ];
  for (const [asked, why] of [
    [words("0.2.0", "0.2.0"), "must advance"],
    [words("0.2.1", "0.2.0"), "must advance"],
    [words("0.2.9", "0.2.10"), "missing fixture"],
    [words("0.2", "0.3.0"), "invalid release version"],
    [words("0.2.0", "0.2.1", "--other"), "Unexpected"],
  ] as const)
    expect(() => askedOf(asked)).toThrow(why);
});

test("the toolkit expected back from 0.0.20 is exactly what the new build adds to the one written for it", () => {
  const moved = movedSource(toolkitFor("0.0.20"));
  expect(moved.text).toBe(toolkitFor("0.0.21"));
  expect(moved.moves.map((move) => move.about)).toEqual(["jobs", "runs"]);
  expect(movedSource(toolkitFor("0.0.21")).moves).toEqual([]);
});

test("a personal toolkit must come back brought up to the new build, with nothing else changed", async () => {
  const updated = async (
    from: string,
    update: (toolkit: string) => string,
    label?: string,
  ) => {
    const { files } = fakeWorld(FAKE_START);
    const edited = await editPersonal(files, "/own", "edit", toolkitFor(from));
    const toolkit = "/own/toolkits/lantern.ts";
    const before = new TextDecoder().decode(await files.read(toolkit));
    await files.writeAtomic(toolkit, Buffer.from(update(before)));
    if (label !== undefined)
      await files.writeAtomic("/own/label.ts", Buffer.from(label));
    return unchangedPersonal(files, broughtTo("0.0.21", edited), "/own").then(
      () => "kept",
      (error: Error) => error.message,
    );
  };
  const brought = (toolkit: string) => movedSource(toolkit).text;
  const left = (toolkit: string) => toolkit;
  expect(await updated("0.0.20", brought)).toBe("kept");
  expect(await updated("0.0.21", left)).toBe("kept");
  const changed = "changed personal toolkit source: /own/";
  expect(await updated("0.0.20", left)).toBe(changed + "toolkits/lantern.ts");
  expect(await updated("0.0.21", () => "replaced")).toBe(
    changed + "toolkits/lantern.ts",
  );
  expect(await updated("0.0.20", brought, "replaced")).toBe(
    changed + "label.ts",
  );
});

test("a unit that was still starting when the check was interrupted is stopped, and its folder goes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tend-unit-"));
  const notes = join(dir, "notes");
  try {
    writeFileSync(
      join(dir, "check.ts"),
      `import { appendFileSync } from "node:fs";
import { runCheck, start } from ${JSON.stringify(join(import.meta.dir, "gate.ts"))};
import { userService } from ${JSON.stringify(join(import.meta.dir, "desktop-upgrade.ts"))};
const note = (words: string) => appendFileSync(${JSON.stringify(notes)}, words + "\\n");
await runCheck("unit", async (closers) => {
  closers.push(() => note("folder removed"));
  await userService(${JSON.stringify(ROOT)}, [${JSON.stringify(BINARY)}], ${JSON.stringify(PROFILE)}, {
    execute: async (command) => {
      const starts = command[0] === "systemd-run";
      note(starts ? "starting" : command[2]!);
      const code = await start(() => Bun.spawn(starts ? ["sleep", "30"] : ["true"])).exited;
      if (code !== 0) throw new Error("ended with " + code);
      return "Transient=yes\\nWorkingDirectory=${ROOT}\\n";
    },
    readlink: () => ${JSON.stringify(BINARY)},
    wait: async () => {},
  }, closers);
});`,
    );
    const child = Bun.spawn([process.execPath, join(dir, "check.ts")], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    const said = () =>
      existsSync(notes) ? readFileSync(notes, "utf8").trim().split("\n") : [];
    while (!said().includes("starting")) await Bun.sleep(10);
    child.kill("SIGTERM");
    expect(await child.exited).toBe(1);
    expect(await new Response(child.stderr).text()).toBe(
      "unit failed: stopped by SIGTERM\n",
    );
    expect(said()).toEqual(["starting", "show", "stop", "folder removed"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a daemon that takes a request and never answers is given up on", async () => {
  const data = mkdtempSync("/tmp/tend-silent-");
  mkdirSync(join(data, "credentials"));
  writeFileSync(join(data, "credentials/app"), "app");
  const silent = createServer(() => {});
  await new Promise<void>((ready) =>
    silent.listen(join(data, "daemon.sock"), ready),
  );
  try {
    const why = await asking(data, "GET", "/v1/health", null, 200).then(
      () => "answered",
      (error: Error) => error.message,
    );
    expect(why).toBe("/v1/health had no answer within 0.2s");
  } finally {
    silent.close();
    rmSync(data, { recursive: true, force: true });
  }
});
