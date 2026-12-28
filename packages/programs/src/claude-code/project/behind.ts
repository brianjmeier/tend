import { folderPathOf } from "../../../../protocol/src/index";
import { hexOf } from "../../../../world/src/index";
import { inside } from "../../launch-refusals";
import { namedIn, type Finding } from "./part";
import { under } from "./reading";
import { hugeRow, leadsRow, type Row } from "./rows";

const NAMED_AT_MOST = 64;
const HOOKS_FOLDER = ".claude/hooks";
const PROJECT_FOLDER =
  /\$(?:CLAUDE_PROJECT_DIR|PWD)\b|\$\{(?:CLAUDE_PROJECT_DIR|PWD)\}/g;
const QUOTED = /"([^"]*)"|'([^']*)'/g;

type Behind = {
  /** Each file by its name in the project and what tells it from another. */
  readonly prints: readonly (readonly [string, string])[];
  /** Those that stand elsewhere or are not looked through, for the card. */
  readonly rows: readonly Row[];
};

/**
 * The files a command names, since a command stays the same when its script
 * changes. With one among the hooks go the others there that git holds, which
 * it may call: what a hook writes beside itself is no reason to ask again.
 */
export const behind = async (
  { world: { crypto }, place, reading, git }: Finding,
  command: string,
): Promise<Behind> => {
  const placed = command.replaceAll(PROJECT_FOLDER, place.cwd);
  const words = [
    ...[...placed.matchAll(QUOTED)].map(([, one, other]) => one ?? other!),
    ...placed.replaceAll(/["']/g, "").split(/[\s`;|&()<>=,]+/),
  ].filter((one) => /[./]/.test(one) && !one.includes("node_modules/"));
  const paths = new Set(
    words.slice(0, NAMED_AT_MOST).flatMap((one) => {
      const path = folderPathOf(
        one.startsWith("/") ? one : `${place.cwd}/${one}`,
      );
      return path === null || !inside(path, place.root) ? [] : [path];
    }),
  );
  const hooks = under(place.cwd, HOOKS_FOLDER);
  if ([...paths].some((path) => inside(path, hooks)))
    for (const at of (await git).hooks) paths.add(under(place.cwd, at));
  const prints: (readonly [string, string])[] = [];
  const rows: Row[] = [];
  for (const path of [...paths].sort()) {
    const program = await reading.program(path);
    if (program === null) continue;
    const name = namedIn(place, path);
    if (program.kind === "held") {
      const pieces: string[] = [];
      for await (const piece of program.pieces)
        pieces.push(hexOf(await crypto.digest(piece)));
      prints.push([name, pieces.join(" ")]);
    }
    if (program.kind === "huge") {
      prints.push([name, `${program.size} bytes`]);
      rows.push(hugeRow(name));
    }
    if (program.kind === "elsewhere") {
      prints.push([name, `leads to ${program.at}`]);
      rows.push(leadsRow(name, program.at));
    }
  }
  return { prints, rows };
};
