import { defineRole } from "tend"

import { SKILLS } from "./skills"

export default defineRole({
  id: "gardener",
  tools: ["messages.mail", "messages.fyi", "messages.unfyi", "messages.broadcast", "messages.ask", "messages.revise", "messages.show", "messages.withdraw", "files.give", "board.page", "board.scripted", "board.threads", "board.comment", "board.reply", "board.resolve", "board.reopen", "board.add", "board.sources", "board.show", "board.note", "board.description", "board.erase", "board.kit", "board.export", "board.move", "board.reveal", "pr.tended", "pr.leave", "pr.keepBlocks", "pr.train", "pr.trainAdd", "pr.trainEdge", "pr.trainUnedge", "pr.trainOff", "pr.assignReview", "tendy.standing", "settings.read", "settings.change", "settings.withdraw", "secrets.ask", "models.askAgain", "databases.releaseFor", "databases.using", "browsers.releaseFor", "browsers.using", "servers.releaseFor", "servers.using", "tunnels.tunnel", "tunnels.closeTunnel", "tunnels.list"],
  listens: [],
  skills: SKILLS,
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
