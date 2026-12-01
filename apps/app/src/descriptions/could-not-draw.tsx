import { Component, createContext, type ReactNode } from "react"

import { Icon } from "../kit/icons"

type Guarded = { readonly name: string; readonly from: string; readonly children: ReactNode }

type Caught = { readonly error: Error | null; readonly from: string }

const UNREADABLE = "unreadable"

export const valueOf = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? UNREADABLE
  } catch {
    return UNREADABLE
  }
}

export type Troubles = { readonly say: (line: string, error: Error) => void }

export const troublesOf = (say: (line: string, error: Error) => void): Troubles => ({ say })

export const TroublesIn = createContext<Troubles | null>(null).Provider

export type Keyed = { readonly given: readonly unknown[]; readonly key: string }

export const keyedAfter = (_last: Keyed | null, given: readonly unknown[]): Keyed => ({ given, key: valueOf(given) })

export function Trouble({ words }: { readonly words: string }) {
  return (
    <div role="alert" data-could-not-draw="" className="flex items-center gap-2 text-meta text-red">
      <Icon name="x" size={13} />
      {words}
    </div>
  )
}

export class CouldNotDraw extends Component<Guarded, Caught> {
  override state: Caught = { error: null, from: this.props.from }

  static getDerivedStateFromProps(props: Guarded, state: Caught): Caught | null {
    return props.from === state.from ? null : { error: null, from: props.from }
  }

  static getDerivedStateFromError(error: unknown): Pick<Caught, "error"> {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override render() {
    if (this.state.error === null) return this.props.children
    return <Trouble words={`${this.props.name} could not draw: ${this.state.error.message}`} />
  }
}
