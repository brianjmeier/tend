import { defineRole } from "tend"

import { SKILLS } from "./skills"

export default defineRole({
  id: "reviewer",
  tools: ["review.post", "pr.view", "pr.logs", "tendy.proposeName", "files.give", "databases.lease", "databases.held", "databases.release", "databases.using", "databases.releaseFor", "browsers.lease", "browsers.held", "browsers.release", "browsers.using", "browsers.releaseFor", "servers.lease", "servers.held", "servers.release", "servers.using", "servers.releaseFor"],
  listens: [],
  skills: SKILLS,
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: ["board"],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "role-4",
  offeredFirst: false,
})
