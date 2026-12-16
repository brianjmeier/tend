import { beforeAll, expect, test } from "bun:test"
import { Window } from "happy-dom"
import { roleHeld } from "../../../packages/tend/src/holding"
import { WORDS } from "../../../toolkits/garden/words"
import { shipped } from "../../../tooling/guidance"
import { COPIED, reference } from "./reference"

let registry: Awaited<ReturnType<typeof shipped>>
let files: Map<string, string>

beforeAll(async () => {
  registry = await shipped()
  files = await reference(registry)
})

const browser = new Window({ settings: { disableJavaScriptEvaluation: true, disableJavaScriptFileLoading: true, disableCSSFileLoading: true } })
const page = (name: string) => new browser.DOMParser().parseFromString(files.get("docs/" + name + ".html")!, "text/html")

test("the glossary and machine-readable reference give the full answer to every static garden.about lookup", () => {
  const glossary = page("words")
  for (const code of glossary.querySelectorAll("dd code")) code.replaceWith("`" + code.textContent + "`")
  const entries = [...glossary.querySelectorAll("dt")].map(term => ({ word: term.textContent, says: term.nextElementSibling!.textContent }))
  expect(entries).toEqual([...WORDS])
  expect(JSON.parse(files.get("library.json")!).words).toEqual(WORDS)
  expect(glossary.getElementById("person-s-folder")?.textContent).toBe("person's folder")
})

test("each role links to the same skill files it receives, with separate role instructions and shared toolkit skills", () => {
  const library = JSON.parse(files.get("library.json")!)
  const index = page("index")
  for (const { id } of registry.roles()) {
    const held = roleHeld(registry, id)
    expect(library.roles[id].map((path: string) => files.get(path))).toEqual(held.skills.map(skill => skill.body))
  }
  for (const { id, skills } of registry.toolkits()) {
    for (const skill of skills) expect(files.get(`skills/toolkits/${id}/${skill.name}/SKILL.md`)).toBe(skill.body)
  }
  const paths = [...files.keys()].filter(path => path.endsWith("/SKILL.md"))
  expect(paths.length).toBeGreaterThan(0)
  for (const path of paths) {
    const copy = index.querySelector(`[data-skill="../${path}"]`)!
    const link = index.querySelector(`a[href="../${path}"]`)!
    expect(copy.getAttribute("aria-label")).toStartWith("Copy skill")
    expect(link.getAttribute("aria-label")).toStartWith("SKILL.md")
    expect(copy.closest("article")?.querySelector("pre")?.textContent).toBe(files.get(path))
    expect(files.get("llms.txt")).toContain(path)
  }
  expect(page("toolkits").getElementById("shipped-list")!.textContent).toContain("computer")
  expect(page("roles").querySelector("tbody")!.textContent).toContain("Read-only checkout")
})

test("the deploy copies every file the front page asks for", async () => {
  const page = await Bun.file(new URL("../index.html", import.meta.url)).text()
  const asked = [...page.matchAll(/(?:href|src)="([^"]+)"|url\("([^"]+)"\)/g)].map((found) => found[1] ?? found[2]!)
  const tops = new Set(asked.filter((target) => !/^(?:https?:|#)/.test(target)).map((target) => target.split(/[/#]/)[0]!))
  expect([...tops].filter((top) => top !== "docs" && !COPIED.includes(top))).toEqual([])
})
