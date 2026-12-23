export type Page = {
  /** Waits until a control with this name can be pressed, then presses it. */
  press(name: string): Promise<void>;
  write(field: string, words: string): Promise<void>;
  sees(words: string): Promise<void>;
  open(): Promise<void>;
};

export type Step = {
  readonly does: string;
  readonly sees: string;
  readonly run: (page: Page) => Promise<void>;
};

export type Journey = {
  readonly name: string;
  readonly proves: string;
  readonly steps: readonly Step[];
};

export type Evidence = {
  /** Keeps what the page shows now, and answers the files it wrote. */
  keep(name: string): Promise<readonly string[]>;
};

export type Result = {
  readonly journey: string;
  readonly proves: string;
  readonly commit: string;
  readonly changed: boolean;
  readonly evidence: readonly string[];
} & (
  | { readonly kind: "passed" }
  | {
      readonly kind: "failed";
      readonly did: readonly string[];
      readonly does: string;
      readonly expected: string;
      readonly why: string;
    }
);

type Ran = Pick<Result, "evidence"> &
  (
    | { readonly kind: "passed" }
    | Omit<
        Extract<Result, { readonly kind: "failed" }>,
        "journey" | "proves" | "commit" | "changed" | "evidence"
      >
  );

const wordsOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Steps in order, ending at the first that fails. Losing a picture never hides why it did. */
export const walked = async (
  steps: readonly Step[],
  page: Page,
  evidence: Evidence,
): Promise<Ran> => {
  const kept: string[] = [];
  const did: string[] = [];
  for (const [at, step] of steps.entries()) {
    const failure = await step.run(page).then(
      () => null,
      (error: unknown) => wordsOf(error),
    );
    const name = `${String(at + 1).padStart(2, "0")}-${failure === null ? "seen" : "failed"}`;
    kept.push(...(await evidence.keep(name).catch(() => [])));
    if (failure !== null)
      return {
        kind: "failed",
        did,
        does: step.does,
        expected: step.sees,
        why: failure,
        evidence: kept,
      };
    did.push(step.does);
  }
  return { kind: "passed", evidence: kept };
};

/** Ends a wait on something that may never answer, such as a page stuck in a loop. */
export const limited = async <T>(
  act: Promise<T>,
  ms: number,
  why: string,
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(why)), Math.max(0, ms));
  });
  try {
    return await Promise.race([act, late]);
  } finally {
    clearTimeout(timer);
  }
};
