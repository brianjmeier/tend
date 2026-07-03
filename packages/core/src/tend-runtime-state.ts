// Shared scheduler runtime state extracted from contexts.ts (milestone P3).
//
// Owns the module-level mutable scheduler timer registry so the timer-lifecycle
// scheduler functions can be threaded through a shared module instead of closing
// over an contexts.ts-local singleton. This is the first of the three scheduler
// singletons to move; rpcProcesses and currentPi remain in contexts.ts because
// they are entangled with session/RPC materialization beyond the scheduler.
//
// schedulerTimers maps monitorId -> the live setTimeout handle for that monitor's
// next scheduled tick (or its circuit-reopen probe). There is at most one live
// timer per monitor at a time; callers clear the prior handle before arming a new
// one, and clear+delete on stop/circuit-trip/GC/shutdown.

export const schedulerTimers = new Map<string, ReturnType<typeof globalThis.setTimeout>>();
