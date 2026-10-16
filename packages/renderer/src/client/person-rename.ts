import { isIdentityRevisionMoved, RENAME_ATTEMPTS, renameFrom, type IdentityChange } from "../../../tend/src/identity-revision"
import type { TendBoardSession } from "../../../protocol/src/client"

type Rename = (id: string, identity: { displayName: string; expectedIdentityRevision: number }) => Promise<void>

type Shown = Pick<TendBoardSession, "id" | "identityRevision" | "displayName" | "subtitle" | "refs">

const KEPT_CHANGING = "Others kept renaming this session while you did, so your name was not put on it."

const renamedFrom =
  (shown: string, displayName: string): IdentityChange =>
  (identity) => {
    if (identity.displayName !== shown) throw new Error(`Someone renamed this session just now: ${identity.displayName}`)
    return { ...identity, displayName }
  }

/** The person renames a session as the board showed it. When another rename
 *  landed first without touching the name, the person's name is put on the
 *  identity that stands; when someone renamed it, the person is told so. */
export const renameAsPerson = (rename: Rename, session: Shown, displayName: string): Promise<void> =>
  renameFrom(
    (identity, expectedIdentityRevision) => rename(session.id, { displayName: identity.displayName, expectedIdentityRevision }),
    { identityRevision: session.identityRevision, displayName: session.displayName, subtitle: session.subtitle ?? null, refs: [...(session.refs ?? [])] },
    renamedFrom(session.displayName, displayName),
    RENAME_ATTEMPTS,
  ).catch((error: unknown) => {
    throw isIdentityRevisionMoved(error) ? new Error(KEPT_CHANGING) : error
  })
