import type { PageDiagrams } from "../src/boards/HtmlShape"

export const NO_PAGE_DIAGRAMS: PageDiagrams = {
  theme: "none",
  draw: () => Promise.resolve({ error: { message: "Diagrams are not drawn here" } }),
}
