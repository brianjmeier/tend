import { Component, useState, type ReactNode } from "react"

import { cx } from "../../kit/src/cx"
import { Icon } from "../../kit/src/icons"
import { FOCUS_RING, IconButton } from "../../kit/src/primitives"
import { ActContext, RegionHeading, RENDERS } from "./regions"
import { Sprite } from "./sprite"
import { COMPONENTS, sourceKey, type Region } from "./template"
import type { Act, Board, FloatingTendy, Sources } from "./views"

type Caught = { readonly error: Error | null }

class RegionBoundary extends Component<{ readonly name: string; readonly children: ReactNode }, Caught> {
  override state: Caught = { error: null }

  static getDerivedStateFromError(error: unknown): Caught {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override render() {
    if (this.state.error === null) return this.props.children
    return <RegionTrouble words={`${this.props.name} could not draw: ${this.state.error.message}`} />
  }
}

function RegionTrouble({ words }: { readonly words: string }) {
  return (
    <div role="alert" data-region-failed="" className="flex items-center gap-2 text-meta text-red">
      <Icon name="x" size={13} />
      {words}
    </div>
  )
}

function RegionBody({ region, sources }: { readonly region: Region; readonly sources: Sources }) {
  const found = sources[sourceKey(region.source)]
  const name = region.title ?? region.id
  if (found === undefined) {
    return (
      <>
        <RegionHeading title={region.title} count={null} from={null} />
        <p className="m-0 flex items-center gap-2 text-meta text-muted">
          <Icon name="clock" size={13} />
          Nothing from {region.source.name} yet.
        </p>
      </>
    )
  }
  if (found.shape !== COMPONENTS[region.component]) {
    return <RegionTrouble words={`${name} could not draw: ${region.source.name} sent ${found.shape}, and ${region.component} shows ${COMPONENTS[region.component]}.`} />
  }
  const Render = RENDERS[region.component] as (props: { readonly title: string | null; readonly view: unknown }) => ReactNode
  return (
    <RegionBoundary name={name}>
      <Render title={region.title} view={found.view} />
    </RegionBoundary>
  )
}

function Floating({ tendy, act }: { readonly tendy: FloatingTendy; readonly act: (act: Act) => void }) {
  const [tray, setTray] = useState(tendy.tray)
  const [draft, setDraft] = useState("")
  const open = tray === "open"
  const send = () => {
    if (draft.trim() === "") return
    act({ kind: "message", to: tendy.name, text: draft })
    setDraft("")
  }
  return (
    <>
      {open ? (
        <div data-chat-tray="" className="absolute bottom-[104px] right-[18px] z-[var(--z-menu)] w-[360px] rounded-palette border border-line-strong bg-paper px-4 py-[14px] shadow-pop">
          {tendy.chat.map((line, index) => (
            <div key={index} className={cx("mb-[10px] text-ui", line.from === "person" && "ml-10 rounded-card bg-accent-wash px-[10px] py-2")}>
              {line.text}
            </div>
          ))}
          <form
            className="flex h-[34px] items-center gap-2 rounded-press border border-line pl-[10px]"
            onSubmit={(event) => {
              event.preventDefault()
              send()
            }}
          >
            <input
              aria-label={`Message ${tendy.name}`}
              placeholder={`Message ${tendy.name}`}
              value={draft}
              onInput={(event) => setDraft((event.target as HTMLInputElement).value)}
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-ui text-ink outline-none placeholder:text-muted"
            />
            <IconButton name="send" label="Send" size={14} box={30} onClick={send} />
          </form>
        </div>
      ) : null}
      <div className="absolute bottom-[14px] right-[18px] z-[var(--z-menu)] flex items-end gap-[6px]">
        {tendy.bubble === null || open ? null : (
          <span className="mb-[26px] rounded-[12px_12px_2px_12px] border border-line-strong bg-paper px-[10px] py-[6px] text-meta text-ink shadow-card">{tendy.bubble}</span>
        )}
        <button
          type="button"
          aria-label={`Talk to ${tendy.name}`}
          aria-expanded={open}
          className={cx("cursor-pointer rounded-card", FOCUS_RING)}
          onClick={() => setTray(open ? "closed" : "open")}
        >
          <Sprite palette={tendy.palette} size="big" />
        </button>
      </div>
    </>
  )
}

export function GardenBoard({ board, onAct }: { readonly board: Board; readonly onAct: (act: Act) => void }) {
  const regions = [...board.template.regions].sort((a, b) => a.area.row - b.area.row || a.area.column - b.area.column)
  const lastStart = Math.max(1, ...regions.map((region) => region.area.row))
  return (
    <ActContext.Provider value={onAct}>
      <div className="relative min-h-0 flex-1" data-board={board.template.id}>
        <div className="absolute inset-0 overflow-auto bg-[radial-gradient(var(--color-line-strong)_1px,transparent_1.4px)] bg-[length:22px_22px]">
          <div
            className="grid min-h-full grid-cols-12 content-start gap-4 px-5 pb-[120px] pt-[18px]"
            style={{ gridTemplateRows: `repeat(${lastStart}, auto)`, gridAutoRows: "1fr" }}
          >
            {regions.map((region) => (
              <section
                key={region.id}
                data-region={region.id}
                data-component={region.component}
                className="min-w-0 rounded-card border border-line-strong bg-paper px-4 py-[14px]"
                style={{ gridColumn: `${region.area.column} / span ${region.area.columns}`, gridRow: `${region.area.row} / span ${region.area.rows}` }}
              >
                <RegionBody region={region} sources={board.sources} />
              </section>
            ))}
          </div>
        </div>
        <Floating key={board.template.id} tendy={board.tendy} act={onAct} />
      </div>
    </ActContext.Provider>
  )
}
