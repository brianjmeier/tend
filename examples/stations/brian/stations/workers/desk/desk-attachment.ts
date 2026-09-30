/**
 * What accompanies the human's messages: the exact selected lines with
 * their whole identity and honest provenance, as the `[tend file]` block
 * under the words (docs/pairing-on-workers.md).
 */

import type { FileEditorShare } from "tend/kit"

import { TEND_FILE_HEADER, rangeWords } from "../lib/desk-types"

const shortRevision = (revision: string): string => revision.slice(0, 7)

/** What rides with the next message. There is no Ask/Edit toggle (DK-03):
 *  selecting raises a bubble at the selection, and the sentence typed is the
 *  intent. */
export type DeskAttachment = { readonly share: FileEditorShare }

export const provenanceWords = (share: FileEditorShare): string =>
  share.provenance.kind === "saved"
    ? `saved ${shortRevision(share.provenance.revision)}`
    : `unsaved v${share.provenance.version} over ${shortRevision(share.provenance.baseRevision)} · ${share.provenance.stored ? "draft stored" : "draft in memory only"}`

const fenceFor = (text: string): string => {
  let fence = "```"
  while (text.includes(fence)) fence += "`"
  return fence
}

const languageOf = (path: string): string => {
  const dot = path.lastIndexOf(".")
  const extension = dot < 0 ? "" : path.slice(dot + 1).toLowerCase()
  return /^[a-z0-9]{1,12}$/.test(extension) ? extension : ""
}

/** The block the conversation carries under the human's words: the exact
 *  selected text with its whole identity and honest provenance. */
export function fileBlockOf(sessionId: string, attachment: DeskAttachment): string {
  const { share } = attachment
  const fence = fenceFor(share.text)
  return [
    TEND_FILE_HEADER,
    `session: ${sessionId} · machine: ${share.resource.machine} · root: ${share.resource.root} · path: ${share.resource.path}`,
    `${rangeWords(share.range)} · ${provenanceWords(share)}`,
    /* The guarantee the deleted Edit toggle used to carry, now said by the
       block itself: this is a REFERENCE to lines in a file. Tend has
       written nothing and will write nothing on account of it — the only
       path that writes is the human's own save (`filesSave`, user-only). */
    "reference only — nothing has been written to this file",
    `${fence}${languageOf(share.resource.path)}`,
    share.text,
    fence,
  ].join("\n")
}
