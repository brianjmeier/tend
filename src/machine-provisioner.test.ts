import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  rmdir,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  createSshConnectionPool,
  type SshConnection,
  type SshCommandResult,
  type SshProcess,
  type SshProcessRunner,
} from "./machine-ssh"
import {
  createRemoteDaemonProvisioner,
  GLIBC_LOADER_VERSION_CHECK,
  gunzipBounded,
} from "./machine-provisioner"

const result = (
  exitCode: number,
  stdout = "",
  stderr = "",
): SshCommandResult => ({ exitCode, stdout, stderr })

const health = (buildId = "0.1.7") =>
  JSON.stringify({
    protocolVersion: 1,
    daemonInstanceId: "daemon-remote",
    buildId,
    status: "ready",
  })

test("gzip expansion is refused while streaming past its hard output cap", async () => {
  const archive = Bun.gzipSync(new Uint8Array(8_193))

  await expect(gunzipBounded(archive, 8_192)).rejects.toThrow(
    "The gzip output exceeded its limit.",
  )
})

test("the glibc loader producer runs under the C locale", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-loader-locale-"))
  const loader = join(directory, "loader")
  const observedLocale = join(directory, "locale")
  await writeFile(
    loader,
    `#!/bin/sh
printf '%s\n' "\${LC_ALL-unset}" > "$PRODUCER_ENV_PATH"
if [ "\${LC_ALL-unset}" = C ]; then
  printf 'ld.so (GNU libc) stable release version 2.25.\n'
else
  printf 'lokalisierte Version 2.25\n'
fi
`,
    { mode: 0o700 },
  )
  const environment: Record<string, string | undefined> = {
    ...process.env,
    LANG: "de_DE.UTF-8",
    PRODUCER_ENV_PATH: observedLocale,
  }
  delete environment.LC_ALL

  try {
    const child = Bun.spawn(
      [
        "/bin/sh",
        "-c",
        `set -eu
loader=$1
${GLIBC_LOADER_VERSION_CHECK}`,
        "tend-loader-check",
        loader,
      ],
      { env: environment, stdout: "pipe", stderr: "pipe" },
    )
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ])

    expect({ exitCode, stdout, stderr }).toEqual({
      exitCode: 0,
      stdout: "",
      stderr: "",
    })
    expect(await readFile(observedLocale, "utf8")).toBe("C\n")
  } finally {
    await unlink(observedLocale).catch(() => undefined)
    await unlink(loader)
    await rmdir(directory)
  }
})

const fakeConnection = (
  answer: (
    argv: readonly string[],
    stdin: Uint8Array | string | undefined,
  ) => SshCommandResult,
  rootInspection: SshCommandResult = result(0),
) => {
  const calls: Array<{
    argv: string[]
    stdin: Uint8Array | string | undefined
  }> = []
  const forwards: Array<[string, string]> = []
  let ensured = 0
  let lockToken: string | undefined
  let finishLock: ((code: number) => void) | undefined
  const connection: SshConnection = {
    id: "brian@dev.internal",
    host: "dev-brian",
    controlPath: "/tmp/tend-ssh-501/master.ctl",
    ensureMaster: async () => {
      ensured += 1
    },
    runRemote: async (argv, options) => {
      calls.push({ argv: [...argv], stdin: options?.stdin })
      if (argv[3] === "tend-preflight") return result(0)
      if (argv.includes("tend-user-environment-probe")) {
        return result(0, "tend-user-environment-ready\n")
      }
      if (argv[3] === "tend-root-inspect") return rootInspection
      if (argv[3] === "tend-lock-inspect") {
        return result(0, lockToken === argv[7] ? "mine\n" : "missing\n")
      }
      if (
        argv[3] === "tend-lock-recover" ||
        argv[3] === "tend-recovery-mutation-check" ||
        argv[3] === "tend-gc"
      ) {
        return result(0)
      }
      if (argv[3] === "tend-recover") return result(0, "valid\n")
      const response = answer(argv, options?.stdin)
      return argv[3] === "tend-start" &&
        response.exitCode === 0 &&
        response.stdout === ""
        ? { ...response, stdout: "4242\n" }
        : response
    },
    spawnRemote: async (argv) => {
      calls.push({ argv: [...argv], stdin: undefined })
      lockToken = argv[7]
      const exited = new Promise<number>((resolve) => {
        finishLock = resolve
      })
      return {
        exited,
        kill: () => {
          lockToken = undefined
          finishLock?.(0)
        },
      }
    },
    forward: async (local, remote) => {
      forwards.push([local, remote])
    },
    wrapAttach: (command) => command,
  }
  return { calls, connection, forwards, ensured: () => ensured }
}

const options = (
  connection: SshConnection,
  readRuntime: () => Promise<Uint8Array<ArrayBuffer>>,
) => ({
  connection,
  buildId: "0.1.7",
  bunVersion: "1.3.5",
  localSocketPath: "/tmp/tend-ssh-501/remote.sock",
  readRuntimeArchive: async () => Bun.gzipSync(await readRuntime()),
  readDaemonBundle: async () => new TextEncoder().encode("daemon bundle"),
  sleep: async () => {},
})

describe("remote Tend daemon provisioning", () => {
  test("production ordering installs one reachable forward after joining a healthy daemon", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/t-p-")
    const localSocketPath = `${runtimeDirectory}/remote.sock`
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    let lockHeld = false
    let forwardedServer: ReturnType<typeof Bun.serve> | undefined
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return result(0, "hostname dev.internal\nuser brian\n")
        }
        if (argv.includes("check")) return result(0)
        if (argv.includes("forward")) {
          const mapping = argv[argv.indexOf("-L") + 1]!
          const separator = mapping.indexOf(":")
          expect(mapping.slice(separator + 1)).toBe(
            "/tmp/tend-daemon-1000/tend.sock",
          )
          forwardedServer = Bun.serve({
            unix: mapping.slice(0, separator),
            fetch: () => Response.json({ status: "reachable" }),
          })
          return result(0)
        }
        const remote = argv.at(-1) ?? ""
        if (remote.includes("'uname' '-s'")) return result(0, "Linux\n")
        if (remote.includes("'uname' '-m'")) return result(0, "x86_64\n")
        if (remote.includes("'id' '-u'")) return result(0, "1000\n")
        if (remote.includes("'tend-preflight'")) return result(0)
        if (remote.includes("'tend-user-environment-probe'")) {
          return result(0, "tend-user-environment-ready\n")
        }
        if (remote.includes("'tend-root-inspect'")) return result(0)
        if (remote.includes("'tend-lock-inspect'")) {
          return result(0, lockHeld ? "mine\n" : "missing\n")
        }
        if (remote.includes("'tend-recovery-mutation-check'")) {
          return result(0)
        }
        if (
          remote.includes("'tend-lock-recover'") ||
          remote.includes("'tend-gc'")
        ) {
          return result(0)
        }
        if (remote.includes("'tend-recover'")) return result(0, "valid\n")
        if (remote.includes("tend-prepare")) return result(0)
        if (remote.includes("/v1/health")) return result(0, health())
        if (argv.includes("exit")) return result(0)
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      spawn: (argv): SshProcess => {
        if ((argv.at(-1) ?? "").includes("'tend-lock-holder'")) {
          lockHeld = true
          let finishLock!: (exitCode: number) => void
          return {
            exited: new Promise((resolve) => {
              finishLock = resolve
            }),
            kill: () => {
              lockHeld = false
              finishLock(0)
            },
          }
        }
        return {
          exited: new Promise((resolve) => {
            finishMaster = resolve
          }),
          kill: () => finishMaster(0),
        }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })

    try {
      const connection = await pool.connection("dev-brian")
      const provisioner = createRemoteDaemonProvisioner({
        ...options(connection, async () => {
          throw new Error("the carried runtime must not be read")
        }),
        localSocketPath,
      })

      expect(await provisioner.ensure()).toEqual({
        machineId: "brian@dev.internal",
        socketPath: localSocketPath,
      })
      expect(calls.filter((argv) => argv.includes("forward"))).toHaveLength(1)
      await expect(
        fetch("http://tend.local/health", { unix: localSocketPath }).then(
          (response) => response.json(),
        ),
      ).resolves.toEqual({ status: "reachable" })
    } finally {
      await pool.stop()
      await forwardedServer?.stop(true)
      await unlink(localSocketPath).catch(() => undefined)
      await rmdir(runtimeDirectory)
    }
  })

  test("release explicitly stops the exact remote holder when the local SSH slave exits first", async () => {
    const calls: string[][] = []
    const forwards: Array<[string, string]> = []
    let remoteLockToken: string | undefined
    let finishLocalHolder!: (exitCode: number) => void
    const connection: SshConnection = {
      id: "brian@dev.internal",
      host: "dev-brian",
      controlPath: "/tmp/tend-ssh-501/master.ctl",
      ensureMaster: async () => {},
      runRemote: async (argv) => {
        calls.push([...argv])
        if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
        if (argv[0] === "uname" && argv[1] === "-m")
          return result(0, "x86_64\n")
        if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
        if (
          argv[3] === "tend-preflight" ||
          argv[3] === "tend-root-inspect" ||
          argv[3] === "tend-recovery-mutation-check" ||
          argv[3] === "tend-gc"
        ) {
          return result(0)
        }
        if (argv.includes("tend-user-environment-probe")) {
          return result(0, "tend-user-environment-ready\n")
        }
        if (argv[3] === "tend-lock-inspect") {
          return result(
            0,
            remoteLockToken === undefined
              ? "missing\n"
              : remoteLockToken === argv[7]
                ? "mine\n"
                : "busy\n",
          )
        }
        if (argv[3] === "tend-lock-stop") {
          if (remoteLockToken === undefined) {
            throw new Error("lock stop was issued without a remote owner")
          }
          expect(argv[7]).toBe(remoteLockToken)
          remoteLockToken = undefined
          return result(0)
        }
        if (argv[3] === "tend-recover") return result(0, "valid\n")
        if (argv[0] === "curl") return result(0, health())
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      spawnRemote: async (argv) => {
        calls.push([...argv])
        remoteLockToken = argv[7]
        return {
          exited: new Promise((resolve) => {
            finishLocalHolder = resolve
          }),
          kill: () => finishLocalHolder(0),
        }
      },
      forward: async (local, remote) => {
        forwards.push([local, remote])
      },
      wrapAttach: (command) => command,
    }

    await expect(
      createRemoteDaemonProvisioner(
        options(connection, async () => {
          throw new Error("the carried runtime must not be read")
        }),
      ).ensure(),
    ).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(calls.filter((argv) => argv[3] === "tend-lock-stop")).toHaveLength(1)
    expect(forwards).toEqual([
      ["/tmp/tend-ssh-501/remote.sock", "/tmp/tend-daemon-1000/tend.sock"],
    ])
  })

  test("a matching healthy daemon is joined without reading or uploading the carried binary", async () => {
    let binaryRead = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-prepare") return result(0)
      if (argv[0] === "curl") return result(0, health())
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => {
        binaryRead = true
        return new Uint8Array([1])
      }),
    )

    await expect(provisioner.ensure()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(binaryRead).toBe(false)
    expect(fake.calls.some((call) => call.argv[3] === "tend-recover")).toBe(
      true,
    )
    expect(fake.calls.some((call) => call.argv[3] === "tend-gc")).toBe(true)
    expect(fake.forwards).toEqual([
      ["/tmp/tend-ssh-501/remote.sock", "/tmp/tend-daemon-1000/tend.sock"],
    ])
  })

  test("the remote root is owner-held before even a matching socket is trusted", async () => {
    let healthProbed = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-prepare") return result(1)
      if (argv[0] === "curl") {
        healthProbed = true
        return result(0, health())
      }
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    }, result(1))
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )

    await expect(provisioner.ensure()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(healthProbed).toBe(false)
  })

  test("an explicit isolated Tend root carries every remote daemon path", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-prepare") return result(0)
      if (argv[0] === "curl") return result(0, health())
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      remoteRoot: "/tmp/tend-arc-f-smoke-4f3b2a1c",
    })

    await provisioner.ensure()

    expect(fake.calls.find((call) => call.argv[0] === "curl")?.argv).toContain(
      "/tmp/tend-arc-f-smoke-4f3b2a1c/tend.sock",
    )
    expect(fake.forwards).toEqual([
      [
        "/tmp/tend-ssh-501/remote.sock",
        "/tmp/tend-arc-f-smoke-4f3b2a1c/tend.sock",
      ],
    ])
  })

  test("a first install transfers the compressed runtime and daemon bundle, then starts their exact active pair", async () => {
    const runtimeArchive = Bun.gzipSync(new Uint8Array([0, 1, 2, 255]))
    const daemonBundle = new TextEncoder().encode("console.log('daemon')")
    let started = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        return started ? result(0, health()) : result(7)
      }
      if (argv[0] === "test") return result(1)
      if (argv[3] === "tend-artifact-state") return result(2)
      if (argv[3] === "tend-start") started = true
      return result(0)
    })
    const splitOptions = {
      ...options(fake.connection, async () => new Uint8Array([0])),
      readRuntimeArchive: async () => runtimeArchive,
      readDaemonBundle: async () => daemonBundle,
    }
    const provisioner = createRemoteDaemonProvisioner(splitOptions)

    await provisioner.ensure()

    const uploads = fake.calls.filter(
      (call) => call.stdin instanceof Uint8Array,
    )
    expect(uploads.map((upload) => upload.stdin)).toEqual([
      runtimeArchive,
      daemonBundle,
    ])
    expect(uploads.map((upload) => upload.argv[3])).toEqual([
      "tend-upload-runtime",
      "tend-upload-bundle",
    ])
    expect(uploads[0]?.argv[4]).toMatch(
      /^\/tmp\/tend-daemon-1000\/artifacts\/bun-1\.3\.5-[0-9a-f]{64}\.incoming-[0-9a-f]{16}\/runtime\.gz$/,
    )
    expect(uploads[1]?.argv[4]).toMatch(
      /^\/tmp\/tend-daemon-1000\/artifacts\/daemon-0\.1\.7-[0-9a-f]{64}\.incoming-[0-9a-f]{16}\/daemon\.mjs$/,
    )
    expect(fake.calls.some((call) => call.argv[2]?.includes("gzip -cd"))).toBe(
      true,
    )
    const runtimeInstall = fake.calls.find(
      (call) => call.argv[3] === "tend-install-runtime",
    )
    expect(runtimeInstall?.argv[2]).toContain('rm -f -- "$2"')
    expect(runtimeInstall?.argv.slice(-3)).toEqual([
      String(runtimeArchive.byteLength),
      "4",
      expect.stringContaining("/artifacts/bun-1.3.5-"),
    ])
    const runtimeProbe = fake.calls.find(
      (call) =>
        call.argv[3] === "tend-artifact-state" &&
        call.argv[5]?.endsWith("/runtime"),
    )
    expect(runtimeProbe?.argv[2]).not.toContain("gzip")
    expect(runtimeProbe?.argv.slice(-2)).toEqual(["4", "700"])
    const bundleProbe = fake.calls.find(
      (call) =>
        call.argv[3] === "tend-artifact-state" &&
        call.argv[5]?.endsWith("/daemon.mjs"),
    )
    expect(bundleProbe?.argv.slice(-2)).toEqual([
      String(daemonBundle.byteLength),
      "600",
    ])
    const promote = fake.calls.find(
      (call) => call.argv[3] === "tend-active-promote",
    )
    expect(promote?.argv.slice(-2)).toEqual([
      "4",
      String(daemonBundle.byteLength),
    ])

    expect(fake.forwards).toHaveLength(1)
  })

  test("a remote daemon runs in the user's existing login environment without changing it", async () => {
    const root = await mkdtemp("/tmp/tend-login-env-")
    const home = join(root, "home")
    const bin = join(home, ".local", "bin")
    const configDirectory = join(home, ".config", "zellij")
    const profile = join(home, ".profile")
    const zellij = join(bin, "zellij")
    const config = join(configDirectory, "config.kdl")
    const runtime = join(root, "active", "runtime")
    const bundle = join(root, "active", "daemon.mjs")
    const evidence = `${root}/tend.sock.evidence`
    const profileContents = `export PATH="$HOME/.local/bin:$PATH"\nexport ZELLIJ_CONFIG_FILE="$HOME/.config/zellij/config.kdl"\nexport TEND_LOGIN_SENTINEL=login-environment-loaded\n`
    const zellijContents = `#!/bin/sh
set -eu
printf '%s:%s\n' "$(cat "$ZELLIJ_CONFIG_FILE")" "$TEND_LOGIN_SENTINEL"
`
    const configContents = "user-zellij-config\n"
    await Promise.all([
      mkdir(bin, { recursive: true }),
      mkdir(configDirectory, { recursive: true }),
      mkdir(join(root, "active"), { recursive: true }),
    ])
    await Promise.all([
      writeFile(profile, profileContents, { mode: 0o600 }),
      writeFile(zellij, zellijContents, { mode: 0o700 }),
      writeFile(config, configContents, { mode: 0o600 }),
      writeFile(
        runtime,
        `#!/bin/sh
set -eu
socket=
while [ "$#" -gt 0 ]; do
  if [ "$1" = --socket-path ]; then socket=$2; shift 2; continue; fi
  shift
done
resolved=$(command -v zellij || true)
configured=$(printenv ZELLIJ_CONFIG_FILE 2>/dev/null || true)
sentinel=$(printenv TEND_LOGIN_SENTINEL 2>/dev/null || true)
probe=$(zellij --version 2>/dev/null || true)
printf 'pid=%s\nhome=%s\nsentinel=%s\nzellij=%s\nconfig=%s\nprobe=%s\n' "$$" "$HOME" "$sentinel" "$resolved" "$configured" "$probe" > "$socket.evidence"
`,
        { mode: 0o700 },
      ),
      writeFile(bundle, "daemon", { mode: 0o600 }),
    ])
    await Promise.all([chmod(zellij, 0o700), chmod(runtime, 0o700)])
    const snapshotUserSetup = async () => ({
      directories: await Promise.all(
        [
          home,
          join(home, ".local"),
          bin,
          join(home, ".config"),
          configDirectory,
        ].map(async (directory) => (await readdir(directory)).sort()),
      ),
      files: await Promise.all(
        [profile, zellij, config].map(async (path) => ({
          contents: await readFile(path, "utf8"),
          mode: (await stat(path)).mode & 0o777,
        })),
      ),
    })
    const userSetupBefore = await snapshotUserSetup()

    try {
      const remoteEnvironment = {
        HOME: home,
        LOGNAME: "tend-test",
        PATH: "/usr/bin:/bin",
        SHELL: "/bin/sh",
        USER: "tend-test",
      }
      let startReturned = false
      let launcherPid = ""
      const fake = fakeConnection((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return result(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return result(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return result(0, "1000\n")
        }
        if (argv[0] === "curl") {
          return startReturned ? result(0, health()) : result(7)
        }
        if (argv[3] === "tend-start") {
          const launched = Bun.spawnSync([...argv], {
            env: remoteEnvironment,
            stdout: "pipe",
            stderr: "pipe",
          })
          const stdout = new TextDecoder().decode(launched.stdout)
          expect(stdout).toMatch(/^[1-9][0-9]{0,9}\n$/)
          launcherPid = stdout.slice(0, -1)
          startReturned = launched.exitCode === 0
          return result(
            launched.exitCode,
            stdout,
            new TextDecoder().decode(launched.stderr),
          )
        }
        return result(0)
      })
      const provisioner = createRemoteDaemonProvisioner({
        ...options(fake.connection, async () => new Uint8Array([1])),
        remoteRoot: root,
        sleep: (milliseconds) => Bun.sleep(Math.min(milliseconds, 10)),
      })

      await provisioner.ensure()

      for (
        let attempt = 0;
        attempt < 100 && !existsSync(evidence);
        attempt += 1
      ) {
        await Bun.sleep(10)
      }

      expect(await readFile(evidence, "utf8")).toBe(
        `pid=${launcherPid}\nhome=${home}\nsentinel=login-environment-loaded\nzellij=${zellij}\nconfig=${config}\nprobe=user-zellij-config:login-environment-loaded\n`,
      )
      expect(await snapshotUserSetup()).toEqual(userSetupBefore)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a mismatched Tend is replaced only through exact owner, active-pair, and argv identity", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        const alreadyRetired = fake.calls.some((call) =>
          call.argv[2]?.includes("/proc/$pid/exe"),
        )
        return result(0, health(alreadyRetired ? "0.1.7" : "0.1.6"))
      }
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([42])),
    )

    await provisioner.ensure()

    const retire = fake.calls.find((call) =>
      call.argv[2]?.includes("/proc/$pid/exe"),
    )
    expect(retire?.argv[2]).toContain(
      '^{"version":1,"pid":\\([1-9][0-9]*\\),"uid":\\([0-9][0-9]*\\)}$',
    )
    expect(retire?.argv[2]).toContain('readlink "/proc/$pid/exe"')
    expect(retire?.argv[2]).toContain('cmp -s - "/proc/$pid/cmdline"')
    expect(retire?.argv[2]).toContain('[ ! -L "$bundle" ]')
    expect(retire?.argv[2]).toContain(`[ "$(stat -c %s "$1")" -le 128 ]`)
    expect(retire?.argv[2]).toContain('kill -TERM "$pid"')
    expect(retire?.argv[2]).toContain(`kill -KILL "$pid"
  attempt=0
  while process_is_exact && [ "$attempt" -lt 10 ]`)
    expect(retire?.argv[2]).toContain(`if process_is_exact; then exit 1; fi`)
    expect(retire?.argv.slice(3)).toEqual([
      "tend-retire",
      "/tmp/tend-daemon-1000/tend.sock.lock",
      "/tmp/tend-daemon-1000/active/runtime",
      "/tmp/tend-daemon-1000/active/daemon.mjs",
      "/tmp/tend-daemon-1000/tend.sock",
      "/tmp/tend-daemon-1000/contexts",
      "brian@dev.internal",
      "1000",
    ])
  })

  test("a same-runtime Tend upgrade transfers only the new daemon bundle", async () => {
    const runtimeArchive = Bun.gzipSync(new Uint8Array([1, 2, 3]))
    const daemonBundle = new TextEncoder().encode("new daemon bundle")
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        const retired = fake.calls.some(
          (call) => call.argv[3] === "tend-retire",
        )
        return result(0, health(retired ? "0.1.7" : "0.1.6"))
      }
      if (argv[3] === "tend-artifact-state") {
        return argv[5]?.endsWith("/runtime") ? result(0) : result(2)
      }
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([0])),
      readRuntimeArchive: async () => runtimeArchive,
      readDaemonBundle: async () => daemonBundle,
    })

    await provisioner.ensure()

    const uploads = fake.calls.filter(
      (call) => call.stdin instanceof Uint8Array,
    )
    expect(uploads).toHaveLength(1)
    expect(uploads[0]?.argv[3]).toBe("tend-upload-bundle")
    expect(uploads[0]?.stdin).toEqual(daemonBundle)
  })

  test("a repeat ensure transfers neither cached artifact", async () => {
    let running = false
    let runtimeReads = 0
    let bundleReads = 0
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return running ? result(0, health()) : result(7)
      if (argv[0] === "test") return result(1)
      if (argv[3] === "tend-artifact-state") return result(2)
      if (argv[3] === "tend-start") running = true
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      readRuntimeArchive: async () => {
        runtimeReads += 1
        return Bun.gzipSync(new Uint8Array([1]))
      },
      readDaemonBundle: async () => {
        bundleReads += 1
        return new TextEncoder().encode("daemon")
      },
    })

    await provisioner.ensure()
    await provisioner.ensure()

    expect(runtimeReads).toBe(1)
    expect(bundleReads).toBe(1)
    expect(
      fake.calls.filter((call) => call.stdin instanceof Uint8Array),
    ).toHaveLength(2)
  })

  test("a corrupt, symlinked, wrong-owner, or wrong-digest cache entry fails closed", async () => {
    for (const ambiguousArtifact of ["runtime", "bundle"] as const) {
      const fake = fakeConnection((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
        if (argv[0] === "uname" && argv[1] === "-m")
          return result(0, "x86_64\n")
        if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
        if (argv[3] === "tend-prepare") return result(0)
        if (argv[0] === "curl") return result(0, health("0.1.6"))
        if (argv[3] === "tend-artifact-state") {
          const isRuntime = argv[5]?.endsWith("/runtime")
          if ((ambiguousArtifact === "runtime") === isRuntime) return result(1)
          return result(0)
        }
        throw new Error(`mutation reached: ${argv.join(" ")}`)
      })
      const provisioner = createRemoteDaemonProvisioner(
        options(fake.connection, async () => new Uint8Array([1])),
      )

      await expect(provisioner.ensure()).rejects.toThrow(
        'The machine "brian@dev.internal" is unreachable.',
      )
      const probe = fake.calls.find(
        (call) =>
          call.argv[3] === "tend-artifact-state" &&
          (call.argv[5]?.endsWith("/runtime") ?? false) ===
            (ambiguousArtifact === "runtime"),
      )
      expect(probe?.argv[2]).toContain('[ ! -L "$1" ]')
      expect(probe?.argv[2]).toContain("stat -c %u")
      expect(probe?.argv[2]).toContain("sha256sum")
      expect(fake.calls.some((call) => call.stdin !== undefined)).toBe(false)
      expect(fake.calls.some((call) => call.argv[3] === "tend-retire")).toBe(
        false,
      )
    }
  })

  test("an existing ambiguous socket is never overwritten or signalled", async () => {
    let binaryRead = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-prepare") return result(0)
      if (argv[0] === "curl") return result(0, "not Tend")
      throw new Error(`mutating command reached: ${argv.join(" ")}`)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => {
        binaryRead = true
        return new Uint8Array([1])
      }),
    )

    await expect(provisioner.ensure()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(binaryRead).toBe(false)
    expect(fake.forwards).toEqual([])
  })

  test("a non-linux-x64 target is refused before artifact or filesystem work", async () => {
    let binaryRead = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Darwin\n")
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => {
        binaryRead = true
        return new Uint8Array([1])
      }),
    )

    await expect(provisioner.ensure()).rejects.toThrow(
      'The machine "brian@dev.internal" does not support Tend\'s Linux/x64 runtime.',
    )
    expect(binaryRead).toBe(false)
    expect(fake.calls).toHaveLength(1)
  })

  test("concurrent contexts share one provision transaction", async () => {
    let binaryReads = 0
    let started = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        return started ? result(0, health()) : result(7)
      }
      if (argv[0] === "test") return result(1)
      if (argv[3] === "tend-start") started = true
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => {
        binaryReads += 1
        return new Uint8Array([1])
      }),
    )

    const [first, second] = await Promise.all([
      provisioner.ensure(),
      provisioner.ensure(),
    ])
    expect(first).toEqual(second)
    expect(binaryReads).toBe(1)
    expect(fake.forwards).toHaveLength(1)
  })

  test("a later ensure re-probes and restores a daemon that died after the channel was cached", async () => {
    let phase: "healthy" | "missing" | "started" = "healthy"
    let binaryReads = 0
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        if (phase === "healthy" || phase === "started")
          return result(0, health())
        return result(7)
      }
      if (argv[0] === "test") return result(1)
      if (argv[2]?.includes("nohup")) phase = "started"
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => {
        binaryReads += 1
        return new Uint8Array([1])
      }),
    )
    await provisioner.ensure()
    phase = "missing"

    await provisioner.ensure()

    expect(binaryReads).toBe(1)
    expect(String(phase)).toBe("started")
  })
})
