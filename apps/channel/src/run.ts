import { handedOn, type World } from "../../../packages/world/src/index";

/** The checkout and the machine a release is made on, and the tools it is made with. */

export type Pairs = readonly (readonly [string, string])[];

export type Releaser = {
  readonly repo: string;
  readonly machine: { readonly platform: string; readonly arch: string };
  readonly tools: {
    readonly tauri: string;
    readonly tar: string;
    readonly tarFlags: readonly string[];
  };
  readonly bun: string;
  readonly env: Pairs;
};

export class Refusal extends Error {}

const HANDED_ON = [
  "PATH",
  "HOME",
  "TMPDIR",
  "CARGO_HOME",
  "CARGO_BUILD_JOBS",
  "CARGO_INCREMENTAL",
  "CARGO_PROFILE_RELEASE_DEBUG",
  "RUSTUP_HOME",
  "TEND_UPDATER_PUBLIC_KEY",
  "TAURI_SIGNING_PRIVATE_KEY",
  "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
] as const;

const TAR_FLAGS: Readonly<Record<string, readonly string[]>> = {
  darwin: ["--no-mac-metadata"],
};

export const releaserOf = (
  world: Pick<World, "env">,
  asked: Pick<Releaser, "repo" | "machine" | "bun">,
): Releaser => ({
  ...asked,
  tools: {
    tauri: `${asked.repo}/node_modules/.bin/tauri`,
    tar: "/usr/bin/tar",
    tarFlags: TAR_FLAGS[asked.machine.platform] ?? [],
  },
  env: handedOn(world.env, HANDED_ON),
});
