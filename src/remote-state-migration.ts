/** Typed, semantics-preserving rewrite for the one legacy remote-state move. */

import {
  decodeStateDocument,
  type SessionRecord,
  type StateDocument,
} from "./state-document"

const UID_PATTERN = /^(0|[1-9][0-9]{0,9})$/
const PERSISTENT_STATE_PATTERN =
  /^\/(?:[A-Za-z0-9_][A-Za-z0-9._-]{0,63}\/){1,16}[.]local\/share\/dev[.]michiadas[.]tend\/state$/

const refused = (): never => {
  throw new Error("The remote state migration was refused.")
}

const rewriteConversation = (
  session: SessionRecord,
  sourceConversationRoot: string,
  targetConversationRoot: string,
): SessionRecord => {
  if (session.run?.kind !== "conversation") return session
  const sourceFile = session.run.sessionFile
  const prefix = `${sourceConversationRoot}/`
  if (!sourceFile.startsWith(prefix)) refused()
  const filename = sourceFile.slice(prefix.length)
  if (
    filename.length === 0 ||
    filename.length > 255 ||
    filename.includes("/") ||
    filename === "." ||
    filename === ".." ||
    /[\u0000\r\n]/.test(filename)
  ) {
    refused()
  }
  const arguments_ = session.launch.args
  if (arguments_ === undefined) return refused()
  if (arguments_.filter((argument) => argument === sourceFile).length !== 1) {
    refused()
  }
  const targetFile = `${targetConversationRoot}/${filename}`
  return {
    ...session,
    launch: {
      ...session.launch,
      args: arguments_.map((argument) =>
        argument === sourceFile ? targetFile : argument,
      ),
    },
    run: {
      ...session.run,
      sessionFile: targetFile,
    },
  }
}

export const rewriteRemoteStateDocumentV1 = (input: {
  readonly remoteUid: string
  readonly legacyStateDirectory: string
  readonly persistentStateDirectory: string
  readonly document: unknown
}): StateDocument => {
  if (
    !UID_PATTERN.test(input.remoteUid) ||
    input.legacyStateDirectory !== `/tmp/tend-daemon-${input.remoteUid}` ||
    !PERSISTENT_STATE_PATTERN.test(input.persistentStateDirectory)
  ) {
    refused()
  }

  const document: StateDocument = (() => {
    try {
      return decodeStateDocument(input.document)
    } catch {
      return refused()
    }
  })()
  const sourceConversationRoot = `${input.legacyStateDirectory}/conversations`
  const targetConversationRoot = `${input.persistentStateDirectory}/conversations`
  return {
    ...document,
    contexts: document.contexts.map((context) => ({
      ...context,
      sessions: context.sessions.map((session) =>
        rewriteConversation(
          session,
          sourceConversationRoot,
          targetConversationRoot,
        ),
      ),
    })),
    archived: document.archived.map((entry) => ({
      ...entry,
      session: rewriteConversation(
        entry.session,
        sourceConversationRoot,
        targetConversationRoot,
      ),
    })),
  }
}
