import { defineRole } from "tend"

export default defineRole({
  id: "pull-fixer",
  tools: ["pulls.show"],
  listens: [],
  skills: [{ name: "pulls", description: "How your list is shown. Read it before you start.", body: "Your board lists the pull requests that owe a fix. For the person to open one, draw the list with a press on each row: `pulls.show`, region `canvas`, which `fix`." }],
  settings: [],
  secrets: [],
  board: "pulls.fixes",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
})
