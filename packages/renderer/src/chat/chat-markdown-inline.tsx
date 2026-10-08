
import type { ReactNode } from "react"

import { Icon } from "../../../kit/src/icons"
import { Link } from "../../../kit/src/index"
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
import { SessionChip, withSessionChips, type ChatSessionRefs } from "./chat-session-refs"

const INLINE_PATTERN = new RegExp(
  [
    "(`[^`\\n]*`)",
    "(\\*\\*[^*\\n]+\\*\\*)",
    "(\\*[^*\\n]+\\*)",
    "(\\[[^\\]\\n]+\\]\\((?:<[^>\\n]+>|[^)\\s]+)\\))",
    `(${AUTOLINK_PATTERN})`,
  ].join("|"),
)

const FILE_LINK_VOICE = "font-mono text-fact"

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
  if (file === null) {
    return (
      <Link href={link.href} variant="accent" onOpen={(href) => /^https?:/i.test(link.href) && openExternalHref(href)}>
        {words}
      </Link>
    )
  }
  return (
    <a
      href={link.href}
      target="_blank"
      rel="noreferrer noopener"
      data-file-link=""
      className={`text-accent-text ${FILE_LINK_VOICE}`}
      onClick={(event) => {
        event.preventDefault()
        if (!openMachineFileLink(file, notice)) {
          notice?.(
            `Opens on ${shortMachine(file.sshHost ?? file.machine)} from the desktop`,
          )
        }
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
  )
}

export const renderMarkdownInline = (
  text: string,
  keyPrefix: string,
  machine?: ChatLinkMachine,
  notice?: MachineFileLinkNotice,
  sessions?: ChatSessionRefs,
): ReactNode[] => {
  const nodes: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  let count = 0
  const pattern = new RegExp(INLINE_PATTERN.source, "g")
  while ((match = pattern.exec(text)) !== null) {
    const token = match[0]
    const key = `${keyPrefix}-i${(count += 1)}`
    if (token.startsWith("`")) {
      if (match.index > last) nodes.push(...withSessionChips(text.slice(last, match.index), `${keyPrefix}-p${match.index}`, sessions))
      const named = sessions?.find(token.slice(1, -1))
      nodes.push(
        named === undefined || sessions === undefined
          ? <code key={key} className="rounded-chip bg-hover px-1 py-px font-mono text-[0.9em]">{token.slice(1, -1)}</code>
          : <SessionChip key={key} session={named} refs={sessions} />,
      )
    } else if (token.startsWith("**")) {
      if (match.index > last) nodes.push(...withSessionChips(text.slice(last, match.index), `${keyPrefix}-p${match.index}`, sessions))
      nodes.push(
        <strong key={key}>
          {renderMarkdownInline(token.slice(2, -2), key, machine, notice, sessions)}
        </strong>,
      )
    } else if (token.startsWith("*")) {
      if (match.index > last) nodes.push(...withSessionChips(text.slice(last, match.index), `${keyPrefix}-p${match.index}`, sessions))
      nodes.push(
        <em key={key}>
          {renderMarkdownInline(token.slice(1, -1), key, machine, notice, sessions)}
        </em>,
      )
    } else if (token.startsWith("[")) {
      if (match.index > last) nodes.push(...withSessionChips(text.slice(last, match.index), `${keyPrefix}-p${match.index}`, sessions))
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
      const auto = startsAutolink(text, match.index, token)
        ? resolveAutolink(token, machine)
        : null
      if (auto === null) {
        pattern.lastIndex = match.index + 1
        continue
      }
      if (match.index > last) nodes.push(...withSessionChips(text.slice(last, match.index), `${keyPrefix}-p${match.index}`, sessions))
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
  if (last < text.length) nodes.push(...withSessionChips(text.slice(last), `${keyPrefix}-p${last}`, sessions))
  return nodes
}

export const renderProseAutolinks = (
  text: string,
  keyPrefix: string,
  machine?: ChatLinkMachine,
  notice?: MachineFileLinkNotice,
  sessions?: ChatSessionRefs,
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
    if (match.index > last) nodes.push(...withSessionChips(text.slice(last, match.index), `${keyPrefix}-p${match.index}`, sessions))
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
  if (last < text.length) nodes.push(...withSessionChips(text.slice(last), `${keyPrefix}-p${last}`, sessions))
  return nodes
}
