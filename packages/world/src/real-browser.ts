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
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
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

const REAP_AFTER_EXIT = `(
trap '' INT HUP TERM
parent="$1"
owner="$2"
lock="$3"
host="$4"
dir="$5"
chrome=""
read_chrome() {
  target=$(readlink "$lock" 2>/dev/null || true)
  case "$target" in
    "$host-"*)
      cand="\${target#"$host-"}"
      case "$cand" in
        ''|0*|1|*[!0-9]*) ;;
        *) [ "$cand" != "$parent" ] && chrome="$cand" ;;
      esac
      ;;
  esac
}
is_own_chrome() {
  case "$1" in
    ''|0*|1|*[!0-9]*) return 1 ;;
  esac
  [ "$1" = "$parent" ] && return 1
  args=$(ps -ww -o args= -p "$1" 2>/dev/null || true)
  case "$args" in
    *"--user-data-dir=$dir"|*"--user-data-dir=$dir "*) return 0 ;;
    *) return 1 ;;
  esac
}
scan_chrome() {
  ps -ww -eo pid=,args= 2>/dev/null | while read -r pid rest; do
    case "$pid" in
      ''|0*|1|*[!0-9]*) continue ;;
    esac
    [ "$pid" = "$parent" ] && continue
    case "$rest" in
      *"--user-data-dir=$dir"|*"--user-data-dir=$dir "*)
        case "$rest" in
          *"--type="*) continue ;;
          *) printf '%s\n' "$pid"; break ;;
        esac
        ;;
    esac
  done
}
find_chrome() {
  read_chrome
  if [ -z "$chrome" ] || ! is_own_chrome "$chrome"; then
    chrome=""
    found=$(scan_chrome)
    [ -n "$found" ] && chrome="$found"
  fi
}
stop_chrome() {
  find_chrome
  if [ -n "$chrome" ] && is_own_chrome "$chrome"; then
    kill -TERM "$chrome" 2>/dev/null || true
    i=0
    while [ "$i" -lt 10 ] && is_own_chrome "$chrome"; do
      sleep 0.05
      i=$((i + 1))
    done
    if is_own_chrome "$chrome"; then
      kill -KILL "$chrome" 2>/dev/null || true
      i=0
      while [ "$i" -lt 10 ] && is_own_chrome "$chrome"; do
        sleep 0.05
        i=$((i + 1))
      done
    fi
  fi
}
while kill -0 "$parent" 2>/dev/null; do
  read_chrome
  sleep 0.05
done
rm_owner() {
  i=0
  while [ "$i" -lt 20 ] && [ -e "$owner" ]; do
    rm -rf -- "$owner" 2>/dev/null || true
    [ -e "$owner" ] && sleep 0.05
    i=$((i + 1))
  done
}
stop_chrome
rm_owner
sleep 0.2
stop_chrome
rm_owner
) </dev/null >/dev/null 2>&1 &
`;

type Scratch = {
  readonly runs: string;
  readonly owner: string;
  readonly directory: string;
};

export type ScratchEnv = {
  readonly temp: string;
  readonly pid: number;
  readonly uid: number | undefined;
  readonly host: () => string;
  readonly isAlive: (pid: number) => boolean;
  readonly watch: (scratch: Scratch, env: ScratchEnv) => void;
};

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
};

const ownedRunsFolder = (path: string, uid: number | undefined): void => {
  const info = lstatSync(path);
  if (
    !info.isDirectory() ||
    (uid !== undefined && info.uid !== uid) ||
    (info.mode & 0o022) !== 0
  )
    throw new Error(`The browser needs a private folder at ${path}`);
  accessSync(path, constants.R_OK | constants.W_OK | constants.X_OK);
};

const swept = (
  runs: string,
  pid: number,
  alive: (pid: number) => boolean,
): void => {
  let names: string[];
  try {
    names = readdirSync(runs);
  } catch {
    return;
  }
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    const owner = Number(name);
    if (owner !== pid && alive(owner)) continue;
    try {
      rmSync(join(runs, name), {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
    } catch {}
  }
};

export const watchScratch = (scratch: Scratch, env: ScratchEnv): void => {
  Bun.spawnSync(
    [
      "/bin/sh",
      "-c",
      REAP_AFTER_EXIT,
      "reap",
      String(env.pid),
      scratch.owner,
      join(scratch.directory, "SingletonLock"),
      env.host(),
      scratch.directory,
    ],
    {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    },
  );
};

const defaultScratchEnv = (): ScratchEnv => ({
  temp: tmpdir(),
  pid: process.pid,
  uid: process.getuid?.(),
  host: hostname,
  isAlive,
  watch: watchScratch,
});

const scratchRuns = (
  temp: string,
  uid: number | undefined,
  pid: number,
): string => {
  const normalized = resolve(temp);
  const label = `tend-tests-${uid}`;
  const leaf = basename(normalized);
  return /^\d+$/.test(leaf) &&
    leaf !== String(pid) &&
    basename(dirname(normalized)) === label
    ? dirname(normalized)
    : join(normalized, label);
};

export const createScratchProfiles = (env: ScratchEnv) => {
  let current: Scratch | null = null;
  return {
    directory(): string {
      if (current === null) {
        const runs = scratchRuns(env.temp, env.uid, env.pid);
        const owner = join(runs, String(env.pid));
        const directory = join(owner, "c");
        mkdirSync(runs, { recursive: true, mode: 0o700 });
        ownedRunsFolder(runs, env.uid);
        swept(runs, env.pid, env.isAlive);
        mkdirSync(owner, { recursive: true, mode: 0o700 });
        mkdirSync(directory, { recursive: true, mode: 0o700 });
        current = { runs, owner, directory };
        env.watch(current, env);
      }
      return current.directory;
    },
  };
};

let processScratch: ReturnType<typeof createScratchProfiles> | null = null;

const scratchProfile = (): string => {
  processScratch ??= createScratchProfiles(defaultScratchEnv());
  return processScratch.directory();
};

const WITH_A_MOUSE =
  "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4";

const openChrome = <View>(
  Browser: new (options: Bun.WebView.ConstructorOptions) => View,
  options: Pick<Bun.WebView.ConstructorOptions, "width" | "height" | "console">,
  argv: readonly string[],
  home?: Home,
  scratch: () => string = scratchProfile,
): View => {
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
      ...(launch && { path: launch.path }),
      argv: [...argv, ...(launch ? [`--tend-browser=${launch.program}`] : [])],
    },
    dataStore: { directory: launch ? launch.directory : scratch() },
  });
  opened.set(Browser, under);
  return view;
};

export const openOwnChrome = (
  options: Pick<Bun.WebView.ConstructorOptions, "width" | "height" | "console">,
): Bun.WebView => openChrome(Bun.WebView, options, [WITH_A_MOUSE]);

export const openOwnView = <View>(
  platform: string,
  Browser: new (options: Bun.WebView.ConstructorOptions) => View,
  options: Pick<Bun.WebView.ConstructorOptions, "width" | "height" | "console">,
  home?: Home,
  scratch: () => string = scratchProfile,
): View =>
  platform === "darwin"
    ? new Browser({ ...options, backend: "webkit" })
    : openChrome(Browser, options, [], home, scratch);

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
