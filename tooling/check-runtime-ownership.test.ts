import { describe, expect, test } from "bun:test";

import {
  checkErrorModel,
  checkProcessStarts,
  checkRuntimeOwnership,
  collectDaemonSources,
  standaloneRuntimes,
  type RuntimeOwnershipAllowance,
} from "./check-runtime-ownership";

const source = (path: string, text: string) => ({ path, text });
const noAllowances: RuntimeOwnershipAllowance[] = [];

describe("check-runtime-ownership", () => {
  test("refuses a daemon file outside the scope module that makes a second daemon runtime, through an aliased import too", () => {
    const fixture = source(
      "apps/daemon/src/machines/rogue.ts",
      [
        'import { createDaemonRuntime as make } from "../scope/daemon-runtime"',
        'import { createDaemonRuntime } from "./scope/daemon-runtime"',
        "export const a = make()",
        "export const b = createDaemonRuntime()",
      ].join("\n"),
    );
    expect(checkRuntimeOwnership([fixture], noAllowances)).toEqual([
      "apps/daemon/src/machines/rogue.ts:3: createDaemonRuntime makes a second daemon runtime; take a scope from the daemon runtime instead",
      "apps/daemon/src/machines/rogue.ts:4: createDaemonRuntime makes a second daemon runtime; take a scope from the daemon runtime instead",
    ]);
  });

  test("the runtime owner directory and scoped runtime use are not violations", () => {
    const owner = source(
      "apps/daemon/src/scope/own.ts",
      [
        'import { createDaemonRuntime } from "./daemon-runtime"',
        "export const runtime = createDaemonRuntime()",
      ].join("\n"),
    );
    const scoped = source(
      "apps/daemon/src/stations/fine.ts",
      [
        'import type { DaemonScope } from "../scope/daemon-runtime"',
        "export const start = (scope: DaemonScope) => scope.child(null)",
        "const local = { createDaemonRuntime: () => 1 }",
        "export const other = local.createDaemonRuntime()",
      ].join("\n"),
    );
    expect(checkRuntimeOwnership([owner, scoped], noAllowances)).toEqual([]);
  });

  test("an allowance permits exactly its patterns, must still match, and must name a checked file", () => {
    const maintenance = source(
      "apps/daemon/src/machines/maintenance.ts",
      [
        'import { createDaemonRuntime } from "../runtime/daemon-runtime"',
        "export const run = () => { const runtime = createDaemonRuntime(); return runtime }",
      ].join("\n"),
    );
    const allowance: RuntimeOwnershipAllowance = {
      file: "apps/daemon/src/machines/maintenance.ts",
      allow: ["createDaemonRuntime"],
      reason: "standalone maintenance runtime",
    };
    expect(checkRuntimeOwnership([maintenance], [allowance])).toEqual([]);

    const migrated = source(
      maintenance.path,
      'import type { DaemonScope } from "../runtime/daemon-runtime"\nexport const run = (scope: DaemonScope) => scope',
    );
    expect(checkRuntimeOwnership([migrated], [allowance])).toEqual([
      "apps/daemon/src/machines/maintenance.ts: stale allowance for createDaemonRuntime; remove it from tooling/check-runtime-ownership.ts",
    ]);

    expect(checkRuntimeOwnership([], [allowance])).toEqual([
      "apps/daemon/src/machines/maintenance.ts: allowance names a daemon source that was not checked; remove or correct it",
    ]);
  });

  test("every recorded allowance carries an inventory justification", () => {
    for (const allowance of standaloneRuntimes) {
      expect(allowance.reason.length).toBeGreaterThan(20);
      expect(allowance.allow.length).toBeGreaterThan(0);
    }
  });
});

describe("starts of programs", () => {
  const said = (path: string, line: number): string =>
    `${path}:${line}: starts a program past the world it is handed, so an agent's could run above the others; start it with world.processes`;

  test("refuses every way to start a program or make a world of one's own in the daemon, a toolkit, a role, the repositories or a program's adapter", () => {
    for (const path of [
      "apps/daemon/src/runs/rogue.ts",
      "toolkits/rogue/index.ts",
      "roles/rogue.ts",
      "packages/repo/src/rogue.ts",
      "packages/programs/src/pi/launch.ts",
    ])
      for (const line of [
        'Bun.spawn(["claude"])',
        'Bun.spawnSync(["git"])',
        "await Bun.$`git status`",
        'Bun["spawn"](["claude"])',
        'Bun?.["spawn"](["claude"])',
        "const { spawn } = Bun;",
        '} from "bun"',
        "const { $ } = await import('bun')",
        'import { spawn } from "node:child_process"',
        "import { execFile } from 'child_process'",
        'import { StdioClientTransport } from "@modelcontextprotocol/client/stdio"',
        "const world = realWorld()",
      ])
        expect(checkProcessStarts([source(path, `\n${line}`)])).toEqual([
          said(path, 2),
        ]);
  });

  test("the world a module is handed, the daemon's own beginning, the lease worker's launch, what pi runs itself and a stand-in for a program are no violations", () => {
    expect(
      checkProcessStarts([
        source(
          "toolkits/fine/index.ts",
          "await tend.world.processes.run(cmd, null)",
        ),
        source("apps/daemon/src/main.ts", "const system = realWorld()"),
        source(
          "apps/daemon/src/leasehold/worker.ts",
          "new StdioClientTransport({ command: starts! })",
        ),
        source("packages/world/src/real.ts", "Bun.spawn(at)"),
        source(
          "packages/programs/src/pi/launch.ts",
          '    `import { spawn } from "node:child_process"`,',
        ),
        source("packages/programs/src/stand-in-kit.ts", "Bun.spawn(line)"),
        source("toolkits/fine/words.ts", 'const cmd = ["bun", "test"]'),
      ]),
    ).toEqual([]);
  });
});

describe("error model rules (CS-02)", () => {
  const scoped = (body: string, path = "apps/daemon/src/sessions/site.ts") =>
    source(
      path,
      [
        'import type { DaemonScope } from "../runtime/daemon-runtime"',
        "declare const scope: DaemonScope",
        "declare const owner: { close(): Promise<void>; retire(): Promise<void>; stop(): Promise<void> }",
        "declare const report: (message: string, error: unknown) => void",
        "declare const work: () => Promise<void>",
        body,
      ].join("\n"),
    );
  const firstLine = 6;

  describe("rule A: a scope close, retire or stop is never silenced", () => {
    test("refuses a bare void drain and a no-op catch on a drain, naming the line", () => {
      const fixture = scoped(
        [
          "export const a = () => { void scope.close() }",
          "export const b = () => { void owner.retire().catch(() => undefined) }",
          "export const c = async () => { await owner.stop().catch(() => {}) }",
          "export const d = () => { void work().then(() => scope.close()).catch(() => undefined) }",
        ].join("\n"),
      );
      expect(checkErrorModel([fixture])).toEqual([
        `apps/daemon/src/sessions/site.ts:${firstLine}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 1}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 2}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 3}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
      ]);
    });

    test("a drain inside a promise combinator is judged by the combinator's chain", () => {
      const fixture = scoped(
        [
          "export const a = async () => { await Promise.all([scope.close(), owner.stop()]).catch(() => undefined) }",
          "export const b = () => { void Promise.allSettled([owner.retire()]) }",
          "export const c = () => { void Promise.all([scope.close()]).catch(error => report('close', error)) }",
          "export const d = async () => { const results = await Promise.allSettled([scope.close()]); return results }",
        ].join("\n"),
      );
      expect(checkErrorModel([fixture])).toEqual([
        `apps/daemon/src/sessions/site.ts:${firstLine}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
        `apps/daemon/src/sessions/site.ts:${firstLine}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 1}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
      ]);
    });

    test("a drain that reports, or one joined inside catch/finally under a primary error, is owned", () => {
      const fixture = scoped(
        [
          "export const a = () => { void scope.close().catch(error => report('[tend] close failed', error)) }",
          "export const b = () => { void owner.retire().then(() => undefined, error => report('retire', error)) }",
          "export const c = async () => { try { await work() } finally { await owner.close().catch(() => undefined) } }",
          "export const d = async () => { try { await work() } catch (error) { void scope.close(); throw error } }",
          "export const e = () => scope.close()",
          "export const f = async () => { await owner.stop() }",
        ].join("\n"),
      );
      expect(checkErrorModel([fixture])).toEqual([]);
    });
  });

  describe("rule B: a bare void call is owned", () => {
    test("refuses a bare void call, a no-op catch on a call, and a one-armed then", () => {
      const fixture = scoped(
        [
          "export const a = () => { void work() }",
          "export const b = () => { void work().catch(() => undefined) }",
          "export const c = () => { void work().then(() => undefined) }",
        ].join("\n"),
      );
      expect(checkErrorModel([fixture])).toEqual([
        `apps/daemon/src/sessions/site.ts:${firstLine}: a bare void call has no owner for its rejection (rule B); report it or hand it to a scope`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 1}: a bare void call has no owner for its rejection (rule B); report it or hand it to a scope`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 2}: a bare void call has no owner for its rejection (rule B); report it or hand it to a scope`,
      ]);
    });

    test("pre-observed deferreds, existence probes and reported calls are owned by shape", () => {
      const fixture = scoped(
        [
          'import { lstat } from "node:fs/promises"',
          "const settled = Promise.withResolvers<void>()",
          "void settled.promise.catch(() => undefined)",
          "const running = work()",
          "void running.catch(() => {})",
          "void lstat('/tmp/x').catch(() => undefined)",
          "void work().catch(error => report('work', error))",
          "void work().then(() => undefined, error => report('work', error))",
          "void 0",
        ].join("\n"),
      );
      expect(checkErrorModel([fixture])).toEqual([]);
    });
  });

  test("the runtime owner directory is outside the rules", () => {
    const fixture = source(
      "apps/daemon/src/scope/own.ts",
      [
        "declare const work: () => Promise<void>",
        "export const b = () => { void work() }",
      ].join("\n"),
    );
    expect(checkErrorModel([fixture])).toEqual([]);
  });

  describe("rule D: bootstrap installs both process handlers", () => {
    const bootstrap = (body: string) => source("apps/daemon/src/main.ts", body);
    test("refuses a bootstrap missing either handler", () => {
      expect(
        checkErrorModel([bootstrap('process.once("SIGTERM", () => {})')]),
      ).toEqual([
        'apps/daemon/src/main.ts: bootstrap does not install a process.on("unhandledRejection") handler (rule D); a lost rejection must log and exit through the memoized shutdown',
        'apps/daemon/src/main.ts: bootstrap does not install a process.on("uncaughtException") handler (rule D); a lost rejection must log and exit through the memoized shutdown',
      ]);
      expect(
        checkErrorModel([
          bootstrap('process.on("unhandledRejection", () => {})'),
        ]),
      ).toEqual([
        'apps/daemon/src/main.ts: bootstrap does not install a process.on("uncaughtException") handler (rule D); a lost rejection must log and exit through the memoized shutdown',
      ]);
    });
    test("accepts both handlers, through on or once", () => {
      expect(
        checkErrorModel([
          bootstrap(
            [
              "const fatal = (error: unknown) => { console.error(error) }",
              'process.on("unhandledRejection", fatal)',
              'process.once("uncaughtException", fatal)',
            ].join("\n"),
          ),
        ]),
      ).toEqual([]);
    });
    const lifecycle = (body: string) =>
      source("apps/daemon/src/daemon-sidecar-lifecycle.ts", body);
    const installer = [
      'export const installFatalHandlers = (options: { readonly process: Pick<NodeJS.Process, "on"> }) => {',
      '  options.process.on("uncaughtException", (error: unknown) => { console.error(error) })',
      '  options.process.on("unhandledRejection", (reason: unknown) => { console.error(reason) })',
      "}",
    ];
    test("follows one call that hands process to an imported installer", () => {
      const entry = bootstrap(
        [
          'import { installFatalHandlers } from "./daemon-sidecar-lifecycle"',
          "const fatal = installFatalHandlers({ process, exit: (code: number) => process.exit(code) })",
        ].join("\n"),
      );
      expect(checkErrorModel([entry, lifecycle(installer.join("\n"))])).toEqual(
        [],
      );
    });
    test("refuses a delegate that installs only one handler, or is never handed process", () => {
      const entry = bootstrap(
        [
          'import { installFatalHandlers } from "./daemon-sidecar-lifecycle"',
          "installFatalHandlers({ process })",
        ].join("\n"),
      );
      expect(
        checkErrorModel([
          entry,
          lifecycle([installer[0], installer[1], installer[3]].join("\n")),
        ]),
      ).toEqual([
        'apps/daemon/src/main.ts: bootstrap does not install a process.on("unhandledRejection") handler (rule D); a lost rejection must log and exit through the memoized shutdown',
      ]);
      const detached = bootstrap(
        [
          'import { installFatalHandlers } from "./daemon-sidecar-lifecycle"',
          "installFatalHandlers({ exit: (code: number) => process.exit(code) })",
        ].join("\n"),
      );
      expect(
        checkErrorModel([detached, lifecycle(installer.join("\n"))]),
      ).toEqual([
        'apps/daemon/src/main.ts: bootstrap does not install a process.on("unhandledRejection") handler (rule D); a lost rejection must log and exit through the memoized shutdown',
        'apps/daemon/src/main.ts: bootstrap does not install a process.on("uncaughtException") handler (rule D); a lost rejection must log and exit through the memoized shutdown',
      ]);
    });
  });

  describe("the daemon", () => {
    test("is checked from its first file: its sources are collected and pass both gates", async () => {
      const sources = await collectDaemonSources();
      expect(sources.map((one) => one.path)).toContain(
        "apps/daemon/src/compose.ts",
      );
      expect(sources.some((entry) => entry.path.includes(".test."))).toBe(
        false,
      );
      expect([
        checkRuntimeOwnership(sources),
        checkErrorModel(sources),
      ]).toEqual([[], []]);
    });
  });
});
