import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { ProviderModelMenu } from "./provider-model-menu"

const programs = [{ id: "pi", label: "Pi" }, { id: "claude-code", label: "Claude Code" }]

const tabsOf = (selectedId: string): Record<string, string> => {
  const html = renderToStaticMarkup(<ProviderModelMenu programs={programs} selectedId={selectedId} currentId="pi" onTab={() => {}} search="" onSearch={() => {}} models={null} other={null} />)
  const tabs: Record<string, string> = {}
  for (const match of html.matchAll(/<button[^>]*aria-label="([^"]+)"[^>]*class="([^"]*)"[^>]*>(.*?)<\/button>/g)) tabs[match[1]!] = `${match[2]} ${match[3]}`
  return tabs
}

test("the tab whose models are shown carries the selected background, whichever program is current", () => {
  const tabs = tabsOf("claude-code")
  expect(tabs["Claude Code"]).toContain("bg-selected")
  expect(tabs["Claude Code"]).not.toContain("bg-transparent")
  expect(tabs.Pi).toContain("bg-transparent")
  expect(tabs.Pi).not.toContain("bg-selected")
})

test("the current program wears no checkmark", () => {
  expect(tabsOf("pi").Pi).not.toContain("Current program")
})
