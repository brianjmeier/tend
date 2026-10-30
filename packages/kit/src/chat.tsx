
import {
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
} from "react"

import { cx } from "./cx"
import { UsageLimitMark, type UsageReading } from "./usage-limit"
import { Icon, type IconName } from "./icons"
import {
  Chip,
  FOCUS_RING,
  IconButton,
  Press,
  StateDot,
  type DotState,
} from "./primitives"

export type TraceKind = "think" | "bash" | "read" | "skill" | "mcp" | "edit" | "web" | "board" | "message"

const TRACE_ICON: Readonly<Record<TraceKind, IconName>> = {
  think: "brain",
  bash: "terminal",
  read: "file",
  skill: "package",
  mcp: "wrench",
  edit: "pencil",
  web: "external",
  board: "shapes",
  message: "inbox",
}

/** A 24px trace row: chevron · icon · verb · mono arg; folds open with a
 *  2px left rule. */
export function Trace({
  kind,
  label,
  arg,
  heading,
  word,
  tone,
  open,
  children,
  onToggle,
}: {
  readonly kind: TraceKind
  readonly label: string
  readonly arg?: string
  readonly heading?: ReactNode
  readonly word?: ReactNode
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
        {
}
        <span className="shrink-0 text-faint">
          <Icon name={open ? "chevron_d" : "chevron_r"} size={11} />
        </span>
        {heading ?? <>
          <span className="shrink-0"><Icon name={TRACE_ICON[kind]} size={12} /></span>
          <span className="shrink-0 whitespace-nowrap font-medium">{label}</span>
          <span className="min-w-0 truncate font-mono text-fact text-faint">{arg}</span>
        </>}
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

const keepToParty = (event: SyntheticEvent): void => {
  if (event.target instanceof Element && event.target.closest("a, button") !== null) event.stopPropagation()
}

/** The heading of a folded row: what it is (a message, board comments, a
 *  reply), the other party or the board, and its first line. */
export function FoldedHeading({ icon, verb, party, gist }: { readonly icon: IconName; readonly verb: string; readonly party: ReactNode; readonly gist: string }) {
  return (
    <>
      <span className="shrink-0"><Icon name={icon} size={12} /></span>
      <span className="shrink-0 whitespace-nowrap font-medium">{verb}</span>
      <span className="flex min-w-0 max-w-[45%] shrink-0 items-center phone:max-w-[62%] [&>*]:max-w-full" onClick={keepToParty} onKeyDown={keepToParty}>{party}</span>
      <span className="min-w-0 truncate text-faint" data-folded-gist="">{gist}</span>
    </>
  )
}

/** One thing somebody other than the person put into this session — a
 *  message from another session, a station or Tend, or the person's own board
 *  comments: a trace row on the agent's side, folded to its heading; the
 *  whole of it only when opened. Never the person's own turn. */
export function FoldedTurn({
  icon,
  verb,
  party,
  gist,
  word,
  open,
  onToggle,
  action,
  children,
}: {
  readonly icon: IconName
  readonly verb: string
  readonly party: ReactNode
  readonly gist: string
  readonly word: ReactNode | null
  readonly open: boolean
  readonly onToggle: () => void
  readonly action: ReactNode | null
  readonly children: ReactNode
}) {
  return (
    <div className="my-1 flex min-w-0 items-start gap-1" data-turn="said">
      <div className="min-w-0 flex-1">
        <Trace
          kind="message"
          label={verb}
          heading={<FoldedHeading icon={icon} verb={verb} party={party} gist={gist} />}
          {...(word === null ? {} : { word })}
          open={open}
          onToggle={onToggle}
        >
          <div className="min-w-0 py-1 text-prose leading-[1.5] text-ink [overflow-wrap:anywhere] phone:text-touch" data-folded-body="">
            {children}
          </div>
        </Trace>
      </div>
      {action}
    </div>
  )
}

/** When a turn opened, in the viewer's own clock: faint, and on the side its
 *  turn sits. */
export function TurnTime({ at, words, side }: { readonly at: string; readonly words: string; readonly side: "start" | "end" }) {
  return (
    <time
      dateTime={at}
      data-turn-time=""
      className={cx("mt-[6px] block select-none type-mono-fact text-faint opacity-70", side === "end" && "text-right")}
    >
      {words}
    </time>
  )
}

export type UserTurnDelivery = "sending" | "accepted" | "failed"

/** A user turn: a paper-deep block, right-aligned; the edit pencil only on
 *  hover (h3). A queued turn is an ordinary bubble with a muted caption
 *  under it — 'Steering…' / 'Queued…' — that goes when pi reads it
 *  (Brian's ruling, ledger 65 / the queued-rows ruling). A send stands as
 *  his own turn at once with a quiet clock under it while it walks its
 *  retry ladder, and a spent ladder stands as 'Not delivered' with Retry
 *  and Delete presses. */
export function UserTurn({
  children,
  queued,
  pending,
  delivery,
  deliveryError,
  onRetry,
  onDelete,
  onSendWithout,
  onFork,
  onSteer,
}: {
  readonly children: ReactNode
  readonly queued?: "steer" | "queue"
  readonly pending?: boolean
  readonly delivery?: UserTurnDelivery
  readonly deliveryError?: string
  readonly onRetry?: () => void
  readonly onDelete?: () => void
  readonly onSendWithout?: () => void
  readonly onFork?: () => void
  readonly onSteer?: () => void
}) {
  return (
    <div
      className="group mb-[10px] mt-[6px] flex min-w-0 items-start justify-end gap-1"
      data-queued={queued}
    >
      {onFork === undefined ? null : (
        <IconButton
          name="pencil"
          label="Edit message"
          size={13}
          box={24}
          className="mt-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
          onClick={onFork}
        />
      )}
      <div className="flex min-w-0 max-w-[88%] flex-col items-end">
        <div className="max-w-full rounded-pane bg-turn px-3 py-2 text-prose leading-[1.5] text-ink [overflow-wrap:anywhere] phone:text-touch">
          {children}
        </div>
        <TurnCaption
          queued={queued}
          delivery={delivery ?? (pending === true ? "sending" : undefined)}
          reason={deliveryError}
          onRetry={onRetry}
          onDelete={onDelete}
          onSendWithout={onSendWithout}
          onSteer={onSteer}
        />
      </div>
    </div>
  )
}

function TurnCaption({
  queued,
  delivery,
  reason,
  onRetry,
  onDelete,
  onSendWithout,
  onSteer,
}: {
  readonly queued?: "steer" | "queue"
  readonly delivery?: UserTurnDelivery
  readonly reason?: string
  readonly onRetry?: () => void
  readonly onDelete?: () => void
  readonly onSendWithout?: () => void
  readonly onSteer?: () => void
}) {
  const detail = reason === undefined ? null : <p className="whitespace-pre-line text-right">{reason}</p>
  switch (delivery) {
    case "failed":
      return (
        <div className="mt-1 flex max-w-full flex-col items-end gap-1 text-meta text-muted">
          <span role="status" className="text-red">Not delivered</span>
          {detail}
          <div className="flex items-center gap-1">
            {onRetry === undefined ? null : <Press kind="ghost" size="sm" icon="refresh" onClick={onRetry}>Retry</Press>}
            {onSendWithout === undefined ? null : <Press kind="ghost" size="sm" icon="send" onClick={onSendWithout}>Send without it</Press>}
            {onDelete === undefined ? null : <Press kind="ghost" size="sm" icon="trash" onClick={onDelete}>Delete</Press>}
          </div>
        </div>
      )
    case "sending":
      return (
        <span role="status" aria-label="Sending" title={reason} className="mt-[3px] flex pr-1 text-faint" data-pending-mark="">
          <Icon name="clock" size={11} />
        </span>
      )
    default:
      if (queued === undefined) return null
      if (onSteer === undefined) {
        return (
          <span className="mt-[3px] pr-1 text-meta text-faint" data-queued-caption="">
            {queued === "steer" ? "Steering…" : "Queued…"}
          </span>
        )
      }
      return (
        <div className="mt-[3px] flex items-center gap-1 text-meta text-faint">
          <span data-queued-caption="">Queued…</span>
          <Press kind="ghost" size="sm" icon="send" label="Steer now" onClick={onSteer}>Steer now</Press>
        </div>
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
  readonly lean?: boolean
  readonly chosen?: boolean
  readonly faded?: boolean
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
  textareaRef,
  modelOpen,
  modelInProvider,
  levelOpen,
  modelLabel,
  levelLabel,
  provider,
  onSend,
  onFollowUp,
  onStop,
  onContinue,
  continuing,
  onAttach,
	attachable = true,
  onModel,
  onLevel,
  onKeyDown,
  onPaste,
  padding = "px-4 pb-[6px] pt-2",
  phone,
  bare,
  footer,
}: {
  readonly placeholder?: string
  readonly value?: string
  readonly onChange?: (value: string) => void
  readonly model: string
  readonly level: string
  readonly primary?: string
  readonly running?: boolean
  readonly disabled?: boolean
  readonly state?: DotState
  readonly word?: string
  readonly facts?: readonly string[]
  readonly above?: ReactNode
  readonly chips?: ReactNode
  readonly float?: ReactNode
  readonly textareaRef?: Ref<HTMLTextAreaElement>
  readonly modelOpen?: boolean
  readonly modelInProvider?: boolean
  readonly levelOpen?: boolean
  readonly modelLabel?: string
  readonly levelLabel?: string
  readonly provider?: ReactNode
  readonly onSend?: () => void
  readonly onFollowUp?: () => void
  readonly onStop?: () => void
  /** Continue an interrupted turn when the draft is empty. */
  readonly onContinue?: () => void
  readonly continuing?: boolean
  readonly onAttach?: () => void
	readonly attachable?: boolean
  readonly onModel?: () => void
  readonly onLevel?: () => void
  readonly onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  readonly onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void
  readonly padding?: string
  readonly phone?: boolean
  readonly bare?: boolean
  readonly footer?: ReactNode
}) {
  const [draft, setDraft] = useState("")
  const text = value ?? draft
  const canContinue = !running && text.trim() === "" && onContinue !== undefined
  const sendLabel = running ? "Stop" : canContinue ? "Continue" : "Send"
  const sendIcon = running ? "square" : canContinue ? "play" : "send"
  const sendAction = running ? onStop : canContinue ? onContinue : onSend
  const sendDisabled = disabled || (canContinue && continuing)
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
              aria-label={sendLabel}
              title={canContinue ? "Continue interrupted turn" : undefined}
              disabled={sendDisabled}
              className={cx("inline-flex size-10 flex-none cursor-pointer items-center justify-center rounded-full border-0 text-paper", running ? "bg-red" : "bg-ink", FOCUS_RING)}
              onClick={sendAction}
            >
              <Icon name={sendIcon} size={16} />
            </button>
          ) : (
            <Press kind="primary" size="touch" icon="bolt" className="rounded-[18px]" onClick={onSend}>
              {primary}
            </Press>
          )}
        </div>
        {footer === undefined ? <ComposerFooter {...{ phone, bare, model, level, facts, state, word, modelOpen, modelInProvider, levelOpen, modelLabel, levelLabel, provider, usage: null, onModel, onLevel }} /> : footer}
      </div>
    )
  }
  return (
    <div className={cx("relative mt-auto", padding)} data-composer="">
      {above}
      {float === undefined ? null : (
        <div className="absolute bottom-full left-4 right-4 z-[3] mb-1">{float}</div>
      )}
      <div className={cx("border-t border-line", disabled && "opacity-40")}>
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
          {model === "" || modelInProvider ? null : (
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
              aria-label={sendLabel}
              title={canContinue ? "Continue interrupted turn" : undefined}
              disabled={sendDisabled}
              className={cx(
                "inline-flex size-[26px] cursor-pointer items-center justify-center rounded-full border-0 text-paper",
                running ? "bg-red" : "bg-ink",
                FOCUS_RING,
              )}
              onClick={sendAction}
            >
              <Icon name={sendIcon} size={13} />
            </button>
          ) : (
            <Press kind="primary" size="sm" icon="bolt" onClick={onSend}>
              {primary}
            </Press>
          )}
        </div>
      </div>
      {footer === undefined ? <ComposerFooter {...{ phone, bare, model, level, facts, state, word, modelOpen, modelInProvider, levelOpen, modelLabel, levelLabel, provider, usage: null, onModel, onLevel }} /> : footer}
    </div>
  )
}

export type ComposerFooterProps = {
  readonly phone?: boolean
  readonly bare?: boolean
  readonly model: string
  readonly level: string
  readonly facts?: readonly string[]
  readonly state?: DotState
  readonly word?: string
  readonly modelOpen?: boolean
  readonly modelInProvider?: boolean
  readonly levelOpen?: boolean
  readonly modelLabel?: string
  readonly levelLabel?: string
  readonly provider?: ReactNode
  readonly usage: UsageReading | null
  readonly onModel?: () => void
  readonly onLevel?: () => void
}

function LevelFact({ level, label, className }: { readonly level: string; readonly label?: string; readonly className?: string }) {
  return (
    <span className={cx("inline-flex h-6 items-center whitespace-nowrap rounded-press px-2 text-ui font-medium text-muted", className)} title={label ?? "Effort"} data-level-fact="">
      {level}
    </span>
  )
}

export function ComposerFooter({ phone, bare, model, level, facts = [], state, word, modelOpen, modelInProvider, levelOpen, modelLabel, levelLabel, provider, usage, onModel, onLevel }: ComposerFooterProps) {
  if (phone) return <>
        {bare ? <div className="h-2" /> : (
        <div className="relative flex min-h-[34px] items-center gap-[6px] px-1 text-meta text-faint" data-print-line="">
          {
}
          {provider}
          {model === "" || modelInProvider ? null : (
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
            <UsageLimitMark usage={usage} />
          </span>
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
        <UsageLimitMark usage={usage} />
      </div>
  )
}
