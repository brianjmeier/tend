import { appBuildMetadata, confOf, SHIPS, WINDOW, type Conf } from "../../pack/src/app"
import { PROGRAM } from "../../pack/src/index"
import { SHIPS_FLAG } from "../../daemon/src/machines/placer"
import { WORKTREES_FLAG } from "../../daemon/src/worktrees/index"
import { HEALTH_PATH } from "../../../packages/protocol/src/health"
import { installForHome, systemdUnitOf, type Install, type SystemdUnit } from "../../../packages/world/src/install"
import { folderOf, outputWords, sleep, succeeded, type Clock, type Files, type Http, type Output, type Processes } from "../../../packages/world/src/index"
import { HEALTH_POLL_MS, HEALTH_WITHIN_MS, LOG_LINES, QUIT_FIRST, WINDOW_PROCESS, type Done, type InstallWorld, type Machine, type Packed, type Say } from "./index"

export type LinuxTools = {
  readonly systemctl: string | null
  readonly pgrep: string | null
  readonly cp: string
}

export type LinuxAsked = {
  readonly repo: string
  readonly machine: Machine
  readonly tools: LinuxTools
  readonly env: readonly (readonly [string, string])[]
}

const HEALTH_URL = `http://tend.local${HEALTH_PATH}`
const decoder = new TextDecoder()
const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)
const failed = (why: string): Done => ({ kind: "failed", why })

const systemdArg = (value: string): string => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`

export const linuxDaemonArguments = (app: string, install: Install): readonly string[] => [
  `${app}/bin/${PROGRAM}`,
  "--under",
  install.dataDir,
  WORKTREES_FLAG,
  install.worktrees,
  "--code",
  `${app}/share/tend/code`,
  SHIPS_FLAG,
  `${app}/share/tend/${SHIPS}`,
]

export const systemdUnitDocument = (unit: SystemdUnit, args: readonly string[]): string => `[Unit]
Description=Tend daemon
After=default.target

[Service]
Type=simple
ExecStart=${args.map(systemdArg).join(" ")}
Restart=always
RestartSec=2
StandardOutput=append:${unit.log}
StandardError=append:${unit.log}

[Install]
WantedBy=default.target
`

export const desktopEntryDocument = (conf: Conf, unit: SystemdUnit): string => `[Desktop Entry]
Type=Application
Name=${conf.name}
Comment=Gardens of agents
Exec=${unit.appDir}/bin/${WINDOW}
Icon=${unit.appDir}/share/tend/icon.png
Terminal=false
Categories=Development;
StartupWMClass=${conf.name}
`

const ran = (world: Pick<InstallWorld, "processes">, env: readonly (readonly [string, string])[], program: string, args: readonly string[]): Promise<Output> =>
  world.processes.run({ program, args, cwd: "/", env, stdin: new Uint8Array() }, null)

const logEnd = async (files: Files, log: string): Promise<string> => {
  const text = await files.read(log).then(
    (bytes) => decoder.decode(bytes).trimEnd(),
    () => "",
  )
  if (text === "") return `Its log, ${log}, is empty.`
  return `The end of its log, ${log}:\n${text.split("\n").slice(-LOG_LINES).join("\n")}`
}

type Answered = { readonly kind: "answered"; readonly build: string } | { readonly kind: "silent" }

const health = async (http: Http, socket: string): Promise<Answered> => {
  const answer = await http.send({ method: "GET", url: HEALTH_URL, socket, redirects: "follow", headers: [], body: new Uint8Array() }, null)
  if (answer.kind !== "response" || answer.status !== 200) return { kind: "silent" }
  try {
    const body = JSON.parse(decoder.decode(answer.body)) as { readonly build?: unknown }
    return typeof body.build === "string" ? { kind: "answered", build: body.build } : { kind: "silent" }
  } catch {
    return { kind: "silent" }
  }
}

export const answering = async (world: Pick<InstallWorld, "http" | "clock">, socket: string, build: string): Promise<string | null> => {
  const started = world.clock.monotonic()
  while (true) {
    const heard = await health(world.http, socket)
    if (heard.kind === "answered" && heard.build === build) return null
    if (heard.kind === "answered") return `The daemon at ${socket} answers as build ${heard.build}, not ${build}.`
    if (world.clock.monotonic() - started >= HEALTH_WITHIN_MS) return `The daemon did not answer at ${socket} within ${HEALTH_WITHIN_MS / 1000} seconds.`
    await sleep(world.clock, HEALTH_POLL_MS, null)
  }
}

const onLinux = (machine: Machine): string | null =>
  machine.platform === "linux" && (machine.arch === "x64" || machine.arch === "arm64")
    ? null
    : `Tend Linux installs on linux x64 or arm64, and this machine is ${machine.platform} on ${machine.arch}.`

const notOpen = async (world: Pick<InstallWorld, "processes">, asked: LinuxAsked): Promise<string | null> => {
  if (asked.tools.pgrep === null) return null
  const found = await ran(world, asked.env, asked.tools.pgrep, ["-x", WINDOW_PROCESS])
  if (found.exit.kind === "code" && found.exit.code === 1) return null
  if (succeeded(found)) return QUIT_FIRST
  return `pgrep could not tell whether Tend is open: ${outputWords(found)}`
}

const foreign = async (files: Files, dest: string, conf: Conf): Promise<boolean> => {
  if ((await files.kind(dest)).kind === "missing") return false
  const meta = await appBuildMetadata(files, dest)
  return meta === null || meta.identifier !== conf.identifier
}

const hasSystemdUser = async (world: Pick<InstallWorld, "processes">, asked: LinuxAsked): Promise<boolean> => {
  if (asked.tools.systemctl === null) return false
  const probe = await ran(world, asked.env, asked.tools.systemctl, ["--user", "show-environment"])
  return succeeded(probe)
}

const stopLinuxDaemon = async (world: Pick<InstallWorld, "processes">, asked: LinuxAsked, unit: SystemdUnit, say: Say): Promise<void> => {
  if (await hasSystemdUser(world, asked)) {
    say(`Stopping the daemon's systemd user unit ${unit.name}.`)
    await ran(world, asked.env, asked.tools.systemctl!, ["--user", "stop", unit.name])
    return
  }
  if (asked.tools.pgrep === null) return
  const pids = await ran(world, asked.env, asked.tools.pgrep, ["-f", `${unit.appDir}/bin/${PROGRAM}`])
  if (!succeeded(pids)) return
  const lines = decoder.decode(pids.stdout).trim().split("\n").filter((line) => /^\d+$/.test(line.trim()))
  for (const line of lines) {
    await ran(world, asked.env, "/bin/sh", ["-c", `kill -TERM ${line.trim()} 2>/dev/null || true`])
  }
}

export const placeLinux = async (world: InstallWorld, asked: LinuxAsked, say: Say, packed: Packed): Promise<Done> => {
  const off = onLinux(asked.machine)
  if (off !== null) return failed(off)
  const conf = await confOf(world.files, asked.repo)
  if (typeof conf === "string") return failed(conf)
  const placed = installForHome(asked.machine.home, "other")
  if (placed.kind === "refused") return failed(placed.why)
  const install = placed.install
  const unit = systemdUnitOf(asked.machine.home)
  const open = await notOpen(world, asked)
  if (open !== null) return failed(open)
  if (await foreign(world.files, unit.appDir, conf)) return failed(`${unit.appDir} is not ${conf.name} (${conf.identifier}), so it was left as it is and nothing was installed.`)
  say(`Installing ${conf.name} ${packed.build} from ${packed.app}.`)
  const parent = folderOf(unit.appDir)
  if (await world.files.isSymlink(parent) || await world.files.isSymlink(packed.app)) return failed("A Linux install needs ordinary app and parent folders.")
  await world.files.createDirAll(parent)
  const secured = await ran(world, asked.env, "chmod", ["go-w", parent])
  if (!succeeded(secured)) return failed("Could not secure the install folder: " + outputWords(secured))
  const landing = `${parent}/.app.installing`
  await world.files.remove(landing)
  const copied = await ran(world, asked.env, asked.tools.cp, ["-a", packed.app, landing])
  if (!succeeded(copied)) return failed(`${packed.app} could not be copied to ${parent}: ${outputWords(copied)}`)
  const protectedApp = await ran(world, asked.env, "chmod", ["-R", "go-w", landing])
  if (!succeeded(protectedApp)) return failed("Could not secure the app: " + outputWords(protectedApp))
  await stopLinuxDaemon(world, asked, unit, say)
  await world.files.remove(unit.appDir)
  await world.files.rename(landing, unit.appDir)
  await world.files.remove(unit.bin)
  await world.files.symlink(`${unit.appDir}/bin/${WINDOW}`, unit.bin)
  await world.files.writeAtomic(unit.desktop, encoded(desktopEntryDocument(conf, unit)))
  const daemonArgs = linuxDaemonArguments(unit.appDir, install)
  await world.files.createDirAll(unit.logs)
  await world.files.writeAtomic(unit.unit, encoded(systemdUnitDocument(unit, daemonArgs)))
  const usesSystemd = await hasSystemdUser(world, asked)
  if (usesSystemd) {
    say(`Starting the daemon with systemctl --user enable --now ${unit.name}.`)
    await ran(world, asked.env, asked.tools.systemctl!, ["--user", "daemon-reload"])
    const started = await ran(world, asked.env, asked.tools.systemctl!, ["--user", "enable", "--now", unit.name])
    if (!succeeded(started)) return failed(`systemd did not start ${unit.name}: ${outputWords(started)}\n${await logEnd(world.files, unit.log)}`)
  } else {
    say(`systemd user session is unavailable; starting ${PROGRAM} detached and logging to ${unit.log}.`)
    const started = await world.processes.group({
      program: "/bin/sh",
      args: ["-c", 'exec "$@" >>"$TEND_DAEMON_LOG" 2>&1', "sh", ...daemonArgs],
      cwd: "/",
      env: [...asked.env, ["TEND_DAEMON_LOG", unit.log]],
      stdin: new Uint8Array(),
    })
    if (started.kind !== "started") return failed(`the daemon did not start: ${started.kind === "other" ? started.why : started.kind}`)
  }
  say(`Waiting for the daemon to answer at ${install.socket}.`)
  const silent = await answering(world, install.socket, packed.build)
  if (silent !== null) return failed(`${silent}\n${await logEnd(world.files, unit.log)}`)
  say(`${conf.name} ${packed.build} is installed and its daemon answers.`)
  say(`The app is ${unit.appDir}, linked at ${unit.bin}.`)
  say(`The systemd user unit is ${unit.unit}.`)
  say(`The daemon keeps its data in ${install.dataDir} and listens on ${install.socket}.`)
  say(`Its log is ${unit.log}.`)
  return { kind: "done" }
}

export const removeLinux = async (world: InstallWorld, asked: LinuxAsked, say: Say): Promise<Done> => {
  const off = onLinux(asked.machine)
  if (off !== null) return failed(off)
  const conf = await confOf(world.files, asked.repo)
  if (typeof conf === "string") return failed(conf)
  const placed = installForHome(asked.machine.home, "other")
  if (placed.kind === "refused") return failed(placed.why)
  const unit = systemdUnitOf(asked.machine.home)
  const open = await notOpen(world, asked)
  if (open !== null) return failed(open)
  if (await hasSystemdUser(world, asked)) {
    say(`Disabling and stopping ${unit.name}.`)
    await ran(world, asked.env, asked.tools.systemctl!, ["--user", "disable", "--now", unit.name])
  } else {
    await stopLinuxDaemon(world, asked, unit, say)
  }
  if ((await world.files.kind(unit.unit)).kind !== "missing") {
    say(`Removing ${unit.unit}.`)
    await world.files.remove(unit.unit)
  }
  if (await hasSystemdUser(world, asked)) await ran(world, asked.env, asked.tools.systemctl!, ["--user", "daemon-reload"])
  if ((await world.files.kind(unit.bin)).kind !== "missing") await world.files.remove(unit.bin)
  if ((await world.files.kind(unit.desktop)).kind !== "missing") await world.files.remove(unit.desktop)
  if (await foreign(world.files, unit.appDir, conf)) say(`${unit.appDir} is not ${conf.name} (${conf.identifier}), so it was left as it is.`)
  else if ((await world.files.kind(unit.appDir)).kind !== "missing") {
    say(`Removing ${unit.appDir}.`)
    await world.files.remove(unit.appDir)
  }
  say(`${conf.name} is removed. Your data is kept in ${placed.install.dataDir}, and the daemon's log in ${unit.logs}; delete those folders yourself to remove them too.`)
  return { kind: "done" }
}
