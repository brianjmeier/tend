import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

export type Side = "by width" | "turned"

export type FrameActs = {
  readonly opens: WeakMap<Element, () => void>
  readonly ties: WeakMap<Element, () => void>
}

export type FrameState = {
  readonly side: Side
  readonly turnSide: () => void
  readonly restSide: () => void
}

const Held = createContext<FrameState | null>(null)

const HeldActs = createContext<FrameActs | null>(null)

export const useFrameActs = (): FrameActs => useRef<FrameActs>({ opens: new WeakMap(), ties: new WeakMap() }).current

export function FrameActsIn({ acts, children }: { readonly acts: FrameActs; readonly children: ReactNode }) {
  return <HeldActs.Provider value={acts}>{children}</HeldActs.Provider>
}

const useHeldActs = (): FrameActs => {
  const held = useContext(HeldActs)
  if (held === null) throw new Error("A press the keys reach is drawn outside the acts they share.")
  return held
}

export const useFrameState = (): FrameState => {
  const [side, setSide] = useState<Side>("by width")
  return useMemo(() => ({ side, turnSide: () => setSide((was) => (was === "by width" ? "turned" : "by width")), restSide: () => setSide("by width") }), [side])
}

export function FrameStateIn({ state, children }: { readonly state: FrameState; readonly children: ReactNode }) {
  return <Held.Provider value={state}>{children}</Held.Provider>
}

export function OwnFrameState({ children }: { readonly children: ReactNode }) {
  return <FrameStateIn state={useFrameState()}>{children}</FrameStateIn>
}

export function OwnFrame({ children }: { readonly children: ReactNode }) {
  return (
    <FrameActsIn acts={useFrameActs()}>
      <OwnFrameState>{children}</OwnFrameState>
    </FrameActsIn>
  )
}

export const useFrame = (): FrameState => {
  const held = useContext(Held)
  if (held === null) throw new Error("A frame part is drawn outside the state its keys and presses share.")
  return held
}

export const useActAt = (which: "opens" | "ties", act: () => void): ((element: HTMLElement | null) => void) => {
  const acts = useHeldActs()
  const latest = useRef(act)
  latest.current = act
  return useCallback((element: HTMLElement | null) => {
    if (element !== null) acts[which].set(element, () => latest.current())
  }, [acts, which])
}

export function OpensWith({ act, children }: { readonly act: () => void; readonly children: ReactNode }) {
  return (
    <span ref={useActAt("opens", act)} data-opens="" className="contents">
      {children}
    </span>
  )
}
