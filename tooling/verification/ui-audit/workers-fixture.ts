import { cp, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { fixtureStamp } from "./seed"

export async function prepareWorkersFixture(input: { repo: string; scratch: string; directory: string; executable: string; longAsk?: boolean; preserveWorkspaceFiles?: boolean; stationSource?: string }) {
  const workspace = join(input.scratch, "qa-worker-workspace")
  await mkdir(join(workspace, "src"), { recursive: true, mode: 0o700 })
  await mkdir(join(workspace, "docs"), { recursive: true, mode: 0o700 })
  if (!input.preserveWorkspaceFiles) {
    await writeFile(join(workspace, "src/notifications.ts"), `export const notificationTitle = "Private QA notification";\n\nexport function queueNotifications(names: string[]) {\n  return names.map(name => ({ title: notificationTitle, name }));\n}\n`)
    await writeFile(join(workspace, "docs/notification-rollout.md"), "# Notification rollout\n\nThis is a deterministic local fixture.\n\nSearch and save happen inside this owned workspace.\n")
    await writeFile(join(workspace, "README.md"), "# Isolated Workers fixture\n\nThe conversation is a local protocol peer. No provider or external repository is connected.\n")
  }
  await mkdir(input.directory, { recursive: true, mode: 0o700 })
  await cp(input.stationSource ?? join(input.repo, "examples/stations/brian/stations/workers"), input.directory, { recursive: true, dereference: true, filter: source => !/\.(test|gate)\.[cm]?[jt]sx?$/.test(source) })
  await writeFile(join(input.directory, "settings.json"), "{}\n")
  const built = await Bun.build({ entrypoints: [join(input.repo, "packages/tend/src/testing.ts")], target: "bun" })
  if (!built.success || built.outputs.length !== 1) throw new AggregateError(built.logs, "The shipped deterministic protocol peer did not bundle")
  await writeFile(join(input.directory, "qa-fake-agent.ts"), await built.outputs[0]!.text())
  await writeFile(join(input.directory, "tend.station.ts"), `import { defineStation, local } from "tend";
import { boardActions } from "tend/kit";
import { fakeAgent } from "./qa-fake-agent";
import { replyToWorkerInput } from "./action-inputs";
import { decodeAsk } from "./lib/asks";
const terminal = { id: "ui-audit-no-terminal", spawn() { throw new Error("This fixture has no terminal transport") }, async alive() { return false }, async kill() {}, attach() { throw new Error("Native attachment is outside this fixture") } };
let pendingAsks = [];
async function redraw(tend, ctx) {
  const workers = ctx.sessions.map((session, index) => ({ slot: "qa-" + index, sessionId: session.id, role: "frontline", origin: { kind: "user" }, supervisor: null, root: "qa-" + index, depth: 0, goal: session.displayName, state: "resting", createdAt: ${JSON.stringify(fixtureStamp)}, workspace: { mode: "shared", cwd: ${JSON.stringify(workspace)} } }));
  const summary = { live: 0, resting: workers.length, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 };
  const groups = workers.map(worker => ({ head: { kind: "frontline", sessionId: worker.sessionId, slot: worker.slot, goal: worker.goal }, members: [{ slot: worker.slot, sessionId: worker.sessionId, role: worker.role, depth: 0, status: worker.state, goal: worker.goal }] }));
  await tend.draw({ summary, groups, workers, ungrouped: [], cleanupFailures: [], asks: pendingAsks, repositories: ["qa-fixture"], defaultRepository: "qa-fixture", machine: "local" });
}
const askFixture = ${input.longAsk === true ? `{ qaLongAsk: { description: "Publish an authored pending Ask DTO for the existing private session; no program is run.", access: "user", delegable: true, input: { enabled: "boolean" }, async run(tend, input, ctx) {
  if (input.enabled) { const session = ctx.sessions[0]; if (!session) throw new Error("No existing fixture session"); pendingAsks = [decodeAsk({ id: "qa-long-pending-ask", from: { kind: "session", id: session.id }, about: null, to: { kind: "you" }, question: "Which next step should this local fixture keep visible, and what evidence should accompany it?\\nReference: https://fixture.invalid/" + "x".repeat(350), kind: "text", options: [], askedAt: ${JSON.stringify(fixtureStamp)}, answer: null, movedTo: null }, 2)]; }
  else pendingAsks = []; await redraw(tend, ctx); return { published: input.enabled };
} } }` : "{}"};
export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: local({ terminal, agent: { ...fakeAgent({ executable: ${JSON.stringify(input.executable)} }), label: "QA protocol fixture" } }), loop: { every: "1s", run: redraw }, actions: {
  ...askFixture, ...boardActions,
  redraw: { description: "Restate the owned fixture projection.", input: {}, access: "all", async run(tend, input, ctx) { await redraw(tend, ctx); return {} } },
  replyToWorker: { description: "Send chat to the local deterministic peer through the real SDK prompt.", input: replyToWorkerInput, access: "user", delegable: true, async run(tend, input) { return tend.sessions.prompt({ id: input.workerId, message: input.text, recall: null, ...(input.attachments ? { attachments: input.attachments } : {}), delivery: input.delivery ?? "queue", ...(input.requestId ? { requestId: input.requestId } : {}) }) } }
} });
`)
  return { workspace, directory: input.directory }
}
