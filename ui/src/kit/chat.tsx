/**
 * The conversation: user block, traces, prose, option cards (the card IS
 * the answer) and the composer with its print line. Values from gen_s2.py
 * user / trace / para / composer and lib.py option_card.
 */

import { useState, type KeyboardEvent, type ReactNode } from "react"

import { cx } from "./cx"
import { Icon, type IconName } from "./icons"
import {
  Chip,
  FOCUS_RING,
  IconButton,
  Press,
  StateDot,
  type DotState,
} from "./primitives"

export type TraceKind = "think" | "bash" | "read" | "mcp"

const TRACE_ICON: Readonly<Record<TraceKind, IconName>> = {
  think: "brain",
  bash: "terminal",
  read: "file",
  mcp: "wrench",
}

/** A 24px trace row: chevron · icon · verb · mono arg; folds open with a
 *  2px left rule. */
export function Trace({
  kind,
  label,
  arg,
  open,
  children,
  onToggle,
}: {
  readonly kind: TraceKind
  readonly label: string
  readonly arg?: string
  readonly open?: boolean
  readonly children?: ReactNode
  readonly onToggle?: () => void
}) {
  const foldable = onToggle !== undefined
  return (
    <div>
      <div
        role={foldable ? "button" : undefined}
        aria-expanded={foldable ? open === true : undefined}
        className="flex h-6 cursor-pointer items-center gap-2 text-note text-muted"
        onClick={onToggle}
      >
        <span className="text-faint">
          <Icon name={open ? "chevron_d" : "chevron_r"} size={11} />
        </span>
        <Icon name={TRACE_ICON[kind]} size={12} />
        <span className="font-medium">{label}</span>
        <span className="truncate font-mono text-fact text-faint">{arg}</span>
      </div>
      {open && children !== undefined ? (
        <div className="ml-[5px] border-l-2 border-line-strong pl-3">{children}</div>
      ) : null}
    </div>
  )
}

export function UserTurn({ children }: { readonly children: ReactNode }) {
  return (
    <div className="mb-[10px] mt-[6px] flex justify-end">
      <div className="max-w-[88%] rounded-pane bg-paper-deep px-3 py-2 text-prose leading-[1.5] text-ink">
        {children}
      </div>
    </div>
  )
}

export function Prose({ children }: { readonly children: ReactNode }) {
  return <p className="my-2 text-prose text-ink">{children}</p>
}

/** An answer the agent offers: press it to answer. The 16px circle is the
 *  card's radio mark; after answering, the chosen card keeps the ring and
 *  the others fade to 60% (h3). */
export function OptionCard({
  letter,
  title,
  body,
  lean,
  chosen,
  faded,
  onAnswer,
}: {
  readonly letter: string
  readonly title: string
  readonly body: string
  /** The agent's lean wears a chip. */
  readonly lean?: boolean
  readonly chosen?: boolean
  /** Another card was chosen. */
  readonly faded?: boolean
  readonly onAnswer?: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen === true}
      className={cx(
        "my-[6px] flex w-full cursor-pointer items-start gap-[10px] rounded-card border bg-card px-3 py-[9px] text-left",
        chosen
          ? "border-accent shadow-[0_0_0_3px_var(--color-accent-wash)]"
          : "border-line-strong shadow-card",
        faded && "opacity-60",
        FOCUS_RING,
      )}
      onClick={onAnswer}
    >
      <span className="pt-[2px]">
        <span
          className={cx(
            "inline-grid size-4 place-items-center rounded-full border-[1.5px] text-white",
            chosen ? "border-accent bg-accent" : "border-line-strong bg-transparent",
          )}
        >
          {chosen ? <Icon name="check" size={10} stroke={3} /> : null}
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-row-title font-semibold text-ink">
          <span className="font-mono text-fact text-faint">{letter}</span>
          {title}
          {lean ? (
            <span className="ml-auto">
              <Chip tone="accent" mono={false}>
                lean
              </Chip>
            </span>
          ) : null}
        </span>
        <span className="mt-[2px] block text-ui leading-[1.45] text-muted">{body}</span>
      </span>
    </button>
  )
}

export function Composer({
  placeholder = "Message…",
  value,
  onChange,
  model,
  level,
  primary,
  running,
  state,
  word,
  facts = [],
  onSend,
  onFollowUp,
  onStop,
  onAttach,
  onModel,
  onLevel,
  padding = "px-4 pb-[6px] pt-2",
}: {
  /** 'Message…' everywhere; 'Answer, or steer…' while the session needs
   *  you; 'Steer <child>…' on a subagent's own line (h3). */
  readonly placeholder?: string
  readonly value?: string
  readonly onChange?: (value: string) => void
  readonly model: string
  readonly level: string
  /** A verb in place of the send circle (the desk's Fix). */
  readonly primary?: string
  readonly running?: boolean
  readonly state: DotState
  readonly word: string
  /** The print line's facts after the state: MCP n · LSP on/off · ctx/cost. */
  readonly facts?: readonly string[]
  readonly onSend?: () => void
  /** ⌘↵ while a run is live: queue the draft for after the turn (h3). */
  readonly onFollowUp?: () => void
  readonly onStop?: () => void
  readonly onAttach?: () => void
  readonly onModel?: () => void
  readonly onLevel?: () => void
  /** The room around the card; the pane's default is 16px sides. */
  readonly padding?: string
}) {
  const [draft, setDraft] = useState("")
  const text = value ?? draft
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (event.metaKey && running) (onFollowUp ?? onSend)?.()
    else onSend?.()
  }
  return (
    <div className={cx("mt-auto", padding)}>
      <div className="rounded-pane border border-line-strong bg-card shadow-card">
        <textarea
          aria-label="Message"
          rows={1}
          placeholder={placeholder}
          value={text}
          /* onInput and the capture phase: both fire where React's
             delegated onChange / onKeyDown do not (the ui test-dom). */
          onInput={(event) => {
            const next = (event.target as HTMLTextAreaElement).value
            setDraft(next)
            onChange?.(next)
          }}
          onKeyDownCapture={onKeyDown}
          className="block w-full resize-none border-0 bg-transparent px-3 pb-[2px] pt-[10px] font-sans text-prose leading-[1.4] text-ink outline-none field-sizing-content placeholder:text-faint"
        />
        <div className="flex items-center gap-[2px] px-[6px] pb-[6px] pt-1">
          <IconButton name="paperclip" label="Attach" size={14} onClick={onAttach} />
          <Press kind="ghost" size="sm" onClick={onModel}>
            {model}
          </Press>
          <Press kind="ghost" size="sm" onClick={onLevel}>
            {level}
          </Press>
          <span className="flex-1" />
          {primary === undefined ? (
            <button
              type="button"
              aria-label={running ? "Stop" : "Send"}
              className={cx(
                "inline-flex size-[26px] cursor-pointer items-center justify-center rounded-full border-0 text-paper",
                running ? "bg-red" : "bg-ink",
                FOCUS_RING,
              )}
              onClick={running ? onStop : onSend}
            >
              <Icon name={running ? "square" : "send"} size={13} />
            </button>
          ) : (
            <Press kind="primary" size="sm" icon="bolt" onClick={onSend}>
              {primary}
            </Press>
          )}
        </div>
      </div>
      <div className="flex items-center gap-[10px] px-[6px] pt-[5px] font-mono text-[10.5px] text-faint">
        <StateDot state={state} size={6} />
        {word}
        {facts.map((fact) => (
          <span key={fact}>{fact}</span>
        ))}
      </div>
    </div>
  )
}
