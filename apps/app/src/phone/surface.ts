import { decodeWith, empty, flag, nullable, refined, struct, text, union, words, type Decoder } from "../../../../packages/protocol/src/decode"
import { TendyId } from "../../../../packages/protocol/src/ids"
import { thrownWords } from "../../../../packages/world/src/index"
import type { Shell } from "../shell-bridge"

export const PHONE_SURFACE = "phone_surface"

export const SHARE_MOST = 32_768

export const TICKET_LETTERS = 208

export type PlatformKind = "android" | "ios"

export type PushState =
  | { readonly kind: "off" }
  | { readonly kind: "pending" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "denied" }
  | { readonly kind: "fcm"; readonly token: string }
  | { readonly kind: "apns"; readonly token: string }

export type Pin = { readonly id: TendyId; readonly name: string }

export type Share = { readonly id: string; readonly text: string }

export type SurfaceRead = {
  readonly platform: PlatformKind
  readonly push: PushState
  readonly pin: Pin | null
  readonly bubble: boolean
  readonly open: string | null
  readonly share: Share | null
}

export type SurfaceAsk =
  | { readonly kind: "ack"; readonly id: string }
  | { readonly kind: "pin"; readonly id: TendyId; readonly name: string }
  | { readonly kind: "bubble"; readonly on: boolean }
  | { readonly kind: "push"; readonly on: boolean }
  | { readonly kind: "clear" }

export type Asked = { readonly kind: "done" } | { readonly kind: "refused"; readonly why: string }

export type Surface = { readonly read: () => Promise<SurfaceRead | null>; readonly ask: (ask: SurfaceAsk) => Promise<Asked> }

export const NO_SURFACE: Surface = { read: async () => null, ask: async () => ({ kind: "refused", why: "this phone's app has no native surfaces" }) }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const shareId = refined(text, (id) => (UUID.test(id) ? null : "a share's id is a UUID"))

const shareText = refined(text, (said) => (said.length >= 1 && said.length <= SHARE_MOST ? null : `a share holds 1 to ${SHARE_MOST} characters`))

const push: Decoder<PushState> = union<PushState>({ off: {}, pending: {}, unavailable: {}, denied: {}, fcm: { token: text }, apns: { token: text } })

const surfaceRead: Decoder<SurfaceRead> = struct<SurfaceRead>({
  platform: words<PlatformKind>(["android", "ios"]),
  push,
  pin: nullable(struct<Pin>({ id: TendyId, name: text })),
  bubble: flag,
  open: nullable(text),
  share: nullable(struct<Share>({ id: shareId, text: shareText })),
})

const asked = (said: unknown): Asked => {
  const read = decodeWith(empty, said)
  return read.kind === "decoded" ? { kind: "done" } : { kind: "refused", why: `the phone's app answered ${read.why}` }
}

export const shellSurface = (shell: Shell): Surface => ({
  read: () =>
    shell.invoke(PHONE_SURFACE, { request: { kind: "read" } }).then(
      (said) => {
        const read = decodeWith(surfaceRead, said)
        return read.kind === "decoded" ? read.value : null
      },
      () => null,
    ),
  ask: (ask) =>
    shell.invoke(PHONE_SURFACE, { request: ask }).then(asked, (error: unknown): Asked => ({ kind: "refused", why: thrownWords(error) })),
})

export type Opened = { readonly kind: "pinned" } | { readonly kind: "ask"; readonly ticket: string } | { readonly kind: "none" }

const TICKET = new RegExp(`^[A-Za-z0-9_-]{${TICKET_LETTERS}}$`)

export const openedOf = (link: string | null): Opened => {
  if (link === "tend://pinned") return { kind: "pinned" }
  const asked = link === null ? null : /^tend:\/\/ask\?ticket=([^&#]*)$/.exec(link)
  const ticket = asked?.[1]
  return ticket !== undefined && TICKET.test(ticket) ? { kind: "ask", ticket } : { kind: "none" }
}
