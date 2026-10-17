import type { Timers } from "../../packages/protocol/src/timers"

export type AlarmStorage = {
  setAlarm(scheduledTime: number): Promise<void>
  deleteAlarm(): Promise<void>
}

type Scheduled = { readonly at: number; run: () => void }

export class AlarmTimers implements Timers {
  private nextId = 1
  private readonly scheduled = new Map<number, Scheduled>()
  private arming: Promise<void> = Promise.resolve()
  private armedAt: number | undefined

  constructor(
    private readonly storage: AlarmStorage,
    private readonly now: () => number,
    private readonly sweep: () => void,
    private readonly report: (error: unknown) => void,
  ) {}

  setTimeout(callback: () => void, delayMs: number): unknown {
    const id = this.nextId
    this.nextId += 1
    this.scheduled.set(id, { at: this.now() + delayMs, run: callback })
    this.arm()
    return id
  }

  clearTimeout(handle: unknown): void {
    if (typeof handle === "number") this.scheduled.delete(handle)
    this.arm()
  }

  async alarm(): Promise<void> {
    this.arming = this.arming.then(() => { this.armedAt = undefined })
    this.sweep()
    const at = this.now()
    const due = [...this.scheduled.entries()].filter(([, entry]) => entry.at <= at)
    for (const [id, entry] of due) {
      this.scheduled.delete(id)
      entry.run()
    }
    this.arm()
    await this.settled()
  }

  settled(): Promise<void> {
    return this.arming
  }

  private arm(): void {
    let earliest: number | undefined
    for (const entry of this.scheduled.values()) {
      if (earliest === undefined || entry.at < earliest) earliest = entry.at
    }
    const schedule = earliest
    this.arming = this.arming
      .then(async () => {
        if (schedule === this.armedAt) return
        await (schedule === undefined ? this.storage.deleteAlarm() : this.storage.setAlarm(schedule))
        this.armedAt = schedule
      })
      .catch(this.report)
  }
}
