/**
 * The stylesheet, read as text.
 *
 * A string gate cannot see a rendered pixel, but it can hold a rule that a
 * browser pass already proved and a future edit could silently undo. Both
 * stylesheet gates — the drawn boxes and the appearance tokens — read
 * through here, so there is one parser rather than one per test file.
 */

export const stylesheet = await (async () => {
  /* The tokens and voices live in the imported design-system partial; the
     gates read one text, so the partial is inlined where its import sits. */
  const sheet = await Bun.file(new URL("./styles.css", import.meta.url)).text()
  const partial = await Bun.file(
    new URL("./design-system.css", import.meta.url),
  ).text()
  /* Chat is module-imported by ChatPanel, but joins the same browser sheet. */
  const chat = await Bun.file(new URL("./chat/chat.css", import.meta.url)).text()
  return `${sheet.replace('@import "./design-system.css";', partial)}\n${chat}`
})()

const escaped = (selector: string) =>
  selector.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** The declarations of the first rule with this exact selector. */
export const rule = (selector: string): string => {
  const block = stylesheet.match(
    new RegExp(`(^|\\})\\s*${escaped(selector)}\\s*\\{([^}]*)\\}`, "m"),
  )?.[2]
  if (block === undefined) throw new Error(`Missing rule for ${selector}`)
  return block
}

/** One declared value from that rule. */
export const declaration = (selector: string, property: string): string => {
  /* A rule's own comments are prose about the rule, not declarations. */
  const declarations = rule(selector).replaceAll(/\/\*[\s\S]*?\*\//g, "")
  const value = declarations.match(
    new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, "m"),
  )?.[1]
  if (value === undefined) {
    throw new Error(`${selector} declares no ${property}`)
  }
  return value.trim()
}
