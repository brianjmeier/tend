import {
  outputWords,
  succeeded,
  type Files,
  type Output,
  type Processes,
} from "../../../packages/world/src/index";
import { MINIMUM_BUN_VERSION } from "../../channel/src/index";
import { SHELL } from "../../pack/src/app";

export type Need = { readonly name: string; readonly fix: string | null };

export type NeedsAsked = {
  readonly repo: string;
  readonly platform: "darwin" | "linux";
  readonly bunVersion: string;
  readonly which: (name: string) => string | null;
  readonly env: readonly (readonly [string, string])[];
};

type NeedsWorld = { readonly files: Files; readonly processes: Processes };

const RUSTUP = `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain none && . "$HOME/.cargo/env"`;

const PACKAGES = [
  {
    manager: "apt-get",
    install:
      "sudo apt-get update && sudo apt-get install -y build-essential pkg-config libwebkit2gtk-4.1-dev openssh-client",
  },
  {
    manager: "dnf",
    install:
      "sudo dnf install -y gcc pkgconf-pkg-config webkit2gtk4.1-devel openssh-clients",
  },
  {
    manager: "pacman",
    install: "sudo pacman -S --needed base-devel webkit2gtk-4.1 openssh",
  },
] as const;

const ran = (
  world: NeedsWorld,
  asked: NeedsAsked,
  program: string,
  args: readonly string[],
): Promise<Output> =>
  world.processes.run(
    {
      program,
      args,
      cwd: asked.repo,
      env: asked.env,
      stdin: new Uint8Array(),
    },
    null,
  );

const bunNeed = (asked: NeedsAsked): readonly Need[] =>
  Bun.semver.order(asked.bunVersion.split(/[-+]/)[0]!, MINIMUM_BUN_VERSION) >= 0
    ? []
    : [
        {
          name: `Bun ${MINIMUM_BUN_VERSION} or newer (this is ${asked.bunVersion})`,
          fix: "bun upgrade",
        },
      ];

const oldestRust = async (files: Files, repo: string): Promise<string> => {
  const manifest = new TextDecoder().decode(
    await files.read(`${repo}/${SHELL}/Cargo.toml`),
  );
  return /^rust-version = "([^"]+)"/m.exec(manifest)?.[1] ?? "0";
};

const rustNeed = async (
  world: NeedsWorld,
  asked: NeedsAsked,
): Promise<readonly Need[]> => {
  const oldest = await oldestRust(world.files, asked.repo);
  const name = `Rust ${oldest} or newer`;
  const rustc = asked.which("rustc");
  if (asked.which("cargo") === null || rustc === null)
    return [{ name, fix: RUSTUP }];
  const said = await ran(world, asked, rustc, ["--version"]);
  const version = /^rustc (\d+\.\d+\.\d+)/.exec(
    new TextDecoder().decode(said.stdout),
  )?.[1];
  if (
    succeeded(said) &&
    version !== undefined &&
    Bun.semver.order(version, `${oldest}.0`) >= 0
  )
    return [];
  return [
    { name: `${name} (this is ${version ?? outputWords(said)})`, fix: RUSTUP },
  ];
};

const macNeed = async (
  world: NeedsWorld,
  asked: NeedsAsked,
): Promise<readonly Need[]> =>
  succeeded(await ran(world, asked, "/usr/bin/xcode-select", ["-p"]))
    ? []
    : [
        {
          name: "the Xcode command line tools",
          fix: "xcode-select --install",
        },
      ];

const linuxNeed = async (
  world: NeedsWorld,
  asked: NeedsAsked,
): Promise<readonly Need[]> => {
  const pkgConfig = asked.which("pkg-config");
  const webkit =
    pkgConfig !== null &&
    succeeded(
      await ran(world, asked, pkgConfig, ["--exists", "webkit2gtk-4.1"]),
    );
  const missing = [
    asked.which("cc") === null ? "a C compiler" : null,
    pkgConfig === null ? "pkg-config" : null,
    webkit ? null : "the WebKitGTK 4.1 development files",
    asked.which("ssh") === null ? "ssh" : null,
  ].filter((name) => name !== null);
  if (missing.length === 0) return [];
  const packages = PACKAGES.find(({ manager }) => asked.which(manager));
  return [{ name: missing.join(", "), fix: packages?.install ?? null }];
};

export const needsOf = async (
  world: NeedsWorld,
  asked: NeedsAsked,
): Promise<readonly Need[]> => [
  ...bunNeed(asked),
  ...(await rustNeed(world, asked)),
  ...(await (asked.platform === "darwin" ? macNeed : linuxNeed)(world, asked)),
];

export const needsWords = (needs: readonly Need[]): string =>
  [
    "Nothing was built or installed. This computer is missing:",
    ...needs.map(
      ({ name, fix }) =>
        `\n  ${name}\n    ${fix ?? "Install it with your system's package manager."}`,
    ),
    "\nThen run bun run install:local again.",
  ].join("\n");
