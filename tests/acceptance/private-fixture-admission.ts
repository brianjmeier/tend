import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs"
import { dirname, isAbsolute, join, relative, sep } from "node:path"
import type { PrivateLaunch } from "./private-process-guardian-control"
import type { FixtureLeaseIdentity, FixtureLeaseTiming } from "./private-fixture-lease"

export type ControlledProgram =
  | { kind: "pi"; executable: string; runtime: string; participants: readonly ["main"] }
  | { kind: "bun-fixture"; executable: string; runtime: string; args: readonly string[]; participants: readonly ["main", "grandchild"] }
export type FixtureLaunchLease = { identity: Omit<FixtureLeaseIdentity, "participant" | "incarnation">; socket: string; shim: string;
  participants: readonly { participant: string; incarnation: string; releaseFile: string }[]; timing: FixtureLeaseTiming }
const refusal = (reason: string): Error => new Error(`Private fixture ${reason}.`)
const within = (root: string, path: string): boolean => isAbsolute(path) && path !== root && !relative(root, path).startsWith(`..${sep}`) && relative(root, path) !== ".."
const privateDirectory = (path: string): void => {
  const info = lstatSync(path)
  if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o700 || realpathSync(path) !== path) throw refusal("directory is not private and owned")
}
export const admitControlledLaunch = (launch: PrivateLaunch, home: string, programs: readonly ControlledProgram[], lease: FixtureLaunchLease): PrivateLaunch => {
  const program = programs.find((item) => item.executable === launch.executable)
  if (program === undefined || !Array.isArray(launch.args) || launch.args.some((arg) => typeof arg !== "string" || arg.length > 4096) || launch.args.length > 32 || typeof launch.env !== "object" || launch.env === null || Array.isArray(launch.env)) throw refusal("controlled launch was refused")
  if (Object.keys(launch.env).some((key) => /^(?:BUN|NODE|DYLD|LD|DENO|PYTHON|RUBY|PERL|TS_NODE|TSX|BASH_ENV|ENV|SHELLOPTS|GIT_CONFIG_(?:COUNT|KEY|VALUE))(?:_|$)|PRELOAD|LOADER|INJECT|INIT_SCRIPT|IMPORT|REQUIRE|STARTUP/i.test(key))) throw refusal("startup or loader environment was refused")
  const root = dirname(home)
  if (launch.cwd !== undefined && (!(launch.cwd === root || within(root, launch.cwd)) || realpathSync(launch.cwd) !== launch.cwd)) throw refusal("controlled launch directory escaped its root")
  if (lease.identity.home !== home || !/^[a-zA-Z0-9-]{1,100}$/.test(lease.identity.sessionId) || !/^[0-9a-f-]{36}$/.test(lease.identity.receipt) || !/^[0-9a-f-]{36}$/.test(lease.identity.token) ||
    JSON.stringify(lease.participants.map((entry) => entry.participant)) !== JSON.stringify(program.participants)) throw refusal("owned lease did not match this controlled program")
  privateDirectory(root)
  privateDirectory(home)
  for (const directory of ["home", "tmp", "config", "state-home", "data", "cache", "daemon", "program"]) privateDirectory(join(root, directory))
  privateDirectory(join(home, "lease-releases"))
  const socketInfo = lstatSync(lease.socket), shimInfo = lstatSync(lease.shim)
  privateDirectory(dirname(lease.socket))
  if (!socketInfo.isSocket() || socketInfo.isSymbolicLink() || socketInfo.uid !== process.getuid?.() || lease.shim !== join(root, "program/lease-runtime") || !shimInfo.isFile() || shimInfo.isSymbolicLink() || shimInfo.uid !== process.getuid?.() || shimInfo.nlink !== 1 || (shimInfo.mode & 0o777) !== 0o700 ||
    readFileSync(lease.shim, "utf8") !== '#!/bin/sh\nexec "$TEND_FIXTURE_BUN" --preload="$(dirname "$0")/lease.ts" "$@"\n') throw refusal("owned runtime shim or control socket changed")
  for (const [source, target] of [["private-fixture-preload.ts", "lease.ts"], ["private-fixture-lease.ts", "private-fixture-lease.ts"], ["private-fixture-lease-owner.ts", "private-fixture-lease-owner.ts"]]) {
    const path = join(root, "program", target)
    const file = lstatSync(path)
    if (!file.isFile() || file.isSymbolicLink() || file.uid !== process.getuid?.() || file.nlink !== 1 || (file.mode & 0o022) !== 0 || realpathSync(path) !== path ||
      !readFileSync(path).equals(readFileSync(join(import.meta.dir, source)))) throw refusal("private preload source changed")
  }
  for (const participant of lease.participants) {
    if (!/^[a-zA-Z0-9-]{1,100}$/.test(participant.participant) || !/^[0-9a-f-]{36}$/.test(participant.incarnation) || participant.releaseFile !== join(home, "lease-releases", `${lease.identity.sessionId}.${participant.participant}.${participant.incarnation}.json`)) throw refusal("declared participant escaped its private lease")
    const file = lstatSync(participant.releaseFile)
    if (!file.isFile() || file.isSymbolicLink() || file.uid !== process.getuid?.() || file.nlink !== 1 || (file.mode & 0o777) !== 0o600) throw refusal("participant release file lost its owner")
  }
  const main = lease.participants[0]!
  const common = {
    HOME: join(root, "home"), TMPDIR: join(root, "tmp"), XDG_CONFIG_HOME: join(root, "config"), XDG_STATE_HOME: join(root, "state-home"), XDG_DATA_HOME: join(root, "data"), XDG_CACHE_HOME: join(root, "cache"),
    PATH: `${dirname(program.runtime)}:/usr/bin:/bin`, TEND_FIXTURE_BUN: program.runtime, TEND_FIXTURE_LEASE_HOME: home, TEND_FIXTURE_LEASE_SOCKET: lease.socket,
    TEND_FIXTURE_LEASE_SESSION: lease.identity.sessionId, TEND_FIXTURE_LEASE_RECEIPT: lease.identity.receipt, TEND_FIXTURE_LEASE_TOKEN: lease.identity.token,
    TEND_FIXTURE_LEASE_PARTICIPANT: main.participant, TEND_FIXTURE_LEASE_INCARNATION: main.incarnation, TEND_FIXTURE_LEASE_RELEASE: main.releaseFile, TEND_FIXTURE_LEASE_TIMING: JSON.stringify(lease.timing),
  }
  if (program.kind === "bun-fixture") {
    if (launch.executable !== program.runtime || JSON.stringify(launch.args) !== JSON.stringify(program.args)) throw refusal("controlled fixture argv was refused")
    const descendant = lease.participants[1]!
    return { executable: lease.shim, args: [...program.args], ...(launch.cwd === undefined ? {} : { cwd: launch.cwd }), env: {
      ...common, TEND_FIXTURE_LEASE_CHILD_INCARNATION: descendant.incarnation, TEND_FIXTURE_LEASE_CHILD_RELEASE: descendant.releaseFile,
      TEND_JOB_READY: join(home, "grandchild-ready"), TEND_JOB_HEARTBEAT: join(home, "grandchild-heartbeat"),
    } }
  }
  if (!within(root, program.executable) || launch.env.TEND_FAKE_PI_RUNTIME !== program.runtime || launch.args.length < 4 || launch.args[0] !== "--mode" || launch.args[1] !== "rpc" || launch.args[2] !== "--session") throw refusal("controlled Pi launch was refused")
  const confined = (path: string): boolean => within(root, path) && within(root, realpathSync(dirname(path))) && (!existsSync(path) || within(root, realpathSync(path)))
  if (!within(root, launch.args[3]!)) throw refusal("controlled Pi session escaped its root")
  if (realpathSync(program.executable) !== program.executable || !confined(launch.args[3]!)) throw refusal("controlled Pi session escaped its root")
  for (let index = 4; index < launch.args.length; index += 2) {
    if (!(["--skill", "--extension"].includes(launch.args[index]!) && launch.args[index + 1] !== undefined && confined(launch.args[index + 1]!))) throw refusal("controlled Pi arguments were refused")
  }
  const sdkSocket = join(root, "daemon", "tend.sock")
  if (launch.env.TEND_SOCKET !== sdkSocket || !/^[0-9a-f]{32}$/.test(launch.env.TEND_SESSION_TOKEN ?? "") || (launch.env.TEND_PI_GUIDANCE_SUPPLIED !== undefined && launch.env.TEND_PI_GUIDANCE_SUPPLIED !== "1")) throw refusal("controlled Pi credential did not match the private daemon")
  const info = lstatSync(sdkSocket)
  if (!info.isSocket() || info.isSymbolicLink() || info.uid !== process.getuid?.()) throw refusal("controlled Pi socket is not owned")
  return { executable: program.executable, args: [...launch.args], ...(launch.cwd === undefined ? {} : { cwd: launch.cwd }), env: {
    ...common, TEND_FAKE_PI_RUNTIME: lease.shim, TEND_SOCKET: sdkSocket, TEND_SESSION_TOKEN: launch.env.TEND_SESSION_TOKEN!,
    ...(launch.env.TEND_PI_GUIDANCE_SUPPLIED === "1" ? { TEND_PI_GUIDANCE_SUPPLIED: "1" } : {}),
  } }
}
