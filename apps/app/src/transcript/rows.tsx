import {
  memo,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  aboutKept,
  decodeWith,
  fileEdits,
  GIVE_CALL,
  isFyi,
  isImage,
  isRecord,
  letterFrom,
  letterFromWords,
  longMessageOf,
  MAIL_CALL,
  NO_EDITS,
  onWords,
  receiptIn,
  roleNameOf,
  TendyId,
  type Called,
  type SentMail,
  type CardNaming,
  type KeptProgram,
  type Edits,
  type FileEdit,
  type GiveReceipt,
  type Cut,
  type FileFacts,
  type Ended,
  type Hand,
  type Json,
  type LetterFrom,
  type AskEnded,
  type MailAbout,
  type CommentAbout,
  type On,
  type OpenItem,
  type ThreadAbout,
  type Summary,
  type ToolInput,
  type ToolOutcome,
  type TranscriptRow,
  type WholePart,
} from "../../../../packages/protocol/src/index";
import { durationWords } from "../../../../packages/view/src/age";
import { cx, Icon, type IconName } from "../kit/icons";
import type { Holdup } from "../composer/attachments";
import { FileChip } from "../kit/file-chip";
import { FileRow, type FileStanding } from "../kit/file-row";
import { GivenFileCard, sizeWords } from "../files/downloads";
import { FOCUS_RING, labelledPress, Press } from "../kit/primitives";
import { AgentWords } from "./agent-words";
import { useCardsBeside, type CardsBeside } from "./cards";
import { useDetail } from "./detail-context";
import { FileEdits } from "./diff";
import { Markdown, ProseLinks, useWords } from "./markdown";
import { PlacesContext } from "./places";
import { TendyChip } from "./tendy-refs";
import {
  DONE_FOLD,
  ProgramCode,
  RUNNING_FOLD,
  ToolOutput,
} from "./tool-output-view";
import {
  FoldedHeading,
  FoldedTurn,
  toolBody,
  ToolHeading,
  tookWords,
  Trace,
  type Given,
  type TraceWord,
} from "./trace";
import { Moved } from "./moved";
import {
  FYI_WAITS_FOR,
  NOT_ATTACHED,
  STEER_NOW,
  SteeringCaption,
  undelivered,
  UserTurn,
  WaitingCaption,
  type Caption,
} from "./turns";
import { DETAIL_BYTES, useWholes, wholeOf } from "./wholes";

const ASK_CALLS: readonly string[] = ["messages.ask", "asked"];

export type NameOf = (hand: Extract<Hand, { kind: "tendy" }>) => string;

export type ProgramOf = (program: string) => KeptProgram | null;

const PLAIN_MARKS: readonly (readonly [RegExp, string])[] = [
  [/^(?:#{1,6}\s+|>\s?)+/, ""],
  [/!?\[([^\]]*)\]\([^)]*\)/g, "$1"],
  [/`+([^`]*)`+/g, "$1"],
  [/\*\*(.+?)\*\*/g, "$1"],
  [/(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g, "$1$2"],
];

const plainOf = (line: string): string =>
  PLAIN_MARKS.reduce(
    (text, [mark, kept]) => text.replace(mark, kept),
    line,
  ).trim();

export const gistOf = (body: string): string =>
  plainOf(
    body
      .split("\n")
      .find((line) => line.trim() !== "")
      ?.trim() ?? "",
  );

function Party({
  from,
  nameOf,
}: {
  readonly from: LetterFrom;
  readonly nameOf: NameOf;
}) {
  const { tendies } = useWords();
  if (from.kind === "tendy")
    return (
      <TendyChip
        tendy={{ id: from.tendy, name: nameOf(from) }}
        open={tendies.open}
        stands="in words"
      />
    );
  return (
    <span className="text-ink">
      {letterFromWords(from, {
        person: "you",
        tendy: (tendy) => nameOf({ kind: "tendy", tendy }),
      })}
    </span>
  );
}

const NO_CAPTION: Caption = { kind: "none" };

export type SlotShown = FileFacts & {
  readonly key: string;
  readonly state:
    | { readonly kind: "attached" }
    | { readonly kind: "failed" }
    | {
        readonly kind: "attaching";
        /** How much of it has arrived, of a hundred. */
        readonly part: number;
        readonly stalled: Holdup | null;
      };
};

export type Carried =
  | { readonly kind: "sent"; readonly files: readonly FileFacts[] }
  | { readonly kind: "slots"; readonly slots: readonly SlotShown[] };

export const NOTHING_CARRIED: Carried = { kind: "sent", files: [] };

type FileShown = {
  readonly file: FileFacts;
  readonly facts: string;
  readonly why: string | null;
  readonly standing: FileStanding;
};

const arrived = (file: FileFacts): FileShown => ({
  file,
  facts: sizeWords(file.sizeBytes),
  why: null,
  standing: { kind: "here" },
});

const slotShown = (slot: SlotShown, caption: Caption): FileShown => {
  const { state } = slot;
  if (state.kind === "failed")
    return {
      file: slot,
      facts: NOT_ATTACHED,
      why: null,
      standing: { kind: "failed", aloud: true },
    };
  if (caption.kind === "failed")
    return {
      file: slot,
      facts: undelivered(caption.unconfirmed),
      why: null,
      standing: { kind: "failed", aloud: false },
    };
  if (state.kind === "attached") return arrived(slot);
  const { part, stalled } = state;
  const doing = `Sending ${slot.name}`;
  if (caption.kind === "paused")
    return {
      file: slot,
      facts: `Paused at ${part}%`,
      why: null,
      standing: { kind: "paused", part, doing },
    };
  if (stalled !== null)
    return {
      file: slot,
      facts: stalled.words,
      why: stalled.why,
      standing: { kind: "waits", part, doing },
    };
  return {
    file: slot,
    facts: `${part}% of ${sizeWords(slot.sizeBytes)}`,
    why: null,
    standing: { kind: "going", part, doing },
  };
};

const filesOf = (carried: Carried, caption: Caption): readonly FileShown[] =>
  carried.kind === "sent"
    ? carried.files.map(arrived)
    : carried.slots.map((slot) => slotShown(slot, caption));

function Files({ files }: { readonly files: readonly FileShown[] }) {
  if (files.length === 0) return null;
  return (
    <span
      className="mt-2 mb-1 flex w-72 max-w-full flex-col gap-2 first:mt-1"
      data-carried-files=""
    >
      {files.map(({ file, facts, why, standing }, index) => (
        <FileRow
          key={`${index}-${file.name}`}
          name={file.name}
          label={null}
          picture={isImage(file)}
          facts={facts}
          why={why}
          standing={standing}
          on="bubble"
        />
      ))}
    </span>
  );
}

function PointedCards({ pointed }: { readonly pointed: readonly string[] }) {
  if (pointed.length === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap justify-end gap-1" data-pointed="">
      {pointed.map((line, index) => (
        <FileChip key={`${index}-${line}`} icon="square" label={line}>
          {line}
        </FileChip>
      ))}
    </span>
  );
}

const withoutFile = (carried: Carried, file: string): Carried =>
  carried.kind === "sent"
    ? { kind: "sent", files: carried.files.filter((one) => one.name !== file) }
    : {
        kind: "slots",
        slots: carried.slots.filter(
          (one) => one.name !== file || one.state.kind === "failed",
        ),
      };

export function PersonWords({
  words,
  caption,
  carried,
  pointed,
  edit,
}: {
  readonly words: string;
  readonly caption: Caption;
  readonly carried: Carried;
  readonly pointed: readonly string[];
  readonly edit: (() => void) | null;
}) {
  const long = longMessageOf(words);
  const said = long === null ? words : long.words;
  const kept = long === null ? carried : withoutFile(carried, long.file);
  const files = filesOf(kept, caption);
  return (
    <UserTurn
      caption={caption}
      told={files.some((one) => one.standing.kind !== "here")}
      edit={edit}
    >
      {said === "" ? null : <Markdown text={said} drawnIn="said" />}
      <Files files={files} />
      <PointedCards pointed={pointed} />
    </UserTurn>
  );
}

const YOU_ANSWERED = "You answered";

type Shown = {
  readonly question: string | null;
  readonly line: string;
  readonly words: string;
};

function AnswerCard({ picks }: { readonly picks: readonly Shown[] }) {
  return (
    <div className={DREW_ROW} data-turn="answered">
      <span className="mt-[2px]">
        <Icon name="comment" size={14} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="font-medium text-ink">{YOU_ANSWERED}</span>
        <ol className="m-0 flex list-none flex-col gap-3 p-0" data-answer="">
          {picks.map((pick, at) => (
            <li
              key={at}
              className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]"
            >
              {pick.question === null ? null : <span>{pick.question}</span>}
              <span className="text-prose font-medium text-ink">
                {pick.line}
              </span>
              {pick.words.trim() === "" ? null : (
                <span
                  className="whitespace-pre-wrap pl-3 text-prose text-ink"
                  data-answer-words=""
                >
                  <ProseLinks text={pick.words.trim()} />
                </span>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export { STEER_NOW };

export const WHOLE_PAGE = "The whole page";

export type LetterWaits =
  | { readonly kind: "heard" }
  | { readonly kind: "waiting"; readonly onSteer: (() => void) | null }
  | { readonly kind: "steering" }
  | { readonly kind: "fyi" };

const HEARD: LetterWaits = { kind: "heard" };

const placeWords = (on: On): string => {
  if (on.kind === "page") return WHOLE_PAGE;
  if (on.kind === "spot") {
    const words = onWords(on);
    return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
  }
  return on.quote.trim() === "" ? on.selector : on.quote;
};

const PLACE =
  "inline-flex min-w-0 max-w-full items-center gap-1 self-start font-mono text-fact";

const CARD_AS_A_WHOLE = "The card as a whole";

const aboutPlaceWords = (about: CommentAbout): string => {
  if (about.kind === "board") return `(${about.x}, ${about.y})`;
  return about.kind !== "page" && about.on.kind === "page"
    ? CARD_AS_A_WHOLE
    : placeWords(about.on);
};

const UNNAMED: CardNaming = {
  page: (page) => page,
  region: roleNameOf,
  ask: () => null,
};

const aboutName = (about: CommentAbout, named: CardNaming): string => {
  if (about.kind === "board") return "Board";
  if (about.kind === "page") return named.page(about.page);
  if (about.kind === "ask") return named.ask(about.ask)?.question ?? "an ask";
  return about.kind === "part" ? about.name : named.region(about.region);
};

function Place({ thread }: { readonly thread: ThreadAbout }) {
  const places = useContext(PlacesContext);
  const words = (
    <>
      <span className="shrink-0">
        <Icon name="pin" size={11} />
      </span>
      <span className="[overflow-wrap:anywhere]">
        {aboutPlaceWords(thread.about)}
      </span>
    </>
  );
  if (
    places === null ||
    thread.about.kind !== "page" ||
    !places.shows(thread.about.page)
  )
    return (
      <span className={cx(PLACE, "text-muted")} data-comment-place="">
        {words}
      </span>
    );
  return (
    <button
      type="button"
      className={cx(
        PLACE,
        "cursor-pointer rounded-chip border-0 bg-accent-wash py-px pl-[5px] pr-[7px] text-accent-text hover:underline",
        FOCUS_RING,
      )}
      data-comment-place=""
      onClick={() => places.open(thread)}
    >
      {words}
    </button>
  );
}

function PageName({ pages }: { readonly pages: readonly string[] }) {
  return (
    <span className="text-ink [overflow-wrap:anywhere]">
      {[...new Set(pages)].join(", ")}
    </span>
  );
}

const questionLine = (questions: readonly string[]): string => {
  const first = gistOf(questions[0] ?? "");
  return questions.length > 1
    ? `${first} and ${questions.length - 1} more`
    : first;
};

function EndedAsk({ questions, told }: AskEnded) {
  return (
    <div className="my-1 flex min-w-0 flex-col gap-2" data-letter-ask="">
      <ol className="m-0 flex list-none flex-col gap-1 p-0">
        {questions.map((question, at) => (
          <li key={at} className="min-w-0 font-medium">
            <Markdown text={question} drawnIn="row" />
          </li>
        ))}
      </ol>
      <div className="flex min-w-0 flex-col gap-0.5 text-muted">
        {told.map((line, at) => (
          <Markdown key={at} text={line} drawnIn="row" />
        ))}
      </div>
    </div>
  );
}

const commentsOn = (count: number): string =>
  `${count} ${count === 1 ? "comment" : "comments"} on`;

function LetterWaitsCaption({
  waits,
}: {
  readonly waits: Exclude<LetterWaits, { readonly kind: "heard" }>;
}) {
  if (waits.kind === "steering") return <SteeringCaption />;
  if (waits.kind === "fyi")
    return (
      <span className="mt-[3px] text-meta text-faint" data-queued-caption="">
        Waits for {FYI_WAITS_FOR}
      </span>
    );
  return (
    <WaitingCaption side="start">
      {waits.onSteer === null ? null : (
        <Press kind="ghost" icon="send" onClick={waits.onSteer}>
          {STEER_NOW}
        </Press>
      )}
    </WaitingCaption>
  );
}

export function Letter({
  from,
  words,
  about,
  waits,
  nameOf,
}: {
  readonly from: Hand;
  readonly words: string;
  readonly about: MailAbout;
  readonly waits: LetterWaits;
  readonly nameOf: NameOf;
}) {
  const [open, setOpen] = useState(false);
  const toggle = (): void => setOpen((held) => !held);
  const action =
    waits.kind === "heard" ? null : <LetterWaitsCaption waits={waits} />;
  const places = useContext(PlacesContext);
  const named: CardNaming = places === null ? UNNAMED : places.named;
  const shown = aboutKept(from, about);
  switch (shown.kind) {
    case "answer":
      return action;
    case "askCleared":
      return (
        <FoldedTurn
          icon="comment"
          verb="You cleared"
          party={
            open ? null : (
              <span className="text-ink">{questionLine(shown.questions)}</span>
            )
          }
          gist=""
          action={action}
          open={open}
          onToggle={toggle}
        >
          <EndedAsk questions={shown.questions} told={shown.told} />
        </FoldedTurn>
      );
    case "askClosed":
      return (
        <FoldedTurn
          icon="comment"
          verb="Closed by"
          party={<Party from={letterFrom(from, shown)} nameOf={nameOf} />}
          gist={questionLine(shown.questions)}
          action={action}
          open={open}
          onToggle={toggle}
        >
          <EndedAsk questions={shown.questions} told={shown.told} />
        </FoldedTurn>
      );
    case "shared":
      return (
        <FoldedTurn
          icon="paperclip"
          verb="Shared from"
          party="phone"
          gist={gistOf(
            shown.files.length === 0
              ? words
              : shown.files.map((file) => file.name).join(", "),
          )}
          action={action}
          open={open}
          onToggle={toggle}
        >
          <Files files={shown.files.map(arrived)} />
          <Markdown text={words} drawnIn="row" />
        </FoldedTurn>
      );
    case "nothing":
      return (
        <FoldedTurn
          icon="inbox"
          verb="Message from"
          party={<Party from={letterFrom(from, shown)} nameOf={nameOf} />}
          gist={gistOf(words)}
          action={action}
          open={open}
          onToggle={toggle}
        >
          <Markdown text={words} drawnIn="row" />
        </FoldedTurn>
      );
    case "comments":
      return (
        <FoldedTurn
          icon="comment"
          verb={commentsOn(shown.threads.length)}
          party={
            <PageName
              pages={shown.threads.map((thread) =>
                aboutName(thread.about, named),
              )}
            />
          }
          gist={gistOf(shown.threads[0]?.body ?? "")}
          action={action}
          open={open}
          onToggle={toggle}
        >
          <ol
            className="my-1 flex list-none flex-col gap-2 p-0"
            data-letter-comments=""
          >
            {shown.threads.map((thread) => (
              <li key={thread.id} className="flex min-w-0 flex-col gap-0.5">
                <Place thread={thread} />
                <Markdown text={thread.body} drawnIn="row" />
              </li>
            ))}
          </ol>
        </FoldedTurn>
      );
    case "reply":
      return (
        <FoldedTurn
          icon="comment"
          verb="Reply on"
          party={<PageName pages={[aboutName(shown.thread.about, named)]} />}
          gist={gistOf(shown.reply)}
          action={action}
          open={open}
          onToggle={toggle}
        >
          <Place thread={shown.thread} />
          <p
            className="my-1 whitespace-pre-wrap text-meta text-muted [overflow-wrap:anywhere]"
            data-letter-recalled=""
          >
            {shown.thread.body}
          </p>
          <Markdown text={shown.reply} drawnIn="row" />
        </FoldedTurn>
      );
    case "fyi":
    case "code":
      return (
        <FoldedTurn
          icon="inbox"
          verb={isFyi(shown) ? "FYI from" : "Message from"}
          party={<Party from={letterFrom(from, shown)} nameOf={nameOf} />}
          gist={gistOf(words)}
          action={action}
          open={open}
          onToggle={toggle}
        >
          <Markdown text={words} drawnIn="row" />
        </FoldedTurn>
      );
    case "page":
      return (
        <FoldedTurn
          icon="inbox"
          verb="Page script"
          party={<PageName pages={[named.page(shown.page)]} />}
          gist={gistOf(words)}
          action={action}
          open={open}
          onToggle={toggle}
        >
          <p
            className="my-1 whitespace-pre-wrap text-ui text-ink [overflow-wrap:anywhere]"
            data-letter-page=""
          >
            {words}
          </p>
        </FoldedTurn>
      );
  }
}

const countOf = (cut: Extract<Cut, { readonly kind: "cut" }>): string =>
  cut.lines > 0
    ? `+${cut.lines.toLocaleString()} line${cut.lines === 1 ? "" : "s"}`
    : `+${Math.max(1, Math.round(cut.bytes / 1024)).toLocaleString()} KB`;

export type Kept =
  | { readonly kind: "open" }
  | { readonly kind: "row"; readonly n: number; readonly part: WholePart };

type RestState<T> =
  | { readonly kind: "idle" }
  | { readonly kind: "reading" }
  | { readonly kind: "whole"; readonly whole: T }
  | { readonly kind: "oversized" }
  | { readonly kind: "failed"; readonly why: string };

type Rest<T> = { readonly shown: T; readonly line: ReactNode };

type Read<T> =
  | { readonly kind: "read"; readonly whole: T }
  | { readonly kind: "unread"; readonly why: string };

const asText = (text: string): Read<string> => ({ kind: "read", whole: text });

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
};

const asEdits = (text: string): Read<readonly FileEdit[]> => {
  const read = decodeWith(fileEdits, parsedJson(text));
  return read.kind === "decoded"
    ? { kind: "read", whole: read.value }
    : { kind: "unread", why: read.why };
};

const MIB = 1024 * 1024;

function RestPress({
  icon,
  disabled,
  onPress,
  children,
}: {
  readonly icon: IconName;
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly children: string;
}) {
  return (
    <button
      type="button"
      className={labelledPress("ghost")}
      disabled={disabled}
      onClick={onPress}
    >
      <Icon name={icon} size={11} />
      {children}
    </button>
  );
}

const wholeRead = <T,>(
  text: string,
  read: (text: string) => Read<T>,
): RestState<T> => {
  const made = read(text);
  return made.kind === "read"
    ? { kind: "whole", whole: made.whole }
    : { kind: "failed", why: made.why };
};

const useRest = <T,>(
  shown: T,
  cut: Cut,
  kept: Kept,
  readWhole: (text: string) => Read<T>,
): Rest<T> => {
  const wholes = useWholes();
  const detail = useDetail();
  const [state, setState] = useState<RestState<T>>({ kind: "idle" });
  if (cut.kind === "whole") return { shown, line: null };
  if (cut.rest.kind === "lost" || kept.kind === "open") {
    const why = cut.rest.kind === "lost" ? `: ${cut.rest.why}` : "";
    return {
      shown,
      line: (
        <p
          className="my-1 tabular-nums text-fact text-faint"
          data-cut=""
        >{`${countOf(cut)} not shown${why}`}</p>
      ),
    };
  }
  if (state.kind === "whole") return { shown: state.whole, line: null };
  const bytes = cut.rest.bytes;
  const read = (): void => {
    if (bytes > DETAIL_BYTES) return setState({ kind: "oversized" });
    setState({ kind: "reading" });
    void wholeOf(wholes, kept.n, kept.part).then((whole) =>
      setState(
        whole.kind === "whole"
          ? wholeRead(whole.text, readWhole)
          : { kind: "failed", why: whole.why },
      ),
    );
  };
  if (state.kind === "oversized")
    return {
      shown,
      line: (
        <p className="my-1 tabular-nums text-fact text-faint" data-cut="">
          {`${Math.round(bytes / MIB)} MB is too much for this row — `}
          <RestPress
            icon="window"
            disabled={false}
            onPress={() => detail({ row: kept.n, part: kept.part, bytes })}
          >
            open the full content
          </RestPress>
        </p>
      ),
    };
  return {
    shown,
    line: (
      <p className="my-1 tabular-nums text-fact text-faint" data-cut="">
        <RestPress
          icon="chevron_d"
          disabled={state.kind === "reading"}
          onPress={read}
        >
          {state.kind === "reading"
            ? "Reading…"
            : `${countOf(cut)} — show the rest`}
        </RestPress>
        {state.kind === "failed" ? (
          <span className="ml-2 text-red">{state.why}</span>
        ) : null}
      </p>
    ),
  };
};

export const blank = (words: string): boolean => words.trim() === "";

const tookWord = (took: number | null): TraceWord | null =>
  took === null ? null : [{ words: durationWords(took), tone: "faint" }];

export function Thinking({
  words,
  cut,
  kept,
  took,
}: {
  readonly words: string;
  readonly cut: Cut;
  readonly kept: Kept;
  readonly took: number | null;
}) {
  const [open, setOpen] = useState(false);
  const rest = useRest(words, cut, kept, asText);
  if (blank(words)) return null;
  const body = (
    <>
      <div className="my-1 whitespace-pre-wrap text-meta leading-[1.5] text-muted">
        {rest.shown.trim()}
      </div>
      {rest.line}
    </>
  );
  const heading = (
    <>
      <span className="shrink-0">
        <Icon name="dots" size={12} />
      </span>
      <span className="shrink-0 whitespace-nowrap font-medium">Thinking</span>
      {open ? null : (
        <span
          className="min-w-0 flex-1 basis-0 truncate text-faint"
          data-thinking-gist=""
        >
          {gistOf(words)}
        </span>
      )}
    </>
  );
  return (
    <Trace
      kind="thinking"
      heading={heading}
      word={tookWord(took)}
      fold={{ open, onToggle: () => setOpen((held) => !held), body }}
    />
  );
}

export type ToolState =
  | { readonly kind: "running" }
  | { readonly kind: "ended"; readonly outcome: ToolOutcome };

const whyOf = (state: ToolState): string | null => {
  if (state.kind === "running") return null;
  return state.outcome.kind === "failed" || state.outcome.kind === "blocked"
    ? state.outcome.why
    : null;
};

const wordOf = (
  state: ToolState,
  edits: Edits,
  took: string | null,
): TraceWord => {
  if (state.kind === "running") return [{ words: "running", tone: "faint" }];
  const timed: TraceWord =
    took === null ? [] : [{ words: took, tone: "faint" }];
  if (state.outcome.kind === "done" && edits.files.length > 0)
    return [
      { words: `+${edits.added}`, tone: "added" },
      { words: `−${edits.removed}`, tone: "removed" },
      ...timed,
    ];
  if (state.outcome.kind === "done")
    return took === null ? [{ words: "done", tone: "faint" }] : timed;
  const tone = state.outcome.kind === "stopped" ? "faint" : "error";
  return [
    {
      words:
        took === null
          ? state.outcome.kind
          : `${state.outcome.kind} after ${took}`,
      tone,
    },
  ];
};

const tookOf = (called: Called, took: number | null): string | null =>
  (called.kind === "code" ? tookWords(called.took) : null) ??
  (took === null ? null : durationWords(took));

function Label({ children }: { readonly children: string }) {
  return <p className="m-0 mt-1 text-meta text-faint">{children}</p>;
}

function GivenPart({ given }: { readonly given: Given }) {
  return (
    <>
      <Label>{given.label}</Label>
      {given.look === "content" ? (
        <ToolOutput text={given.text} tone="plain" fold={DONE_FOLD} />
      ) : (
        <p
          className="my-2 min-w-0 whitespace-pre-wrap rounded-row border border-line px-3 py-2 font-mono text-meta leading-[1.6] text-ink [overflow-wrap:anywhere]"
          data-tool-given=""
        >
          {given.text}
        </p>
      )}
    </>
  );
}

const editsKept = (kept: Kept): Kept =>
  kept.kind === "row" ? { ...kept, part: "edits" } : kept;

const codeKept = (kept: Kept): Kept =>
  kept.kind === "row" ? { ...kept, part: "code" } : kept;

const WHOLE_CUT: Cut = { kind: "whole" };

function CodePart({
  code,
  cut,
  kept,
}: {
  readonly code: string;
  readonly cut: Cut;
  readonly kept: Kept;
}) {
  const rest = useRest(code, cut, codeKept(kept), asText);
  return (
    <>
      <Label>Code</Label>
      <ProgramCode source={rest.shown} />
      {rest.line}
    </>
  );
}

export function ToolTrace({
  tool,
  called,
  input,
  output,
  state,
  cut,
  edits,
  kept,
  took,
}: {
  readonly tool: string;
  readonly called: Called;
  readonly input: ToolInput;
  readonly output: string;
  readonly state: ToolState;
  readonly cut: Cut;
  readonly edits: Edits;
  readonly kept: Kept;
  readonly took: number | null;
}) {
  const why = whyOf(state);
  const [choice, setChoice] = useState<boolean | null>(null);
  const rest = useRest(output, cut, kept, asText);
  const diffs = useRest(edits.files, edits.cut, editsKept(kept), asEdits);
  const edited = diffs.shown.length > 0;
  const open = choice ?? (state.kind === "running" || why !== null);
  const said = output.trim() !== "";
  const owned = why !== null && why.trim() !== output.trim();
  const shown = toolBody(called, input);
  const body = (
    <div data-tool-body="">
      {edited ? <FileEdits files={diffs.shown} /> : null}
      {diffs.line}
      {edited ? null : shown.kind === "code" ? (
        <CodePart
          code={shown.code}
          cut={called.kind === "code" ? called.cut : WHOLE_CUT}
          kept={kept}
        />
      ) : shown.kind === "own" ? (
        shown.given === null ? null : (
          <GivenPart given={shown.given} />
        )
      ) : input.kind === "said" ? (
        <>
          <Label>Arguments</Label>
          <ToolOutput
            text={JSON.stringify(input.input, null, 2)}
            tone="plain"
            fold={DONE_FOLD}
          />
        </>
      ) : null}
      {said ? (
        <>
          <Label>
            {shown.kind === "own"
              ? shown.result
              : shown.kind === "code"
                ? "Output"
                : state.kind === "running"
                  ? "Progress · preview"
                  : "Result"}
          </Label>
          <ToolOutput
            text={rest.shown}
            tone={why === null ? "plain" : "error"}
            fold={state.kind === "running" ? RUNNING_FOLD : DONE_FOLD}
          />
        </>
      ) : null}
      {rest.line}
      {owned ? (
        <p
          className="my-1 whitespace-pre-wrap text-meta text-red [overflow-wrap:anywhere]"
          data-why=""
        >
          {why}
        </p>
      ) : null}
    </div>
  );
  const folds =
    edited ||
    input.kind === "said" ||
    shown.kind === "code" ||
    (shown.kind === "own" && shown.given !== null) ||
    said ||
    owned ||
    cut.kind === "cut";
  return (
    <Trace
      kind="tool"
      heading={<ToolHeading tool={tool} called={called} />}
      word={wordOf(state, edits, tookOf(called, took))}
      fold={folds ? { open, onToggle: () => setChoice(!open), body } : null}
    />
  );
}

function EndedLine({ ended }: { readonly ended: Ended }) {
  if (ended.kind !== "failed") return null;
  return (
    <p className="my-1 whitespace-pre-wrap text-meta text-red [overflow-wrap:anywhere]">
      {ended.why}
    </p>
  );
}

function Said({
  words,
  ended,
}: {
  readonly words: string;
  readonly ended: Ended;
}) {
  return (
    <>
      <AgentWords words={words} writing={false} />
      <EndedLine ended={ended} />
    </>
  );
}

const OPEN: Kept = { kind: "open" };

const RUNNING: ToolState = { kind: "running" };

export function Writing({
  open,
  nameOf,
}: {
  readonly open: OpenItem;
  readonly nameOf: NameOf;
}) {
  if (open.kind === "message")
    return <AgentWords words={open.words} writing={true} />;
  if (open.kind === "thinking")
    return (
      <Thinking
        words={open.words}
        cut={{ kind: "whole" }}
        kept={OPEN}
        took={null}
      />
    );
  const asked = askedOf(open.tool, open.input);
  if (asked !== null) return <Asked question={asked} />;
  return (
    <Mailed
      tool={open.tool}
      called={open.called}
      input={open.input}
      state={RUNNING}
      took={null}
      nameOf={nameOf}
      trace={
        <ToolTrace
          tool={open.tool}
          called={open.called}
          input={open.input}
          output={open.output}
          state={RUNNING}
          cut={{ kind: "whole" }}
          edits={NO_EDITS}
          kept={OPEN}
          took={null}
        />
      }
    />
  );
}

const DIVIDER =
  "my-1 flex h-6 w-full items-center gap-2 tabular-nums text-fact text-faint before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line";

export function Divider({
  children,
  kind,
}: {
  readonly children: string;
  readonly kind: string;
}) {
  return (
    <p className={DIVIDER} data-divider={kind}>
      {children}
    </p>
  );
}

export function DividerPress({
  icon,
  expanded,
  onPress,
  children,
}: {
  readonly icon: IconName;
  readonly expanded: boolean | null;
  readonly onPress: () => void;
  readonly children: string;
}) {
  return (
    <button
      type="button"
      aria-expanded={expanded ?? undefined}
      className={cx(
        DIVIDER,
        "cursor-pointer rounded-chip border-0 bg-transparent px-0 hover:text-ink",
        FOCUS_RING,
      )}
      onClick={onPress}
      data-divider-press=""
    >
      <Icon name={icon} size={11} />
      {children}
    </button>
  );
}

function Compaction({
  n,
  summary,
}: {
  readonly n: number;
  readonly summary: Summary;
}) {
  if (summary.kind === "unsaid")
    return <Divider kind="compacted">compacted context</Divider>;
  return <SaidCompaction n={n} words={summary.words} cut={summary.cut} />;
}

function SaidCompaction({
  n,
  words,
  cut,
}: {
  readonly n: number;
  readonly words: string;
  readonly cut: Cut;
}) {
  const [open, setOpen] = useState(false);
  const rest = useRest(words, cut, { kind: "row", n, part: "summary" }, asText);
  return (
    <div data-compaction="">
      <DividerPress
        icon={open ? "chevron_d" : "chevron_r"}
        expanded={open}
        onPress={() => setOpen((held) => !held)}
      >
        compacted context
      </DividerPress>
      {open ? (
        <div className="px-4 pb-1 text-meta text-muted" data-summary="">
          <Markdown text={rest.shown} drawnIn="row" />
          {rest.line}
        </div>
      ) : null}
    </div>
  );
}

const fieldOf = (input: Json, field: string): string | null => {
  if (!isRecord(input)) return null;
  const value = input[field];
  return typeof value === "string" ? value : null;
};

export const givenOf = (
  tool: string,
  outcome: ToolOutcome,
  output: string,
): GiveReceipt | null =>
  tool === GIVE_CALL && outcome.kind === "done" ? receiptIn(output) : null;

export const sentMailOf = (tool: string, input: ToolInput): SentMail | null => {
  if (tool !== MAIL_CALL || input.kind !== "said") return null;
  const to = fieldOf(input.input, "to");
  const body = fieldOf(input.input, "body");
  return to === null || body === null ? null : { to, body };
};

function Mailed({
  tool,
  called,
  input,
  state,
  took,
  nameOf,
  trace,
}: {
  readonly tool: string;
  readonly called: Called;
  readonly input: ToolInput;
  readonly state: ToolState;
  readonly took: number | null;
  readonly nameOf: NameOf;
  readonly trace: ReactNode;
}) {
  const mail = sentMailOf(tool, input);
  if (mail !== null)
    return <MessageTo mail={mail} state={state} took={took} nameOf={nameOf} />;
  return (
    <>
      {(called.kind === "code" ? called.mailed : []).map((one, at) => (
        <MessageTo
          key={at}
          mail={one}
          state={state}
          took={null}
          nameOf={nameOf}
        />
      ))}
      {trace}
    </>
  );
}

function MailedTo({
  to,
  nameOf,
}: {
  readonly to: string;
  readonly nameOf: NameOf;
}) {
  const read = decodeWith(TendyId, to);
  return read.kind === "decoded" ? (
    <Party from={{ kind: "tendy", tendy: read.value }} nameOf={nameOf} />
  ) : (
    <span className="font-mono text-fact text-ink">{to}</span>
  );
}

function MessageTo({
  mail,
  state,
  took,
  nameOf,
}: {
  readonly mail: SentMail;
  readonly state: ToolState;
  readonly took: number | null;
  readonly nameOf: NameOf;
}) {
  const [open, setOpen] = useState(false);
  const why = whyOf(state);
  const word =
    why === null && state.kind === "ended"
      ? tookWord(took)
      : wordOf(state, NO_EDITS, took === null ? null : durationWords(took));
  const party = <MailedTo to={mail.to} nameOf={nameOf} />;
  const body = (
    <div
      className="min-w-0 py-1 text-prose leading-[1.5] text-ink [overflow-wrap:anywhere] phone:text-touch"
      data-folded-body=""
    >
      <Markdown text={mail.body} drawnIn="row" />
      {why === null ? null : (
        <p className="my-1 whitespace-pre-wrap text-meta text-red [overflow-wrap:anywhere]">
          {why}
        </p>
      )}
    </div>
  );
  return (
    <div className="my-1 flex min-w-0 items-start gap-1" data-turn="sent">
      <div className="min-w-0 flex-1">
        <Trace
          kind="message"
          heading={
            <FoldedHeading
              icon="send"
              verb="Message"
              party={party}
              gist={gistOf(mail.body)}
              open={open}
            />
          }
          word={word}
          fold={{ open, onToggle: () => setOpen((held) => !held), body }}
        />
      </div>
    </div>
  );
}

const DRAWING_CALLS: ReadonlySet<string> = new Set([
  "board.page",
  "board.scripted",
  "board.draw",
]);

const DREW = "Drew on the board";

export const drewOn = (
  tool: string,
  input: ToolInput,
  outcome: ToolOutcome,
): string | null =>
  DRAWING_CALLS.has(tool) && input.kind === "said" && outcome.kind === "done"
    ? fieldOf(input.input, "region")
    : null;

const DREW_ROW =
  "my-1 flex w-full min-w-0 items-start gap-2 rounded-card border border-line bg-card px-2.5 py-2 text-left text-meta text-muted";

function Drew({ region }: { readonly region: string }) {
  const cards = useCardsBeside();
  const lit = useRef<CardsBeside | null>(null);
  useEffect(() => () => lit.current?.light(null), []);
  const lighting = (beside: CardsBeside, at: string | null): void => {
    lit.current = at === null ? null : beside;
    beside.light(at);
  };
  const name = cards === null ? null : cards.nameOf(region);
  if (cards === null || name === null)
    return (
      <div className={DREW_ROW} data-turn="drew">
        <span className="mt-[2px]">
          <Icon name="pencil" size={14} />
        </span>
        <span>{DREW}</span>
      </div>
    );
  return (
    <button
      type="button"
      className={cx(DREW_ROW, "cursor-pointer hover:bg-hover", FOCUS_RING)}
      data-turn="drew"
      onMouseEnter={() => lighting(cards, region)}
      onMouseLeave={() => lighting(cards, null)}
      onFocus={() => lighting(cards, region)}
      onBlur={() => lighting(cards, null)}
      onClick={() => cards.go(region)}
    >
      <span className="mt-[2px]">
        <Icon name="pencil" size={14} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span>{DREW}</span>
        <span className="text-prose font-medium text-ink [overflow-wrap:anywhere]">
          {name}
        </span>
      </span>
    </button>
  );
}

const ASKED = "Asked you";

const askedOf = (tool: string, input: ToolInput): string | null => {
  if (
    !ASK_CALLS.includes(tool) ||
    input.kind !== "said" ||
    !isRecord(input.input) ||
    !Array.isArray(input.input.questions)
  )
    return null;
  const [first] = input.input.questions;
  return first === undefined ? null : fieldOf(first, "question");
};

function Asked({ question }: { readonly question: string }) {
  return (
    <div className={DREW_ROW} data-turn="asked">
      <span className="mt-[2px]">
        <Icon name="comment" size={14} />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {`${ASKED}: `}
        <span className="text-prose font-medium text-ink">{question}</span>
      </span>
    </div>
  );
}

export const WENT_BACK = "Went back to an earlier point in the conversation";

export const SCREEN_SHOWED = "The screen showed";

function ScreenSeen({
  seen,
}: {
  readonly seen: Extract<TranscriptRow, { readonly kind: "screen" }>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div data-screen-seen="">
      <FoldedTurn
        icon="monitor"
        verb={SCREEN_SHOWED}
        party={seen.app}
        gist={seen.title.trim() === seen.app.trim() ? "" : gistOf(seen.title)}
        action={null}
        open={open}
        onToggle={() => setOpen((held) => !held)}
      >
        <Files files={seen.files.map(arrived)} />
        {seen.text === "" ? null : (
          <p className="m-0 whitespace-pre-wrap">{seen.text}</p>
        )}
      </FoldedTurn>
    </div>
  );
}

const askedRightAbove = (
  above: TranscriptRow | null,
  question: string,
): boolean =>
  above !== null &&
  above.kind === "tool" &&
  above.outcome.kind === "done" &&
  askedOf(above.tool, above.input) === question;

export const worksIn = (row: TranscriptRow): boolean =>
  row.kind === "thinking" ||
  (row.kind === "tool" &&
    givenOf(row.tool, row.outcome, row.output) === null &&
    drewOn(row.tool, row.input, row.outcome) === null &&
    (row.outcome.kind !== "done" || askedOf(row.tool, row.input) === null));

export const Entry = memo(
  function Entry({
    n,
    row,
    above,
    nameOf,
    programOf,
    edit,
    took,
  }: {
    readonly n: number;
    readonly row: TranscriptRow;
    readonly above: TranscriptRow | null;
    readonly nameOf: NameOf;
    readonly programOf: ProgramOf;
    readonly edit: (() => void) | null;
    readonly took: number | null;
  }) {
    switch (row.kind) {
      case "turn":
        return null;
      case "person":
        if (row.how.kind === "answered")
          return (
            <AnswerCard
              picks={[
                {
                  question: askedRightAbove(above, row.how.question)
                    ? null
                    : row.how.question,
                  line: row.words,
                  words: row.how.words,
                },
              ]}
            />
          );
        return (
          <PersonWords
            words={row.words}
            caption={NO_CAPTION}
            carried={{ kind: "sent", files: row.files }}
            pointed={row.pointed}
            edit={edit}
          />
        );
      case "answer":
        return (
          <AnswerCard
            picks={row.picks.map((pick, at) => ({
              question:
                at === 0 &&
                row.picks.length === 1 &&
                askedRightAbove(above, pick.how.question)
                  ? null
                  : pick.how.question,
              line: pick.line,
              words: pick.how.words,
            }))}
          />
        );
      case "agent":
        return <Said words={row.words} ended={row.ended} />;
      case "thinking":
        return (
          <Thinking
            words={row.words}
            cut={row.cut}
            kept={{ kind: "row", n, part: "words" }}
            took={took}
          />
        );
      case "tool": {
        const receipt = givenOf(row.tool, row.outcome, row.output);
        if (receipt !== null) return <GivenFileCard receipt={receipt} />;
        const drew = drewOn(row.tool, row.input, row.outcome);
        if (drew !== null) return <Drew region={drew} />;
        const asked =
          row.outcome.kind === "done" ? askedOf(row.tool, row.input) : null;
        if (asked !== null) return <Asked question={asked} />;
        const ended: ToolState = { kind: "ended", outcome: row.outcome };
        return (
          <Mailed
            tool={row.tool}
            called={row.called}
            input={row.input}
            state={ended}
            took={took}
            nameOf={nameOf}
            trace={
              <ToolTrace
                tool={row.tool}
                called={row.called}
                input={row.input}
                output={row.output}
                state={ended}
                cut={row.cut}
                edits={row.edits}
                kept={{ kind: "row", n, part: "output" }}
                took={took}
              />
            }
          />
        );
      }
      case "mail":
        return row.from.kind === "person" ? (
          <PersonWords
            words={row.words}
            caption={NO_CAPTION}
            carried={NOTHING_CARRIED}
            pointed={[]}
            edit={null}
          />
        ) : (
          <Letter
            from={row.from}
            words={row.words}
            about={row.about}
            waits={HEARD}
            nameOf={nameOf}
          />
        );
      case "note":
        return (
          <p
            className="my-2 whitespace-pre-wrap text-meta text-muted [overflow-wrap:anywhere]"
            data-note="system"
          >
            {row.words}
          </p>
        );
      case "startedOver":
        return <Divider kind="startedOver">started over</Divider>;
      case "wentBack":
        return <Divider kind="wentBack">{WENT_BACK}</Divider>;
      case "switched":
        return <Moved row={row} programOf={programOf} />;
      case "compacted":
        return <Compaction n={n} summary={row.summary} />;
      case "screen":
        return <ScreenSeen seen={row} />;
    }
  },
  (prev, next) =>
    prev.n === next.n &&
    prev.row === next.row &&
    prev.above === next.above &&
    prev.nameOf === next.nameOf &&
    prev.programOf === next.programOf &&
    prev.took === next.took &&
    (prev.edit === null) === (next.edit === null),
);
