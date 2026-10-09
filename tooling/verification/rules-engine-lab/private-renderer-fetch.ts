type RendererFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export const createPrivateRendererFetch = (port: string, request: RendererFetch): typeof fetch => ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : input instanceof URL ? input.href : String(input));
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.port !== port || !["GET", "HEAD"].includes(method)) {
    throw new Error("The lab monitor reads only its private loopback renderer.");
  }
  return request(input, { ...init, redirect: "manual" }).then(async (response) => {
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
      try { await response.body?.cancel(); }
      catch (cause) { throw new Error("The lab monitor refuses renderer redirects; response cleanup failed.", { cause }); }
      throw new Error("The lab monitor refuses renderer redirects.");
    }
    return response;
  });
}) as typeof fetch;
