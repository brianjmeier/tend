export type Goal = {
  selector: string
  kind: "exists" | "absent" | "text" | "value" | "attribute" | "count"
  value?: string
  attribute?: string
  count?: number
  alternatives?: Goal[]
}

export type Sample = {
  id: string
  event: string
  inputDelayMs: number
  feedbackMs: number
  nextFrameMs: number
  handlerToFeedbackMs: number
  reactMs: number | null
}

type Pending = {
  id: string
  event: string
  target: string
  goal: Goal
  start?: number
  capture?: number
  feedback?: number
  commits: number[]
}

export function installInteractionProbe() {
  let pending: Pending | null = null
  const samples: Sample[] = []
  const longTasks: unknown[] = []
  const eventTimings: unknown[] = []
  const matches = (goal: Goal): boolean => {
    if (goal.alternatives?.some(matches)) return true
    const nodes = document.querySelectorAll(goal.selector)
    const node = nodes[0]
    if (goal.kind === "count") return nodes.length === goal.count
    if (goal.kind === "absent") return nodes.length === 0
    if (!node) return false
    if (goal.kind === "exists") return true
    if (goal.kind === "text") return [...nodes].some(node => (node.textContent ?? "").includes(goal.value ?? ""))
    if (goal.kind === "value") return (node as HTMLInputElement).value === goal.value
    return node.getAttribute(goal.attribute!) === goal.value
  }
  const check = () => {
    if (!pending?.start || pending.feedback !== undefined || !matches(pending.goal)) return
    pending.feedback = performance.now()
  }
  const observer = new MutationObserver(check)
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true })
  for (const type of ["click", "input", "keydown", "pointermove"]) {
    document.addEventListener(type, event => {
      const active = pending
      if (!active || active.start !== undefined || type !== active.event || !(event.target instanceof Element) || !event.target.closest(active.target)) return
      active.start = event.timeStamp
      active.capture = performance.now()
      queueMicrotask(check)
      const frame = () => {
        if (pending !== active) return
        check()
        if (active.feedback !== undefined) {
          samples.push({ id: active.id, event: type, inputDelayMs: active.capture! - active.start!, feedbackMs: active.feedback - active.start!,
            nextFrameMs: performance.now() - active.start!, handlerToFeedbackMs: active.feedback - active.capture!,
            reactMs: active.commits.length === 0 ? null : active.commits.reduce((total, duration) => total + duration, 0) })
          pending = null
        } else if (performance.now() - active.start! < 5000) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }, { capture: true })
  }
  for (const [entryType, out] of [["longtask", longTasks], ["event", eventTimings]] as const) {
    if (!PerformanceObserver.supportedEntryTypes.includes(entryType)) continue
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) out.push(entry.toJSON())
    }).observe({ type: entryType, buffered: true, ...(entryType === "event" ? { durationThreshold: 16 } : {}) })
  }
  const api = {
    arm(input: Omit<Pending, "commits">) {
      if (pending) throw new Error(`An interaction is still pending: ${pending.id}`)
      if (matches(input.goal)) throw new Error(`Feedback was already present before ${input.id}`)
      pending = { ...input, commits: [] }
    },
    samples,
    cancel() { pending = null },
    longTasks,
    eventTimings,
    commit(duration: number) { pending?.commits.push(duration) },
    snapshot: () => ({ samples, longTasks, eventTimings, pending }),
  }
  Object.assign(window, { __tendInteractionAudit: api })
  return api
}
