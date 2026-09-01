import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  createRemoteUserServicePlan,
  remoteUserServiceInstallCommand,
} from "./remote-user-service"

const run = async (
  argv: readonly string[],
  stdin: string,
): Promise<{ exitCode: number; stdout: string; stderr: string }> => {
  const inputDirectory = await mkdtemp(join(tmpdir(), "tend-service-stdin-"))
  const inputPath = join(inputDirectory, "unit")
  try {
    await writeFile(inputPath, stdin)
    const child = spawnSync(
      "sh",
      [
        "-c",
        'input=$1; shift; exec "$@" < "$input"',
        "tend-service-test-input",
        inputPath,
        ...argv,
      ],
      { encoding: "utf8" },
    )
    if (child.error !== undefined) throw child.error
    return {
      exitCode: child.status ?? 1,
      stdout: child.stdout,
      stderr: child.stderr,
    }
  } finally {
    await rm(inputDirectory, { recursive: true, force: true })
  }
}

describe("remote systemd-user service plan", () => {
  test("one persistent daemon identity renders one exact restartable user unit", () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@dev.internal",
    })

    expect(plan.daemon.root).toBe(
      "/home/brian/.local/share/dev.michiadas.tend",
    )
    expect(plan.daemon.socket.path).toBe(
      "/tmp/tend-daemon-1000/tend.sock",
    )
    expect(plan.service).toEqual({
      unitName: "dev.michiadas.tend.daemon.service",
      unitDirectory: "/home/brian/.config/systemd/user",
      unitPath:
        "/home/brian/.config/systemd/user/dev.michiadas.tend.daemon.service",
      unitText: `[Unit]
Description=Tend remote daemon
StartLimitIntervalSec=0
ConditionPathExists="/home/brian/.local/share/dev.michiadas.tend/state-migration-v1.receipt"

[Service]
Type=simple
ExecStartPre="sh" "-c" "set -eu; runtime=$1; uid=$2; if [ ! -e \\"$runtime\\" ] && [ ! -L \\"$runtime\\" ]; then umask 077; mkdir -- \\"$runtime\\"; fi; [ -d \\"$runtime\\" ]; [ ! -L \\"$runtime\\" ]; [ \\"$(stat -c %%u \\"$runtime\\")\\" = \\"$uid\\" ]; [ \\"$(stat -c %%a \\"$runtime\\")\\" = 700 ]" "tend-user-service-runtime" "/tmp/tend-daemon-1000" "1000"
ExecStart="/bin/sh" "-lc" "exec \\"$@\\"" "tend-user-command" "/home/brian/.local/share/dev.michiadas.tend/active/runtime" "/home/brian/.local/share/dev.michiadas.tend/active/daemon.mjs" "--socket-path" "/tmp/tend-daemon-1000/tend.sock" "--state-directory" "/home/brian/.local/share/dev.michiadas.tend/state" "--contexts-directory" "/home/brian/.local/share/dev.michiadas.tend/state/contexts" "--machine-id" "brian@dev.internal" "--artifact-manifest-path" "/home/brian/.local/share/dev.michiadas.tend/active/manifest"
WorkingDirectory="/home/brian"
Restart=always
RestartSec=2s
TimeoutStopSec=15s
KillMode=process
UMask=0077

[Install]
WantedBy=default.target
`,
      runtimePreparation: [
        "sh",
        "-c",
        'set -eu; runtime=$1; uid=$2; if [ ! -e "$runtime" ] && [ ! -L "$runtime" ]; then umask 077; mkdir -- "$runtime"; fi; [ -d "$runtime" ]; [ ! -L "$runtime" ]; [ "$(stat -c %u "$runtime")" = "$uid" ]; [ "$(stat -c %a "$runtime")" = 700 ]',
        "tend-user-service-runtime",
        "/tmp/tend-daemon-1000",
        "1000",
      ],
      migrationReceiptPath:
        "/home/brian/.local/share/dev.michiadas.tend/state-migration-v1.receipt",
    })
  })

  test("lifecycle commands address only the exact user manager and unit", () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })

    expect(plan.preflight).toEqual({
      linger: [
        "loginctl",
        "show-user",
        "1000",
        "--property=Linger",
        "--value",
      ],
      manager: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "show-environment",
      ],
    })
    expect(plan.lifecycle).toEqual({
      daemonReload: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--no-ask-password",
        "daemon-reload",
      ],
      enable: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--no-ask-password",
        "enable",
        "/srv/tend-user/.config/systemd/user/dev.michiadas.tend.daemon.service",
      ],
      isEnabled: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--quiet",
        "is-enabled",
        "dev.michiadas.tend.daemon.service",
      ],
      fragmentPath: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "show",
        "dev.michiadas.tend.daemon.service",
        "--property=FragmentPath",
        "--value",
      ],
      dropInPaths: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "show",
        "dev.michiadas.tend.daemon.service",
        "--property=DropInPaths",
        "--value",
      ],
      activeState: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "show",
        "dev.michiadas.tend.daemon.service",
        "--property=ActiveState",
        "--value",
      ],
      mainPid: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "show",
        "dev.michiadas.tend.daemon.service",
        "--property=MainPID",
        "--value",
      ],
      start: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--no-ask-password",
        "start",
        "dev.michiadas.tend.daemon.service",
      ],
      restart: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--no-ask-password",
        "restart",
        "dev.michiadas.tend.daemon.service",
      ],
      stop: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--no-ask-password",
        "stop",
        "dev.michiadas.tend.daemon.service",
      ],
    })
  })

  test("unsafe homes are refused and percent in a valid machine id is literal", () => {
    for (const remoteHome of [
      "",
      "relative/home",
      "/home/../root",
      "/home/brian\nother",
      `/home/${"x".repeat(65)}`,
    ]) {
      expect(() =>
        createRemoteUserServicePlan({
          remoteUid: "1000",
          remoteHome,
          machineId: "brian@dev.internal",
        }),
      ).toThrow("The remote user service plan was refused.")
    }

    const scoped = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@fe80::1%eth0",
    })
    expect(scoped.service.unitText).toContain(
      '"--machine-id" "brian@fe80::1%%eth0"',
    )
    expect(scoped.daemon.process.argv).toContain("brian@fe80::1%eth0")
  })

  test("installation publishes exact private bytes once and leaves foreign paths inert", async () => {
    const remoteHome = await mkdtemp(join(tmpdir(), "tend-service-home-"))
    const foreignHome = await mkdtemp(join(tmpdir(), "tend-service-foreign-"))
    const linkedHome = await mkdtemp(join(tmpdir(), "tend-service-linked-"))
    const occupiedHome = await mkdtemp(
      join(tmpdir(), "tend-service-occupied-"),
    )
    const target = join(linkedHome, "foreign-target")
    const uid = String((await stat(remoteHome)).uid)

    try {
      const plan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome,
        machineId: "brian@dev.internal",
      })
      const install = remoteUserServiceInstallCommand(plan, "a".repeat(32))

      await expect(run(install, plan.service.unitText)).resolves.toEqual({
        exitCode: 0,
        stdout: "",
        stderr: "",
      })
      const first = await stat(plan.service.unitPath)
      expect({
        body: await readFile(plan.service.unitPath, "utf8"),
        mode: first.mode & 0o777,
        uid: first.uid,
        nlink: first.nlink,
      }).toEqual({
        body: plan.service.unitText,
        mode: 0o600,
        uid: Number(uid),
        nlink: 1,
      })

      await expect(
        run(
          remoteUserServiceInstallCommand(plan, "b".repeat(32)),
          plan.service.unitText,
        ),
      ).resolves.toEqual({ exitCode: 0, stdout: "", stderr: "" })
      expect((await stat(plan.service.unitPath)).ino).toBe(first.ino)

      const foreignPlan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome: foreignHome,
        machineId: "brian@dev.internal",
      })
      await mkdir(foreignPlan.service.unitDirectory, { recursive: true })
      await writeFile(foreignPlan.service.unitPath, "foreign\n", { mode: 0o600 })
      await expect(
        run(
          remoteUserServiceInstallCommand(foreignPlan, "c".repeat(32)),
          foreignPlan.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect(await readFile(foreignPlan.service.unitPath, "utf8")).toBe(
        "foreign\n",
      )

      const linkedPlan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome: linkedHome,
        machineId: "brian@dev.internal",
      })
      await mkdir(linkedPlan.service.unitDirectory, { recursive: true })
      await writeFile(target, "target\n", { mode: 0o600 })
      await symlink(target, linkedPlan.service.unitPath)
      await expect(
        run(
          remoteUserServiceInstallCommand(linkedPlan, "d".repeat(32)),
          linkedPlan.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect(await readFile(target, "utf8")).toBe("target\n")

      const occupiedPlan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome: occupiedHome,
        machineId: "brian@dev.internal",
      })
      const occupiedToken = "e".repeat(32)
      const occupiedStage = `${occupiedPlan.service.unitPath}.incoming-${occupiedToken}`
      const occupiedTarget = join(occupiedHome, "occupied-target")
      await mkdir(occupiedPlan.service.unitDirectory, { recursive: true })
      await writeFile(occupiedTarget, "occupied\n", { mode: 0o600 })
      await symlink(occupiedTarget, occupiedStage)
      await expect(
        run(
          remoteUserServiceInstallCommand(occupiedPlan, occupiedToken),
          occupiedPlan.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect((await lstat(occupiedStage)).isSymbolicLink()).toBe(true)
      expect(await readFile(occupiedTarget, "utf8")).toBe("occupied\n")
    } finally {
      await rm(remoteHome, { recursive: true, force: true })
      await rm(foreignHome, { recursive: true, force: true })
      await rm(linkedHome, { recursive: true, force: true })
      await rm(occupiedHome, { recursive: true, force: true })
    }
  })
})
