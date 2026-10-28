import { useState } from "react"
import { LinkButton, MenuButton, type MenuEntry } from "../../../kit/src/index"

type Ladders = { readonly kind: "loading" } | { readonly kind: "read"; readonly names: readonly string[] } | { readonly kind: "failed"; readonly reason: string }

/** The conversation's pin: the named ladder it walks with Unpin, or a Pin
 *  press listing the ladders its station's fence allows. */
export function PinControl({
  pinned,
  loadLadders,
  onPin,
  onUnpin,
}: {
  readonly pinned: string | undefined
  readonly loadLadders: () => Promise<readonly string[]>
  readonly onPin: (ladder: string) => Promise<void>
  readonly onUnpin: () => Promise<void>
}) {
  const [ladders, setLadders] = useState<Ladders>({ kind: "loading" })
  const [failure, setFailure] = useState<string | null>(null)
  const acting = (act: () => Promise<void>) => {
    setFailure(null)
    act().catch((error: unknown) => setFailure(error instanceof Error ? error.message : String(error)))
  }
  const read = (open: boolean) => {
    if (!open) return
    setLadders({ kind: "loading" })
    loadLadders().then(
      (names) => setLadders({ kind: "read", names }),
      (error: unknown) => setLadders({ kind: "failed", reason: error instanceof Error ? error.message : String(error) }),
    )
  }
  const items: readonly MenuEntry[] =
    ladders.kind === "loading" ? [{ label: "Reading the ladders…", disabled: true }]
      : ladders.kind === "failed" ? [{ label: "The ladders could not be read", disabled: true, title: ladders.reason }]
        : ladders.names.length === 0 ? [{ label: "No ladder fits this station's fence", disabled: true }]
          : ladders.names.map((name) => ({ label: name, onSelect: () => acting(() => onPin(name)) }))
  return (
    <div className="flex shrink-0 items-center gap-2 text-meta" data-pin-control="">
      {pinned === undefined
        ? <MenuButton items={items} label="Pin to a ladder" menuLabel="Ladders" press={{ word: "Pin", kind: "ghost", size: "sm" }} align="start" onOpenChange={read} />
        : <>
            <span className="text-muted" data-pinned={pinned}>Pinned to {pinned}</span>
            <LinkButton className="text-meta" onClick={() => acting(onUnpin)}>Unpin</LinkButton>
          </>}
      {failure === null ? null : <span role="status" className="text-red">{failure}</span>}
    </div>
  )
}
