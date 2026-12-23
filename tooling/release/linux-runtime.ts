import { accessSync, constants, existsSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  needed,
  onHostedRunner,
  Refused,
  refusedVersions,
  runCheck,
  start,
} from "./gate";
import images from "./runtime-images.json" with { type: "json" };
import { retrying } from "./transient";

/** Upgrade the packaged Linux app inside one distro, as an ordinary user with no network. */

const IMAGES = [
  ...["ubuntu-22.04", "ubuntu-24.04", "ubuntu-26.04"],
  ...["debian-12", "debian-13", "fedora-43", "arch"],
] as const;
const USAGE = `usage: bun tooling/release/linux-runtime.ts ${[...IMAGES, "nix"].join("|")}`;

export type Machine = {
  readonly platform: string;
  readonly arch: string;
  readonly uid: number;
  readonly gid: number;
};

export type Asked = {
  readonly distro: string;
  readonly target: string;
  readonly old: string;
  readonly next: string;
  /** Holds both builds, the updater's driver and the compiled check. */
  readonly fixture: string;
};

/** Runs a program, with what it reads on stdin, and answers what it said. It throws if the program fails. */
export type Execute = (
  command: readonly string[],
  stdin?: string,
) => Promise<string>;

export const refusedRun = (
  { distro, target, old, next }: Asked,
  { platform, arch, uid }: Machine,
): string | null => {
  if (distro !== "nix" && !IMAGES.some((one) => one === distro)) return USAGE;
  if (platform !== "linux") return `the runner is ${platform}, not linux`;
  if (uid === 0) return "run this as the runner user, not root";
  if (target !== `linux-${arch}`)
    return `TARGET ${target} is not this runner's linux-${arch}`;
  if (distro === "arch" && arch !== "x64")
    return "the Arch Linux base image requires x86_64";
  return refusedVersions(old, next);
};

const missingFrom = (fixture: string): string | null => {
  for (const build of ["old", "new"]) {
    const folder = join(fixture, build);
    if (!existsSync(folder) || !statSync(folder).isDirectory())
      return `${folder} is not a build folder`;
  }
  for (const program of ["driver", "check"])
    try {
      accessSync(join(fixture, program), constants.X_OK);
    } catch {
      return `${join(fixture, program)} is not an executable ${program}`;
    }
  return null;
};

/** Nix ends a bare path at a space, and in a quoted one reads `"`, `\` and `${`. */
export const nixImport = (path: string): string =>
  `import "${path.replace(/["\\]|\$\{/g, "\\$&")}" {}`;

export const upgradeIn = async (
  asked: Asked,
  machine: Machine,
  pull: (command: readonly string[]) => Promise<unknown>,
  execute: Execute,
): Promise<void> => {
  const why = refusedRun(asked, machine) ?? missingFrom(asked.fixture);
  if (why !== null) throw new Refused(why);
  const { distro, target, old, next, fixture } = asked;
  const { uid, gid } = machine;
  const platform = [
    "--platform",
    `linux/${machine.arch === "x64" ? "amd64" : "arm64"}`,
  ];
  const tag = `tend-linux-runtime:${distro}`;
  const mounts = ["--volume", `${fixture}:/fixture:ro`];
  if (distro === "nix") {
    const root = (
      await execute([
        ...["nix", "build", "--no-write-lock-file", "--no-link"],
        ...["--print-out-paths", "--impure", "--expr"],
        nixImport(join(import.meta.dir, "nix-runtime.nix")),
      ])
    ).trim();
    if (!/^\/nix\/store\/[^/]+-tend-nix-runtime$/.test(root))
      throw new Refused("nix gave no runtime root");
    await execute(
      ["docker", "build", ...platform, "--tag", tag, "-f", "-", root],
      `FROM scratch
COPY . /
COPY <<USER /etc/passwd
runner:x:${uid}:${gid}:runner:/tmp:/bin/sh
USER
ENTRYPOINT ["/bin/run"]
`,
    );
    mounts.push("--volume", "/nix/store:/nix/store:ro");
  } else {
    const pinned = (images.images as Readonly<Record<string, string>>)[
      `${distro} ${target}`
    ];
    if (
      !/^ghcr[.]io\/[a-z0-9-]+\/tend-runtime@sha256:[a-f0-9]{64}$/.test(
        pinned ?? "",
      )
    )
      throw new Refused(`no image is pinned for ${distro} on ${target}`);
    await pull(["docker", "pull", ...platform, pinned!]);
    // Read from stdin alone, the build has no other files to send.
    await execute(
      ["docker", "build", "--network", "none", ...platform, "--tag", tag, "-"],
      `FROM ${pinned}\nRUN echo "tend:x:${uid}:${gid}:Tend:/tmp:/bin/sh" >> /etc/passwd\n`,
    );
  }
  await execute([
    ...["docker", "run", "--rm", "--pull", "never", ...platform],
    ...["--user", `${uid}:${gid}`, "--read-only"],
    ...["--tmpfs", "/tmp:exec,mode=1777", "--shm-size", "512m"],
    ...["--cap-drop", "ALL", "--security-opt", "no-new-privileges"],
    ...["--network", "none", ...mounts, tag],
    ...["dbus-run-session", "--", "xvfb-run", "-a", "/fixture/check"],
    ...["/fixture/old", "/fixture/new", old, next, "/fixture/driver"],
  ]);
};

const execute: Execute = async (command, stdin = "") => {
  const child = start(() =>
    Bun.spawn([...command], {
      env: process.env,
      stdin: new Blob([stdin]),
      stdout: "pipe",
      stderr: "inherit",
    }),
  );
  let said = "";
  const words = new TextDecoder();
  for await (const part of child.stdout) {
    process.stdout.write(part);
    said += words.decode(part, { stream: true });
  }
  const code = await child.exited;
  if (code !== 0)
    throw new Error(`${command.slice(0, 2).join(" ")} ended with ${code}`);
  return said;
};

if (import.meta.main)
  await runCheck("linux-runtime", async () => {
    const [distro, ...rest] = process.argv.slice(2);
    if (distro === undefined || rest.length > 0) throw new Refused(USAGE);
    onHostedRunner();
    const target = needed("TARGET");
    await upgradeIn(
      {
        distro,
        target,
        old: needed("CURRENT"),
        next: needed("VERSION"),
        fixture: join(needed("RUNNER_TEMP"), target),
      },
      {
        platform: process.platform,
        arch: process.arch,
        uid: process.getuid!(),
        gid: process.getgid!(),
      },
      retrying,
      execute,
    );
  });
