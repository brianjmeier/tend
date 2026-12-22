import {
  handedOn,
  outputWords,
  succeeded,
  type World,
} from "../../../packages/world/src/index";
import {
  holdsSigningKey,
  startInstall,
  testMode,
  uninstallServer,
} from "../../channel/src/index";
import { channelOf } from "../../channel/src/run";
import { packApp } from "../../pack/src/app";
import { hostTarget, pack } from "../../pack/src/index";
import {
  notOpen as macNotOpen,
  place,
  ready,
  remove,
  type Done,
  type Packed,
  type Say,
} from "./index";
import {
  notOpen as linuxNotOpen,
  placeLinux,
  removeLinux,
  type LinuxAsked,
} from "./linux";
import { needsOf, needsWords } from "./needs";

export type HostContext = {
  readonly world: World;
  readonly repo: string;
  readonly platform: string;
  readonly arch: string;
  readonly uid: number;
  readonly bun: string;
  readonly bunVersion: string;
  readonly which: (name: string) => string | null;
  readonly out: Say;
  readonly err: Say;
};

export type LocalInstaller = {
  readonly install: (args: readonly string[]) => Promise<number>;
  readonly remove: () => Promise<number>;
};

const LINUX_ENV = [
  "PATH",
  "HOME",
  "TMPDIR",
  "XDG_RUNTIME_DIR",
  "DBUS_SESSION_BUS_ADDRESS",
  "CARGO_HOME",
  "CARGO_BUILD_JOBS",
  "RUSTUP_HOME",
  "PKG_CONFIG_PATH",
  "LD_LIBRARY_PATH",
  "CC",
  "CXX",
  "AR",
  "NIX_CFLAGS_COMPILE",
  "NIX_LDFLAGS",
  "NIX_CC",
  "NIX_SSL_CERT_FILE",
  "SSL_CERT_FILE",
  "OPENSSL_DIR",
  "OPENSSL_LIB_DIR",
  "OPENSSL_INCLUDE_DIR",
] as const;

const linuxAskedOf = (ctx: HostContext): LinuxAsked | string => {
  const home = ctx.world.env.var("HOME");
  if (home === null || !home.startsWith("/"))
    return "HOME is not an absolute path, so there is no home folder to install Tend for.";
  const cp = ctx.which("cp");
  if (cp === null) return "cp is not on PATH, so Tend cannot be installed.";
  return {
    repo: ctx.repo,
    machine: { platform: ctx.platform, arch: ctx.arch, uid: ctx.uid, home },
    tools: { systemctl: ctx.which("systemctl"), pgrep: ctx.which("pgrep"), cp },
    env: handedOn(ctx.world.env, LINUX_ENV),
  };
};

type Pairs = readonly (readonly [string, string])[];

type Here = {
  readonly platform: SupportedPlatform;
  readonly env: Pairs;
  readonly codesign: string;
  readonly notOpen: () => Promise<string | null>;
  readonly place: (packed: Packed) => Promise<Done>;
};

const refusedWith = (ctx: HostContext, why: string): number => {
  ctx.err(why);
  return 1;
};

const installHere = async (ctx: HostContext, here: Here): Promise<number> => {
  const target = hostTarget(ctx.platform, ctx.arch);
  if (target === null)
    return refusedWith(
      ctx,
      `Tend installs on Apple silicon Macs and on Linux x64 or arm64, and this machine is ${ctx.platform} on ${ctx.arch}.`,
    );
  ctx.out(
    "Checking what the build needs. The first time, this can download Rust.",
  );
  const needs = await needsOf(ctx.world, {
    repo: ctx.repo,
    platform: here.platform,
    bunVersion: ctx.bunVersion,
    which: ctx.which,
    env: here.env,
  });
  if (needs.length > 0) return refusedWith(ctx, needsWords(needs));
  const open = await here.notOpen();
  if (open !== null) return refusedWith(ctx, open);
  ctx.out("Building the page.");
  const page = await ctx.world.processes.run(
    {
      program: ctx.bun,
      args: ["run", "build:page"],
      cwd: ctx.repo,
      env: here.env,
      stdin: new Uint8Array(),
    },
    null,
  );
  if (!succeeded(page))
    return refusedWith(ctx, `The page did not build: ${outputWords(page)}`);
  ctx.out("Building the daemon.");
  const packed = await pack(ctx.world, {
    repo: ctx.repo,
    out: `${ctx.repo}/.cache/tend/build`,
    bun: ctx.bun,
  });
  if (packed.kind === "refused") return refusedWith(ctx, packed.why);
  ctx.out("Building the window. The first time takes several minutes.");
  const app = await packApp(ctx.world, packed, {
    repo: ctx.repo,
    target: target.folder,
    cargo: ctx.which("cargo"),
    codesign: here.codesign,
  });
  if (app.kind === "refused") return refusedWith(ctx, app.why);
  const done = await here.place({ app: app.app, build: app.manifest.build });
  return done.kind === "failed" ? refusedWith(ctx, done.why) : 0;
};

export const linuxInstaller = (ctx: HostContext): LocalInstaller => ({
  remove: async () => {
    const asked = linuxAskedOf(ctx);
    if (typeof asked === "string") {
      ctx.err(asked);
      return 2;
    }
    const done = await removeLinux(ctx.world, asked, ctx.out);
    return done.kind === "failed" ? refusedWith(ctx, done.why) : 0;
  },
  install: async () => {
    const asked = linuxAskedOf(ctx);
    if (typeof asked === "string") {
      ctx.err(asked);
      return 2;
    }
    return installHere(ctx, {
      platform: "linux",
      env: asked.env,
      codesign: "",
      notOpen: () => linuxNotOpen(ctx.world, asked),
      place: (packed) => placeLinux(ctx.world, asked, ctx.out, packed),
    });
  },
});

export const macInstaller = (ctx: HostContext): LocalInstaller => {
  const channel = () =>
    channelOf(ctx.world, {
      repo: ctx.repo,
      platform: ctx.platform,
      arch: ctx.arch,
      uid: ctx.uid,
      bun: ctx.bun,
      bunVersion: ctx.bunVersion,
    });
  return {
    remove: async () => {
      const resolved = channel();
      if (typeof resolved === "string") {
        ctx.err(resolved);
        return 2;
      }
      const done = await remove(ctx.world, resolved, ctx.out);
      ctx.out(
        await uninstallServer({
          world: ctx.world,
          launchctl: resolved.tools.launchctl,
          uid: resolved.machine.uid,
          home: resolved.machine.home,
          env: resolved.env,
        }),
      );
      return done.kind === "failed" ? refusedWith(ctx, done.why) : 0;
    },
    install: async (args) => {
      const resolved = channel();
      if (typeof resolved === "string") {
        ctx.err(resolved);
        return 2;
      }
      const mode = testMode(args);
      if (mode !== "changed" && mode !== "full" && mode !== "untested") {
        ctx.err(mode);
        return 2;
      }
      const publishes =
        args.length > 0 ||
        (await holdsSigningKey(
          ctx.world.files,
          resolved.machine.home,
          resolved.env,
        ));
      if (!publishes) {
        const got = await ready(ctx.world, resolved, ctx.out);
        if (got.kind === "refused") return refusedWith(ctx, got.why);
        return installHere(ctx, {
          platform: "darwin",
          env: resolved.env,
          codesign: "/usr/bin/codesign",
          notOpen: () => macNotOpen(got.context),
          place: (packed) => place(ctx.world, resolved, ctx.out, packed),
        });
      }
      const started = await startInstall(ctx.world, resolved, mode);
      if (started.kind === "refused") return refusedWith(ctx, started.why);
      ctx.out(
        `Installing ${started.version} in the background; follow ${started.log}`,
      );
      return 0;
    },
  };
};

type SupportedPlatform = "darwin" | "linux";

const INSTALLERS: Readonly<
  Record<SupportedPlatform, (ctx: HostContext) => LocalInstaller>
> = {
  darwin: macInstaller,
  linux: linuxInstaller,
};

const isSupportedPlatform = (platform: string): platform is SupportedPlatform =>
  platform === "darwin" || platform === "linux";

export const installerFor = (ctx: HostContext): LocalInstaller | string =>
  isSupportedPlatform(ctx.platform)
    ? INSTALLERS[ctx.platform](ctx)
    : `Tend installs on macOS and Linux, and this machine is ${ctx.platform} on ${ctx.arch}.`;

export const runInstallCli = (
  installer: LocalInstaller,
  args: readonly string[],
): Promise<number> =>
  args.length === 1 && args[0] === "remove"
    ? installer.remove()
    : installer.install(args);
