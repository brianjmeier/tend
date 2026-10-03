import { defineStation, local, type AgentProgram } from "tend"
import { zellij } from "tend/terminals"
import { claudeCode, codex, opencode, pi } from "tend/agents"
import { fakeAgent } from "./fake-agent"

const WORK = "@WORK@"

const acme: AgentProgram = {
  ...fakeAgent(),
  id: "acme-agent",
  label: "Acme agent",
  icon: "M12 3 L22 20 L2 20 Z",
  status: { args: ["-e", "console.log('signed in as tend-dev')"], read: (r) => (r.stdout.includes("signed in") ? "signed-in" : undefined) },
}
const house: AgentProgram = {
  ...fakeAgent(),
  id: "house-agent",
  label: "House agent",
  status: { args: ["-e", "console.log('signed out')"], read: (r) => (r.stdout.includes("signed out") ? "signed-out" : undefined), signIn: "run `house login` in a terminal" },
}
const kimi: AgentProgram = {
  ...fakeAgent({ executable: "kimi" }),
  id: "kimi-cli",
  label: "Kimi CLI",
  install: "install it with `uv tool install kimi-cli`",
}

export default defineStation({
  id: "chats",
  title: "Chats",
  machine: local({
    terminal: zellij(),
    agent: pi(),
    agents: [claudeCode({ model: "sonnet", effort: "high" }), codex(), opencode(), fakeAgent(), acme, house, kimi],
  }),
  actions: {
    "new-conversation": {
      title: "New conversation",
      primary: true,
      description: "Start a new conversation on the station's agent, or the program picked at the start.",
      input: {
        name: { type: "string", description: "The conversation's name." },
        link: {
          type: "object",
          optional: true,
          description: "Link the conversation to a shape on a board at spawn (Delegate… from a shape).",
          properties: { session: { type: "string" }, board: { type: "string" }, shape: { type: "string" } },
        },
      },
      access: "user",
      run: (tend, input) =>
        tend.sessions.spawn({
          displayName: input.name.trim().length > 0 ? input.name.trim() : "Chat",
          conversation: { cwd: WORK },
          ...(input.link === undefined ? {} : { link: input.link }),
        }),
    },
  },
})
