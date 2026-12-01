import { Component, createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { Icon } from "../kit/icons"
import { Press } from "../kit/primitives"
import { useTimers, type Timers } from "../kit/timers"

const UNREADABLE = "unreadable"

const valueOf = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? UNREADABLE
  } catch {
    return UNREADABLE
  }
}

export type Keyed = { readonly given: readonly unknown[]; readonly key: string }

const sameGiven = (last: Keyed, given: readonly unknown[]): boolean => last.given.length === given.length && last.given.every((one, at) => one === given[at])

export const keyedAfter = (last: Keyed | null, given: readonly unknown[]): Keyed => {
  if (last !== null && sameGiven(last, given)) return last
  const key = valueOf(given)
  return { given, key: key === UNREADABLE && last !== null ? last.key : key }
}

const RETRY_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000] as const

const waitAfter = (tries: number): number => RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]!

type Held = { readonly again: () => void }

export type Troubles = {
  readonly write: (key: string, line: string, error: Error) => void
  readonly hold: (key: string, held: Held) => () => void
  readonly watch: (changed: () => void) => () => void
  readonly now: (key: string) => readonly Held[]
}

const NONE: readonly Held[] = []

export const troublesOf = (say: (line: string, error: Error) => void): Troubles => {
  const groups = new Map<string, readonly Held[]>()
  const said = new Set<string>()
  const watchers = new Set<() => void>()
  const told = (): void => watchers.forEach((watcher) => watcher())
  return {
    write: (key, line, error) => {
      if (said.has(key)) return
      said.add(key)
      say(line, error)
    },
    hold: (key, held) => {
      groups.set(key, [...(groups.get(key) ?? NONE), held])
      told()
      return () => {
        const left = (groups.get(key) ?? NONE).filter((one) => one !== held)
        if (left.length === 0) groups.delete(key)
        else groups.set(key, left)
        told()
      }
    },
    watch: (watcher) => {
      watchers.add(watcher)
      return () => watchers.delete(watcher)
    },
    now: (key) => groups.get(key) ?? NONE,
  }
}

export const SAID_IN_CONSOLE = (line: string, error: Error): void => console.error(line, error)

const TroublesContext = createContext<Troubles | null>(null)

export const TroublesIn = TroublesContext.Provider

const lineOf = (name: string, why: string, count: number): string => (count > 1 ? `${name} could not draw in ${count} places: ${why}` : `${name} could not draw: ${why}`)

export function Trouble({ words }: { readonly words: string }) {
  return (
    <div role="alert" data-could-not-draw="" className="flex items-center gap-2 text-meta text-red">
      <Icon name="x" size={13} />
      {words}
    </div>
  )
}

function Failed({ name, why, troubles, again }: { readonly name: string; readonly why: string; readonly troubles: Troubles; readonly again: () => void }) {
  const key = `${name}\n${why}`
  const latest = useRef(again)
  latest.current = again
  const [held] = useState<Held>(() => ({ again: () => latest.current() }))
  useEffect(() => troubles.hold(key, held), [troubles, key, held])
  const group = useSyncExternalStore(troubles.watch, () => troubles.now(key))
  const line = lineOf(name, why, group.length)
  if (group.length > 0 && group[0] !== held)
    return (
      <span data-could-not-draw-mark="" title={line} role="img" aria-label={line} className="inline-flex text-red">
        <Icon name="x" size={13} />
      </span>
    )
  const each = group.length === 0 ? [held] : group
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-meta text-red">
      <span className="flex min-w-0 items-start gap-2">
        <span className="mt-[2px] flex-none">
          <Icon name="x" size={13} />
        </span>
        <span role="alert" data-could-not-draw="" className="min-w-0 [overflow-wrap:anywhere]">
          {line}
        </span>
      </span>
      <Press kind="quiet" icon="retry" onClick={() => each.forEach((one) => one.again())}>
        Try again
      </Press>
    </div>
  )
}

type Guarded = { readonly name: string; readonly from: string; readonly timers: Timers; readonly troubles: Troubles; readonly children: ReactNode }

type Caught = { readonly error: Error | null; readonly from: string; readonly tries: number }

class CouldNotDraw extends Component<Guarded, Caught> {
  override state: Caught = { error: null, from: this.props.from, tries: 0 }

  private timer: unknown = null

  static getDerivedStateFromProps(props: Guarded, state: Caught): Partial<Caught> | null {
    return props.from === state.from ? null : { error: null, from: props.from, tries: 0 }
  }

  static getDerivedStateFromError(error: unknown): Pick<Caught, "error"> {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override componentDidCatch(error: unknown): void {
    const caught = error instanceof Error ? error : new Error(String(error))
    this.props.troubles.write(`${this.props.name}\n${caught.message}`, lineOf(this.props.name, caught.message, 1), caught)
    this.stopWaiting()
    this.timer = this.props.timers.setTimeout(this.again, waitAfter(this.state.tries))
  }

  override componentDidMount(): void {
    if (this.state.error !== null && this.timer === null) this.timer = this.props.timers.setTimeout(this.again, waitAfter(this.state.tries))
  }

  override componentDidUpdate(): void {
    if (this.state.error !== null) return
    this.stopWaiting()
    if (this.state.tries > 0) this.setState({ tries: 0 })
  }

  override componentWillUnmount(): void {
    this.stopWaiting()
  }

  private stopWaiting(): void {
    if (this.timer === null) return
    this.props.timers.clearTimeout(this.timer)
    this.timer = null
  }

  private again = (): void => {
    this.stopWaiting()
    if (this.state.error === null) return
    this.setState((was) => ({ error: null, tries: was.tries + 1 }))
  }

  override render() {
    if (this.state.error === null) return this.props.children
    return <Failed name={this.props.name} why={this.state.error.message} troubles={this.props.troubles} again={this.again} />
  }
}

export function Guard({ name, given, children }: { readonly name: string; readonly given: readonly unknown[]; readonly children: ReactNode }) {
  const timers = useTimers()
  const shared = useContext(TroublesContext)
  const [alone] = useState(() => troublesOf(SAID_IN_CONSOLE))
  const keyed = useRef<Keyed | null>(null)
  keyed.current = keyedAfter(keyed.current, given)
  return (
    <CouldNotDraw name={name} from={keyed.current.key} timers={timers} troubles={shared ?? alone}>
      {children}
    </CouldNotDraw>
  )
}
