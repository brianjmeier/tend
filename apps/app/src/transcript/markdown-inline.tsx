import { Fragment, type ReactNode } from "react";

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

export const INLINE_CODE =
  "rounded-chip bg-hover px-1 py-px font-mono text-[0.9em]";

const INSIDE = "(?:[^()\\s]|\\([^()\\s]*\\)|\\()+";

const MARKS = [
  "(`[^`\\n]*`)",
  "(\\*\\*[^*\\n]+\\*\\*)",
  "(\\*[^*\\n]+\\*)",
  `(\\[[^\\]\\n]+\\]\\((?:<[^>\\n]+>|${INSIDE})\\))`,
  `(${AUTOLINK_PATTERN})`,
].join("|");

const PLAIN_LINKS = [
  `(\\[[^\\]\\n]+\\]\\([Hh][Tt][Tt][Pp][Ss]?://${INSIDE}\\))`,
  `(${AUTOLINK_PATTERN})`,
].join("|");

const WEB = /^https?:/i;

export const OUTSIDE = /^(?:https?|mailto):/i;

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
        if (!OUTSIDE.test(href)) return;
        event.preventDefault();
        if (event.detail <= 1) open(event.currentTarget.href);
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

const tokensIn = (
  source: string,
  text: string,
  files: boolean,
): readonly InlineToken[] => {
  const tokens: InlineToken[] = [];
  const pattern = new RegExp(source, "g");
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

export const inlineTokens = (
  text: string,
  files: boolean,
): readonly InlineToken[] => tokensIn(MARKS, text, files);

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
      <code key={key} className={INLINE_CODE} data-inline-code="">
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
          key={`${key}-g`}
          text={text.slice(from, to)}
          keyPrefix={`${key}-g`}
          tendies={links.tendies}
        />,
      ]
    : [];

// The site a named link opens, unless its own words are that site already.
const siteBeside = (token: string): string | null => {
  const split = token.indexOf("](");
  const destination = hrefOf(token.slice(split + 2, -1));
  if (!token.startsWith("[") || !URL.canParse(destination)) return null;
  const { host } = new URL(destination);
  const words = token.slice(1, split).toLowerCase();
  const alone = words.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return alone === host ? null : host;
};

const withSite = (key: string, link: ReactNode, site: string | null) =>
  site === null ? (
    link
  ) : (
    <Fragment key={key}>
      <bdi>{link}</bdi> <span className="text-faint">({site})</span>
    </Fragment>
  );

const renderTokens = (
  source: string,
  text: string,
  keyPrefix: string,
  links: Links,
): ReactNode[] => {
  const nodes: ReactNode[] = [];
  let last = 0;
  tokensIn(source, text, links.file !== null).forEach((token, at) => {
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
        : withSite(
            key,
            markOf(text.slice(token.from, token.to), key, links),
            source === PLAIN_LINKS
              ? siteBeside(text.slice(token.from, token.to))
              : null,
          ),
    );
    last = token.to;
  });
  nodes.push(...gap(text, last, text.length, `${keyPrefix}-end`, links));
  return nodes;
};

export const renderMarkdownInline = (
  text: string,
  keyPrefix: string,
  links: Links,
): ReactNode[] => renderTokens(MARKS, text, keyPrefix, links);

export const renderPlainLinks = (
  text: string,
  keyPrefix: string,
  links: Links,
): ReactNode[] => renderTokens(PLAIN_LINKS, text, keyPrefix, links);
