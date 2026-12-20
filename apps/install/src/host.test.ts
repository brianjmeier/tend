import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../../packages/world/src/fake";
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
