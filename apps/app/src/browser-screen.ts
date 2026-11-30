import { NO_LIGHTS, type LightsSeen, type ScreenWindow } from "./screen/screen"

const coarse = window.matchMedia("(pointer: coarse)")

const ZOOM_READ_TO = 100

const fullScreen = (): boolean => window.outerWidth >= window.screen.width && window.outerHeight >= window.screen.height

const lightsOver = (lit: boolean): LightsSeen => (!lit || fullScreen() ? NO_LIGHTS : { kind: "shown", zoom: Math.round((window.outerWidth / window.innerWidth) * ZOOM_READ_TO) / ZOOM_READ_TO })

export const browserScreenUnder = (lit: boolean): ScreenWindow => ({
  measure: () => {
    const seen = window.visualViewport
    return { lights: lightsOver(lit), width: window.innerWidth, height: window.innerHeight, touch: coarse.matches, settled: document.readyState === "complete", seen: { height: seen?.height ?? window.innerHeight, top: seen?.offsetTop ?? 0 } }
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
})

export const browserScreen: ScreenWindow = browserScreenUnder(false)
