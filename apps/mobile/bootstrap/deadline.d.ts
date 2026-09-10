/** Editor/type-check contract for the launcher's plain-JS deadline twin. */
export declare class DeadlineExceeded extends Error {
  readonly deadlineMs: number
  constructor(deadlineMs: number)
}
export declare const withDeadline: <A>(
  work: Promise<A> | (() => Promise<A>),
  options: {
    readonly ms: number
    readonly timers?: { setTimeout(callback: () => void, delayMs: number): unknown; clearTimeout(handle: unknown): void }
    readonly expired?: () => A
  },
) => Promise<A>
