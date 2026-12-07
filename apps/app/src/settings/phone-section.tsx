import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"

import README from "../../../relay/README.md?raw"

import type { Call, Refused, Waits } from "../../../../packages/client/src/index"
import { SettingId, type Answer, type Json } from "../../../../packages/protocol/src/index"
import { PHONE_ON_SETTING, PHONE_RELAY_SETTING, type Pairing, type PhoneShown } from "../../../../packages/protocol/src/phone"
import { phoneView, RELAY_HTTPS, RELAY_RUN, relayInstructions, type PhoneDeviceView, type PhonePairingView, type PhoneReading, type PhoneView, type RelayAdvice } from "../../../../packages/view/src/phone"
import { QrCode } from "../kit/qr-code"
import { CodeLine } from "../kit/code-line"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, Press, TYPED } from "../kit/primitives"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "../kit/use-overlay-focus"
import { useAskedWhileSeen } from "../kit/asked-while-seen"
import { noticeOf, outcomeOf } from "../outcome"
import { Markdown } from "../transcript/markdown"
import { Note } from "./note"
import { PairingCode } from "./pairing-code"
import { LABEL, MARK, ROW } from "./row"
import { RecordLine, Records } from "../kit/records"
import { Switch } from "../kit/switch"

export const PHONE_REACHES = "A phone reaches this machine"

export const PHONE_SETTINGS = new Set<string>([PHONE_ON_SETTING, PHONE_RELAY_SETTING])

export const PHONE_EVERY_MS = 1_000


export type Copy = (text: string) => Promise<void>

export type PhoneCalls = {
  readonly state: () => Promise<PhoneShown | Refused | Waits>
  readonly write: (id: string, value: Json) => Promise<Answer | Refused | Waits>
  readonly pair: () => Promise<Pairing | Refused | Waits>
  readonly revoke: (device: string) => Promise<Answer | Refused | Waits>
  readonly rekey: () => Promise<Answer | Refused | Waits>
  readonly copy: Copy
}

const INSTRUCTIONS = relayInstructions(README)

export const phoneCalls = (call: Call, machine: string, copy: Copy): PhoneCalls => ({
  state: () => call("phone.state", { machine }),
  write: (id, value) => call("settings.writeOn", { machine, id: SettingId.spelled(id), path: [], value }),
  pair: () => call("phone.pair", { machine }),
  revoke: (device) => call("phone.revoke", { machine, device }),
  rekey: () => call("phone.rekey", { machine }),
  copy,
})

const readingOf = (called: PhoneShown | Refused | Waits): PhoneReading => {
  const outcome = outcomeOf(called)
  return outcome.kind === "answer" ? { kind: "read", shown: outcome.answer } : { kind: "refused", why: outcome.why }
}

const usePhone = (read: () => Promise<PhoneShown | Refused | Waits>, box: HTMLElement | null): { readonly reading: PhoneReading; readonly reread: () => Promise<void> } => {
  const [reading, setReading] = useState<PhoneReading>({ kind: "reading" })
  const reread = useCallback(async (): Promise<void> => {
    setReading(readingOf(await read()))
  }, [read])
  useAskedWhileSeen(box, PHONE_EVERY_MS, read, (called) => {
    setReading(readingOf(called))
    return "again"
  }, null)
  return { reading, reread }
}

const INPUT = cx("h-6 touch:min-h-11 min-w-0 touch:min-w-[min(220px,100%)] flex-1 rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink placeholder:text-faint", FOCUS_RING)

function PairingShown({ pairing, copy }: { readonly pairing: PhonePairingView; readonly copy: Copy }) {
  return (
    <div data-phone-pairing="" className="flex flex-col gap-2 py-2">
      <QrCode text={pairing.link} label="The pairing code, to scan with the phone" />
      <PairingCode code={pairing.code} />
      <div data-phone-link="">
        <CodeLine code={pairing.link} word="Copy the link" copy={copy} />
      </div>
      <span className="text-meta text-muted">{pairing.ends}</span>
    </div>
  )
}

type Shown = PhoneDeviceView & { readonly revoke: () => Promise<Answer | Refused | Waits> }

function Device({ device, act }: { readonly device: Shown; readonly act: (call: () => Promise<Answer | Refused | Waits>) => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  return (
    <RecordLine busy={false}
      marks={{ "data-phone-device": device.id }}
      title={
        <>
          <span className="text-faint">
            <Icon name="machine" size={13} />
          </span>
          <span className="font-medium">{device.name}</span>
        </>
      }
      from={null}
      ends={
        <>
          <span className={MARK}>{device.seen}</span>
          <span className={MARK}>{device.paired}</span>
          {asking ? null : (
            <Press kind="ghost" icon="trash" onClick={() => setAsking(true)}>
              Revoke
            </Press>
          )}
        </>
      }
      under={
        asking ? (
          <div data-phone-confirm="" className="flex flex-wrap items-center gap-2">
            <span className="break-words text-meta text-ink">{`${device.name} will no longer reach this daemon, and its open line ends now.`}</span>
            <Press kind="danger" icon="trash" onClick={() => void act(() => device.revoke())}>
              {`Revoke ${device.name}`}
            </Press>
            <Press kind="ghost" icon="x" onClick={() => setAsking(false)}>
              Keep it
            </Press>
          </div>
        ) : null
      }
    />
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
  return (
    <div data-phone-runs="" className="w-full">
      <CodeLine code={runs} word="Copy the line" copy={copy} />
    </div>
  )
}

function Advice({ advice, refused, copy }: { readonly advice: RelayAdvice | null; readonly refused: string | null; readonly copy: Copy }) {
  const why = refused ?? (advice?.kind === "refused" ? advice.why : null)
  if (why === null && advice === null) return null
  return (
    <div className="flex flex-col items-start gap-2 py-2">
      {why === null && advice?.kind === "unset" ? (
        <>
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
        <label htmlFor="phone-relay" className="w-[150px] flex-none break-words font-semibold text-ink">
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

const NOTE_TONE: Readonly<Record<PhoneView["tone"], "error" | "info" | "quiet" | null>> = { off: null, quiet: "quiet", working: "info", refused: "error" }

function Said({ view }: { readonly view: PhoneView }) {
  const tone = NOTE_TONE[view.tone]
  if (tone === null) return null
  if (tone === "quiet")
    return (
      <p role="status" data-phone-said="" className="m-0 break-words py-1 text-meta text-muted">
        {view.words}
      </p>
    )
  return <Note notice={{ words: view.words, tone }} />
}

function PairPresses({ view, onPair, rekey }: { readonly view: PhoneView; readonly onPair: () => void; readonly rekey: ReactNode }) {
  return (
    <>
      {view.ended === null ? (
        <Press kind="primary" icon="plus" onClick={onPair}>
          {view.pairing === null ? "Pair a phone" : "A new pairing code"}
        </Press>
      ) : null}
      {rekey}
    </>
  )
}

export type PhonePress = { readonly kind: "setting"; readonly id: string; readonly value: Json } | { readonly kind: "pair" }

export type AskedFirst = (press: PhonePress) => Promise<boolean>

export function PhoneSection({ calls, asked, machine, now }: { readonly calls: PhoneCalls; readonly asked: AskedFirst; readonly machine: string; readonly now: number }) {
  const [box, setBox] = useState<HTMLElement | null>(null)
  const { reading, reread } = usePhone(calls.state, box)
  const [why, setWhy] = useState<string | null>(null)
  const view = phoneView(reading, now)
  const act = async (call: () => Promise<Answer | Refused | Waits>): Promise<void> => {
    setWhy(noticeOf(await call()))
    await reread()
  }
  const pair = async (): Promise<void> => {
    if (!(await asked({ kind: "pair" }))) return
    const outcome = outcomeOf(await calls.pair())
    setWhy(outcome.kind === "answer" ? null : outcome.why)
    await reread()
  }
  const saveRelay = async (relay: string): Promise<string | null> => {
    if (!(await asked({ kind: "setting", id: PHONE_RELAY_SETTING, value: relay }))) return null
    const refused = noticeOf(await calls.write(PHONE_RELAY_SETTING, relay))
    await reread()
    return refused
  }
  const flip = async (on: boolean): Promise<void> => {
    const value = on ? "on" : "off"
    if (await asked({ kind: "setting", id: PHONE_ON_SETTING, value })) await act(() => calls.write(PHONE_ON_SETTING, value))
  }
  const devices: readonly Shown[] = view.devices.map((device) => ({ ...device, revoke: () => calls.revoke(device.id) }))
  return (
    <section ref={setBox} aria-label="The phone" data-phone={machine} className="pb-2">
      {view.relay?.kind === "refused" ? null : <Said view={view} />}
      {view.setting === null ? null : (
        <>
          <div className={cx(ROW, "flex-wrap")}>
            <span className={LABEL}>{PHONE_REACHES}</span>
            <Switch label={PHONE_REACHES} on={view.setting.on} onFlip={(on) => void flip(on)} />
          </div>
          <Relay written={view.setting.relay} advice={view.relay} copy={calls.copy} onSave={saveRelay} />
        </>
      )}
      {view.canPair || devices.length > 0 ? (
        <Records
          name="Paired phones"
          mark={null}
          head={view.canPair ? <PairPresses view={view} onPair={() => void pair()} rekey={view.devices.length === 0 ? null : <Rekey act={act} rekey={calls.rekey} />} /> : null}
          rows={devices.map((device) => (
            <Device key={device.id} device={device} act={act} />
          ))}
          empty="No phone is paired yet."
        />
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
    </section>
  )
}
