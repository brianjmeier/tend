import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { local } from "tend";
import { pi } from "tend/agents";
import { createWorkflowExecution, createWorkflowProfile, type WorkflowProfile } from "../../../examples/stations/brian/lib/workflow-profile";
import type { WorkflowMachineAuthoring } from "../../../examples/stations/brian/lib/workflow-machine-authoring";
import { realStationIo, type StationIo } from "../../../examples/stations/brian/lib/station-io";
import { routedGitHubRunner } from "../../../examples/stations/brian/lib/github-requests";
import { cautiousGitHubRunner, createGitHubCommandService, GITHUB_CONCURRENCY } from "../../../examples/stations/brian/lib/github-service";
import { createGitHubTelemetry } from "../../../examples/stations/brian/lib/github-telemetry";
import type { ManagedCommandOptions, ManagedCommandResult, ManagedCommandRunner } from "../../../examples/stations/brian/lib/managed-command";
import type { ManagedRepositories } from "../../../examples/stations/brian/lib/managed-repositories";
import { acceptanceTerminal } from "../../../tests/acceptance/terminal";
import { runOwnedGit } from "./owned-git";
import { createPrivateRendererFetch } from "./private-renderer-fetch";

const root = process.env.TEND_RULES_LAB_ROOT!;
const piProgram = `${root}/program/${existsSync(`${root}/program/scripted-pi-response.json`) ? "scripted-pi" : "fake-pi"}`;
const environment = process.env;
const repository = `${root}/origins/fixture-repo.git`;
const catalog: ManagedRepositories = Object.freeze({ "fixture-repo": { origin: `file://${repository}`, defaultBranch: "main" }, "monorepo": { origin: `file://${repository}`, defaultBranch: "main" } });
const realIo = realStationIo(environment);
const io: StationIo = { ...realIo, fetch: createPrivateRendererFetch(environment.TEND_RULES_LAB_PORT!, realIo.fetch) };
const inside = (path: string): boolean => {
  const rel = relative(root, resolve(path));
  return rel !== ".." && !rel.startsWith("../") && !isAbsolute(rel);
};
const failed = (why: string): ManagedCommandResult => ({ exitCode: 1, stdout: "", stderr: why });
const success = (data: unknown): ManagedCommandResult => ({ exitCode: 0, stdout: JSON.stringify(data), stderr: "" });
const factsPath = `${root}/external/github.json`;
const ticketPath = `${root}/external/linear.json`;
const runGit = (args: readonly string[], options?: ManagedCommandOptions): Promise<ManagedCommandResult> => runOwnedGit(root, args, options);
const cursorOf = (value: string | undefined, total: number, fallback: number): number => {
  if (value === undefined || value === "") return fallback;
  if (!/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > total) throw new Error("The fictional GitHub cursor is outside its connection.");
  return Number(value);
};
const firstPage = <T>(nodes: T[], after: string | undefined, size: number) => {
  const start = cursorOf(after, nodes.length, 0), end = Math.min(nodes.length, start + size);
  return { pageInfo: { hasNextPage: end < nodes.length, endCursor: String(end) }, nodes: nodes.slice(start, end) };
};
const lastPage = <T>(nodes: T[], before: string | undefined, size: number) => {
  const end = cursorOf(before, nodes.length, nodes.length), start = Math.max(0, end - size);
  return { pageInfo: { hasPreviousPage: start > 0, startCursor: String(start) }, nodes: nodes.slice(start, end) };
};
const listedPull = (pull: any): any => ({ ...pull,
  comments: lastPage(pull.comments.nodes, undefined, 100), reviewRequestEvents: lastPage(pull.reviewRequestEvents.nodes, undefined, 100),
  reviewRequests: firstPage(pull.reviewRequests.nodes, undefined, 20), latestReviews: firstPage(pull.latestReviews.nodes, undefined, 100),
  reviewHistory: lastPage(pull.reviewHistory.nodes, undefined, 100),
  reviewThreads: firstPage(pull.reviewThreads.nodes, undefined, 100), labels: firstPage(pull.labels.nodes, undefined, 20),
});
type GitHubFault = { kind: "lose-review-response" } | { kind: "withhold-review"; number: string; reviewId: string };
const visiblePull = (pull: any, fault: GitHubFault | undefined): any => fault?.kind === "withhold-review" && String(pull.number) === fault.number
  ? { ...pull, myReviews: { nodes: [] }, myVerdicts: { nodes: [] }, latestReviews: { ...pull.latestReviews, nodes: pull.latestReviews.nodes.filter((review: { id: string }) => review.id !== fault.reviewId) }, reviewHistory: { ...pull.reviewHistory, nodes: pull.reviewHistory.nodes.filter((review: { id: string }) => review.id !== fault.reviewId) } }
  : pull;
const checkRollupOf = (pull: any): unknown[] | null => {
  const rollup = pull.commits.nodes[0]?.commit?.statusCheckRollup;
  if (rollup === null || rollup === undefined) return [];
  if (Array.isArray(rollup.contexts?.nodes) && rollup.contexts.nodes.length > 0) return rollup.contexts.nodes;
  if (!["SUCCESS", "FAILURE", "ERROR", "PENDING", "EXPECTED"].includes(rollup.state)) return null;
  return [{ __typename: "StatusContext", context: "Fixture CI rollup", state: rollup.state }];
};
const nestedPull = (pull: any, variables: Record<string, string>): any => ({ number: pull.number, headRefOid: pull.headRefOid,
  ...(variables.withComments === "true" ? { comments: lastPage(pull.comments.nodes, variables.commentsBefore, 100) } : {}),
  ...(variables.withEvents === "true" ? { reviewRequestEvents: lastPage(pull.reviewRequestEvents.nodes, variables.eventsBefore, 100) } : {}),
  ...(variables.withRequests === "true" ? { reviewRequests: firstPage(pull.reviewRequests.nodes, variables.requestsAfter, 20) } : {}),
  ...(variables.withReviews === "true" ? { latestReviews: firstPage(pull.latestReviews.nodes, variables.reviewsAfter, 100) } : {}),
  ...(variables.withHistory === "true" ? { reviewHistory: lastPage(pull.reviewHistory.nodes, variables.historyBefore, 100) } : {}),
  ...(variables.withThreads === "true" ? { reviewThreads: firstPage(pull.reviewThreads.nodes, variables.threadsAfter, 100) } : {}),
  ...(variables.withLabels === "true" ? { labels: firstPage(pull.labels.nodes, variables.labelsAfter, 20) } : {}),
});
const fixtureGitHub = async (args: readonly string[]): Promise<ManagedCommandResult> => {
  const state = JSON.parse(await readFile(factsPath, "utf8")) as { pulls: Record<string, any>; closed: unknown[]; fault?: GitHubFault };
  if (args[0] === "api" && args[1] === "rate_limit") return success({ resources: { graphql: { remaining: 4999, limit: 5000, reset: 2000000000 } } });
  if (args[0] === "api" && args[1] === "graphql") {
    const variables = Object.fromEntries(args.filter((arg) => arg.includes("=")).map((arg) => { const at = arg.indexOf("="); return [arg.slice(0, at), arg.slice(at + 1)]; }));
    if (variables.owner !== "fixture-org" || variables.name !== "fixture-repo") return failed("Unknown fixture repository.");
    const rateLimit = { cost: 1, remaining: 4999, limit: 5000, resetAt: "2030-01-01T00:00:00.000Z" };
    if (variables.number !== undefined) {
      const pull = state.pulls[variables.number];
      if (variables.withComments !== undefined) {
        const cursors = [["withComments", "commentsBefore"], ["withEvents", "eventsBefore"], ["withRequests", "requestsAfter"], ["withReviews", "reviewsAfter"], ["withThreads", "threadsAfter"], ["withLabels", "labelsAfter"]] as const;
        if (cursors.some(([flag, cursor]) => !["true", "false"].includes(variables[flag] ?? "") || (variables[flag] === "true" && !variables[cursor]))) return failed("Unsupported fictional GitHub nested connection selection.");
        return success({ data: { rateLimit, repository: { pullRequest: pull === undefined ? null : nestedPull(visiblePull(pull, state.fault), variables) } } });
      }
      return success({ data: { rateLimit, repository: { pullRequest: pull === undefined ? null : { merged: false, baseRefName: pull.baseRefName, headRefName: pull.headRefName, isCrossRepository: false } } } });
    }
    if (variables.me !== "fixture-dev" || variables.bot !== "fixture-bot" || variables.after === undefined || !["true", "false"].includes(variables.withClosed ?? "")) return failed("Unsupported GitHub GraphQL variables.");
    const opened = firstPage(Object.values(state.pulls), variables.after, 25);
    return success({ data: { rateLimit, repository: { closed: { nodes: variables.withClosed === "true" ? state.closed : [] }, pullRequests: { pageInfo: opened.pageInfo, nodes: opened.nodes.map((pull) => listedPull(visiblePull(pull, state.fault))) } } } });
  }
  if (args[0] === "pr" && args[1] === "view" && /^[1-9]\d*$/.test(args[2] ?? "") && args[3] === "--repo" && args[4] === "fixture-org/fixture-repo" && args[5] === "--json") {
    const pull = state.pulls[args[2]!];
    if (!pull) return failed("Unknown fixture pull request.");
    const fields = (args[6] ?? "").split(",");
    const statusCheckRollup = fields.includes("statusCheckRollup") ? checkRollupOf(pull) : [];
    if (statusCheckRollup === null) return failed("Unsupported fictional GitHub check rollup.");
    const view = { number: pull.number, headRefName: pull.headRefName, headRefOid: pull.headRefOid, baseRefName: pull.baseRefName, isDraft: pull.isDraft, author: pull.author, state: "OPEN", statusCheckRollup };
    if (fields.some((field) => !Object.hasOwn(view, field))) return failed("Unsupported GitHub PR fields.");
    return success(Object.fromEntries(fields.map((field) => [field, view[field as keyof typeof view]])));
  }
  if (args[0] === "pr" && args[1] === "checks" && state.pulls[args[2] ?? ""] !== undefined) return success([]);
  const number = args[2] ?? "";
  const pull = state.pulls[number];
  const repoArg = args[3] === "--repo" && args[4] === "fixture-org/fixture-repo";
  if (pull && repoArg && args[0] === "pr") {
    if (args[1] === "ready" && (args.length === 5 || (args.length === 6 && args[5] === "--undo"))) pull.isDraft = args[5] === "--undo";
    else if (args[1] === "merge" && ["--auto", "--disable-auto"].includes(args[5] ?? "")) pull.autoMergeRequest = args[5] === "--auto" ? { enabledAt: new Date(io.clock.now()).toISOString() } : null;
    else if (args[1] === "comment" && args[5] === "--body" && typeof args[6] === "string") pull.comments.nodes.push({ id: `IC_fixture_${pull.comments.nodes.length + 1}`, author: { login: "fixture-dev" }, body: args[6], createdAt: new Date(io.clock.now()).toISOString() });
    else if (args[1] === "close" && args.length === 5) {
      state.closed.push({ number: pull.number, title: pull.title, url: pull.url, author: pull.author, isDraft: pull.isDraft, closedAt: new Date(io.clock.now()).toISOString() });
      delete state.pulls[number];
    } else return failed(`Unsupported GitHub PR mutation: ${args.join(" ")}`);
    await writeFile(factsPath, `${JSON.stringify(state, null, 2)}\n`);
    return success({});
  }
  if (args[0] === "api" && args[1] === "-X" && args[2] === "POST" && /^repos\/fixture-org\/fixture-repo\/pulls\/[1-9]\d*\/reviews$/.test(args[3] ?? "")) {
    const number = args[3]!.split("/")[4]!;
    const pull = state.pulls[number];
    const fields = Object.fromEntries(args.flatMap((arg, index) => args[index - 1] === "-f" && arg.includes("=") ? [[arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]] : []));
    if (!pull || !["APPROVE", "REQUEST_CHANGES", "COMMENT"].includes(fields.event) || fields.commit_id !== pull.headRefOid || typeof fields.body !== "string") return failed("The fictional review must name a current fixture head and verdict.");
    const at = new Date(io.clock.now()).toISOString();
    const verdict = fields.event === "APPROVE" ? "APPROVED" : fields.event === "REQUEST_CHANGES" ? "CHANGES_REQUESTED" : "COMMENTED";
    const review = { id: `PRR_fixture_${pull.latestReviews.nodes.length + 1}`, author: { login: "fixture-dev" }, state: verdict, body: fields.body, commit: { oid: pull.headRefOid }, submittedAt: at };
    pull.latestReviews.nodes.push(review);
    pull.reviewHistory.nodes.push({ id: review.id, author: { __typename: "User", login: "fixture-dev" }, state: verdict, body: fields.body, commit: review.commit });
    pull.myReviews.nodes = [{ commit: review.commit, submittedAt: at }];
    if (verdict !== "COMMENTED") pull.myVerdicts.nodes = [{ commit: review.commit, state: verdict }];
    const loseResponse = state.fault?.kind === "lose-review-response";
    if (loseResponse) state.fault = { kind: "withhold-review", number, reviewId: review.id };
    await writeFile(factsPath, `${JSON.stringify(state, null, 2)}\n`);
    if (loseResponse) throw new Error("The fictional GitHub review was accepted, but its response was lost.");
    return success({ id: review.id });
  }
  return failed(`External GitHub operation is not in this lab: ${args.join(" ")}`);
};
type LinearFault = { kind: "lose-comment-response" } | { kind: "withhold-comment"; ticketId: string; commentId: string };
const fixtureLinear = async (args: readonly string[]): Promise<ManagedCommandResult> => {
  if (args[0] !== "api" || args[2] !== "--variables-json") return failed("Unknown Linear invocation.");
  const operation = /^(query|mutation) (Backlog[A-Za-z]+)\b/.exec(args[1] ?? "")?.[2];
  const variables = JSON.parse(args[3] ?? "{}") as Record<string, unknown>;
  const state = JSON.parse(await readFile(ticketPath, "utf8")) as { tickets: Record<string, any>; fault?: LinearFault };
  const ticket = (id: unknown): any => Object.values(state.tickets).find((node) => node.id === id || node.identifier === id);
  const visibleTicket = (issue: any): any => {
    const fault = state.fault;
    return fault?.kind === "withhold-comment" && issue?.id === fault.ticketId
      ? { ...issue, comments: { ...issue.comments, nodes: issue.comments.nodes.filter((comment: { id: string }) => comment.id !== fault.commentId) } }
      : issue;
  };
  const at = new Date(io.clock.now()).toISOString();
  const save = async () => writeFile(ticketPath, `${JSON.stringify(state, null, 2)}\n`);
  if (operation === "BacklogIssues") return success({ data: { issues: { nodes: Object.values(state.tickets).map(visibleTicket), pageInfo: { hasNextPage: false, endCursor: null } } } });
  if (operation === "BacklogRead") return success({ data: { issue: visibleTicket(ticket(variables.id) ?? null) } });
  if (operation === "BacklogSearch") return success({ data: { searchIssues: { nodes: Object.values(state.tickets).map(visibleTicket) } } });
  if (operation === "BacklogTeam") return success({ data: { viewer: { id: "fixture-dev" }, team: { id: "fixture-team", states: { nodes: [
    { id: "triage", name: "Triage", type: "triage", position: 0 }, { id: "backlog", name: "Backlog", type: "backlog", position: 1 }, { id: "unstarted", name: "Todo", type: "unstarted", position: 2 }, { id: "started", name: "Started", type: "started", position: 3 }, { id: "completed", name: "Done", type: "completed", position: 4 },
  ] }, cycles: { nodes: [] }, members: { nodes: [{ id: "fixture-dev", displayName: "Fixture Dev", isMe: true, active: true }] }, projects: { nodes: [] } } } });
  if (operation === "BacklogComment") {
    const issue = ticket(variables.issueId);
    if (!issue || typeof variables.body !== "string") return failed("Unknown fictional ticket or comment body.");
    const id = `comment-fixture-${issue.comments.nodes.length + 1}`;
    issue.comments.nodes.push({ id, body: variables.body, createdAt: at });
    issue.updatedAt = at;
    const loseResponse = state.fault?.kind === "lose-comment-response";
    if (loseResponse) state.fault = { kind: "withhold-comment", ticketId: issue.id, commentId: id };
    await save();
    if (loseResponse) throw new Error("The fictional Linear comment was accepted, but its response was lost.");
    return success({ data: { commentCreate: { success: true, comment: { id } } } });
  }
  if (operation === "BacklogCreate") {
    const input = variables.input as Record<string, unknown>;
    if (input?.teamId !== "fixture-team" || typeof input.title !== "string") return failed("Unknown fictional team or ticket title.");
    const ordinal = Object.keys(state.tickets).length + 101;
    const id = `fixture-issue-${ordinal}`, identifier = `THE-${ordinal}`;
    state.tickets[identifier] = { id, identifier, title: input.title, description: String(input.description ?? ""), url: `https://linear.app/fixture/issue/${identifier}`, updatedAt: at, priority: input.priority ?? 0,
      project: null, parent: null, assignee: { id: "fixture-dev", isMe: true, displayName: "Fixture Dev" }, state: { id: "triage", name: "Triage", type: "triage" }, cycle: null, comments: { nodes: [] }, inverseRelations: { nodes: [] } };
    await save();
    return success({ data: { issueCreate: { success: true, issue: { id, identifier } } } });
  }
  if (operation === "BacklogUpdate") {
    const issue = ticket(variables.id), patch = variables.input as Record<string, unknown>;
    if (!issue || !patch) return failed("Unknown fictional ticket or update.");
    if (typeof patch.title === "string") issue.title = patch.title;
    if (typeof patch.description === "string") issue.description = patch.description;
    if (typeof patch.priority === "number") issue.priority = patch.priority;
    if (typeof patch.stateId === "string") {
      const names: Record<string, [string, string]> = { triage: ["Triage", "triage"], backlog: ["Backlog", "backlog"], unstarted: ["Todo", "unstarted"], started: ["Started", "started"], completed: ["Done", "completed"] };
      if (!names[patch.stateId]) return failed("Unknown fictional state.");
      issue.state = { id: patch.stateId, name: names[patch.stateId]![0], type: names[patch.stateId]![1] };
    }
    issue.updatedAt = at;
    await save();
    return success({ data: { issueUpdate: { success: true } } });
  }
  if (operation === "BacklogDelete") {
    const issue = ticket(variables.id);
    if (!issue) return failed("Unknown fictional ticket.");
    delete state.tickets[issue.identifier];
    await save();
    return success({ data: { issueDelete: { success: true } } });
  }
  if (operation === "BacklogBlockers") return success({ data: { issue: { id: variables.id, inverseRelations: { nodes: ticket(variables.id)?.inverseRelations.nodes ?? [] } } } });
  return failed(`External Linear operation is not in this lab: ${operation ?? "unnamed"}`);
};
const fixtureDatabase = async (argv: readonly string[]): Promise<ManagedCommandResult> => {
  if (argv[0] === "docker") {
    const args = argv.slice(1);
    if (args[0] === "ps" && args.slice(1).every((arg) => arg === "-a" || arg === "-aq" || arg === "-q" || arg === "--filter" || arg === "--format" || arg.startsWith("label=") || arg.startsWith("{{"))) return { exitCode: 0, stdout: "", stderr: "" };
    if (["volume", "network"].includes(args[0] ?? "") && args[1] === "ls" && args.includes("-q")) return { exitCode: 0, stdout: "", stderr: "" };
    return failed(`No fictional Docker resource matches ${args.join(" ")}.`);
  }
  if (argv[0] !== "supabase") return failed("Unknown fictional database provider.");
  const args = argv.slice(1);
  const at = args.indexOf("--workdir"), workdir = args[at + 1];
  if (at < 0 || workdir === undefined || !inside(workdir) || !inside(await realpath(workdir))) return failed("Supabase workdir is outside the lab.");
  const path = `${root}/external/database-${createHash("sha256").update(workdir).digest("hex")}.json`;
  const state = JSON.parse(await readFile(path, "utf8").catch((error) => { if (error.code !== "ENOENT") throw error; return '{"active":false}'; })) as { active: boolean };
  if (args[0] === "status" && args[1] === "-o" && args[2] === "json" && args.length === 5) {
    if (!state.active) return failed("The fictional database is stopped.");
    return success({ API_URL: "http://127.0.0.1:54321", ANON_KEY: "fixture-anon", SERVICE_ROLE_KEY: "fixture-service", DB_URL: "postgresql://fixture:fixture@127.0.0.1:54322/postgres" });
  }
  if (args[0] === "start" && (args.length === 3 || (args.length === 5 && args[1] === "-x"))) state.active = true;
  else if (args[0] === "stop" && (args.length === 3 || (args.length === 4 && args[1] === "--no-backup"))) state.active = false;
  else if (args[0] === "db" && args[1] === "reset" && args.length === 4 && state.active) {}
  else return failed(`Unsupported fictional Supabase command: ${args.join(" ")}`);
  await writeFile(path, `${JSON.stringify(state, null, 2)}\n`);
  return { exitCode: 0, stdout: "", stderr: "" };
};
const telemetry = createGitHubTelemetry({ environment });
const github = createGitHubCommandService({ now: io.clock.now, requestId: io.newId, pid: process.pid, record: telemetry.record, concurrency: GITHUB_CONCURRENCY });
const commands: WorkflowProfile["execution"]["commands"] = (tend, defaults) => {
  const base: ManagedCommandRunner = { run: async (argv, options) => {
    if (argv[0] === "git") return runGit(argv.slice(1), options);
    if (argv[0] === "gh") return fixtureGitHub(argv.slice(1));
    if (argv[0] === "linear") return fixtureLinear(argv.slice(1));
    if (argv[0] === "docker" || argv[0] === "supabase") return fixtureDatabase(argv);
    if (argv[0] === "du" && argv[1] === "-sk" && argv.length === 3 && inside(argv[2]!) && inside(await realpath(argv[2]!))) {
      const child = Bun.spawn(["/usr/bin/du", "-sk", argv[2]!], { cwd: root, env: { HOME: `${root}/home`, PATH: "/usr/bin:/bin" }, stdout: "pipe", stderr: "pipe" });
      const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
      return { exitCode, stdout, stderr };
    }
    return failed(`Command is outside the lab's explicit external ports: ${argv[0] ?? "empty"}`);
  } };
  return defaults?.githubRequests === undefined
    ? cautiousGitHubRunner(base, github)
    : routedGitHubRunner(tend.requests!, defaults.githubRequests.to, base, { now: io.clock.now, wait: io.wait, newId: io.newId });
};
export const labIo = io;
export const labEnvironment = environment;
const privateHome = `${root}/children`;
const authoring: WorkflowMachineAuthoring = {
  machine: (withAgent) => local({ terminal: acceptanceTerminal({ home: privateHome }), ...(withAgent ? { agent: pi({ executable: piProgram }) } : {}) }),
  materializeNodeMachine: (directory) => {
    if (!inside(directory) || !inside(realpathSync(directory)) || lstatSync(directory).isSymbolicLink()) throw new Error("Workflow node terminal source must stay inside this private lab.");
    const fixtures = join(directory, "fixtures");
    mkdirSync(fixtures, { mode: 0o700, recursive: true });
    if (!lstatSync(fixtures).isDirectory() || lstatSync(fixtures).isSymbolicLink() || !inside(realpathSync(fixtures))) throw new Error("Workflow node fixture source is not private.");
    for (const file of ["terminal.ts", "private-process.ts", "private-fixture-admission.ts", "private-fixture-lease.ts", "private-fixture-lease-owner.ts", "private-fixture-preload.ts", "fixtures/events.ts"]) {
      const source = join(root, "stations/workers", file), destination = join(directory, file);
      const original = lstatSync(source);
      if (!original.isFile() || original.isSymbolicLink() || !inside(realpathSync(source))) throw new Error("Workflow node private terminal source escaped its owner.");
      let existing: ReturnType<typeof lstatSync> | undefined;
      try { existing = lstatSync(destination); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      if (existing !== undefined) {
        if (!existing.isFile() || existing.isSymbolicLink() || !inside(realpathSync(destination)) || readFileSync(source, "utf8") !== readFileSync(destination, "utf8")) throw new Error("Workflow node private terminal source no longer matches its owner.");
      } else cpSync(source, destination);
    }
    return { imports: ['import { local } from "tend";', 'import { acceptanceTerminal } from "./terminal";'], expression: `local({ terminal: acceptanceTerminal({ home: ${JSON.stringify(privateHome)} }) })` };
  },
};
export const labProfile = (): WorkflowProfile => {
  const profile = createWorkflowProfile({ machine: "local", login: "fixture-dev", repositories: [], gcloudAuth: false, tunnels: false, pantry: true }, io);
  return { ...profile, execution: createWorkflowExecution(authoring, { commands, workspaceStorage: profile.execution.workspaceStorage, newId: profile.execution.newId, githubLine: github.line, agentShell: null }), identity: { login: "fixture-dev" }, repositories: { default: "fixture-repo", allowed: ["fixture-repo", "monorepo"], catalog },
    providers: { gcloudAuth: false, tunnels: false, pantry: true, ogimap: "off" } };
};
export const labNewId = randomUUID;
