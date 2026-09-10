/** React rendering for inline marks and already-classified chat links. */

import type { ReactNode } from "react"

import { Icon } from "../../../kit/src/icons"
import { openExternalHref } from "../platform/external-links"
import {
  openMachineFileLink,
  type MachineFileLinkNotice,
} from "../platform/machine-file-links"
import { shortMachine } from "../sessions/names"
import {
  AUTOLINK_PATTERN,
  resolveAutolink,
  resolveChatLink,
  startsAutolink,
  type ChatLinkMachine,
  type ResolvedChatLink,
} from "./chat-markdown-links"

/* Code, then marks, then an authored destination, then an address the prose
   merely happens to contain. Order is the precedence: a match that starts
   earlier wins, and at the same place the earlier alternative wins — so a
   URL inside a code span or inside `[label](…)` is never a second anchor. */
const INLINE_PATTERN = new RegExp(
  [
    "(`[^`\\n]*`)",
    "(\\*\\*[^*\\n]+\\*\\*)",
    "(\\*[^*\\n]+\\*)",
    "(\\[[^\\]\\n]+\\]\\((?:<[^>\\n]+>|[^)\\s]+)\\))",
    `(${AUTOLINK_PATTERN})`,
  ].join("|"),
)

/* Ledger 297: a file link is not a web link. It keeps the accent and its
   underline on hover — the same anchor the drawings know — and wears the
   mono fact voice behind a file glyph, so the path reads as a path and the
   press reads as "this opens an editor", without a new drawing. */
const FILE_LINK_VOICE = "font-mono text-fact"

/** The one anchor: an authored `[label](…)` and an address found in prose
 *  reach exactly the same doors, so neither can open what the other cannot. */
const ChatAnchor = ({
  link,
  words,
  notice,
}: {
  readonly link: ResolvedChatLink
  readonly words: string
  readonly notice?: MachineFileLinkNotice
}): ReactNode => {
  const file = link.file
  return (
    <a
      href={link.href}
      target="_blank"
      rel="noreferrer noopener"
      {...(file === null ? {} : { "data-file-link": "" })}
      className={
        file === null
          ? "text-accent-text hover:underline"
          : `text-accent-text hover:underline ${FILE_LINK_VOICE}`
      }
      onClick={(event) => {
        if (file !== null) {
          /* A file link is the shell's to open, never the browser's: a
             renderer without a native port (the phone, the harness)
             leaves the click inert instead of navigating to the path —
             and says where the file does open (ledger 299). */
          event.preventDefault()
          if (!openMachineFileLink(file, notice)) {
            notice?.(
              `Opens on ${shortMachine(file.sshHost ?? file.machine)} from the desktop`,
            )
          }
          return
        }
        /* The anchor's resolved href, not the authored text: the shell
           takes lowercase schemes only, and the DOM normalises them. */
        if (/^https?:/i.test(link.href) && openExternalHref(event.currentTarget.href)) {
          event.preventDefault()
        }
      }}
    >
      {file === null ? null : (
        <span
          aria-hidden="true"
          className="mr-[3px] inline-block translate-y-[1px] align-baseline"
        >
          <Icon name="file" size={11} />
        </span>
      )}
      {words}
    </a>
  )
}

export const renderMarkdownInline = (
  text: string,
  keyPrefix: string,
  machine?: ChatLinkMachine,
  notice?: MachineFileLinkNotice,
): ReactNode[] => {
  const nodes: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  let count = 0
  /* A local instance: inline rendering recurses for bold/italic, and a
     shared global regex's lastIndex would be clobbered mid-loop. */
  const pattern = new RegExp(INLINE_PATTERN.source, "g")
  while ((match = pattern.exec(text)) !== null) {
    const token = match[0]
    /* One number per match found, whether or not it becomes a node: the
       same text always numbers the same way, which is all a key owes. */
    const key = `${keyPrefix}-i${(count += 1)}`
    if (token.startsWith("`")) {
      if (match.index > last) nodes.push(text.slice(last, match.index))
      nodes.push(
        <code key={key} className="rounded-chip bg-hover px-1 py-px font-mono text-[0.9em]">
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith("**")) {
      if (match.index > last) nodes.push(text.slice(last, match.index))
      nodes.push(
        <strong key={key}>
          {renderMarkdownInline(token.slice(2, -2), key, machine, notice)}
        </strong>,
      )
    } else if (token.startsWith("*")) {
      if (match.index > last) nodes.push(text.slice(last, match.index))
      nodes.push(
        <em key={key}>
          {renderMarkdownInline(token.slice(1, -1), key, machine, notice)}
        </em>,
      )
    } else if (token.startsWith("[")) {
      if (match.index > last) nodes.push(text.slice(last, match.index))
      const split = token.indexOf("](")
      const label = token.slice(1, split)
      const authoredHref = token.slice(split + 2, -1)
      nodes.push(
        <ChatAnchor
          key={key}
          link={resolveChatLink(authoredHref, machine)}
          words={label}
          {...(notice === undefined ? {} : { notice })}
        />,
      )
    } else {
      /* An address the prose merely contains. What the policy refuses stays
         prose: the scan steps one character on rather than swallowing it, so
         a good address behind a bad one is still found. */
      const auto = startsAutolink(text, match.index, token)
        ? resolveAutolink(token, machine)
        : null
      if (auto === null) {
        pattern.lastIndex = match.index + 1
        continue
      }
      if (match.index > last) nodes.push(text.slice(last, match.index))
      nodes.push(
        <ChatAnchor
          key={key}
          link={auto.link}
          words={auto.text}
          {...(notice === undefined ? {} : { notice })}
        />,
      )
      last = match.index + auto.consumed.length
      pattern.lastIndex = last
      continue
    }
    last = match.index + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

/** Prose that is not Markdown at all — a person's own words — where an
 *  address is still an address. Only addresses are found here: `**stars**`
 *  a person typed stay the stars they typed. */
export const renderProseAutolinks = (
  text: string,
  keyPrefix: string,
  machine?: ChatLinkMachine,
  notice?: MachineFileLinkNotice,
): ReactNode[] => {
  const nodes: ReactNode[] = []
  const pattern = new RegExp(AUTOLINK_PATTERN, "g")
  let last = 0
  let count = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    const auto = startsAutolink(text, match.index, match[0])
      ? resolveAutolink(match[0], machine)
      : null
    if (auto === null) {
      pattern.lastIndex = match.index + 1
      continue
    }
    if (match.index > last) nodes.push(text.slice(last, match.index))
    nodes.push(
      <ChatAnchor
        key={`${keyPrefix}-a${(count += 1)}`}
        link={auto.link}
        words={auto.text}
        {...(machine === undefined ? {} : { machine })}
        {...(notice === undefined ? {} : { notice })}
      />,
    )
    last = match.index + auto.consumed.length
    pattern.lastIndex = last
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}
