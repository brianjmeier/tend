import type { ReactNode } from "react";

import { Icon } from "../kit/icons";
import {
  AUTOLINK_PATTERN,
  fileOf,
  hrefOf,
  opensAt,
  resolveAutolink,
  startsAutolink,
  type Autolink,
  type FileLink,
} from "./markdown-links";
import { LiveLink, LiveText } from "./live-words";
import { TendyChip, type TendyRefs } from "./tendy-refs";

export type OpenLink = (href: string) => void;

export type OpenFile = (file: FileLink) => void;

export type Links = {
  readonly web: OpenLink;
  readonly file: OpenFile | null;
  readonly tendies: TendyRefs;
};

const INLINE_PATTERN = new RegExp(
  [
    "(`[^`\\n]*`)",
    "(\\*\\*[^*\\n]+\\*\\*)",
    "(\\*[^*\\n]+\\*)",
    "(\\[[^\\]\\n]+\\]\\((?:<[^>\\n]+>|[^)\\s]+)\\))",
    `(${AUTOLINK_PATTERN})`,
  ].join("|"),
);

export const WEB = /^https?:/i;

function WebLink({
  href,
  words,
  open,
}: {
  readonly href: string;
  readonly words: string;
  readonly open: OpenLink;
}) {
  const anchor = (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-accent-text"
      onAuxClick={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        if (!WEB.test(href)) return;
        event.preventDefault();
        open(event.currentTarget.href);
      }}
    >
      {words}
    </a>
  );
  return WEB.test(href) ? <LiveLink href={href}>{anchor}</LiveLink> : anchor;
}

function FileAnchor({
  href,
  words,
  file,
  open,
}: {
  readonly href: string;
  readonly words: string;
  readonly file: FileLink;
  readonly open: OpenFile;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      data-file-link=""
      className="font-mono text-fact text-accent-text"
      onAuxClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
      }}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        open(file);
      }}
    >
      <span
        aria-hidden="true"
        className="mr-[3px] inline-block translate-y-[1px] align-baseline"
      >
        <Icon name="file" size={11} />
      </span>
      {words}
    </a>
  );
}

const anchorOf = (
  key: string,
  href: string,
  words: string,
  file: FileLink | null,
  links: Links,
): ReactNode => {
  if (file === null || links.file === null)
    return <WebLink key={key} href={href} words={words} open={links.web} />;
  return (
    <FileAnchor
      key={key}
      href={href}
      words={words}
      file={file}
      open={links.file}
    />
  );
};

const autolinkOf = (
  text: string,
  index: number,
  token: string,
  files: boolean,
): Autolink | null => {
  const auto = startsAutolink(text, index, token)
    ? resolveAutolink(token)
    : null;
  if (auto === null || (auto.file !== null && !files)) return null;
  return auto;
};

export type InlineToken =
  | {
      readonly kind: "code" | "bold" | "italic" | "link";
      readonly from: number;
      readonly to: number;
    }
  | {
      readonly kind: "autolink";
      readonly from: number;
      readonly to: number;
      readonly link: Autolink;
    };

const markKindOf = (
  token: string,
): "code" | "bold" | "italic" | "link" | null => {
  if (token.startsWith("`")) return "code";
  if (token.startsWith("**")) return "bold";
  if (token.startsWith("*")) return "italic";
  return token.startsWith("[") ? "link" : null;
};

const tokenAt = (
  text: string,
  from: number,
  found: string,
  files: boolean,
): InlineToken | null => {
  const kind = markKindOf(found);
  if (kind !== null) return { kind, from, to: from + found.length };
  const auto = autolinkOf(text, from, found, files);
  return auto === null
    ? null
    : { kind: "autolink", from, to: from + auto.consumed.length, link: auto };
};

export const inlineTokens = (
  text: string,
  files: boolean,
): readonly InlineToken[] => {
  const tokens: InlineToken[] = [];
  const pattern = new RegExp(INLINE_PATTERN.source, "g");
  let match = pattern.exec(text);
  while (match !== null) {
    const from = match.index;
    const token = tokenAt(text, from, match[0], files);
    if (token !== null) tokens.push(token);
    pattern.lastIndex = token === null ? from + 1 : token.to;
    match = pattern.exec(text);
  }
  return tokens;
};

const markOf = (token: string, key: string, links: Links): ReactNode => {
  const named = token.startsWith("`")
    ? links.tendies.find(token.slice(1, -1))
    : null;
  if (named !== null)
    return (
      <TendyChip
        key={key}
        tendy={named}
        open={links.tendies.open}
        stands="in words"
      />
    );
  if (token.startsWith("`"))
    return (
      <code
        key={key}
        className="rounded-chip bg-hover px-1 py-px font-mono text-[0.9em]"
        data-inline-code=""
      >
        {token.slice(1, -1)}
      </code>
    );
  if (token.startsWith("**"))
    return (
      <strong key={key}>
        {renderMarkdownInline(token.slice(2, -2), key, links)}
      </strong>
    );
  if (token.startsWith("*"))
    return (
      <em key={key}>{renderMarkdownInline(token.slice(1, -1), key, links)}</em>
    );
  const split = token.indexOf("](");
  const destination = token.slice(split + 2, -1);
  const words = token.slice(1, split);
  const file = fileOf(destination);
  if (!opensAt(destination) && (file === null || links.file === null))
    return words;
  return anchorOf(key, hrefOf(destination), words, file, links);
};

const gap = (
  text: string,
  from: number,
  to: number,
  key: string,
  links: Links,
): readonly ReactNode[] =>
  to > from
    ? [
        <LiveText
          garden={null}
          key={`${key}-g`}
          text={text.slice(from, to)}
          keyPrefix={`${key}-g`}
          tendies={links.tendies}
        />,
      ]
    : [];

export const renderMarkdownInline = (
  text: string,
  keyPrefix: string,
  links: Links,
): ReactNode[] => {
  const nodes: ReactNode[] = [];
  let last = 0;
  inlineTokens(text, links.file !== null).forEach((token, at) => {
    const key = `${keyPrefix}-i${at + 1}`;
    nodes.push(...gap(text, last, token.from, key, links));
    nodes.push(
      token.kind === "autolink"
        ? anchorOf(
            key,
            token.link.href,
            token.link.text,
            token.link.file,
            links,
          )
        : markOf(text.slice(token.from, token.to), key, links),
    );
    last = token.to;
  });
  nodes.push(...gap(text, last, text.length, `${keyPrefix}-end`, links));
  return nodes;
};

export const renderProseAutolinks = (
  text: string,
  keyPrefix: string,
  links: Links,
): ReactNode[] => {
  const nodes: ReactNode[] = [];
  const pattern = new RegExp(AUTOLINK_PATTERN, "g");
  let last = 0;
  let count = 0;
  let match = pattern.exec(text);
  while (match !== null) {
    count += 1;
    const auto = autolinkOf(text, match.index, match[0], links.file !== null);
    if (auto === null) pattern.lastIndex = match.index + 1;
    else {
      nodes.push(
        ...gap(text, last, match.index, `${keyPrefix}-a${count}`, links),
      );
      nodes.push(
        anchorOf(
          `${keyPrefix}-a${count}`,
          auto.href,
          auto.text,
          auto.file,
          links,
        ),
      );
      last = match.index + auto.consumed.length;
      pattern.lastIndex = last;
    }
    match = pattern.exec(text);
  }
  nodes.push(...gap(text, last, text.length, `${keyPrefix}-end`, links));
  return nodes;
};
