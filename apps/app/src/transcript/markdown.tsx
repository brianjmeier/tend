import { memo, useMemo, type ReactNode } from "react";

import { cx, Icon } from "../kit/icons";
import { useOnPhone } from "../screen/on-screen";
import { pressClass } from "../kit/primitives";
import { useBoardScrollX } from "../kit/shows-more";
import { Fold } from "../kit/fold";
import type { Notice } from "../kit/refusal";
import {
  parseMarkdownBlocks,
  type CodeBlock as CodeBlockShape,
  type ItemPart,
  type ListItem,
  type MarkdownBlock,
  type TableAlignment,
} from "../../../../packages/protocol/src/markdown-blocks";
import {
  linksByName,
  type MachineLink,
} from "../../../../packages/protocol/src/index";
import type { WordsDrawn } from "../../../../packages/view/src/index";
import {
  renderMarkdownInline,
  renderPlainLinks,
  type Links,
} from "./markdown-inline";
import { NoLiveWords } from "./live-words";
import type { FileLink } from "./markdown-links";
import { NO_TENDY_REFS } from "./tendy-refs";
import {
  useWords,
  type Words,
  type FileMachine,
  type FileOpened,
} from "./words-context";

export {
  useWords,
  WordsContext,
  type Words,
  type Outside,
  type FileMachine,
  type FileOpened,
  type FileHost,
  type MachineFile,
} from "./words-context";

export const fileMachineOf = (
  machine: string,
  here: boolean,
  links: () => Promise<readonly MachineLink[]>,
): FileMachine => ({
  name: machine,
  host: async () => {
    if (here) return { kind: "here" };
    const linked = (await links()).find((one) => one.machine === machine);
    return linked === undefined ? null : { kind: "ssh", name: linked.host };
  },
});

export const opensFromTheDesktop = (machine: string): string =>
  `Opens on ${machine} from the desktop`;

export const noHostFor = (machine: string, path: string): string =>
  `${path} is on ${machine}, and Tend knows no ssh host that reaches ${machine} from here`;

export const couldNotOpen = (path: string): string =>
  `Tend could not open ${path}`;

const openedNotice = (
  machine: string,
  path: string,
  opened: FileOpened,
): Notice | null => {
  if (opened.kind === "desktop")
    return { words: opensFromTheDesktop(machine), tone: "info" };
  if (opened.kind === "refused")
    return {
      words: opened.why === "" ? couldNotOpen(path) : opened.why,
      tone: "error",
    };
  return null;
};

const openOn = async (
  machine: FileMachine,
  file: FileLink,
  words: Words,
): Promise<Notice | null> => {
  const host = await machine.host();
  if (host === null)
    return { words: noHostFor(machine.name, file.path), tone: "error" };
  return openedNotice(
    machine.name,
    file.path,
    await words.file({
      machine: machine.name,
      host,
      path: file.path,
      position: file.position,
    }),
  );
};

const opening = (machine: FileMachine, words: Words) => (file: FileLink) =>
  void openOn(machine, file, words).then(
    (notice) => (notice === null ? undefined : words.notice(notice)),
    () => words.notice({ words: couldNotOpen(file.path), tone: "error" }),
  );

const useLinks = (): Links => {
  const words = useWords();
  return useMemo(
    () => ({
      web: words.open,
      file: words.machine === null ? null : opening(words.machine, words),
      tendies: words.tendies,
    }),
    [words],
  );
};

function CodeBlock({ block }: { readonly block: CodeBlockShape }) {
  const scroll = useBoardScrollX<HTMLPreElement>();
  const { copy, notice } = useWords();
  const text = block.lines.join("\n");
  const copied = () => {
    void copy(text).then(
      () =>
        notice({
          words: block.language === "" ? "Copied" : `Copied ${block.language}`,
          tone: "info",
        }),
      () => notice({ words: "The clipboard refused", tone: "error" }),
    );
  };
  return (
    <div className="my-2 overflow-hidden rounded-card border border-line bg-paper-deep [contain:inline-size]">
      <div className="flex items-center justify-end gap-2 border-b border-line px-2 py-1">
        <button
          type="button"
          className={cx(pressClass("ghost"), "text-muted hover:text-ink")}
          onClick={copied}
        >
          <Icon name="copy" size={14} />
          Copy
        </button>
        {block.language !== "" ? (
          <span className="px-1.5 font-mono text-fact text-muted">
            {block.language}
          </span>
        ) : null}
      </div>
      <pre
        {...scroll}
        className="m-0 overflow-x-auto px-3 py-[10px] font-mono text-meta leading-[1.5] text-ink"
      >
        <code className="whitespace-pre">{text}</code>
        {block.open ? <span className="text-accent">▌</span> : null}
      </pre>
    </div>
  );
}

export function ProseLinks({ text }: { readonly text: string }) {
  return <>{renderPlainLinks(text, "prose", useLinks())}</>;
}

export function LinkedLive({ text }: { readonly text: string }) {
  const links = { ...useLinks(), file: null, tendies: NO_TENDY_REFS };
  return <>{renderPlainLinks(text, "linked", links)}</>;
}

export function Linked({ text }: { readonly text: string }) {
  return (
    <NoLiveWords>
      <LinkedLive text={text} />
    </NoLiveWords>
  );
}

export function DrawnLive({
  text,
  drawn,
}: {
  readonly text: string;
  readonly drawn: WordsDrawn;
}) {
  return drawn === "linked" ? (
    <LinkedLive text={text} />
  ) : (
    <Plain text={text} />
  );
}

const QUOTE = "my-2 border-l-2 border-line pl-[10px] text-muted";

const QUOTED = "> ";

/** Words with no live link and no markup, where the lines somebody else wrote stand apart as a quote. */
function Plain({ text }: { readonly text: string }) {
  const lines = text.split("\n");
  const from = lines.findIndex((line) => line.startsWith(QUOTED));
  if (from === -1) return <>{text}</>;
  return (
    <>
      {lines.slice(0, from).join("\n")}
      <span
        role="blockquote"
        className={cx(QUOTE, "block whitespace-pre-wrap")}
      >
        {lines
          .slice(from)
          .map((line) =>
            line.startsWith(QUOTED) ? line.slice(QUOTED.length) : line,
          )
          .join("\n")}
      </span>
    </>
  );
}

export const namedAs = (text: string, drawn: WordsDrawn): string =>
  drawn === "linked" ? linksByName(text) : text;

export function Drawn({
  text,
  drawn,
}: {
  readonly text: string;
  readonly drawn: WordsDrawn;
}) {
  return (
    <NoLiveWords>
      <DrawnLive text={text} drawn={drawn} />
    </NoLiveWords>
  );
}

const tableCellClass = (alignment: TableAlignment): string | null => {
  if (alignment === "center") return "text-center";
  if (alignment === "right") return "text-right";
  return null;
};

const CELL =
  "min-w-[8rem] max-w-[40rem] border-b border-r border-line px-[10px] py-[7px] text-left align-top last:border-r-0";

export type TableCell = {
  readonly shown: ReactNode;
  readonly blank: boolean;
  readonly look: string | null;
};

const TABLE_ROOM: Readonly<Record<DrawnIn, string>> = {
  row: "[contain:inline-size]",
  said: "",
  page: "",
  card: "[contain:inline-size]",
};

/** A table on a phone's board: each row its first words, and the rest under them with the headings they had. */
function TableRows({
  head,
  rows,
}: {
  readonly head: readonly TableCell[];
  readonly rows: readonly (readonly TableCell[])[];
}) {
  return (
    <ul
      data-table-rows=""
      className="m-0 my-2 flex w-full min-w-0 list-none flex-col divide-y divide-line rounded-card border border-line p-0"
    >
      {rows.map(([first, ...rest], rowAt) => (
        <li
          key={rowAt}
          className="flex min-w-0 flex-col gap-0.5 px-3 py-2 text-ui wrap-anywhere"
        >
          {first === undefined ? null : (
            <span data-cell="" className="font-semibold">
              {first.shown}
            </span>
          )}
          {rest.map((cell, at) =>
            cell.blank ? null : (
              <span key={at} data-cell="">
                <span className="text-meta text-muted">
                  {head[at + 1]?.shown}
                </span>{" "}
                {cell.shown}
              </span>
            ),
          )}
        </li>
      ))}
    </ul>
  );
}

const ON_A_BOARD: ReadonlySet<DrawnIn> = new Set(["page", "card"]);

export function TableFace({
  head,
  rows,
  drawnIn,
}: {
  readonly head: readonly TableCell[];
  readonly rows: readonly (readonly TableCell[])[];
  readonly drawnIn: DrawnIn;
}) {
  const scroll = useBoardScrollX<HTMLDivElement>();
  if (useOnPhone() && ON_A_BOARD.has(drawnIn))
    return <TableRows head={head} rows={rows} />;
  return (
    <div
      {...scroll}
      className={cx(
        "my-2 w-full min-w-0 max-w-full overflow-x-auto rounded-card border border-line",
        TABLE_ROOM[drawnIn],
      )}
    >
      <table className="w-full border-collapse text-meta leading-[1.45]">
        <thead>
          <tr>
            {head.map((cell, at) => (
              <th
                className={cx(CELL, "bg-paper-deep font-semibold", cell.look)}
                key={at}
                scope="col"
              >
                {cell.shown}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>td]:border-b-0">
          {rows.map((row, rowAt) => (
            <tr key={rowAt}>
              {row.map((cell, at) => (
                <td className={cx(CELL, cell.look)} key={at}>
                  {cell.shown}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type DrawnIn = "row" | "said" | "page" | "card";

const PAGE_HEADING: readonly string[] = [
  "mb-2 mt-5 text-wordmark leading-[1.25]",
  "mb-1.5 mt-5 text-page-heading leading-[1.3]",
  "mb-1 mt-4 text-touch leading-[1.4]",
];

const headingLook = (level: number, drawnIn: DrawnIn): string => {
  if (drawnIn === "page")
    return PAGE_HEADING[Math.min(level, PAGE_HEADING.length) - 1]!;
  return "mb-1 mt-3 text-row-title leading-[1.4]";
};

const LINE_JOIN: Readonly<Record<DrawnIn, string>> = {
  row: " ",
  said: "\n",
  page: " ",
  card: " ",
};

// Parsing a growing reply creates fresh blocks, even for the finished lines.
// Compare their contents so only changed blocks and list items need fresh links.
const sameParts = <T,>(
  one: readonly T[],
  other: readonly T[],
  same: (a: T, b: T) => boolean = Object.is,
): boolean =>
  one.length === other.length && one.every((part, i) => same(part, other[i]!));

const sameItem = (one: ListItem, other: ListItem): boolean =>
  sameParts(one, other, sameBlock);

function sameBlock(
  one: MarkdownBlock | ItemPart,
  other: MarkdownBlock | ItemPart,
): boolean {
  switch (one.kind) {
    case "text":
      return other.kind === "text" && one.text === other.text;
    case "code":
      return (
        other.kind === "code" &&
        one.open === other.open &&
        one.language === other.language &&
        sameParts(one.lines, other.lines)
      );
    case "heading":
      return (
        other.kind === "heading" &&
        one.level === other.level &&
        one.text === other.text
      );
    case "quote":
    case "paragraph":
      return other.kind === one.kind && sameParts(one.lines, other.lines);
    case "list":
      return (
        other.kind === "list" &&
        one.ordered === other.ordered &&
        sameParts(one.items, other.items, sameItem)
      );
    case "table":
      return (
        other.kind === "table" &&
        sameParts(one.alignments, other.alignments) &&
        sameParts(one.rows, other.rows, sameParts)
      );
    case "fold":
      return (
        other.kind === "fold" &&
        one.summary === other.summary &&
        sameParts(one.blocks, other.blocks, sameBlock)
      );
  }
}

const MarkdownItem = memo(
  function MarkdownItem({
    item,
    prefix,
    links,
  }: {
    readonly item: ListItem;
    readonly prefix: string;
    readonly links: Links;
  }) {
    return (
      <li className="mt-[3px] first:mt-0">
        {item.map((part, at) =>
          part.kind === "text" ? (
            <span key={`${prefix}-${at}`}>
              {renderMarkdownInline(part.text, `${prefix}-${at}`, links)}
            </span>
          ) : (
            <CodeBlock key={`${prefix}-${at}`} block={part} />
          ),
        )}
      </li>
    );
  },
  (one, other) =>
    one.prefix === other.prefix &&
    one.links === other.links &&
    sameItem(one.item, other.item),
);

const blockOf = (
  block: MarkdownBlock,
  key: string,
  links: Links,
  drawnIn: DrawnIn,
): ReactNode => {
  switch (block.kind) {
    case "code":
      return <CodeBlock key={key} block={block} />;
    case "heading":
      return (
        <h4
          key={key}
          className={cx(
            headingLook(block.level, drawnIn),
            "font-semibold text-ink",
          )}
        >
          {renderMarkdownInline(block.text, key, links)}
        </h4>
      );
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          key={key}
          className={cx(
            "my-2 pl-[22px]",
            block.ordered ? "list-decimal" : "list-disc",
          )}
        >
          {block.items.map((item, index) => (
            <MarkdownItem
              key={index}
              item={item}
              prefix={`${key}-${index}`}
              links={links}
            />
          ))}
        </Tag>
      );
    }
    case "quote":
      return (
        <blockquote key={key} className={QUOTE}>
          {renderMarkdownInline(block.lines.join(" "), key, links)}
        </blockquote>
      );
    case "table":
      return (
        <TableFace
          key={key}
          drawnIn={drawnIn}
          head={(block.rows[0] ?? []).map((cell, cellIndex) => ({
            shown: renderMarkdownInline(
              cell,
              `${key}-head-${cellIndex}`,
              links,
            ),
            blank: cell.trim() === "",
            look: tableCellClass(block.alignments[cellIndex] ?? null),
          }))}
          rows={block.rows.slice(1).map((row, rowIndex) =>
            row.map((cell, cellIndex) => ({
              shown: renderMarkdownInline(
                cell,
                `${key}-row-${rowIndex}-${cellIndex}`,
                links,
              ),
              blank: cell.trim() === "",
              look: tableCellClass(block.alignments[cellIndex] ?? null),
            })),
          )}
        />
      );
    case "paragraph":
      return (
        <p key={key} className="my-2">
          {renderMarkdownInline(
            block.lines.join(LINE_JOIN[drawnIn]),
            key,
            links,
          )}
        </p>
      );
    case "fold":
      return (
        <Fold
          key={key}
          summary={renderMarkdownInline(block.summary, `${key}-summary`, links)}
          voice="heading"
          className="my-2"
          marks={{}}
          opens={false}
        >
          {block.blocks.map((inner, index) =>
            blockOf(inner, `${key}-${index}`, links, drawnIn),
          )}
        </Fold>
      );
  }
};

export const MARKDOWN_LOOK =
  "min-w-0 max-w-full text-prose leading-[1.55] text-ink [overflow-wrap:anywhere]";

const TRIMMED = "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0";

const LOOK: Readonly<Record<DrawnIn, string>> = {
  row: MARKDOWN_LOOK,
  said: cx(
    "min-w-0 max-w-full [overflow-wrap:anywhere] [&_p]:whitespace-pre-wrap [&_[data-inline-code]]:bg-paper-deep",
    TRIMMED,
  ),
  page: cx(MARKDOWN_LOOK, "self-stretch", TRIMMED),
  card: cx(
    "min-w-0 self-stretch max-w-full text-ui leading-[1.5] text-muted [overflow-wrap:anywhere] [&_a]:font-normal",
    TRIMMED,
  ),
};

type BlockProps = {
  readonly block: MarkdownBlock;
  readonly index: number;
  readonly drawnIn: DrawnIn;
};

const ShownBlock = memo(
  function ShownBlock({ block, index, drawnIn }: BlockProps) {
    return blockOf(block, `b${index}`, useLinks(), drawnIn);
  },
  (one, other) =>
    one.index === other.index &&
    one.drawnIn === other.drawnIn &&
    sameBlock(one.block, other.block),
);

// A parsed line can be a slice of the entire reply. Detach the parsed data
// before memoizing so finished blocks don't each keep a different draft alive.
const detached = <T extends MarkdownBlock | readonly MarkdownBlock[]>(
  blocks: T,
): T => structuredClone(blocks);

export function MarkdownBlockShown(props: BlockProps) {
  return <ShownBlock {...props} block={detached(props.block)} />;
}

export const Markdown = memo(function Markdown({
  text,
  drawnIn,
}: {
  readonly text: string;
  readonly drawnIn: DrawnIn;
}) {
  const blocks = useMemo(() => detached(parseMarkdownBlocks(text)), [text]);
  return (
    <div className={LOOK[drawnIn]}>
      {blocks.map((block, index) => (
        <ShownBlock key={index} block={block} index={index} drawnIn={drawnIn} />
      ))}
    </div>
  );
});
