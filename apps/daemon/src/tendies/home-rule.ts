export type Asking = "move" | "follow" | "stop" | "keep" | "leave" | "told"

type Mark = { readonly to: string; readonly move: string }

export type HomeHere = {
  readonly machine: string
  readonly holds: boolean
  readonly handing: Mark | null
  readonly stoppedAway: Mark | null
  readonly moves: Readonly<Record<string, "taken" | "stopped">>
  readonly minted: number
}

export type Message = { readonly kind: "take"; readonly move: string } | { readonly kind: "callBack"; readonly move: string; readonly drop: boolean }

export type Reply = "taken" | "refused" | "never" | "dropped"

export type Told = "moved" | "waits" | "ended" | "refused" | "took" | "stopped" | "unanswered" | "kept" | "none"

export type HomeEvent =
  | { readonly kind: "press"; readonly to: string }
  | { readonly kind: "stop" }
  | { readonly kind: "keep" }
  | { readonly kind: "leave" }
  | { readonly kind: "follow"; readonly linked: readonly string[] }
  | { readonly kind: "received"; readonly from: string; readonly message: Message }
  | { readonly kind: "answered"; readonly to: string; readonly asking: Asking; readonly message: Message; readonly reply: Reply }
  | { readonly kind: "silent"; readonly to: string; readonly asking: Asking; readonly message: Message }

export type Outgoing = { readonly to: string; readonly asking: Asking; readonly message: Message }

export type Effect = "took" | "dropped" | "none"

export type Stepped = { readonly here: HomeHere; readonly effect: Effect; readonly sends: readonly Outgoing[]; readonly reply: Reply | null; readonly told: Told }

export const homeAt = (machine: string, holds: boolean): HomeHere => ({ machine, holds, handing: null, stoppedAway: null, moves: {}, minted: 0 })

export const holdsHome = (here: HomeHere): boolean => here.holds

export const actsHome = (here: HomeHere): boolean => here.holds && here.handing === null

const stays = (here: HomeHere, told: Told): Stepped => ({ here, effect: "none", sends: [], reply: null, told })

const handed = (here: HomeHere): Stepped => (here.holds ? { here: { ...here, holds: false, handing: null }, effect: "dropped", sends: [], reply: null, told: "moved" } : stays(here, "moved"))

const answered = (here: HomeHere, asking: Asking, message: Message, reply: Reply): Stepped => {
  if (asking === "told") return stays({ ...here, stoppedAway: null }, "none")
  if (reply === "taken") return handed(here)
  if (asking === "move" || asking === "follow") return stays({ ...here, handing: null }, "ended")
  if (message.kind === "callBack" && message.drop) return stays({ ...here, stoppedAway: null }, "none")
  return stays({ ...here, handing: null }, "stopped")
}

const silent = (here: HomeHere, asking: Asking, to: string, message: Message): Stepped => {
  if (asking === "keep") return stays({ ...here, handing: null, stoppedAway: { to, move: message.move } }, "kept")
  if (asking === "stop") return stays(here, "unanswered")
  return stays(here, "waits")
}

const received = (here: HomeHere, message: Message): Stepped => {
  if (message.kind === "take") {
    if (here.moves[message.move] === "stopped") return { ...stays(here, "none"), reply: "refused" }
    if (here.holds) return { ...stays(here, "none"), reply: "taken" }
    return { here: { ...here, holds: true, moves: { ...here.moves, [message.move]: "taken" } }, effect: "took", sends: [], reply: "taken", told: "none" }
  }
  const took = here.moves[message.move] === "taken" && here.holds
  if (took && !message.drop) return { ...stays(here, "none"), reply: "taken" }
  if (took) return { here: { ...here, holds: false, moves: { ...here.moves, [message.move]: "stopped" } }, effect: "dropped", sends: [], reply: "dropped", told: "none" }
  return { ...stays({ ...here, moves: { ...here.moves, [message.move]: "stopped" } }, "none"), reply: "never" }
}

const asked = (here: HomeHere, asking: Asking): Stepped => {
  if (here.handing === null) return stays(here, "refused")
  return { ...stays(here, "none"), sends: [{ to: here.handing.to, asking, message: { kind: "callBack", move: here.handing.move, drop: false } }] }
}

const followed = (here: HomeHere): Stepped => {
  const resend: readonly Outgoing[] = here.handing === null ? [] : [{ to: here.handing.to, asking: "follow", message: { kind: "take", move: here.handing.move } }]
  const away: readonly Outgoing[] = here.stoppedAway === null ? [] : [{ to: here.stoppedAway.to, asking: "told", message: { kind: "callBack", move: here.stoppedAway.move, drop: true } }]
  return { ...stays(here, "none"), sends: [...resend, ...away] }
}

const pressed = (here: HomeHere, to: string): Stepped => {
  if (!here.holds || here.handing !== null) return stays(here, "refused")
  const handing = { to, move: `${here.machine}${here.minted}` }
  return { ...stays({ ...here, handing, minted: here.minted + 1 }, "none"), sends: [{ to, asking: "move", message: { kind: "take", move: handing.move } }] }
}

export const stepHome = (here: HomeHere, event: HomeEvent): Stepped => {
  if (event.kind === "press") return pressed(here, event.to)
  if (event.kind === "stop") return asked(here, "stop")
  if (event.kind === "keep") return asked(here, "keep")
  if (event.kind === "leave") return stays(here, "refused")
  if (event.kind === "follow") return followed(here)
  if (event.kind === "received") return received(here, event.message)
  if (event.kind === "answered") return answered(here, event.asking, event.message, event.reply)
  return silent(here, event.asking, event.to, event.message)
}
