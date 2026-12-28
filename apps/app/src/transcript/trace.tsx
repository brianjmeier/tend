import { Fragment, type ReactNode, type SyntheticEvent } from "react";

import {
  isRecord,
  TEND_SERVER,
  type Called,
  type InnerCall,
  type ProgramKind,
  type ServedTool,
  type ToolInput,
  type Took,
} from "../../../../packages/protocol/src/index";
import { durationWords } from "../../../../packages/view/src/age";
import { cx, Icon, type IconName } from "../kit/icons";
import { FOCUS_RING } from "../kit/primitives";

export type WordTone = "faint" | "error" | "added" | "removed";

export type TraceWord = readonly {
  readonly words: string;
  readonly tone: WordTone;
}[];

const WORD_TONE: Readonly<Record<WordTone, string>> = {
  faint: "text-faint",
  error: "text-red",
  added: "text-green",
  removed: "text-red",
};

const LINE_HIGH = "flex h-[1lh] shrink-0 items-center";

export type Fold = {
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly body: ReactNode;
};

export function Trace({
  kind,
  heading,
  word,
  fold,
}: {
  readonly kind: "tool" | "message" | "thinking" | "work";
  readonly heading: ReactNode;
  readonly word: TraceWord | null;
  readonly fold: Fold | null;
}) {
  const toggle = fold?.onToggle;
  return (
    <div data-trace={kind}>
      <div
        role={fold === null ? undefined : "button"}
        aria-expanded={fold === null ? undefined : fold.open}
        tabIndex={fold === null ? undefined : 0}
        className={cx(
          "flex min-h-6 min-w-0 gap-x-2 rounded-chip text-meta text-muted",
          kind === "message"
            ? "flex-wrap items-start py-[3px]"
            : "items-center",
          fold !== null && "cursor-pointer touch:min-h-11",
          FOCUS_RING,
        )}
        onClick={toggle}
        onKeyDown={(event) => {
          if (
            toggle === undefined ||
            event.target !== event.currentTarget ||
            (event.key !== "Enter" && event.key !== " ")
          )
            return;
          event.preventDefault();
          toggle();
        }}
      >
        {fold === null ? null : (
          <span className={cx(LINE_HIGH, "text-faint")}>
            <Icon name={fold.open ? "chevron_d" : "chevron_r"} size={11} />
          </span>
        )}
        {heading}
        {word === null ? null : (
          <span className={cx(LINE_HIGH, "ml-auto")} data-trace-word="">
            {word.map((part, at) => (
              <Fragment key={at}>
                {at === 0 ? null : (
                  <span className="whitespace-pre font-mono text-fact"> </span>
                )}
                <span
                  className={cx("font-mono text-fact", WORD_TONE[part.tone])}
                >
                  {part.words}
                </span>
              </Fragment>
            ))}
          </span>
        )}
      </div>
      {fold !== null && fold.open ? (
        <div className="ml-[5px] border-l-2 border-line-strong pl-3">
          {fold.body}
        </div>
      ) : null}
    </div>
  );
}

export type Given = {
  readonly label: string;
  readonly text: string;
  readonly look: "line" | "content";
};

export type ToolBody =
  | {
      readonly kind: "own";
      readonly given: Given | null;
      readonly result: string;
    }
  | { readonly kind: "code"; readonly code: string }
  | { readonly kind: "raw" };

type Own = Extract<ToolBody, { kind: "own" }>;

type Verb =
  | { readonly kind: "said"; readonly words: string }
  | { readonly kind: "titled" };

type Heading = {
  readonly icon: IconName;
  readonly verb: Verb;
  readonly body: (gist: string, input: ToolInput) => Own | null;
};

const said = (words: string): Verb => ({ kind: "said", words });

const TITLED: Verb = { kind: "titled" };

const raw = (): null => null;

const contentIn = (input: ToolInput): string | null => {
  if (input.kind !== "said" || !isRecord(input.input)) return null;
  const text = input.input.content;
  return typeof text === "string" ? text : null;
};

const WEB_ADDRESS = /^https?:\/\//;

const HEADINGS: Readonly<Record<ProgramKind, Heading>> = {
  shell: {
    icon: "terminal",
    verb: said("Shell"),
    body: (gist) => ({
      kind: "own",
      given: { label: "Command", text: gist, look: "line" },
      result: "Output",
    }),
  },
  read: {
    icon: "file",
    verb: said("Read"),
    body: (gist) => ({ kind: "own", given: null, result: gist }),
  },
  write: {
    icon: "pencil",
    verb: said("Write"),
    body: (gist, input) => {
      const content = contentIn(input);
      return content === null
        ? null
        : {
            kind: "own",
            given: { label: gist, text: content, look: "content" },
            result: "Result",
          };
    },
  },
  edit: { icon: "pencil", verb: said("Edit"), body: raw },
  search: {
    icon: "search",
    verb: said("Search"),
    body: (gist) => ({
      kind: "own",
      given: { label: "Pattern", text: gist, look: "line" },
      result: "Matches",
    }),
  },
  web: {
    icon: "external",
    verb: said("Web"),
    body: (gist) => ({
      kind: "own",
      given: {
        label: WEB_ADDRESS.test(gist) ? "Address" : "Query",
        text: gist,
        look: "line",
      },
      result: "Result",
    }),
  },
  skill: { icon: "package", verb: said("Skill"), body: raw },
  mcp: { icon: "wrench", verb: TITLED, body: raw },
  other: { icon: "wrench", verb: TITLED, body: raw },
};

const RAW: ToolBody = { kind: "raw" };

export const toolBody = (called: Called, input: ToolInput): ToolBody => {
  if (called.kind === "code")
    return called.code === "" ? RAW : { kind: "code", code: called.code };
  if (called.kind !== "program" || called.gist === "") return RAW;
  return HEADINGS[called.does].body(called.gist, input) ?? RAW;
};

type ToolHead = {
  readonly icon: IconName;
  readonly verb: string;
  readonly gist: string;
};

const callWords = (call: InnerCall): string =>
  call.times === 1 ? call.tool : `${call.tool} ×${call.times}`;

const LISTED = 2;

const innerWords = (calls: readonly InnerCall[]): string => {
  const listed = calls.slice(0, LISTED).map(callWords).join(", ");
  return calls.length > LISTED ? `${listed} +${calls.length - LISTED}` : listed;
};

export const tookWords = (took: Took): string | null =>
  took.kind === "running" ? null : durationWords(took.ms);

const CODEMODE = "Codemode";

const servedHead = (served: ServedTool, given: string): ToolHead => ({
  icon: "wrench",
  verb: served.server,
  gist: [served.tool, given].filter((part) => part !== "").join(" "),
});

export const toolHead = (tool: string, called: Called): ToolHead => {
  if (called.kind === "code")
    return called.calls.length === 0
      ? { icon: "program", verb: CODEMODE, gist: "" }
      : { icon: "program", verb: "", gist: innerWords(called.calls) };
  if (called.kind === "tend")
    return { icon: "wrench", verb: TEND_SERVER, gist: tool };
  if (called.kind !== "program")
    return { icon: "wrench", verb: tool, gist: "" };
  if (called.does === "mcp")
    return called.served === null
      ? { icon: "wrench", verb: called.title, gist: called.gist }
      : servedHead(called.served, called.gist);
  const heading = HEADINGS[called.does];
  return {
    icon: heading.icon,
    verb: heading.verb.kind === "said" ? heading.verb.words : called.title,
    gist: called.gist,
  };
};

export function ToolHeading({
  tool,
  called,
}: {
  readonly tool: string;
  readonly called: Called;
}) {
  const head = toolHead(tool, called);
  return (
    <>
      <span className="shrink-0">
        <Icon name={head.icon} size={12} />
      </span>
      {head.verb === "" ? null : (
        <span className="min-w-0 truncate font-medium" title={head.verb}>
          {head.verb}
        </span>
      )}
      {head.gist === "" ? null : (
        <span
          className={cx(
            "min-w-0 flex-1 basis-0 truncate font-mono text-fact",
            head.verb === "" ? "text-muted" : "text-faint",
          )}
          title={head.gist}
          data-tool-gist=""
        >
          {head.gist}
        </span>
      )}
    </>
  );
}

const keepToParty = (event: SyntheticEvent): void => {
  if (
    event.target instanceof Element &&
    event.target.closest("a, button") !== null
  )
    event.stopPropagation();
};

export function FoldedHeading({
  icon,
  verb,
  party,
  gist,
  open,
}: {
  readonly icon: IconName;
  readonly verb: string;
  readonly party: ReactNode;
  readonly gist: string;
  readonly open: boolean;
}) {
  return (
    <>
      <span className={LINE_HIGH}>
        <Icon name={icon} size={12} />
      </span>
      <span
        className="min-w-0 flex-1 basis-0 [overflow-wrap:anywhere]"
        data-folded-line=""
      >
        <span className="mr-1 font-medium">{verb}</span>
        <wbr />
        <span
          className="mr-1 [&>*]:max-w-full"
          onClick={keepToParty}
          onKeyDown={keepToParty}
        >
          {party}
        </span>
        <wbr />
        {open ? null : (
          <span className="text-faint phone:hidden" data-folded-gist="">
            {gist}
          </span>
        )}
      </span>
    </>
  );
}

export function FoldedTurn({
  icon,
  verb,
  party,
  gist,
  word,
  action,
  open,
  onToggle,
  children,
}: {
  readonly icon: IconName;
  readonly verb: string;
  readonly party: ReactNode;
  readonly gist: string;
  readonly word: TraceWord | null;
  readonly action: ReactNode;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  const body = (
    <div
      className="min-w-0 py-1 text-prose leading-[1.5] text-ink [overflow-wrap:anywhere] phone:text-touch"
      data-folded-body=""
    >
      {children}
    </div>
  );
  return (
    <div className="my-1 flex min-w-0 items-start gap-1" data-turn="said">
      <div className="min-w-0 flex-1">
        <Trace
          kind="message"
          heading={
            <FoldedHeading
              icon={icon}
              verb={verb}
              party={party}
              gist={gist}
              open={open}
            />
          }
          word={word}
          fold={{ open, onToggle, body }}
        />
        {action === null ? null : (
          <div
            className="flex items-center pl-[22px] text-meta"
            data-folded-action=""
          >
            {action}
          </div>
        )}
      </div>
    </div>
  );
}
