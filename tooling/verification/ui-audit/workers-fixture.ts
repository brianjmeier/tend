import { cp, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { fixtureStamp } from "./seed"

export async function prepareWorkersFixture(input: { repo: string; scratch: string; directory: string; executable: string; fileFaults?: boolean; longAsk?: boolean; preserveWorkspaceFiles?: boolean; stationSource?: string }) {
  const workspace = join(input.scratch, "qa-worker-workspace")
  await mkdir(join(workspace, "src"), { recursive: true, mode: 0o700 })
  await mkdir(join(workspace, "docs"), { recursive: true, mode: 0o700 })
  if (!input.preserveWorkspaceFiles) {
    await writeFile(join(workspace, "src/notifications.ts"), `export const notificationTitle = "Private QA notification";\n\nexport function queueNotifications(names: string[]) {\n  return names.map(name => ({ title: notificationTitle, name }));\n}\n`)
    await writeFile(join(workspace, "docs/notification-rollout.md"), "# Notification rollout\n\nThis is a deterministic local fixture.\n\nSearch and save happen inside this owned workspace.\n")
    await writeFile(join(workspace, "README.md"), "# Isolated WorkerDesk fixture\n\nThe conversation is a local protocol peer. No provider or external repository is connected.\n")
  }
  await mkdir(input.directory, { recursive: true, mode: 0o700 })
  await cp(input.stationSource ?? join(input.repo, "examples/stations/brian/stations/workers"), input.directory, { recursive: true, dereference: true, filter: source => !/\.(test|gate)\.[cm]?[jt]sx?$/.test(source) })
  await writeFile(join(input.directory, "settings.json"), "{}\n")
  await cp(join(input.repo, "examples/stations/pr-reviewers/command.ts"), join(input.directory, "qa-command.ts"))
  const built = await Bun.build({ entrypoints: [join(input.repo, "packages/tend/src/testing.ts")], target: "bun" })
  if (!built.success || built.outputs.length !== 1) throw new AggregateError(built.logs, "The shipped deterministic protocol peer did not bundle")
  await writeFile(join(input.directory, "qa-fake-agent.ts"), await built.outputs[0]!.text())
  await writeFile(join(input.directory, "tend.station.ts"), `import { defineStation, local } from "tend";
import { boardActions } from "tend/kit";
import { fakeAgent } from "./qa-fake-agent";
import { createDeskBackend } from "./lib/desk-backend";
import { deskActions } from "./desk-actions";
import { replyToWorkerInput } from "./action-inputs";
import { createCommandRunner } from "./qa-command";
import { decodeAsk } from "./lib/asks";
const root = { name: "fixture", label: "Private QA workspace", absolutePath: ${JSON.stringify(workspace)} };
const terminal = { id: "ui-audit-no-terminal", spawn() { throw new Error("This fixture has no terminal transport") }, async alive() { return false }, async kill() {}, attach() { throw new Error("Native attachment is outside this fixture") } };
const native = { clock: { now: Date.now, setTimeout, clearTimeout }, environment: {}, wait: ms => new Promise(done => setTimeout(done, ms)), processes: { spawn: Bun.spawn, signal: process.kill, pid: process.pid, platform: process.platform, arch: process.arch } };
let backend;
let fileScenario = "normal"; let statusCalls = 0; let treeRevision = "";
let pendingAsks = [];
const pendingFileReads = new Set();
const waitForFileRelease = tend => tend.manage(() => { let timer; let release; const result = new Promise(done => { release = () => { clearTimeout(timer); pendingFileReads.delete(release); done(); }; timer = setTimeout(release, 30000); pendingFileReads.add(release); }); return { result, teardown() { release(); } }; });
const pairing = tend => backend ??= createDeskBackend(tend, { rootFor: () => root, runtime: native, commands: createCommandRunner(tend, { timers: { setTimeout, clearTimeout }, spawn: (argv, options) => Bun.spawn(argv, { ...options, env: { PATH: "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin", TMPDIR: ${JSON.stringify(input.scratch)}, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } }), signal: process.kill }) });
async function redraw(tend, ctx) {
  const workers = ctx.sessions.map((session, index) => ({ slot: "qa-" + index, sessionId: session.id, role: "frontline", origin: { kind: "user" }, supervisor: null, root: "qa-" + index, depth: 0, goal: session.displayName, state: "resting", createdAt: ${JSON.stringify(fixtureStamp)}, workspace: { mode: "shared", cwd: root.absolutePath } }));
  const summary = { live: 0, resting: workers.length, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 };
  const groups = workers.map(worker => ({ head: { kind: "frontline", sessionId: worker.sessionId, slot: worker.slot, goal: worker.goal }, members: [{ slot: worker.slot, sessionId: worker.sessionId, role: worker.role, depth: 0, status: worker.state, goal: worker.goal }] }));
  await tend.draw({ summary, groups, workers, ungrouped: [], cleanupFailures: [], asks: pendingAsks, repositories: ["qa-fixture"], defaultRepository: "qa-fixture", machine: "local", files: Object.fromEntries(ctx.sessions.map(session => [session.id, pairing(tend).filesEntry(root)])), reveal: {}, treeMoved: treeRevision === "" ? {} : Object.fromEntries(ctx.sessions.map(session => [session.id, treeRevision])) });
}
const actualFiles = deskActions(pairing);
const faultFiles = ${input.fileFaults === true ? `{
  filesIndex: { ...actualFiles.filesIndex, async run(tend, input, ctx) { const indexed = await actualFiles.filesIndex.run(tend, input, ctx); return fileScenario === "partial-index" ? { ...indexed, rows: indexed.rows.slice(0, 2), paths: indexed.paths.slice(0, 2), truncated: true, partialReasons: [{ kind: "row-limit" }] } : indexed; } },
  filesRead: { ...actualFiles.filesRead, async run(tend, input, ctx) { const read = await actualFiles.filesRead.run(tend, input, ctx); if ((fileScenario === "read-failure" || fileScenario === "read-failure-pending") && input.path === "src/notifications.ts") throw new Error("Fixture read failure for notifications.ts; the real private file is retained."); if (fileScenario === "read-failure-pending" && input.path === "docs/notification-rollout.md") await waitForFileRelease(tend); return read; } },
  filesStatus: { ...actualFiles.filesStatus, async run(tend, input, ctx) { const status = await actualFiles.filesStatus.run(tend, input, ctx); if (fileScenario !== "stale-branch") return status; if (statusCalls++ > 0) throw new Error("Fixture branch status is temporarily unavailable; previous branch is stale."); return { kind: "git", branch: "qa-before-rename", head: "1111111111111111111111111111111111111111", changes: [], truncated: false, fingerprint: "1111111111111111111111111111111111111111111111111111111111111111" }; } },
  qaFileScenario: { description: "Select a declared file-port fixture case; no file bytes or permissions change.", access: "user", delegable: true, input: { scenario: { type: "string", enum: ["normal", "partial-index", "read-failure", "read-failure-pending", "stale-branch"] } }, async run(tend, input, ctx) { for (const release of [...pendingFileReads]) release(); fileScenario = input.scenario; statusCalls = 0; treeRevision = new Date().toISOString(); await redraw(tend, ctx); return { scenario: fileScenario }; } },
  qaReleaseFileReads: { description: "Release the bounded pending file-port fixture without changing a file or renderer.", access: "user", delegable: true, input: {}, async run() { const released = pendingFileReads.size; for (const release of [...pendingFileReads]) release(); return { released }; } },
}` : "{}"};
const askFixture = ${input.longAsk === true ? `{ qaLongAsk: { description: "Publish an authored pending Ask DTO for the existing private session; no program is run.", access: "user", delegable: true, input: { enabled: "boolean" }, async run(tend, input, ctx) {
  if (input.enabled) { const session = ctx.sessions[0]; if (!session) throw new Error("No existing fixture session"); pendingAsks = [decodeAsk({ id: "qa-long-pending-ask", from: { kind: "session", id: session.id }, about: null, to: { kind: "you" }, question: "Which next step should this local fixture keep visible, and what evidence should accompany it?\\nReference: https://fixture.invalid/" + "x".repeat(350), kind: "text", options: [], askedAt: ${JSON.stringify(fixtureStamp)}, answer: null })]; }
  else pendingAsks = []; await redraw(tend, ctx); return { published: input.enabled };
} } }` : "{}"};
export default defineStation({ id: "workers", title: "Workers", machine: local({ terminal, agent: { ...fakeAgent({ executable: ${JSON.stringify(input.executable)} }), label: "QA protocol fixture" } }), loop: { every: "1s", run: redraw }, actions: {
  ...actualFiles, ...faultFiles, ...askFixture, ...boardActions,
  redraw: { description: "Restate the owned fixture projection.", input: {}, access: "all", async run(tend, input, ctx) { await redraw(tend, ctx); return {} } },
  replyToWorker: { description: "Send chat to the local deterministic peer through the real SDK prompt.", input: replyToWorkerInput, access: "user", delegable: true, async run(tend, input) { return tend.sessions.prompt({ id: input.workerId, message: input.text, recall: null, ...(input.attachments ? { attachments: input.attachments } : {}), ...(input.mode ? { mode: input.mode } : {}), ...(input.requestId ? { requestId: input.requestId } : {}) }) } }
} });
`)
  return { workspace, directory: input.directory, root: "fixture" }
}
