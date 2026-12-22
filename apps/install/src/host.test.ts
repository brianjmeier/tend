import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../../packages/world/src/fake";
import type { Output } from "../../../packages/world/src/index";
import {
  installerFor,
  runInstallCli,
  type HostContext,
  type LocalInstaller,
} from "./host";

const contextFor = (platform: string, arch: string): HostContext => {
  const bench = fakeWorld(FAKE_START);
  return {
    world: bench.world,
    repo: "/repo",
    platform,
    arch,
    uid: 1000,
    bun: "/bin/bun",
    bunVersion: "1.5.0",
    which: () => null,
    out: () => {},
    err: () => {},
  };
};

describe("host installer dispatch", () => {
  test("selects an installer for darwin and linux and refuses unsupported platforms in words", () => {
    expect(typeof installerFor(contextFor("darwin", "arm64"))).toBe("object");
    expect(typeof installerFor(contextFor("linux", "x64"))).toBe("object");
    expect(installerFor(contextFor("win32", "x64"))).toBe(
      "Tend installs on macOS and Linux, and this machine is win32 on x64.",
    );
  });

  test("routes remove and install arguments to the injected installer", async () => {
    const calls: string[] = [];
    const installer: LocalInstaller = {
      install: async (args) => {
        calls.push(`install:${args.join(",")}`);
        return 0;
      },
      remove: async () => {
        calls.push("remove");
        return 0;
      },
    };
    expect(await runInstallCli(installer, ["remove"])).toBe(0);
    expect(await runInstallCli(installer, ["--dirty"])).toBe(0);
    expect(calls).toEqual(["remove", "install:--dirty"]);
  });
});

const said = (text: string, code: number): Output => ({
  exit: { kind: "code", code },
  stdout: new TextEncoder().encode(text),
  stderr: new TextEncoder().encode(code === 0 ? "" : text),
});

type Computer = {
  readonly platform: "darwin" | "linux";
  readonly arch: string;
  readonly missing: readonly string[];
  readonly open: boolean;
  readonly signingKey: boolean;
};

const installedOn = async (computer: Computer, args: readonly string[]) => {
  const bench = fakeWorld(FAKE_START);
  const write = (path: string, text: string) =>
    bench.files.writeAtomic(path, new TextEncoder().encode(text));
  bench.env.set("HOME", "/home/someone");
  await write("/repo/native/shell/Cargo.toml", 'rust-version = "1.85"\n');
  await write(
    "/repo/native/shell/tauri.conf.json",
    JSON.stringify({ productName: "Tend", identifier: "dev.tend.window" }),
  );
  if (computer.signingKey)
    await write("/home/someone/.tauri/tend.key", "a key");
  const answers = (program: string, output: Output) =>
    bench.processes.script(program, { kind: "ends", output });
  answers("/bin/rustc", said("rustc 1.99.1 (abc 2026-10-01)\n", 0));
  answers("/bin/pkg-config", said("", 0));
  answers("/usr/bin/xcode-select", said("", 0));
  for (const pgrep of ["/bin/pgrep", "/usr/bin/pgrep"])
    answers(pgrep, said("", computer.open ? 0 : 1));
  answers("/bin/bun", said("vite: boom", 1));
  answers("git", said(" M apps/x.ts\n", 0));
  const errors: string[] = [];
  const installer = installerFor({
    world: bench.world,
    repo: "/repo",
    platform: computer.platform,
    arch: computer.arch,
    uid: 501,
    bun: "/bin/bun",
    bunVersion: "1.5.0",
    which: (name) => (computer.missing.includes(name) ? null : `/bin/${name}`),
    out: () => {},
    err: (line) => errors.push(line),
  });
  if (typeof installer === "string") throw new Error(installer);
  const code = await runInstallCli(installer, args);
  return {
    code,
    errors,
    ran: bench.processes
      .ran()
      .map((cmd) => [cmd.program.split("/").at(-1), ...cmd.args].join(" ")),
  };
};

const READY: Computer = {
  platform: "linux",
  arch: "arm64",
  missing: [],
  open: false,
  signingKey: false,
};

describe("bun run install:local before it builds", () => {
  test("names everything missing in one answer, and builds nothing", async () => {
    const { code, errors, ran } = await installedOn(
      { ...READY, missing: ["cargo", "cc", "ssh"] },
      [],
    );
    expect(code).toBe(1);
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain("Rust 1.85 or newer");
    expect(errors[0]).toContain("a C compiler, ssh");
    expect(ran).not.toContain("bun run build:page");
  });

  test("says a machine it cannot build for is that, and asks it for nothing", async () => {
    for (const platform of ["darwin", "linux"] as const) {
      const { errors, ran } = await installedOn(
        { ...READY, platform, arch: "riscv64", missing: ["cargo"] },
        [],
      );
      expect(errors.length).toBe(1);
      expect(errors[0]).toContain(`${platform} on riscv64`);
      expect(ran).toEqual([]);
    }
  });

  test("asks for an open Tend to be quit, not after minutes of building", async () => {
    for (const platform of ["darwin", "linux"] as const) {
      const { errors, ran } = await installedOn(
        { ...READY, platform, open: true },
        [],
      );
      expect(errors).toEqual(["Quit Tend first."]);
      expect(ran).not.toContain("bun run build:page");
    }
  });
});

describe("bun run install:local on a Mac", () => {
  test("without the update signing key, builds this checkout and leaves its commits, tags and remote alone", async () => {
    const { errors, ran } = await installedOn(
      { ...READY, platform: "darwin" },
      [],
    );
    expect(errors).toEqual(["The page did not build: vite: boom"]);
    expect(ran.filter((one) => one.startsWith("git"))).toEqual([]);
  });

  test("with the key, or asked for a publish's tests, publishes to the local update channel as before", async () => {
    for (const [signingKey, args] of [
      [true, []],
      [false, ["--untested"]],
    ] as const) {
      const { errors, ran } = await installedOn(
        { ...READY, platform: "darwin", signingKey },
        args,
      );
      expect(errors).toEqual([
        "/repo has uncommitted changes to tracked files; commit or stash them first",
      ]);
      expect(ran).not.toContain("bun run build:page");
    }
  });
});
