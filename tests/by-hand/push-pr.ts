import { tmpdir } from "node:os";

import {
  CallName,
  runTool,
  tendyCaller,
  type Tool,
  type Answer,
  type Host,
  type Json,
  type Opening,
  type RosterEntry,
  type SettingValue,
  type Store,
  type World,
  type Written,
} from "tend";

import { gitReach } from "../../apps/daemon/src/git-reach";
import { worktreeActs } from "../../apps/daemon/src/worktrees/acts";
import {
  faultWords,
  worktrees,
  type CheckedOut,
  type GaveUp,
} from "../../apps/daemon/src/worktrees/index";
import { BuildId, RoleId, TendyId } from "../../packages/protocol/src/index";
import {
  parseRemote,
  type Remote,
  type Worktree,
} from "../../packages/repo/src/index";
import { GITHUB } from "../../packages/world/src/github";
import { gitRepo } from "../../packages/repo/src/real";
import {
  FROM_UNKNOWN,
  localMachine,
  parseBranch,
  thrownWords,
  type Branch,
  type Command,
} from "../../packages/world/src/index";
import { realWorld } from "../../packages/world/src/real";
import github from "../../toolkits/github/index";
import pr from "../../toolkits/pr/index";
import branch from "../../toolkits/branch/index";

const USAGE = `usage: bun tests/by-hand/push-pr.ts <remote> <owner> <repo> <base> <branch>, on a machine signed in to GitHub with gh auth login
  remote  the repository's address as git takes it (ssh: git finds no stored https credential)
  owner   the GitHub repository's owner
  repo    the GitHub repository's name
  base    the branch the pull request is opened into
  branch  a scratch branch name that does not exist on the remote yet`;

const GRAPHQL = "https://api.github.com/graphql";

const IDENTITY = [
  ["GIT_AUTHOR_NAME", "Tend check"],
  ["GIT_AUTHOR_EMAIL", "tend-check@example.invalid"],
  ["GIT_COMMITTER_NAME", "Tend check"],
  ["GIT_COMMITTER_EMAIL", "tend-check@example.invalid"],
] as const;

const OWN_GIT_ENV = [
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_TERMINAL_PROMPT", "0"],
] as const;

const OWN_GIT_SWITCHES = [
  "core.hooksPath=/dev/null",
  "core.sshCommand=ssh",
  "core.askPass=",
  "credential.helper=",
  "commit.gpgSign=false",
  "push.gpgSign=false",
];

type Given = {
  readonly remote: Remote;
  readonly owner: string;
  readonly repo: string;
  readonly base: Branch;
  readonly branch: Branch;
};

type Sent = {
  readonly method: string;
  readonly url: string;
  readonly status: string;
};

type Line = {
  readonly what: string;
  readonly expected: string;
  readonly got: string;
  readonly matched: boolean;
};

type Exit = Awaited<ReturnType<World["processes"]["run"]>>["exit"];

const exitWords = (exit: Exit): string => {
  if (exit.kind === "code") return `exit ${exit.code}`;
  if (exit.kind === "signal") return `signal ${exit.signal}`;
  return `did not start: ${exit.why}`;
};

const watched = (world: World, sent: Sent[]): World => ({
  ...world,
  processes: {
    ...world.processes,
    run: async (cmd, signal) => {
      const output = await world.processes.run(cmd, signal);
      console.log(
        `  ran ${[cmd.program, ...cmd.args].join(" ")}: ${exitWords(output.exit)}`,
      );
      return output;
    },
  },
  http: {
    ...world.http,
    send: async (request, signal) => {
      const answer = await world.http.send(request, signal);
      const status =
        answer.kind === "response" ? `${answer.status}` : answer.kind;
      sent.push({ method: request.method, url: request.url, status });
      console.log(`  sent ${request.method} ${request.url}: ${status}`);
      return answer;
    },
  },
});

const memoryStore = (): Store => {
  const values = new Map<string, Json>();
  const written: Written = { kind: "written" };
  return {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value) => {
      values.set(key, value);
      return written;
    },
    remove: async (key) => {
      values.delete(key);
      return written;
    },
    keys: async () => [...values.keys()].sort(),
    update: async (key, change) => {
      const next = change(values.get(key) ?? null);
      if (next === null) values.delete(key);
      else values.set(key, next);
      return written;
    },
    transact: async (change) => {
      for (const [key, next] of change({
        get: (key) => values.get(key) ?? null,
        keys: () => [...values.keys()].sort(),
      })) {
        if (next === null) values.delete(key);
        else values.set(key, next);
      }
      return written;
    },
  };
};

const absent = (verb: string) => (): never => {
  throw new Error(`the host of this check does not answer ${verb}`);
};

const hostFor = (
  entry: RosterEntry,
  acts: ReturnType<typeof worktreeActs>,
): Host => {
  const declared = [...pr.settings, ...github.settings].map(
    (setting) =>
      [
        setting.id as string,
        { chosen: null, default: setting.default },
      ] as const,
  );
  const settings = new Map<string, SettingValue>(declared);
  return {
    call: absent("call"),
    computer: {
      allowApp: absent("allowApp"),
      freeKeyboard: absent("freeKeyboard"),
      overlayTendy: absent("overlayTendy"),
    },
    lastWrote: absent("lastWrote"),
    pressable: absent("pressable"),
    supervises: absent("supervises"),
    onMachine: absent("onMachine"),
    proxied: absent("proxied"),
    fetched: absent("fetched"),
    give: absent("give"),
    comment: absent("comment"),
    run: absent("run"),
    keptCommand: absent("keptCommand"),
    fetch: absent("fetch"),
    start: absent("start"),
    fork: absent("fork"),
    changeRole: absent("changeRole"),
    end: absent("end"),
    takeRole: absent("takeRole"),
    leaveResult: absent("leaveResult"),
    resultOf: absent("resultOf"),
    above: absent("above"),
    proposeName: absent("proposeName"),
    stand: absent("stand"),
    compact: absent("compact"),
    rename: absent("rename"),
    repositories: absent("repositories"),
    chooseRepository: absent("chooseRepository"),
    proposeDeletion: absent("proposeDeletion"),
    archived: absent("archived"),
    ask: absent("ask"),
    revise: absent("revise"),
    show: absent("show"),
    trouble: absent("trouble"),
    offer: absent("offer"),
    offered: absent("offered"),
    withdraw: absent("withdraw"),
    close: absent("close"),
    mail: absent("mail"),
    assign: absent("assign"),
    settled: absent("settled"),
    promise: absent("promise"),
    unpromise: absent("unpromise"),
    fyi: absent("fyi"),
    unfyi: absent("unfyi"),
    draw: absent("draw"),
    page: absent("page"),
    propose: absent("propose"),
    describe: absent("describe"),
    erase: absent("erase"),
    place: absent("place"),
    exportBoard: absent("exportBoard"),
    described: absent("described"),
    noteFacts: absent("noteFacts"),
    reply: absent("reply"),
    resolve: absent("resolve"),
    threads: absent("threads"),
    board: absent("board"),
    sources: absent("sources"),
    code: absent("code"),
    listen: absent("listen"),
    unlisten: absent("unlisten"),
    listeners: absent("listeners"),
    push: async (tend, by, push) => acts.push(by, push, tend.signal),
    land: absent("land"),
    squash: async (tend, by, base, message, standing) =>
      acts.squash(by, base, message, standing, tend.signal),
    rebase: async (tend, by, base, standing) =>
      acts.rebase(by, base, standing, tend.signal),
    worktree: absent("worktree"),
    moveWorktree: absent("moveWorktree"),
    moveReading: absent("moveReading"),
    readingOf: absent("readingOf"),
    step: absent("step"),
    setting: (_tend, id) => settings.get(id) ?? null,
    items: () => [],
    roster: () => ({ entries: [entry] }),
    startable: () => [],
    opensRole: () => false,
    covered: absent("covered"),
    told: absent("told"),
    refused: absent("refused"),
    calls: absent("calls"),
    troubles: absent("troubles"),
    openAsks: absent("openAsks"),
    linked: absent("linked"),
    troubleOpen: absent("troubleOpen"),
  };
};

const answerWords = (answer: Answer): string => {
  if (answer.kind === "refused")
    return `refused ${answer.refusal.kind.kind}: ${answer.refusal.why}`;
  if (answer.kind === "queued")
    return `queued on ${answer.condition.on.kind}: ${answer.condition.waitsFor}`;
  return `done ${JSON.stringify(answer.done)}`;
};

const field = (answer: Answer, name: string): Json | undefined =>
  answer.kind === "done" ? answer.done[name] : undefined;

const factsOf = (answer: Answer): { readonly [name: string]: Json } => {
  const facts = field(answer, "facts");
  return typeof facts === "object" && facts !== null && !Array.isArray(facts)
    ? (facts as { readonly [name: string]: Json })
    : {};
};

const checkedOutWords = (checked: CheckedOut): string => {
  if (checked.kind === "checked-out")
    return `checked out at ${checked.worktree.at}`;
  if (checked.kind === "branch-held") return `held by ${checked.by}`;
  return faultWords(checked);
};

const gaveUpWords = (gave: GaveUp): string => {
  if (gave.kind === "archived") return `its commits kept at ${gave.ref}`;
  if (gave.kind === "failed") return gave.why;
  return gave.kind;
};

const check = async (given: Given): Promise<number> => {
  const sent: Sent[] = [];
  const world = watched(realWorld(), sent);
  const tmp = `${tmpdir()}/push-pr-check-${process.pid}`;
  const reach = gitReach(world.env);
  const repo = gitRepo(
    world,
    `${tmp}/repos`,
    () => reach,
    GITHUB,
    "the bench machine",
  );
  const kept = worktrees(repo, world.files, `${tmp}/worktrees`, {
    bytes: 100_000_000,
    entries: 1_000_000,
  });
  if ("kind" in kept) {
    console.log(`the worktrees cannot live under ${tmp}: ${kept.why}`);
    return 1;
  }
  const owner = TendyId.spelled(`push-pr-check-${process.pid}`);
  const at = `${tmp}/worktrees/${owner}`;
  const entry: RosterEntry = {
    id: owner,
    name: "push pr check",
    role: RoleId.spelled("push-pr-check"),
    parent: null,
    machine: localMachine(),
    worktree: at,
    state: { kind: "idle" },
    helping: null,
    reach: "all",
    kept: { kind: "none" },
    turns: 0,
    result: null,
    runsOn: null,
    snooze: { kind: "awake" },
    owing: "nothing",
    generation: 0,
    stall: null,
  };
  const acts = worktreeActs(
    { get: (id) => (id === owner ? entry : null) },
    repo,
  );
  const host = hostFor(entry, acts);
  const opening = (toolkit: Opening["toolkit"], store: Store): Opening => ({
    host,
    caller: tendyCaller(entry),
    madeBy: { kind: "caller" },
    machine: entry.machine,
    build: BuildId.spelled("by-hand.1"),
    builtFrom: FROM_UNKNOWN,
    world,
    folders: `${tmp}/toolkits`,
    store,
    toolkit,
  });
  const pushing = opening(branch.id, memoryStore());
  const asking = opening(pr.id, memoryStore());
  const pushCall = (
    name: "push" | "squash",
    tool: Tool,
    input: Json,
  ): Promise<Answer> =>
    runTool(pushing, CallName.spelled(`push.${name}`), tool, input);
  const prCall = (name: string, tool: Tool, input: Json): Promise<Answer> =>
    runTool(asking, CallName.spelled(`pr.${name}`), tool, input);

  const lines: Line[] = [];
  const cleaned: Line[] = [];
  const mark = (
    into: Line[],
    what: string,
    expected: string,
    got: string,
    matched: boolean,
  ): boolean => {
    into.push({ what, expected, got, matched });
    console.log(
      `${matched ? "matched" : "DID NOT MATCH"}: ${what}\n  expected ${expected}\n  got ${got}`,
    );
    return matched;
  };
  const step = (
    what: string,
    expected: string,
    got: string,
    matched: boolean,
  ): boolean => mark(lines, what, expected, got, matched);

  const ownGit = async (
    cwd: string,
    args: readonly string[],
  ): Promise<{
    readonly ok: boolean;
    readonly out: string;
    readonly err: string;
  }> => {
    const cmd: Command = {
      program: "git",
      args: [
        "--no-pager",
        ...OWN_GIT_SWITCHES.flatMap((one) => ["-c", one]),
        ...args,
      ],
      cwd,
      env: [...reach, ...OWN_GIT_ENV, ...IDENTITY],
      stdin: new Uint8Array(),
    };
    const output = await world.processes.run(cmd, null);
    const decoder = new TextDecoder();
    return {
      ok: output.exit.kind === "code" && output.exit.code === 0,
      out: decoder.decode(output.stdout).trim(),
      err: decoder.decode(output.stderr).trim(),
    };
  };
  const onRemote = async (): Promise<string> => {
    const listed = await ownGit(tmp, [
      "ls-remote",
      "--",
      given.remote,
      `refs/heads/${given.branch}`,
    ]);
    if (!listed.ok) return `ls-remote failed: ${listed.err}`;
    return listed.out === "" ? "nothing" : (listed.out.split("\t")[0] ?? "");
  };
  const commitFile = async (name: string): Promise<string | null> => {
    await world.files.writeAtomic(
      `${at}/${name}`,
      new TextEncoder().encode(
        `Written by the rebuild's push and pr proof run, ${name}.\n`,
      ),
    );
    const added = await ownGit(at, ["add", "--", name]);
    const committed = added.ok
      ? await ownGit(at, [
          "commit",
          "--quiet",
          "-m",
          `Scratch: ${name} of a proof run`,
        ])
      : added;
    const head = committed.ok
      ? await ownGit(at, ["rev-parse", "HEAD"])
      : committed;
    return head.ok ? head.out : null;
  };
  const writesSince = (from: number): string =>
    sent
      .slice(from)
      .filter((one) => one.url !== GRAPHQL)
      .map((one) => `${one.method} ${one.url}`)
      .join(", ");

  const state: {
    mayHoldBranch: boolean;
    worktree: Worktree | null;
    number: number | null;
    closed: boolean;
  } = { mayHoldBranch: false, worktree: null, number: null, closed: false };
  const ref = (): {
    readonly owner: string;
    readonly repo: string;
    readonly number: number;
  } => ({ owner: given.owner, repo: given.repo, number: state.number ?? 0 });
  const viewed = async (): Promise<{ readonly [name: string]: Json }> =>
    factsOf(await prCall("view", pr.tools.view, ref()));

  const sequence = async (): Promise<void> => {
    await world.files.createDirAll(tmp);
    const before = await onRemote();
    if (
      !step(
        "the remote has no scratch branch yet",
        `refs/heads/${given.branch} absent`,
        before,
        before === "nothing",
      )
    )
      return;
    console.log(
      `checking out ${given.branch} for ${owner}: a full fetch of ${given.remote} starts now`,
    );
    const checked = await kept.checkout(
      owner,
      { remote: given.remote, branch: given.branch, from: "kept-or-default" },
      null,
    );
    if (checked.kind === "checked-out") state.worktree = checked.worktree;
    if (
      !step(
        "1. check out the scratch branch from the remote",
        `checked out at ${at}`,
        checkedOutWords(checked),
        checked.kind === "checked-out" && checked.worktree.at === at,
      )
    )
      return;

    const first = await commitFile("first.txt");
    if (
      !step(
        "2. commit one file in the worktree (first)",
        "a commit",
        first ?? "no commit",
        first !== null,
      ) ||
      first === null
    )
      return;

    state.mayHoldBranch = true;
    const pushed = await pushCall("push", branch.tools.push, {
      branch: given.branch,
      lease: { kind: "fastForward" },
    });
    if (
      !step(
        "3. branch.push { branch, lease: fastForward }",
        `done pushed refs/heads/${given.branch}`,
        answerWords(pushed),
        field(pushed, "pushed") === `refs/heads/${given.branch}`,
      )
    )
      return;
    const afterFirst = await onRemote();
    if (
      !step(
        "3. the remote holds the branch at first",
        first,
        afterFirst,
        afterFirst === first,
      )
    )
      return;

    const second = await commitFile("second.txt");
    if (
      !step(
        "4. commit a second file",
        "a commit",
        second ?? "no commit",
        second !== null,
      )
    )
      return;
    const squashed = await pushCall("squash", branch.tools.squash, {
      base: given.base,
      message: "Scratch: the proof run's one commit",
      branch: given.branch,
      head: second,
    });
    const commit = field(squashed, "squashed");
    if (
      !step(
        "4. branch.squash { base, message, branch, head }",
        "done squashed <a commit>",
        answerWords(squashed),
        typeof commit === "string",
      )
    )
      return;
    const head = await ownGit(at, ["rev-parse", "HEAD"]);
    const past = await ownGit(at, [
      "rev-list",
      "--count",
      "HEAD",
      "--not",
      `refs/remotes/origin/${given.base}`,
    ]);
    if (
      !step(
        "4. the worktree's branch is the squashed commit, one past where it left base",
        `HEAD ${String(commit)}, 1 commit past ${given.base}`,
        `HEAD ${head.out}, ${past.out} past ${given.base}`,
        head.out === commit && past.out === "1",
      )
    )
      return;

    const unleased = await pushCall("push", branch.tools.push, {
      branch: given.branch,
      lease: { kind: "fastForward" },
    });
    const unleasedWhy = unleased.kind === "refused" ? unleased.refusal.why : "";
    if (
      !step(
        "5. branch.push { branch, lease: fastForward }",
        "refused invalid: … was rejected: …",
        answerWords(unleased),
        unleased.kind === "refused" &&
          unleased.refusal.kind.kind === "invalid" &&
          unleasedWhy.includes("was rejected"),
      )
    )
      return;
    const leased = await pushCall("push", branch.tools.push, {
      branch: given.branch,
      lease: { kind: "lease", commit: first },
    });
    if (
      !step(
        "5. branch.push { branch, lease: { kind: lease, commit: first } }",
        `done pushed refs/heads/${given.branch}`,
        answerWords(leased),
        field(leased, "pushed") === `refs/heads/${given.branch}`,
      )
    )
      return;
    const afterLease = await onRemote();
    if (
      !step(
        "5. the remote holds the squashed commit",
        String(commit),
        afterLease,
        afterLease === commit,
      )
    )
      return;
    const stale = await pushCall("push", branch.tools.push, {
      branch: given.branch,
      lease: { kind: "lease", commit: first },
    });
    if (
      !step(
        "5. branch.push { branch, lease: { kind: lease, commit: first } } again, the lease stale and the remote already at the head",
        `done pushed refs/heads/${given.branch}`,
        answerWords(stale),
        field(stale, "pushed") === `refs/heads/${given.branch}`,
      )
    )
      return;
    const afterStale = await onRemote();
    if (
      !step(
        "5. the remote still holds the squashed commit",
        String(commit),
        afterStale,
        afterStale === commit,
      )
    )
      return;

    const opened = await prCall("open", pr.tools.open, {
      owner: given.owner,
      repo: given.repo,
      head: given.branch,
      base: given.base,
      title: `Scratch: proof run of the rebuild's pr tool (${given.branch})`,
      body: "A program opened this pull request to prove the rebuild's pr tool against GitHub, and closes it again within a minute. Nobody needs to act on it.",
    });
    const number = field(opened, "number");
    if (typeof number === "number") state.number = number;
    if (
      !step(
        "6. pr.open",
        "done with a number",
        answerWords(opened),
        typeof number === "number",
      )
    )
      return;

    const shown = await viewed();
    if (
      !step(
        "7. pr.view",
        `open, a draft, head ${given.branch}`,
        `${String(shown.state)}, draft ${String(shown.draft)}, head ${String(shown.headRef)}`,
        shown.state === "open" &&
          shown.draft === true &&
          shown.headRef === given.branch,
      )
    )
      return;

    const replied = await prCall("reply", pr.tools.reply, {
      ...ref(),
      replies: [
        {
          outcome: "comment",
          body: "Scratch: a plain comment from the proof run.",
        },
      ],
    });
    if (
      !step(
        "8. pr.reply with one plain comment",
        "done posted 1 of 1",
        answerWords(replied),
        field(replied, "posted") === 1 && field(replied, "of") === 1,
      )
    )
      return;

    const issueComments = `https://api.github.com/repos/${encodeURIComponent(given.owner)}/${encodeURIComponent(given.repo)}/issues`;
    const firstMark = sent.length;
    const started = await prCall("progress", pr.tools.progress, {
      ...ref(),
      line: "The proof run is under way.",
    });
    const startedWrites = writesSince(firstMark);
    if (
      !step(
        "9. pr.progress, a first line",
        `done, one POST ${issueComments}/${state.number}/comments`,
        `${answerWords(started)}; sent ${startedWrites}`,
        field(started, "ended") === false &&
          startedWrites === `POST ${issueComments}/${state.number}/comments`,
      )
    )
      return;
    const secondMark = sent.length;
    const again = await prCall("progress", pr.tools.progress, {
      ...ref(),
      line: "The proof run's second line.",
    });
    const againWrites = writesSince(secondMark);
    const edited =
      againWrites.startsWith(`PATCH ${issueComments}/comments/`) &&
      !againWrites.includes(",");
    if (
      !step(
        "9. pr.progress, a second line edits the same comment",
        `done on the same comment, one PATCH ${issueComments}/comments/<id>`,
        `${answerWords(again)}; sent ${againWrites}`,
        edited && field(again, "comment") === field(started, "comment"),
      )
    )
      return;
    const endMark = sent.length;
    const ended = await prCall("progress", pr.tools.progress, {
      ...ref(),
      line: "The proof run's last line.",
      ended: "the proof run is done",
    });
    const endedWrites = writesSince(endMark);
    if (
      !step(
        "9. pr.progress ended",
        "done ended true, one PATCH of the same comment",
        `${answerWords(ended)}; sent ${endedWrites}`,
        field(ended, "ended") === true && endedWrites === againWrites,
      )
    )
      return;

    const renamed = `Scratch: proof run of the rebuild's pr tool, renamed (${given.branch})`;
    const titled = await prCall("edit", pr.tools.edit, {
      ...ref(),
      title: renamed,
    });
    if (
      !step(
        "10. pr.edit { title }",
        'done changed ["title"]',
        answerWords(titled),
        JSON.stringify(field(titled, "changed")) === '["title"]',
      )
    )
      return;
    const retitled = await viewed();
    if (
      !step(
        "10. pr.view shows the new title",
        renamed,
        String(retitled.title),
        retitled.title === renamed,
      )
    )
      return;

    const drafted = await prCall("draft", pr.tools.draft, {
      ...ref(),
      blockedBy: "",
    });
    if (
      !step(
        "11. pr.draft on a draft",
        "done sent false",
        answerWords(drafted),
        field(drafted, "sent") === false,
      )
    )
      return;

    const closing = await prCall("close", pr.tools.close, {
      ...ref(),
      comment: "Scratch: closed by the proof run.",
    });
    if (field(closing, "closed") === true) state.closed = true;
    if (
      !step(
        "12. pr.close { comment }",
        "done closed true with its comment",
        answerWords(closing),
        field(closing, "closed") === true &&
          typeof field(closing, "comment") === "string",
      )
    )
      return;
    const last = await viewed();
    step(
      "12. pr.view shows it closed",
      "closed",
      String(last.state),
      last.state === "closed",
    );
  };

  const cleanUp = async (
    what: string,
    expected: string,
    work: () => Promise<{ readonly got: string; readonly worked: boolean }>,
  ): Promise<void> => {
    console.log(`clean-up: ${what}`);
    const result = await work().catch((error: unknown) => ({
      got: `threw: ${thrownWords(error)}`,
      worked: false,
    }));
    mark(cleaned, `clean-up: ${what}`, expected, result.got, result.worked);
  };

  try {
    await sequence().catch((error: unknown) => {
      step(
        "the sequence ran to its end",
        "no throw",
        `threw: ${thrownWords(error)}`,
        false,
      );
    });
  } finally {
    if (state.number !== null && !state.closed) {
      await cleanUp(
        `close #${state.number} with pr.close`,
        "done closed true",
        async () => {
          const closing = await prCall("close", pr.tools.close, {
            ...ref(),
            comment: "Scratch: closed by the proof run's clean-up.",
          });
          return {
            got: answerWords(closing),
            worked: field(closing, "closed") === true,
          };
        },
      );
    }
    const worktree = state.worktree;
    if (worktree !== null) {
      await cleanUp(
        `give up the worktree at ${worktree.at}`,
        "removed, its unpushed commits kept in the clone first",
        async () => {
          const gave = await kept.giveUp(worktree, "refuse", null, () => true);
          return {
            got: gaveUpWords(gave),
            worked: gave.kind !== "failed",
          };
        },
      );
    }
    if (state.mayHoldBranch) {
      await cleanUp(
        `delete refs/heads/${given.branch} on the remote`,
        "the remote holds no such branch",
        async () => {
          const held = await onRemote();
          if (held === "nothing")
            return { got: "the remote held no such branch", worked: true };
          const empty = `${tmp}/to-delete-from`;
          const made = await ownGit(tmp, ["init", "--quiet", "--", empty]);
          const deleted = made.ok
            ? await ownGit(empty, [
                "push",
                "--porcelain",
                "--no-verify",
                "--",
                given.remote,
                `:refs/heads/${given.branch}`,
              ])
            : made;
          const left = await onRemote();
          return {
            got: deleted.ok
              ? `deleted; the remote holds ${left}`
              : `not deleted: ${deleted.err}`,
            worked: deleted.ok && left === "nothing",
          };
        },
      );
    }
    await cleanUp(`remove ${tmp}`, "missing", async () => {
      await world.files.remove(tmp);
      const left = await world.files.kind(tmp);
      return { got: left.kind, worked: left.kind === "missing" };
    });
  }

  console.log("\nsteps:");
  for (const line of [...lines, ...cleaned])
    console.log(
      `${line.matched ? "ok  " : "FAIL"} ${line.what} | expected ${line.expected} | got ${line.got}`,
    );
  return lines.length > 0 &&
    [...lines, ...cleaned].every((line) => line.matched) &&
    lines.at(-1)?.what === "12. pr.view shows it closed"
    ? 0
    : 1;
};

const givenOf = (args: readonly string[]): Given | string => {
  const [remoteText, owner, repo, baseText, branchText] = args;
  if (
    args.length !== 5 ||
    remoteText === undefined ||
    owner === undefined ||
    repo === undefined ||
    baseText === undefined ||
    branchText === undefined
  )
    return `five arguments are needed, ${args.length} were given`;
  const remote = parseRemote(remoteText);
  if (typeof remote !== "string")
    return `${remoteText} is no remote git can be handed`;
  const base = parseBranch(baseText);
  if (typeof base !== "string") return `${baseText} is no branch name`;
  const branch = parseBranch(branchText);
  if (typeof branch !== "string") return `${branchText} is no branch name`;
  if (owner.trim() === "" || repo.trim() === "")
    return "the owner and the repository cannot be empty";
  if (base === branch) return "the scratch branch cannot be the base";
  return { remote, owner, repo, base, branch };
};

if (import.meta.main) {
  const given = givenOf(process.argv.slice(2));
  if (typeof given === "string") {
    console.error(`${given}\n${USAGE}`);
    process.exit(2);
  }
  process.exit(await check(given));
}
