/** The launcher's short climb before it keeps trying at the quiet cap. */
export const REOPEN_LADDER_MS = [1000, 2000, 4000, 8000, 16000];
export const PROBE_TIMEOUT_MS = 3000;

export const reopenDelay = (rung) =>
  REOPEN_LADDER_MS[Math.min(Math.max(0, rung), REOPEN_LADDER_MS.length - 1)];

/**
 * Prove that the exact page Tend is about to open answers before leaving the
 * launcher. The explicit race is intentional: some WebKit builds have left a
 * fetch pending even after its AbortSignal fired, and that must not strand the
 * visible launcher on "Opening…".
 */
export const probeTendPage = async (
  base,
  { fetch: fetchPage = globalThis.fetch, timeoutMs = PROBE_TIMEOUT_MS } = {},
) => {
  const control = new AbortController();
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      control.abort();
      resolve(false);
    }, timeoutMs);
  });
  const request = Promise.resolve()
    .then(() => fetchPage(base, {
      mode: "no-cors",
      cache: "no-store",
      headers: { accept: "text/html" },
      signal: control.signal,
    }))
    .then(() => true, () => false);

  try {
    return await Promise.race([request, deadline]);
  } finally {
    clearTimeout(timer);
  }
};
