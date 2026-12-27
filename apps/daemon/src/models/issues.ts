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
  // The reminder already survives restart. Recover its context without
  // showing it a second time or sending the same letter again.
  const initialIssues = new Map<TendyId, string>();
  for (const ask of asks.open()) {
    if (
      ask.askedBy === "reminder" &&
      ask.wants.kind === "look" &&
      ask.key === keyOf(ask.from)
    )
      initialIssues.set(ask.from, ask.context);
  }
  const notices = serially<TendyId>();
  const onIssue = (tendy: TendyId, why: string | null) => {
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
