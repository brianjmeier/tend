import { firstStop, nextStop, type Box, type Direction } from "../shell/move"

const FRAME = "[data-frame-host] [data-shell]"

const NOT_THE_GARDEN = '[role="menu"], [role="listbox"], [role="tree"], [role="dialog"], [role="alertdialog"], iframe, [data-terminal]'

const frameShell = (): HTMLElement | null => document.querySelector<HTMLElement>(FRAME)

const ownBody = (shell: HTMLElement): HTMLElement | null => [...shell.querySelectorAll<HTMLElement>("[data-shell-body]")].find((each) => each.closest("[data-shell]") === shell) ?? null

const owned = (selector: string): HTMLElement | null => {
  const shell = frameShell()
  if (shell === null) return null
  const body = ownBody(shell)
  return [...shell.querySelectorAll<HTMLElement>(selector)].find((each) => each.closest("[data-shell]") === shell && (body === null || !body.contains(each))) ?? null
}

const pressIn = (holder: HTMLElement | null): HTMLButtonElement | null => holder?.querySelector<HTMLButtonElement>("button:not([disabled])") ?? null

const press = (holder: HTMLElement | null): boolean => {
  const button = pressIn(holder)
  if (button === null) return false
  button.click()
  return true
}

const gardenBody = (): HTMLElement | null => {
  const shell = frameShell()
  return shell === null ? null : ownBody(shell)
}

const stopsHere = (): readonly HTMLElement[] => [...(gardenBody()?.querySelectorAll<HTMLElement>("[data-stop]") ?? [])]

const stopAt = (target: EventTarget | null): HTMLElement | null => (target instanceof Element ? target.closest<HTMLElement>("[data-stop]") : null)

const boxOf = (element: HTMLElement): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect()
  return { left, top, right, bottom }
}

const focusOn = (element: HTMLElement): void => {
  element.focus({ preventScroll: true })
  element.scrollIntoView?.({ block: "nearest", inline: "nearest" })
}

export const inGardenBody = (target: EventTarget | null): boolean => {
  if (target === document.body) return gardenBody() !== null
  if (!(target instanceof Element)) return false
  const body = gardenBody()
  return body !== null && body.contains(target) && target.closest(NOT_THE_GARDEN) === null
}

export const opensOn = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement) || !target.hasAttribute("data-stop") || target.tagName === "BUTTON") return false
  return pressIn(target.querySelector<HTMLElement>("[data-opens]")) !== null
}

const restsOn = (target: EventTarget | null): boolean => target === document.body || target === gardenBody()

export const nextFrom = (target: EventTarget | null, direction: Direction): HTMLElement | null => {
  const from = target instanceof HTMLElement && target.hasAttribute("data-stop") ? target : null
  if (from === null && !restsOn(target)) return null
  const stops = stopsHere()
  const at = from === null ? -1 : stops.indexOf(from)
  const body = gardenBody()
  const boxes = stops.map(boxOf)
  const next = at < 0 ? (body === null ? null : firstStop(boxes, boxOf(body), direction)) : nextStop(boxes, at, direction)
  return next === null ? null : (stops[next] ?? null)
}

export const moveFrom = (target: EventTarget | null, direction: Direction): void => {
  const to = nextFrom(target, direction)
  if (to !== null) focusOn(to)
}

export const openStop = (target: EventTarget | null): void => {
  const stop = stopAt(target)
  if (stop === null) return
  press(stop.querySelector<HTMLElement>("[data-opens]"))
}

export const alongFrom = (target: EventTarget | null): void => {
  const tie = stopAt(target)?.querySelector<HTMLButtonElement>("[data-tie]")
  tie?.click()
}

export const nextNeedFrom = (target: EventTarget | null): boolean => {
  const needs = stopsHere().filter((stop) => stop.hasAttribute("data-need"))
  if (needs.length === 0) return false
  const from = stopAt(target)
  const at = from === null ? -1 : needs.indexOf(from)
  const to = needs[(at + 1) % needs.length]
  if (to !== undefined) focusOn(to)
  return true
}

export const openTalk = (): void => owned("[data-talk-field]")?.click()

export const stopTheRun = (): boolean => press(owned("[data-bar-stop]"))

export const putTalkAway = (): boolean => press(owned("[data-talk-away]"))

export const toggleSidebar = (): void => {
  const side = owned("[data-side]")
  if (side === null) return
  const nav = side.querySelector<HTMLElement>("nav")
  const shown = side.dataset.side === "open" || (side.dataset.side === "by width" && nav !== null && getComputedStyle(nav).display !== "none")
  press(shown ? side.querySelector<HTMLElement>("[data-side-hide]") : owned("[data-side-folded]"))
}
