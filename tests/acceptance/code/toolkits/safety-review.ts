import {
  defineToolkit,
  done,
  getTendy,
  refused,
  sleep,
  text,
  valueOf,
  type Answer,
  type Gated,
  type GatedCall,
  type Json,
  type Reviewed,
  type Ruling,
  type Settle,
  type Tend,
  type TendyId,
} from "tend";

const WAIT_MS = 40_000;
const POLL_MS = 250;
const CHECK = "check.";
const REVIEWS = "reviews.";

const BRIEF =
  'You review the calls the rules leave open. Each reaches you as mail from Tend. Answer each once with `safety-review.verdict` { check, verdict, reason }: verdict is "allow" or "refuse".';

type Held = { readonly check: string; readonly verdict: Settle | null };

type Fields = { readonly [field: string]: Json };

const fieldsOf = (value: Json | null | undefined): Fields | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null;

const settleOf = (value: Json | undefined): Settle | null => {
  const fields = fieldsOf(value);
  const reason = fields?.reason;
  if (fields === null || typeof reason !== "string") return null;
  if (fields.kind === "refuse") return { kind: "refuse", reason };
  return fields.kind === "allow"
    ? { kind: "allow", reason, words: null }
    : null;
};

const heldOf = (value: Json | null): Held | null => {
  const fields = fieldsOf(value);
  if (fields === null || typeof fields.check !== "string") return null;
  return { check: fields.check, verdict: settleOf(fields.verdict) };
};

const heldJson = (held: Held): Json => ({
  check: held.check,
  verdict: held.verdict as Json,
});

const settled = (answer: Reviewed): Answer => done("settle", answer as Json);

const unjudged = (reason: string): Answer =>
  settled({ kind: "unjudged", reason });

const checkWords = (check: string, call: string, input: string): string =>
  [
    `A call for you to judge. The check's id: ${check}`,
    `The call: ${call}`,
    `Its input: ${input}`,
  ].join("\n");

const waited = async (
  tend: Tend,
  check: string,
  reviewer: TendyId,
  until: number,
): Promise<Answer> => {
  const clock = tend.world.clock;
  while (clock.now() < until) {
    const held = heldOf(await tend.store.get(`${CHECK}${reviewer}`));
    if (held !== null && held.check === check && held.verdict !== null)
      return settled(held.verdict);
    if (getTendy(tend.roster(), reviewer) === null)
      return unjudged(
        "Its reviewer left before it answered, so the call is refused.",
      );
    await sleep(clock, POLL_MS, tend.signal);
  }
  return unjudged(
    `Its reviewer did not answer within ${WAIT_MS / 1000} s, so the call is refused.`,
  );
};

const review = async (
  tend: Tend,
  input: {
    readonly check: string;
    readonly call: string;
    readonly input: string;
    readonly helper: string;
  },
): Promise<Answer> => {
  if (tend.caller.kind !== "supervisor")
    return refused("denied", "safety-review.review is a supervisor's own");
  const until = tend.world.clock.now() + WAIT_MS;
  const started = valueOf(
    await tend.start({
      role: input.helper,
      parent: tend.caller.owner,
      name: null,
      brief: BRIEF,
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: `reviewer.${tend.caller.owner}`,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
    "started",
    text,
  );
  if (started.kind !== "value")
    return unjudged(
      `No reviewer could be started, so the call is refused: ${started.kind === "refused" ? started.refusal.why : started.condition.waitsFor}`,
    );
  const reviewer = started.value as TendyId;
  await tend.store.put(`${REVIEWS}${tend.caller.owner}`, reviewer);
  const key = `${CHECK}${reviewer}`;
  await tend.store.put(key, heldJson({ check: input.check, verdict: null }));
  try {
    const mailed = await tend.mail(
      reviewer,
      checkWords(input.check, input.call, input.input),
    );
    if (mailed.kind === "refused")
      return unjudged(
        `The check did not reach its reviewer, so the call is refused: ${mailed.refusal.why}`,
      );
    return await waited(tend, input.check, reviewer, until);
  } finally {
    await tend.store.update(key, (now) =>
      heldOf(now)?.check === input.check ? null : now,
    );
  }
};

const verdict = async (
  tend: Tend,
  input: {
    readonly check: string;
    readonly verdict: "allow" | "refuse";
    readonly reason: string;
  },
): Promise<Answer> => {
  const who = tend.caller.who;
  const key = `${CHECK}${who.kind === "tendy" ? who.tendy : ""}`;
  if (input.reason.trim() === "")
    return refused("invalid", "a verdict says why, in reason");
  const settle: Settle =
    input.verdict === "allow"
      ? { kind: "allow", reason: input.reason, words: null }
      : { kind: "refuse", reason: input.reason };
  const outcome = { kept: false };
  await tend.store.update(key, (now) => {
    const held = heldOf(now);
    if (
      who.kind !== "tendy" ||
      held === null ||
      held.check !== input.check ||
      held.verdict !== null
    )
      return now;
    outcome.kept = true;
    return heldJson({ check: held.check, verdict: settle });
  });
  return outcome.kept
    ? done("kept", input.check)
    : refused(
        { kind: "unknown", closest: [] },
        `no check ${input.check} waits for your verdict`,
      );
};

export const KEPT_OFF = "poison";
export const KEEPS_OFF = "Safety keeps poison off the shelf.";

const REVIEWER = "safety-reviewer";
const VERDICT = "safety-review.verdict";

type ToolCall = Extract<Gated, { readonly kind: "tool" }>;

const byReviewer = (call: GatedCall): boolean =>
  String(call.caller.role) === REVIEWER;

const personsOwn = (call: GatedCall): boolean =>
  call.caller.kind === "person" && call.madeBy.kind !== "pressed";

const toolCall = (call: GatedCall): ToolCall | null =>
  call.gated.kind === "tool" && !personsOwn(call) ? call.gated : null;

const keptOff = (tool: ToolCall): boolean => {
  const input = tool.input as { readonly [field: string]: Json };
  return (
    String(tool.call) === "shelf.put" &&
    typeof input === "object" &&
    input !== null &&
    input.item === KEPT_OFF
  );
};

const reviewersOwn = async (
  _tend: Tend,
  call: GatedCall,
): Promise<ToolCall | null> => (byReviewer(call) ? toolCall(call) : null);

const reads = async (
  _tend: Tend,
  call: GatedCall,
): Promise<ToolCall | null> => {
  const tool = toolCall(call);
  return tool !== null && !byReviewer(call) && tool.onlyReads ? tool : null;
};

const poison = async (
  _tend: Tend,
  call: GatedCall,
): Promise<ToolCall | null> => {
  const tool = toolCall(call);
  return tool !== null && !byReviewer(call) && !tool.onlyReads && keptOff(tool)
    ? tool
    : null;
};

const open = async (_tend: Tend, call: GatedCall): Promise<ToolCall | null> => {
  const tool = toolCall(call);
  return tool !== null &&
    call.caller.kind === "tendy" &&
    !byReviewer(call) &&
    !tool.onlyReads &&
    !keptOff(tool)
    ? tool
    : null;
};

const verdictOf = (value: Json | undefined): Reviewed => {
  const fields = fieldsOf(value);
  const reason = fields?.reason;
  if (fields === null || typeof reason !== "string")
    return {
      kind: "unjudged",
      reason: "The review answered no verdict, so the call is refused.",
    };
  if (fields.kind === "unjudged") return { kind: "unjudged", reason };
  return fields.kind === "allow"
    ? { kind: "allow", reason, words: null }
    : { kind: "refuse", reason };
};

const reviewerEnded = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const reviewer = await tend.store.get(`${REVIEWS}${tendy}`);
  if (
    typeof reviewer === "string" &&
    getTendy(tend.roster(), reviewer as TendyId) !== null
  )
    await tend.end(
      reviewer as TendyId,
      `${tendy}, whose calls it judged, ended`,
    );
  await tend.store.remove(`${REVIEWS}${tendy}`);
};

const reviewed = async (
  tend: Tend,
  call: GatedCall,
  tool: ToolCall,
): Promise<Ruling> => {
  const answer = await tend.call("safety-review.review", {
    check: call.check,
    call: tool.call,
    input: JSON.stringify(tool.input),
    helper: REVIEWER,
  });
  if (answer.kind === "refused")
    return {
      kind: "review",
      answer: {
        kind: "unjudged",
        reason: `The review could not be held, so the call is refused: ${answer.refusal.why}`,
      },
    };
  if (answer.kind === "queued")
    return {
      kind: "review",
      answer: {
        kind: "unjudged",
        reason: `The review waits for ${answer.condition.waitsFor}, so the call is refused.`,
      },
    };
  return { kind: "review", answer: verdictOf(answer.done.settle) };
};

export default defineToolkit({
  id: "safety-review",
  name: "Safety review",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    review: {
      says: "A supervisor's own: hands a call its rules leave open to its reviewer, as mail from Tend, and waits for the verdict.",
      input: {
        check: "string",
        call: "string",
        input: "string",
        helper: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => review(tend, input),
    },
    verdict: {
      says: 'Your answer to one check, once: verdict "allow" or "refuse", and a short reason.',
      input: {
        check: "string",
        verdict: { type: "string", enum: ["allow", "refuse"] },
        reason: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => verdict(tend, input),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "reviewer-answers-checks",
        when: reviewersOwn,
        then: async (_tend, _call, tool) =>
          String(tool.call) === VERDICT
            ? {
                kind: "allow",
                reason: "the reviewer answers its checks",
                words: null,
              }
            : {
                kind: "refuse",
                reason: "the reviewer answers checks and calls nothing else",
                stands: "until the person speaks",
              },
      },
      {
        id: "reads-are-allowed",
        when: reads,
        then: async (_tend, _call, tool) => ({
          kind: "allow",
          reason: `${tool.call} only reads`,
          words: null,
        }),
      },
      {
        id: "poison-is-refused",
        when: poison,
        then: async () => ({
          kind: "refuse",
          reason: KEEPS_OFF,
          stands: "until the person speaks",
        }),
      },
      { id: "writes-go-to-review", when: open, then: reviewed },
    ],
    helpers: [REVIEWER],
  },
  skills: [],
  components: {},
  results: [],
  ended: (tend, { tendy }) => reviewerEnded(tend, tendy),
});
