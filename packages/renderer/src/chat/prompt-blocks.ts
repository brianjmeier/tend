
export type PromptBlock = {
  readonly name: string
  readonly text: string
}

const HEADER = /^\[tend ([a-z][a-z-]*)\]$/

export const withPromptBlock = (message: string, block: string | null): string =>
  block === null || block === "" ? message : `${message}\n\n${block}`

export const splitPromptBlocks = (
  text: string,
): { words: string; blocks: readonly PromptBlock[] } => {
  const lines = text.split("\n")
  const starts: number[] = []
  for (let index = 0; index < lines.length; index += 1) {
    if (!HEADER.test(lines[index]!)) continue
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
