
import qrcode from "qrcode-generator"
import { pairingScanner } from "../platform/pairing-scanner"
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"

import type { TendGatewayDevice, TendGatewayPort, TendGatewayStatus, TendHomeLink } from "../../../protocol/src/client"
import { Banner, Chip, Confirm, Press, StateDot, type LifeState } from "../../../kit/src/index"
import { Switch } from "../../../kit/src/index"
import { useTimers } from "../../../kit/src/clock"
import { useNow } from "./clock"

export const PHONE_STATUS_REFRESH_MS = 5_000

type Busy = "switch" | "other" | null

export function PairingQr({ text }: { readonly text: string }) {
  const { count, path } = useMemo(() => {
    const qr = qrcode(0, "M")
    qr.addData(text)
    qr.make()
    const modules = qr.getModuleCount()
    const cells: string[] = []
    for (let y = 0; y < modules; y += 1) {
      for (let x = 0; x < modules; x += 1) {
        if (qr.isDark(y, x)) cells.push(`M${x} ${y}h1v1h-1z`)
      }
    }
    return { count: modules, path: cells.join("") }
  }, [text])
  return (
    <svg
      role="img"
      aria-label="Pairing QR"
      viewBox={`0 0 ${count} ${count}`}
      className="size-[132px] shrink-0 rounded-tab bg-white p-2"
      shapeRendering="crispEdges"
    >
      <path d={path} fill="#000" />
    </svg>
  )
}

const DOOR_WORDS: Readonly<Record<NonNullable<TendGatewayDevice["lastSeenVia"]>, string>> = { home: "direct", away: "via relay" }

const pairedOn = (device: TendGatewayDevice): string => {
  const date = new Date(device.pairedAt)
  return Number.isNaN(date.getTime())
    ? device.pairedAt
    : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
}

export const heldFor = (since: string, now: number): string => {
  const ms = now - new Date(since).getTime()
  if (!Number.isFinite(ms) || ms < 60_000) return "just now"
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

export function LinkLine({
  link,
  enabled,
  now,
}: {
  readonly link: TendHomeLink | null
  readonly enabled: boolean
  readonly now: number
}) {
  const state = !enabled || link === null ? "off" : link.state
  const dot: LifeState =
    state === "connected" ? "settled" : state === "connecting" ? "needs" : state === "failed" ? "broken" : "resting"
  const held = link?.since === undefined ? "" : ` · ${heldFor(link.since, now)}`
  const facts = state === "connected" ? relayFactsSentence(link) : null
  const factsPart = facts === null ? "" : ` · ${facts}`
  const word =
    state === "connected"
      ? `connected${held}${factsPart}`
      : state === "connecting"
        ? "connecting"
        : state === "failed"
          ? "away link unavailable"
          : enabled && link === null
            ? "no away link"
            : "off"
  return (
    <span className="inline-flex items-center gap-2 font-mono text-fact text-muted" data-link-state={state}>
      <StateDot state={dot} size={6} />
      {word}
    </span>
  )
}

function switchSentence(status: TendGatewayStatus | null, issue: string | null): string {
  if (status === null) {
    return issue === null
      ? "Reading whether connections are allowed…"
      : "Connection status is unavailable."
  }
  if (!status.enabled) return "Turn on to let paired phones reach this computer and to make a pairing QR."
  const awayClause =
    status.away === null
      ? "there is no away link"
      : status.away.state === "connected"
        ? "the away link is connected"
        : status.away.state === "connecting"
          ? "the away link is still connecting"
          : status.away.state === "failed"
            ? "the away link is unavailable"
            : "the away link is off"
  return `Connections are allowed and ${awayClause}.`
}

export const NEW_KEY_SENTENCE = "Every paired device will need to scan again."

export function relayFactsSentence(link: TendHomeLink | null): string | null {
  if (link === null || link.state !== "connected") return null
  const parts: string[] = []
  if (link.relayBuild !== undefined) parts.push(`relay build ${link.relayBuild}`)
  if (link.relayDoors?.length) parts.push(`doors ${link.relayDoors.join(", ")}`)
  return parts.length === 0 ? null : parts.join(" · ")
}

type KeyLineProps = {
  readonly fingerprint: string
  readonly busy: boolean
  readonly asking: boolean
  readonly onAsk: (asking: boolean) => void
  readonly onRekey: () => void
}

function KeyLine({ fingerprint, busy, asking, onAsk, onRekey }: KeyLineProps) {
  if (asking) {
    return (
      <div className="flex flex-wrap items-center gap-3 font-mono text-fact text-ink" role="group" aria-label="New key">
        <span>{NEW_KEY_SENTENCE}</span>
        <Press
          kind="quiet"
          size="sm"
          disabled={busy}
          onClick={() => {
            onAsk(false)
            onRekey()
          }}
        >
          New key
        </Press>
        <Press kind="quiet" size="sm" onClick={() => onAsk(false)}>
          Keep it
        </Press>
      </div>
    )
  }
  return (
    <div className="flex items-center gap-3 font-mono text-fact text-muted">
      <span data-fingerprint>key {fingerprint.slice(0, 8)}…</span>
      <Press kind="quiet" size="sm" disabled={busy} onClick={() => onAsk(true)}>
        New key…
      </Press>
    </div>
  )
}

export function PhoneSettings({ gateway }: { readonly gateway: TendGatewayPort }) {
  const [status, setStatus] = useState<TendGatewayStatus | null>(null)
  const [issue, setIssue] = useState<string | null>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [revoking, setRevoking] = useState<TendGatewayDevice | null>(null)
  const [relayTyped, setRelayTyped] = useState<string | null>(null)
  const [askingNewKey, setAskingNewKey] = useState(false)
  const statusTicket = useRef(0)
  const scan = pairingScanner()
  const sentenceId = useId()

  const read = useCallback(
    (report: boolean, alive: () => boolean) => {
      const ticket = ++statusTicket.current
      return gateway
        .status()
        .then((next) => {
          if (alive() && ticket === statusTicket.current) setStatus(next)
        })
        .catch((error: unknown) => {
          if (alive() && report) {
            setIssue(error instanceof Error ? error.message : String(error))
          }
        })
    },
    [gateway],
  )
  useEffect(() => {
    let cancelled = false
    void read(true, () => !cancelled)
    return () => {
      cancelled = true
    }
  }, [read])
  const enabled = status?.enabled === true
  const timers = useTimers()
  const now = useNow()
  /* While the gateway is on, or an offline machine still owes a grant ACK,
     the same read every few seconds observes the link and convergence. */
  const pendingGrants = status?.grantConvergence?.machines.filter(machine => machine.state === "pending") ?? []
  const shouldPoll = enabled || pendingGrants.length > 0
  useEffect(() => {
    if (!shouldPoll) return
    let cancelled = false
    let handle: unknown
    const arm = () => {
      handle = timers.setTimeout(() => {
        void read(false, () => !cancelled)
        arm()
      }, PHONE_STATUS_REFRESH_MS)
    }
    arm()
    return () => {
      cancelled = true
      timers.clearTimeout(handle)
    }
  }, [read, shouldPoll, timers])

  const run = (kind: Exclude<Busy, null>, verb: () => Promise<TendGatewayStatus>) => {
    const ticket = ++statusTicket.current
    setBusy(kind)
    setIssue(null)
    verb()
      .then((next) => {
        if (ticket === statusTicket.current) setStatus(next)
      })
      .catch((error: unknown) =>
        setIssue(error instanceof Error ? error.message : String(error)),
      )
      .finally(() => setBusy(null))
  }

  const relayShown = relayTyped ?? status?.relayUrl ?? status?.away?.relay ?? ""
  const submitRelay = (typedRaw: string) => {
    if (status === null) return
    setRelayTyped(null)
    const typed = typedRaw.trim()
    const current = status.relayUrl ?? status.away?.relay ?? ""
    if (typed === current) return
    run("other", () => gateway.relay(typed.length === 0 ? null : typed))
  }

  const reading = status === null && issue === null

  return (
    <section
      aria-label="Connections"
      aria-describedby={sentenceId}
      className="grid max-w-[560px] gap-3"
      onBlur={(event) => event.stopPropagation()}
    >
      <p className="m-0 text-meta text-muted">Pair Tend devices and manage their connections. Agent sign-in accounts are managed in Agents.</p>
      {scan === undefined ? null : <div className="grid gap-1">
        <Press kind="quiet" size="sm" disabled={busy !== null} onClick={() => {
          setBusy("other")
          setIssue(null)
          void scan().catch(() => setIssue("The camera could not open. Try again.")).finally(() => setBusy(null))
        }}>Scan pairing QR</Press>
        <span className="text-meta text-muted">Connect this device to another Tend.</span>
      </div>}
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <Switch
            label="Allow connections"
            labelClassName="font-sans text-ui text-ink"
            on={status?.enabled ?? false}
            busy={busy === "switch" || reading}
            onFlip={status === null ? undefined : (on) => run("switch", () => gateway.configure(on))}
          />
          {status === null ? (
            <span className="font-mono text-fact text-muted" data-gateway-read={reading ? "pending" : "failed"}>
              {reading ? "reading…" : "unknown"}
            </span>
          ) : (
            <LinkLine link={status.away} enabled={enabled} now={now} />
          )}
        </div>
        <p id={sentenceId} className="m-0 text-meta text-muted">
          {switchSentence(status, issue)}
        </p>
      </div>
      {status?.enabled === true ? (
        <div
          className="grid gap-2 rounded-card border border-line bg-card p-3 shadow-card"
          data-pairing-card={status.code?.url === null || status.code === null ? "absent" : "qr"}
        >
          <span className="text-eyebrow uppercase text-muted">Pairing QR</span>
          {status.code === null || status.code.url === null ? (
            <>
              <span className="text-meta text-muted">{status.away?.state !== "connected" ? "The away link must connect before a pairing QR can be scanned." : "There is no pairing QR right now."}</span>
              <div>
                {status.code === null && status.away?.state === "connected" ? <Press kind="quiet" size="sm" disabled={busy !== null} onClick={() => run("other", () => gateway.pair())}>
                  New QR
                </Press> : null}
              </div>
            </>
          ) : (
            <div className="flex items-start gap-4">
              <PairingQr text={status.code.url} />
              <div className="grid content-start gap-2">
                <span className="text-meta text-muted">Scan this QR with the Tend app on your phone.</span>
                <div>
                  <Press kind="quiet" size="sm" disabled={busy !== null} onClick={() => run("other", () => gateway.pair())}>
                    New QR
                  </Press>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : null}
      {status !== null && status.devices.length > 0 ? (
        <ul className="m-0 grid list-none gap-0 p-0">
          {status.devices.map((device) => (
            <li key={device.id} className="flex h-[34px] items-center gap-3 border-b border-line font-mono text-fact text-ink">
              <span className="min-w-0 flex-1 truncate">
                {device.name} · paired {pairedOn(device)}
                {device.lastSeenVia === undefined ? "" : ` · ${DOOR_WORDS[device.lastSeenVia]}`}
              </span>
              <span data-device-connection={device.connected ? "connected" : "offline"}>
                <Chip tone={device.connected ? "green" : "neutral"} mono={false}>
                  {device.connected ? "connected" : "offline"}
                </Chip>
              </span>
              <Press kind="ghost" size="sm" label={`Revoke ${device.name}`} disabled={busy !== null} onClick={() => setRevoking(device)}>
                Revoke
              </Press>
            </li>
          ))}
        </ul>
      ) : null}
      {status?.grantConvergence !== undefined && status.grantConvergence.machines.length > 0 && status.grantConvergence.revision > 0 ? (
        <div className="grid gap-1 font-mono text-fact text-muted" data-grant-convergence={pendingGrants.length > 0 ? "pending" : "confirmed"}>
          <p className="m-0">{pendingGrants.length > 0
            ? "Phone grants are pending on some machines. An offline machine may still accept an earlier phone grant until it confirms this change."
            : "Phone grants are confirmed on all enrolled machines."}</p>
          <ul className="m-0 list-none p-0" aria-label="Machine phone grants">
            {status.grantConvergence.machines.map(machine => (
              <li key={machine.machineId}>{machine.machineId} · {machine.state}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {status === null || status.away === null ? null : (
        <label className="grid gap-1">
          <span className="font-mono text-fact text-muted">Relay</span>
          <input
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            aria-label="Relay"
            className="h-7 w-full rounded-press border border-line-strong bg-card px-[10px] font-mono text-fact text-ink outline-none disabled:opacity-40"
            value={relayShown}
            placeholder="wss://…"
            disabled={busy !== null}
            onChange={(event) => setRelayTyped(event.target.value)}
            onBlur={(event) => submitRelay(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                submitRelay(event.currentTarget.value)
              }
            }}
          />
          <span className="font-mono text-fact text-muted" data-relay-facts={status.relayUrl === null ? "app-own" : "yours"}>
            {status.relayUrl === null ? "app's own" : "yours"}
          </span>
        </label>
      )}
      {status === null || status.fingerprint === null ? null : (
        <KeyLine
          fingerprint={status.fingerprint}
          busy={busy !== null}
          asking={askingNewKey}
          onAsk={setAskingNewKey}
          onRekey={() => run("other", () => gateway.rekey())}
        />

      )}
      {issue === null ? null : <Banner tone="lost">{issue}</Banner>}
      {revoking === null ? null : (
        <Confirm
          title={`Revoke ${revoking.name}?`}
          verb="Revoke"
          onConfirm={() => {
            const device = revoking
            setRevoking(null)
            run("other", () => gateway.revoke(device.id))
          }}
          onCancel={() => setRevoking(null)}
        >
          The device is removed here first. An offline machine may retain its old grant until it reconnects and confirms the removal. Pair it again by scanning a new QR.
        </Confirm>
      )}
    </section>
  )
}
