import { useEffect, useRef, useState, type PointerEvent } from "react"

import type { Client } from "../../../../packages/client/src/index"
import { SayId } from "../../../../packages/protocol/src/index"
import { cx } from "../kit/icons"
import { CARRY_SLOP, FOCUS_RING, Press } from "../kit/primitives"
import { Sprite } from "../face/sprite"
import { HOME_NAME } from "../../../../packages/view/src/index"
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
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim p-4 pb-[max(env(safe-area-inset-bottom),16px)] sm:items-center">
      <section data-phone-share="" aria-label={SHARE_TITLE} className="flex max-h-full w-full max-w-md flex-col gap-3 rounded-card border border-line-strong bg-surface p-5 text-ink shadow-pop">
        <h2 className="m-0 text-row-title font-semibold">{SHARE_TITLE}</h2>
        <p data-phone-share-text="" className="m-0 min-h-0 overflow-y-auto rounded-press border border-line bg-paper p-3 text-ui whitespace-pre-wrap wrap-anywhere">
          {share.text}
        </p>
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
          <div className="flex flex-wrap gap-2">
            <Press kind="primary" icon={sending.kind === "refused" ? "retry" : "send"} onClick={() => void send()}>
              {sending.kind === "refused" ? "Try again" : "Send"}
            </Press>
            <Press kind="quiet" icon="clock" onClick={onLater}>
              Later
            </Press>
            <Press kind="quiet" icon="trash" onClick={() => void discard()}>
              Discard
            </Press>
          </div>
        )}
      </section>
    </div>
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

export function TendyBubble({ name, onOpen }: { readonly name: string; readonly onOpen: () => void }) {
  const [offset, setOffset] = useState<Offset>(NOT_MOVED)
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
    setOffset({ x: drag.from.x + within(dx, drag.room.left, drag.room.right), y: drag.from.y + within(dy, drag.room.up, drag.room.down) })
  }
  const up = (): void => {
    const drag = dragging.current
    wasDragged.current = drag !== null && drag.moved
    dragging.current = null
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
      className={cx("fixed right-[max(env(safe-area-inset-right),16px)] bottom-[max(env(safe-area-inset-bottom),88px)] z-40 flex size-14 touch-none items-center justify-center rounded-full border border-line-strong bg-surface text-ink shadow-pop select-none", FOCUS_RING)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onClick={pressed}
    >
      <Sprite palette={name === HOME_NAME ? "home" : "role-1"} pose="quiet" size="asker" ahead={null} />
    </button>
  )
}
