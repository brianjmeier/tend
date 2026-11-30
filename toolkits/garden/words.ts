export type Word = { readonly word: string; readonly says: string }

// shortcut: one file holds every word, shipped toolkits' own included; when a person's toolkit needs its own words, defineToolkit gains them.
export const WORDS: readonly Word[] = [
  {
    word: "Tend",
    says: "The app where one person directs coding agents. Each agent is a Tendy, Tendies live in gardens, and the person follows them on boards and answers their asks. Everything you can do here is a tool on Tend's MCP server; a tool's description is the first place to read how it works, and its refusal says what to do instead.",
  },
  {
    word: "Tendy",
    says: "An agent in Tend: one conversation on one program, with a name, a role, a place to work and a board. You are one. `garden.peers` lists you, the Tendies beside you and those below you, each with its state and the last result it left.",
  },
  {
    word: "garden",
    says: "A Tendy and the Tendies it started. You head your own and stand in the garden of the Tendy that started you. `garden.start` with `inside` grows your own garden; with `beside` it adds a peer to the garden you stand in. The person chooses a garden's repository on its board, and sets the toolkits its roles carry and its Automations switch in its settings.",
  },
  {
    word: "Home",
    says: "The root garden: every other garden grows inside it. Its head has no brief; it works from what the person says.",
  },
  {
    word: "Gardener",
    says: "The role of a Tendy that heads a garden for the person: Home's, and each project's. A Gardener is the person's way in to the work in its garden, not its manager and not a messenger. It starts a Tendy for each piece of work and keeps the garden's board true; it does none of the work and relays nothing. Words for a Tendy go to that Tendy with `messages.mail`; a Tendy's question goes to the person from that Tendy with `messages.ask`.",
  },
  {
    word: "board",
    says: "What the person looks at instead of this chat. Every Tendy has one, and a garden's board also shows the Tendies in it with their standing and their asks. You draw on yours with `board.page` and propose regions with `board.add` and `board.show`; the person keeps or drops a proposal. The person comments on a page: the comment reaches you as mail from Tend, and you answer it with `board.reply`.",
  },
  {
    word: "standing",
    says: "One short line that says where your work stands, set with `tendy.standing`. It shows with its age on every board above you. Set it after each step instead of saying it in chat.",
  },
  {
    word: "result",
    says: "What a Tendy leaves when its work is finished, with `tendy.leaveResult`: an outcome and a few words. It wakes nobody; it is read in `garden.peers` and `tendy.result`.",
  },
  {
    word: "ask",
    says: "A question only the person can answer, raised with `messages.ask`. It shows on the boards as waiting on them, and the answer comes back to you as a message. An ask either blocks you or waits on an assumption you act on meanwhile.",
  },
  {
    word: "mail",
    says: "Words from one Tendy to another, sent with `messages.mail`. The receiver is woken with them under \"Mail from\" and your name. Nothing comes back unless it mails you. Tend's own notices (a comment on your page, a listener of yours) arrive the same way.",
  },
  {
    word: "role",
    says: "What a Tendy is for. A role fixes its tools, skills, listeners, board and where it works. Tend ships gardener, builder, fixer, reviewer, reader and safety-reviewer; the person's folder can add more. A role can change in mid-conversation, by `tendy.takeRole` for yourself, `garden.changeRole` for a Tendy one level down, or the person: the Tendy keeps its conversation, its garden and the Tendies it started, is told who changed it, and starts its next turn with the new role's tools and skills. What it runs on can move with the role.",
  },
  {
    word: "toolkit",
    says: "A named set of tools with the listeners and board parts that go with them, such as `pr`, `board` and `databases`. A role picks the tools it holds. A garden's settings can add a whole toolkit to a role there; only the person does that.",
  },
  {
    word: "tool",
    says: "One thing you can do in Tend, named toolkit.tool. Its description says what it does and when to use it; its refusal says why it did not run and what to do instead. What the app can do, a tool should do too: tell the person when one is missing.",
  },
  {
    word: "skill",
    says: "A text a role carries for judgement no tool can hold. Its description is always before you; its body is read on demand, so read it when the description says to.",
  },
  {
    word: "listener",
    says: "Code that looks at something outside your conversation on an interval and mails you when there is a reason to wake you, so you never wait in a turn. Roles and toolkits carry some; a role that holds `tendy.listen` adds its own. Listeners look only while the garden's Automations are on.",
  },
  {
    word: "Automations",
    says: "A switch in each garden's settings that only the person sets. While it is off, no listener in that garden looks, so nothing wakes its Tendies but the person and mail. `tendy.listen` answers when it is off.",
  },
  {
    word: "program",
    says: "The agent program a Tendy runs on, such as Claude Code, Pi, Codex or OpenCode. With it go an account, a model and an effort: together, what a Tendy runs on. The person adds programs in Settings and chooses which each role uses in a garden, and in what order, on its fallback maps, or pins one for a Tendy. No tool chooses it.",
  },
  {
    word: "fallback",
    says: "When what you run on is spent, rate limited, overloaded, signed out or refuses, Tend moves this conversation to the next on the garden's fallback map and tells you from what, to what and why. Near a usage limit you are first asked for a hand-off: write it whole, because the agent that continues may read only that.",
  },
  {
    word: "hand-off",
    says: "The text an agent leaves for the one that continues its conversation on another program: the goal, what is done, what is in progress, the decisions and why, the files that matter, the next step. Work passing between Tendies is not a hand-off you write: a tool does it (a start, a pull request taken or left).",
  },
  {
    word: "fork",
    says: "`garden.fork` starts a Tendy as a copy of your own conversation, on your program, once your turn ends: it begins knowing all you know. Fork to split work that needs your context; `garden.start` begins from a brief alone.",
  },
  {
    word: "Safety",
    says: "A check on each call a Tendy makes, by a reviewer the person sets up; it is off where none is set. A refused call answers with the reason. Do not retry it or route around it: say what was refused and why you needed it, and the person can allow it.",
  },
  {
    word: "machine",
    says: "A Tendy can run on a machine other than the person's. The person is not on your machine: give them a file with `files.give`, and for a server you run, open `tunnels.tunnel` and give them the address it answers, never a path or an address on your own machine.",
  },
  {
    word: "place",
    says: "Where a role works: a worktree of the garden's repository (its own branch, changes allowed), a plain folder, or a checkout it only reads, as a Gardener does. An edit in a reading checkout is refused: start a Tendy for the change.",
  },
  {
    word: "your folder",
    says: "Tend ships its own roles and toolkits and loads the person's beside them from one folder the person names in Settings. Tend's own stay general; a person's own flows, models and accounts live in that folder. `saving.where` answers where it is on this machine and how to check what you save there.",
  },
  {
    word: "database",
    says: "`databases.lease` builds a database for your worktree on your machine, in the background, and you are told when it is ready. `databases.held` reads how it stands, `databases.keep` holds it from the idle stop, and `databases.release` removes it with its data.",
  },
  {
    word: "tunnel",
    says: "`tunnels.tunnel` forwards a port of your machine to the person's computer and answers the address they can open. Use it whenever the person should see a server you run on another machine; close it with `tunnels.closeTunnel`.",
  },
  {
    word: "pull request",
    says: "A Tendy holds the pull requests it works on (`pr.held`, `pr.take`). When a Tendy ends another that holds one, the pull request is handed on to be fixed, unless it was left alone first with `pr.leave`.",
  },
]
