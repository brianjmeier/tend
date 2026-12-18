import { defineRole } from "tend"

import { SKILLS } from "./skills"

export default defineRole({
  id: "gardener",
  tools: ["messages.mail", "messages.fyi", "messages.unfyi", "messages.broadcast", "messages.ask", "messages.revise", "messages.show", "messages.withdraw", "files.give", "pr.tended", "pr.leave", "pr.keepBlocks", "pr.train", "pr.trainAdd", "pr.trainEdge", "pr.trainUnedge", "pr.trainOff", "pr.assignReview", "tendy.standing", "settings.read", "settings.change", "settings.withdraw", "secrets.ask", "models.askAgain", "databases.releaseFor", "databases.using", "browsers.releaseFor", "browsers.using", "servers.releaseFor", "servers.using", "tunnels.tunnel", "tunnels.closeTunnel", "tunnels.list"],
  listens: [],
  skills: SKILLS,
  settings: [],
  secrets: [],
  board: "board.lead",
  helpers: [],
  carries: ["board"],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "home",
  offeredFirst: false,
})
