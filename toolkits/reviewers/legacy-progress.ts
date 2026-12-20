import { handedOn, parseCommitId, succeeded, type Tend } from "tend";
import { commented, progressOf } from "../garden/voice";
import type { Ref, Snapshot } from "./checklist";

type Change =
  | { readonly method: "POST" | "PATCH"; readonly body: string }
  | { readonly method: "DELETE" };

const isId = (value: number): boolean =>
  Number.isSafeInteger(value) && value > 0;
const isRef = (ref: Ref): boolean =>
  isId(ref.number) &&
  typeof ref.owner === "string" &&
  /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/.test(ref.owner) &&
  typeof ref.repo === "string" &&
  /^[A-Za-z0-9_.-]{1,100}$/.test(ref.repo) &&
  ref.repo !== "." &&
  ref.repo !== "..";

const progressBody = (snapshot: Snapshot): string | null => {
  const { commit, done, of, lines, held } = snapshot;
  if (
    typeof commit !== "string" ||
    typeof parseCommitId(commit) !== "string" ||
    !isId(of) ||
    !Number.isSafeInteger(done) ||
    done < 0 ||
    done > of
  )
    return null;
  const head = `\`${commit.slice(0, 7)}\``;
  if (held)
    return commented(
      `I read ${head} and am waiting for a person before posting.`,
    );
  if (
    !Array.isArray(lines) ||
    !lines.length ||
    lines.some(
      (line) => typeof line !== "string" || /[\r\n\u2028\u2029]/.test(line),
    )
  )
    return null;
  return progressOf(
    0,
    done,
    [`Head ${head} · ${done} of ${of} steps`, ...lines],
    { kind: "working" },
  );
};

const request = async (
  tend: Tend,
  ref: Ref,
  id: number | null,
  change: Change,
): Promise<string | null> => {
  if (!isRef(ref) || (id !== null && !isId(id))) return null;
  const issues = `repos/${ref.owner}/${ref.repo}/issues`;
  const path =
    id === null
      ? `${issues}/${ref.number}/comments`
      : `${issues}/comments/${id}`;
  const flags =
    change.method === "DELETE" ? ["--silent"] : ["--input", "-", "--jq", ".id"];
  const stdin =
    change.method === "DELETE"
      ? new Uint8Array()
      : new TextEncoder().encode(JSON.stringify({ body: change.body }));
  const output = await tend.world.processes.run(
    {
      program: "gh",
      args: [
        "api",
        "--hostname",
        "github.com",
        "--method",
        change.method,
        path,
        ...flags,
      ],
      cwd: "/",
      env: handedOn(tend.world.env, [
        "PATH",
        "HOME",
        "GH_CONFIG_DIR",
        "XDG_CONFIG_HOME",
      ]),
      stdin,
    },
    tend.signal,
  );
  return succeeded(output)
    ? new TextDecoder().decode(output.stdout).trim()
    : null;
};

export const legacyProgress = async (
  tend: Tend,
  ref: Ref,
  snapshot: Snapshot,
  prior: number | null,
): Promise<number | null> => {
  const body = progressBody(snapshot);
  if (body === null) return null;
  const reply = await request(tend, ref, prior, {
    method: prior === null ? "POST" : "PATCH",
    body,
  });
  if (reply === null || !/^[1-9][0-9]*$/.test(reply)) return null;
  const id = Number(reply);
  return isId(id) && (prior === null || prior === id) ? id : null;
};

export const legacyRetire = async (
  tend: Tend,
  ref: Ref,
  id: number,
): Promise<boolean> =>
  isId(id) && (await request(tend, ref, id, { method: "DELETE" })) !== null;
