import { describe, expect, test } from "bun:test"

import { createRemoteDaemonPlan } from "./remote-daemon-plan"

describe("remote daemon plan", () => {
  test("one canonical identity supplies every fixed path and launch argument", () => {
    expect(createRemoteDaemonPlan({
      remoteUid: "1000",
      machineId: "brian@dev.internal",
    })).toEqual({
      root: "/tmp/tend-daemon-1000",
      stateDirectory: "/tmp/tend-daemon-1000",
      runtimeDirectory: "/tmp/tend-daemon-1000",
      socket: {
        path: "/tmp/tend-daemon-1000/tend.sock",
        lockPath: "/tmp/tend-daemon-1000/tend.sock.lock",
      },
      stationsPath: "/tmp/tend-daemon-1000/hosted-stations",
      machineEndpoint: {
        credentialPath:
          "/tmp/tend-daemon-1000/machine-endpoint-v1.json",
      },
      provision: {
        gatePath: "/tmp/tend-daemon-1000/provision.gate",
        lockPath: "/tmp/tend-daemon-1000/provision.lock",
      },
      artifactsPath: "/tmp/tend-daemon-1000/artifacts",
      active: {
        directory: "/tmp/tend-daemon-1000/active",
        runtimePath: "/tmp/tend-daemon-1000/active/runtime",
        bundlePath: "/tmp/tend-daemon-1000/active/daemon.mjs",
        manifestPath: "/tmp/tend-daemon-1000/active/manifest",
      },
      process: {
        executable: "/tmp/tend-daemon-1000/active/runtime",
        environment: "user-login",
        argv: [
          "/tmp/tend-daemon-1000/active/runtime",
          "/tmp/tend-daemon-1000/active/daemon.mjs",
          "--socket-path",
          "/tmp/tend-daemon-1000/tend.sock",
          "--stations-directory",
          "/tmp/tend-daemon-1000/hosted-stations",
          "--machine-id",
          "brian@dev.internal",
          "--artifact-manifest-path",
          "/tmp/tend-daemon-1000/active/manifest",
        ],
        launcherArgv: [
          "/bin/sh",
          "-lc",
          "exec \"$@\"",
          "tend-user-command",
          "/tmp/tend-daemon-1000/active/runtime",
          "/tmp/tend-daemon-1000/active/daemon.mjs",
          "--socket-path",
          "/tmp/tend-daemon-1000/tend.sock",
          "--stations-directory",
          "/tmp/tend-daemon-1000/hosted-stations",
          "--machine-id",
          "brian@dev.internal",
          "--artifact-manifest-path",
          "/tmp/tend-daemon-1000/active/manifest",
        ],
      },
    })
  })

  test("a bounded override changes the whole layout without changing its shape", () => {
    const plan = createRemoteDaemonPlan({
      remoteUid: "501",
      machineId: "brian@dev.internal",
      remoteRoot: "/tmp/tend-smoke-a1",
    })

    expect(plan.root).toBe("/tmp/tend-smoke-a1")
    expect(plan.socket.path).toBe("/tmp/tend-smoke-a1/tend.sock")
    expect(plan.active.runtimePath).toBe("/tmp/tend-smoke-a1/active/runtime")
    expect(plan.process.argv).toContain("brian@dev.internal")
    expect(plan.process.argv.every((word) => !word.includes("tend-daemon-501")))
      .toBe(true)
  })

  test("a persistent plan separates durable state from the stable runtime endpoint", () => {
    const plan = createRemoteDaemonPlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@dev.internal",
    })

    expect({
      installation: plan.root,
      state: plan.stateDirectory,
      runtime: plan.runtimeDirectory,
      socket: plan.socket.path,
      stations: plan.stationsPath,
      credential: plan.machineEndpoint.credentialPath,
    }).toEqual({
      installation: "/home/brian/.local/share/dev.michiadas.tend",
      state: "/home/brian/.local/share/dev.michiadas.tend/state",
      runtime: "/tmp/tend-daemon-1000",
      socket: "/tmp/tend-daemon-1000/tend.sock",
      stations:
        "/home/brian/.local/share/dev.michiadas.tend/state/hosted-stations",
      credential:
        "/home/brian/.local/share/dev.michiadas.tend/state/machine-endpoint-v1.json",
    })
    expect(plan.process.argv).toEqual([
      "/home/brian/.local/share/dev.michiadas.tend/active/runtime",
      "/home/brian/.local/share/dev.michiadas.tend/active/daemon.mjs",
      "--socket-path",
      "/tmp/tend-daemon-1000/tend.sock",
      "--state-directory",
      "/home/brian/.local/share/dev.michiadas.tend/state",
      "--stations-directory",
      "/home/brian/.local/share/dev.michiadas.tend/state/hosted-stations",
      "--machine-id",
      "brian@dev.internal",
      "--artifact-manifest-path",
      "/home/brian/.local/share/dev.michiadas.tend/active/manifest",
    ])
  })

  test("invalid identity or root input is refused before a plan exists", () => {
    for (const input of [
      { remoteUid: "01", machineId: "brian@dev.internal" },
      { remoteUid: "10000000000", machineId: "brian@dev.internal" },
      { remoteUid: "1000", machineId: "" },
      { remoteUid: "1000", machineId: "dev-brian" },
      { remoteUid: "1000", machineId: "dev\nbrian" },
      {
        remoteUid: "1000",
        machineId: "brian@dev.internal",
        remoteRoot: "/tmp/tend-../escape",
      },
      {
        remoteUid: "1000",
        machineId: "brian@dev.internal",
        remoteRoot: "/home/brian/.tend",
      },
      {
        remoteUid: "1000",
        machineId: "brian@dev.internal",
        remoteRoot: "/home/brian/.local/share/dev.michiadas.tend",
      },
      {
        remoteUid: "1000",
        machineId: "brian@dev.internal",
        remoteRoot: "/tmp/tend-smoke-a1",
        remoteHome: "/home/brian",
      },
    ]) {
      expect(() => createRemoteDaemonPlan(input)).toThrow(
        "The remote daemon plan was refused.",
      )
    }
  })
})
