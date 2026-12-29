import { parseArgs } from "node:util";
import { join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { listeners } from "./listeners/suite";
import { visual } from "./visual-kit/suite";
import { legacyListeners } from "./listeners/legacy";
import { legacyVisual } from "./visual-kit/legacy";
import { report } from "./runner/replay";
import { save } from "./runner/files";
import { run, replay, fresh } from "./runner/run";
import { computerUse } from "./computer-use/suite";
import {
  reach,
  reachGardener,
  reachGardenerWithout,
  reachWithout,
} from "./computer-reach/suite";
import { choice } from "./ask-or-proceed/suite";
import { unattended } from "./unattended/suite";
import { named } from "./named-work/suite";
import { visualAsks } from "./visual-asks/suite";
import { noRepeat } from "./no-repeat/suite";
import { slackVoice } from "./slack-voice/suite";
const released = [visual, listeners];
const suites = [
  ...released,
  choice,
  unattended,
  computerUse,
  reach,
  reachWithout,
  reachGardener,
  reachGardenerWithout,
  named,
  visualAsks,
  noRepeat,
  slackVoice,
];
const string = { type: "string" } as const;
const boolean = { type: "boolean" } as const;
export async function main(suite?: string) {
  try {
    const { values: v } = parseArgs({
      args: Bun.argv.slice(2),
      options: {
        suite: string,
        model: string,
        reader: string,
        id: string,
        repeat: string,
        limit: string,
        config: string,
        candidate: boolean,
        compare: boolean,
        replay: string,
        live: boolean,
        rubric: string,
        jobs: string,
        timeout: string,
        effort: string,
        out: string,
      },
    });
    const selected = suite ?? v.suite;
    const picked = selected
      ? suites.filter((s) => s.name === selected)
      : released;
    if (!picked.length) throw new Error("Unknown suite");
    for (const n of [v.repeat, v.limit, v.timeout, v.jobs])
      if (n !== undefined && (!Number.isSafeInteger(+n) || +n < 1))
        throw new Error("Expected a positive integer");
    if (
      v.rubric &&
      (!v.replay || !v.out || !["v2", "0.0.20"].includes(v.rubric))
    )
      throw new Error("Use --replay OLD --rubric v2 --out NEW_DIRECTORY");
    if (v.live) {
      if (
        v.replay ||
        !v.out ||
        (v.compare && v.candidate) ||
        (v.config &&
          !["full", "tools-only", "baseline", "mac", "linked"].includes(
            v.config,
          ))
      )
        throw new Error(
          "Use --live --out NEW_DIRECTORY with a valid selection",
        );
      const model = v.model ?? "haiku";
      const reader = v.reader ?? (model.startsWith("pi:") ? "haiku" : model);
      if (reader.startsWith("pi:")) throw new Error("Choose a Claude reader");
      await run(
        picked,
        resolve(v.out),
        {
          model,
          reader,
          timeout: Number(v.timeout ?? 180000),
          effort: v.effort ?? (model.startsWith("pi:") ? "low" : undefined),
        },
        v,
        Number(v.jobs ?? 1),
      );
    } else if (!v.replay || (v.out && !v.rubric))
      throw new Error(
        "Use --replay DIR or opt in with --live --out NEW_DIRECTORY",
      );
    const root = resolve((v.replay ?? v.out)!);
    const combined = existsSync(join(root, "visual-evidence"));
    const modern = existsSync(join(root, "plan.json"));
    if (v.rubric && (modern ? v.rubric === "v2" : v.rubric === "0.0.20"))
      throw new Error("Recording already uses this rubric");
    if (v.rubric && selected && !released.some((s) => s.name === selected))
      throw new Error("No release rubric for " + selected);
    const rows = modern
      ? replay(
          suites,
          root,
          selected,
          v.rubric === "0.0.20" ? "0.0.20" : undefined,
        )
      : [
          ...(!selected || selected === "visual-kit"
            ? legacyVisual(
                combined ? join(root, "visual-evidence") : root,
                v,
                !!v.rubric,
              )
            : []),
          ...(!selected || selected === "listeners"
            ? legacyListeners(
                combined ? join(root, "listener-evidence") : root,
                !!v.rubric,
              )
            : []),
        ];
    process.exitCode = report(rows);
    if (v.rubric && v.out) {
      fresh(v.out);
      save(v.out, "comparison.json", rows);
    }
  } catch (error) {
    console.error(String(error));
    process.exitCode = 2;
  }
}
if (import.meta.main) await main();
