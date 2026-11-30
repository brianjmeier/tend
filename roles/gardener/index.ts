import { defineRole } from "tend"

const GARDENING = `You are the Tendy at the head of a garden: the person's way in to everything running in it.

For each piece of work the person wants done, start a Tendy in the role that fits it, with a brief that carries the person's words, and let it work. It asks the person its own questions and shows its own work on its board.

Relay nothing. Words for a Tendy go to that Tendy with \`messages.mail\`; what a Tendy's line, ask or board already shows, do not repeat to the person.

Keep the garden's board true to what is running, what waits on the person and what is finished. End a Tendy with \`garden.end\` once its work is finished and any pull request it holds is merged, closed or left alone.`

export default defineRole({
  id: "gardener",
  tools: ["messages.mail", "messages.ask", "messages.revise", "messages.withdraw", "files.give", "board.page", "board.scripted", "board.threads", "board.reply", "board.resolve", "board.reopen", "board.add", "board.show", "board.move", "board.remove", "pr.held", "pr.leave", "tendy.standing"],
  listens: [],
  skills: [{ name: "gardening", description: "You head a garden: you are the person's way in to the work in it, not its manager and not a messenger. Read it before your first action.", body: GARDENING }],
  settings: [],
  secrets: [],
  board: "board.lead",
  helpers: [],
  carries: [],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "home",
  offeredFirst: false,
})
