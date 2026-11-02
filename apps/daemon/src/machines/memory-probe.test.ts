import { describe, expect, test } from "bun:test"

import { cgroupOfProc, eventsOfMemoryEvents, processesOfPs, serviceOfCgroup, readingOfMeminfo, readingOfMemoryLevel, residentOfPs, residentOfStatus } from "./memory-probe"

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
