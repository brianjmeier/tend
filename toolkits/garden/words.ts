import { CallName } from "tend";

export type Word = { readonly word: string; readonly says: string };

// shortcut: one file holds every word, shipped toolkits' own included; when a person's toolkit needs its own words, defineToolkit gains them.
export const WORDS: readonly Word[] = [
  {
    word: "Tend",
    says: "The app where one person directs agents. Each agent is a Tendy, and each Tendy has a garden: its own space for the Tendies it starts and what it shows the person. The person follows their work and answers their questions on the garden's board.",
  },
  {
    word: "Tendy",
    says: "An agent in Tend: one conversation, with a name, a role, a folder to work in and a board. You are one. `garden.peers` lists you, the Tendies beside you and those below you, each with its state, that state in words and the last result it left.",
  },
  {
    word: "garden",
    says: "What every Tendy has: its own space, where it puts the Tendies it starts and what it shows or explains to the person on its board. You have one and are its head, and you stand in the garden of the Tendy above you. Home is the root garden: every other grows inside it. `garden.start` with your own id as its parent grows your own garden; with the id of the garden you stand in it adds a peer there. Name a Tendy you start for its work, as the person calls the project or the piece of work: its garden goes by that name wherever the person reads it. A garden with no repository of its own is given one with `garden.chooseRepository`, except Home; changing one already chosen is the person's, on that garden's board. A garden's settings, such as the toolkits its roles carry, the board each role starts from and its Automations switch, are proposed with `settings.change` by its head or any Tendy above it, Home included, and applied when the person chooses Save on the proposal card.",
  },
  {
    word: "Gardener",
    says: "The role of the Tendy that heads a garden for the person. It is the person's way in to the work there, not its manager and not a messenger: it starts a Tendy for each piece of work and does none itself. Nothing of a Tendy's goes through it: `messages.mail` goes to the Tendy that needs the words, `messages.ask` goes from the Tendy that has the question to the person, and `messages.show` from the Tendy whose work it is.",
  },
  {
    word: "move",
    says: "A garden moving, with every Tendy in it, to grow in another garden: `garden.move` asks it. The person asks the same way, by dragging a garden onto another in the sidebar or with Grows in on its row, and may answer for either side. Placing a garden among those beside it is `garden.order`: nobody is asked.",
  },
  {
    word: "snooze",
    says: "A garden set aside until a time, with every Tendy in it: `garden.snooze` snoozes it until a preset, a moment or a new end, or wakes it with until awake. It waits in its machine's Backyard, keeps working a few turns at a time under the settings of where it grew, and what its Tendies ask the person reaches them when it wakes. At its time it goes back to its exact place. Until then the garden's own Tendy is not reminded of work it owes; the Tendies inside it are, as usual. Your call is a proposal the person answers; theirs acts at once.",
  },
  {
    word: "Backyard",
    says: "Where a machine's snoozed gardens wait, one per machine, under Home. Tend makes it with the first snooze and keeps it: no tool ends, moves, orders or snoozes it, and its role is the Home setting The Backyard's role. Nothing moves into it but by `garden.snooze`.",
  },
  {
    word: "board",
    says: "The primary visual surface the person looks at instead of reading chat. Every Tendy has one, and a garden's board also shows the Tendies in it with their standing and asks. Draw visual explanations, diagrams, ERDs, code walkthroughs, before/after comparisons, discussion branches, and live work status on your board with `board.note` by default — without waiting to be asked — and keep chat to 1 or 2 short pointer lines. `board.add` and `board.show` propose regions that should last beyond the work, which the person keeps or drops. The person's comment on a card, node, or page reaches you as mail from Tend: answer it with `board.reply`.",
  },
  {
    word: "[tend selection]",
    says: 'The cards the person picked on a board when they sent a message, listed under their words, one line each naming the card and the part of it they picked. A card on your own board is named plainly; one on another Tendy\'s board ends with "drawn by" and that Tendy\'s name. They mean "these": read those cards before you answer.',
  },
  {
    word: "kit",
    says: "Tend's composable OpenUI parts for `board.note` and `board.describe`: `Diagram` (with `Group`, `Node`, `Entity`, `TendyNode`, `Edge`, `Pin`), `Code`, `Compare`/`Side`, `Branches`/`Branch`, `Split`, `Stack`, `Tabs`, `Board`/`Column`, `Table`, `Chart`, `Graph`, `Explain`, `Reading`, `Meter`, `Badge`, and `Press`. Read the `visual-kit` skill or call `board.kit` for exact signatures and recipes.",
  },
  {
    word: "standing",
    says: "One line, 80 characters at most, that says where your work stands, set with `tendy.standing`. It shows with its age on every board above you: say it there, not in chat.",
  },
  {
    word: "result",
    says: "What a Tendy leaves when its work is finished: an outcome and a few words. It leaves it with `garden.leaveResult`, or, when its role holds a unit that owes one, with that unit's own call, such as `build.handIn`. The Tendy that started it is woken by it once; anyone reads its opening in `garden.peers` and all of it in `garden.result`.",
  },
  {
    word: "work",
    says: "Where a Tendy's work stands, its status in `garden.peers` and on every board above it: working (a turn runs; a quiet one still reads working, with how long), needs you (an ask of its own blocks on the person, or a proposal of its own waits for their answer), waits for something named (a free turn, the Tendies it started, its own background work, what a tool waits on for it, the time the person gave), waiting for an agent (no account can run it yet), Stalled (it owed a result, was reminded, and rested again), moving, interrupted by a restart, or idle. Idle is right only once your result is left or none is owed. While work is left, never end a turn unless you rest on a condition.",
  },
  {
    word: "condition",
    says: "Wait on what changes, never an estimate of when. Use waitsOn in `build-and-land.start` for tickets in a plan and `pr.waitFor` for a change that depends on other work. Rest only while something will wake you, such as an ask that blocks on the person, yours or one Tend raised in your name (such as for the yes a change needs), a proposal the person has not answered, a Tendy you started that still owes you its result, a peer’s result you requested with `garden.waitFor`, background work you run, what a tool waits on for you (such as a database or browser being made ready, a reply you asked for in Slack, what you said with `pr.waitFor` for a pull request you tend, a change of your garden on its way to land, or the next head to review), or a time the person gave. Fern waits for Moss to finish the export, and Moss waits for the person to choose where its button goes: only Moss needs the person, and meanwhile he can test which rows the export holds. So go on with all that does not need what you wait for. An arrow you draw between two steps makes nothing wait. When the person says to take it up later, propose `garden.snooze` of your garden until then; once they agree, you rest until it. A time you name alone is not a condition, and a listener wakes you but is not one either. When you owe a result and rest on no condition, Tend reminds you once, and resting again marks you Stalled. A call that answers queued names what it waits for in waitsFor: it waits, it was not refused.",
  },
  {
    word: "memory",
    says: "What gardens know, kept in the garden where it was learned and read by every Tendy, nearest its own garden first: what is near comes whole, what is far as one line. It is focus, not permission: Home reads every garden's. When a Tendy ends, what its garden knew is read from then on as part of the garden it stood in. Keep with `memory.keep`, read with `memory.recall`, and see who works on what with `memory.snapshot`.",
  },
  {
    word: "ask",
    says: "A question only the person can answer. With `messages.ask`, choose `blocks` when the work needs their answer. If you go ahead, choose `assumption` and say what you are doing meanwhile. When it belongs beside parts of your board, draw it there as an `Ask` in `board.note` instead: it is the same ask. The person sees it at the top of the board and answers it there or where it is drawn. A `lean` marks your recommendation. Their answer comes back as a message. Check what it changes in work you already did. A question the person must answer is always an ask, never left only in chat.",
  },
  {
    word: "look",
    says: "Something the person should see, with no question, shown with `messages.show`: when you finish something they should see, such as a demo, a pull request to check or a page of your board, show it there, never only in chat. Shown again under the same key, it changes in place. It waits until the person marks it seen or writes to you, you withdraw it, or you end, and nothing comes back to you. Tend shows one by itself when a Tendy nobody started leaves a result.",
  },
  {
    word: "mail",
    says: "Words from one Tendy to another, sent with `messages.mail`, never with your program's own messaging. The receiver is woken with them under \"Mail from\" and your name; nothing comes back unless it mails you. Tend's own notices (a comment on your page, a listener of yours) arrive the same way.",
  },
  {
    word: "brief",
    says: "The assignment you get when you start. It says what this work is for. Your role says how you work. When starting a Tendy with `garden.start`, begin its brief with the person's own words and preserve any point where they asked you to wait.",
  },
  {
    word: "role",
    says: "What a Tendy is for: a role fixes its tools, skills, listeners, board and folder. `garden.about` with \"you\" lists the roles you can start. A role can change in mid-conversation: by `tendy.takeRole` for yourself, `garden.changeRole` for a Tendy one level down, or the person. The Tendy keeps its conversation, its garden and the Tendies it started, is told who changed it, and starts its next turn with the new role's tools and skills, perhaps on another program. Nobody else is told: `garden.peers` shows the new role. Home's Tendy stays the Gardener.",
  },
  {
    word: "skill",
    says: "Instructions from your role or a toolkit. If you have a skill named `role`, read it before your first action. Your program lists the other skills. Their descriptions say when to read them. If your role has no program tools, Tend gives you the skills in full.",
  },
  {
    word: "toolkit",
    says: "A named set of tools with the listeners and board parts that go with them, such as `pr` or `databases`. A role picks its tools from toolkits, and a whole toolkit is added to a role in a garden's settings. Its head or any Tendy above it proposes this with `settings.change`, and the person chooses Save to apply it. For all gardens, Home can use `settings.carry` with one role id such as builder, or * for every role. One approval covers running and future Tendies. What a toolkit does is in its tools' descriptions. When you do not hold them, read them with `garden.source`: most toolkits are in `toolkits/`, and `defineToolkit` finds the rest. Never tell what a toolkit does from its name. If you cannot read it, say so.",
  },
  {
    word: "tool",
    says: "One thing you can do in Tend, named toolkit.tool, on Tend's MCP server. Its description says what it does and when; its refusal says why it did not run and what to do instead. When your work is stopped for want of a tool, tell the person which.",
  },
  {
    word: "listener",
    says: "Code that checks something on a schedule. It can show an alert on the board or mail you when you need to act. Roles and toolkits can supply listeners. A Builder can lock its tested listener for all Builders with `saving.lock` and one board approval. `tendy.listeners` only lists the ones you added with `tendy.listen`. All of them use Automations in the garden you stand in.",
  },
  {
    word: "Automations",
    says: "A switch that starts on in a new Home. Each garden inherits it unless changed. The garden you stand in controls your listeners. Your own switch controls the Tendies you start in your garden. The garden’s head or a Tendy above it proposes it with `settings.change`, and the person chooses Save to apply it. While it is off, no listener in that garden looks, so nothing wakes its Tendies but the person and mail. `tendy.listen` answers when it is off.",
  },
  {
    word: "settings",
    says: "What a garden or a machine is set to. Any setting is set by asking the Tendy that may propose it, which is the head of the garden or a Tendy above it, Home's Tendy for every garden, and for a machine's own settings, such as the person's folder, the head of any garden hosted on that machine. That Tendy proposes with `settings.change`, and the person chooses Save on the proposal card to apply the changes. A secret is typed by the person into `secrets.ask`. When a setting stands in your way and you cannot propose it, mail the Tendy heading that garden, or Home's Tendy, with what to set and why. Never tell the person to set it by hand.",
  },
  {
    word: "program",
    says: "A Tendy runs a model through a program such as Claude Code, Pi or OpenCode, using an account. A Tendy you start inherits the garden’s choices unless `garden.start` names a route. With `tendy.options` you can see those choices and any current issue. With `tendy.pick` you can switch a Tendy below you among approved choices. Propose a change to shared defaults with `settings.change`.",
  },
  {
    word: "fallback",
    says: "When an account runs out or signs out, Tend tries the other eligible accounts for the same model, even across programs. Each backup model uses that same account order. When no choice can continue or a program needs help, Tend alerts the person and the nearest Tendy above that can change the choice.",
  },
  {
    word: "fork",
    says: "`garden.fork` starts a Tendy as a copy of your own conversation, on your program, once your turn ends; it is not your program's own fork or subagent. Fork when the new Tendy needs what was said here; `garden.start` begins from a brief alone and costs less.",
  },
  {
    word: "Safety",
    says: "A check on each call a Tendy makes, by a reviewer the person sets up; it is off where none is set. A refused call answers with the reason. Do not retry it or route around it: say what was refused and why you needed it, and the person can allow it. A key, a token and a whole environment are secrets: read one variable by its name, never all of them. If a secret was printed anyway, say so at once, naming only the variable, so the person can replace it.",
  },
  {
    word: "machine",
    says: "A Tendy may run on another machine than the person's computer. `garden.machines` lists the linked machines and the repositories each holds. A garden stands on one machine for its life: one started on the wrong machine is ended with `garden.end` and started again on the right one with `garden.start`, its brief restated whole; only Home moves, and only the person moves it. Never hand the person a path or a localhost address of yours: give a file with `files.give`.",
  },
  {
    word: "folder",
    says: "Where you work, fixed by your role: a worktree of the garden's repository (your own branch, changes allowed), a plain folder, or a checkout you only read, as a Gardener does. An edit in a reading checkout is refused: start a Tendy for the change.",
  },
  {
    word: "person's folder",
    says: "The one folder, named in this machine's settings, from which Tend loads the person's own roles and toolkits beside the ones it ships. What is the person's own is saved there, never into Tend's. A role that holds `saving.where` learns from it where the folder is on this machine and how to check what it saves. A Tendy heading a garden on this machine, such as Home's, proposes the folder with `settings.change`, and the person chooses Save to apply it.",
  },
];

/** What a Tendy that does not hold the tool does instead, where Tend has another way. */
const INSTEAD: ReadonlyMap<string, string> = new Map([
  [
    "tendy.standing",
    "Tend shows by itself what it knows you wait for, such as the next commit to review. Say anything else in the last words of your turn.",
  ],
  [
    "messages.mail",
    "To answer mail, end your turn with the answer. Whoever wrote reads it in your conversation, and is not woken by it.",
  ],
  [
    "messages.show",
    "To show the person something, draw it on your board with `board.note`.",
  ],
]);

const orJoined = (items: readonly string[]): string =>
  items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;

const toolsIn = (says: string): readonly string[] => [
  ...new Set(
    [...says.matchAll(/`([^`\s]+)`/g)].flatMap(([, spelled]) => {
      const parsed = CallName.parse(spelled!);
      return parsed.kind === "refused" ? [] : [String(parsed.id)];
    }),
  ),
];

/** The word as a Tendy that holds these calls reads it: which tools it names that this Tendy lacks, and what it does instead. */
export const saidTo = (word: Word, holds: readonly string[]): string => {
  const lacks = toolsIn(word.says).filter((call) => !holds.includes(call));
  return lacks.length === 0
    ? word.says
    : `${word.says}\n\n${[
        `You do not hold ${orJoined(lacks.map((call) => `\`${call}\``))}.`,
        ...lacks.flatMap((call) => INSTEAD.get(call) ?? []),
      ].join(" ")}`;
};

export const wordsHeld = (calls: readonly string[]): readonly Word[] =>
  calls.includes("garden.about") ? WORDS : [];
