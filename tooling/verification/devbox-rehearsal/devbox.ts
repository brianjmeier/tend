import { chmod, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { mustRun, run, waitFor, type CommandResult } from "./command"

export const DEVBOX_USER = "rehearsal"
export const DEVBOX_HOST_ALIAS = "tend-rehearsal-devbox"

const shellQuoted = (word: string): string => `'${word.replaceAll("'", "'\\''")}'`

export type DockerHost = {
  readonly alias: string
  docker(argv: readonly string[], options: { readonly stdin?: string; readonly timeoutMs: number }): Promise<CommandResult>
  close(): Promise<void>
}

export const openDockerHost = async (input: { readonly alias: string; readonly root: string }): Promise<DockerHost> => {
  const controlPath = join(input.root, "docker-host.ctl")
  const reach = ["/usr/bin/ssh", "-o", "BatchMode=yes", "-o", `ControlPath=${controlPath}`]
  await mustRun([...reach, "-o", "ControlMaster=yes", "-o", "ControlPersist=yes", "-f", "-N", input.alias],
    { env: { ...process.env } as Record<string, string>, timeoutMs: 120_000 })
  return {
    alias: input.alias,
    docker: (argv, options) => run([...reach, input.alias, ["docker", ...argv].map(shellQuoted).join(" ")],
      { env: { ...process.env } as Record<string, string>, ...options }),
    close: async () => { await run([...reach, "-O", "exit", input.alias], { env: { ...process.env } as Record<string, string>, timeoutMs: 30_000 }) },
  }
}

const mustDocker = async (host: DockerHost, argv: readonly string[], options: { readonly stdin?: string; readonly timeoutMs: number }): Promise<string> => {
  const result = await host.docker(argv, options)
  if (result.exitCode !== 0) throw new Error(`docker ${argv.slice(0, 2).join(" ")} on ${host.alias} exited ${result.exitCode}: ${(result.stderr || result.stdout).trim().slice(-2000)}`)
  return result.stdout
}

export const buildDevboxImage = async (host: DockerHost, image: string): Promise<void> => {
  const dockerfile = await Bun.file(join(import.meta.dir, "Dockerfile")).text()
  await mustDocker(host, ["build", "--quiet", "-t", image, "-"], { stdin: dockerfile, timeoutMs: 900_000 })
}

export const removeDevboxImage = async (host: DockerHost, image: string): Promise<void> => {
  await host.docker(["image", "rm", image], { timeoutMs: 120_000 })
}

export type Devbox = {
  readonly name: string
  readonly sshPort: number
  readonly uid: number
  readonly sshConfigPath: string
  readonly sshBinDirectory: string
  exec(argv: readonly string[], user: "root" | "devbox"): Promise<string>
  userJournal(lines: number): Promise<string>
  startRelayForward(): Promise<void>
  stopRelayForward(): void
  remove(): Promise<void>
}

export const startDevbox = async (input: { readonly host: DockerHost; readonly image: string; readonly root: string; readonly name: string; readonly relayPort: number }): Promise<Devbox> => {
  const { host, name } = input
  await mustDocker(host, ["run", "--detach", "--name", name, "--hostname", name, "--privileged", "--cgroupns=private",
    "--tmpfs", "/run", "--tmpfs", "/run/lock", "--publish", "127.0.0.1::22", input.image], { timeoutMs: 120_000 })
  const exec = (argv: readonly string[], user: "root" | "devbox"): Promise<string> =>
    mustDocker(host, ["exec", ...(user === "root" ? [] : ["--user", DEVBOX_USER]), name, ...argv], { timeoutMs: 60_000 })
  const remove = async (): Promise<void> => { await host.docker(["rm", "--force", name], { timeoutMs: 120_000 }) }
  const relayForward: { child?: ReturnType<typeof Bun.spawn> } = {}
  const stopRelayForward = (): void => { relayForward.child?.kill("SIGTERM"); relayForward.child = undefined }
  try {
    const systemState = await waitFor("the stand-in devbox's systemd to settle", 180_000, async () => {
      const state = (await host.docker(["exec", name, "systemctl", "is-system-running", "--wait"], { timeoutMs: 180_000 })).stdout.trim()
      return state === "running" || state === "degraded" ? state : undefined
    })
    if (systemState !== "running") {
      const failed = await host.docker(["exec", name, "systemctl", "--failed", "--no-legend"], { timeoutMs: 30_000 })
      throw new Error(`The stand-in devbox's systemd is ${systemState}: ${failed.stdout.trim()}`)
    }
    const argv = await exec(["sh", "-c", "sleep 30 & child=$!; sleep 1; tr '\\0' ' ' < /proc/$child/cmdline; kill $child"], "devbox")
    if (argv.trim() !== "sleep 30") {
      throw new Error(`The stand-in devbox's /proc reports an emulated argv ("${argv.trim()}" for "sleep 30"), so Tend's exact /proc/<pid>/cmdline proofs (the provision lock holder, daemon identity) cannot pass here. Give --docker-host a native x86-64 Linux host.`)
    }
    const uid = Number((await exec(["id", "-u"], "devbox")).trim())
    await waitFor("the devbox user's systemd manager", 60_000, async () =>
      (await host.docker(["exec", "--user", DEVBOX_USER, "--env", `XDG_RUNTIME_DIR=/run/user/${uid}`, name,
        "systemctl", "--user", "is-system-running"], { timeoutMs: 30_000 })).stdout.trim() === "running" ? true : undefined)

    const sshDirectory = join(input.root, "ssh")
    await mustRun(["mkdir", "-m", "700", "-p", sshDirectory], { timeoutMs: 5_000 })
    const keyPath = join(sshDirectory, "id_ed25519")
    await mustRun(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "tend-rehearsal", "-f", keyPath], { timeoutMs: 30_000 })
    const publicKey = await Bun.file(`${keyPath}.pub`).text()
    await mustDocker(host, ["exec", "--interactive", "--user", DEVBOX_USER, name, "sh", "-c",
      "umask 077 && cat > \"$HOME/.ssh/authorized_keys\""], { stdin: publicKey, timeoutMs: 30_000 })
    const portLine = (await mustDocker(host, ["port", name, "22/tcp"], { timeoutMs: 30_000 })).trim().split("\n")[0] ?? ""
    const sshPort = Number(portLine.slice(portLine.lastIndexOf(":") + 1))
    const sshConfigPath = join(sshDirectory, "config")
    const ownEnvironment = ["HOME", "PATH", "SSH_AUTH_SOCK"].flatMap(name => process.env[name] === undefined ? [] : [`${name}=${process.env[name]}`])
    const jump = ["/usr/bin/env", "-u", "CLOUDSDK_CONFIG", ...ownEnvironment, "/usr/bin/ssh", "-o", "BatchMode=yes", "-W", "%h:%p", host.alias].map(shellQuoted).join(" ")
    await writeFile(sshConfigPath, [
      `Host ${DEVBOX_HOST_ALIAS} 127.0.0.1`,
      "  HostName 127.0.0.1",
      `  Port ${sshPort}`,
      `  User ${DEVBOX_USER}`,
      `  ProxyCommand ${jump}`,
      `  IdentityFile ${keyPath}`,
      "  IdentitiesOnly yes",
      "  StrictHostKeyChecking accept-new",
      `  UserKnownHostsFile ${join(sshDirectory, "known_hosts")}`,
      "  LogLevel ERROR",
      "",
    ].join("\n"), { mode: 0o600 })
    const sshBinDirectory = join(sshDirectory, "bin")
    await mustRun(["mkdir", "-p", sshBinDirectory], { timeoutMs: 5_000 })
    const wrapper = join(sshBinDirectory, "ssh")
    await writeFile(wrapper, `#!/bin/sh\nprintf '%s %s\\n' "$(date -u +%H:%M:%S)" "$*" | cut -c1-400 >> '${join(sshDirectory, "commands.log")}'\nexec /usr/bin/ssh -F '${sshConfigPath}' "$@"\n`)
    await chmod(wrapper, 0o755)
    await waitFor("ssh into the stand-in devbox", 120_000, async () =>
      (await run([wrapper, "-o", "BatchMode=yes", DEVBOX_HOST_ALIAS, "true"], { timeoutMs: 60_000 })).exitCode === 0 ? true : undefined)
    const forwardLog = join(sshDirectory, "relay-forward.log")
    const startRelayForward = async (): Promise<void> => {
      stopRelayForward()
      await host.docker(["exec", name, "pkill", "-u", DEVBOX_USER, "-x", "sshd"], { timeoutMs: 30_000 })
      const forward = Bun.spawn(["/usr/bin/ssh", "-F", sshConfigPath, "-N", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=15",
        "-R", `127.0.0.1:${input.relayPort}:127.0.0.1:${input.relayPort}`, DEVBOX_HOST_ALIAS],
      { stdin: "ignore", stdout: "ignore", stderr: Bun.file(forwardLog) })
      relayForward.child = forward
      await waitFor("the relay's reverse forward inside the devbox", 60_000, async () => {
        if (forward.exitCode !== null) throw new Error(`The relay's reverse forward exited ${forward.exitCode}; see ${forwardLog}.`)
        const probe = await host.docker(["exec", name, "curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", `http://127.0.0.1:${input.relayPort}/`], { timeoutMs: 30_000 })
        return /^[1-5][0-9][0-9]$/.test(probe.stdout.trim()) ? true : undefined
      })
    }
    await startRelayForward()
    return {
      name, sshPort, uid, sshConfigPath, sshBinDirectory, exec, startRelayForward, stopRelayForward, remove,
      userJournal: async (lines: number) => (await host.docker(["exec", name, "journalctl", "--no-pager", "-n", String(lines),
        `_UID=${uid}`], { timeoutMs: 30_000 })).stdout,
    }
  } catch (error) {
    stopRelayForward()
    await remove()
    throw error
  }
}
