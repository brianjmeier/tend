import { describe, expect, test } from "bun:test"

import { cgroupOfProc, cpuPressureOf, eventsOfMemoryEvents, processesOfPs, procsOf, scopeUnitsOf, usageOfCpuStat, serviceOfCgroup, readingOfMeminfo, readingOfMemoryLevel, residentOfPs, residentOfStatus } from "./memory-probe"

describe("reading a machine's memory", () => {
  test("Linux: what the kernel says new work can have without swapping", () => {
    const meminfo = "MemTotal:       32857332 kB\nMemFree:        12893480 kB\nMemAvailable:   20384648 kB\nBuffers:          123 kB\n"
    expect(readingOfMeminfo(meminfo)).toEqual({ totalBytes: 32857332 * 1024, availableBytes: 20384648 * 1024 })
  })

  test("Linux: a meminfo without MemAvailable is refused, not guessed", () => {
    expect(() => readingOfMeminfo("MemTotal: 1 kB\n")).toThrow("/proc/meminfo has no MemAvailable.")
  })

  test("macOS: the system-wide free percentage of the machine", () => {
    expect(readingOfMemoryLevel("38\n", 48 * 1024 ** 3)).toEqual({ totalBytes: 48 * 1024 ** 3, availableBytes: Math.floor(48 * 1024 ** 3 * 0.38) })
  })

  test("macOS: a level that is not a percentage is refused", () => {
    expect(() => readingOfMemoryLevel("high", 1)).toThrow('kern.memorystatus_level read "high", not a percentage.')
  })

  test("Linux: a process's resident memory is its VmRSS", () => {
    expect(residentOfStatus("Name:\tpi\nVmRSS:\t  276480 kB\nThreads:\t9\n")).toBe(276480 * 1024)
    expect(residentOfStatus("Name:\tpi\n")).toBeNull()
  })

  test("macOS: a process's resident memory is ps's rss, and a gone process reads nothing", () => {
    expect(residentOfPs(" 276480\n")).toBe(276480 * 1024)
    expect(residentOfPs("")).toBeNull()
  })
})

describe("reading what sessions hold on Linux", () => {
  test("a process's cgroup is its unified line", () => {
    expect(cgroupOfProc("0::/user.slice/user-1000.slice/user@1000.service/app.slice/tend-sess-a-1.scope\n")).toBe("/user.slice/user-1000.slice/user@1000.service/app.slice/tend-sess-a-1.scope")
    expect(cgroupOfProc("1:name=systemd:/\n")).toBeNull()
  })

  test("the daemon's own user service is the last part of its cgroup", () => {
    expect(serviceOfCgroup("/user.slice/user-1000.slice/user@1000.service/app.slice/dev.michiadas.tend.daemon.service")).toBe("dev.michiadas.tend.daemon.service")
    expect(serviceOfCgroup("/user.slice/user-1000.slice/session-3.scope")).toBeNull()
    expect(serviceOfCgroup(null)).toBeNull()
  })

  test("a scope's memory events count its OOM kills and its throttling", () => {
    expect(eventsOfMemoryEvents("low 0\nhigh 12\nmax 3\noom 1\noom_kill 1\noom_group_kill 0\n")).toEqual({ oomKills: 1, high: 12 })
  })

  test("ps rows name each process's session scope", () => {
    const rows = processesOfPs([
      "  101  215040 0::/user.slice/user-1000.slice/user@1000.service/app.slice/tend-sess-a-1.scope claude",
      "  140 3145728 0::/user.slice/user-1000.slice/user@1000.service/app.slice/tend-sess-a-1.scope bun",
      "    7 1363148 0::/user.slice/user-1000.slice/user@1000.service/dev.michiadas.tend.daemon.service runtime",
      "  900     512 - Web Content",
    ].join("\n"))
    expect(rows).toEqual([
      { pid: 101, residentBytes: 215040 * 1024, command: "claude", unit: "tend-sess-a-1.scope" },
      { pid: 140, residentBytes: 3145728 * 1024, command: "bun", unit: "tend-sess-a-1.scope" },
      { pid: 7, residentBytes: 1363148 * 1024, command: "runtime", unit: null },
      { pid: 900, residentBytes: 512 * 1024, command: "Web Content", unit: null },
    ])
  })
})

describe("reading CPU and session scopes on Linux", () => {
  test("CPU pressure is the share of the last minute some task waited for a CPU", () => {
    expect(cpuPressureOf("some avg10=81.20 avg60=66.04 avg300=40.00 total=123\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n")).toBe(66.04)
    expect(() => cpuPressureOf("full avg10=0.00\n")).toThrow("/proc/pressure/cpu has no some avg60.")
  })

  test("a scope's CPU is cpu.stat's usage in microseconds", () => {
    expect(usageOfCpuStat("usage_usec 154344000\nuser_usec 1\nsystem_usec 2\n")).toBe(154344000)
    expect(usageOfCpuStat("user_usec 1\n")).toBeNull()
  })

  test("the session scopes systemd has loaded are named by list-units", () => {
    expect(scopeUnitsOf("tend-sess-a-1.scope loaded active running tend-sess-a-1.scope\ntend-sess-b-2.scope loaded active abandoned x\n\n")).toEqual(["tend-sess-a-1.scope", "tend-sess-b-2.scope"])
  })

  test("a scope holds the processes its cgroup.procs lists", () => {
    expect(procsOf("101\n140\n")).toBe(2)
    expect(procsOf("")).toBe(0)
  })
})
