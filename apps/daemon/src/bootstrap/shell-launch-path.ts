import type { CommandResult } from "../../../../packages/tend/src/terminals"

const MARK = "__TEND_LAUNCH_PATH__"
const ANSWER = new RegExp(`${MARK}([^\\n]*?)${MARK}`)

const directoriesOf = (path: string | undefined): readonly string[] =>
  (path ?? "").split(":").filter((directory) => directory.length > 0)

export const shellLaunchPath = async (input: {
  readonly shell: string | undefined
  readonly inherited: string | undefined
  readonly run: (argv: readonly string[]) => Promise<CommandResult>
  readonly report: (message: string, failure?: unknown) => void
}): Promise<string | undefined> => {
  if (input.shell === undefined || input.shell.length === 0) return input.inherited
  let answer: CommandResult
  try {
    answer = await input.run([input.shell, "-ilc", `printf '${MARK}%s${MARK}' "$PATH"`])
  } catch (failure) {
    input.report(`[tend] ${input.shell} could not tell the launch PATH; programs launch on the daemon's own PATH.`, failure)
    return input.inherited
  }
  const told = directoriesOf(ANSWER.exec(answer.stdout)?.[1])
  if (told.length === 0) {
    input.report(`[tend] ${input.shell} answered no PATH; programs launch on the daemon's own PATH.`)
    return input.inherited
  }
  return [...new Set([...told, ...directoriesOf(input.inherited)])].join(":")
}
