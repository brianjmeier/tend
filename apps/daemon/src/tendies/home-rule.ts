export type Asking = "move" | "follow" | "stop" | "leave" | "told"

export type Said = { readonly kind: "holds"; readonly generation: number } | { readonly kind: "none"; readonly seen: number }

export type Mark = { readonly kind: "rests" } | { readonly kind: "moving"; readonly to: string; readonly generation: number } | { readonly kind: "chooses"; readonly to: string; readonly generation: number } | { readonly kind: "arriving"; readonly from: string }

export type HomeHere = { readonly kind: "none"; readonly seen: number } | { readonly kind: "holds"; readonly generation: number; readonly seen: number; readonly mark: Mark }

export type Message = { readonly kind: "take"; readonly home: string; readonly generation: number } | { readonly kind: "stop"; readonly home: string; readonly generation: number } | { readonly kind: "hello"; readonly home: string; readonly said: Said }

export type Reply = Said

export type HomeRefusal = "another" | "unread" | "turn"

export type Told = "moved" | "waits" | "ended" | "took" | "stopped" | "unanswered" | "kept" | "stays" | "notHere" | "moving" | "chooses" | "arriving" | "notMoving" | "none" | HomeRefusal

export type Carried = "payload" | "none" | "unread" | "another"

export type Facts = { readonly held: string | null; readonly turn: boolean; readonly carried: Carried }

export const NONE_HELD: Said = { kind: "none", seen: 0 }

export type HomeEvent =
  | { readonly kind: "press"; readonly to: string }
  | { readonly kind: "stop" }
  | { readonly kind: "keep" }
  | { readonly kind: "leave" }
  | { readonly kind: "follow"; readonly linked: readonly string[] }
  | { readonly kind: "received"; readonly from: string; readonly message: Message }
  | { readonly kind: "answered"; readonly to: string; readonly asking: Asking; readonly message: Message; readonly reply: Reply }
  | { readonly kind: "refused"; readonly to: string; readonly asking: Asking; readonly message: Message }
  | { readonly kind: "silent"; readonly to: string; readonly asking: Asking; readonly message: Message }

export type Outgoing = { readonly to: string; readonly asking: Asking; readonly message: Message }

export type Effect = "took" | "dropped" | "none"

export type Stepped = { readonly here: HomeHere; readonly effect: Effect; readonly sends: readonly Outgoing[]; readonly reply: Reply | null; readonly told: Told }

export const RESTING: Mark = { kind: "rests" }

export const holdsHome = (here: HomeHere): boolean => here.kind === "holds"

export const actsHome = (here: HomeHere): boolean => here.kind === "holds" && here.mark.kind === "rests"

export const saidOf = (here: HomeHere): Said => (here.kind === "holds" ? { kind: "holds", generation: here.generation } : { kind: "none", seen: here.seen })

const numberOf = (said: Said): number => (said.kind === "holds" ? said.generation : said.seen)

const stays = (here: HomeHere, told: Told): Stepped => ({ here, effect: "none", sends: [], reply: null, told })

const sending = (here: HomeHere, told: Told, sends: readonly Outgoing[]): Stepped => ({ here, effect: "none", sends, reply: null, told })

const raised = (here: Extract<HomeHere, { readonly kind: "holds" }>): HomeHere => ({ kind: "holds", generation: here.generation + 2, seen: Math.max(here.seen, here.generation + 2), mark: RESTING })

const heard = (here: HomeHere, from: string, said: Said, leaving: boolean): Stepped => {
  const seen = Math.max(here.seen, numberOf(said))
  if (here.kind === "none") return stays({ kind: "none", seen }, "none")
  const higher = said.kind === "holds" ? said.generation > here.generation : said.seen > here.seen
  const unchosen = here.mark.kind === "chooses" && !leaving && said.kind === "holds" && said.generation === here.mark.generation
  if (higher && !unchosen) return { here: { kind: "none", seen }, effect: "dropped", sends: [], reply: null, told: "moved" }
  const settles = here.mark.kind === "arriving" && here.mark.from === from && said.kind === "none" && said.seen === here.generation
  return stays({ ...here, seen, mark: settles ? RESTING : here.mark }, "none")
}

const toldOnDrop = (stepped: Stepped, to: string, home: string): Stepped => (stepped.effect === "dropped" ? { ...stepped, sends: [{ to, asking: "told", message: { kind: "hello", home, said: saidOf(stepped.here) } }] } : stepped)

const movingAt = (here: HomeHere, generation: number): here is Extract<HomeHere, { readonly kind: "holds" }> => here.kind === "holds" && here.mark.kind === "moving" && here.mark.generation === generation

const received = (here: HomeHere, from: string, message: Message, facts: Facts): Stepped => {
  const carried = facts.carried
  if (carried === "another" || (facts.held !== null && message.home !== facts.held)) return { ...stays(here, "another"), reply: NONE_HELD }
  if (message.kind === "take" && carried !== "payload") return { ...stays(here, "unread"), reply: saidOf(here) }
  if (message.kind === "hello") {
    const after = heard(here, from, message.said, false)
    return { ...after, reply: saidOf(after.here) }
  }
  if (message.kind === "stop") {
    const kept = here.kind === "holds" && here.generation >= message.generation ? here : { ...here, seen: Math.max(here.seen, message.generation) }
    return { ...stays(kept, "none"), reply: saidOf(kept) }
  }
  if (message.generation <= here.seen) return { ...stays(here, "none"), reply: saidOf(here) }
  const taken: HomeHere = { kind: "holds", generation: message.generation, seen: message.generation, mark: { kind: "arriving", from } }
  return { here: taken, effect: "took", sends: [], reply: saidOf(taken), told: "none" }
}

const answered = (here: HomeHere, to: string, asking: Asking, message: Message, reply: Reply): Stepped => {
  if (message.kind === "stop" && movingAt(here, message.generation)) return reply.kind === "holds" && reply.generation >= message.generation ? stays({ ...here, mark: { kind: "chooses", to, generation: message.generation } }, "took") : stays(raised(here), "stopped")
  const after = toldOnDrop(heard(here, to, reply, asking === "leave"), to, message.home)
  if (after.effect === "dropped") return after
  if (message.kind !== "take" || !movingAt(after.here, message.generation)) return asking === "leave" ? { ...after, told: "stays" } : after
  return stays(raised(after.here), "ended")
}

const refused = (here: HomeHere, message: Message): Stepped => {
  if (message.kind === "take" && movingAt(here, message.generation)) return stays(raised(here), "ended")
  return stays(here, message.kind === "stop" ? "unanswered" : "none")
}

const silent = (asking: Asking, here: HomeHere): Stepped => {
  if (asking === "move") return stays(here, "waits")
  if (asking === "stop" || asking === "leave") return stays(here, "unanswered")
  return stays(here, "none")
}

const notMoving = (here: HomeHere): Told => (here.kind === "none" ? "notHere" : "notMoving")

const pressed = (here: HomeHere, to: string, facts: Facts): Stepped => {
  if (here.kind === "none" || facts.held === null) return stays(here, "notHere")
  if (here.mark.kind !== "rests") return stays(here, here.mark.kind)
  if (facts.turn) return stays(here, "turn")
  const generation = here.generation + 1
  return sending({ ...here, seen: Math.max(here.seen, generation), mark: { kind: "moving", to, generation } }, "none", [{ to, asking: "move", message: { kind: "take", home: facts.held, generation } }])
}

const asked = (here: HomeHere, event: "stop" | "keep" | "leave", home: string | null): Stepped => {
  if (here.kind === "none" || home === null || (here.mark.kind !== "moving" && here.mark.kind !== "chooses")) return stays(here, notMoving(here))
  const { to, generation } = here.mark
  if (event === "stop" && here.mark.kind === "chooses") return stays(here, "chooses")
  if (event === "stop") return sending(here, "none", [{ to, asking: "stop", message: { kind: "stop", home, generation } }])
  if (event === "leave") return sending(here, "none", [{ to, asking: "leave", message: { kind: "hello", home, said: saidOf(here) } }])
  const kept = raised(here)
  return sending(kept, "kept", [{ to, asking: "told", message: { kind: "hello", home, said: saidOf(kept) } }])
}

const followed = (here: HomeHere, linked: readonly string[], home: string | null): Stepped => {
  if (here.kind === "none" || home === null || here.mark.kind === "chooses") return stays(here, "none")
  const hello = (to: string): Outgoing => ({ to, asking: "follow", message: { kind: "hello", home, said: saidOf(here) } })
  if (here.mark.kind === "moving") return sending(here, "none", [{ to: here.mark.to, asking: "follow", message: { kind: "take", home, generation: here.mark.generation } }])
  if (here.mark.kind === "arriving") return sending(here, "none", [hello(here.mark.from)])
  return sending(here, "none", linked.map(hello))
}

export const stepHome = (here: HomeHere, event: HomeEvent, facts: Facts): Stepped => {
  if (event.kind === "press") return pressed(here, event.to, facts)
  if (event.kind === "stop" || event.kind === "keep" || event.kind === "leave") return asked(here, event.kind, facts.held)
  if (event.kind === "follow") return followed(here, event.linked, facts.held)
  if (event.kind === "received") return received(here, event.from, event.message, facts)
  if (event.kind === "answered") return answered(here, event.to, event.asking, event.message, event.reply)
  if (event.kind === "refused") return refused(here, event.message)
  return silent(event.asking, here)
}
