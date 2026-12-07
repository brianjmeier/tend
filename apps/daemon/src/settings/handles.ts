import type { SettingId, TendyId } from "../../../../packages/protocol/src/index"
import type { World } from "../../../../packages/world/src/index"

export const HANDLE_HELD_MS = 3_600_000

export type Typed = { readonly tendy: TendyId; readonly garden: TendyId; readonly id: SettingId }

export type Gone = "used" | "dropped" | "replaced" | "left out" | "expired"

export type HandleRefusal = "unknown" | "tendy" | "garden" | "id" | "bound" | Gone

export type HeldWords = { readonly kind: "held"; readonly words: string } | { readonly kind: "gone"; readonly why: Gone | "unknown" }

export type Handles = {
  hold(typed: Typed, words: string): string
  refusal(handle: string, typed: Typed): HandleRefusal | null
  bind(handles: readonly string[]): void
  words(handle: string): HeldWords
  forget(handles: readonly string[], why: Gone): void
}

type Kept = { readonly kind: "held"; readonly typed: Typed; readonly words: string; readonly at: number; readonly bound: boolean } | { readonly kind: "gone"; readonly typed: Typed; readonly why: Gone }

export const secretHandles = (world: Pick<World, "clock" | "ids">): Handles => {
  const kept = new Map<string, Kept>()

  const now = (handle: string): Kept | null => {
    const one = kept.get(handle)
    if (one === undefined) return null
    if (one.kind === "held" && world.clock.now() - one.at >= HANDLE_HELD_MS) {
      const expired: Kept = { kind: "gone", typed: one.typed, why: "expired" }
      kept.set(handle, expired)
      return expired
    }
    return one
  }

  return {
    hold: (typed, words) => {
      const handle = `secret-${world.ids.mint()}`
      kept.set(handle, { kind: "held", typed, words, at: world.clock.now(), bound: false })
      return handle
    },
    refusal: (handle, typed) => {
      const one = now(handle)
      if (one === null) return "unknown"
      if (one.typed.tendy !== typed.tendy) return "tendy"
      if (one.typed.garden !== typed.garden) return "garden"
      if (one.typed.id !== typed.id) return "id"
      if (one.kind === "gone") return one.why
      return one.bound ? "bound" : null
    },
    bind: (handles) =>
      handles.forEach((handle) => {
        const one = now(handle)
        if (one?.kind === "held") kept.set(handle, { ...one, bound: true })
      }),
    words: (handle) => {
      const one = now(handle)
      if (one === null) return { kind: "gone", why: "unknown" }
      return one.kind === "held" ? { kind: "held", words: one.words } : { kind: "gone", why: one.why }
    },
    forget: (handles, why) =>
      handles.forEach((handle) => {
        const one = now(handle)
        if (one?.kind === "held") kept.set(handle, { kind: "gone", typed: one.typed, why })
      }),
  }
}
