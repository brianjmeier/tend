import { defineStation, local } from "tend"
import { zellij } from "tend/terminals"
import { claudeCode, codex, opencode, pi } from "tend/agents"
import { fakeAgent } from "./fake-agent"

/* PR #307 visual tour: a station whose configured agent is Claude Code. A
   conversation moved in here keeps its own program; Claude Code is only what
   NEW conversations here start on. */
const WORK = "/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad/r8/work"

export default defineStation({
  id: "claude-desk",
  title: "Claude desk",
  machine: local({ terminal: zellij(), agent: claudeCode({ model: "sonnet", effort: "high" }), agents: [pi(), codex(), opencode(), fakeAgent()] }),
  actions: {
    "new-conversation": {
      title: "New conversation",
      primary: true,
      description: "Start a new conversation on Claude Code.",
      input: {},
      access: "user",
      run: (tend) => tend.sessions.spawn({ displayName: "Desk chat", conversation: { cwd: WORK } }),
    },
  },
})
