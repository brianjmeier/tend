/** How much a refusal may say on the wire. The agent's ear
 *  (apps/daemon/src/agents/pi-extension.ts `readRefusalMessage`) and the
 *  channel client read a longer or multi-line body as malformed. */
export const REFUSAL_SENTENCE_MAX_CHARS = 512

const CONTROL_CHARACTERS = /[\s\u0000-\u001f\u007f-\u009f]+/g

/** One line within the bound: a run of whitespace or control characters is
 *  one space, a sentence past the bound ends in an ellipsis, silence gets a
 *  sentence. */
export const refusalSentenceOf = (message: string): string => {
  const line = message.replace(CONTROL_CHARACTERS, " ").trim()
  if (line.length === 0) return "The procedure failed without saying why."
  if (line.length <= REFUSAL_SENTENCE_MAX_CHARS) return line
  return `${line.slice(0, REFUSAL_SENTENCE_MAX_CHARS - 1)}…`
}
