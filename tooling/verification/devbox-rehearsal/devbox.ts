import { chmod, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { mustRun, run, waitFor } from "./command"

export const DEVBOX_USER = "rehearsal"
export const DEVBOX_HOST_ALIAS = "tend-rehearsal-devbox"
const IMAGE = "tend-devbox-rehearsal:dev"

export type Devbox = {
  readonly container: string
  readonly sshPort: number
  readonly uid: number
  readonly sshConfigPath: string
  readonly sshBinDirectory: string
  exec(argv: readonly string[], user: "root" | "devbox"): Promise<string>
  userJournal(lines: number): Promise<string>
  remove(): Promise<void>
}

export const buildDevboxImage = async (): Promise<void> => {
  await mustRun(["docker", "build", "--quiet", "--platform", "linux/amd64", "-t", IMAGE, import.meta.dir], { timeoutMs: 600_000 })
}

export const removeDevboxImage = async (): Promise<void> => {
  await run(["docker", "image", "rm", IMAGE], { timeoutMs: 60_000 })
}

export const startDevbox = async (input: { root: string; name: string; relayPort: number }): Promise<Devbox> => {
  const container = (await mustRun(["docker", "run", "--detach", "--name", input.name, "--platform", "linux/amd64",
    "--privileged", "--cgroupns=host", "--volume", "/sys/fs/cgroup:/sys/fs/cgroup:rw",
    "--tmpfs", "/run", "--tmpfs", "/run/lock", "--publish", "127.0.0.1::22", IMAGE], { timeoutMs: 120_000 })).trim()
  const exec = async (argv: readonly string[], user: "root" | "devbox"): Promise<string> =>
    mustRun(["docker", "exec", ...(user === "root" ? [] : ["--user", DEVBOX_USER]), container, ...argv], { timeoutMs: 60_000 })
  const devbox = { container, remove: async () => { await run(["docker", "rm", "--force", container], { timeoutMs: 60_000 }) } }
  try {
    const systemState = await waitFor("the stand-in devbox's systemd to settle", 120_000, async () => {
      const state = (await run(["docker", "exec", container, "systemctl", "is-system-running", "--wait"], { timeoutMs: 120_000 })).stdout.trim()
      return state === "running" || state === "degraded" ? state : undefined
    })
    if (systemState !== "running") {
      const failed = await run(["docker", "exec", container, "systemctl", "--failed", "--no-legend"], { timeoutMs: 30_000 })
      throw new Error(`The stand-in devbox's systemd is ${systemState}: ${failed.stdout.trim()}`)
    }
    const argv = await exec(["sh", "-c", "sleep 30 & child=$!; sleep 1; tr '\\0' ' ' < /proc/$child/cmdline; kill $child"], "devbox")
    if (argv.trim() !== "sleep 30") {
      throw new Error(`The stand-in devbox's /proc reports an emulated argv ("${argv.trim()}" for "sleep 30"), so Tend's exact /proc/<pid>/cmdline proofs (the provision lock holder, daemon identity) cannot pass here. Run the rehearsal on a native x86-64 Linux host, or on a full-system x86-64 VM rather than a user-mode-emulated container.`)
    }
    const uid = Number((await exec(["id", "-u"], "devbox")).trim())
    await waitFor("the devbox user's systemd manager", 60_000, async () =>
      (await run(["docker", "exec", "--user", DEVBOX_USER, "--env", `XDG_RUNTIME_DIR=/run/user/${uid}`, container,
        "systemctl", "--user", "is-system-running"], { timeoutMs: 30_000 })).stdout.trim() === "running" ? true : undefined)
    await exec(["sh", "-c", `printf '%s\\n' "RELAY_PORT=${input.relayPort}" > /etc/rehearsal-relay.env && cat > /etc/systemd/system/rehearsal-relay-forward.service <<'EOF'
[Unit]
Description=Forward the devbox's loopback relay port to the rehearsal relay on the Mac
[Service]
EnvironmentFile=/etc/rehearsal-relay.env
ExecStart=/usr/bin/socat TCP-LISTEN:\${RELAY_PORT},bind=127.0.0.1,fork,reuseaddr TCP:host.docker.internal:\${RELAY_PORT}
EOF
systemctl daemon-reload && systemctl start rehearsal-relay-forward.service`], "root")

    const sshDirectory = join(input.root, "ssh")
    await mustRun(["mkdir", "-m", "700", "-p", sshDirectory], { timeoutMs: 5_000 })
    const keyPath = join(sshDirectory, "id_ed25519")
    await mustRun(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "tend-rehearsal", "-f", keyPath], { timeoutMs: 30_000 })
    const publicKey = await Bun.file(`${keyPath}.pub`).text()
    await mustRun(["docker", "exec", "--interactive", "--user", DEVBOX_USER, container, "sh", "-c",
      "umask 077 && cat > \"$HOME/.ssh/authorized_keys\""], { timeoutMs: 30_000, stdin: publicKey })
    const portLine = (await mustRun(["docker", "port", container, "22/tcp"], { timeoutMs: 30_000 })).trim().split("\n")[0] ?? ""
    const sshPort = Number(portLine.slice(portLine.lastIndexOf(":") + 1))
    const sshConfigPath = join(sshDirectory, "config")
    await writeFile(sshConfigPath, [
      `Host ${DEVBOX_HOST_ALIAS}`,
      "  HostName 127.0.0.1",
      `  Port ${sshPort}`,
      `  User ${DEVBOX_USER}`,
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
    await waitFor("ssh into the stand-in devbox", 60_000, async () =>
      (await run([wrapper, "-o", "BatchMode=yes", DEVBOX_HOST_ALIAS, "true"], { timeoutMs: 20_000 })).exitCode === 0 ? true : undefined)
    return {
      ...devbox, sshPort, uid, sshConfigPath, sshBinDirectory, exec,
      userJournal: async (lines: number) => (await run(["docker", "exec", container, "journalctl", "--no-pager", "-n", String(lines),
        `_UID=${uid}`], { timeoutMs: 30_000 })).stdout,
    }
  } catch (error) {
    await devbox.remove()
    throw error
  }
}
