/** How much a refusal may say on the wire. The agent's ear
 *  (apps/daemon/src/agents/pi-extension.ts `readRefusalMessage`) reads a
 *  longer or multi-line body as malformed; readers of other daemons may be
 *  wider than this, never narrower. */
export const REFUSAL_SENTENCE_MAX_CHARS = 512

export const refusalSentenceOf = (message: string): string => {
  const line = message.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim()
  if (line.length === 0) return "The procedure failed without saying why."
  if (line.length <= REFUSAL_SENTENCE_MAX_CHARS) return line
  return `${line.slice(0, REFUSAL_SENTENCE_MAX_CHARS - 1)}…`
}
