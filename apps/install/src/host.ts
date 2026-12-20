import {
  handedOn,
  succeeded,
  type World,
} from "../../../packages/world/src/index";
import {
  startInstall,
  testMode,
  uninstallServer,
} from "../../channel/src/index";
import { channelOf } from "../../channel/src/run";
import { packApp } from "../../pack/src/app";
import { hostTarget, pack } from "../../pack/src/index";
import { remove, type Say } from "./index";
import { placeLinux, removeLinux, type LinuxAsked } from "./linux";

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

export const linuxInstaller = (ctx: HostContext): LocalInstaller => ({
  remove: async () => {
    const asked = linuxAskedOf(ctx);
    if (typeof asked === "string") {
      ctx.err(asked);
      return 2;
    }
    const done = await removeLinux(ctx.world, asked, ctx.out);
    if (done.kind === "failed") {
      ctx.err(done.why);
      return 1;
    }
    return 0;
  },
  install: async (args) => {
    const asked = linuxAskedOf(ctx);
    if (typeof asked === "string") {
      ctx.err(asked);
      return 2;
    }
    const target = hostTarget(ctx.platform, ctx.arch);
    if (target === null) {
      ctx.err(
        `Tend Linux installs on linux x64 or arm64, and this machine is ${ctx.platform} on ${ctx.arch}.`,
      );
      return 2;
    }
    const page = await ctx.world.processes.run(
      {
        program: ctx.bun,
        args: ["run", "build:page"],
        cwd: ctx.repo,
        env: asked.env,
        stdin: new Uint8Array(),
      },
      null,
    );
    if (!succeeded(page)) {
      ctx.err(
        `The page did not build: ${new TextDecoder().decode(page.stderr).trim()}`,
      );
      return 1;
    }
    const packed = await pack(ctx.world, {
      repo: ctx.repo,
      out: `${ctx.repo}/.cache/tend/build`,
      bun: ctx.bun,
      dirty: args.includes("--dirty"),
    });
    if (packed.kind === "refused") {
      ctx.err(packed.why);
      return 1;
    }
    const app = await packApp(ctx.world, packed, {
      repo: ctx.repo,
      target: target.folder,
      cargo: ctx.which("cargo"),
      codesign: "",
    });
    if (app.kind === "refused") {
      ctx.err(app.why);
      return 1;
    }
    const done = await placeLinux(ctx.world, asked, ctx.out, {
      app: app.app,
      build: app.manifest.build,
    });
    if (done.kind === "failed") {
      ctx.err(done.why);
      return 1;
    }
    return 0;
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
      if (done.kind === "failed") {
        ctx.err(done.why);
        return 1;
      }
      return 0;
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
      const started = await startInstall(ctx.world, resolved, mode);
      if (started.kind === "refused") {
        ctx.err(started.why);
        return 1;
      }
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
