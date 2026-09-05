/**
 * The blocks that ride a user's message: the words first, then any number
 * of `[tend <name>]`-headed blocks, each after a blank line — the board
 * delta (`[tend board]`), a desk's selection (`[tend selection]`), whatever
 * a surface attaches. Transport, never interpretation: the renderer splits
 * them back off so a bubble prints the words and folds the rest.
 */

export type PromptBlock = {
  /** The header's name — `board` for `[tend board]`. */
  readonly name: string
  /** The whole block, header line included. */
  readonly text: string
}

const HEADER = /^\[tend ([a-z][a-z-]*)\]$/

/** A message with a block appended after a blank line; nothing appended
 *  for an empty block. */
export const withPromptBlock = (message: string, block: string | null): string =>
  block === null || block === "" ? message : `${message}\n\n${block}`

/** The words apart from the blocks, in the order they rode. */
export const splitPromptBlocks = (
  text: string,
): { words: string; blocks: readonly PromptBlock[] } => {
  const lines = text.split("\n")
  const starts: number[] = []
  for (let index = 0; index < lines.length; index += 1) {
    if (!HEADER.test(lines[index]!)) continue
    /* A header opens a block only at the top or after a blank line — a
       header quoted inside the words is the user's own. */
    if (index === 0 || lines[index - 1] === "") starts.push(index)
  }
  if (starts.length === 0) return { words: text, blocks: [] }
  const blocks: PromptBlock[] = starts.map((start, at) => {
    const end = at + 1 < starts.length ? starts[at + 1]! - 1 : lines.length
    const body = lines.slice(start, end)
    while (body.length > 0 && body[body.length - 1] === "") body.pop()
    return { name: HEADER.exec(lines[start]!)![1]!, text: body.join("\n") }
  })
  const wordsEnd = starts[0]! === 0 ? 0 : starts[0]! - 1
  return { words: lines.slice(0, wordsEnd).join("\n"), blocks }
}
