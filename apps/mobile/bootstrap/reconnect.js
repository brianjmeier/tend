import { withDeadline } from "./deadline.js";

export const REOPEN_LADDER_MS = [1000, 2000, 4000, 8000, 16000];
export const PROBE_TIMEOUT_MS = 3000;

export const lookupPairingHome = async (
  relayOrigin,
  code,
  { fetch: fetchLookup = globalThis.fetch, timeoutMs = 8000 } = {},
) => {
  const control = new AbortController();
  const request = (async () => {
    const response = await fetchLookup(`${relayOrigin}/pair-lookup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
      signal: control.signal,
    });
    if (control.signal.aborted || !response.ok) {
      void response.body?.cancel().catch(() => {});
      return { status: response.status };
    }
    const payload = await response.json().catch(() => null);
    return { status: response.status, home: payload?.home };
  })();
  return await withDeadline(request, {
    ms: timeoutMs,
    expired: () => {
      control.abort();
      throw new Error("The pairing lookup timed out.");
    },
  });
};

export const reopenDelay = (rung) =>
  REOPEN_LADDER_MS[Math.min(Math.max(0, rung), REOPEN_LADDER_MS.length - 1)];

export const probeTendPage = async (
  base,
  { fetch: fetchPage = globalThis.fetch, timeoutMs = PROBE_TIMEOUT_MS } = {},
) => {
  const control = new AbortController();
  const request = Promise.resolve()
    .then(() => fetchPage(base, {
      mode: "no-cors",
      cache: "no-store",
      headers: { accept: "text/html" },
      signal: control.signal,
    }))
    .then(() => true, () => false);

  return await withDeadline(request, {
    ms: timeoutMs,
    expired: () => {
      control.abort();
      return false;
    },
  });
};
