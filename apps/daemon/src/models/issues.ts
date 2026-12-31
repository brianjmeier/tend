import {
  plainShowing,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Ids } from "../../../../packages/world/src/index";
import type { Asks } from "../asks/index";
import type { DaemonScope } from "../scope/daemon-runtime";
import { serially } from "../scope/serial";
import { ownTask, type Report } from "../scope/task";

type IssuePorts = {
  readonly asks: Pick<Asks, "open" | "showAs" | "stateAs">;
  readonly machine: string;
  readonly ids: Ids;
  readonly report: Report;
  readonly scope: DaemonScope;
  readonly nameOf: (tendy: TendyId) => string;
  readonly helperOf: (tendy: TendyId) => TendyId | undefined;
  readonly tell: (to: TendyId, words: string, key: string) => Promise<void>;
};

export type Issue = {
  readonly kind: "provider" | "program";
  readonly why: string;
};

export const NO_PROVIDER = "No chosen provider can continue this turn.";
const PREVIOUS_HOLD = "No chosen account can continue this turn.";

const keptIssue = (context: string): Issue => {
  const why = context.startsWith(PREVIOUS_HOLD)
    ? NO_PROVIDER + context.slice(PREVIOUS_HOLD.length)
    : context;
  return { kind: why.startsWith(NO_PROVIDER) ? "provider" : "program", why };
};

const keyOf = (tendy: TendyId) => "model-choice/" + tendy;

export function modelIssues({
  asks,
  machine,
  ids,
  report,
  scope,
  nameOf,
  helperOf,
  tell,
}: IssuePorts) {
  const initialIssues = new Map<TendyId, Issue>();
  for (const ask of asks.open()) {
    if (
      ask.askedBy === "reminder" &&
      ask.wants.kind === "look" &&
      ask.key === keyOf(ask.from)
    )
      initialIssues.set(ask.from, keptIssue(ask.context));
  }
  const notices = serially<TendyId>();
  const onIssue = (tendy: TendyId, why: string | null, budget: boolean) => {
    if (budget) return;
    const key = keyOf(tendy);
    const title = `${nameOf(tendy)} needs help with its program on ${machine}`;
    ownTask(scope, "reporting a program issue", report, () =>
      notices.on(tendy, async () => {
        if (why === null)
          return asks.stateAs(tendy, key, () => null, "reminder", "keep");
        const shown = await asks.showAs(
          tendy,
          plainShowing(key, title, why),
          "reminder",
        );
        if (shown.kind === "refused") throw new Error(shown.refusal.why);
      }),
    );
    if (why === null) return;
    const helper = helperOf(tendy);
    if (helper !== undefined)
      ownTask(scope, "telling the garden about a program issue", report, () =>
        tell(
          helper,
          `${title} (id ${tendy}). ${why} Read tendy.options to check what can run. Use tendy.pick for this turn if appropriate. The person has been alerted.`,
          key + "/" + ids.mint(),
        ),
      );
  };
  return { initialIssues, onIssue };
}
