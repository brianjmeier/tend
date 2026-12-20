import { useEffect, useRef, type ReactNode } from "react";

import { glyphPressClass } from "../kit/glyph-press";
import { Icon, type IconName } from "../kit/icons";
import { Loader } from "../kit/loader";
import { pressClass } from "../kit/primitives";
import { Tip } from "../kit/tip";
import { KeyHint } from "../shell/key-hint";
import {
  COMMENT_COMMIT_KEY,
  isEditable,
  ownerOf,
  writesText,
} from "../shell/keys";

const SHORTCUTS = "Meta+Enter Control+Enter";
const TIP_KEYS = `${COMMENT_COMMIT_KEY} / Ctrl+Enter`;

const isCommit = (event: KeyboardEvent): boolean =>
  event.key === "Enter" &&
  event.metaKey !== event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey &&
  !event.defaultPrevented &&
  !event.isComposing &&
  !event.repeat;

type Action = {
  readonly name: string;
  readonly glyph: IconName;
  readonly busy: boolean;
  readonly onPress: () => void;
};

export function ThreadAction({ name, glyph, busy, onPress }: Action) {
  return (
    <Tip detail={null} text={name} keys={null}>
      <button
        type="button"
        aria-label={name}
        disabled={busy}
        aria-busy={busy || undefined}
        className={glyphPressClass("action")}
        onClick={onPress}
      >
        {busy ? <Loader /> : <Icon name={glyph} size={16} />}
      </button>
    </Tip>
  );
}

export function CommentInput({
  name,
  glyph,
  busy,
  onPress,
  disabled,
  children,
}: Action & { readonly disabled: boolean; readonly children: ReactNode }) {
  return (
    <span
      data-comment-input=""
      className="relative flex min-w-0 flex-1 items-end"
      onKeyDown={(event) => {
        if (!writesText(event.target) || !isCommit(event.nativeEvent)) return;
        event.preventDefault();
        if (!disabled && !busy) onPress();
      }}
    >
      {children}
      <span className="absolute right-1 bottom-1 flex">
        <Tip detail={null} text={name} keys={TIP_KEYS}>
          <button
            type="button"
            aria-label={name}
            aria-keyshortcuts={SHORTCUTS}
            aria-busy={busy || undefined}
            disabled={disabled || busy}
            className={glyphPressClass("filled")}
            onClick={onPress}
          >
            {busy ? <Loader /> : <Icon name={glyph} size={16} />}
          </button>
        </Tip>
      </span>
    </span>
  );
}

const isActive = (element: Element): boolean =>
  element.closest("[hidden], [inert], [data-pane]:not([data-pane-focused])") ===
  null;

const ownsSend = (
  button: HTMLButtonElement,
  target: EventTarget | null,
): boolean => {
  if (!isActive(button) || ownerOf(target) !== "page") return false;
  const board = button.closest("[data-comment-board]");
  if (target === document.body) {
    // Closing a draft editor can leave focus on the body.
    return (
      board !== null &&
      [...document.querySelectorAll("[data-comment-board]")].filter(isActive)
        .length === 1
    );
  }
  if (
    !(target instanceof Element) ||
    target.closest("[data-comment-board]") !== board
  )
    return false;
  if (board === null && !button.closest("[data-card]")?.contains(target))
    return false;
  if (target.closest("[data-panel-tick]") !== null) return true;
  return (
    !isEditable(target) &&
    target.closest(
      '[data-composer], [data-bubble], [data-comment-input], [role="tree"], [role="menu"], [role="dialog"]',
    ) === null
  );
};

export function SendComments({
  name,
  tip,
  compact,
  busy,
  disabled,
  onPress,
}: {
  readonly name: string;
  readonly tip: string | null;
  readonly compact: boolean;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const send = (event: KeyboardEvent): void => {
      const button = ref.current;
      if (
        !isCommit(event) ||
        button === null ||
        button.disabled ||
        !ownsSend(button, event.target)
      )
        return;
      event.preventDefault();
      button.click();
    };
    window.addEventListener("keydown", send);
    return () => window.removeEventListener("keydown", send);
  }, []);
  const label = busy ? "Sending" : name;
  const button = (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      aria-keyshortcuts={SHORTCUTS}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      className={
        compact
          ? glyphPressClass("filled")
          : `${pressClass("primary")} shrink-0`
      }
      onClick={onPress}
    >
      {busy ? <Loader /> : <Icon name="send" size={14} />}
      <span className={compact ? "sr-only" : ""}>{label}</span>
      {compact || busy ? null : <KeyHint keys={COMMENT_COMMIT_KEY} />}
    </button>
  );
  return tip === null ? (
    button
  ) : (
    <Tip detail={null} text={tip} keys={TIP_KEYS}>
      {button}
    </Tip>
  );
}
