import { useCallback, useEffect, useId, useState, useSyncExternalStore, type ReactNode } from "react"

import type { Client } from "../../../../packages/client/src/index"
import { forgetPairing, keptPairing, linkRead, pairFrom, type Keep, type Pairing } from "../../../../packages/client/src/pairing"
import { relayClient, type RelayClient, type RelayReach, type RelayState } from "../../../../packages/client/src/relay"
import type { WireOurs } from "../../../../packages/protocol/src/wire"
import { lineShown, PAIRING_STEPS, pairingShown, type LineShown, type Pairing as PairingProgress } from "../../../../packages/view/src/phone-line"
import type { Clock } from "../../../../packages/world/src/index"
import type { Every } from "../conversation/transcript"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, pressClass } from "../kit/primitives"
import { ThisPhoneContext } from "./this-phone"

export type Links = {
  readonly take: () => Promise<string | null>
  readonly shown: (again: () => void) => () => void
}

export type PhoneAppProps = {
  readonly keep: Keep
  readonly reach: RelayReach
  readonly ours: WireOurs
  readonly name: string
  readonly links: Links
  readonly clock: Clock
  readonly every: Every
  readonly garden: (client: Client) => ReactNode
}

const TICK_MS = 1_000

const SAFE_PAGE = "min-h-dvh bg-paper pt-[max(env(safe-area-inset-top),24px)] pr-[max(env(safe-area-inset-right),20px)] pb-[max(env(safe-area-inset-bottom),24px)] pl-[max(env(safe-area-inset-left),20px)] text-ink"

function PairingScreen({ progress, onLink }: { readonly progress: PairingProgress | null; readonly onLink: (link: string) => void }) {
  const [pasted, setPasted] = useState("")
  const field = useId()
  const shown = progress === null ? null : pairingShown(progress)
  const working = progress?.kind === "working"
  const submit = (event: { preventDefault(): void }): void => {
    event.preventDefault()
    onLink(pasted)
  }
  return (
    <main data-app="" data-phone-pairing="" className={cx(SAFE_PAGE, "flex flex-col gap-5")}>
      <h1 className="m-0 text-page-heading font-semibold">Pair this phone with Tend</h1>
      <ol className="m-0 flex flex-col gap-3 pl-5 text-prose">
        {PAIRING_STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {shown === null ? null : (
        <p role={shown.tone === "refused" ? "alert" : "status"} className={cx("m-0 text-ui", shown.tone === "refused" ? "text-red" : "text-muted")}>
          {shown.words}
        </p>
      )}
      <form className="flex flex-col gap-2" onSubmit={submit}>
        <label htmlFor={field} className="text-ui text-muted">
          Or paste the pairing link
        </label>
        <input
          id={field}
          type="url"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={pasted}
          onChange={(event) => setPasted(event.target.value)}
          className={cx("min-h-11 rounded-press border border-input-line bg-card px-3 text-touch text-ink", FOCUS_RING)}
        />
        <span>
          <button type="submit" disabled={working} className={pressClass("primary")}>
            <Icon name="check" size={14} />
            Pair
          </button>
        </span>
      </form>
    </main>
  )
}

function LineWords({ shown, heading, onTry, onPair }: { readonly shown: LineShown; readonly heading: "h1" | "h2"; readonly onTry: () => void; readonly onPair: () => void }) {
  const Heading = heading
  return (
    <>
      <Heading className={cx("m-0 font-semibold", heading === "h1" ? "text-page-heading" : "text-row-title")}>{shown.title}</Heading>
      <p className="m-0 text-ui">{shown.words}</p>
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

const useTicking = (clock: Clock, every: Every, state: RelayState): number => {
  const [now, setNow] = useState(() => clock.now())
  useEffect(() => setNow(clock.now()), [clock, state])
  useEffect(() => (state.kind === "waiting" ? every(TICK_MS, () => setNow(clock.now())) : undefined), [clock, every, state])
  return now
}

function Paired({ client, pairing, clock, every, garden, onForget }: { readonly client: RelayClient; readonly pairing: Pairing; readonly clock: Clock; readonly every: Every; readonly garden: (client: Client) => ReactNode; readonly onForget: () => void }) {
  const state = useSyncExternalStore(client.watch, client.state)
  const now = useTicking(clock, every, state)
  const [seen, setSeen] = useState(false)
  if (state.kind === "up" && !seen) setSeen(true)
  const shown = lineShown(state, now)
  const phone = { name: pairing.name, relay: pairing.relay, forget: onForget }
  if (!seen && shown !== null)
    return (
      <main data-app="" data-phone-line="" className={cx(SAFE_PAGE, "flex flex-col justify-center gap-3")}>
        <LineWords shown={shown} heading="h1" onTry={client.again} onPair={onForget} />
      </main>
    )
  return (
    <ThisPhoneContext.Provider value={phone}>
      {garden(client)}
      {shown === null ? null : (
        <section data-phone-line="" aria-label={shown.title} className="fixed inset-x-0 bottom-0 z-50 flex flex-col gap-2 border-t border-line-strong bg-surface px-5 pt-4 pb-[max(env(safe-area-inset-bottom),16px)] text-ink">
          <LineWords shown={shown} heading="h2" onTry={client.again} onPair={onForget} />
        </section>
      )}
    </ThisPhoneContext.Provider>
  )
}

export function PhoneApp({ keep, reach, ours, name, links, clock, every, garden }: PhoneAppProps) {
  const [pairing, setPairing] = useState<Pairing | null>(() => keptPairing(keep))
  const [progress, setProgress] = useState<PairingProgress | null>(null)
  const [client, setClient] = useState<RelayClient | null>(null)

  const pairWith = useCallback(
    (link: string): void => {
      const read = linkRead(link)
      if (read.kind !== "link") return setProgress({ kind: "ended", ended: read })
      const { relay } = read.link
      setProgress({ kind: "working", step: "dialling", relay })
      void pairFrom(link, name, reach, ours, keep, (step) => setProgress({ kind: "working", step, relay })).then((paired) => {
        if (paired.kind !== "paired") return setProgress({ kind: "ended", ended: paired })
        setProgress(null)
        setPairing(paired.pairing)
      })
    },
    [keep, name, ours, reach],
  )

  useEffect(() => {
    if (pairing === null) return
    const made = relayClient(pairing, reach, ours)
    setClient(made)
    return () => {
      made.stop()
      setClient(null)
    }
  }, [pairing, reach, ours])

  useEffect(() => {
    const opened = (): void =>
      void links.take().then((link) => {
        if (link !== null) pairWith(link)
      })
    opened()
    return links.shown(() => {
      opened()
      client?.again()
    })
  }, [links, pairWith, client])

  const forget = useCallback((): void => {
    forgetPairing(keep)
    setPairing(null)
  }, [keep])

  if (pairing === null || client === null) return pairing === null ? <PairingScreen progress={progress} onLink={pairWith} /> : null
  return <Paired key={pairing.device + pairing.route} client={client} pairing={pairing} clock={clock} every={every} garden={garden} onForget={forget} />
}
