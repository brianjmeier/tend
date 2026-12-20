import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal, type ITerminalAddon, type ITheme } from "@xterm/xterm";
import { useCallback, useEffect, useRef, useState } from "react";

import { StandingBanner } from "../kit/banner";
import { cx, Icon, type IconName } from "../kit/icons";
import { Loader } from "../kit/loader";
import { glyphPressClass } from "../kit/glyph-press";
import { choiceClass, FOCUS_RING, pressClass, TYPED } from "../kit/primitives";
import type { Notice } from "../kit/refusal";
import type { Appearances, Face } from "../settings/appearance";
import type { FileLink } from "../transcript/markdown-links";
import { decodeOsc52, terminalKeyAction } from "./clipboard";
import { terminalController, type TerminalState } from "./controller";
import { TERMINAL_SEATED } from "./keep";
import {
  createOsc8LinkHandler,
  createTerminalLinkProvider,
  type TerminalLinkTarget,
} from "./links";
import type { TerminalPort, TerminalSize } from "./port";
import {
  findBufferMatches,
  selectTerminalMatch,
  type TerminalMatch,
} from "./search";
import { thrownWords } from "../../../../packages/world/src/index";

export const PAPER: Readonly<
  Record<
    Face,
    { readonly paper: string; readonly ink: string; readonly accent: string }
  >
> = {
  light: { paper: "#f4f7f4", ink: "#12271f", accent: "#14694d" },
  dark: { paper: "#101915", ink: "#edf6ef", accent: "#87dfb9" },
};

export const FONT_SIZE = 12.5;

export const SCROLLBACK_LINES = 10_000;

const SMALLEST_FONT = 10;

const LARGEST_FONT = 24;

export const MOST_INPUT_BYTES = 8_192;

export type TerminalOutside = {
  readonly open: (href: string) => void;
  readonly copy: (text: string) => Promise<void>;
  readonly readClipboard: () => Promise<string>;
  readonly openFile: (file: FileLink) => Promise<void>;
  readonly notice: (notice: Notice) => void;
};

export const QUIET_TERMINAL_OUTSIDE: TerminalOutside = {
  open: () => {},
  copy: async () => {},
  readClipboard: async () => "",
  openFile: async () => {},
  notice: () => {},
};

export const terminalSizeFor = (element: HTMLElement): TerminalSize => {
  const style =
    element.ownerDocument.defaultView?.getComputedStyle(element) ??
    element.style;
  const pixels = (value: string): number => Number.parseFloat(value) || 0;
  const across = pixels(style.paddingLeft) + pixels(style.paddingRight);
  const down = pixels(style.paddingTop) + pixels(style.paddingBottom);
  return {
    cols: Math.max(
      20,
      Math.min(240, Math.floor((element.clientWidth - across) / 8.5)),
    ),
    rows: Math.max(
      4,
      Math.min(100, Math.floor((element.clientHeight - down) / 19)),
    ),
  };
};

const supportsTerminalCanvas = (): boolean => {
  try {
    return document.createElement("canvas").getContext("2d") !== null;
  } catch {
    return false;
  }
};

const themeOf = (face: Face): ITheme => {
  const tokens = PAPER[face];
  return {
    background: tokens.paper,
    foreground: tokens.ink,
    cursor: tokens.accent,
    selectionBackground: `${tokens.accent}33`,
  };
};

const utf8Size = (codePoint: number): number => {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  return codePoint <= 0xffff ? 3 : 4;
};

const takeBoundedChunk = (
  input: string,
): { readonly chunk: string; readonly rest: string } => {
  let bytes = 0;
  let offset = 0;
  for (const character of input) {
    const size = utf8Size(character.codePointAt(0)!);
    if (bytes > 0 && bytes + size > MOST_INPUT_BYTES) {
      return { chunk: input.slice(0, offset), rest: input.slice(offset) };
    }
    bytes += size;
    offset += character.length;
  }
  return { chunk: input, rest: "" };
};

export const sendTerminalInput = async (
  send: (input: string) => Promise<void>,
  input: string,
): Promise<void> => {
  let remaining = input;
  while (remaining.length > 0) {
    const { chunk, rest } = takeBoundedChunk(remaining);
    remaining = rest;
    await send(chunk);
  }
};

export type InputQueue = {
  readonly write: (input: string) => Promise<void>;
  readonly drain: () => Promise<void>;
};

export const createTerminalInputQueue = (
  send: (input: string) => Promise<void>,
  canAccept: () => boolean,
  onError: (error: unknown) => void,
): InputQueue => {
  let pending = "";
  let flushing: Promise<void> | null = null;
  let stopped = false;

  const flush = async (): Promise<void> => {
    try {
      while (!stopped && pending.length > 0) {
        const { chunk, rest } = takeBoundedChunk(pending);
        pending = rest;
        await send(chunk);
      }
    } catch (error: unknown) {
      stopped = true;
      pending = "";
      onError(error);
    } finally {
      flushing = null;
    }
  };

  return {
    write: (input) => {
      if (stopped || input.length === 0 || !canAccept())
        return Promise.resolve();
      pending += input;
      flushing ??= flush();
      return flushing;
    },
    drain: () => flushing ?? Promise.resolve(),
  };
};

export const handleTerminalCopyShortcut = (
  event: Pick<
    KeyboardEvent,
    "type" | "key" | "ctrlKey" | "metaKey" | "preventDefault"
  >,
  hasSelection: boolean,
  copy: () => void,
): boolean => {
  if (
    event.type !== "keydown" ||
    event.key.toLowerCase() !== "c" ||
    !hasSelection
  )
    return false;
  const macCopy = event.metaKey && !event.ctrlKey;
  const ctrlCopy = event.ctrlKey && !event.metaKey;
  if (!macCopy && !ctrlCopy) return false;
  event.preventDefault();
  copy();
  return true;
};

export const applyTerminalAppearance = (
  terminal: Terminal,
  face: Face,
): void => {
  terminal.options.theme = themeOf(face);
  terminal.clearTextureAtlas();
};

export type WebglAddonLike = ITerminalAddon & {
  readonly onContextLoss: (listener: () => void) => {
    readonly dispose: () => void;
  };
};

export const attachWebglRenderer = (
  terminal: Pick<Terminal, "loadAddon">,
  make: () => WebglAddonLike,
): (() => void) => {
  let addon: WebglAddonLike | null = null;
  let loss: { readonly dispose: () => void } | null = null;
  const release = (): void => {
    loss?.dispose();
    loss = null;
    const current = addon;
    addon = null;
    try {
      current?.dispose();
    } catch {
      return;
    }
  };
  try {
    addon = make();
    loss = addon.onContextLoss(release);
    terminal.loadAddon(addon);
  } catch {
    release();
  }
  return release;
};

export const createTendyTerminal = (face: Face, still: boolean): Terminal =>
  new Terminal({
    cursorBlink: !still,
    cursorStyle: "bar",
    cursorInactiveStyle: "outline",
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    fontSize: FONT_SIZE,
    lineHeight: 1.5,
    macOptionClickForcesSelection: true,
    minimumContrastRatio: 1,
    rescaleOverlappingGlyphs: true,
    rightClickSelectsWord: false,
    scrollback: SCROLLBACK_LINES,
    theme: themeOf(face),
  });

export const fontSizeAfter = (key: string, current: number): number => {
  if (key === "0") return FONT_SIZE;
  return Math.min(
    LARGEST_FONT,
    Math.max(SMALLEST_FONT, current + (key === "-" ? -1 : 1)),
  );
};

const TOUCH_KEYS: readonly (readonly [string, string, string])[] = [
  ["Esc", "Escape", "\u001b"],
  ["Tab", "Tab", "\t"],
  ["^C", "Interrupt (Ctrl+C)", "\u0003"],
  ["↑", "Arrow up", "\u001b[A"],
  ["↓", "Arrow down", "\u001b[B"],
];

const controlled = (input: string): string =>
  input.length === 1 && /^[a-z@[\]\\^_]$/i.test(input)
    ? String.fromCharCode(input.toUpperCase().charCodeAt(0) & 31)
    : input;

const sameSize = (left: TerminalSize | null, right: TerminalSize): boolean =>
  left !== null && left.cols === right.cols && left.rows === right.rows;

const matchCountWords = (
  query: string,
  count: number,
  index: number,
): string => {
  if (query.length === 0) return "";
  return count === 0 ? "0" : `${index + 1}/${count}`;
};

type ContextMenuState = {
  readonly x: number;
  readonly y: number;
  readonly hasSelection: boolean;
  readonly link: TerminalLinkTarget | null;
};

export type TerminalPanelProps = {
  readonly port: TerminalPort;
  readonly lease: () => string;
  readonly appearance: Appearances;
  readonly still: boolean;
  readonly machine: string;
  readonly outside: TerminalOutside;
};

export function TerminalPanel({
  port,
  lease,
  appearance,
  still,
  machine,
  outside,
}: TerminalPanelProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const sendInputRef = useRef<(input: string) => void>(() => {});
  const hoveredLinkRef = useRef<TerminalLinkTarget | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [controlArmed, setControlArmed] = useState(false);
  const controlRef = useRef(false);
  controlRef.current = controlArmed;
  const [state, setState] = useState<TerminalState>({ status: "connecting" });
  const [attempt, setAttempt] = useState(0);
  const [hoveredLink, setHoveredLink] = useState<TerminalLinkTarget | null>(
    null,
  );
  const [scrolledUp, setScrolledUp] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findMatches, setFindMatches] = useState<readonly TerminalMatch[]>([]);
  const [findIndex, setFindIndex] = useState(0);

  const opening = useRef({ appearance, still, outside });
  opening.current = { appearance, still, outside };

  const copyText = useCallback((text: string): void => {
    if (text.length === 0) return;
    void opening.current.outside.copy(text).catch(() => {
      try {
        document.execCommand("copy");
      } catch {
        opening.current.outside.notice({
          words: "The clipboard refused",
          tone: "error",
        });
      }
    });
  }, []);

  const copySelection = useCallback((): void => {
    const terminal = terminalRef.current;
    if (terminal === null || !terminal.hasSelection()) return;
    copyText(terminal.getSelection());
  }, [copyText]);

  const pasteFromClipboard = useCallback((): void => {
    const terminal = terminalRef.current;
    if (terminal === null) return;
    void opening.current.outside.readClipboard().then(
      (text) => {
        if (text.length > 0 && terminalRef.current === terminal) {
          terminal.paste(text);
          terminal.focus();
        }
      },
      () =>
        opening.current.outside.notice({
          words: "The clipboard refused",
          tone: "error",
        }),
    );
  }, []);

  const openLinkTarget = useCallback((target: TerminalLinkTarget): void => {
    if (target.kind === "web") opening.current.outside.open(target.href);
    else void opening.current.outside.openFile(target.file);
  }, []);

  const openFind = useCallback((): void => {
    const terminal = terminalRef.current;
    if (terminal !== null && terminal.hasSelection()) {
      const selected = terminal.getSelection();
      if (
        selected.length > 0 &&
        selected.length <= 200 &&
        !selected.includes("\n")
      )
        setFindQuery(selected);
    }
    setFindOpen(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  }, []);

  const closeFind = useCallback((): void => {
    setFindOpen(false);
    terminalRef.current?.focus();
  }, []);

  const stepFind = useCallback(
    (delta: 1 | -1): void => {
      const terminal = terminalRef.current;
      if (terminal === null || findMatches.length === 0) return;
      const next =
        (findIndex + delta + findMatches.length) % findMatches.length;
      setFindIndex(next);
      selectTerminalMatch(terminal, findMatches[next]!);
    },
    [findIndex, findMatches],
  );

  useEffect(() => {
    if (!findOpen) return;
    const terminal = terminalRef.current;
    if (terminal === null || findQuery.length === 0) {
      setFindMatches([]);
      setFindIndex(0);
      return;
    }
    const found = findBufferMatches(
      terminal.buffer.active,
      findQuery,
      findCaseSensitive,
    );
    setFindMatches(found);
    if (found.length > 0) {
      const last = found.length - 1;
      setFindIndex(last);
      selectTerminalMatch(terminal, found[last]!);
    } else {
      setFindIndex(0);
    }
  }, [findOpen, findQuery, findCaseSensitive]);

  useEffect(() => {
    if (contextMenu === null) return;
    const close = (): void => setContextMenu(null);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        setContextMenu(null);
        terminalRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    let disposed = false;
    let resizeFrame: number | null = null;
    let lastSize: TerminalSize | null = null;
    let wasScrolledUp = false;

    const linkActions = {
      open: (target: TerminalLinkTarget) => openLinkTarget(target),
      hover: (target: TerminalLinkTarget | null) => {
        hoveredLinkRef.current = target;
        if (!disposed) setHoveredLink(target);
      },
    };

    const terminal = supportsTerminalCanvas()
      ? createTendyTerminal(
          opening.current.appearance.face(),
          opening.current.still,
        )
      : null;
    const fit = terminal === null ? null : new FitAddon();
    terminalRef.current = terminal;
    let releaseWebgl: (() => void) | null = null;
    if (terminal !== null && fit !== null) {
      terminal.options.linkHandler = createOsc8LinkHandler(
        terminal,
        linkActions,
      );
      terminal.loadAddon(fit);
      terminal.open(element);
      releaseWebgl = attachWebglRenderer(terminal, () => new WebglAddon());
    }
    const linkProvider = terminal?.registerLinkProvider(
      createTerminalLinkProvider(terminal, linkActions),
    );
    const osc52 = terminal?.parser.registerOscHandler(52, (data) => {
      const decoded = decodeOsc52(data);
      if (decoded !== null) copyText(decoded);
      return true;
    });

    const isVisible = (): boolean =>
      element.clientWidth > 0 && element.clientHeight > 0;

    const measure = (): TerminalSize => {
      if (terminal === null || fit === null || !isVisible())
        return terminalSizeFor(element);
      fit.fit();
      return { cols: terminal.cols, rows: terminal.rows };
    };

    const syncScrollState = (): void => {
      if (terminal === null || disposed) return;
      const buffer = terminal.buffer.active;
      const up = buffer.baseY > 0 && buffer.viewportY < buffer.baseY;
      if (up !== wasScrolledUp) {
        wasScrolledUp = up;
        setScrolledUp(up);
      }
    };

    const scrollSub = terminal?.onScroll(syncScrollState);
    const writeSub = terminal?.onWriteParsed(syncScrollState);

    const controller = terminalController({
      port,
      lease,
      output: { write: (bytes) => terminal?.write(bytes) },
      onState: (next) => {
        if (!disposed) setState(next);
      },
    });
    const queue = createTerminalInputQueue(
      (input) => controller.sendInput(input),
      () => !disposed && controller.state().status === "ready",
      (error) => {
        if (!disposed)
          setState({ status: "failed", message: thrownWords(error) });
      },
    );
    sendInputRef.current = (input) => void queue.write(input);

    const data = terminal?.onData((typed) => {
      const input = controlRef.current ? controlled(typed) : typed;
      if (controlRef.current) {
        controlRef.current = false;
        setControlArmed(false);
      }
      void queue.write(input);
    });

    const applyResize = (): void => {
      if (disposed || !isVisible()) return;
      const next = measure();
      if (sameSize(lastSize, next)) return;
      lastSize = next;
      void controller.resize(next);
    };

    const scheduleResize = (): void => {
      if (disposed || !isVisible()) return;
      if (resizeFrame !== null) return;
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = null;
        applyResize();
      });
    };

    terminal?.attachCustomKeyEventHandler((event) => {
      const action = terminalKeyAction(event, terminal.hasSelection());
      if (action.kind === "pass") return true;
      if (action.kind === "native-paste") return false;
      event.preventDefault();
      if (action.kind === "copy") copySelection();
      else if (action.kind === "clipboard-paste") pasteFromClipboard();
      else if (action.kind === "select-all") terminal.selectAll();
      else if (action.kind === "find") openFind();
      else if (action.kind === "clear") terminal.clear();
      else if (action.kind === "input") void queue.write(action.data);
      else if (action.kind === "scroll") {
        if (action.where === "page-up") terminal.scrollPages(-1);
        else if (action.where === "page-down") terminal.scrollPages(1);
        else if (action.where === "top") terminal.scrollToTop();
        else terminal.scrollToBottom();
      } else if (action.kind === "font") {
        const current = terminal.options.fontSize ?? FONT_SIZE;
        const next = fontSizeAfter(action.key, current);
        if (next !== current) {
          terminal.options.fontSize = next;
          applyResize();
        }
      }
      return false;
    });

    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(scheduleResize);
    observer?.observe(element);

    const hostParent = element.closest("[data-terminal-host]");
    const onSeated = (): void => {
      if (disposed) return;
      scheduleResize();
      requestAnimationFrame(() => {
        if (!disposed) terminal?.focus();
      });
    };
    hostParent?.addEventListener(TERMINAL_SEATED, onSeated);

    const initialSize = measure();
    lastSize = initialSize;
    void controller.start(initialSize);
    if (isVisible()) terminal?.focus();

    return () => {
      disposed = true;
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      hostParent?.removeEventListener(TERMINAL_SEATED, onSeated);
      sendInputRef.current = () => {};
      hoveredLinkRef.current = null;
      observer?.disconnect();
      scrollSub?.dispose();
      writeSub?.dispose();
      linkProvider?.dispose();
      osc52?.dispose();
      data?.dispose();
      releaseWebgl?.();
      terminal?.dispose();
      terminalRef.current = null;
      void queue.drain().then(() => controller.close());
    };
  }, [
    port,
    lease,
    attempt,
    copySelection,
    copyText,
    openFind,
    openLinkTarget,
    pasteFromClipboard,
  ]);

  useEffect(
    () =>
      appearance.watch(() => {
        if (terminalRef.current !== null)
          applyTerminalAppearance(terminalRef.current, appearance.face());
      }),
    [appearance],
  );

  const retry = {
    label: "Retry",
    icon: "retry",
    onPress: () => setAttempt((count) => count + 1),
  } as const;
  const lost = state.status === "failed" || state.status === "closed";

  const menuItem = (
    label: string,
    icon: IconName,
    keys: string | null,
    enabled: boolean,
    onSelect: () => void,
  ) => (
    <button
      key={label}
      type="button"
      role="menuitem"
      disabled={!enabled}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => {
        setContextMenu(null);
        onSelect();
      }}
      className="flex w-full items-center gap-2 rounded-press px-2.5 py-1.5 text-left text-ui text-ink hover:bg-hover disabled:opacity-40"
    >
      <span className="shrink-0 text-muted">
        <Icon name={icon} size={14} />
      </span>
      <span className="flex-1">{label}</span>
      {keys !== null ? (
        <span className="font-mono text-meta text-muted">{keys}</span>
      ) : null}
    </button>
  );

  return (
    <div
      ref={rootRef}
      className="relative flex min-h-0 flex-1 flex-col"
      data-terminal=""
      data-terminal-state={state.status}
      onCopy={(event) => {
        const terminal = terminalRef.current;
        if (terminal === null || !terminal.hasSelection()) return;
        const selected = terminal.getSelection();
        if (selected.length === 0) return;
        event.clipboardData?.setData("text/plain", selected);
        event.preventDefault();
      }}
      onPaste={(event) => {
        const terminal = terminalRef.current;
        if (terminal === null) return;
        const target = event.target;
        if (
          target instanceof HTMLElement &&
          target.closest("[data-terminal-find]") !== null
        )
          return;
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (text.length === 0) return;
        event.preventDefault();
        terminal.paste(text);
      }}
      onContextMenu={(event) => {
        const terminal = terminalRef.current;
        if (terminal === null) return;
        if (terminal.modes.mouseTrackingMode !== "none" && !event.shiftKey)
          return;
        const target = event.target;
        if (
          target instanceof HTMLElement &&
          target.closest("[data-terminal-find]") !== null
        )
          return;
        event.preventDefault();
        const bounds = rootRef.current?.getBoundingClientRect();
        const x =
          bounds === undefined
            ? event.clientX
            : Math.max(
                8,
                Math.min(event.clientX - bounds.left, bounds.width - 208),
              );
        const y =
          bounds === undefined
            ? event.clientY
            : Math.max(
                8,
                Math.min(event.clientY - bounds.top, bounds.height - 220),
              );
        setContextMenu({
          x,
          y,
          hasSelection: terminal.hasSelection(),
          link: hoveredLinkRef.current,
        });
      }}
    >
      {state.status === "failed" ? (
        <StandingBanner
          tone="lost"
          busy={false}
          title={state.message}
          presses={[retry]}
        >
          {`The terminal on ${machine} could not open`}
          <span className="text-muted">{`: ${state.message}`}</span>
        </StandingBanner>
      ) : null}
      {state.status === "closed" ? (
        <StandingBanner tone="warn" busy={false} title={null} presses={[retry]}>
          {`closed · ${machine}`}
        </StandingBanner>
      ) : null}
      {state.status === "connecting" ? (
        <div
          role="status"
          className="flex h-8 flex-none items-center gap-2 px-5 text-ui text-muted"
        >
          <Loader />
          {`opening · ${machine}`}
        </div>
      ) : null}
      <div
        ref={host}
        className={cx(
          "min-h-0 flex-1 overflow-hidden px-5 py-3 [contain:strict] [&_.xterm]:h-full",
          lost && "opacity-50",
        )}
        role="log"
        aria-label="Live terminal"
        aria-live="off"
        onMouseDown={(event) => {
          if (event.button === 0 && event.target === host.current)
            terminalRef.current?.focus();
        }}
      />
      {findOpen ? (
        <div
          data-terminal-find=""
          role="search"
          aria-label="Find in terminal"
          className="absolute right-4 top-2 z-20 flex items-center gap-1 rounded-card border border-line-strong bg-card px-2 py-1.5 shadow-pop"
        >
          <span className="shrink-0 text-muted">
            <Icon name="search" size={14} />
          </span>
          <input
            ref={searchInputRef}
            type="text"
            {...TYPED}
            value={findQuery}
            placeholder="Find in terminal"
            aria-label="Find in terminal"
            onChange={(event) => setFindQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                closeFind();
              } else if (event.key === "Enter") {
                event.preventDefault();
                stepFind(event.shiftKey ? -1 : 1);
              }
            }}
            className={cx(
              "w-44 rounded-press border border-line bg-paper px-2 py-0.5 font-mono text-meta text-ink",
              FOCUS_RING,
            )}
          />
          <span
            className="min-w-12 text-center font-mono text-meta text-muted"
            aria-live="polite"
          >
            {matchCountWords(findQuery, findMatches.length, findIndex)}
          </span>
          <button
            type="button"
            title="Match case"
            aria-label="Match case"
            aria-pressed={findCaseSensitive}
            onClick={() => setFindCaseSensitive((value) => !value)}
            className={cx(glyphPressClass("row"), "font-mono text-meta")}
          >
            Aa
          </button>
          <button
            type="button"
            title="Previous match (⇧↵)"
            aria-label="Previous match"
            disabled={findMatches.length === 0}
            onClick={() => stepFind(-1)}
            className={glyphPressClass("row")}
          >
            <Icon name="chevron_u" size={14} />
          </button>
          <button
            type="button"
            title="Next match (↵)"
            aria-label="Next match"
            disabled={findMatches.length === 0}
            onClick={() => stepFind(1)}
            className={glyphPressClass("row")}
          >
            <Icon name="chevron_d" size={14} />
          </button>
          <button
            type="button"
            title="Close find (Esc)"
            aria-label="Close find"
            onClick={closeFind}
            className={glyphPressClass("row")}
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      ) : null}
      {hoveredLink !== null ? (
        <div
          data-terminal-link-preview=""
          className="pointer-events-none absolute bottom-3 left-5 z-10 flex max-w-[min(80%,560px)] items-center gap-1.5 rounded-press border border-line bg-card px-2.5 py-1 font-mono text-meta text-ink shadow-pop"
        >
          <span className="shrink-0 text-muted">
            <Icon
              name={hoveredLink.kind === "web" ? "external" : "file"}
              size={12}
            />
          </span>
          <span className="truncate">{hoveredLink.label}</span>
        </div>
      ) : null}
      {scrolledUp ? (
        <button
          type="button"
          title="Scroll to bottom (⌘End)"
          aria-label="Scroll to bottom"
          onClick={() => {
            terminalRef.current?.scrollToBottom();
            terminalRef.current?.focus();
            setScrolledUp(false);
          }}
          className={cx(
            glyphPressClass("filled"),
            "absolute bottom-3 right-5 z-10 shadow-pop",
          )}
        >
          <Icon name="down" size={14} />
        </button>
      ) : null}
      {contextMenu !== null ? (
        <div
          role="menu"
          aria-label="Terminal actions"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="absolute z-30 flex w-48 flex-col gap-0.5 rounded-card border border-line-strong bg-card p-1 shadow-pop"
        >
          {contextMenu.link !== null
            ? [
                menuItem(
                  "Open link",
                  contextMenu.link.kind === "web" ? "external" : "file",
                  null,
                  true,
                  () => openLinkTarget(contextMenu.link!),
                ),
                menuItem("Copy link", "copy", null, true, () =>
                  copyText(
                    contextMenu.link!.kind === "web"
                      ? contextMenu.link!.href
                      : contextMenu.link!.label,
                  ),
                ),
              ]
            : null}
          {menuItem(
            "Copy",
            "copy",
            "⌘C",
            contextMenu.hasSelection,
            copySelection,
          )}
          {menuItem("Paste", "inbox", "⌘V", true, pasteFromClipboard)}
          {menuItem("Select all", "list", "⌘A", true, () => {
            terminalRef.current?.selectAll();
            terminalRef.current?.focus();
          })}
          {menuItem("Find", "search", "⌘F", true, openFind)}
          {menuItem("Clear", "trash", "⌘K", true, () => {
            terminalRef.current?.clear();
            terminalRef.current?.focus();
          })}
        </div>
      ) : null}
      <div
        className="hidden shrink-0 items-center gap-1 overflow-x-auto border-t border-line px-2 py-1 touch:flex"
        role="toolbar"
        aria-label="Terminal keys"
      >
        {TOUCH_KEYS.map(([label, name, input]) => (
          <button
            key={name}
            type="button"
            className={cx(
              pressClass("quiet"),
              "min-w-11 flex-none justify-center font-mono",
            )}
            aria-label={name}
            disabled={state.status !== "ready"}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              controlRef.current = false;
              setControlArmed(false);
              sendInputRef.current(input);
            }}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className={cx(choiceClass(controlArmed), "flex-none font-mono")}
          aria-label="Control next key"
          aria-pressed={controlArmed}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            setControlArmed((value) => !value);
            terminalRef.current?.focus();
          }}
        >
          Ctrl
        </button>
        <button
          type="button"
          className={cx(pressClass("quiet"), "flex-none")}
          aria-label="Paste"
          disabled={state.status !== "ready"}
          onPointerDown={(event) => event.preventDefault()}
          onClick={pasteFromClipboard}
        >
          Paste
        </button>
        <button
          type="button"
          className={cx(pressClass("ghost"), "ml-auto flex-none")}
          aria-label="Show keyboard"
          onClick={() => terminalRef.current?.focus()}
        >
          <Icon name="keyboard" size={14} />
          Keyboard
        </button>
      </div>
    </div>
  );
}
