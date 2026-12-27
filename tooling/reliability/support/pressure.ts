import assert from "node:assert/strict";
// A timed-out trial drains its own children. Wait before the next launch
// instead of adding a process tree while macOS is already reclaiming memory.
export async function waitForMemory(agents = 0) {
  const deadline = performance.now() + 90_000;
  let waiting = false;
  for (;;) {
    const status = Bun.spawnSync([
      "/usr/sbin/sysctl",
      "-n",
      "kern.memorystatus_vm_pressure_level",
    ]);
    assert(status.success, "Cannot read macOS memory pressure");
    const pressure = Number(status.stdout.toString());
    // Small probes use at most three stand-ins. Every size waits at critical pressure.
    if (pressure === 1 || (pressure === 2 && agents > 0 && agents <= 3))
      return pressure;
    if (!waiting) console.error("Waiting for memory pressure to subside");
    waiting = true;
    assert(performance.now() < deadline, "Memory pressure remained elevated");
    await Bun.sleep(2_000);
  }
}
