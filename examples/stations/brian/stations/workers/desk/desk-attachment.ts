
import type { FileEditorShare } from "tend/kit"

import { TEND_FILE_HEADER, rangeWords } from "../lib/desk-types"

const shortRevision = (revision: string): string => revision.slice(0, 7)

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

export function fileBlockOf(sessionId: string, attachment: DeskAttachment): string {
  const { share } = attachment
  const fence = fenceFor(share.text)
  return [
    TEND_FILE_HEADER,
    `session: ${sessionId} · machine: ${share.resource.machine} · root: ${share.resource.root} · path: ${share.resource.path}`,
    `${rangeWords(share.range)} · ${provenanceWords(share)}`,
    "reference only — nothing has been written to this file",
    `${fence}${languageOf(share.resource.path)}`,
    share.text,
    fence,
  ].join("\n")
}
