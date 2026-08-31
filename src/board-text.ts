/**
 * Text inside a board box has no native SVG wrapping. Keep the line-breaking
 * deterministic so the live canvas and `board.read({ as: "image" })` paint the
 * same words without rewriting the authored text.
 */

/** The breathing room between a box's stroke and its label. */
export const BOARD_BOX_TEXT_INSET_PX = 8

/** Helvetica/Arial at the board label's 12px size is roughly this wide per
 * character. The estimate is deliberately conservative: a short line is
 * preferable to prose crossing a box's stroke. */
const BOARD_LABEL_CHAR_PX = 7

const splitLongWord = (word: string, capacity: number): string[] => {
  const letters = Array.from(word)
  const pieces: string[] = []
  for (let start = 0; start < letters.length; start += capacity) {
    pieces.push(letters.slice(start, start + capacity).join(""))
  }
  return pieces
}

/** Wrap prose to a box's usable width while preserving explicit line breaks.
 * Words are kept whole when they fit; one word wider than the box is split so
 * it cannot reintroduce the overflow this layout prevents. */
export const wrapBoardText = (text: string, maxWidth: number): string[] => {
  const capacity = Math.max(1, Math.floor(maxWidth / BOARD_LABEL_CHAR_PX))
  const wrapped: string[] = []

  for (const explicitLine of text.split("\n")) {
    const words = explicitLine.trim().split(/\s+/u).filter((word) => word.length > 0)
    if (words.length === 0) {
      wrapped.push("")
      continue
    }

    let line = ""
    let lineLength = 0
    for (const word of words) {
      const wordLength = Array.from(word).length
      const candidateLength = lineLength + (line.length === 0 ? 0 : 1) + wordLength
      if (candidateLength <= capacity) {
        line = line.length === 0 ? word : `${line} ${word}`
        lineLength = candidateLength
        continue
      }
      if (line.length > 0) {
        wrapped.push(line)
        line = ""
        lineLength = 0
      }
      if (wordLength <= capacity) {
        line = word
        lineLength = wordLength
        continue
      }
      const pieces = splitLongWord(word, capacity)
      wrapped.push(...pieces.slice(0, -1))
      line = pieces.at(-1) ?? ""
      lineLength = Array.from(line).length
    }
    if (line.length > 0) wrapped.push(line)
  }

  return wrapped
}
