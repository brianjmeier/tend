import { useCallback, useEffect, useRef, useState } from "react"

import README from "../../../relay/README.md?raw"

import type { Client, Refused, Waits } from "../../../../packages/client/src/index"
import { SettingId, type Answer, type Json } from "../../../../packages/protocol/src/index"
import { PHONE_ON_SETTING, PHONE_RELAY_SETTING, type Pairing, type PhoneShown } from "../../../../packages/protocol/src/phone"
import { phoneView, RELAY_HTTPS, RELAY_REACH, RELAY_RUN, relayInstructions, type PhoneDeviceView, type PhonePairingView, type PhoneReading, type PhoneView, type RelayAdvice } from "../../../../packages/view/src/phone"
import type { QrCode } from "../../../../packages/view/src/qr"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, Press, TYPED } from "../kit/primitives"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "../kit/use-overlay-focus"
import { useTimers } from "../kit/timers"
import { noticeOf, outcomeOf } from "../outcome"
import { Markdown } from "../transcript/markdown"
import { Note } from "./note"
import { PairingCode } from "./pairing-code"
import { MARK, ROW } from "./row"

export const PHONE_SETTINGS = new Set<string>([PHONE_ON_SETTING, PHONE_RELAY_SETTING])

export const PHONE_EVERY_MS = 1_000

const QUIET_ZONE = 4

export type Copy = { readonly kind: "clipboard"; readonly copy: (text: string) => Promise<void> } | { readonly kind: "none" }

export type PhoneCalls = {
  readonly state: () => Promise<PhoneShown | Refused | Waits>
  readonly write: (id: string, value: Json) => Promise<Answer | Refused | Waits>
  readonly pair: () => Promise<Pairing | Refused | Waits>
  readonly revoke: (device: string) => Promise<Answer | Refused | Waits>
  readonly rekey: () => Promise<Answer | Refused | Waits>
  readonly copy: Copy
}

const INSTRUCTIONS = relayInstructions(README)

export const phoneCalls = (client: Client, machine: string, copy: Copy): PhoneCalls => ({
  state: () => client.call("phone.state", { machine }),
  write: (id, value) => client.call("settings.writeOn", { machine, id: SettingId.spelled(id), path: [], value }),
  pair: () => client.call("phone.pair", { machine }),
  revoke: (device) => client.call("phone.revoke", { machine, device }),
  rekey: () => client.call("phone.rekey", { machine }),
  copy,
})

const usePhone = (read: () => Promise<PhoneShown | Refused | Waits>): { readonly reading: PhoneReading; readonly reread: () => Promise<void> } => {
  const timers = useTimers()
  const [reading, setReading] = useState<PhoneReading>({ kind: "reading" })
  const reread = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await read())
    setReading(outcome.kind === "answer" ? { kind: "read", shown: outcome.answer } : { kind: "refused", why: outcome.why })
  }, [read])
  useEffect(() => {
    let live = true
    let timer: unknown = null
    const ask = async (): Promise<void> => {
      const outcome = outcomeOf(await read())
      if (!live) return
      setReading(outcome.kind === "answer" ? { kind: "read", shown: outcome.answer } : { kind: "refused", why: outcome.why })
      timer = timers.setTimeout(() => void ask(), PHONE_EVERY_MS)
    }
    void ask()
    return () => {
      live = false
      timers.clearTimeout(timer)
    }
  }, [read, timers])
  return { reading, reread }
}

const INPUT = cx("h-6 min-w-0 flex-1 rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink outline-none placeholder:text-faint", FOCUS_RING)

function ScanCode({ qr, label }: { readonly qr: QrCode; readonly label: string }) {
  const side = qr.size + QUIET_ZONE * 2
  const path = qr.dark.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`] : []))).join("")
  return (
    <svg role="img" aria-label={label} data-phone-scan={qr.version} viewBox={`0 0 ${side} ${side}`} shapeRendering="crispEdges" className="block h-[200px] w-[200px] rounded-card bg-scan-paper">
      <path d={path} className="fill-scan-ink" />
    </svg>
  )
}

function PairingShown({ pairing, copy }: { readonly pairing: PhonePairingView; readonly copy: Copy }) {
  const [said, setSaid] = useState<string | null>(null)
  const [why, setWhy] = useState<string | null>(null)
  const copied = (): void => {
    if (copy.kind === "none") return
    copy.copy(pairing.link).then(
      () => {
        setWhy(null)
        setSaid("Copied the link.")
      },
      () => setWhy("The clipboard refused."),
    )
  }
  return (
    <div data-phone-pairing="" className="flex flex-col gap-2 py-2">
      {pairing.scan.kind === "code" ? <ScanCode qr={pairing.scan.qr} label="The pairing code, to scan with the phone" /> : <p className="m-0 break-words text-meta text-muted">The link is too long for a code to scan: copy it to the phone instead.</p>}
      <PairingCode code={pairing.code} />
      <p data-phone-link="" className="m-0 select-all break-all font-mono text-meta text-ink">
        {pairing.link}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {copy.kind === "clipboard" ? (
          <Press kind="quiet" icon="copy" onClick={copied}>
            Copy the link
          </Press>
        ) : null}
        <span className="text-meta text-muted">{pairing.ends}</span>
      </div>
      <Note notice={why === null ? null : { words: why, tone: "error" }} />
      {why === null && said !== null ? <Note notice={{ words: said, tone: "info" }} /> : null}
    </div>
  )
}

type Shown = PhoneDeviceView & { readonly revoke: () => Promise<Answer | Refused | Waits> }

function Device({ device, act }: { readonly device: Shown; readonly act: (call: () => Promise<Answer | Refused | Waits>) => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  return (
    <div data-phone-device={device.id} className="border-b border-line">
      <div className={cx(ROW, "flex-wrap border-b-0")}>
        <span className="text-faint">
          <Icon name="machine" size={13} />
        </span>
        <span className="min-w-[80px] flex-1 break-words font-medium">{device.name}</span>
        <span className={MARK}>{device.seen}</span>
        <span className={MARK}>{device.paired}</span>
        {asking ? null : (
          <Press kind="ghost" icon="trash" onClick={() => setAsking(true)}>
            Revoke
          </Press>
        )}
      </div>
      {asking ? (
        <div data-phone-confirm="" className="flex flex-wrap items-center gap-2 pb-2">
          <span className="break-words text-meta text-ink">{`${device.name} will no longer reach this daemon, and its open line ends now.`}</span>
          <Press kind="danger" icon="trash" onClick={() => void act(() => device.revoke())}>
            {`Revoke ${device.name}`}
          </Press>
          <Press kind="ghost" icon="x" onClick={() => setAsking(false)}>
            Keep it
          </Press>
        </div>
      ) : null}
    </div>
  )
}

function Rekey({ act, rekey }: { readonly act: (call: () => Promise<Answer | Refused | Waits>) => Promise<void>; readonly rekey: () => Promise<Answer | Refused | Waits> }) {
  const [asking, setAsking] = useState(false)
  if (!asking)
    return (
      <Press kind="ghost" icon="retry" onClick={() => setAsking(true)}>
        New key
      </Press>
    )
  return (
    <div data-phone-confirm="" className="flex flex-wrap items-center gap-2">
      <span className="break-words text-meta text-ink">A new key forgets every paired phone: each pairs again.</span>
      <Press
        kind="danger"
        icon="retry"
        onClick={() =>
          void act(rekey).then(
            () => setAsking(false),
            () => setAsking(false),
          )
        }
      >
        Make a new key
      </Press>
      <Press kind="ghost" icon="x" onClick={() => setAsking(false)}>
        Keep the key
      </Press>
    </div>
  )
}

const ADVICE = "m-0 break-words text-meta text-ink"

function Instructions({ onClose }: { readonly onClose: () => void }) {
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, "button", ALWAYS_RETURNS_FOCUS)
  return (
    <div
      ref={root}
      tabIndex={-1}
      className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-scrim p-4"
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation()
          onClose()
          return
        }
        trap(event)
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="How to run a relay" data-relay-instructions="" className="flex max-h-[90dvh] w-full max-w-[720px] flex-col rounded-palette bg-surface shadow-pop" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <strong className="text-pane-title text-ink">How to run a relay</strong>
          <Press kind="quiet" icon="x" onClick={onClose}>
            Close
          </Press>
        </div>
        <div tabIndex={0} className="min-h-0 overflow-y-auto px-4 pb-4">
          <Markdown text={INSTRUCTIONS} drawnIn="page" />
        </div>
      </div>
    </div>
  )
}

function HowTo() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Press kind="quiet" icon="read" onClick={() => setOpen(true)}>
        How to run a relay
      </Press>
      {open ? <Instructions onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function RunsRelay({ runs, copy }: { readonly runs: string; readonly copy: Copy }) {
  const [said, setSaid] = useState<string | null>(null)
  const [why, setWhy] = useState<string | null>(null)
  const copied = (): void => {
    if (copy.kind === "none") return
    copy.copy(runs).then(
      () => {
        setWhy(null)
        setSaid("Copied the line.")
      },
      () => setWhy("The clipboard refused."),
    )
  }
  return (
    <>
      <code data-phone-runs="" className="block w-full select-all break-all rounded-press bg-card px-2 py-1 font-mono text-meta text-ink">
        {runs}
      </code>
      {copy.kind === "clipboard" ? (
        <Press kind="quiet" icon="copy" onClick={copied}>
          Copy the line
        </Press>
      ) : null}
      <Note notice={why === null ? null : { words: why, tone: "error" }} />
      {why === null && said !== null ? <Note notice={{ words: said, tone: "info" }} /> : null}
    </>
  )
}

function Advice({ advice, refused, copy }: { readonly advice: RelayAdvice | null; readonly refused: string | null; readonly copy: Copy }) {
  const why = refused ?? (advice?.kind === "refused" ? advice.why : null)
  if (why === null && advice === null) return null
  return (
    <div className="flex flex-col items-start gap-2 py-2">
      {why === null && advice?.kind === "unset" ? (
        <>
          <p className={ADVICE}>{RELAY_REACH}</p>
          <p className={ADVICE}>{RELAY_RUN}</p>
          <RunsRelay runs={advice.runs} copy={copy} />
        </>
      ) : null}
      {why === null ? null : <Note notice={{ words: why, tone: "error" }} />}
      <p className={ADVICE}>{RELAY_HTTPS}</p>
      <HowTo />
    </div>
  )
}

function Relay({ written, advice, copy, onSave }: { readonly written: string; readonly advice: RelayAdvice | null; readonly copy: Copy; readonly onSave: (relay: string) => Promise<string | null> }) {
  const [draft, setDraft] = useState(written)
  const [refused, setRefused] = useState<string | null>(null)
  useEffect(() => setDraft(written), [written])
  const save = async (): Promise<void> => setRefused(await onSave(draft.trim()))
  return (
    <div data-phone-relay="">
      <div className={cx(ROW, "flex-wrap")}>
        <label htmlFor="phone-relay" className="w-[150px] flex-none break-words text-ink">
          The relay's address
        </label>
        <input
          id="phone-relay"
          type="text"
          {...TYPED}
          placeholder="https://relay.example"
          value={draft}
          className={INPUT}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) void save()
          }}
        />
        {draft.trim() === written ? null : (
          <Press kind="quiet" icon="check" onClick={() => void save()}>
            Save
          </Press>
        )}
      </div>
      <Advice advice={advice} refused={refused} copy={copy} />
    </div>
  )
}

const toneOf = (view: PhoneView): "error" | "info" | "quiet" => {
  if (view.tone === "refused") return "error"
  return view.tone === "working" ? "info" : "quiet"
}

function Said({ view }: { readonly view: PhoneView }) {
  const tone = toneOf(view)
  if (tone === "quiet")
    return (
      <p role="status" data-phone-said="" className="m-0 break-words py-1 text-meta text-muted">
        {view.words}
      </p>
    )
  return <Note notice={{ words: view.words, tone }} />
}

export function PhoneSection({ calls, machine, now }: { readonly calls: PhoneCalls; readonly machine: string; readonly now: number }) {
  const { reading, reread } = usePhone(calls.state)
  const [why, setWhy] = useState<string | null>(null)
  const view = phoneView(reading, now)
  const act = async (call: () => Promise<Answer | Refused | Waits>): Promise<void> => {
    setWhy(noticeOf(await call()))
    await reread()
  }
  const pair = async (): Promise<void> => {
    const outcome = outcomeOf(await calls.pair())
    setWhy(outcome.kind === "answer" ? null : outcome.why)
    await reread()
  }
  const saveRelay = async (relay: string): Promise<string | null> => {
    const refused = noticeOf(await calls.write(PHONE_RELAY_SETTING, relay))
    await reread()
    return refused
  }
  const devices: readonly Shown[] = view.devices.map((device) => ({ ...device, revoke: () => calls.revoke(device.id) }))
  return (
    <section aria-label="The phone" data-phone={machine} className="px-[10px]">
      <h3 className="m-0 mt-2 flex h-7 items-center text-meta font-medium text-muted">The phone</h3>
      {view.relay?.kind === "refused" ? null : <Said view={view} />}
      {view.setting === null ? null : (
        <>
          <div className={cx(ROW, "flex-wrap")}>
            <span className="min-w-0 flex-1 break-words">{view.setting.on ? "The phone is on" : "The phone is off"}</span>
            <Press kind="quiet" icon={view.setting.on ? "square" : "play"} onClick={() => void act(() => calls.write(PHONE_ON_SETTING, view.setting?.on === true ? "off" : "on"))}>
              {view.setting.on ? "Turn off" : "Turn on"}
            </Press>
          </div>
          <Relay written={view.setting.relay} advice={view.relay} copy={calls.copy} onSave={saveRelay} />
        </>
      )}
      {view.canPair ? (
        <div className="flex flex-wrap items-center gap-2 py-2">
          {view.ended === null ? (
            <Press kind="primary" icon="plus" onClick={() => void pair()}>
              {view.pairing === null ? "Pair a phone" : "A new pairing code"}
            </Press>
          ) : null}
          {view.devices.length === 0 ? null : <Rekey act={act} rekey={calls.rekey} />}
        </div>
      ) : null}
      <Note notice={why === null ? null : { words: why, tone: "error" }} />
      {view.pairing === null ? null : <PairingShown pairing={view.pairing} copy={calls.copy} />}
      {view.pairing === null && view.ended !== null ? (
        <div data-phone-ended="" className="flex flex-col items-start gap-2 py-2">
          <p className="m-0 break-words text-meta text-ink">{view.ended}</p>
          <Press kind="primary" icon="plus" onClick={() => void pair()}>
            A new pairing code
          </Press>
        </div>
      ) : null}
      {devices.map((device) => (
        <Device key={device.id} device={device} act={act} />
      ))}
    </section>
  )
}
