import { LIGHTS_SHOWN, NO_LIGHTS, type LightsSeen, type ScreenWindow } from "./screen"

export type FullScreen = { readonly watch: (told: (full: boolean) => void) => () => void }

export type Lit = { readonly kind: "unlit" } | { readonly kind: "lit"; readonly full: FullScreen }

export const UNLIT: Lit = { kind: "unlit" }

export const windowScreenOf = (view: Window, lit: Lit): ScreenWindow => {
  const coarse = view.matchMedia("(pointer: coarse)")
  let full = false
  const lightsOver = (): LightsSeen => (lit.kind === "unlit" || full ? NO_LIGHTS : LIGHTS_SHOWN)
  return {
    measure: () => {
      const seen = view.visualViewport
      return { lights: lightsOver(), width: view.innerWidth, height: view.innerHeight, touch: coarse.matches, settled: view.document.readyState === "complete", seen: { height: seen?.height ?? view.innerHeight, top: seen?.offsetTop ?? 0 } }
    },
    onChange: (changed) => {
      const seen = view.visualViewport
      view.addEventListener("load", changed)
      view.addEventListener("resize", changed)
      coarse.addEventListener("change", changed)
      seen?.addEventListener("resize", changed)
      seen?.addEventListener("scroll", changed)
      const unheard =
        lit.kind === "unlit"
          ? () => {}
          : lit.full.watch((told) => {
              full = told
              changed()
            })
      return () => {
        unheard()
        view.removeEventListener("load", changed)
        view.removeEventListener("resize", changed)
        coarse.removeEventListener("change", changed)
        seen?.removeEventListener("resize", changed)
        seen?.removeEventListener("scroll", changed)
      }
    },
    reveal: () => {
      const field = view.document.activeElement
      if (field instanceof HTMLElement && field.matches("textarea, input")) field.scrollIntoView({ block: "nearest" })
    },
  }
}
