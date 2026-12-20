import { handedOn, type World } from "../../../packages/world/src/index";
import type { Channel } from "./index";

export type ChannelAsked = {
  readonly repo: string;
  readonly platform: string;
  readonly arch: string;
  readonly uid: number;
  readonly bun: string;
  readonly bunVersion: string;
};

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

export const channelOf = (
  world: Pick<World, "env">,
  asked: ChannelAsked,
): Channel | string => {
  const home = world.env.var("HOME");
  if (home === null || !home.startsWith("/"))
    return "HOME is not an absolute path, so there is no home folder to install Tend for.";
  const env = handedOn(world.env, HANDED_ON);
  return {
    repo: asked.repo,
    applications: "/Applications",
    machine: {
      platform: asked.platform,
      arch: asked.arch,
      uid: asked.uid,
      home,
    },
    tools: {
      launchctl: "/bin/launchctl",
      pgrep: "/usr/bin/pgrep",
      ditto: "/usr/bin/ditto",
      osascript: "/usr/bin/osascript",
      tauri: `${asked.repo}/node_modules/.bin/tauri`,
      tar: "/usr/bin/tar",
      tarFlags: TAR_FLAGS[asked.platform] ?? [],
    },
    bun: asked.bun,
    bunVersion: asked.bunVersion,
    env,
  };
};
