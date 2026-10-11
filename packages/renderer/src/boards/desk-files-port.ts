import type { DeskFilesPort } from "../../../kit/src/desk-files"
import type { TendBoardSession, TendClientPort } from "../../../protocol/src/client"
import { canOpenMachineFileLinks, openMachineFileLink } from "../platform/machine-file-links"

/** The Desk's Files region for one session: its working folder on its
 *  machine, and the editor the shell opens a file in, where there is one. */
export const deskFilesFor = (
  client: TendClientPort,
  session: Pick<TendBoardSession, "id" | "machine">,
  sshHost: string | undefined,
): DeskFilesPort => ({
  list: (path) => client.sessions.files.list(session.id, path),
  read: (path, known) => client.sessions.files.read(session.id, path, known),
  openInEditor: canOpenMachineFileLinks()
    ? (path, line) => {
        openMachineFileLink({ machine: session.machine, path, ...(sshHost === undefined ? {} : { sshHost }), ...(line === null ? {} : { line }) })
      }
    : null,
})
