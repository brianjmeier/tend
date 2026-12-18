import { defineRole } from "tend"

import { SKILLS } from "./skills"

export default defineRole({
  id: "reviewer",
  tools: ["review.post", "pr.view", "pr.logs", "tendy.proposeName", "files.give", "databases.lease", "databases.held", "databases.release", "databases.using", "databases.releaseFor", "browsers.lease", "browsers.held", "browsers.release", "browsers.using", "browsers.releaseFor", "servers.lease", "servers.held", "servers.release", "servers.using", "servers.releaseFor", "board.sources", "board.note", "board.reveal", "board.description", "board.erase", "board.kit", "board.export"],
  listens: [],
  skills: SKILLS,
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "role-4",
  offeredFirst: false,
})
