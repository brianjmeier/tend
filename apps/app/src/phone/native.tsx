import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react"

import type { Client } from "../../../../packages/client/src/index"
import { SayId } from "../../../../packages/protocol/src/index"
import { cx, Icon, type IconName } from "../kit/icons"
import { CARRY_SLOP, FOCUS_RING, pressClass, type PressKind } from "../kit/primitives"
import { trapTabKey } from "../kit/use-overlay-focus"
import { Sprite } from "../face/sprite"
import { HOME_NAME, type Palette } from "../../../../packages/view/src/index"
import { noticeOf } from "../outcome"
import type { Asked, PushState, Share } from "./surface"

export const SURFACE_EVERY_MS = 5_000

type PushTold = { readonly kind: "fcm" | "apns"; readonly token: string } | { readonly kind: "off" }

const toldOf = (push: PushState): PushTold | null => {
  if (push.kind === "pending") return null
  if (push.kind === "fcm" || push.kind === "apns") return { kind: push.kind, token: push.token }
  return { kind: "off" }
}

export const usePushTold = (client: Client, up: boolean, push: PushState | null, key: () => Promise<string>): string | null => {
  const [failure, setFailure] = useState<string | null>(null)
  const wanted = push === null ? null : toldOf(push)
  const kind = wanted?.kind
  const token = wanted !== null && wanted.kind !== "off" ? wanted.token : null
  useEffect(() => {
    if (!up || kind === undefined) return
    let current = true
    const register = async () => {
      const body = token === null || kind === "off" ? { kind: "off" } as const : { kind, token, key: await key() }
      if (!current) return
      const why = noticeOf(await client.call("phone.push", body))
      if (current) setFailure(why)
    }
    void register().catch(() => {
      if (current) setFailure("Could not update alerts on the computer.")
    })
    return () => { current = false }
  }, [client, up, kind, token, key])
  return failure
}

export type SheetPressShown = { readonly key: string; readonly label: string; readonly icon: IconName; readonly kind: PressKind; readonly onPress: () => void }

function SheetPress({ press }: { readonly press: SheetPressShown }) {
  return (
    <button type="button" className={cx(pressClass(press.kind), "phone:justify-center")} onClick={press.onPress}>
      <Icon name={press.icon} size={14} />
      {press.label}
    </button>
  )
}

export function SheetPresses({ presses }: { readonly presses: readonly SheetPressShown[] }) {
  const leading = presses.filter((press) => press.kind === "primary")
  const rest = presses.filter((press) => press.kind !== "primary")
  return (
    <div className="flex flex-wrap gap-2 phone:flex-col phone:pt-1">
      {leading.map((press) => (
        <SheetPress key={press.key} press={press} />
      ))}
      <div className="contents phone:grid phone:auto-cols-fr phone:grid-flow-col phone:gap-2">
        {rest.map((press) => (
          <SheetPress key={press.key} press={press} />
        ))}
      </div>
    </div>
  )
}

export type SheetMark = "offer" | "share"

export function BottomSheet({ mark, title, onDismiss, children }: { readonly mark: SheetMark; readonly title: string; readonly onDismiss: (() => void) | null; readonly children: ReactNode }) {
  const sheet = useRef<HTMLElement | null>(null)
  const heading = useId()
  useEffect(() => {
    const held = sheet.current
    if (held === null) return
    const before = held.ownerDocument.activeElement
    held.focus()
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [])
  const keyed = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === "Tab") return trapTabKey(event, event.currentTarget)
    if (event.key !== "Escape" || onDismiss === null) return
    event.stopPropagation()
    onDismiss()
  }
  const scrimPressed = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget && onDismiss !== null) onDismiss()
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim p-4 pb-[max(env(safe-area-inset-bottom),16px)] sm:items-center phone:p-0 phone:pt-[max(env(safe-area-inset-top),24px)]" onClick={scrimPressed}>
      <section
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        tabIndex={-1}
        {...{ [`data-phone-${mark}`]: "" }}
        onKeyDown={keyed}
        className="flex max-h-full w-full max-w-md flex-col gap-3 overflow-y-auto rounded-card border border-line-strong bg-surface p-5 text-ink shadow-pop outline-none phone:max-w-none phone:gap-4 phone:rounded-b-none phone:border-x-0 phone:border-b-0 phone:px-5 phone:pt-6 phone:pb-[max(env(safe-area-inset-bottom),20px)] tablet:gap-4 tablet:p-6"
      >
        <h2 id={heading} className="m-0 text-row-title font-semibold touch:text-pane-title">
          {title}
        </h2>
        {children}
      </section>
    </div>
  )
}

type Shared = { readonly kind: "link"; readonly host: string } | { readonly kind: "words" }

const WEB = new Set(["http:", "https:"])

const sharedOf = (text: string): Shared => {
  const trimmed = text.trim()
  if (/\s/.test(trimmed) || !URL.canParse(trimmed)) return { kind: "words" }
  const url = new URL(trimmed)
  return WEB.has(url.protocol) ? { kind: "link", host: url.host } : { kind: "words" }
}

const SHARED_ICON: Readonly<Record<Shared["kind"], IconName>> = { link: "external", words: "comment" }

const SHARED_TEXT: Readonly<Record<Shared["kind"], string>> = { link: "text-meta text-muted", words: "text-ui text-ink touch:text-prose" }

function SharePreview({ text }: { readonly text: string }) {
  const shared = sharedOf(text)
  return (
    <div className="flex min-h-0 gap-3 overflow-y-auto rounded-press border border-line bg-paper p-3 touch:p-4">
      <span aria-hidden="true" className="flex size-9 flex-none items-center justify-center rounded-full bg-accent-wash text-accent-text">
        <Icon name={SHARED_ICON[shared.kind]} size={16} />
      </span>
      <div className="my-auto flex min-w-0 flex-1 flex-col gap-0.5">
        {shared.kind === "link" ? <span className="text-ui font-semibold wrap-anywhere">{shared.host}</span> : null}
        <p data-phone-share-text="" className={cx("m-0 whitespace-pre-wrap wrap-anywhere", SHARED_TEXT[shared.kind])}>
          {text}
        </p>
      </div>
    </div>
  )
}

type Sending = { readonly kind: "held" } | { readonly kind: "sending" } | { readonly kind: "refused"; readonly why: string }

export const SHARE_TITLE = "Send this to Tend?"

export function ShareSheet({ share, client, onAck, onLater }: { readonly share: Share; readonly client: Client; readonly onAck: (id: string) => Promise<Asked>; readonly onLater: () => void }) {
  const [sending, setSending] = useState<Sending>({ kind: "held" })
  const acked = async (): Promise<void> => {
    const said = await onAck(share.id)
    if (said.kind === "refused") setSending({ kind: "refused", why: `It was sent, but this phone could not put it away: ${said.why}` })
  }
  const send = async (): Promise<void> => {
    setSending({ kind: "sending" })
    const why = noticeOf(await client.call("shares.receive", { id: SayId.spelled(share.id), text: share.text }))
    if (why !== null) return setSending({ kind: "refused", why })
    await acked()
  }
  const discard = async (): Promise<void> => {
    const said = await onAck(share.id)
    if (said.kind === "refused") setSending({ kind: "refused", why: said.why })
  }
  const busy = sending.kind === "sending"
  const refused = sending.kind === "refused"
  return (
    <BottomSheet mark="share" title={SHARE_TITLE} onDismiss={busy ? null : onLater}>
      <SharePreview text={share.text} />
      {sending.kind === "refused" ? (
        <p role="alert" className="m-0 text-ui text-red wrap-anywhere">
          {sending.why}
        </p>
      ) : null}
      {busy ? (
        <p role="status" className="m-0 text-ui text-muted">
          Sending to Tend.
        </p>
      ) : (
        <SheetPresses
          presses={[
            { key: "send", label: refused ? "Try again" : "Send", icon: refused ? "retry" : "send", kind: "primary", onPress: () => void send() },
            { key: "later", label: "Later", icon: "clock", kind: "quiet", onPress: onLater },
            { key: "discard", label: "Discard", icon: "trash", kind: "quiet", onPress: () => void discard() },
          ]}
        />
      )}
    </BottomSheet>
  )
}

type Dragging = { readonly pointer: number; readonly x: number; readonly y: number; readonly from: Offset; readonly room: Room; moved: boolean }

type Offset = { readonly x: number; readonly y: number }

type Room = { readonly left: number; readonly right: number; readonly up: number; readonly down: number }

const NOT_MOVED: Offset = { x: 0, y: 0 }

const within = (value: number, least: number, most: number): number => Math.min(Math.max(value, least), most)

const roomOf = (bubble: HTMLElement): Room => {
  const box = bubble.getBoundingClientRect()
  const page = bubble.ownerDocument.documentElement
  return { left: -box.left, right: page.clientWidth - box.right, up: -box.top, down: page.clientHeight - box.bottom }
}

const EDGE = 16

const atEdge = (bubble: HTMLElement, at: Offset): Offset => {
  const box = bubble.getBoundingClientRect()
  const width = bubble.ownerDocument.documentElement.clientWidth
  const nearLeft = box.left + box.width / 2 < width / 2
  return { x: at.x + (nearLeft ? EDGE - box.left : width - EDGE - box.right), y: at.y }
}

export const pinnedPalette = (name: string): Palette => (name === HOME_NAME ? "home" : "role-1")

const STEPS_ASIDE = "[:root:has([aria-modal=true],textarea:focus,input:focus)_&]:hidden"

export function TendyBubble({ name, onOpen }: { readonly name: string; readonly onOpen: () => void }) {
  const [offset, setOffset] = useState<Offset>(NOT_MOVED)
  const [carried, setCarried] = useState(false)
  const dragging = useRef<Dragging | null>(null)
  const wasDragged = useRef(false)
  const down = (event: PointerEvent<HTMLButtonElement>): void => {
    event.currentTarget.setPointerCapture(event.pointerId)
    wasDragged.current = false
    dragging.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, from: offset, room: roomOf(event.currentTarget), moved: false }
  }
  const move = (event: PointerEvent<HTMLButtonElement>): void => {
    const drag = dragging.current
    if (drag === null || drag.pointer !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < CARRY_SLOP) return
    drag.moved = true
    setCarried(true)
    setOffset({ x: drag.from.x + within(dx, drag.room.left, drag.room.right), y: drag.from.y + within(dy, drag.room.up, drag.room.down) })
  }
  const up = (event: PointerEvent<HTMLButtonElement>): void => {
    const drag = dragging.current
    wasDragged.current = drag !== null && drag.moved
    dragging.current = null
    if (!wasDragged.current) return
    setCarried(false)
    setOffset(atEdge(event.currentTarget, offset))
  }
  const pressed = (): void => {
    if (wasDragged.current) {
      wasDragged.current = false
      return
    }
    onOpen()
  }
  return (
    <button
      type="button"
      data-tendy-bubble=""
      aria-label={`Open ${name}`}
      title={`Open ${name}`}
      style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
      className={cx("fixed top-1/2 right-[max(env(safe-area-inset-right),16px)] z-40 flex size-14 touch-none items-center justify-center rounded-full border border-line bg-surface text-ink shadow-pop select-none", carried ? "" : "motion-safe:transition-transform motion-safe:duration-(--duration-glide)", STEPS_ASIDE, FOCUS_RING)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onClick={pressed}
    >
      <Sprite palette={pinnedPalette(name)} pose="quiet" size="asker" ahead={null} />
    </button>
  )
}
