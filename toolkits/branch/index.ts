import {
  branchRef,
  decodeWith,
  defineToolkit,
  doneAll,
  parseBranch,
  parseCommitId,
  refused,
  text,
  union,
  type Answer,
  type Branch,
  type BranchAt,
  type NameRefusal,
} from "tend";

const named = (refusal: NameRefusal): Answer =>
  refused("invalid", `${JSON.stringify(refusal.text)} is no ${refusal.name}`);

const isRefusal = (parsed: string | NameRefusal): parsed is NameRefusal =>
  typeof parsed !== "string";

const PREFIXED =
  /^(?:refs\/(?:heads\/|remotes\/[^/]+\/|[^/]+\/)|origin\/|heads\/)(.+)$/;

const GITS_OWN = /^[A-Z_]+_HEAD$/;

const notABranch = (branch: Branch): Answer | null => {
  if (GITS_OWN.test(branch))
    return refused(
      "invalid",
      `${branch} is a name git keeps for itself, not a branch: name the branch alone`,
    );
  const bare = PREFIXED.exec(branch)?.[1];
  return bare === undefined
    ? null
    : refused(
        "invalid",
        `${branch} names a ref, not a branch: name the branch alone, as ${bare}`,
      );
};

type Lease =
  | { readonly kind: "fastForward" }
  | { readonly kind: "lease"; readonly commit: string }
  | {
      readonly kind: "rewrite";
      readonly commit: string;
      readonly head: string;
    };

const leaseCodec = union<Lease>({
  fastForward: {},
  lease: { commit: text },
  rewrite: { commit: text, head: text },
});

const branchAtOf = (branch: string, head: string): BranchAt | NameRefusal => {
  const named = parseBranch(branch);
  if (isRefusal(named)) return named;
  const commit = parseCommitId(head);
  return isRefusal(commit) ? commit : { branch: named, head: commit };
};

const messageRefusal = (message: string): Answer | null => {
  if (message.trim() === "")
    return refused(
      "invalid",
      "a squash needs a message: say what the one commit does",
    );
  if (message.startsWith("-"))
    return refused(
      "invalid",
      "a squash message may not start with -, which git would read as an option",
    );
  return null;
};

export default defineToolkit({
  id: "branch",
  name: "Branch",
  jobs: [],
  needs:
    "Carried by a role that works in a worktree of the garden's repository.",
  settings: [],
  secrets: [],
  tools: {
    push: {
      says: 'Pushes your worktree\'s head to a branch. lease { kind: "fastForward" } only fast-forwards it, or makes it when the remote has no such branch; { kind: "lease", commit } replaces it only while the remote still holds that commit. { kind: "rewrite", commit, head } also requires your branch to still stand at head.',
      input: {
        branch: "string",
        lease: {
          type: "schema",
          schema: leaseCodec.schema,
          description:
            '{ kind: "fastForward" }, { kind: "lease", commit } or { kind: "rewrite", commit, head }',
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const branch = parseBranch(input.branch);
        if (isRefusal(branch)) return named(branch);
        const decoded = decodeWith(leaseCodec, input.lease);
        if (decoded.kind === "refused")
          return refused("invalid", `invalid push lease: ${decoded.why}`);
        const to = branchRef(branch);
        if (decoded.value.kind === "fastForward")
          return tend.push({ to, lease: null });
        const lease = parseCommitId(decoded.value.commit);
        if (isRefusal(lease)) return named(lease);
        if (decoded.value.kind === "lease") return tend.push({ to, lease });
        const head = parseCommitId(decoded.value.head);
        if (isRefusal(head)) return named(head);
        const sent = await tend.push({ to, lease, standing: { branch, head } });
        return sent.kind === "done" ? doneAll({ ...sent.done, head }) : sent;
      },
    },
    stand: {
      says: "Puts your worktree on the branch named; one no one has is made where your worktree stands, so the commits you already made come along. It pushes nothing: branch.push that branch afterwards.",
      input: { branch: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const branch = parseBranch(input.branch);
        if (isRefusal(branch)) return named(branch);
        const notBranch = notABranch(branch);
        if (notBranch !== null) return notBranch;
        if (tend.caller.who.kind !== "tendy")
          return refused(
            "invalid",
            `a ${tend.caller.who.kind} holds no worktree: a Tendy stands its own on a branch`,
          );
        return tend.moveWorktree(
          tend.caller.who.tendy,
          { kind: "make", branch },
          "open",
        );
      },
    },
    rebase: {
      says: "Rebases your branch onto base as the remote has it now, and answers the commit your branch then stands at; branch and head name the branch your worktree stands on and the commit it stands at now; push afterwards with branch.push, its lease that head. Refused, changing nothing, when your worktree stands on another branch or at another commit, while your worktree has uncommitted changes, and when the rebase conflicts: then the answer names the conflicting files, the rebase is undone, and you rebase with git and resolve them yourself.",
      input: { base: "string", branch: "string", head: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const base = parseBranch(input.base);
        if (isRefusal(base)) return named(base);
        const standing = branchAtOf(input.branch, input.head);
        if (!("head" in standing)) return named(standing);
        return tend.rebase(base satisfies Branch, standing);
      },
    },
    squash: {
      says: "Squashes your branch into one commit, with the message given, on the point where it left base as last fetched, and answers that commit; branch and head name the branch your worktree stands on and the commit it stands at now; push afterwards with branch.push, its lease that head. Refused, changing nothing, when your worktree stands on another branch or at another commit.",
      input: {
        base: "string",
        message: "string",
        branch: "string",
        head: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const base = parseBranch(input.base);
        if (isRefusal(base)) return named(base);
        const standing = branchAtOf(input.branch, input.head);
        if (!("head" in standing)) return named(standing);
        return (
          messageRefusal(input.message) ??
          tend.squash(base satisfies Branch, input.message, standing)
        );
      },
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
