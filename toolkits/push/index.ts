import { branchRef, defineToolkit, parseBranch, parseCommitId, refused, type Answer, type Branch, type NameRefusal } from "tend"

const named = (refusal: NameRefusal): Answer => refused("invalid", `${JSON.stringify(refusal.text)} is no ${refusal.name}`)

const isRefusal = (parsed: string | NameRefusal): parsed is NameRefusal => typeof parsed !== "string"

const PREFIXED = /^(?:refs\/(?:heads\/|remotes\/[^/]+\/|[^/]+\/)|origin\/|heads\/)(.+)$/

const GITS_OWN = /^[A-Z_]+_HEAD$/

const notABranch = (branch: Branch): Answer | null => {
  if (GITS_OWN.test(branch)) return refused("invalid", `${branch} is a name git keeps for itself, not a branch: name the branch alone`)
  const bare = PREFIXED.exec(branch)?.[1]
  return bare === undefined ? null : refused("invalid", `${branch} names a ref, not a branch: name the branch alone, as ${bare}`)
}

const messageRefusal = (message: string): Answer | null => {
  if (message.trim() === "") return refused("invalid", "a squash needs a message: say what the one commit does")
  if (message.startsWith("-")) return refused("invalid", "a squash message may not start with -, which git would read as an option")
  return null
}

export default defineToolkit({
  id: "push",
  name: "Push",
  needs: "Carried by a role that works in a worktree of the garden's repository.",
  settings: [],
  secrets: [],
  tools: {
    push: {
      says: "Pushes your worktree's head to a branch: with lease (a commit) it replaces the branch only while the remote still holds that commit, and without one it only fast-forwards.",
      input: { branch: "string", lease: { type: "string", optional: true } },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const branch = parseBranch(input.branch)
        if (isRefusal(branch)) return named(branch)
        const lease = input.lease === undefined ? null : parseCommitId(input.lease)
        if (lease !== null && isRefusal(lease)) return named(lease)
        return tend.push({ to: branchRef(branch), lease })
      },
    },
    stand: {
      says: "Puts your worktree on the branch named; one no one has is made where your worktree stands, so the commits you already made come along. It pushes nothing: push.push that branch afterwards.",
      input: { branch: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const branch = parseBranch(input.branch)
        if (isRefusal(branch)) return named(branch)
        const notBranch = notABranch(branch)
        if (notBranch !== null) return notBranch
        if (tend.caller.who.kind !== "tendy") return refused("invalid", `a ${tend.caller.who.kind} holds no worktree: a Tendy stands its own on a branch`)
        return tend.moveWorktree(tend.caller.who.tendy, { kind: "make", branch }, "open")
      },
    },
    squash: {
      says: "Squashes your branch into one commit, with the message given, on the point where it left base as last fetched, and answers that commit; push it afterwards with push.push, its lease the head the branch had before the squash.",
      input: { base: "string", message: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const base = parseBranch(input.base)
        if (isRefusal(base)) return named(base)
        return messageRefusal(input.message) ?? tend.squash(base satisfies Branch, input.message)
      },
    },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
