import {
  accessSync,
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  readSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { Env } from "./index";
import { bunWhich } from "./real-which";

const NATIVE = [
  "/usr/lib/chromium/chromium",
  "/opt/google/chrome/chrome",
  "/usr/lib64/chromium-browser/chromium-browser",
  "/usr/lib/chromium-browser/chromium-browser",
];

const COMMANDS = [
  "google-chrome-stable",
  "google-chrome",
  "chromium",
  "chromium-browser",
  "chrome",
];

const native = (
  requested: string,
  allow: "binary" | "package" | "forwarder",
): string | null => {
  if (!isAbsolute(requested)) return null;
  try {
    const path = realpathSync(requested);
    if (
      path.startsWith("/snap/") ||
      path.startsWith("/var/lib/snapd/") ||
      basename(path) === "snap"
    )
      return null;
    if (!lstatSync(path).isFile()) return null;
    accessSync(path, constants.X_OK);
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const file = fstatSync(fd);
      if (
        !file.isFile() ||
        (file.uid !== 0 && file.uid !== process.getuid!()) ||
        (file.mode & 0o022) !== 0
      )
        return null;
      const magic = Buffer.alloc(4);
      if (
        readSync(fd, magic, 0, 4, 0) === 4 &&
        magic.toString() === "\x7fELF"
      ) {
        if (NATIVE.includes(path) && file.uid === 0) return path;
        if (
          ![...COMMANDS, "chrome-headless-shell", "headless_shell"].includes(
            basename(path),
          )
        )
          return null;
        for (const asset of ["resources.pak", "icudtl.dat"])
          if (!lstatSync(join(dirname(path), asset)).isFile()) return null;
        return path;
      }
      if (allow === "binary") return null;
      if (file.uid === 0) {
        if (path === "/usr/bin/chromium")
          return native("/usr/lib/chromium/chromium", "binary");
        if (path === "/opt/google/chrome/google-chrome")
          return native("/opt/google/chrome/chrome", "binary");
      }
      if (allow !== "forwarder" || file.size > 4096) return null;
      const script = readFileSync(fd, "utf8");
      const target =
        /^#!\/bin\/(?:ba)?sh\nexec (?:"(\/[^"\n]+)"|'(\/[^'\n]+)'|(\/\S+)) "\$@"\n?$/.exec(
          script,
        );
      return target
        ? native(target[1] ?? target[2] ?? target[3]!, "package")
        : null;
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
};

const executable = (env: Pick<Env, "var">): string => {
  const specified = env.var("BUN_CHROME_PATH");
  if (specified) {
    const found = native(specified, "forwarder");
    if (found) return found;
  } else {
    for (const path of NATIVE) {
      const found = native(path, "binary");
      if (found) return found;
    }
    const search = env.var("PATH") ?? "";
    for (const name of COMMANDS) {
      const path = bunWhich(name, "/", search);
      const found = path && native(path, "forwarder");
      if (found) return found;
    }
  }
  throw new Error(
    "Board export needs a native Linux Chrome or Chromium binary. Snap and launchers that change the profile cannot be used. Set BUN_CHROME_PATH to the browser binary (for example, /opt/google/chrome/chrome) and restart Tend.",
  );
};

type Home = {
  readonly under: string;
  executable(): string;
  host(): string;
  gone(pid: number): boolean;
  drawing(pid: number, program: string, directory: string): boolean;
};

const privateFolder = (path: string) => {
  const info = lstatSync(path);
  if (
    !info.isDirectory() ||
    info.uid !== process.getuid!() ||
    (info.mode & 0o777) !== 0o700
  )
    throw new Error(`The browser needs a private folder at ${path}`);
  accessSync(path, constants.R_OK | constants.W_OK | constants.X_OK);
};

const checkLock = (
  directory: string,
  home: Home,
  program: string,
  first: boolean,
) => {
  const lock = join(directory, "SingletonLock");
  const info = lstatSync(lock, { throwIfNoEntry: false });
  if (!info) {
    if (
      !["SingletonSocket", "SingletonCookie"].some((name) =>
        lstatSync(join(directory, name), { throwIfNoEntry: false }),
      )
    )
      return;
  } else if (info.isSymbolicLink() && info.uid === process.getuid!()) {
    const target = readlinkSync(lock);
    const pid = Number(target.slice(target.lastIndexOf("-") + 1));
    if (
      Number.isInteger(pid) &&
      pid > 0 &&
      pid <= 0x7fffffff &&
      target === `${home.host()}-${pid}` &&
      (home.gone(pid) || (!first && home.drawing(pid, program, directory)))
    )
      return;
  }
  throw new Error(
    `The board browser's lock in ${directory} may still be in use.`,
  );
};

const LAUNCH = `#!/bin/sh
set -eu
cd -P "\${0%/*}"
[ "$PWD" = "\${0%/*}" ] && [ ! -L profile ] && [ -d profile ] && [ -w profile ] || exit 1
program=
for arg do
  shift
  case "$arg" in
    --tend-browser=/*) program="\${arg#--tend-browser=}" ;;
    *) set -- "$@" "$arg" ;;
  esac
done
[ -n "$program" ] || exit 1
exec /usr/bin/env -i HOME="$PWD" PATH=/usr/bin:/bin "$program" "$@"
`;

const publishLauncher = (parent: string, path: string) => {
  const staging = mkdtempSync(join(parent, ".browser-"));
  const draft = join(staging, "launch");
  const fd = openSync(draft, "wx", 0o700);
  try {
    writeFileSync(fd, LAUNCH);
    fsyncSync(fd);
    linkSync(draft, path);
  } finally {
    closeSync(fd);
    unlinkSync(draft);
    rmdirSync(staging);
  }
};

const prepare = (home: Home, first: boolean) => {
  const program = home.executable();
  const parent = realpathSync(home.under);
  if (parent !== home.under)
    throw new Error(
      `The browser needs a private folder without links at ${home.under}`,
    );
  privateFolder(parent);
  const folder = join(parent, "browser");
  const path = join(folder, "launch");
  const directory = join(folder, "profile");
  if (first && !lstatSync(folder, { throwIfNoEntry: false }))
    mkdirSync(folder, { mode: 0o700 });
  privateFolder(folder);
  if (first && readdirSync(folder).length === 0) publishLauncher(parent, path);
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (
    !file?.isFile() ||
    file.uid !== process.getuid!() ||
    (file.mode & 0o777) !== 0o700 ||
    file.size !== Buffer.byteLength(LAUNCH) ||
    readFileSync(path, "utf8") !== LAUNCH
  )
    throw new Error(`Tend cannot identify its browser launcher in ${folder}`);
  if (first && !lstatSync(directory, { throwIfNoEntry: false }))
    mkdirSync(directory, { mode: 0o700 });
  privateFolder(directory);
  checkLock(directory, home, program, first);
  return { path, directory, program };
};

const opened = new WeakMap<object, string | null>();

export const openOwnView = <View>(
  platform: string,
  Browser: new (options: Bun.WebView.ConstructorOptions) => View,
  options: Pick<Bun.WebView.ConstructorOptions, "width" | "height" | "console">,
  ...[home]: [] | [Home]
): View => {
  if (platform === "darwin")
    return new Browser({ ...options, backend: "webkit" });
  const previous = opened.get(Browser);
  const under = home?.under ?? null;
  if (previous !== undefined && previous !== under)
    throw new Error("This process already has another browser profile.");
  const launch = home && prepare(home, previous === undefined);
  const view = new Browser({
    ...options,
    backend: {
      type: "chrome",
      url: false,
      ...(launch && {
        path: launch.path,
        argv: [`--tend-browser=${launch.program}`],
      }),
    },
    ...(launch && { dataStore: { directory: launch.directory } }),
  });
  opened.set(Browser, under);
  return view;
};

export const boardHome = (under: string, env: Pick<Env, "var">): Home => ({
  under,
  executable: () => executable(env),
  host: hostname,
  drawing(pid, program, directory) {
    const child = `/proc/${pid}`;
    try {
      return (
        readFileSync(`${child}/status`, "utf8")
          .split("\n")
          .includes(`PPid:\t${process.pid}`) &&
        readlinkSync(`${child}/exe`) === program &&
        readFileSync(`${child}/cmdline`, "utf8")
          .split("\0")
          .includes(`--user-data-dir=${directory}`)
      );
    } catch {
      return false;
    }
  },
  gone(pid) {
    try {
      process.kill(pid, 0);
      return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ESRCH";
    }
  },
});
