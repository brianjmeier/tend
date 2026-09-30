import { useId, useRef, type ReactNode } from "react"
import type { ConversationProgram } from "../../tend/src/handle"
import { cx } from "./cx"
import { Icon, ProgramMark } from "./icons"
import { FOCUS_RING } from "./primitives"
import { useOverlayFocus } from "./use-dismiss"

/** The shared, presentational rail for a provider/model catalog. The caller
 * owns catalog reads and every write; changing tabs or search only changes
 * what is shown. A station view can supply its own model rows as `models`. */
export function ProviderModelMenu({ programs, selectedId, currentId, showModels, onTab, search, onSearch, models, other, status }: {
  readonly programs: readonly (Pick<ConversationProgram, "id" | "label" | "icon"> & { readonly available?: boolean; readonly reason?: string })[]
  readonly selectedId: string
  readonly currentId: string
  /** A target program has a safely read model catalog to inspect. */
  readonly showModels?: boolean
  readonly onTab: (id: string) => void
  readonly search: string
  readonly onSearch: (query: string) => void
  readonly models: ReactNode
  readonly other: ReactNode
  readonly status?: ReactNode
}) {
  const panelId = useId()
  const root = useRef<HTMLDivElement | null>(null)
  const onKeyDown = useOverlayFocus(root, { into: '[role="tab"][aria-selected="true"]' })
  const showingModels = showModels ?? selectedId === currentId
  return <div ref={root} role="dialog" aria-label="Provider and model" aria-modal="true" tabIndex={-1} onKeyDown={onKeyDown} className="absolute bottom-full left-0 z-[5] mb-1 flex w-[min(520px,calc(100vw-24px))] max-h-[min(70vh,560px)] overflow-hidden rounded-menu bg-surface shadow-pop">
    <div role="tablist" aria-label="Providers" aria-orientation="vertical" className="w-[130px] shrink-0 overflow-y-auto border-r border-line bg-paper p-1 phone:w-[112px]">
      {programs.map((row, index) => <button key={row.id} type="button" role="tab" id={`${panelId}-${row.id}`} aria-controls={panelId} aria-selected={row.id === selectedId} aria-label={row.label}
        aria-description={[row.id === currentId ? "Current program" : null, row.available === false ? row.reason ?? "Unavailable" : null].filter(Boolean).join(" · ") || undefined}
        title={row.available === false ? row.reason ?? "Unavailable" : undefined}
        tabIndex={row.id === selectedId ? 0 : -1}
        className={cx("flex min-h-10 w-full items-center gap-2 rounded-row border-0 bg-transparent px-2 text-left text-ui text-muted hover:bg-hover phone:min-h-11", row.id === selectedId && "bg-selected text-ink", FOCUS_RING)}
        onClick={() => onTab(row.id)}
        onKeyDown={event => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
          event.preventDefault()
          const next = programs[(index + (event.key === "ArrowDown" ? 1 : -1) + programs.length) % programs.length]!
          onTab(next.id)
          document.getElementById(`${panelId}-${next.id}`)?.focus()
        }}>
        <ProgramMark program={row.id} label={row.label} icon={row.icon} size={14} />
        <span className="truncate">{row.label}</span>
        {row.id === currentId ? <span aria-hidden="true" title="Current program" className="ml-auto text-accent"><Icon name="check" size={12} /></span> : null}
      </button>)}
    </div>
    <div id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${selectedId}`} className="min-w-0 flex-1 overflow-y-auto p-2">
      {showingModels ? <>
        <input type="search" aria-label="Search models" placeholder="Search models or routes" value={search} onChange={event => onSearch(event.target.value)}
          className={cx("mb-2 h-9 w-full rounded-row border border-line-strong bg-paper px-3 text-ui text-ink outline-none placeholder:text-faint phone:h-11", FOCUS_RING)} />
        {models}
      </> : other}
      {status}
    </div>
  </div>
}
