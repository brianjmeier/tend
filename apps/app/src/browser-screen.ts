import { NO_LIGHTS, type ScreenWindow } from "./screen/screen"

const coarse = window.matchMedia("(pointer: coarse)")

export const browserScreen: ScreenWindow = {
  measure: () => {
    const seen = window.visualViewport
    return { lights: NO_LIGHTS, width: window.innerWidth, height: window.innerHeight, touch: coarse.matches, settled: document.readyState === "complete", seen: { height: seen?.height ?? window.innerHeight, top: seen?.offsetTop ?? 0 } }
  },
  onChange: (changed) => {
    const seen = window.visualViewport
    window.addEventListener("load", changed)
    window.addEventListener("resize", changed)
    coarse.addEventListener("change", changed)
    seen?.addEventListener("resize", changed)
    seen?.addEventListener("scroll", changed)
    return () => {
      window.removeEventListener("load", changed)
      window.removeEventListener("resize", changed)
      coarse.removeEventListener("change", changed)
      seen?.removeEventListener("resize", changed)
      seen?.removeEventListener("scroll", changed)
    }
  },
  reveal: () => {
    const field = document.activeElement
    if (field instanceof HTMLElement && field.matches("textarea, input")) field.scrollIntoView({ block: "nearest" })
  },
}
