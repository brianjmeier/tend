import { expect, test } from "bun:test"

import { S2_DARK, S2_LIGHT, type S2ColourName } from "../../../packages/kit/src/tokens"

const bootstrap = await Bun.file(new URL("./index.html", import.meta.url)).text()
const web = await Bun.file(new URL("../web/index.html", import.meta.url)).text()

const darkStart = bootstrap.indexOf(':root[data-appearance="dark"]')
const blocks = { light: bootstrap.slice(0, darkStart), dark: bootstrap.slice(darkStart, bootstrap.indexOf("}", darkStart)) }
const palettes = { light: S2_LIGHT, dark: S2_DARK }

const COPIED: Readonly<Record<string, S2ColourName>> = {
  "--paper": "paper",
  "--surface": "surface",
  "--ink": "ink",
  "--muted": "muted",
  "--line": "line_strong",
  "--danger": "red",
}

for (const appearance of ["light", "dark"] as const) {
  test(`the launcher's ${appearance} colours are the kit's, so a palette change cannot leave it behind`, () => {
    for (const [name, role] of Object.entries(COPIED)) {
      const declared = blocks[appearance].match(new RegExp(`${name}\\s*:\\s*([^;]+);`))?.[1]?.trim()
      expect(declared, `${appearance} ${name}`).toBe(palettes[appearance][role])
    }
  })

  test(`the browser chrome colour follows the ${appearance} paper`, () => {
    const meta = web.match(new RegExp(`<meta name="theme-color" media="\\(prefers-color-scheme: ${appearance}\\)" content="([^"]+)"`))?.[1]
    expect(meta).toBe(palettes[appearance].paper)
  })
}
