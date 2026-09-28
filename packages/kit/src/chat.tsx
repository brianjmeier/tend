/**
 * The conversation: user block, traces, prose, option cards (the card IS
 * the answer) and the composer with its print line. Values from gen_s2.py
 * user / trace / para / composer and lib.py option_card.
 */

import {
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react"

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

export type TraceKind = "think" | "bash" | "read" | "skill" | "mcp" | "edit" | "web" | "board"

const TRACE_ICON: Readonly<Record<TraceKind, IconName>> = {
  think: "brain",
  bash: "terminal",
  read: "file",
  skill: "package",
  mcp: "wrench",
  edit: "pencil",
  web: "external",
  board: "shapes",
}

/** A 24px trace row: chevron · icon · verb · mono arg; folds open with a
 *  2px left rule. */
export function Trace({
  kind,
  label,
  arg,
  word,
  tone,
  open,
  children,
  onToggle,
}: {
  readonly kind: TraceKind
  readonly label: string
  readonly arg?: string
  /** A last word on the row — 'running', 'failed', '+12 −3'. */
  readonly word?: ReactNode
  /** failed = the word and the rule in red. */
  readonly tone?: "error"
  readonly open?: boolean
  readonly children?: ReactNode
  readonly onToggle?: () => void
}) {
  const foldable = onToggle !== undefined
  return (
    <div data-trace={kind}>
      <div
        role={foldable ? "button" : undefined}
        aria-expanded={foldable ? open === true : undefined}
        tabIndex={foldable ? 0 : undefined}
        className={cx(
          /* min-w-0: a truncating child's own text is its min-content
             width, and a flex item refuses to shrink below that — the row
             would push its whole column wider than the pane. */
          "flex h-6 min-w-0 items-center gap-2 rounded-chip text-meta text-muted",
          foldable && "cursor-pointer",
          FOCUS_RING,
        )}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (!foldable || (event.key !== "Enter" && event.key !== " ")) return
          event.preventDefault()
          onToggle()
        }}
      >
        {/* Only the arg gives ground: the mark, the icon and the verb keep
            their own width, or a squeezed row breaks the word itself. */}
        <span className="shrink-0 text-faint">
          <Icon name={open ? "chevron_d" : "chevron_r"} size={11} />
        </span>
        <span className="shrink-0"><Icon name={TRACE_ICON[kind]} size={12} /></span>
        <span className="shrink-0 whitespace-nowrap font-medium">{label}</span>
        <span className="min-w-0 truncate font-mono text-fact text-faint">{arg}</span>
        {word === undefined ? null : (
          <span className={cx("flex-none font-mono text-fact", tone === "error" ? "text-red" : "text-faint")}>
            {word}
          </span>
        )}
      </div>
      {open && children !== undefined ? (
        <div className={cx("ml-[5px] border-l-2 pl-3", tone === "error" ? "border-red" : "border-line-strong")}>
          {children}
        </div>
      ) : null}
    </div>
  )
}

/** Delivered coordination messages keep their stamped sender and a separate
 *  left-aligned presentation. The public component name remains MailTurn;
 *  the visible channel is Messages. Human discussion uses ordinary chat. */
export function MailTurn({ children }: { readonly children: ReactNode }) {
  return (
    <div className="my-[10px] flex min-w-0 flex-col gap-1" data-turn="mail">
      <div className="flex items-center gap-1.5 text-meta text-accent">
        <Icon name="inbox" size={12} />
        <span className="font-medium">Messages</span>
      </div>
      <div className="min-w-0 max-w-[88%] border-l-2 border-line-strong pl-3 text-prose leading-[1.5] text-muted [overflow-wrap:anywhere] phone:text-touch">
        {children}
      </div>
    </div>
  )
}

export type UserTurnDelivery = "sending" | "accepted" | "failed"

/** A user turn: a paper-deep block, right-aligned; the fork pencil only on
 *  hover (h3). A queued turn is an ordinary bubble with a muted caption
 *  under it — 'Steering…' / 'Queued…' — that goes when pi reads it
 *  (Brian's ruling, ledger 65 / the queued-rows ruling). A send walks its
 *  own retry ladder under the same caption slot — 'Sending…', then
 *  'Retrying…' with the reason — and a spent ladder stands as 'Not
 *  delivered' with one Retry press. */
export function UserTurn({
  children,
  queued,
  pending,
  delivery,
  deliveryError,
  onRetry,
  onFork,
}: {
  readonly children: ReactNode
  /** Submitted, not read: steer = after the current tool call; follow-up =
   *  once the turn settles. */
  readonly queued?: "steer" | "follow-up"
  /** Sent, not yet echoed by the daemon. */
  readonly pending?: boolean
  readonly delivery?: UserTurnDelivery
  readonly deliveryError?: string
  /** Sends a failed message again. */
  readonly onRetry?: () => void
  readonly onFork?: () => void
}) {
  const inFlight = delivery === "sending" || (delivery === undefined && pending)
  return (
    <div
      className="group mb-[10px] mt-[6px] flex min-w-0 items-start justify-end gap-1"
      data-queued={queued}
    >
      {onFork === undefined ? null : (
        <IconButton
          name="pencil"
          label="Fork from here"
          size={13}
          box={24}
          className="mt-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
          onClick={onFork}
        />
      )}
      <div className="flex min-w-0 max-w-[88%] flex-col items-end">
        <div
          className={cx(
            /* The turn's own ground (TDA-31): paper-deep in light; in dark a
               lifted grey, since paper-deep sinks under the paper there. */
            "max-w-full rounded-pane bg-turn px-3 py-2 text-prose leading-[1.5] text-ink [overflow-wrap:anywhere] phone:text-touch",
            inFlight && "opacity-60",
          )}
        >
          {children}
        </div>
        <TurnCaption
          queued={queued}
          delivery={inFlight ? "sending" : delivery}
          reason={deliveryError}
          onRetry={onRetry}
        />
      </div>
    </div>
  )
}

/** The line under a turn: a send's own progress (a reason under it means
 *  an attempt failed and the next is coming), or the queue's caption once
 *  it is in the daemon's hands. An accepted send with nothing queued says
 *  nothing. */
function TurnCaption({
  queued,
  delivery,
  reason,
  onRetry,
}: {
  readonly queued?: "steer" | "follow-up"
  readonly delivery?: UserTurnDelivery
  readonly reason?: string
  readonly onRetry?: () => void
}) {
  const detail = reason === undefined ? null : <p className="text-right">{reason}</p>
  switch (delivery) {
    case "failed":
      return (
        <div className="mt-1 flex max-w-full flex-col items-end gap-1 text-meta text-muted">
          <span role="status" className="text-red">Not delivered</span>
          {detail}
          {onRetry === undefined ? null : (
            <Press kind="ghost" size="sm" icon="refresh" onClick={onRetry}>Retry</Press>
          )}
        </div>
      )
    case "sending":
      return (
        <div className="mt-[3px] flex max-w-full flex-col items-end pr-1 text-meta text-faint">
          <span role="status">{reason === undefined ? "Sending…" : "Retrying…"}</span>
          {detail}
        </div>
      )
    default:
      if (queued === undefined) return null
      return (
        <span className="mt-[3px] pr-1 text-meta text-faint" data-queued-caption="">
          {queued === "steer" ? "Steering…" : "Queued…"}
        </span>
      )
  }
}

export function Prose({ children }: { readonly children: ReactNode }) {
  return <p className="my-2 text-prose text-ink phone:text-[15px]">{children}</p>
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
  focused,
  id,
  onAnswer,
  onFocus,
}: {
  readonly letter: string
  readonly title: string
  readonly body?: string
  /** The agent's lean wears a chip. */
  readonly lean?: boolean
  readonly chosen?: boolean
  /** Another card was chosen. */
  readonly faded?: boolean
  /** The keyboard's card among its siblings (↑↓, a letter). */
  readonly focused?: boolean
  readonly id?: string
  readonly onAnswer?: () => void
  readonly onFocus?: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      id={id}
      aria-checked={chosen === true}
      tabIndex={focused === false ? -1 : 0}
      className={cx(
        "my-[6px] flex w-full cursor-pointer items-start gap-[10px] rounded-card border bg-card px-3 py-[9px] text-left",
        chosen
          ? "border-accent shadow-[0_0_0_3px_var(--color-accent-wash)]"
          : "border-line-strong shadow-card",
        faded && "opacity-60",
        FOCUS_RING,
      )}
      onClick={onAnswer}
      onFocus={onFocus}
    >
      <span className="pt-[2px]">
        <span
          className={cx(
            "inline-grid size-4 place-items-center rounded-full border-[1.5px] text-accent-foreground",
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
        {body === undefined ? null : (
          <span className="mt-[2px] block text-ui leading-[1.45] text-muted">{body}</span>
        )}
      </span>
    </button>
  )
}

/** The one send key every field in the app agrees on: ⏎ alone; ⇧⏎ is a
 *  newline and a composing ⏎ (an IME's) is the IME's. */
export const sendsOnEnter = (event: KeyboardEvent<HTMLElement>): boolean =>
  event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing

export function Composer({
  placeholder = "Message…",
  value,
  onChange,
  model,
  level,
  primary,
  running,
  disabled,
  state,
  word,
  facts = [],
  above,
  chips,
  float,
  more,
  textareaRef,
  modelOpen,
  levelOpen,
  modelLabel,
  levelLabel,
  provider,
  onSend,
  onFollowUp,
  onStop,
  onAttach,
	attachable = true,
  onModel,
  onLevel,
  onMore,
  onKeyDown,
  onPaste,
  padding = "px-4 pb-[6px] pt-2",
  phone,
  bare,
  footer,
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
  readonly disabled?: boolean
  /** Optional when a surrounding header already owns the session state. */
  readonly state?: DotState
  readonly word?: string
  /** The print line's session facts: context/cost … */
  readonly facts?: readonly string[]
  /** Above the card: the sheet's selection chip. */
  readonly above?: ReactNode
  /** Inside the card, above the words: attachment and stash chips. */
  readonly chips?: ReactNode
  /** What floats over the card's top edge: a menu, the slider, the slash
   *  rows, the fork picker. */
  readonly float?: ReactNode
  /** The print line's ⋯ (extension facts), while open. */
  readonly more?: ReactNode
  readonly textareaRef?: Ref<HTMLTextAreaElement>
  readonly modelOpen?: boolean
  readonly levelOpen?: boolean
  /** The program's own label for its model and effort settings, as the
   *  presses' titles — "Model (next turn)" where a program applies a change
   *  from the next turn on. Printed as given; "Model" / "Thinking" without. */
  readonly modelLabel?: string
  readonly levelLabel?: string
  /** The program's control — its mark, opening the Provider menu — which
   *  stands first in the line the model and effort presses complete:
   *  [mark] [model] [effort] (Brian, 2026-09-23). */
  readonly provider?: ReactNode
  readonly onSend?: () => void
  /** ⌘↵ while a run is live: queue the draft for after the turn (h3). */
  readonly onFollowUp?: () => void
  readonly onStop?: () => void
  readonly onAttach?: () => void
	/** A draft before a session exists has no attachment destination yet. */
	readonly attachable?: boolean
  readonly onModel?: () => void
  readonly onLevel?: () => void
  readonly onMore?: () => void
  /** The field's keys, when the caller owns them (the session surface). */
  readonly onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  readonly onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void
  /** The room around the card; the pane's default is 16px sides. */
  readonly padding?: string
  /** The phone's composer (page 3 M4): a 48px pill — words · attach ·
   *  send — with the model and thinking chips under it; the OS keyboard
   *  pushes it up (the root reads dvh). */
  readonly phone?: boolean
  /** The sheet's chat drawer (M5, ledger 245): the pill alone, no print line. */
  readonly bare?: boolean
  /** Replace the print line; undefined uses its default, null hides it. */
  readonly footer?: ReactNode
}) {
  const [draft, setDraft] = useState("")
  const text = value ?? draft
  const defaultKeys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!sendsOnEnter(event)) return
    event.preventDefault()
    if (event.metaKey && running) (onFollowUp ?? onSend)?.()
    else onSend?.()
  }
  if (phone) {
    return (
      <div className="relative mt-auto border-t border-line bg-paper px-3 pt-2" data-composer="" data-phone-composer="">
        {above}
        {float === undefined ? null : <div className="absolute bottom-full left-3 right-3 z-[3] mb-1">{float}</div>}
        <div className={cx("flex min-h-12 items-center gap-1 rounded-[24px] border border-line-strong bg-card py-1 pl-[14px] pr-[6px]", disabled && "opacity-40")}>
          {chips}
          <textarea
            ref={textareaRef}
            aria-label="Message"
            rows={1}
            disabled={disabled}
            placeholder={placeholder}
            value={text}
            onChange={(event) => {
              const next = event.target.value
              if (value === undefined) setDraft(next)
              onChange?.(next)
            }}
            onKeyDown={onKeyDown ?? defaultKeys}
            onPaste={onPaste}
            className="block max-h-[40vh] min-w-0 flex-1 resize-none border-0 bg-transparent p-0 py-[9px] font-sans text-[15px] leading-[1.4] text-ink outline-none field-sizing-content placeholder:text-faint"
          />
          {attachable ? <IconButton name="paperclip" label="Attach" size={18} box={40} onClick={onAttach} disabled={disabled} /> : null}
          {primary === undefined ? (
            <button
              type="button"
              aria-label={running ? "Stop" : "Send"}
              disabled={disabled}
              className={cx("inline-flex size-10 flex-none cursor-pointer items-center justify-center rounded-full border-0 text-paper", running ? "bg-red" : "bg-ink", FOCUS_RING)}
              onClick={running ? onStop : onSend}
            >
              <Icon name={running ? "square" : "send"} size={16} />
            </button>
          ) : (
            <Press kind="primary" size="touch" icon="bolt" className="rounded-[18px]" onClick={onSend}>
              {primary}
            </Press>
          )}
        </div>
        {footer === undefined ? <ComposerFooter {...{ phone, bare, model, level, facts, state, word, more, modelOpen, levelOpen, modelLabel, levelLabel, provider, onModel, onLevel, onMore }} /> : footer}
      </div>
    )
  }
  return (
    <div className={cx("relative mt-auto", padding)} data-composer="">
      {above}
      {float === undefined ? null : (
        <div className="absolute bottom-full left-4 right-4 z-[3] mb-1">{float}</div>
      )}
      <div className={cx("rounded-pane border border-line-strong bg-card shadow-card", disabled && "opacity-40")}>
        {chips}
        <textarea
          ref={textareaRef}
          aria-label="Message"
          rows={1}
          disabled={disabled}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            const next = event.target.value
            if (value === undefined) setDraft(next)
            onChange?.(next)
          }}
          onKeyDown={onKeyDown ?? defaultKeys}
          onPaste={onPaste}
          className="block max-h-[40vh] w-full resize-none border-0 bg-transparent px-3 pb-[2px] pt-[10px] font-sans text-prose leading-[1.4] text-ink outline-none field-sizing-content placeholder:text-faint"
        />
        <div className="flex items-center gap-[2px] px-[6px] pb-[6px] pt-1">
          {attachable ? <IconButton name="paperclip" label="Attach" size={14} onClick={onAttach} disabled={disabled} /> : null}
          {provider}
          {model === "" ? null : (
            <Press kind="ghost" size="sm" onClick={onModel} className={cx(modelOpen && "bg-selected")} title={modelLabel ?? "Model"}>
              {model}
            </Press>
          )}
          {level === "" ? null : onLevel === undefined ? (
            <LevelFact level={level} {...(levelLabel === undefined ? {} : { label: levelLabel })} />
          ) : (
            <Press kind="ghost" size="sm" onClick={onLevel} className={cx(levelOpen && "bg-selected")} title={`${levelLabel ?? "Thinking"} · ⌥↑ ⌥↓`}>
              {level}
            </Press>
          )}
          <span className="flex-1" />
          {primary === undefined ? (
            <button
              type="button"
              aria-label={running ? "Stop" : "Send"}
              disabled={disabled}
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
      {footer === undefined ? <ComposerFooter {...{ phone, bare, model, level, facts, state, word, more, modelOpen, levelOpen, modelLabel, levelLabel, provider, onModel, onLevel, onMore }} /> : footer}
    </div>
  )
}

/** The composer's existing print line, independent of draft and transport. */
export type ComposerFooterProps = {
  readonly phone?: boolean
  readonly bare?: boolean
  readonly model: string
  readonly level: string
  readonly facts?: readonly string[]
  readonly state?: DotState
  readonly word?: string
  readonly more?: ReactNode
  readonly modelOpen?: boolean
  readonly levelOpen?: boolean
  /** The program's own labels for the model and effort presses (see
   *  `Composer`); "Model" / "Thinking" without. */
  readonly modelLabel?: string
  readonly levelLabel?: string
  /** The program's control, first in the phone's print line (see `Composer`). */
  readonly provider?: ReactNode
  readonly onModel?: () => void
  readonly onLevel?: () => void
  readonly onMore?: () => void
}

/** The effort on the line when there is nothing to pick — a program that
 *  takes it at launch and names it as a text fact (Claude Code's
 *  `--effort`): the same place and size as the press, read, never pressed.
 *  A press with nothing behind it would open an empty picker. */
function LevelFact({ level, label, className }: { readonly level: string; readonly label?: string; readonly className?: string }) {
  return (
    <span className={cx("inline-flex h-6 items-center whitespace-nowrap rounded-press px-2 text-ui font-medium text-muted", className)} title={label ?? "Effort"} data-level-fact="">
      {level}
    </span>
  )
}

export function ComposerFooter({ phone, bare, model, level, facts = [], state, word, more, modelOpen, levelOpen, modelLabel, levelLabel, provider, onModel, onLevel, onMore }: ComposerFooterProps) {
  if (phone) return <>
        {bare ? <div className="h-2" /> : (
        <div className="relative flex h-[34px] items-center gap-[6px] px-1 text-meta text-faint" data-print-line="">
          {/* [mark] [model] [effort] whole on one line, whatever the model
              is called: the mark and the effort keep their boxes, the model
              keeps its own up to a third of the line and a longer name ends
              in an ellipsis inside it, and the facts take what is left —
              wrapping onto the row's second mono line, as they always have
              (a long name squeezed the mark and pushed the ⋯ off a 390px
              phone before). */}
          {provider}
          {model === "" ? null : (
            <Press kind="ghost" size="sm" onClick={onModel} className={cx("min-w-0 max-w-[33%] shrink-0", modelOpen && "bg-selected")} title={modelLabel ?? "Model"}>
              <span className="min-w-0 truncate">{model}</span>
            </Press>
          )}
          {level === "" ? null : onLevel === undefined ? (
            <LevelFact level={level} className="shrink-0" {...(levelLabel === undefined ? {} : { label: levelLabel })} />
          ) : (
            <Press kind="ghost" size="sm" onClick={onLevel} className={cx("shrink-0", levelOpen && "bg-selected")} title={levelLabel ?? "Thinking"}>
              {level}
            </Press>
          )}
          <span className="flex-1" />
          <span className="inline-flex items-center gap-[8px] font-mono text-[10.5px]">
            {state === undefined || word === undefined ? null : (
              <>
                <StateDot state={state} size={6} />
                {word}
              </>
            )}
            {facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </span>
          {onMore === undefined ? null : (
            <>
              <IconButton name="dots" label="Print line" size={12} box={20} active={more !== undefined} onClick={onMore} />
              {more === undefined ? null : <div className="absolute bottom-full right-0 z-[3] mb-1">{more}</div>}
            </>
          )}
        </div>
        )}
  </>
  return (
      <div className="relative flex items-center gap-[10px] px-[6px] pt-[5px] font-mono text-[10.5px] text-faint" data-print-line="">
        {state === undefined || word === undefined ? null : (
          <>
            <StateDot state={state} size={6} />
            {word}
          </>
        )}
        {facts.map((fact) => (
          <span key={fact}>{fact}</span>
        ))}
        {onMore === undefined ? null : (
          <>
            <span className="flex-1" />
            {/* Inside the line's 14.7px: the drawing's print line has no ⋯. */}
            <IconButton name="dots" label="Print line" size={12} box={14} active={more !== undefined} onClick={onMore} />
            {more === undefined ? null : <div className="absolute bottom-full right-0 z-[3] mb-1">{more}</div>}
          </>
        )}
      </div>
  )
}
