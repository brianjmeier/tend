
export const stylesheet = await Bun.file(new URL("./design-system.css", import.meta.url)).text()

const escaped = (selector: string) =>
  selector.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")

export const rule = (selector: string): string => {
  const block = stylesheet.match(
    new RegExp(`(^|\\})\\s*${escaped(selector)}\\s*\\{([^}]*)\\}`, "m"),
  )?.[2]
  if (block === undefined) throw new Error(`Missing rule for ${selector}`)
  return block
}

export const declaration = (selector: string, property: string): string => {
  const declarations = rule(selector).replaceAll(/\/\*[\s\S]*?\*\//g, "")
  const value = declarations.match(
    new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, "m"),
  )?.[1]
  if (value === undefined) {
    throw new Error(`${selector} declares no ${property}`)
  }
  return value.trim()
}
