import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../../packages/world/src/fake";
import type { Output } from "../../../packages/world/src/index";
import { needsOf, needsWords, type NeedsAsked } from "./needs";

const REPO = "/checkout";

const said = (text: string, code: number): Output => ({
  exit: { kind: "code", code },
  stdout: new TextEncoder().encode(code === 0 ? text : ""),
  stderr: new TextEncoder().encode(code === 0 ? "" : text),
});

type Computer = {
  readonly platform: NeedsAsked["platform"];
  readonly has: readonly string[];
  readonly rustc: Output;
  readonly libraries: boolean;
  readonly bunVersion: string;
};

const BUILDS_ON_LINUX: Computer = {
  platform: "linux",
  has: ["cargo", "rustc", "cc", "pkg-config", "ssh", "apt-get"],
  rustc: said("rustc 1.99.1 (abc 2026-10-01)\n", 0),
  libraries: true,
  bunVersion: "1.5.0",
};

const needsOn = async (computer: Computer) => {
  const { world, files, processes } = fakeWorld(FAKE_START);
  await files.writeAtomic(
    `${REPO}/native/shell/Cargo.toml`,
    new TextEncoder().encode('[package]\nrust-version = "1.85"\n'),
  );
  const ends = (output: Output) => ({ kind: "ends", output }) as const;
  processes.script("/bin/rustc", ends(computer.rustc));
  processes.script(
    "/bin/pkg-config",
    ends(said("", computer.libraries ? 0 : 1)),
  );
  processes.script(
    "/usr/bin/xcode-select",
    ends(said("no developer tools", computer.libraries ? 0 : 2)),
  );
  return needsOf(world, {
    repo: REPO,
    platform: computer.platform,
    bunVersion: computer.bunVersion,
    which: (name) => (computer.has.includes(name) ? `/bin/${name}` : null),
    env: [],
  });
};

describe("what a computer is missing to build Tend", () => {
  test("is nothing when it has it all", async () => {
    expect(await needsOn(BUILDS_ON_LINUX)).toEqual([]);
    expect(
      await needsOn({
        ...BUILDS_ON_LINUX,
        platform: "darwin",
        has: ["cargo", "rustc"],
      }),
    ).toEqual([]);
  });

  test("is said all at once on a bare Linux, each with the command that fixes it", async () => {
    const words = needsWords(
      await needsOn({
        ...BUILDS_ON_LINUX,
        has: ["apt-get"],
        bunVersion: "1.4.5",
      }),
    );
    expect(words).toStartWith("Nothing was built or installed.");
    for (const part of [
      "Bun 1.5.0 or newer (this is 1.4.5)",
      "bun upgrade",
      "Rust 1.85 or newer",
      "https://sh.rustup.rs",
      "a C compiler, pkg-config, the WebKitGTK 4.1 development files, ssh",
      "sudo apt-get install -y build-essential pkg-config libwebkit2gtk-4.1-dev openssh-client",
    ])
      expect(words).toContain(part);
    expect(words).toEndWith("Then run bun run install:local again.");
  });

  test("uses the package manager that is there, and says so plainly when it knows none", async () => {
    const bare = async (manager: string) =>
      needsWords(
        await needsOn({
          ...BUILDS_ON_LINUX,
          has: ["cargo", "rustc", manager],
        }),
      );
    expect(await bare("dnf")).toContain("sudo dnf install");
    expect(await bare("pacman")).toContain("sudo pacman -S");
    expect(await bare("other")).toContain(
      "Install it with your system's package manager.",
    );
  });

  test("names only the libraries when the tools are there and they are not", async () => {
    const needs = await needsOn({ ...BUILDS_ON_LINUX, libraries: false });
    expect(needs.map((need) => need.name)).toEqual([
      "the WebKitGTK 4.1 development files",
    ]);
  });

  test("names a Rust that is too old, or that does not run, with what it said", async () => {
    const old = await needsOn({
      ...BUILDS_ON_LINUX,
      rustc: said("rustc 1.75.0 (82e1608df 2023-12-21)\n", 0),
    });
    expect(old.map((need) => need.name)).toEqual([
      "Rust 1.85 or newer (this is 1.75.0)",
    ]);
    const broken = await needsOn({
      ...BUILDS_ON_LINUX,
      rustc: said("could not download the toolchain", 1),
    });
    expect(broken[0]!.name).toContain("could not download the toolchain");
  });

  test("on a Mac without the command line tools is xcode-select --install", async () => {
    expect(
      await needsOn({
        ...BUILDS_ON_LINUX,
        platform: "darwin",
        libraries: false,
      }),
    ).toEqual([
      {
        name: "the Xcode command line tools",
        fix: "xcode-select --install",
      },
    ]);
  });
});
