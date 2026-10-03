export const REFUSAL_SENTENCE_MAX_CHARS = 512

export const refusalSentenceOf = (message: string): string => {
  const line = message.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim()
  if (line.length === 0) return "The procedure failed without saying why."
  if (line.length <= REFUSAL_SENTENCE_MAX_CHARS) return line
  return `${line.slice(0, REFUSAL_SENTENCE_MAX_CHARS - 1)}…`
}
