import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import type { Client } from "../../../../packages/client/src/index"
import { forgetPairing, keepPairing, keptPairing, linkRead, pairFrom, unpairFrom, type Keep, type LinkRefused, type Pairing, type Unpaired } from "../../../../packages/client/src/pairing"
import { relayClient, type RelayClient, type RelayReach, type RelayState } from "../../../../packages/client/src/relay"
import type { Handed } from "../../../../packages/client/src/sealed"
import type { WireOurs } from "../../../../packages/protocol/src/wire"
import { openTicket, pushKey } from "../../../../packages/protocol/src/notifications"
import { HOME_NAME } from "../../../../packages/view/src/index"
import { phoneWordsFor, type Held, type LineShown, type Offer, type OfferPress, type Named, type OfferShown, type Pairing as PairingProgress, type PhoneWords, type Progress } from "../../../../packages/view/src/phone-line"
import type { Clock, Cryptography } from "../../../../packages/world/src/index"
import type { Every } from "../conversation/transcript"
import { cx, Icon, type IconName } from "../kit/icons"
import { FOCUS_RING, pressClass, type PressKind } from "../kit/primitives"
import { nativeReach, NO_NATIVE, type Arrival, type GardenReach, type NativePhone } from "../kit/offered"
import { TendMark } from "../kit/wordmark"
import { Sprite } from "../face/sprite"
import { heldArrivals, type HeldArrivals } from "./arrivals"
import { Sharing } from "./share"
import { BottomSheet, SheetPresses, SURFACE_EVERY_MS, TendyBubble, usePushTold } from "./native"
import { ForgetPairing } from "./this-phone"
import { NO_SURFACE, openedOf, type Asked, type Pin, type Surface, type SurfaceAsk, type SurfaceRead } from "./surface"

export type Links = {
  readonly take: () => Promise<string | null>
  readonly shown: (again: () => void) => () => void
  readonly surface: Surface
}

export type PhoneAppProps = {
  readonly keep: Keep
  readonly reach: RelayReach
  readonly ours: WireOurs
  readonly named: Named
  readonly links: Links
  readonly clock: Clock
  readonly every: Every
  readonly garden: (client: Client, reach: GardenReach) => ReactNode
}

const TICK_MS = 1_000
const RECONNECT_GRACE_MS = 5_000

const SAFE_PAGE = "min-h-dvh bg-paper pt-[max(var(--safe-area-inset-top),24px)] pr-[max(var(--safe-area-inset-right),20px)] pb-[max(var(--safe-area-inset-bottom),24px)] pl-[max(var(--safe-area-inset-left),20px)] text-ink"

const STEP = "relative min-h-7 pl-10 [counter-increment:step] before:absolute before:top-0 before:left-0 before:flex before:size-7 before:items-center before:justify-center before:rounded-full before:bg-accent-wash before:text-meta before:font-semibold before:text-accent-text before:content-[counter(step)]"

type FieldRefused = LinkRefused["kind"] | "empty"

const FIELD_REFUSED: Readonly<Record<FieldRefused, string>> = {
  empty: "Paste the link first.",
  "not-a-link": "That is not a pairing link. It starts with tend://pair.",
  "too-long": "That is too long to be a pairing link.",
}

const fieldRefusal = (pasted: string): FieldRefused | null => {
  if (pasted.trim() === "") return "empty"
  const read = linkRead(pasted)
  return read.kind === "link" ? null : read.kind
}

function PairingScreen({ words, progress, onLink }: { readonly words: PhoneWords; readonly progress: PairingProgress | null; readonly onLink: (link: string) => void }) {
  const [pasted, setPasted] = useState("")
  const [refused, setRefused] = useState<FieldRefused | null>(null)
  const input = useRef<HTMLInputElement | null>(null)
  const field = useId()
  const error = useId()
  const shown = progress === null ? null : words.pairing(progress)
  const working = progress?.kind === "working"
  const submit = (event: { preventDefault(): void }): void => {
    event.preventDefault()
    const refusal = fieldRefusal(pasted)
    setRefused(refusal)
    if (refusal !== null) return input.current?.focus()
    onLink(pasted)
  }
  return (
    <main data-app="" data-phone-pairing="" className={cx(SAFE_PAGE, "flex flex-col")}>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 tablet:my-auto tablet:flex-none tablet:gap-8">
        <header className="flex flex-col items-center gap-3 pt-4 text-center">
          <div className="text-accent-text"><TendMark /></div>
          <Sprite palette="home" size="big" pose="presenting" ahead={null} />
          <h1 className="m-0 text-page-heading font-semibold touch:text-garden-title">{words.heading}</h1>
        </header>
        <ol role="list" className="m-0 flex list-none flex-col gap-4 rounded-card border border-line bg-surface p-4 text-prose [counter-reset:step]">
          {words.steps.map((step) => (
            <li key={step} className={STEP}>
              {step}
            </li>
          ))}
        </ol>
        {shown === null ? null : (
          <p role={shown.tone === "refused" ? "alert" : "status"} className={cx("m-0 text-ui wrap-anywhere", shown.tone === "refused" ? "text-red" : "text-muted")}>
            {shown.words}
          </p>
        )}
        <form noValidate className="mt-auto flex flex-col gap-2 tablet:mt-0" onSubmit={submit}>
          <label htmlFor={field} className="text-ui text-muted">
            Or paste the pairing link
          </label>
          {refused === null ? null : (
            <p id={error} role="alert" className="m-0 text-meta text-red">
              {FIELD_REFUSED[refused]}
            </p>
          )}
          <input
            ref={input}
            id={field}
            aria-invalid={refused !== null}
            aria-describedby={refused === null ? undefined : error}
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="tend://pair?…"
            value={pasted}
            onChange={(event) => {
              setPasted(event.target.value)
              setRefused(null)
            }}
            className={cx("min-h-11 rounded-press border border-input-line bg-card px-3 text-touch text-ink", FOCUS_RING)}
          />
          <button type="submit" disabled={working} className={cx(pressClass("primary"), "w-full justify-center")}>
            <Icon name="check" size={14} />
            Pair
          </button>
        </form>
      </div>
    </main>
  )
}

function LineWords({ shown, heading, onTry, onPair }: { readonly shown: LineShown; readonly heading: "h1" | "h2"; readonly onTry: () => void; readonly onPair: () => void }) {
  const Heading = heading
  return (
    <>
      <Heading className={cx("m-0 font-semibold", heading === "h1" ? "text-page-heading" : "text-row-title")}>{shown.title}</Heading>
      <p className="m-0 text-ui wrap-anywhere">{shown.words}</p>
      {shown.doing === null ? null : (
        <p role="status" className="m-0 text-meta text-muted">
          {shown.doing}
        </p>
      )}
      {shown.press === "try" ? (
        <span>
          <button type="button" className={pressClass("quiet")} onClick={onTry}>
            <Icon name="retry" size={14} />
            Try now
          </button>
        </span>
      ) : null}
      {shown.press === "pair" ? (
        <span>
          <button type="button" className={pressClass("primary")} onClick={onPair}>
            <Icon name="machine" size={14} />
            Pair again
          </button>
        </span>
      ) : null}
    </>
  )
}

const useLineNotice = (state: RelayState, seen: boolean, { clock, every, onShown, words }: PairedProps): LineShown | null => {
  const reconnecting = seen && (state.kind === "waiting" || state.kind === "dialling" || state.kind === "sealing" || state.kind === "proving")
  const [elapsed, setElapsed] = useState(false)
  useEffect(() => {
    if (!reconnecting) return setElapsed(false)
    const show = () => setElapsed(true)
    let timer = clock.setTimeout(show, RECONNECT_GRACE_MS)
    const stop = onShown(() => {
      setElapsed(false)
      clock.clearTimeout(timer)
      timer = clock.setTimeout(show, RECONNECT_GRACE_MS)
    })
    return () => {
      stop()
      clock.clearTimeout(timer)
    }
  }, [clock, onShown, reconnecting])

  const quiet = reconnecting && !elapsed
  const counting = state.kind === "waiting" && !quiet
  const [, tick] = useState(0)
  useEffect(() => counting ? every(TICK_MS, () => tick((n) => n + 1)) : undefined, [counting, every])
  return quiet ? null : words.line(state, clock.now())
}

const pinnedArrival = (pin: Pin | null): Arrival => (pin === null ? { kind: "home" } : { kind: "tendy", tendy: pin.id })

type PairedProps = {
  readonly words: PhoneWords
  readonly client: RelayClient
  readonly pairing: Pairing
  readonly crypto: Cryptography
  readonly clock: Clock
  readonly every: Every
  readonly garden: PhoneAppProps["garden"]
  readonly native: NativePhone
  readonly onShown: Links["shown"]
  readonly arrivals: HeldArrivals
  readonly piece: Surface["piece"]
  readonly onAsk: (ask: SurfaceAsk) => Promise<Asked>
  readonly onForget: () => void
  readonly onLeave: () => Promise<void>
}

function Paired(props: PairedProps) {
  const { words, client, pairing, crypto, garden, native, arrivals, onShown, piece, onAsk, onForget, onLeave } = props
  const state = useSyncExternalStore(client.watch, client.state)
  const [seen, setSeen] = useState(false)
  if (state.kind === "up" && !seen) setSeen(true)
  const shown = useLineNotice(state, seen, props)
  const read = native.kind === "native" ? native.read : null
  const keyOf = useCallback(() => pushKey(crypto, pairing.key.secret, pairing.device), [crypto, pairing])
  const pushFailure = usePushTold(client, state.kind === "up", read === null ? null : read.push, keyOf)
  const [later, setLater] = useState<string | null>(null)
  useEffect(() => later === null ? undefined : onShown(() => setLater(null)), [later, onShown])
  const share = read === null || read.share === null || read.share.id === later ? null : read.share
  useEffect(() => {
    if (share !== null && arrivals.next() === null) arrivals.hand({ kind: "share" })
  }, [arrivals, share?.id])
  const pin = read === null ? null : read.pin
  const bubbled = read !== null && read.platform === "ios" && read.bubble
  const reach = useMemo(() => nativeReach({ name: pairing.name, relay: pairing.relay, words, forget: onLeave }, native.kind === "native" ? { ...native, pushFailure } : native, arrivals), [pairing, words, onLeave, native, arrivals, pushFailure])
  if (!seen && shown !== null)
    return (
      <main data-app="" data-phone-line="" className={cx(SAFE_PAGE, "flex flex-col justify-center gap-3")}>
        <LineWords shown={shown} heading="h1" onTry={client.again} onPair={onForget} />
        {shown.press === "pair" ? null : <ForgetPairing name={pairing.name} words={words} onForget={onLeave} />}
      </main>
    )
  return (
    <>
      <Sharing share={share} read={piece} call={client.call} ack={(id) => onAsk({ kind: "ack", id })} later={setLater}>
        {garden(client, reach)}
      </Sharing>
      {bubbled && share === null ? <TendyBubble name={pin === null ? HOME_NAME : pin.name} onOpen={() => arrivals.hand(pinnedArrival(pin))} /> : null}
      {shown === null ? null : (
        <section data-phone-line="" aria-label={shown.title} className="fixed inset-x-0 bottom-0 z-50 flex flex-col gap-2 border-t border-line-strong bg-surface px-5 pt-4 pb-[max(var(--safe-area-inset-bottom),16px)] text-ink">
          <LineWords shown={shown} heading="h2" onTry={client.again} onPair={onForget} />
        </section>
      )}
    </>
  )
}

type ArrivedLink = { readonly link: string; readonly offer: Offer; readonly arrival: symbol }

const sheetOf = (link: string, shown: PairingProgress | null, arrival: symbol): ArrivedLink | null => (shown === null ? null : { link, offer: shown, arrival })

type Replacing = { readonly kind: "first" } | { readonly kind: "instead"; readonly old: RelayClient | null }

const leftBefore = (old: RelayClient | null, clock: Clock): Promise<Unpaired> => (old === null ? Promise.resolve("unconfirmed") : unpairFrom(old, clock))

const OFFER_PRESSES: Readonly<Record<OfferPress, { readonly label: string; readonly icon: IconName; readonly kind: PressKind }>> = {
  pair: { label: "Pair with the computer", icon: "machine", kind: "primary" },
  replace: { label: "Pair with this instead", icon: "machine", kind: "primary" },
  keep: { label: "Keep this pairing", icon: "check", kind: "quiet" },
  close: { label: "Close", icon: "x", kind: "quiet" },
}

const isDismissal = (press: OfferPress): boolean => press === "keep" || press === "close"

function CodeToCompare({ code }: { readonly code: string }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-press border border-line bg-paper px-4 py-3 touch:py-4">
      <span className="text-meta text-muted">Code</span>
      <span data-phone-code="" className="font-mono text-page-heading font-semibold tracking-[0.18em] touch:text-garden-title">
        {code}
      </span>
    </div>
  )
}

function OfferSheet({ shown, onPress }: { readonly shown: OfferShown; readonly onPress: (press: OfferPress) => void }) {
  const dismissal = shown.presses.find(isDismissal)
  return (
    <BottomSheet title={shown.title} onDismiss={dismissal === undefined ? null : () => onPress(dismissal)}>
      {shown.code === null ? null : <CodeToCompare code={shown.code} />}
      <p role={shown.tone === "refused" ? "alert" : "status"} className="m-0 text-ui wrap-anywhere">
        {shown.words}
      </p>
      {shown.presses.length === 0 ? null : <SheetPresses presses={shown.presses.map((press) => ({ key: press, ...OFFER_PRESSES[press], onPress: () => onPress(press) }))} />}
    </BottomSheet>
  )
}

const heldOf = (pairing: Pairing | null, progress: PairingProgress | null): Held => {
  if (pairing !== null) return { kind: "kept", relay: pairing.relay }
  if (progress?.kind === "working") return { kind: "pairing", relay: progress.relay }
  return { kind: "none" }
}

export function PhoneApp({ keep, reach, ours, named, links, clock, every, garden }: PhoneAppProps) {
  const { name, device } = named
  const words = useMemo(() => phoneWordsFor(device), [device])
  const [first] = useState(() => keptPairing(keep))
  const [pairing, setPairing] = useState<Pairing | null>(first.kind === "kept" ? first.pairing : null)
  const [progress, setProgress] = useState<PairingProgress | null>(first.kind === "spoiled" ? { kind: "ended", ended: { kind: "spoiled" } } : null)
  const [arrived, setArrived] = useState<ArrivedLink | null>(null)
  const [client, setClient] = useState<RelayClient | null>(null)
  const paired = pairing !== null
  const { surface } = links
  const [native, setNative] = useState<SurfaceRead | null>(null)
  const arrivals = useMemo(heldArrivals, [pairing])
  const latest = useRef({ pairing, arrivals })
  latest.current = { pairing, arrivals }
  const nativeHeld = useRef("")
  const nativeEpoch = useRef(0)
  const clearNative = useCallback(async (): Promise<Asked> => {
    if (surface === NO_SURFACE) return { kind: "done" }
    nativeEpoch.current++
    const result = await surface.ask({ kind: "clear" })
    nativeEpoch.current++
    if (result.kind === "done") {
      nativeHeld.current = ""
      setNative(null)
    }
    return result
  }, [surface])

  const openedNative = useCallback(
    async (link: string, pin: Pin | null): Promise<void> => {
      const { pairing: at, arrivals: to } = latest.current
      const asked = openedOf(link)
      if (at === null || asked.kind === "none") return
      if (asked.kind === "pinned") return to.hand(pinnedArrival(pin))
      const tendy = await openTicket(reach.crypto, await pushKey(reach.crypto, at.key.secret, at.device), asked.ticket)
      if (latest.current.pairing === at) to.hand(tendy === null ? { kind: "elsewhere" } : { kind: "question", tendy })
    },
    [reach],
  )

  const readNative = useCallback(async (): Promise<void> => {
    const epoch = nativeEpoch.current
    const owner = latest.current.pairing
    const read = await surface.read()
    if (read === null || epoch !== nativeEpoch.current || latest.current.pairing !== owner) return
    if (owner === null) {
      if (read.pin !== null || read.share !== null || read.bubble || (read.push.kind !== "off" && read.push.kind !== "unavailable")) await clearNative()
      return
    }
    const held: SurfaceRead = { ...read, open: null }
    const heldText = JSON.stringify(held)
    if (heldText !== nativeHeld.current) {
      nativeHeld.current = heldText
      setNative(held)
    }
    if (read.open !== null) void openedNative(read.open, read.pin)
  }, [surface, openedNative, clearNative])

  const askNative = useCallback(
    async (ask: SurfaceAsk): Promise<Asked> => {
      const said = await surface.ask(ask)
      await readNative()
      return said
    },
    [surface, readNative],
  )

  const nativePhone = useMemo<NativePhone>(() => (native === null ? NO_NATIVE : { kind: "native", pushFailure: null, read: native, ask: askNative }), [native, askNative])

  useEffect(() => every(SURFACE_EVERY_MS, () => void readNative()), [every, readNative])

  const flight = useRef<AbortController | null>(null)
  const handed = useRef<{ readonly pairing: Pairing; readonly line: Handed } | null>(null)

  const pairWith = useCallback(
    (link: string, show: (progress: PairingProgress | null) => void, replacing: Replacing): void => {
      const read = linkRead(link)
      if (read.kind !== "link") return show({ kind: "ended", ended: read })
      flight.current?.abort()
      const mine = new AbortController()
      flight.current = mine
      const { relay } = read.link
      const shownIfMine = (progress: Progress): void => {
        if (flight.current === mine) show(progress)
      }
      shownIfMine({ kind: "working", step: "dialling", relay })
      void pairFrom(link, name, reach, ours, (step) => shownIfMine({ kind: "working", step, relay }), mine.signal).then(async (outcome) => {
        const dropped = (): void => {
          if (outcome.kind === "paired") outcome.line.close()
        }
        if (flight.current !== mine) return dropped()
        if (outcome.kind !== "paired") {
          flight.current = null
          return show({ kind: "ended", ended: outcome })
        }
        const kept = keptPairing(keep)
        if (kept.kind === "kept" && replacing.kind === "first") {
          dropped()
          flight.current = null
          show(null)
          return setPairing(kept.pairing)
        }
        const cleared = await clearNative()
        if (flight.current !== mine || mine.signal.aborted) return dropped()
        const written = cleared.kind === "refused" ? cleared : keepPairing(keep, outcome.pairing)
        if (written.kind === "refused") {
          dropped()
          flight.current = null
          return show({ kind: "ended", ended: { kind: "unkept", why: written.why } })
        }
        const left = replacing.kind === "instead" ? await leftBefore(replacing.old, clock) : "confirmed"
        if (flight.current !== mine || mine.signal.aborted) return dropped()
        flight.current = null
        handed.current = { pairing: outcome.pairing, line: outcome.line }
        show(left === "confirmed" ? null : { kind: "unconfirmed" })
        setPairing(outcome.pairing)
      })
    },
    [clock, keep, name, ours, reach, clearNative],
  )

  useEffect(() => () => flight.current?.abort(), [])

  const linkArrived = useCallback(
    (link: string): void => {
      const read = linkRead(link)
      if (read.kind === "link") return setArrived({ link, offer: { kind: "offered", link: read.link }, arrival: Symbol(link) })
      if (!paired && flight.current === null) return setProgress({ kind: "ended", ended: read })
      setArrived({ link, offer: { kind: "ended", ended: read }, arrival: Symbol(link) })
    },
    [paired],
  )

  useEffect(() => {
    if (pairing === null) return
    const held = handed.current
    handed.current = null
    if (held !== null && held.pairing !== pairing) held.line.close()
    const made = relayClient(pairing, reach, ours, words.tooBig, held !== null && held.pairing === pairing ? held.line : null)
    setClient(made)
    return () => {
      made.stop()
      setClient(null)
    }
  }, [pairing, reach, ours, words])

  useEffect(() => {
    const opened = (): void => {
      void links.take().then((link) => {
        if (link !== null) linkArrived(link)
      })
      void readNative()
    }
    opened()
    return links.shown(() => {
      opened()
      client?.again()
    })
  }, [links, linkArrived, client, readNative])

  const forget = useCallback((): void => {
    flight.current?.abort()
    flight.current = null
    forgetPairing(keep)
    setArrived(null)
    setPairing(null)
    void clearNative()
  }, [keep, clearNative])

  const leave = useCallback(async (): Promise<void> => {
    const left = client === null ? "unconfirmed" : await unpairFrom(client, clock)
    forget()
    setProgress(left === "confirmed" ? null : { kind: "unconfirmed" })
  }, [client, clock, forget])

  const pressed = (press: OfferPress): void => {
    if (arrived === null || press === "keep" || press === "close") return setArrived(null)
    const { link, arrival } = arrived
    if (pairing === null) {
      setArrived(null)
      return pairWith(link, setProgress, { kind: "first" })
    }
    const shownIfShowing = (shown: PairingProgress | null): void => setArrived((now) => (now?.arrival === arrival ? sheetOf(link, shown, arrival) : now))
    pairWith(link, shownIfShowing, { kind: "instead", old: client })
  }

  const offerSheet = arrived === null ? null : <OfferSheet shown={words.offer(arrived.offer, heldOf(pairing, progress))} onPress={pressed} />

  if (pairing === null)
    return (
      <>
        <PairingScreen words={words} progress={progress} onLink={linkArrived} />
        {offerSheet}
      </>
    )
  if (client === null) return null
  return (
    <>
      <Paired key={pairing.device + pairing.route} words={words} client={client} pairing={pairing} crypto={reach.crypto} clock={clock} every={every} garden={garden} native={nativePhone} arrivals={arrivals} onShown={links.shown} piece={surface.piece} onAsk={askNative} onForget={forget} onLeave={leave} />
      {offerSheet}
    </>
  )
}
