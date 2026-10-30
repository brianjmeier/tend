import type { Timers } from "../../packages/protocol/src/timers"

export type PrivateLaunch = { executable: string; args: string[]; cwd?: string; env: Record<string, string> }
export type GuardianCommand = { kind: "spawn"; launch: PrivateLaunch } | { kind: "stop" } | { kind: "finish" }
export type GuardianChild = { pid: number; exited: Promise<number> }
export type GuardianPorts = {
  groupId: number
  cooperative: boolean
  graceMs: number
  finish(): void
  signals: { send(pgid: number, signal: NodeJS.Signals): void }
  timers: Timers
  spawn(launch: PrivateLaunch): GuardianChild
  send(event: Record<string, unknown>): void
  recordExit(pid: number, code: number): void
}

export const createPrivateGuardian = (ports: GuardianPorts) => {
  let child: GuardianChild | null = null
  let stopping = false
  let targetExited = false
  let admissionClosed = false
  let deadline: unknown
  const killGroup = (): void => {
    if (deadline !== undefined) ports.timers.clearTimeout(deadline)
    try { ports.signals.send(ports.groupId, "SIGKILL") }
    catch (error) { ports.send({ event: "cleanup-failed", reason: String(error) }) }
  }
  const stop = (): void => {
    if (child === null) { killGroup(); return }
    if (stopping) return
    stopping = true
    if (ports.cooperative) { deadline = ports.timers.setTimeout(killGroup, ports.graceMs); return }
    try { ports.signals.send(ports.groupId, "SIGTERM") }
    catch (error) { stopping = false; ports.send({ event: "cleanup-failed", reason: String(error) }); return }
    deadline = ports.timers.setTimeout(killGroup, ports.graceMs)
  }
  return {
    handle(command: GuardianCommand): void {
      if (command.kind === "stop") { admissionClosed = true; stop(); return }
      if (command.kind === "finish") {
        if (!ports.cooperative || !stopping || !targetExited) { ports.send({ event: "cleanup-failed", reason: "Fixture guardian cannot finish before its controlled child." }); return }
        if (deadline !== undefined) ports.timers.clearTimeout(deadline)
        ports.finish()
        return
      }
      if (admissionClosed) { ports.send({ event: "cleanup-failed", reason: "The guardian stopped accepting launches." }); return }
      if (child !== null) { ports.send({ event: "cleanup-failed", reason: "The guardian already owns a launch." }); return }
      child = ports.spawn(command.launch)
      ports.send({ event: "ready", pid: child.pid })
      void child.exited.then((code) => {
        targetExited = true
        ports.recordExit(child!.pid, code)
        ports.send({ event: "target-exited", code })
        if (!ports.cooperative) killGroup()
      }, (error) => { ports.send({ event: "cleanup-failed", reason: String(error) }); killGroup() })
    },
    closed: () => { admissionClosed = true; stop() },
    failed(error: unknown): void { admissionClosed = true; ports.send({ event: "cleanup-failed", reason: String(error) }); killGroup() },
  }
}
