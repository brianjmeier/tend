import { defineRole } from "tend"

export default defineRole({
  id: "pull-reviewer",
  tools: ["pulls.show"],
  listens: [],
  skills: [{ name: "pulls", description: "How your list is shown. Read it before you start.", body: "Your board lists the pull requests waiting on a review. For the person to open one, draw the list with a press on each row: `pulls.show`, region `canvas`, which `review`." }],
  settings: [],
  secrets: [],
  board: "pulls.reviews",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
})
