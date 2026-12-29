import {
  memo,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type RefObject,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import {
  accountNamed,
  isLongMessage,
  SENT_AS_FILE,
  shortModel,
  standsOnWords,
  type Goes,
  type PickedCredential,
} from "../../../../packages/protocol/src/index";
import { FileChip } from "../kit/file-chip";
import { cx, Icon, type IconName } from "../kit/icons";
import { autoModel, ProgramMark } from "../kit/program-mark";
import { Tip } from "../kit/tip";
import { PaletteRow } from "../kit/palette";
import {
  COMPOSER_BOX,
  COMPACT_PRESS,
  FOCUS_RING,
  NAV_GLYPH,
} from "../kit/primitives";
import { printedFor, printedForBox, type Platform } from "../shell/keys";
import { UsageVine } from "../kit/usage-vine";
import type { SharedDraft, SharedFile } from "../phone/share";
import { attachmentLabel, pastedFiles, type Slot } from "./attachments";
import {
  commandRowsOf,
  completeCommand,
  slashQueryOf,
  type CommandRow,
} from "./commands";
import {
  composerCommandOf,
  returnKeyOn,
  sendNowKey,
  type ComposerCommand,
} from "./keys";
import { useTouched } from "../screen/on-screen";
import { useScroll } from "../transcript/scroll";
import { quotePrefix } from "./quotes";
import {
  applied,
  markdownSpans,
  markEdit,
  pastedLink,
  type Edit,
  type Look,
  type Range,
} from "./marks";
import {
  completeMention,
  mentionQueryOf,
  mentionRowsOf,
  type Mention,
  type Mentionable,
} from "./mentions";
import type { Fallen, Stuck, Waiting } from "./fallen";
import type { PrintLine } from "./print-line";
import { GlyphPress, glyphPressClass } from "../kit/glyph-press";

export type BoxCommand = Extract<
  ComposerCommand,
  { readonly kind: "stash" | "history" | "effort" }
>;

export type Route = {
  readonly provider?: string;
  readonly locked?: string | null;
  readonly program: string;
  readonly credential: PickedCredential | null;
  readonly model: string | null;
  readonly modelShown: string | null;
  readonly effort: string | null;
  readonly ran: string | null;
  readonly kind: string | null;
};

export type RouteShown =
  | { readonly kind: "chosen"; readonly route: Route }
  | { readonly kind: "stale"; readonly route: Route; readonly why: string }
  | { readonly kind: "reading" }
  | { readonly kind: "unread"; readonly why: string }
  | { readonly kind: "none" };

export type Commands = {
  readonly tend: readonly CommandRow[];
  readonly program: readonly CommandRow[];
  readonly foot: string | null;
};

export type ForkRow = {
  readonly key: string;
  readonly label: string;
  readonly choose: () => void;
};

export type Forks =
  | { readonly kind: "closed" }
  | {
      readonly kind: "open";
      readonly rows: readonly ForkRow[];
      readonly onClose: () => void;
    };

export const FORKS_CLOSED: Forks = { kind: "closed" };

export const FORK_LIST = "Fork from a message";

export type Stop = { readonly kind: "none" } | { readonly kind: "asked" };

export type CarryOn =
  | { readonly kind: "none" }
  | { readonly kind: "offered"; readonly onContinue: () => void }
  | { readonly kind: "going" };

export const NO_CARRY_ON: CarryOn = { kind: "none" };

export const continueShows = (
  carryOn: CarryOn,
  draft: string,
  files: readonly (Slot | SharedFile)[],
): boolean =>
  carryOn.kind !== "none" && draft.trim() === "" && files.length === 0;

export const CONTINUE_TITLE = "Continue interrupted turn";

export type TalkPress = {
  readonly listening: boolean;
  readonly onPress: () => void;
};

export const TALK = "Talk";

export const STOP_LISTENING = "Stop listening";

export type Garden = { readonly name: string; readonly escStops: boolean };

export type Routing = {
  readonly open: boolean;
  readonly drops: (press: ReactElement) => ReactNode;
  readonly pick: () => void;
};

type Reply = {
  readonly message: string;
  readonly quotes: readonly string[];
  readonly remove: (at: number) => void;
};

export type ComposerProps = {
  readonly shared: SharedBox | null;
  readonly placeholder: string;
  /** Said over the words while they are typed, where one swipe away is someone else's field. */
  readonly to: string | null;
  readonly draft: string | Reply;
  readonly onDraft: (draft: string) => void;
  readonly working: boolean;
  readonly route: RouteShown;
  readonly fallen: Fallen;
  readonly routing: Routing | null;
  readonly routeRefusal: string | null;
  readonly stop: Stop;
  readonly carryOn: CarryOn;
  readonly commands: Commands;
  readonly tendies: readonly Mentionable[];
  readonly own: string;
  readonly onSend: (goes: Goes) => void;
  readonly onBox: (command: BoxCommand) => boolean;
  readonly stash: readonly string[];
  readonly onRestore: (index: number) => void;
  readonly onDiscard: (index: number) => void;
  readonly onStop: (() => void) | null;
  readonly files: readonly Slot[];
  readonly onAttach: (() => void) | null;
  readonly onFiles: ((files: readonly File[]) => void) | null;
  readonly onRemove: (key: string) => void;
  readonly cards: readonly string[];
  readonly onPutBack: (at: number) => void;
  readonly printLine: PrintLine;
  readonly forks: Forks;
  readonly garden: Garden;
  readonly platform: Platform;
  readonly talk: TalkPress | null;
};

const STASH_SHOWN = 60;

type Caret = "start" | "end" | number | Range;

type MenuRow = {
  readonly key: string;
  readonly label: string;
  readonly sub: string;
  readonly choose: () => void;
};

type Menu = {
  readonly name: "Commands" | "Tendies" | typeof FORK_LIST;
  readonly icon: "program" | "users" | "pencil";
  readonly key: string;
  readonly rows: readonly MenuRow[];
  readonly foot: string | null;
  readonly dismiss: () => void;
};

const caretOf = (at: Caret, length: number): Range => {
  if (at === "start") return { from: 0, to: 0 };
  if (at === "end") return { from: length, to: length };
  return typeof at === "number" ? { from: at, to: at } : at;
};

const LOOKS: Readonly<Record<Look, string>> = {
  plain: "",
  marker: "text-faint",
  bold: "[-webkit-text-stroke:0.4px_currentColor]",
  italic: "italic",
  code: "rounded-chip bg-paper-deep text-accent-text",
  link: "text-accent-text",
};

const HEADING = "[-webkit-text-stroke:0.5px_currentColor]";

/** A share in the box, which this one press sends. */
export type SharedBox = Omit<SharedDraft, "handOver"> & {
  readonly send: () => void;
};

const BOX_TEXT =
  "px-1.5 py-[5px] touch:py-[11px] font-sans text-prose leading-[22px] whitespace-pre-wrap [overflow-wrap:break-word] [scrollbar-gutter:stable]";

const SLOT = "flex h-8 flex-none items-center touch:h-11";

const Highlight = memo(function Highlight({
  draft,
  placeholder,
  layer,
}: {
  readonly draft: string;
  readonly placeholder: string;
  readonly layer: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      ref={layer}
      aria-hidden="true"
      data-highlight=""
      className={cx(
        "pointer-events-none absolute inset-0 overflow-hidden text-ink",
        BOX_TEXT,
      )}
    >
      {draft === "" ? (
        <span data-preview="" className="block truncate text-faint">
          {placeholder}
        </span>
      ) : null}
      {markdownSpans(draft).map((span, at) => (
        <span
          key={at}
          data-look={span.look}
          className={cx(
            LOOKS[span.look],
            ...span.emphasis.map((each) => LOOKS[each]),
            span.heading && span.look !== "marker" ? HEADING : "",
          )}
        >
          {span.text}
        </span>
      ))}{" "}
    </div>
  );
});

const rangeOf = (box: HTMLTextAreaElement): Range => ({
  from: box.selectionStart,
  to: box.selectionEnd,
});

const MENU_KEYS = new Set(["ArrowDown", "ArrowUp", "Tab", "Enter", "Escape"]);

function BoxMenu({
  menu,
  selected,
  onHover,
}: {
  readonly menu: Menu;
  readonly selected: number;
  readonly onHover: (index: number) => void;
}) {
  const ids = useId();
  return (
    <div
      data-menu=""
      className="absolute inset-x-[6px] bottom-full z-[var(--z-menu)] mb-1 max-h-[40vh] overflow-y-auto rounded-menu p-1 floating"
    >
      <div role="listbox" aria-label={menu.name}>
        {menu.rows.map((row, index) => (
          <PaletteRow
            key={row.key}
            id={`${ids}-${index}`}
            icon={menu.icon}
            label={row.label}
            sub={row.sub}
            keys={null}
            depth={0}
            disabled={false}
            selected={index === selected}
            onSelect={row.choose}
            onHover={() => onHover(index)}
          />
        ))}
      </div>
      <div data-menu-foot="">
        {menu.foot === null ? null : (
          <p className="m-0 px-2 pb-1 pt-[6px] text-meta text-faint">
            {menu.foot}
          </p>
        )}
      </div>
    </div>
  );
}

const goesOf = (command: ComposerCommand): Goes | null => {
  if (command.kind === "send") return "now";
  return command.kind === "follow-up" || command.kind === "queue"
    ? "after"
    : null;
};

function SharePress({
  glyph,
  words,
  disabled,
  onPress,
}: {
  readonly glyph: IconName;
  readonly words: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-disabled={disabled}
      className={cx(
        COMPACT_PRESS,
        "flex-none aria-disabled:cursor-default aria-disabled:opacity-40",
      )}
      onClick={() => {
        if (!disabled) onPress();
      }}
    >
      <Icon name={glyph} size={NAV_GLYPH} />
      {words}
    </button>
  );
}

function StashChips({
  stash,
  onRestore,
  onDiscard,
}: {
  readonly stash: readonly string[];
  readonly onRestore: (index: number) => void;
  readonly onDiscard: (index: number) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 px-3 pt-2" data-stash="">
      {stash.map((text, index) => (
        <span
          key={`stash-${index}`}
          data-stashed=""
          className="inline-flex min-h-[22px] min-w-0 max-w-full items-center gap-[2px] rounded-chip bg-accent-wash pl-[6px] text-meta text-accent-text touch:min-h-11"
        >
          <button
            type="button"
            title="Restore"
            aria-label={`Restore stashed message: ${text.slice(0, STASH_SHOWN)}`}
            className={cx(
              "flex min-w-0 cursor-pointer items-center gap-1 rounded-chip border-0 bg-transparent p-0 text-meta text-accent-text hover:text-ink touch:min-h-11",
              FOCUS_RING,
            )}
            onClick={() => onRestore(index)}
          >
            <Icon name="restore" size={12} />
            <span className="truncate">
              stashed · {text.slice(0, STASH_SHOWN)}
            </span>
          </button>
          <button
            type="button"
            title="Discard"
            aria-label="Discard stashed message"
            className={cx(
              "flex size-[18px] flex-none cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent p-0 text-faint hover:text-ink touch:size-11",
              FOCUS_RING,
            )}
            onClick={() => onDiscard(index)}
          >
            <Icon name="x" size={10} />
          </button>
        </span>
      ))}
    </div>
  );
}

const REMOVE_PRESS = cx(
  "flex size-[18px] flex-none cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent p-0 text-faint hover:text-ink touch:size-11",
  FOCUS_RING,
);

function BoxFiles({
  files,
  onRemove,
  cards,
  onPutBack,
  locked,
}: {
  readonly locked: boolean;
  readonly files: readonly (Slot | SharedFile)[];
  readonly onRemove: (key: string) => void;
  readonly cards: readonly string[];
  readonly onPutBack: (at: number) => void;
}) {
  const attaching = files.some((slot) => slot.kind === "attaching");
  return (
    <div
      className="flex flex-wrap gap-1 px-3 pt-2 touch:max-h-[18vh] touch:overflow-y-auto"
      data-box-files=""
    >
      {files.flatMap((slot) =>
        slot.kind === "shared" && slot.picture !== null
          ? [
              <span
                key={slot.key}
                className="relative inline-flex flex-none"
                data-box-picture=""
              >
                <img
                  src={slot.picture}
                  alt={slot.file.name}
                  className="size-20 rounded-press border border-line object-cover"
                />
                <button
                  type="button"
                  title="Remove"
                  aria-label={`Remove ${slot.file.name}`}
                  className={cx(
                    "absolute -top-3 -right-3 flex size-8 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-muted hover:text-ink",
                    FOCUS_RING,
                  )}
                  disabled={locked}
                  onClick={() => onRemove(slot.key)}
                >
                  <span className="flex size-5 items-center justify-center rounded-full border border-line bg-surface">
                    <Icon name="x" size={10} />
                  </span>
                </button>
              </span>,
            ]
          : slot.kind === "attached" || slot.kind === "shared"
            ? [
                <span
                  key={slot.key}
                  className="inline-flex min-w-0 max-w-full items-center"
                >
                  <FileChip icon="paperclip" label={attachmentLabel(slot.file)}>
                    {attachmentLabel(slot.file)}
                  </FileChip>
                  <button
                    type="button"
                    title="Remove"
                    aria-label={`Remove ${slot.file.name}`}
                    className={REMOVE_PRESS}
                    disabled={locked}
                    onClick={() => onRemove(slot.key)}
                  >
                    <Icon name="x" size={10} />
                  </button>
                </span>,
              ]
            : [],
      )}
      {cards.map((line, at) => (
        <span
          key={`${at}-${line}`}
          className="inline-flex min-w-0 max-w-full items-center"
          data-box-card=""
        >
          <FileChip icon="square" label={line}>
            {line}
          </FileChip>
          <button
            type="button"
            title="Put back"
            aria-label={`Put back ${line}`}
            className={REMOVE_PRESS}
            onClick={() => onPutBack(at)}
          >
            <Icon name="x" size={10} />
          </button>
        </span>
      ))}
      {attaching ? (
        <FileChip icon="clock" label="attaching…">
          attaching…
        </FileChip>
      ) : null}
    </div>
  );
}

const ATTACH = "Attach a file";

const SEND = "Send";

const CHOOSE_ROUTE = "Choose the program and model.";

const NO_ROUTE = "No model to run on";

const READING_ROUTE = `${CHOOSE_ROUTE} Reading the program…`;

const UNREAD_ROUTE = `${CHOOSE_ROUTE} Runs on an unknown program.`;

const sentence = (why: string): string =>
  /[.!?…]$/.test(why) ? why : `${why}.`;

const modelOf = (route: Omit<Route, "kind">): string =>
  route.model === null
    ? (route.ran ?? autoModel(null))
    : (route.modelShown ?? shortModel(route.model));

export const routeWords = (route: Omit<Route, "kind">): string => {
  const model = route.model === null ? autoModel(route.ran) : modelOf(route);
  return [
    route.provider ?? route.program,
    ...(route.provider || route.credential === null
      ? []
      : [standsOnWords(route.credential)]),
    ...(route.locked ? ["Locked to " + route.locked] : []),
    model,
    ...(route.effort === null ? [] : [route.effort]),
  ].join(" · ");
};

type Drawn = {
  readonly account: string | null;
  readonly model: string;
  readonly effort: string | null;
} | null;

type Pressed = {
  readonly words: string;
  readonly tip: { readonly text: string; readonly detail: string | null };
  readonly kind: string | null;
  readonly drawn: Drawn;
};

const drawnOf = (route: Route): Drawn => ({
  account: route.provider
    ? route.locked
      ? "Locked · " + route.locked
      : null
    : route.credential === null || route.credential.kind === "own"
      ? null
      : accountNamed(route.credential),
  model: modelOf(route),
  effort: route.effort,
});

const waitingWords = (waiting: Waiting): string =>
  `${waiting.program} · ${waiting.account} is spent, so this runs on a fallback${waiting.back === null ? "" : ` until ${waiting.back}`}.`;

const spentWhat = (stuck: Stuck): string =>
  stuck.fallbacks ? "Every fallback is spent" : "This route is spent";

const stuckWords = (stuck: Stuck): string =>
  `${spentWhat(stuck)}; nothing can run${stuck.back === null ? "" : ` until ${stuck.back}`}. ${stuck.fallbacks ? "Open the fallbacks to wait or pick another model." : "Open the picker to pick another model."}`;

const saidAlone = (words: string): Pick<Pressed, "words" | "tip"> => ({
  words,
  tip: { text: words, detail: null },
});

const pressedOf = (shown: RouteShown, fallen: Fallen): Pressed => {
  if (shown.kind === "chosen" || shown.kind === "stale") {
    const runs = routeWords(shown.route);
    const fell =
      fallen.stuck !== null
        ? stuckWords(fallen.stuck)
        : fallen.waiting === null
          ? null
          : waitingWords(fallen.waiting);
    return {
      words: [
        `${CHOOSE_ROUTE} Runs on ${runs}.`,
        ...(fell === null ? [] : [fell]),
      ].join(" "),
      tip: { text: runs, detail: fell },
      kind: shown.route.kind,
      drawn: drawnOf(shown.route),
    };
  }
  if (shown.kind === "reading")
    return {
      ...saidAlone(READING_ROUTE),
      kind: null,
      drawn: { account: null, model: "Reading…", effort: null },
    };
  if (shown.kind === "unread")
    return { ...saidAlone(UNREAD_ROUTE), kind: null, drawn: null };
  return {
    ...saidAlone(CHOOSE_ROUTE),
    kind: null,
    drawn: { account: null, model: NO_ROUTE, effort: null },
  };
};

const unreadWords = (shown: RouteShown): string | null => {
  if (shown.kind === "stale")
    return `The program was not read again: ${sentence(shown.why)}`;
  if (shown.kind === "unread")
    return `The program could not be read: ${sentence(shown.why)}`;
  return null;
};

function RouteUnread({ route }: { readonly route: RouteShown }) {
  const words = unreadWords(route);
  return words === null ? null : (
    <p
      role="status"
      data-route-unread=""
      className="m-0 whitespace-pre-line px-[6px] pt-[5px] text-meta text-red"
    >
      {words}
    </p>
  );
}

const SHED = {
  account: "@max-[540px]/strip:hidden",
  effort: "@max-[470px]/strip:hidden",
  facts: "@max-[480px]/strip:hidden",
  vine: {
    drawing: "@max-[620px]/strip:hidden",
    label: "@max-[440px]/strip:hidden",
    short: "hidden @max-[440px]/strip:inline",
  },
} as const;

function RoutePress({
  route,
  fallen,
  refused,
  ...given
}: {
  readonly route: RouteShown;
  readonly fallen: Fallen;
  readonly refused: boolean;
} & Omit<HTMLAttributes<HTMLElement>, "children">) {
  const { words, tip, kind, drawn } = pressedOf(route, fallen);
  const red = refused || fallen.stuck !== null;
  const ink = red ? "text-red" : "text-ink";
  const quiet = red ? "text-red" : "text-faint";
  const moved = fallen.moved.kind === "just" ? fallen.moved : null;
  return (
    <Tip detail={tip.detail} keys={null} text={tip.text} {...given}>
      <button
        key={moved === null ? "still" : `moved-${moved.key}`}
        type="button"
        aria-label={words}
        data-route-press=""
        data-red={red ? "" : undefined}
        data-moved={moved === null ? undefined : ""}
        className={cx(
          "-ml-[6px] flex h-7 min-w-0 cursor-pointer items-center gap-[6px] rounded-press border-0 bg-transparent px-[6px] text-meta hover:bg-hover data-[popup-open]:bg-selected touch:min-h-11",
          moved === null ? "" : "animate-route-moved",
          FOCUS_RING,
        )}
      >
        {moved === null || fallen.waiting === null ? null : (
          <span
            data-moved-from=""
            className="flex flex-none items-center gap-[3px] text-faint"
          >
            <ProgramMark kind={moved.from} size={11} />
            <Icon name="right" size={10} />
          </span>
        )}
        <span className={cx("flex flex-none", ink)}>
          <ProgramMark kind={kind} size={12} />
        </span>
        {drawn === null ? null : (
          <span
            data-route-model=""
            className={cx(
              "min-w-0 overflow-x-auto whitespace-nowrap font-medium [scrollbar-width:none]",
              ink,
            )}
          >
            {drawn.model}
          </span>
        )}
        {drawn === null ||
        drawn.effort === null ||
        fallen.stuck !== null ? null : (
          <span
            data-route-effort=""
            className={cx("flex-none whitespace-nowrap", quiet, SHED.effort)}
          >
            {drawn.effort}
          </span>
        )}
        {drawn === null ||
        drawn.account === null ||
        fallen.stuck !== null ? null : (
          <span
            data-route-account=""
            className={cx(
              "min-w-0 truncate font-mono text-fact",
              quiet,
              SHED.account,
            )}
          >
            {drawn.account}
          </span>
        )}
        {fallen.stuck === null ? null : (
          <span
            data-route-stuck=""
            className="flex flex-none items-center gap-[4px] whitespace-nowrap pl-1 text-red"
          >
            <span className="text-red/50">·</span>
            <span>{`${fallen.stuck.fallbacks ? "all spent" : "spent"}${fallen.stuck.back === null ? "" : " until"}`}</span>
            {fallen.stuck.back === null ? null : (
              <span className="font-mono text-fact">{fallen.stuck.back}</span>
            )}
          </span>
        )}
        <span className={cx("flex flex-none", quiet)}>
          <Icon name="chevron_d" size={10} />
        </span>
      </button>
    </Tip>
  );
}

function StuckLine({
  stuck,
  routing,
}: {
  readonly stuck: Stuck;
  readonly routing: Routing | null;
}) {
  return (
    <p
      role="alert"
      data-route-stuck-line=""
      className="m-0 flex flex-wrap items-baseline gap-x-2 px-[6px] pt-[5px] text-meta text-red touch:px-3"
    >
      <span>
        {spentWhat(stuck)}. Nothing runs until{" "}
        {stuck.back === null ? (
          stuck.fallbacks ? (
            "one is free again"
          ) : (
            "it is free again"
          )
        ) : (
          <span className="font-mono text-fact">{stuck.back}</span>
        )}
        {stuck.back === null || stuck.program === null || !stuck.fallbacks
          ? ""
          : `, when ${stuck.program} is free`}
        .
      </span>
      {routing === null ? null : (
        <button
          type="button"
          className={cx(
            "cursor-pointer rounded-chip border-0 bg-transparent p-0 text-meta text-red underline decoration-red/40 underline-offset-2 hover:decoration-red touch:min-h-11",
            FOCUS_RING,
          )}
          onClick={routing.pick}
        >
          Pick another model
        </button>
      )}
    </p>
  );
}

function ContinuePress({ carryOn }: { readonly carryOn: CarryOn }) {
  const going = carryOn.kind !== "offered";
  return (
    <Tip detail={null} keys={null} text={CONTINUE_TITLE}>
      <button
        type="button"
        aria-label={CONTINUE_TITLE}
        disabled={going}
        data-continue-press=""
        className={glyphPressClass("filled")}
        onClick={carryOn.kind === "offered" ? carryOn.onContinue : undefined}
      >
        <Icon name="play" size={13} />
      </button>
    </Tip>
  );
}

function Quotes({ reply }: { readonly reply: Reply }) {
  const list = useRef<HTMLElement>(null);
  const scroll = useScroll();
  useLayoutEffect(() => {
    if (list.current !== null && reply.quotes.length > 1)
      scroll.bottom(list.current);
  }, [reply.quotes, scroll]);
  return (
    <section
      ref={list}
      aria-label="Quoted text"
      className="mx-2 mt-2 max-h-[min(25vh,180px)] min-w-0 divide-y divide-line overflow-y-auto overscroll-contain rounded-press bg-turn"
    >
      {reply.quotes.map((words, index) => (
        <div
          key={index}
          className="flex min-w-0 items-start gap-2 py-1 pl-2.5 pr-1"
        >
          <span className="mt-1.5 text-muted touch:hidden">
            <Icon name="comment" size={14} />
          </span>
          <blockquote className="m-0 min-w-0 flex-1 whitespace-pre-wrap py-1 text-meta text-ink wrap-anywhere">
            {words}
          </blockquote>
          <GlyphPress
            glyph="x"
            words={`Remove quote ${index + 1}`}
            look="row"
            keys={null}
            current={false}
            disabled={false}
            onPress={() => reply.remove(index)}
          />
        </div>
      ))}
    </section>
  );
}

export function Composer(props: ComposerProps) {
  const {
    shared,
    to,
    working,
    route,
    fallen,
    routing,
    routeRefusal,
    stop,
    carryOn,
    commands,
    tendies,
    own,
    onRestore,
    onDiscard,
    onStop,
    onAttach,
    onFiles,
    onPutBack,
    printLine,
    forks,
    garden,
    platform,
    talk,
  } = props;
  const {
    placeholder,
    draft: writing,
    onDraft: editMessage,
    onSend,
    onBox,
    stash,
    files,
    onRemove,
    cards,
  } = shared === null
    ? props
    : {
        placeholder: "Message…",
        draft: shared.text,
        onDraft: shared.edit,
        onSend: shared.send,
        onBox: () => false,
        stash: [],
        files: shared.files,
        onRemove: shared.remove,
        cards: [],
      };
  const reply = typeof writing === "string" ? null : writing;
  const message = typeof writing === "string" ? writing : writing.message;
  const prefix = reply === null ? "" : quotePrefix(reply.quotes);
  const draft = message.slice(prefix.length);
  const onDraft = (words: string): void => editMessage(prefix + words);
  const continues = shared === null && continueShows(carryOn, message, files);
  const returnKey = returnKeyOn(useTouched());
  const ready = message.trim() !== "" || files.length > 0;
  const locked = shared !== null && shared.busy;
  const field = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<Caret | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(draft.length);
  const [selected, setSelected] = useState(0);
  const [completed, setCompleted] = useState<Mention | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(() => {
    const query = slashQueryOf(message);
    return query === null ? null : `/${query}`;
  });
  useLayoutEffect(() => {
    setSelected((was) => (was === 0 ? was : 0));
    setCompleted((was) =>
      was && draft.startsWith(`@${was.query}`, was.start) ? was : null,
    );
    const wanted = caret.current;
    const box = field.current;
    caret.current = null;
    if (wanted === null || box === null) return;
    const to = caretOf(wanted, box.value.length);
    box.setSelectionRange(to.from, to.to);
    setAt(to.to);
  }, [draft]);
  const completeTo = (next: string, to: Caret): void => {
    caret.current = to;
    onDraft(next);
  };
  const edited = (box: HTMLTextAreaElement, edit: Edit): void => {
    caret.current = edit.select;
    box.setSelectionRange(edit.range.from, edit.range.to);
    if (!box.ownerDocument.execCommand("insertText", false, edit.text))
      onDraft(applied(draft, edit));
  };
  const menuOf = (): Menu | null => {
    if (shared !== null) return null;
    if (forks.kind === "open")
      return {
        name: FORK_LIST,
        icon: "pencil",
        key: "fork",
        rows: forks.rows.map((row) => ({
          key: row.key,
          label: row.label,
          sub: "",
          choose: row.choose,
        })),
        foot: null,
        dismiss: forks.onClose,
      };
    const query = slashQueryOf(message);
    if (query !== null) {
      const key = `/${query}`;
      const rows = commandRowsOf(query, commands.tend, commands.program).map(
        (row) => ({
          key: row.id,
          label: `/${row.id}`,
          sub: row.description ?? "",
          choose: () => completeTo(completeCommand(row), "end"),
        }),
      );
      return {
        name: "Commands",
        icon: "program",
        key,
        rows,
        foot: commands.foot,
        dismiss: () => setDismissed(key),
      };
    }
    const mention = mentionQueryOf(draft, Math.min(at, draft.length));
    if (mention === null) return null;
    // After a choice, the inserted space ends the name even if a longer one matches.
    if (
      completed?.start === mention.start &&
      mention.query.startsWith(completed.query)
    )
      return null;
    const rows = mentionRowsOf(tendies, mention.query, own).map((tendy) => {
      const done = completeMention(draft, mention, tendy.name);
      return {
        key: tendy.name,
        label: `@${tendy.name}`,
        sub: "",
        choose: () => {
          setCompleted({ start: mention.start, query: `${tendy.name} ` });
          completeTo(done.draft, done.caret);
        },
      };
    });
    const key = `@${mention.start}:${mention.query}`;
    return {
      name: "Tendies",
      icon: "users",
      key,
      rows,
      foot: null,
      dismiss: () => setDismissed(key),
    };
  };
  const found = menuOf();
  const menu =
    found === null || found.rows.length === 0 || found.key === dismissed
      ? null
      : found;
  const chosen = menu === null ? 0 : Math.min(selected, menu.rows.length - 1);
  const menuKeyed = (
    open: Menu,
    event: KeyboardEvent<HTMLTextAreaElement>,
  ): void => {
    event.preventDefault();
    event.stopPropagation();
    const count = open.rows.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      setSelected(
        (chosen + (event.key === "ArrowDown" ? 1 : count - 1)) % count,
      );
      return;
    }
    if (event.key === "Escape") {
      open.dismiss();
      return;
    }
    open.rows[chosen]?.choose();
  };
  const keyed = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    // Leave IME choices to the browser without letting Escape stop the turn.
    if (event.nativeEvent.isComposing) return event.stopPropagation();
    if (locked) return;
    if (menu !== null && MENU_KEYS.has(event.key)) {
      menuKeyed(menu, event);
      return;
    }
    const box = event.currentTarget;
    const collapsed = box.selectionStart === box.selectionEnd;
    const command = composerCommandOf(
      platform,
      {
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        composing: event.nativeEvent.isComposing,
      },
      {
        returnKey,
        running: working,
        draft,
        caretAtStart: collapsed && box.selectionStart === 0,
        caretAtEnd: collapsed && box.selectionEnd === draft.length,
        selected: !collapsed,
        menuOpen: routing?.open === true || menu !== null,
      },
    );
    if (command === null || command.kind === "abort") return;
    if (command.kind === "mark") {
      event.preventDefault();
      edited(box, markEdit(draft, rangeOf(box), command.mark));
      return;
    }
    const goes = goesOf(command);
    if (goes !== null) {
      event.preventDefault();
      onSend(goes);
      return;
    }
    if (
      command.kind === "send" ||
      command.kind === "follow-up" ||
      command.kind === "queue" ||
      !onBox(command)
    )
      return;
    event.preventDefault();
    if (command.kind === "history")
      caret.current = command.delta === -1 ? "start" : "end";
  };
  const keepFocus = (event: MouseEvent<HTMLElement>): void => {
    if (
      event.target instanceof Element &&
      event.target.closest("button") &&
      field.current === event.currentTarget.ownerDocument.activeElement
    )
      event.preventDefault();
  };
  const sendKey = sendNowKey({ returnKey, running: working });
  const hint = reply === null ? placeholder : "Reply…";
  const sendPress = continues ? (
    <ContinuePress carryOn={carryOn} />
  ) : (
    <GlyphPress
      glyph="up"
      words={SEND}
      keys={sendKey === null ? null : printedForBox(sendKey)}
      look={ready ? "filled" : "resting"}
      current={false}
      disabled={shared?.busy === true}
      onPress={() => onSend("now")}
    />
  );
  return (
    <div
      className="relative mt-auto pb-[6px] pt-2 touch:pt-3 touch:pb-2"
      data-composer=""
      data-sharing={shared?.id}
    >
      {shared?.failure ? (
        <p
          role="alert"
          className="m-0 px-2 pb-2 text-meta wrap-anywhere text-red"
        >
          {shared.failure}
        </p>
      ) : null}
      {menu === null ? null : (
        <BoxMenu menu={menu} selected={chosen} onHover={setSelected} />
      )}
      <div className={cx(COMPOSER_BOX, "dark:border-line-strong")}>
        {stash.length === 0 ? null : (
          <StashChips
            stash={stash}
            onRestore={onRestore}
            onDiscard={onDiscard}
          />
        )}
        {files.length === 0 && cards.length === 0 ? null : (
          <BoxFiles
            locked={locked}
            files={files}
            onRemove={onRemove}
            cards={cards}
            onPutBack={onPutBack}
          />
        )}
        {reply !== null && <Quotes reply={reply} />}
        <div
          data-box-row=""
          className="flex items-end gap-0.5 p-[5px] touch:gap-1"
          onMouseDown={keepFocus}
        >
          {shared !== null || onAttach === null ? null : (
            <div className={SLOT}>
              <GlyphPress
                glyph="paperclip"
                words={ATTACH}
                keys={null}
                look="square"
                current={false}
                disabled={false}
                onPress={onAttach}
              />
            </div>
          )}
          <div className="relative min-w-0 flex-1 self-end">
            {to === null || draft === "" ? null : (
              <span
                data-to=""
                className="block wrap-anywhere pt-1 pl-2 text-fact font-medium text-accent-text"
              >{`To ${to}`}</span>
            )}
            <div className="relative">
              <Highlight draft={draft} placeholder={hint} layer={layer} />
              <textarea
                ref={field}
                aria-label="Message"
                readOnly={locked}
                enterKeyHint={returnKey}
                autoCapitalize="sentences"
                rows={1}
                placeholder={hint}
                value={draft}
                onChange={(event) => {
                  setAt(event.target.selectionStart);
                  onDraft(event.target.value);
                }}
                onSelect={(event) => setAt(event.currentTarget.selectionStart)}
                onKeyDown={keyed}
                onPaste={(event) => {
                  const pasted = pastedFiles(event.clipboardData.items);
                  if (
                    shared === null &&
                    pasted.length > 0 &&
                    onFiles !== null
                  ) {
                    event.preventDefault();
                    onFiles(pasted);
                    return;
                  }
                  const box = event.currentTarget;
                  const range = rangeOf(box);
                  const link =
                    range.from === range.to
                      ? null
                      : pastedLink(
                          draft,
                          range,
                          event.clipboardData.getData("text/plain"),
                        );
                  if (link === null) return;
                  event.preventDefault();
                  edited(box, link);
                }}
                onScroll={(event) => {
                  if (layer.current !== null)
                    layer.current.scrollTop = event.currentTarget.scrollTop;
                }}
                className={cx(
                  "relative block max-h-[40vh] w-full resize-none border-0 bg-transparent text-transparent caret-ink outline-none field-sizing-content placeholder:truncate placeholder:text-transparent touch:min-h-11",
                  // In a short bubble the limits wrap below the route. Keep room
                  // for that row and, when spent, the notice and recovery press.
                  printLine.vines.length < 2
                    ? "touch:max-h-[40cqh]"
                    : fallen.stuck === null
                      ? "touch:max-h-[min(40cqh,100cqh_-_16.5rem)]"
                      : "touch:max-h-[min(40cqh,100cqh_-_22rem)]",
                  BOX_TEXT,
                )}
              />
            </div>
          </div>
          <div className={cx(SLOT, "gap-1")}>
            {shared === null && talk !== null ? (
              <GlyphPress
                glyph="mic"
                words={talk.listening ? STOP_LISTENING : TALK}
                keys={null}
                look="square"
                current={talk.listening}
                disabled={false}
                onPress={talk.onPress}
              />
            ) : null}
            {shared === null && onStop !== null ? (
              <GlyphPress
                glyph="square"
                words={`Stop ${garden.name}`}
                keys={garden.escStops ? printedFor("out", "none") : null}
                look="square"
                current={false}
                disabled={stop.kind !== "none"}
                onPress={onStop}
              />
            ) : null}
            {sendPress}
          </div>
        </div>
        {shared === null ? null : (
          <div
            data-share-row=""
            className="flex items-center gap-[2px] px-[6px] pb-[6px] touch:gap-1 touch:pb-1"
            onMouseDown={keepFocus}
          >
            <SharePress
              glyph="clock"
              words="Later"
              disabled={shared.busy}
              onPress={shared.later}
            />
            <SharePress
              glyph="trash"
              words="Discard"
              disabled={locked}
              onPress={shared.discard}
            />
          </div>
        )}
      </div>
      {shared === null && isLongMessage(message.trim()) ? (
        <p
          role="status"
          data-sent-as-file=""
          className="m-0 px-3 pt-[5px] text-meta text-muted"
        >
          {SENT_AS_FILE}
        </p>
      ) : null}
      {routing === null ? null : <RouteUnread route={route} />}
      {routeRefusal === null ? null : (
        <p
          role="alert"
          data-route-refusal=""
          className="m-0 whitespace-pre-line px-[6px] pt-[5px] text-meta text-red touch:px-3"
        >
          {routeRefusal}
        </p>
      )}
      {fallen.stuck === null ? null : (
        <StuckLine
          stuck={fallen.stuck}
          routing={shared === null ? routing : null}
        />
      )}
      <div className="@container/strip" onMouseDown={keepFocus}>
        <div
          data-route-line=""
          className="flex flex-wrap items-center justify-between gap-x-3 pt-1.5 touch:px-3 keyboard:hidden"
        >
          {shared !== null || routing === null ? (
            <span />
          ) : (
            routing.drops(
              <RoutePress
                route={route}
                fallen={fallen}
                refused={routeRefusal !== null}
              />,
            )
          )}
          <div
            data-print-line=""
            className="ml-auto flex min-w-0 items-center gap-2 font-mono text-fact text-faint"
          >
            {printLine.facts.length === 0 ? null : (
              <p className="m-0 flex min-w-0 gap-2.5 overflow-hidden whitespace-nowrap">
                {printLine.facts.map((fact) => (
                  <span
                    key={fact.words}
                    data-fact={fact.whenNarrow}
                    className={
                      fact.whenNarrow === "hides" ? SHED.facts : undefined
                    }
                  >
                    {fact.words}
                  </span>
                ))}
              </p>
            )}
            {printLine.vines.length === 0 ? null : (
              <span className="flex flex-none items-center gap-1.5">
                {printLine.vines.map((vine) => (
                  <UsageVine key={vine.kind} vine={vine} shed={SHED.vine} />
                ))}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
