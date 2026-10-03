export const busyLoopSource = (run: number) => `for (;;) { try { process.kill(${run}, 0) } catch { process.exit(0) } }`

export const spawnBusyLoop = (run: number) =>
  Bun.spawn([process.execPath, "-e", busyLoopSource(run)], { stdin: "ignore", stdout: "ignore", stderr: "ignore" })

export const holdWhileParentLives = () => {
  const parent = process.ppid
  setInterval(() => { if (process.ppid !== parent) process.exit(0) }, 100)
}
