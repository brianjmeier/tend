import { expect, test } from "bun:test"

import { mainThreadCpuMs } from "./main-thread-cpu"

const SPIN_MS = 600

test("the main thread's CPU leaves out time a worker thread spends spinning", async () => {
  const mainMs = (): number => mainThreadCpuMs(process)() ?? Number.NaN
  const processMs = (): number => mainThreadCpuMs({ cpuUsage: () => process.cpuUsage() })() ?? Number.NaN
  const mainBefore = mainMs()
  const processBefore = processMs()
  const worker = new Worker(URL.createObjectURL(new Blob([`const cpu = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1000 }; const until = cpu() + ${String(SPIN_MS)}; while (cpu() < until) {} postMessage("done")`], { type: "application/javascript" })))
  await new Promise((resolve) => { worker.onmessage = resolve })
  worker.terminate()
  expect(processMs() - processBefore).toBeGreaterThan(SPIN_MS / 2)
  expect(mainMs() - mainBefore).toBeLessThan(SPIN_MS / 3)
}, 30_000)

test("a runtime without a per-thread reading falls back to the whole process", () => {
  const read = mainThreadCpuMs({ cpuUsage: () => ({ user: 4_000, system: 1_000 }) })
  expect(read()).toBe(5)
})

test("a runtime with a per-thread reading uses it", () => {
  const read = mainThreadCpuMs({ cpuUsage: () => ({ user: 9_000_000, system: 0 }), threadCpuUsage: () => ({ user: 2_000, system: 500 }) })
  expect(read()).toBe(2.5)
})
