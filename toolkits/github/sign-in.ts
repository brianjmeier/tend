import { handedOn, succeeded, type World } from "tend";

export type SignIn =
  | { readonly kind: "token"; readonly token: string }
  | { readonly kind: "none" }
  | { readonly kind: "unavailable"; readonly why: string };

type Machine = Pick<World, "processes" | "env" | "clock">;

type Asked = {
  readonly program: string;
  readonly args: readonly string[];
  readonly env: readonly (readonly [string, string])[];
  readonly stdin: string;
};

export const SIGN_IN_MS = 5_000;

/** How long the machine's sign-in is kept before the machine is asked again, so one that changed is noticed soon. */
export const SIGN_IN_KEPT_MS = 60_000;

export const handedToChildren = (
  env: Pick<World["env"], "var">,
): readonly (readonly [string, string])[] => handedOn(env, ["PATH", "HOME"]);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const GH: Asked = {
  program: "gh",
  args: ["auth", "token", "--hostname", "github.com"],
  env: [],
  stdin: "",
};

const GIT: Asked = {
  program: "git",
  args: ["credential", "fill"],
  env: [
    ["GIT_TERMINAL_PROMPT", "0"],
    ["GIT_ASKPASS", ""],
    ["GCM_INTERACTIVE", "never"],
  ],
  stdin: "protocol=https\nhost=github.com\n\n",
};

type Reply = { readonly words: string; readonly failure: string | null };

const said = async (
  machine: Machine,
  asked: Asked,
  signal: AbortSignal,
): Promise<Reply> => {
  const bound = new AbortController();
  const late = `${asked.program} did not answer within ${SIGN_IN_MS / 1000} s while checking the machine's GitHub sign-in`;
  const timer = machine.clock.setTimeout(
    () => bound.abort(new Error(late)),
    SIGN_IN_MS,
  );
  const command = {
    program: asked.program,
    args: asked.args,
    cwd: "/",
    env: [
      ...handedToChildren(machine.env),
      ...handedOn(machine.env, ["GH_CONFIG_DIR", "XDG_CONFIG_HOME"]),
      ...asked.env,
    ],
    stdin: encoder.encode(asked.stdin),
  };
  const output = await machine.processes
    .run(command, AbortSignal.any([signal, bound.signal]))
    .catch(() => null);
  machine.clock.clearTimeout(timer);
  if (bound.signal.aborted) return { failure: late, words: "" };
  if (output === null || output.exit.kind === "signal")
    return {
      failure: `${asked.program} was interrupted while checking the machine's GitHub sign-in`,
      words: "",
    };
  return {
    words: succeeded(output) ? decoder.decode(output.stdout) : "",
    failure: null,
  };
};

const signInOf = (token: string): SignIn =>
  token === "" ? { kind: "none" } : { kind: "token", token };

const passwordIn = (filled: string): string =>
  filled
    .split("\n")
    .find((line) => line.startsWith("password="))
    ?.slice("password=".length)
    .trim() ?? "";

const machineSignIn = async (
  machine: Machine,
  signal: AbortSignal,
  refused: string | null,
): Promise<SignIn> => {
  const first = await said(machine, GH, signal);
  const gh = first.words.trim();
  if (gh !== "" && gh !== refused) return signInOf(gh);
  if (signal.aborted) return { kind: "none" };
  const second = await said(machine, GIT, signal);
  const git = passwordIn(second.words);
  const failure = first.failure ?? second.failure;
  if (failure !== null && (git === "" || git === refused))
    return { kind: "unavailable", why: failure };
  return signInOf(git !== "" && git !== refused ? git : gh || git);
};

type Kept = {
  readonly asked: Promise<SignIn>;
  readonly at: number;
  answered: boolean;
  /** The token GitHub had refused when this was asked, so everyone it refused with that one shares this answer. */
  readonly after: string | null;
};

// In memory alone, and only what the machine is signed in with now.
const kept = new WeakMap<Machine, Kept>();

/** Whether the sign-in kept a short while will do, or it must be the machine's now, as for a write. */
export type SignInAsk = "kept" | "now";

/** The machine's sign-in, asked once for everyone who asks meanwhile, and asked again where GitHub refused the token it had. */
export const signInNow = async (
  machine: Machine,
  refused: string | null,
  ask: SignInAsk,
): Promise<SignIn> => {
  const now = machine.clock.now();
  const last = kept.get(machine);
  const recent = last !== undefined && now - last.at < SIGN_IN_KEPT_MS;
  if (recent && refused === null && (ask === "kept" || !last.answered))
    return last.asked;
  if (recent && refused !== null) {
    if (last.after === refused) return last.asked;
    const was = await last.asked;
    if (kept.get(machine) !== last) return signInNow(machine, refused, ask);
    if (was.kind === "token" && was.token !== refused) return was;
  }
  // It ends by itself in time, so a call that is cut off takes it from nobody who waits for it.
  const one: Kept = {
    asked: machineSignIn(machine, new AbortController().signal, refused),
    at: now,
    answered: false,
    after: refused,
  };
  kept.set(machine, one);
  const answered = await one.asked;
  one.answered = true;
  if (answered.kind !== "token" && kept.get(machine) === one)
    kept.delete(machine);
  return answered;
};

/** GitHub refused what the machine gave again: the next call asks the machine anew. */
export const forgetSignIn = (machine: Machine): void => {
  kept.delete(machine);
};
