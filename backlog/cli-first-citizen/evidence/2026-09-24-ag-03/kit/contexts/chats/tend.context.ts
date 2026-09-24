import { defineStation, local, type AgentProgram } from "tend"
import { zellij } from "tend/terminals"
import { claudeCode, codex, opencode, pi } from "tend/agents"
import { fakeAgent } from "./fake-agent"

/* AG-03 proof (isolated world): #307's tour context — conversations start on
   pi; the machine's catalog offers every shipped program (the acceptance
   suite's deterministic peers stand in for pi, claude, codex and opencode on
   this daemon's PATH), the test program, and three authored programs that
   show the picker's other states — with a view of its own, so its + is an
   intake that carries the picker. */
const WORK = "@WORK@"

/** An authored program that brought its own mark (a triangle) and whose
 *  status command says it is signed in: the picker's "ready" row. */
const acme: AgentProgram = {
  ...fakeAgent(),
  id: "acme-agent",
  label: "Acme agent",
  icon: "M12 3 L22 20 L2 20 Z",
  status: { args: ["-e", "console.log('signed in as tend-dev')"], read: (r) => (r.stdout.includes("signed in") ? "signed-in" : undefined) },
}
/** An authored program without a mark whose status says signed out. */
const house: AgentProgram = {
  ...fakeAgent(),
  id: "house-agent",
  label: "House agent",
  status: { args: ["-e", "console.log('signed out')"], read: (r) => (r.stdout.includes("signed out") ? "signed-out" : undefined), signIn: "run `house login` in a terminal" },
}
/** An authored program whose executable is not on the launch PATH. */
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
