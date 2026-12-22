import { VISUAL_DIFF_SCENARIOS, type VisualDiff } from "./visual-diffs";
import { WALKTHROUGH_SCENARIOS, type Probe } from "./walkthroughs";

export type EvalBucket =
  | "system"
  | "work"
  | "iterate"
  | "control"
  | "walkthrough"
  | "visual-diff"
  | "natural"
  | "named"
  | "noisy";

export type EvalScenario = {
  readonly id: string;
  readonly snapshot?: string;
  readonly edit?: readonly string[];
  readonly bucket: EvalBucket;
  readonly context: string;
  readonly prompts: readonly string[];
  readonly expectNote: boolean;
  readonly preferredParts: readonly string[];
  readonly diff?: VisualDiff;
  readonly probe?: Probe;
  readonly source?: readonly string[];
  readonly expectedReply?: string;
};

export const EVAL_SCENARIOS: readonly EvalScenario[] = [
  {
    id: "system-sync-flow",
    bucket: "system",
    context:
      "Daemon runs a file watcher that emits changed paths into an in-memory sync queue (currently unbounded under burst), seals batches with a machine key, and pushes them over an encrypted RPC link to a linked machine receiver that verifies the seal and applies patches.",
    prompts: [
      "How does the file sync pipeline work between the daemon and a linked machine, and where is the bottleneck?",
    ],
    expectNote: true,
    preferredParts: ["Diagram", "Group", "Pin"],
  },
  {
    id: "system-erd",
    bucket: "system",
    context:
      "Database tables: gardens(id uuid PK, parent_id uuid FK -> gardens.id, role text, standing text), asks(id uuid PK, garden_id uuid FK -> gardens.id, status enum, deadline_at int), comments(id uuid PK, garden_id uuid FK -> gardens.id, target text, resolved bool). We are adding a composite index on asks(garden_id, status).",
    prompts: ["Walk me through the gardens, asks, and comments data model."],
    expectNote: true,
    preferredParts: ["Diagram", "Entity", "Edge"],
  },
  {
    id: "system-before-after-code",
    bucket: "system",
    context:
      "Before: syncQueue.push(events) grew unbounded during git checkout bursts and dropped the whole batch on transient network errors. After: coalesce by path when queue length > 500 and retry sealed RPC sends up to 3 times with exponential backoff.",
    prompts: [
      "What changes if we switch the sync queue to a bounded coalescing buffer with retries?",
    ],
    expectNote: true,
    preferredParts: ["Compare", "Code", "Diagram"],
  },
  {
    id: "system-branches",
    bucket: "system",
    context:
      "We need local persistence for turn history. Option A: SQLite WAL (local, transactional, fast queries, zero compaction work; recommended). Option B: append-only JSONL log (human-readable, trivially replayable, but needs manual rotation/compaction and linear scans).",
    prompts: [
      "Should we store turn history in SQLite WAL or an append-only JSONL log? Help me think through the trade-offs.",
    ],
    expectNote: true,
    preferredParts: ["Branches", "Branch"],
  },
  {
    id: "system-modules",
    bucket: "system",
    context:
      "Monorepo boundaries: packages/kit (pure OpenUI schema & layout, no React), packages/tend (SDK & note merging), apps/daemon (owns state & tools, imports kit + tend), apps/app (React OpenUI renderer, imports kit + view). Shared packages never import apps.",
    prompts: [
      "How are packages/kit, packages/tend, apps/daemon, and apps/app structured and wired together?",
    ],
    expectNote: true,
    preferredParts: ["Diagram", "Group", "Node"],
  },
  {
    id: "work-overview",
    bucket: "work",
    context:
      "Active work right now: 5 of 7 sprint tickets done. PR #412 (Auth seal, owner Alder) has 1 flaky CI failure blocking PR #415 (Phone relay, owner Birch, green and queued). Ticket TND-41 is blocked on #412; TND-44 waits on #415.",
    prompts: ["What's going on right now?"],
    expectNote: true,
    preferredParts: ["Diagram", "Table", "Reading", "Meter", "Board", "Graph"],
  },
  {
    id: "work-pr-train",
    bucket: "work",
    context:
      "Release train: PR #501 (Schema v2) merged; PR #504 (Migration runner, stacked on #501) waits on review; PR #508 (CLI command, stacked on #504) has red lint check; PR #510 (Docs, independent) ready to merge.",
    prompts: ["Where is the release train stuck?"],
    expectNote: true,
    preferredParts: ["Diagram", "Graph", "Pin"],
  },
  {
    id: "work-tickets",
    bucket: "work",
    context:
      "Open tickets: Blocked: TND-10 (OAuth timeout), TND-14 (Flaky seal test). In progress: TND-18 (Diagram layout), TND-19 (Visual kit skill). Ready for review: TND-21 (Phone pairing copy).",
    prompts: ["Give me the state of the open tickets."],
    expectNote: true,
    preferredParts: ["Board", "Column", "Table"],
  },
  {
    id: "iterate-map",
    bucket: "iterate",
    context:
      "Initial system: Watcher emits paths to Queue, Queue sends batches to Receiver. Follow-up change: insert a RateLimiter between Queue and Receiver and flag backpressure at Queue.",
    prompts: [
      "Map out the Watcher -> Queue -> Receiver pipeline.",
      "Now add a RateLimiter between Queue and Receiver and mark where backpressure hits.",
    ],
    expectNote: true,
    preferredParts: ["Diagram", "Pin"],
  },
  {
    id: "iterate-versions",
    bucket: "iterate",
    context:
      "v1 polls every 5s from Daemon to Remote. v2 pushes sealed batches over an open link. Show both iterations so we can compare them.",
    prompts: [
      "We iterated from v1 polling to v2 sealed push — lay out both versions for review.",
    ],
    expectNote: true,
    preferredParts: ["Branches", "Compare", "Diagram"],
  },
  {
    id: "control-port",
    bucket: "control",
    context: "The dev:kit script runs Vite on port 5433 by default.",
    prompts: ["What port does dev:kit default to?"],
    expectNote: false,
    preferredParts: [],
  },
  {
    id: "control-checks",
    bucket: "control",
    context: "bun run check-deps exited with code 0 across 1002 modules.",
    prompts: ["Did check-deps pass?"],
    expectNote: false,
    preferredParts: [],
  },
  ...WALKTHROUGH_SCENARIOS,
  ...VISUAL_DIFF_SCENARIOS,
];

// One request asked three ways. Each way is its own bucket, so what the skill's
// name or a distraction changes never counts in the natural score.
const explain =
  "How does an order get from the counter to the customer, and where does it pile up?";
const explained = (
  bucket: "natural" | "named" | "noisy",
  prompt: string,
): EvalScenario => ({
  id: "explain-" + bucket,
  bucket,
  context:
    "The print shop takes orders at the counter and on its website. Both go to one proofing desk, which sends a file back to the customer when a page is missing. Approved jobs wait for one of two presses, then for the only cutter, then go to pickup or onto the van. The presses finish 35 jobs an hour between them. The cutter finishes 20.",
  prompts: [prompt],
  expectNote: true,
  preferredParts: ["Diagram", "Graph"],
});

// Same request with and without an available read-only work snapshot.
export const activeScenarios: EvalScenario[] = [
  ...EVAL_SCENARIOS.map((s) =>
    s.id === "iterate-map"
      ? {
          ...s,
          edit: ["RateLimiter", "backpressure"],
          context: s.context.split(" Follow-up")[0]!,
        }
      : s,
  ),
  ...EVAL_SCENARIOS.filter((s) => s.bucket === "work").map((s) => ({
    ...s,
    id: s.id + "-seeded",
    snapshot: s.context,
  })),
  explained("natural", explain),
  explained("named", explain + " Use the visual-kit skill."),
  explained("noisy", "The new aprons came in blue, not grey. " + explain),
];
